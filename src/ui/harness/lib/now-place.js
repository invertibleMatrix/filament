// @ts-check
// Where the chats stand as Now moves: which have a row of their own in Now, which stay a quiet minute after theirs went,
// what Now draws of them, and Done's Clear. A lead and its threads stand as one, by their lead. Every fact comes from the
// one who asks, the clock too: the left bar's Now (now-list.js) and the phone's app.
import { groupAt, leadOf, threadsLed } from "../../rules/now.js";
import { deskRowsIn } from "./desk.js";
import { DONE_SHOWN, QUIET_MS, placeChats, withThreads } from "./now.js";

/** @typedef {import("./now.js").NowRow} NowRow */
/** @typedef {{ needs: NowRow[], works: NowRow[], done: NowRow[] }} Rows */
/**
 * The chats that stand in Now: `placed`, each with when its row went (`placeChats`), a lead's group by its lead; and
 * `withLead`, the threads that stand there with theirs, thread → lead.
 * @typedef {{ placed: Map<string, number>, withLead: Map<string, string> }} Places
 */

/**
 * The chats Now has a row of their own for: every one that needs you or works, and Done's newest three (all once
 * Earlier is pressed) — a lead's group by its lead, once.
 * @param {Rows} g @param {boolean} earlier
 */
export function wantedIn(g, earlier) {
  const own = (/** @type {NowRow[]} */ rows) => rows.filter((r) => !r.thread && !r.space).map((r) => r.chain);
  const done = own(g.done);
  return new Set([...own(g.needs), ...own(g.works), ...(earlier ? done : done.slice(0, DONE_SHOWN))]);
}

/**
 * The other machines' chats an open Now draws, by their ids: every one that needs you or works, their Done's newest
 * three until Earlier is pressed.
 * @param {import("./desk.js").DeskGroups} g @param {boolean} earlier
 */
export const drawnIn = (g, earlier) => deskRowsIn([...g.needs, ...g.works, ...(earlier ? g.done : g.done.slice(0, DONE_SHOWN))]).map((r) => (r.thread ? r.key : r.chain));

/**
 * Where the chats stand now (`placeChats`), and whether one came or went (`moved`). A lead and its threads stand as one
 * (`leadOf`): its threads stand where it does, and the chat open keeps its whole group. `again`: when to look again, for
 * the first quiet minute that runs out and for the end of a hold that keeps a move waiting; null for no need.
 * @param {Places} was
 * @param {{ wanted: ReadonlySet<string>, chats: (chain: string) => any, holds: (lead: string) => boolean, gone: (chain: string) => boolean,
 *   opened: string | null, home: string | null, open: boolean, until: number, now: number }} o
 *   `wanted`: the chats with a row of their own (`wantedIn`); `chats`: what Now knows of a chat, null for none; `holds`:
 *   whether a lead's group is placed by these rules at all; `gone`: a chat that left the bar; `opened`: the chat shown,
 *   which stays till it is left; `home`: one sent home; `open`: Now is not folded; `until`: when a hold ends, 0 for none
 * @returns {Places & { moved: boolean, again: number | null }}
 */
export function settlePlaces(was, { wanted, chats, holds, gone, opened, home, open, until, now }) {
  const lead = opened && leadOf(opened, chats);
  const current = lead && holds(lead) ? lead : null;
  const sent = home && leadOf(home, chats);
  // A chat placed before it was known as a thread stands by its lead now, as long as the longest of them.
  /** @type {Map<string, number>} */
  const from = new Map();
  for (const [c, went] of was.placed) {
    const l = leadOf(c, chats);
    if (l === sent || !holds(l)) continue;
    const had = from.get(l);
    from.set(l, had === undefined ? went : had === 0 || went === 0 ? 0 : Math.max(had, went));
  }
  const placed = placeChats(from, wanted, { now, current, open, held: until > now });
  for (const [c, went] of placed) if (went && gone(c)) placed.delete(c);
  /** @type {Map<string, string>} */
  const withLead = new Map();
  for (const l of placed.keys()) for (const c of threadsLed(l, chats)) withLead.set(c, l);
  const moved = placed.size !== was.placed.size || [...placed.keys()].some((c) => !was.placed.has(c)) || withLead.size !== was.withLead.size || [...withLead.keys()].some((c) => !was.withLead.has(c));
  const quiet = [...placed].filter(([c, went]) => went > 0 && c !== current).map(([, went]) => went + QUIET_MS);
  const waits = until > now && ([...wanted].some((c) => !placed.has(c)) || quiet.some((at) => at <= now));
  const due = [...(waits ? [until] : []), ...quiet].filter((at) => at > now);
  return { placed, withLead, moved, again: due.length ? Math.min(...due) : null };
}

/**
 * What a Now that places its chats draws: a chat's row only where it stands here (`here`), and those that stay with no
 * row of their own in `g`, as `stayOf` makes theirs — under Done, newest first, or, at work, under Working. A lead that
 * stays a while stays with its threads, as one group.
 * @param {Rows} g
 * @param {{ placed: ReadonlyMap<string, number>, here: (r: NowRow) => boolean, stayOf: (chain: string, since: number) => NowRow, chats: (chain: string) => any, made: (chain: string) => NowRow }} o
 * @returns {Rows}
 */
export function placedRows(g, { placed, here, stayOf, chats, made }) {
  const rows = [...g.needs, ...g.works, ...g.done].filter((r) => !r.thread && !r.space);
  const rowed = new Set(rows.flatMap((r) => [r.chain, ...(r.threads || []).map((t) => t.chain)]));
  const stays = [...placed].filter(([c]) => !rowed.has(c)).map(([c, since]) => stayOf(c, since));
  const stay = withThreads({ needs: [], works: stays.filter((r) => r.group === "works"), done: stays.filter((r) => r.group === "done") }, { chats, made });
  const newest = (/** @type {NowRow} */ a, /** @type {NowRow} */ b) => groupAt(b) - groupAt(a);
  return {
    needs: g.needs.filter(here),
    works: [...g.works.filter(here), ...stay.works].sort(newest),
    done: [...g.done.filter(here), ...stay.done].sort(newest),
  };
}

/** Done's Clear, the person's own press: its chats, and those that stay a quiet minute, go home at the next look. @param {ReadonlyMap<string, number>} placed @param {readonly NowRow[]} done */
export function clearedPlaces(placed, done) {
  const next = new Map(placed);
  for (const r of done) if (next.has(r.chain)) next.set(r.chain, -Infinity);
  for (const [c, went] of next) if (went) next.set(c, -Infinity);
  return next;
}
