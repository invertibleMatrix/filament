// @ts-check
// Now, by facts alone: which group a chat's family stands in — Needs you, Working, Done —, where, and which of its threads
// fold behind its lead's finished line. One set of rules for every bar that has a Now, the desktop's (harness/lib/now.js,
// harness/lib/desk.js, which put the words to it) and the phone apps' (mobile/).
import { ofNone } from "./family.js";
import { joinedIn, standing } from "./lists.js";
import { THREAD_STEPS, threadParent, threadsByLead } from "./threads.js";

/** @typedef {import("./family.js").Chat} Chat */
/** @typedef {import("./family.js").LedBy} LedBy */
/** @typedef {import("./family.js").Machine} Machine */
/** @typedef {import("./family.js").Of} Of */
/** @typedef {"needs" | "works" | "done"} NowGroup */
/**
 * A row of Now, as these rules read it: its chat (`chain`), the agent of it it is, if one (`thread`), its group and its
 * moment. `space`: a Space's, which stands by itself. @typedef {{ key: string, chain: string, thread: string | null, group: NowGroup, at: number, space?: unknown }} NowRow
 */
/** Now's rows by group, each newest first. @template R @typedef {{ needs: R[], works: R[], done: R[] }} Now */
/** What Now knows of a chat: the one it stands under, and its threads. @typedef {{ threadOf?: string, threads?: readonly string[] }} Facts */

/** Now's groups, highest first (the owner's design of 11-30, "Left bar, limits and threads": Needs you > Working > Done). */
export const NOW_GROUPS = /** @type {const} */ (["needs", "works", "done"]);
/** A row's place among them. @param {{ group: NowGroup }} r */
const rankOf = (r) => NOW_GROUPS.indexOf(r.group);

/**
 * The chat at the head of a chat's group in Now: the chat whose agent started it as a thread (`threadOf`),
 * and so up while Now knows each, as the chats' list nests them (rules/threads.js `threadsNested`); itself for a chat that is
 * no thread, or one whose links loop.
 * @param {string} chain @param {(chain: string) => Facts | null} chats
 */
export function leadOf(chain, chats) {
  const seen = new Set([chain]);
  let at = chain;
  for (let up = chats(chain)?.threadOf || ""; up; ) {
    const f = chats(up);
    if (!f) break;
    if (seen.has(up)) return chain;
    seen.add(up);
    at = up;
    up = f.threadOf || "";
  }
  return at;
}

/**
 * The threads in a lead's group (`leadOf`): those its agent started, and theirs in turn, that Now knows, each before its
 * own.
 * @param {string} lead @param {(chain: string) => Facts | null} chats @returns {string[]}
 */
export function threadsLed(lead, chats) {
  /** @type {string[]} */
  const out = [];
  const seen = new Set([lead]);
  /** @param {string} chain */
  const walk = (chain) => {
    for (const t of chats(chain)?.threads || []) {
      if (seen.has(t)) continue;
      seen.add(t);
      if (!chats(t) || leadOf(t, chats) !== lead) continue;
      out.push(t);
      walk(t);
    }
  };
  walk(lead);
  return out;
}

/** When a row stands among its group's rows, newest first: a lead's group at its newest, the lead or a thread. @param {{ at: number, threads?: readonly { at: number }[] }} r */
export const groupAt = (r) => Math.max(r.at, ...(r.threads || []).map((t) => t.at));

/**
 * The chat a thread stands under in its lead's group: the nearest above it (`threadOf`) the group holds —
 * the lead, or a thread of it.
 * @param {string} chain @param {string} lead @param {ReadonlyMap<string, unknown>} held @param {(chain: string) => Facts | null} chats
 */
function standsIn(chain, lead, held, chats) {
  const seen = new Set([chain]);
  for (let up = chats(chain)?.threadOf || ""; up && !seen.has(up); up = chats(up)?.threadOf || "") {
    if (up === lead || held.has(up)) return up;
    seen.add(up);
  }
  return lead;
}

/**
 * A thread of a family as Now places it: its row, its agents' rows that ask you or failed, which stand under it
 * (`asks`), its step in, the chat it is drawn under, and whether it stands behind its lead's finished line.
 * @template R @typedef {{ row: R, asks: R[], step: number, under: string, behind: boolean }} ThreadAt
 */
/**
 * A lead and its threads as one group: the lead's row (`head`), its own where it has one (`own`), the group it all
 * stands in, and its threads in the order they are drawn. @template R @typedef {{ lead: string, own: R | null, head: R, group: NowGroup, threads: ThreadAt<R>[] }} Family
 */
/** @template R @typedef {{ row: R, asks: R[], rank: number, puts: number, kids: Node<R>[], best: number, newest: number, settled: boolean }} Node  where a thread stands by itself (`rank`) and puts its group (`puts`); with its own threads, among its siblings (`best`, `newest`) */

/**
 * Now's rows with each lead and its threads one family (the owner's design of 11-30, "Left bar, limits and threads",
 * screen 8): each thread its chat's own row, its agents' that ask you or failed under it, its own threads right after it
 * a second step in, and theirs at that step too. Siblings at each step stand those that need you first, then those at
 * work, then the rest, newest first, each by itself and its own threads: a thread whose own needs you rises with it.
 * Those finished and seen (`settled`) go behind the lead's finished line, each with its own; a thread with one of its own
 * that has not stays a line above it. The family stands under the highest of its rows; a lead or a thread with nothing
 * going of its own is a row `made` for it, which puts the family nowhere. A lead's own agents' rows stand as they did.
 * @template {NowRow} R
 * @param {Now<R>} g
 * @param {{ chats: (chain: string) => Facts | null, made: (chain: string) => R, ownRow: (r: R, chain: string) => boolean, settled: (r: R) => boolean }} o
 *   `ownRow`: whether a row is a chat's own, not an agent's or a flow's of it
 * @returns {{ rest: Now<R>, families: Family<R>[] }}  `rest`: the rows of no family
 */
export function nowFamilies(g, { chats, made, ownRow, settled }) {
  const all = [...g.needs, ...g.works, ...g.done];
  /** @type {Map<string, string>} */
  const leads = new Map();
  /** @param {string} chain */
  const lead = (chain) => {
    let l = leads.get(chain);
    if (l === undefined) leads.set(chain, (l = leadOf(chain, chats)));
    return l;
  };
  /** Whether a row is its family's: a thread's any, a lead's its chat's own. @param {R} r @param {string} l */
  const ofFamily = (r, l) => r.chain !== l || ownRow(r, l);
  // The families Now holds: a thread's row brings its lead's, a lead's own row its threads.
  /** @type {Map<string, Set<string>>} */
  const held = new Map();
  for (const r of all) {
    if (!r.chain || r.space) continue;
    const l = lead(r.chain);
    if (!ofFamily(r, l)) continue;
    let members = held.get(l);
    if (!members) held.set(l, (members = new Set(threadsLed(l, chats))));
    if (r.chain !== l) members.add(r.chain);
  }
  for (const [l, members] of held) if (!members.size) held.delete(l);
  /** Each chat's rows in a family. @type {Map<string, R[]>} */
  const rowsOf = new Map();
  /** @type {Set<R>} */
  const taken = new Set();
  for (const r of all) {
    if (!r.chain || r.space || !held.has(lead(r.chain)) || !ofFamily(r, lead(r.chain))) continue;
    let bucket = rowsOf.get(r.chain);
    if (!bucket) rowsOf.set(r.chain, (bucket = []));
    bucket.push(r);
    taken.add(r);
  }
  const families = [...held].map(([l, members]) => {
    // Each thread by its own row — its chat's, else its flow's that asks you —, its agents' that ask you or failed under
    // it; where it stands by itself, and where it puts its family (made: nowhere).
    /** @type {Map<string, Node<R>>} */
    const nodes = new Map([...members].map((chain) => {
      const mine = rowsOf.get(chain) || [];
      const line = mine.filter((r) => !r.thread).sort((a, b) => rankOf(a) - rankOf(b) || Number(ownRow(b, chain)) - Number(ownRow(a, chain)))[0] || null;
      const asks = mine.filter((r) => !!r.thread);
      const row = line || made(chain);
      const asking = asks.length ? 0 : Infinity;
      return [chain, { row, asks, rank: Math.min(rankOf(row), asking), puts: Math.min(line ? rankOf(line) : Infinity, asking), kids: [], best: Infinity, newest: 0, settled: false }];
    }));
    // Each under the chat it stands under in the family; then siblings in their order at each step, each by itself and
    // its own threads.
    /** @type {Node<R>[]} */
    const top = [];
    for (const [chain, t] of nodes) {
      const up = standsIn(chain, l, nodes, chats);
      (up === l ? top : /** @type {Node<R>} */ (nodes.get(up)).kids).push(t);
    }
    /** @param {Node<R>} a @param {Node<R>} b */
    const order = (a, b) => a.best - b.best || b.newest - a.newest;
    /** @param {Node<R>} t */
    const weigh = (t) => {
      for (const k of t.kids) weigh(k);
      t.kids.sort(order);
      t.best = Math.min(t.rank, ...t.kids.map((k) => k.best));
      t.newest = Math.max(t.row.at, ...t.kids.map((k) => k.newest));
      t.settled = !t.asks.length && settled(t.row) && t.kids.every((k) => k.settled);
    };
    for (const t of top) weigh(t);
    top.sort(order);
    // As drawn: those that stand as lines, each before its own — at the first step under the lead, at the second under its
    // thread there, however far down it stands —, and those behind the finished line, each finished branch from the first
    // step again.
    /** @type {ThreadAt<R>[]} */
    const lines = [];
    /** @type {ThreadAt<R>[]} */
    const behind = [];
    /** @param {Node<R>[]} list @param {number} depth @param {string} under  the chat its step hangs from @param {ThreadAt<R>[]} into */
    const lay = (list, depth, under, into) => {
      for (const t of list) {
        if (into === lines && t.settled) {
          lay([t], 1, l, behind);
          continue;
        }
        into.push({ row: t.row, asks: t.asks, step: Math.min(depth, THREAD_STEPS), under, behind: into === behind });
        lay(t.kids, depth + 1, depth < THREAD_STEPS ? t.row.chain : under, into);
      }
    };
    lay(top, 1, l, lines);
    const own = rowsOf.get(l)?.[0] || null;
    const head = own || made(l);
    const group = NOW_GROUPS[Math.min(own ? rankOf(own) : Infinity, ...[...nodes.values()].map((t) => t.puts))] || head.group;
    return { lead: l, own, head, group, threads: [...lines, ...behind] };
  });
  const free = (/** @type {R} */ r) => !taken.has(r);
  return { rest: { needs: g.needs.filter(free), works: g.works.filter(free), done: g.done.filter(free) }, families };
}

/**
 * Every other machine's Now as one, each group newest first — those `hidden` names left out, but for the chats `kept`
 * keeps; the chats a stand-in here shows (`standIns`) at work or done none: its stand-in says them under its lead. One
 * that waits on you there stays under Needs you, the one row that says so.
 * @template {{ at: number, there: { chain: string } }} R
 * @param {{ machines: readonly { id: string, rows: Now<R> }[] } | null} desk @param {ReadonlySet<string>} [hidden] @param {Of} [kept] @param {Of} [standIns] @returns {Now<R>}
 */
export function deskGroups(desk, hidden = new Set(), kept = ofNone, standIns = ofNone) {
  /** @param {{ id: string, rows: Now<R> }} m @param {NowGroup} g */
  const rowsOf = (m, g) => (hidden.has(m.id) ? m.rows[g].filter((r) => kept(m.id, r.there.chain)) : m.rows[g]).filter((r) => g === "needs" || !standIns(m.id, r.there.chain));
  /** @param {NowGroup} g */
  const all = (g) => (desk?.machines || []).flatMap((m) => rowsOf(m, g)).sort((a, b) => b.at - a.at);
  return { needs: all("needs"), works: all("works"), done: all("done") };
}

/**
 * Which of the other machines' chats wait on you or work, by key, from their Now: a row of theirs under the projects
 * wears the mark (Now folded, the review of s1b). @param {Now<{ key: string }> | null} g @returns {Map<string, "needs" | "works">}
 */
export function deskMarks(g) {
  /** @type {Map<string, "needs" | "works">} */
  const marks = new Map();
  for (const r of g?.works || []) marks.set(r.key, "works");
  for (const r of g?.needs || []) marks.set(r.key, "needs");
  return marks;
}

/**
 * Every chat with a row, here (`own`) and there (`held`), by what it stands under: a thread by what its stand-in says
 * (`kin`), a record another row stands for in none. Ids are a chat's own here and a key there.
 * @param {{ held: ReadonlyMap<string, LedBy>, own?: ReadonlyMap<string, any>, kin: import("./family.js").Kin<any> }} o
 */
export function nowTree({ held, own = new Map(), kin }) {
  const row = (/** @type {string | null | undefined} */ id) => (id ? kin.rows.get(String(id)) || String(id) : null);
  /** @type {Map<string, LedBy>} */
  const tree = new Map();
  for (const [id, r] of [...own, ...held]) {
    if (kin.rows.has(id)) continue;
    const by = kin.leads.get(id) || r;
    tree.set(id, { threadOf: row(by.threadOf), threadUnder: row(by.threadUnder), threadOfName: by.threadOfName || "" });
  }
  const threads = threadsByLead(tree);
  return {
    has: (/** @type {string} */ id) => tree.has(id),
    /** What a chat's record says it stands under. @param {string} id */
    by: (id) => tree.get(id) || null,
    /** The chat it stands under. @param {string} id */
    under: (id) => threadParent(tree.get(id), (x) => tree.has(x)),
    /** @param {string} id @returns {string[]} */
    threads: (id) => threads.get(id) || [],
  };
}

/**
 * The person's machines' Now as a bar with no machine of its own lists it, a phone's (lists.js `listed` lists the rest):
 * `rows`, each machine's by group, each keyed by its chat's key; `made`, a row for a chat with nothing going of its own.
 * Each group's entries stand newest first by the newest of each: a chat with its threads, or a row by itself. `shown`:
 * the chats that have a row of their own there, by key, which stand in no other list (`listed` `inNow`); one with no more
 * than an agent's row does not.
 * @template {Chat} C
 * @template {NowRow} R
 * @param {import("./family.js").Desk<C>} desk @param {Now<R>} rows
 * @param {{ hidden?: ReadonlySet<string>, made: (c: C) => R, settled: (r: R) => boolean }} o
 * @returns {Now<{ row: R, threads: ThreadAt<R>[] }> & { shown: Set<string> }}
 */
export function listedNow(desk, rows, { hidden = new Set(), made, settled }) {
  const { moved, kin, standIns } = joinedIn(desk, { hidden, inNow: new Set([...rows.needs, ...rows.works, ...rows.done].map((r) => r.chain)) });
  const stands = standing(hidden, ofNone, standIns);
  /** Each chat that has a row, by its key. @type {Map<string, C>} */
  const held = new Map();
  for (const m of desk.machines) for (const c of m.recent) if (!c.aside && stands(m, c) && !moved.gone(m.id, c.there.chain)) held.set(c.key, c);
  const tree = nowTree({ held, kin });
  const chats = (/** @type {string} */ key) => (tree.has(key) ? { threadOf: tree.under(key) || "", threads: tree.threads(key) } : null);
  const kept = (/** @type {R[]} */ list) => list.filter((r) => held.has(r.chain));
  const { rest, families } = nowFamilies(
    { needs: kept(rows.needs), works: kept(rows.works), done: kept(rows.done) },
    { chats, made: (key) => made(/** @type {C} */ (held.get(key))), ownRow: (r, chain) => r.chain === chain && !r.thread, settled },
  );
  /** @type {Now<{ row: R, threads: ThreadAt<R>[], at: number }>} */
  const out = { needs: [], works: [], done: [] };
  for (const g of NOW_GROUPS) for (const row of rest[g]) out[g].push({ row, threads: [], at: row.at });
  for (const f of families) out[f.group].push({ row: f.head, threads: f.threads, at: Math.max(f.head.at, ...f.threads.map((t) => t.row.at)) });
  const shown = new Set(NOW_GROUPS.flatMap((g) => out[g].flatMap((e) => [...(e.row.thread ? [] : [e.row.chain]), ...e.threads.map((t) => t.row.chain)])));
  for (const g of NOW_GROUPS) out[g].sort((a, b) => b.at - a.at);
  return { ...out, shown };
}
