// @ts-check
// A chat's mark in a list: its ring while it works, else its one badge, by how it stands; and the marks a folded list
// shows of what stands behind it. One set of rules for every bar, the desktop's (harness/sidebar.js) and the phone apps'
// (mobile/). How a chat of another machine stands is lists.js `stateOf`'s to say.

/** How a chat stands: waiting on you, at work, its last run failed, finished since you looked; "" at rest. @typedef {"needs" | "works" | "failed" | "unread" | ""} State */

/** How many of its chats' marks a folded project's head shows before saying how many more (the owner's answer of 12-01), and a folded lead's row of its threads'. */
export const STACK_MARKS = 3;

/** A chat's mark on its own row. @param {State} as @returns {{ run: boolean, badge: "needs" | "err" | "unr" | null }} */
export const markOf = (as) => ({ run: as === "works", badge: as === "needs" ? "needs" : as === "failed" ? "err" : as === "unread" ? "unr" : null });

/** A thread's mark on its folded lead's row: one that finished since you looked says nothing there. @param {State} as @returns {{ run: boolean, badge: "needs" | "err" | null }} */
export const foldedMarkOf = (as) => ({ run: as === "works", badge: as === "needs" ? "needs" : as === "failed" ? "err" : null });

/**
 * What a folded project's head shows of the chats behind it: those that wait on you first, then those at work, the first
 * `STACK_MARKS` of them, how many more there are, and how many of each. Null where none waits or works.
 * @template C
 * @param {readonly C[]} chats @param {(c: C) => string} stateOf  how each stands (`State`)
 * @returns {{ shown: C[], more: number, waits: number, works: number } | null}
 */
export function stackOf(chats, stateOf) {
  const waits = chats.filter((c) => stateOf(c) === "needs");
  const works = chats.filter((c) => stateOf(c) === "works");
  const all = [...waits, ...works];
  return all.length ? { shown: all.slice(0, STACK_MARKS), more: Math.max(0, all.length - STACK_MARKS), waits: waits.length, works: works.length } : null;
}
