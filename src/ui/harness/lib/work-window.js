// @ts-check
// How much of a long turn's work stands drawn (conversation/timeline.js). A turn that worked for eight hours made 1,100
// rounds, and the page held every row of them: the boxes of cards far from its newest and from its reader hold no rows, and
// empty room as tall as they were stands in their place, drawn again as it nears the screen. Boxes are named by their
// first round. Pure.

/** The rounds a long turn keeps drawn; how many more come before the oldest go, and how many one room holds at least. */
export const WORK_KEPT = 60;
export const WORK_STEP = 20;

/** @typedef {{ round: number, rounds: number }} WorkBox  a box of cards: its first round, and how many it holds */

/** Whether a turn of so many drawn rounds is long enough to let its earlier ones go. @param {number} rounds */
export const longWork = (rounds) => rounds > WORK_KEPT + WORK_STEP;

/** @param {readonly WorkBox[]} boxes */
const roundsOf = (boxes) => boxes.reduce((n, b) => n + b.rounds, 0);

/** The rounds that stand drawn. @param {readonly WorkBox[]} boxes @param {ReadonlySet<number> | null} [away] */
export const roundsDrawn = (boxes, away = null) => roundsOf(boxes.filter((b) => !away?.has(b.round)));

/** The rounds that end their box in a long turn, whatever follows them: work without a word between is one box else, all
 *  of it drawn or none. @param {readonly number[]} rounds  in order @returns {number[]} */
export const workEnds = (rounds) => (longWork(rounds.length) ? rounds.filter((_, i) => (i + 1) % WORK_STEP === 0) : []);

/**
 * The boxes that hold no rows: once more than `WORK_STEP` rounds past `WORK_KEPT` are drawn, all but the `newest` rounds
 * of a turn at work and those the reader is near. Null: every box is drawn.
 * @param {readonly WorkBox[]} boxes @param {ReadonlySet<number> | null} [away] @param {(round: number) => boolean} [far]
 * @param {number} [newest]  0 for a turn that ended: it is read from where its reader stands alone
 * @returns {Set<number> | null}
 */
export function workAway(boxes, away = null, far = () => true, newest = WORK_KEPT) {
  let first = boxes.length;
  for (let n = 0; first > 0 && n < newest; n += boxes[first].rounds) first--;
  const long = longWork(roundsDrawn(boxes, away));
  const gone = boxes.slice(0, first).filter((b) => away?.has(b.round) || (long && far(b.round)));
  return gone.length ? new Set(gone.map((b) => b.round)) : null;
}

/**
 * `away` without a fold's first boxes, `WORK_KEPT` rounds of them, or all where it holds few more: a fold opens on its
 * start. @param {readonly WorkBox[]} boxes  the fold's @param {ReadonlySet<number>} away @returns {Set<number> | null}
 */
export function workOpened(boxes, away) {
  const left = new Set(away);
  const all = !longWork(roundsOf(boxes));
  for (let i = 0, n = 0; i < boxes.length && (all || n < WORK_KEPT); n += boxes[i++].rounds) left.delete(boxes[i].round);
  return left.size ? left : null;
}

/**
 * A fold's work as it is laid out: its parts, and in the place of the boxes that hold no rows, with the words that led to
 * them, rooms of `WORK_STEP` rounds or more. What `stays` stands between them where it was.
 * @template T
 * @param {readonly T[]} parts @param {(p: T) => WorkBox | null} boxOf  null for a part that is no box
 * @param {(p: T) => boolean} stays @param {ReadonlySet<number>} away
 * @returns {({ part: T } | { room: WorkBox[] })[]}
 */
export function workRooms(parts, boxOf, stays, away) {
  /** @type {({ part: T } | { room: WorkBox[] })[]} */
  const out = [];
  /** @type {WorkBox[] | null} */
  let room = null;
  /** The parts before the next box. @type {T[]} */
  let led = [];
  for (const p of parts) {
    const box = boxOf(p);
    led.push(p);
    if (!box) continue;
    const here = away.has(box.round) ? led.filter((x) => stays(x)) : led;
    led = [];
    if (here.length) room = null;
    out.push(...here.map((part) => ({ part })));
    if (!away.has(box.round)) continue;
    if (!room || roundsOf(room) >= WORK_STEP) out.push({ room: (room = []) });
    room.push(box);
  }
  return [...out, ...led.map((part) => ({ part }))];
}
