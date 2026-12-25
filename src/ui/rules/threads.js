// @ts-check
// Which chat a thread stands under, and where: one set of rules for every bar that lists a person's chats, the desktop's
// (harness/sidebar.js, lib/now.js) and the phone apps' (mobile/). A thread is a chat another chat's agent started
// (core/threads.js); a list may hold the one and not the other. Facts alone, no word of the page's: this folder
// (`ui/rules/`) imports nothing outside it, and asks no page, no clock, no store and no machine (test/ui-rules.test.js).

/**
 * The chat a thread (core/threads.js) stands under in a list that holds the chats `holds` says — the left bar's
 * (`threadsNested`), Now's groups, the Threads pane's: the chat whose agent started it (`threadOf`) where the list holds
 * it; else, that chat archived, the nearest chat above it that is not (the sessions list's `threadUnder`) where the
 * list holds that — a thread archived alone leaves its own threads as they are, under the chat above it. Null for a
 * chat that is no thread, and for one that stands on its own: its starter not held — pinned apart, at work in Now, in
 * another project —, nor any chat above it.
 * @param {{ threadOf?: string | null, threadUnder?: string | null } | null | undefined} r
 * @param {(id: string) => boolean} holds
 * @returns {string | null}
 */
export function threadParent(r, holds) {
  if (!r?.threadOf) return null;
  if (holds(String(r.threadOf))) return String(r.threadOf);
  return r.threadUnder && holds(String(r.threadUnder)) ? String(r.threadUnder) : null;
}

/**
 * A list's threads by the chat each stands under in it (`threadParent`), in the list's order: what Now groups a lead with
 * (lib/now.js `ChatFacts`' `threads`), for this machine's chats and another's.
 * @param {ReadonlyMap<string, { threadOf?: string | null, threadUnder?: string | null }>} rows  each chat by its id
 * @returns {Map<string, string[]>}
 */
export function threadsByLead(rows) {
  /** @type {Map<string, string[]>} */
  const by = new Map();
  for (const [id, r] of rows) {
    const up = threadParent(r, (at) => rows.has(at));
    if (!up) continue;
    const kids = by.get(up);
    if (kids) kids.push(id);
    else by.set(up, [id]);
  }
  return by;
}

/**
 * A list's chats with each thread (core/threads.js) under the chat it stands under in that list (`threadParent`) — the
 * chat whose agent started it, or, that one archived, the nearest above it that is not —, as the sidebar draws them:
 * `top` the rows that stand in the list, in its order; `under` each chat's threads, in the list's order. A thread with
 * no chat to stand under stands on its own, said so by its byline (`threadOfWords`). A link that loops stands on its
 * own as well.
 * @template {{ id: string, threadOf?: string | null, threadUnder?: string | null }} T
 * @param {T[]} rows
 * @returns {{ top: T[], under: Map<string, T[]> }}
 */
export function threadsNested(rows) {
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  /** @param {T | undefined} r */
  const parentOf = (r) => threadParent(r, (id) => byId.has(id));
  /** Whether a row stands under a chat in the list, and the chats above it, walked up, reach one that stands rather than loop. @param {T} r */
  const nests = (r) => {
    const first = parentOf(r);
    if (!first) return false;
    const seen = new Set([String(r.id)]);
    for (let /** @type {string | null} */ at = first; at; at = parentOf(byId.get(at))) {
      if (seen.has(at)) return false;
      seen.add(at);
    }
    return true;
  };
  /** @type {T[]} */
  const top = [];
  /** @type {Map<string, T[]>} */
  const under = new Map();
  for (const r of rows) {
    if (!nests(r)) { top.push(r); continue; }
    const from = /** @type {string} */ (parentOf(r));
    let kids = under.get(from);
    if (!kids) under.set(from, (kids = []));
    kids.push(r);
  }
  return { top, under };
}

/** How many steps in the left bar draws a thread under its lead at most (the owner's design of 11-30, "Left bar, limits and threads", screen 8). */
export const THREAD_STEPS = 2;

/**
 * A chat's threads as `threadsNested` put them under it, and theirs in turn, each before its own: the rows a lead's fold
 * hides, in the order it draws them open.
 * @template {{ id: string }} T
 * @param {string} id @param {Map<string, T[]>} under @returns {T[]}
 */
export function threadsBelow(id, under) {
  return (under.get(String(id)) || []).flatMap((t) => [t, ...threadsBelow(String(t.id), under)]);
}

/**
 * The chats that stand under the left bar's Pinned (the owner's of 12-19: a pinned chat's threads went missing from the
 * bar): each pinned chat, and the threads under it (`threadsNested`) and theirs in turn, whatever their project; a
 * thread pinned itself stands there with its own. `pinned` in the list's order, `apart` their ids, which stand in no
 * project nor in the list by time.
 * @template {{ id: string, pinned?: boolean, threadOf?: string | null, threadUnder?: string | null }} T
 * @param {T[]} rows
 * @returns {{ pinned: T[], apart: Set<string> }}
 */
export function pinnedRows(rows) {
  const { under } = threadsNested(rows);
  /** @type {Set<string>} */
  const apart = new Set();
  for (const r of rows) {
    if (!r.pinned) continue;
    apart.add(String(r.id));
    for (const t of threadsBelow(String(r.id), under)) apart.add(String(t.id));
  }
  return { pinned: rows.filter((r) => apart.has(String(r.id))), apart };
}

/**
 * Where each thread `threadsNested` put under a chat stands in the left bar (the owner's design of 11-30, "Left bar,
 * limits and threads", screen 8): its lead — the row that stands in the list at the head of its threads, which folds
 * them —, its step in — one under its lead, two under a thread of it, never more (`THREAD_STEPS`) —, and `deep` where it
 * stands further down than it is drawn, or under another chat than the one that started it (`threadsFinished`), so its
 * byline says whose thread it is (`threadOfWords`); `up` the chat it stands under.
 * @template {{ id: string, threadOf?: string | null }} T
 * @param {T[]} top @param {Map<string, T[]>} under
 * @returns {Map<string, { lead: string, up: string, step: number, deep: boolean }>}
 */
export function threadPlaces(top, under) {
  /** @type {Map<string, { lead: string, up: string, step: number, deep: boolean }>} */
  const at = new Map();
  /** @param {string} lead @param {string} id @param {number} depth */
  const walk = (lead, id, depth) => {
    for (const t of under.get(id) || []) {
      at.set(String(t.id), { lead, up: id, step: Math.min(depth, THREAD_STEPS), deep: depth > THREAD_STEPS || (t.threadOf != null && String(t.threadOf) !== id) });
      walk(lead, String(t.id), depth + 1);
    }
  };
  for (const s of top) walk(String(s.id), String(s.id), 1);
  return at;
}

/**
 * A lead's threads with those finished and seen folded behind one line after the rest (the owner's of 12-02: in a long
 * session an opened lead drew every thread its agent ever started, a line each): `lines` the lead's threads that stand
 * as lines — at work, waiting for you, failed, finished since you looked —; `heads` its threads behind the line, the first
 * of each finished branch; `under` each of them's own threads as drawn; `behind` every thread the line holds, theirs
 * among them, in the list's order. Each thread stands under the nearest chat above it on its own side of the line, the
 * lead for the first: a thread that stands takes its own that stand, and one finished under a thread that stands goes
 * behind its lead's line — one line a lead, never one a step. The left bar's opened lead draws by it.
 * @template {{ id: string }} T
 * @param {string} id  the lead's
 * @param {Map<string, T[]>} under  each chat's threads (`threadsNested`)
 * @param {(t: T) => boolean} settled  whether a thread finished and has been seen
 * @returns {{ lines: T[], heads: T[], under: Map<string, T[]>, behind: T[] }}
 */
export function threadsFinished(id, under, settled) {
  const lead = String(id);
  /** @type {T[]} */
  const lines = [];
  /** @type {T[]} */
  const heads = [];
  /** @type {T[]} */
  const behind = [];
  /** @type {Map<string, T[]>} */
  const drawn = new Map();
  /** @param {string} at @param {T} t */
  const put = (at, t) => {
    const list = drawn.get(at);
    if (list) list.push(t);
    else drawn.set(at, [t]);
  };
  /** @param {string} from @param {string} stands  the nearest chat above that stands @param {string} folds  the nearest above behind the line, "" for none */
  const walk = (from, stands, folds) => {
    for (const t of under.get(from) || []) {
      const at = String(t.id);
      if (settled(t)) {
        behind.push(t);
        if (folds) put(folds, t);
        else heads.push(t);
        walk(at, stands, at);
      } else {
        if (stands === lead) lines.push(t);
        else put(stands, t);
        walk(at, at, folds);
      }
    }
  };
  walk(lead, lead, "");
  return { lines, heads, under: drawn, behind };
}
