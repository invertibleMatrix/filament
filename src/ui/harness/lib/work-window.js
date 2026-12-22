// @ts-check
// How much of a long turn's work stands drawn (conversation/timeline.js): its newest rounds, the boxes of cards before
// them holding no rows until the person asks for them (`Show earlier work`). A turn that worked for eight hours made
// 1,100 rounds, and the page held every row of them. Boxes are named by their first round. Pure.

/** The rounds a long turn keeps drawn; how many more come before the oldest go; how many a press brings back. */
export const WORK_KEPT = 60;
export const WORK_STEP = 20;
export const WORK_MORE = 100;

/** @typedef {{ round: number, rounds: number }} WorkBox  a box of cards: its first round, and how many it holds */

/** Whether a turn of so many drawn rounds is long enough to let its earlier ones go. @param {number} rounds */
export const longWork = (rounds) => rounds > WORK_KEPT + WORK_STEP;

/** The rounds that end their box in a long turn, whatever follows them: work without a word between is one box else, all
 *  of it drawn or none. @param {readonly number[]} rounds  in order @returns {number[]} */
export const workEnds = (rounds) => (longWork(rounds.length) ? rounds.filter((_, i) => (i + 1) % WORK_STEP === 0) : []);

/** The first box of the newest `rounds` rounds. @param {readonly WorkBox[]} boxes @param {number} rounds */
function newest(boxes, rounds) {
  let i = boxes.length;
  for (let n = 0; i > 0 && n < rounds; n += boxes[i].rounds) i--;
  return i;
}

/**
 * The boxes that hold no rows while the turn's newest work is read: what `away` says until `WORK_STEP` rounds past
 * `WORK_KEPT` are drawn, then all but the newest `WORK_KEPT`. Null: every box is drawn.
 * @param {readonly WorkBox[]} boxes @param {ReadonlySet<number> | null} [away] @returns {Set<number> | null}
 */
export function workAway(boxes, away = null) {
  const total = boxes.reduce((n, b) => n + b.rounds, 0);
  if (!longWork(total)) return null;
  const first = boxes.findIndex((b) => !away?.has(b.round));
  const drawn = first < 0 ? 0 : boxes.slice(first).reduce((n, b) => n + b.rounds, 0);
  const from = first < 0 || longWork(drawn) ? newest(boxes, WORK_KEPT) : first;
  return from > 0 ? new Set(boxes.slice(0, from).map((b) => b.round)) : null;
}

/**
 * `away` with the newest `more` rounds before the first box drawn brought back, or the newest of all where none is.
 * @param {readonly WorkBox[]} boxes  one fold's @param {ReadonlySet<number>} away @param {number} more
 * @returns {Set<number> | null}
 */
export function workBack(boxes, away, more) {
  const left = new Set(away);
  const first = boxes.findIndex((b) => !left.has(b.round));
  const before = first < 0 ? boxes : boxes.slice(0, first);
  for (const b of before.slice(newest(before, more))) left.delete(b.round);
  return left.size ? left : null;
}
