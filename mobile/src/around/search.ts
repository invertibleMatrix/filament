// Every chat by its words. Those whose names hold them come at once, from the lists this phone has. Each machine is then
// asked, once typing rests, for what its own search finds: older and archived chats, and words said in a chat.
import { chatKey } from "../../../src/ui/rules/family.js";
import type { Machine } from "../../modules/filament-transport";
import type { Chat, Desk } from "../chats/types";
import { ownKey } from "../chats/types";
import type { RanOn } from "../look/Mark";
import type { Row } from "../store/disk";
import { rowsFrom } from "../store/shelf";
import { createStore, derive, steady, type Reads } from "../store/store";
import type { Wire } from "../wire/wire";

/** A piece of what was said in a chat. `hit`: it is what was looked for. */
export type Piece = { words: string; hit: boolean };
/** A chat that was found. `said`: where its words hold them; null where its name does. `row`: what its machine says of it. */
export type Hit = { key: string; machine: string; title: string; project: string; on: RanOn; at: number; archived: boolean; said: readonly Piece[] | null; row: Row | null };
/** What one machine's search came to, for the words it was asked. */
type Answer = { words: string; hits: readonly Hit[]; lost: boolean };
export type Found = {
  /** Those of the phone's own lists, the newest first. `more`: how many are left out. */
  names: readonly Chat[]; more: number;
  /** What each machine found beside them, in the order they answered. */
  there: readonly { machine: string; hits: readonly Hit[] }[];
  /** The machines still at it, and those that do not answer. */
  out: readonly string[]; silent: readonly string[];
  /** Nothing was found, and nobody looks any more. */
  none: boolean;
};

/** How many names are shown: more typed finds the rest. */
const NAMES = 40;
/** …and how many of each machine's. */
const THERE = 20;
/** Typing rests this long before the machines are asked. */
const REST_MS = 250;
/** The longest a machine is asked for. */
const WORDS_MOST = 200;

/** What is typed, as it is looked for: any case, one blank between words. */
export const asked = (typed: string) => typed.trim().replace(/\s+/g, " ").toLowerCase();
const holds = (text: string, words: string) => words.split(" ").every((word) => text.includes(word));

/** The chats whose name or project holds every word. */
export function named(chats: Desk["chats"], words: string): Chat[] {
  const all = new Map<string, Chat>();
  // A flow that asks and an agent have rows of their own, and are no chat. A copy left behind is the chat that went, and
  // a thread's row at its lead's machine is that thread, wherever this phone has it.
  for (const chat of Object.values(chats)) if (!chat.agent && !chat.inside && chat.key === ownKey(chat) && !chats[chat.standsFor]) all.set(chat.key, chat);
  return [...all.values()].filter((chat) => !words || holds(`${chat.title} ${chat.project}`.toLowerCase(), words)).sort((a, b) => b.at - a.at);
}

/** What a machine cut out of a chat round the words it found, which it marks: [so]. Other brackets were said. */
export function pieces(snippet: string, words: string): Piece[] {
  const looked = words.split(" ");
  const out: Piece[] = [];
  const add = (text: string, hit: boolean) => { if (text) out.push({ words: text, hit }); };
  let from = 0;
  const text = snippet.replace(/\s+/g, " ").trim();
  for (const { 0: whole, 1: inside = "", index } of text.matchAll(/\[([^[\]]+)\]/g)) {
    const said = inside.toLowerCase();
    if (!looked.some((word) => said.includes(word) || word.includes(said))) continue;
    add(text.slice(from, index), false);
    add(inside, true);
    from = index + whole.length;
  }
  add(text.slice(from), false);
  return out;
}

/** The chats of a machine's answer. One that went on to another machine this phone has, or runs there, is that machine's. */
function hitsOf(machine: string, sessions: readonly any[], words: string, paired: (id: string) => boolean): Hit[] {
  const matches = new Map(sessions.map((session) => [String(session.id), session.matches?.[0]?.snippet]));
  return rowsFrom("open", sessions).map((row) => {
    const went = row.away?.standing === "given" ? { machine: row.away.to.id, chat: row.chain } : row.runsOn ? { machine: row.runsOn.machine.id, chat: row.runsOn.chat } : null;
    const [to, chain] = went && paired(went.machine) ? [String(went.machine), String(went.chat)] : [machine, String(row.chain)];
    const title = String(row.title);
    const byName = holds(title.toLowerCase(), words);
    const said = matches.get(String(row.chain));
    return {
      key: chatKey(to, chain), machine: to, title, project: String(row.project), on: (row.ranOn ?? {}) as RanOn, at: Number(row.when) || 0, archived: !!row.archived,
      said: !byName && said ? pieces(String(said), words) : null, row: to === machine ? row : null,
    };
  });
}

export function createSearch({ desk, wire, machines }: { desk: Reads<Desk>; wire: Pick<Wire, "at">; machines: Reads<{ all: readonly Machine[] | null }> }) {
  const all = () => machines.get().all ?? [];
  const answering = () => all().map(({ id }) => id).filter((id) => wire.at(id)?.standing.get().state === "live");
  const store = createStore<{ words: string; by: Readonly<Record<string, Answer>>; /** The machines that answer now. */ live: readonly string[] }>({ words: "", by: {}, live: answering() });
  let rest: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  /** One search of a machine at a time: the newest words go once it is back. */
  const busy = new Set<string>();

  async function ask(id: string) {
    const { words, live, by: { [id]: known } } = store.get();
    if (closed || busy.has(id) || !words || !live.includes(id) || known?.words === words) return;
    busy.add(id);
    const answer: Answer = await search(id, words).then((hits) => ({ words, hits, lost: false }), () => ({ words, hits: [], lost: true }));
    busy.delete(id);
    if (closed) return;
    // Put last: the machines stand in the order they answered these words in.
    store.set(({ by: { [id]: _, ...others } }) => ({ by: { ...others, [id]: answer } }));
    void ask(id);
  }
  async function search(id: string, words: string) {
    const { status, body } = await wire.at(id)!.request(`/api/memory/sessions?remotes=1&archived=all&kind=interactive,fork&limit=${THERE}&q=${encodeURIComponent(words.slice(0, WORDS_MOST))}`);
    if (status !== 200) throw new Error(`the search answered ${status}`);
    return hitsOf(id, JSON.parse(body).sessions, words, (one) => all().some((machine) => machine.id === one));
  }

  const askAll = () => { for (const id of store.get().live) void ask(id); };
  // One that comes back, or only now joins, is asked for what is typed: what it was lost over is asked again.
  const stops = all().map(({ id }) => wire.at(id)?.standing.subscribe(() => {
    const [was, live] = [store.get().live, answering()];
    if (was.includes(id) === live.includes(id)) return;
    store.set(({ by }) => ({ live, by: by[id]?.lost ? Object.fromEntries(Object.entries(by).filter(([one]) => one !== id)) : by }));
    if (!rest) askAll();
  }));

  return {
    /** What was found so far of what is typed. A machine's row only ever comes under those that stand. */
    found: derive<Found>([desk, store], (was) => {
      const { words, by, live } = store.get();
      const names = named(desk.get().chats, words);
      const seen = new Set(names.map((chat) => chat.key));
      // What it found for the words before stands while it looks, as far as it holds these too.
      const fits = (hit: Hit) => holds(`${hit.title} ${hit.project} ${hit.said?.map((piece) => piece.words).join("") ?? ""}`.toLowerCase(), words);
      const there = !words ? [] : Object.entries(by).map(([machine, answer]) => ({
        machine, hits: answer.hits.filter((hit) => !seen.has(hit.key) && (answer.words === words || fits(hit)) && !!seen.add(hit.key)),
      })).filter(({ hits }) => hits.length);
      const out = words ? live.filter((id) => by[id]?.words !== words) : [];
      const silent = words ? all().map(({ id }) => id).filter((id) => (by[id]?.words === words ? by[id]!.lost : !live.includes(id))) : [];
      return steady(was, { names: names.slice(0, NAMES), more: Math.max(0, names.length - NAMES), there, out, silent, none: !names.length && !there.length && !out.length });
    }) as Reads<Found>,
    type(typed: string) {
      const words = asked(typed);
      if (words === store.get().words) return;
      clearTimeout(rest);
      store.set({ words, ...(words ? {} : { by: {} }) });
      rest = setTimeout(() => {
        rest = undefined;
        askAll();
      }, REST_MS);
    },
    close() {
      closed = true;
      clearTimeout(rest);
      for (const stop of stops) stop?.();
    },
  };
}
