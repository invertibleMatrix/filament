// The chats a machine's feed leaves out of its lists: those archived, and the transcripts of rounds and agents. They are
// read while the person asks for them, and stand among the feed's rows by names of their own.
import { fewAtOnce } from "../../../src/core/at-once.js";
import { deskChats } from "../../../src/ui/harness/lib/chat-rows.js";
import type { View } from "../chats/types";
import { Lost, type Line } from "../wire/line";
import type { Wire } from "../wire/wire";
import type { Row } from "./disk";
import type { Feed } from "./feeds";
import { createStore, derive, steady, type Reads } from "./store";

type By = Readonly<Record<string, Feed>>;
type Rows = Feed["rows"];
/** `of`: what was asked for. `cut`: there is more of it. */
type Read = { of: string; rows: readonly Row[]; cut: boolean };
/** What a machine's lists lack of what is asked for: all of it, still, or what is past the most that is read. */
export type Lacks = "all" | "older";

/** So many are read at once, and at most: past those there is the search. */
const PAGE = 200;
export const MOST = 600;
/** Read again this long after its lists moved, or a read failed. */
const AGAIN_MS = 30_000;
const CHATS = "kind=interactive,fork";
const INSIDE = "tick,subagent";
const ARCHIVED = "&archived=only";
const WORD: Readonly<Record<string, string>> = { tick: "round", subagent: "agent" };
/** Rows of a machine's own list of its chats, as its feed would say them, each by a name that tells whence it is. */
export function rowsFrom(whence: "shelf" | "inside" | "open", list: Iterable<any>): Row[] {
  const sessions = new Map([...list].map((session) => [String(session.id), session]));
  return deskChats([...sessions.values()].map((session) => ({ ...session, archived: false }))).map((chat) => {
    const session = sessions.get(chat.chain);
    const inside = WORD[session.kind];
    return { ...chat, id: `${whence}:${chat.chain}`, ...(session.archived ? { archived: true } : {}), ...(inside ? { inside } : {}) };
  });
}

/** What of a machine's list to read; "" for nothing. */
const asked = ({ archived, agents }: View) => (archived ? `${CHATS}${agents ? `,${INSIDE}` : ""}${ARCHIVED}` : agents ? `kind=${INSIDE}` : "");
const ofArchive = (wants: string) => wants.endsWith(ARCHIVED);
const shelved = (rows: Rows, project: unknown) => !!rows[`project:${project}`]?.archived;
/** What the feed says that moves what it leaves out: a chat that came or went, a project archived or back, and, of rounds and agents, a chat that worked. */
const tells = (rows: Rows, inside: boolean) =>
  Object.values(rows).flatMap((row) => (row.id.startsWith("chat:") ? [inside ? `${row.id} ${row.when}` : row.id] : row.id.startsWith("project:") && row.archived ? [row.id] : [])).join("\n");

export function createShelf({ wire, feeds, view }: { wire: Wire; feeds: Reads<{ by: By }>; view: Reads<View> }) {
  const read = createStore<{ by: Readonly<Record<string, Read>> }>({ by: {} });
  /** What each machine is asked for. */
  const wanting = createStore<{ by: Readonly<Record<string, string>> }>({ by: {} });
  const drop = (machine: string) => read.set(({ by }) => (by[machine] ? { by: Object.fromEntries(Object.entries(by).filter(([id]) => id !== machine)) } : { by }));

  async function pages(line: Line, query: string) {
    const all: any[] = [];
    for (let offset = 0; offset < MOST; offset += PAGE) {
      const { status, body } = await line.request(`/api/memory/sessions?remotes=1&limit=${PAGE}&offset=${offset}&${query}`);
      if (status !== 200) throw new Error(`the archived chats answered ${status}`);
      const { sessions } = JSON.parse(body);
      all.push(...sessions);
      if (sessions.length < PAGE) return { all, cut: false };
    }
    return { all, cut: true };
  }
  async function readAll(line: Line, wants: string): Promise<Read> {
    const archived = ofArchive(wants);
    const projects = archived ? Object.values(feeds.get().by[line.id]?.rows ?? {}).filter((row) => row.id.startsWith("project:") && row.archived) : [];
    const its = `${wants.replace(ARCHIVED, "&archived=all")}&project=`;
    const [own, ...more] = await fewAtOnce([wants, ...projects.map((project) => its + encodeURIComponent(project.project))], (query, i) =>
      pages(line, query).catch((why) => {
        // One project that cannot be read keeps no other from the list.
        if (!i || why instanceof Lost) throw why;
        return { all: [], cut: false };
      }));
    return { of: wants, rows: rowsFrom(archived ? "shelf" : "inside", [own!, ...more].flatMap(({ all }) => all)), cut: [own!, ...more].some(({ cut }) => cut) };
  }

  function follow(line: Line) {
    let reading = false;
    let live = false;
    let wanted = "";
    /** The last read came to nothing: it is made again as soon as the line is back. */
    let failed = false;
    let rows: Rows | undefined;
    let told = "";
    let due = Infinity;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => { due = Math.min(due, Date.now() + AGAIN_MS); };
    const look = () => {
      const now = view.get();
      const wants = asked(now);
      if (wants !== wanted) {
        if (ofArchive(wants) !== ofArchive(wanted) || !wants) drop(line.id);
        wanted = wants;
        rows = undefined;
        due = 0;
      }
      const was = rows;
      rows = feeds.get().by[line.id]?.rows;
      if (wants && rows && rows !== was) {
        const tell = tells(rows, !ofArchive(wants));
        if (was && tell !== told) soon();
        told = tell;
      }
      const up = line.standing.get().state === "live";
      if (up && !live && failed) due = 0;
      live = up;
      clearTimeout(timer);
      // A machine that is not listed is asked for nothing.
      const wantsNow = !now.machine || now.machine === line.id || ![...held.keys()].some(({ id }) => id === now.machine) ? wants : "";
      if ((wanting.get().by[line.id] ?? "") !== wantsNow) wanting.set(({ by }) => ({ by: { ...by, [line.id]: wantsNow } }));
      if (!wantsNow || !live || reading) return;
      if (due > Date.now()) return void (timer = due < Infinity ? setTimeout(look, due - Date.now()) : undefined);
      reading = true;
      due = Infinity;
      readAll(line, wants).then((all) => {
        failed = false;
        if (held.has(line) && wants === wanted) read.set(({ by }) => ({ by: { ...by, [line.id]: all } }));
      }, () => {
        failed = true;
        soon();
      }).then(() => {
        reading = false;
        if (held.has(line)) look();
      });
    };
    const stops = [line.standing.subscribe(look), feeds.subscribe(look), view.subscribe(look)];
    return {
      look,
      again: () => { due = 0; look(); },
      stop() {
        clearTimeout(timer);
        for (const stop of stops) stop();
        wanting.set(({ by }) => ({ by: { ...by, [line.id]: "" } }));
      },
    };
  }
  const held = new Map<Line, ReturnType<typeof follow>>();
  function followAll() {
    const lines = wire.lines.get().all;
    for (const [line, { stop }] of held) if (!lines.includes(line) && held.delete(line)) stop();
    for (const line of lines) {
      if (held.has(line)) continue;
      held.set(line, follow(line));
      held.get(line)!.look();
    }
  }
  const stop = wire.lines.subscribe(followAll);
  followAll();

  const over = new Map<string, { of: Feed; read: Read; feed: Feed }>();
  const now = derive<{ by: By }>([feeds, read], () => {
    const { by } = feeds.get();
    const next = Object.entries(read.get().by).filter(([machine]) => by[machine]).map(([machine, one]) => {
      const of = by[machine]!;
      const had = over.get(machine);
      if (had?.of === of && had.read === one) return [machine, had.feed] as const;
      /** Whether it is still left out for the reason it was read for: a chat may be back in the lists since, and so may its project, or be archived. */
      const stands = (row: Row) => {
        if (!ofArchive(one.of)) return !shelved(of.rows, row.projectId);
        const listed = of.rows[`chat:${row.chain}`];
        return row.archived ? !listed || listed.shelved : shelved(of.rows, row.projectId);
      };
      const feed = { ...of, rows: { ...of.rows, ...Object.fromEntries(one.rows.filter(stands).map((row) => [row.id, row])) } };
      over.set(machine, { of, read: one, feed });
      return [machine, feed] as const;
    });
    return next.length ? { by: { ...by, ...Object.fromEntries(next) } } : { by };
  });

  return {
    /** Every machine's feed, with what was asked for beside it. */
    now: now as Reads<{ by: By }>,
    /** What each machine's lists lack of what is asked for, by its id; one that lacks nothing is not named. */
    lacks: derive<Readonly<Record<string, Lacks>>>([read, wanting], (was) =>
      steady(was, Object.fromEntries(Object.entries(wanting.get().by).flatMap(([id, wants]): [string, Lacks][] => {
        const one = read.get().by[id];
        return !wants ? [] : one?.of !== wants ? [[id, "all"]] : one.cut ? [[id, "older"]] : [];
      })))) as Reads<Readonly<Record<string, Lacks>>>,
    /** The person changed something of them on that machine. */
    again: (machine: string) => { for (const [line, { again }] of held) if (line.id === machine) again(); },
    close() {
      stop();
      for (const { stop } of held.values()) stop();
      held.clear();
    },
  };
}
export type Shelf = ReturnType<typeof createShelf>;
