// @ts-check
// What this machine's feed says of its chats (services/chat-feed.js), made by the rules its own page draws them by: which
// turns' events and whose agents are read for Now, Now's rows (lib/now.js `nowRows`, every chat's by itself: whoever
// draws them groups a lead and its threads), and the chats as another machine's list has them (lib/chat-rows.js). The
// server reads what these need (app/feed-reads.js) and is handed them at its start; no page, and no request.
import { chatFacts, deskChats, deskRecent, placeRow, placeWords, rowsOf, unreadSaid, withLast } from "./chat-rows.js";
import { FOLD_TAIL, FOLD_TYPES, blankFold, chainsThatNeed, chainsWithThreads, foldEvents, nowRows, runsToFold } from "./now.js";

/** The newest runs whose chats' agents are read, as the page's runs list has them. */
const CREWS_RUNS = 50;
/** The newest chats whose folders' branches are read. */
const PLACED_MOST = 40;

/**
 * What the server read, as the rows are made of it. `sessions`: the chats' list's rows, by chat; `place`: a folder as git
 * reads it, null for one not read; `atWork`: what works beside the runs (GET /sessions/holders).
 * @typedef {{ sessions: ReadonlyMap<string, any>, runs: readonly any[], place: (folder: string) => any }} Read
 */

/** @param {readonly any[]} list @param {string} field @returns {Map<string, any>} */
const byChat = (list, field) => new Map(list.filter((x) => x?.chainId && x[field]).map((x) => [String(x.chainId), x[field]]));

/** The facts Now names a chat by, each chat's made once a read. @param {Read} o */
function factsOf({ sessions, place }) {
  /** @type {Map<string, import("./now.js").ChatFacts | null>} */
  const made = new Map();
  return (/** @type {string} */ chain) => {
    if (!made.has(chain)) made.set(chain, sessions.has(chain) ? chatFacts(sessions.get(chain), placeWords(sessions.get(chain), (f) => placeRow(place(f)))) : null);
    return made.get(chain) || null;
  };
}

/**
 * The compactions written between a chat's turns, as the page's Now counts them (app/go-on.js `compactingChats`): not a
 * copy's alone, nor one a turn makes as it starts. @param {readonly any[]} list @param {readonly any[]} runs
 */
function compactingChats(list, runs) {
  const turns = new Set(runs.filter((r) => r.kind !== "subagent" && r.endedAt == null && r.status === "running").map((r) => String(r.meta?.chain || "")));
  return new Map(list.filter((x) => x?.progress && !["copy", "line", "fresh"].includes(x.progress.door) && !turns.has(String(x.chainId))).map((x) => [String(x.chainId), { at: Number(x.progress.since) || 0 }]));
}

/**
 * What works beside a machine's turns, as Now's rows take it (lib/now.js `nowRows`): of the chats its list has alone.
 * @param {any} atWork  GET /sessions/holders, whole or as a Filament from before one of its lists answers it
 * @param {{ sessions: ReadonlyMap<string, any>, runs: readonly any[] }} o
 */
export function besideTurns(atWork, { sessions, runs }) {
  const of = (/** @type {string} */ kind) => rowsOf(atWork?.[kind]).filter((x) => sessions.has(String(x?.chainId)));
  /** @type {Map<string, any[]>} */
  const flows = new Map();
  for (const x of of("flows")) flows.set(String(x.chainId), [...(flows.get(String(x.chainId)) || []), x]);
  return {
    flows,
    holders: new Map(of("holders").map((h) => [String(h.chainId), h])),
    commands: new Map(of("commands").filter((x) => x.commands?.length).map((x) => [String(x.chainId), x.commands])),
    comeBacks: byChat(of("comeBacks"), "comeBack"),
    idleWakes: byChat(of("idleWakes"), "idleWake"),
    wakesAgain: byChat(of("wakesAgain"), "wakeAgain"),
    stretches: new Map(of("stretches").filter((x) => Number(x.since) > 0).map((x) => [String(x.chainId), { since: Number(x.since), waits: x.waits || null }])),
    compacting: compactingChats(of("compacting"), runs),
    apps: rowsOf(atWork?.appRuns).filter((x) => x?.project && x.name),
  };
}

/** What a chat's list row says of a move of it to another project, whose menu goes by it (project-move.js `moveItems`): one that waits, one called off, and the way back from the last. */
const MOVES = Object.freeze(["moveWaits", "moveOff", "projectMove", "previousProject", "undoChanged"]);
/** @param {any} s */
const movesSaid = (s) => Object.fromEntries(MOVES.filter((k) => s?.[k]).map((k) => [k, s[k]]));

export const FEED_RULES = Object.freeze({
  /** How many of a turn's newest events its first read takes, and the only ones that move a row. */
  tail: FOLD_TAIL,
  types: [...FOLD_TYPES],
  /** The turns whose events are read, every one that goes or waits. @param {readonly any[]} runs */
  follow: (runs) => runsToFold(runs, Infinity),
  /** A turn's fold with these events in it. @param {import("./now.js").RunFold | null} fold @param {readonly any[]} events */
  fold: (fold, events) => foldEvents(fold || blankFold(), events),
  /**
   * The chats whose agents are read: those with one's run among the newest, and those an agent of which still waits for
   * the person. @param {readonly any[]} runs @param {ReadonlyMap<string, readonly any[]>} threads @returns {string[]}
   */
  crews: (runs, threads) => [...new Set([...chainsWithThreads(runs.slice(0, CREWS_RUNS)), ...chainsThatNeed(threads)])],
  /**
   * The folders whose branches the newest chats' rows say: each chat's own, read whole where it is apart, and those its
   * agents wrote in. @param {ReadonlyMap<string, any>} sessions @returns {{ folder: string, apart: boolean, chain: string }[]}
   */
  folders(sessions) {
    /** @type {Map<string, { folder: string, apart: boolean, chain: string }>} */
    const out = new Map();
    const near = deskChats(sessions.values()).slice(0, PLACED_MOST).map((c) => sessions.get(c.chain)).filter((s) => s && !s.there && !s.away);
    for (const s of near) if (typeof s.cwd === "string" && s.cwd) out.set(s.cwd, { folder: s.cwd, apart: true, chain: String(s.id) });
    for (const s of near) for (const f of Array.isArray(s.places) ? s.places : []) if (typeof f === "string" && f && !out.has(f) && out.size < PLACED_MOST * 2) out.set(f, { folder: f, apart: false, chain: String(s.id) });
    return [...out.values()];
  },
  /**
   * The chats, a row each (`DeskChat`). @param {Read & { shelved: ReadonlySet<string>, keys: ReadonlyMap<string, string | null> }} o
   *   `shelved`: the archived projects; `keys`: each project's repository's remote's key, those known
   */
  chats({ sessions, shelved, keys, place, runs }) {
    const rows = [...sessions.values()].map((s) => ({ ...s, remoteKey: keys.get(String(s.project ?? "")) ?? null }));
    const told = deskRecent(deskChats(rows, shelved)).map((c) => ({ ...c, ...placeWords(sessions.get(c.chain), (f) => placeRow(place(f))) }));
    return withLast(told, runs, factsOf({ sessions, runs, place })).map((c) => ({ id: `chat:${c.chain}`, ...c, ...movesSaid(sessions.get(c.chain)) }));
  },
  /**
   * Now's rows, a row each (`NowRow`), its `group` saying which of Now's three it stands in.
   * @param {Read & { folds: ReadonlyMap<string, any>, threads: ReadonlyMap<string, readonly any[]>, atWork: Record<string, any[]>, now: number }} o
   */
  now({ sessions, runs, place, folds, threads, atWork, now }) {
    const g = nowRows({
      runs, folds, threads, now, ...besideTurns(atWork, { sessions, runs }),
      chats: factsOf({ sessions, runs, place }),
      unread: new Set([...sessions].filter(([, s]) => unreadSaid(s)).map(([chain]) => chain)),
    });
    return [...g.needs, ...g.works, ...g.done].map((r) => ({ id: `now:${r.key}`, ...r }));
  },
});
