// The desktop's lists as one types (composer/slash.js): `/` commands, `@` agents, chats, files and names of the code, `#`
// past chats, `$` skills. What each holds and says is the shared rules' (lib/slash-rows.js); here is when they are asked for.
import { noteSkillNames } from "../../../src/ui/harness/lib/labels.js";
import { agentCommandRows, cardRows, chatRows, commandRows, listEmpty, listHead, mentionParts, mentionRows, modelRow, skillRows, symbolRows, type Row } from "../../../src/ui/harness/lib/slash-rows.js";
import { createStore, type Reads } from "../store/store";
import { isPages } from "./not-here";
import type { Sign, Token } from "./typed";

export type { Row };
export type List = { sign: Sign; query: string; title: string; rows: readonly Row[]; searching: boolean; /** What it says with nothing to show. */ none: string };
/** What the box is for. */
export type About = {
  /** "" for a chat that has not begun. */
  chain: string;
  folder: string;
  /** The newest run of its coding agent, whose own commands it offers; "" for none. */
  run: string;
  /** Its model can load a tagged chat by itself. */
  memory: boolean;
  /** The saved agents a message can be for, and name for its agent to use. */
  cards: readonly { tag: string; name: string; goodFor?: string }[];
  /** Whether the model picker finds something by these words. */
  finds: (words: string) => boolean;
};

/** A list that is asked for at every letter waits for the finger to rest this long. */
const REST_MS = 150;
const FRESH_MS = 10_000;
const COMMANDS_MS = 10 * 60_000;
const isName = ({ sign, query }: Pick<Token, "sign" | "query">) => sign === "@" && query.startsWith("#");
const rest = () => new Promise<void>((done) => setTimeout(done, REST_MS));

export function createLists({ ask, about, now = Date.now }: { /** Its machine's answer; fails where there is none. */ ask: (path: string) => Promise<any>; about: () => About; now?: () => number }) {
  const list = createStore<{ open: List | null }>({ open: null });
  let turn = 0;
  let last: Token | null = null;
  /** One the person closed stays so for as long as its word is typed. */
  let left: Token | null = null;
  const read = new Map<string, { at: number; said: any }>();
  const shut = () => list.set({ open: null });

  /** Null where it could not be read: it is asked for again then. */
  async function kept(path: string, fresh: number) {
    const had = read.get(path);
    if (had && now() - had.at < fresh) return had.said;
    const said = await ask(path).catch(() => null);
    if (said) read.set(path, { at: now(), said });
    return said;
  }
  const or = <T,>(asked: Promise<T>) => asked.catch(() => null);
  const at = encodeURIComponent;
  const chats = async (query: string, { memory }: About) => chatRows(await or(ask(`/memory/sessions?limit=20${query ? `&q=${at(query)}` : ""}`)), memory);
  async function files(query: string, { folder }: About) {
    const { path, range } = mentionParts(query);
    return folder && path ? mentionRows(await or(ask(`/files/mentions?cwd=${at(folder)}&q=${at(path)}&limit=12`)), range) : [];
  }
  async function names(name: string, { folder, chain }: About): Promise<[Row[], string]> {
    if (!folder) return [[], "Pick the chat's project first: its names are listed by its language servers"];
    if (!name) return [[], "Type a name: the project's names its language servers know"];
    const got = await or(ask(`/lsp/symbols?cwd=${at(folder)}&q=${at(name)}${chain ? `&chain=${at(chain)}` : ""}`));
    if (!got) return [[], "The project's names could not be read"];
    return [symbolRows(got), String(got.said || "") || "No name like it in the project"];
  }
  async function commands(query: string, { run, finds }: About) {
    const q = query.toLowerCase();
    const [all, own] = await Promise.all([kept("/commands", COMMANDS_MS), run ? kept(`/runs/${at(run)}/agent-commands`, COMMANDS_MS) : null]);
    return [...(own ? agentCommandRows(own, q) : []), ...(all ? commandRows(all, q).filter(({ label }) => !isPages(label)) : []), ...modelRow({ onOpenModel() {}, modelMatches: finds }, query)];
  }
  /** Null where the word names no skill: it is the message's own. */
  async function skills(query: string, { chain }: About) {
    const path = chain ? `/skills?place=${at(`chat:${chain}`)}` : "/skills?place=all";
    // A price, a variable: nothing is asked for it.
    if (query && !/[a-z]/.test(query) && !read.has(path)) return null;
    const got = await kept(path, FRESH_MS);
    if (!got) return null;
    noteSkillNames([...(got.skills ?? []).map(({ name }: any) => String(name ?? "")), ...(got.plugins ?? []).flatMap(({ skills = [] }: any) => skills.map(String))]);
    const rows = skillRows(got, query.toLowerCase(), query);
    return query && !rows.length ? null : rows;
  }

  async function fill(token: Token) {
    const mine = ++turn;
    const { sign, query } = token;
    const here = about();
    const { open } = list.get();
    // One more letter keeps what is there until the answer to it came.
    const was = open && last && open.sign === sign && last.from === token.from && isName(open) === isName(token) ? open.rows : [];
    last = token;
    const where = { [token.first ? "agents" : "use"]: !!here.cards.length };
    const show = (rows: readonly Row[], searching = false, none = "") => { if (mine === turn) list.set({ open: { sign, query, title: listHead(sign, where), rows, searching, none: none || listEmpty(sign, where) } }); };
    if (sign === "$") {
      const rows = await skills(query, here);
      if (rows) show(rows);
      else if (mine === turn) shut();
      return;
    }
    if (sign === "/") {
      if (!was.length) show([], true);
      return show(await commands(query, here));
    }
    const agents = sign === "@" && !isName(token) ? cardRows(here.cards, query.toLowerCase()) : [];
    show(was.length ? was : agents, true);
    await rest();
    if (mine !== turn) return;
    if (isName(token)) {
      const [rows, none] = await names(query.slice(1), here);
      return show(rows, false, none);
    }
    if (sign === "#") return show(await chats(query, here));
    // A slow search for files holds the chats back no more than slow chats the files.
    const found: Row[][] = [agents, [], []];
    let waits = 2;
    await Promise.all([chats(query, here), files(query, here)].map(async (search, i) => {
      found[i + 1] = await search;
      show(found.flat(), --waits > 0);
    }));
  }

  return {
    now: list as Reads<{ open: List | null }>,
    /** The word at the cursor, null for none. */
    look(token: Token | null) {
      if (token && left?.sign === token.sign && left.from === token.from) return;
      left = null;
      if (token) return void fill(token);
      turn++;
      shut();
    },
    /** The next one is a list of its own. */
    anew: shut,
    /** Until another word. */
    close() {
      left = last;
      turn++;
      shut();
    },
  };
}
export type Lists = ReturnType<typeof createLists>;
