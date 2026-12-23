// @ts-check
// The right bar's tab a website fills (src/ui/harness/panes/host-pane.js): where its stage stands and what lies over it,
// as the website is told of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSitePane, slotOf } from "../src/ui/harness/panes/host-pane.js";

const box = (/** @type {number[]} */ [x, y, width, height]) => ({ getBoundingClientRect: () => ({ left: x, top: y, width, height }) });
/** @param {{ at?: number[], over?: number[][], hidden?: boolean, inert?: boolean, away?: boolean, dim?: boolean }} o */
const page = ({ at = [100, 50, 400, 300], over = [], hidden = false, inert = false, away = false, dim = false } = {}) => ({
  stage: { ...box(at), isConnected: true, checkVisibility: () => !hidden, closest: () => (inert ? {} : null), contains: () => false },
  doc: { visibilityState: away ? "hidden" : "visible", querySelectorAll: () => over.map(box), querySelector: () => (dim ? {} : null) },
});
const slot = (/** @type {any} */ o) => {
  const p = page(o);
  return slotOf(p.stage, p.doc);
};

test("the stage is told where it stands, in whole pixels", () => {
  assert.deepEqual(slot({ at: [100.4, 50.6, 400.2, 300.5] }), { shown: true, x: 100, y: 51, width: 400, height: 301, covered: false, over: [] });
});

test("a menu over it is told as the part of it that lies over; one beside it is not", () => {
  assert.deepEqual(slot({ over: [[50, 20, 100, 100], [600, 0, 50, 50]] }), { shown: true, x: 100, y: 50, width: 400, height: 300, covered: true, over: [{ x: 100, y: 50, width: 50, height: 70 }] });
  assert.deepEqual(slot({ dim: true }), { shown: true, x: 100, y: 50, width: 400, height: 300, covered: true, over: [{ x: 100, y: 50, width: 400, height: 300 }] }, "a tip's shade covers all of it");
});

test("hidden, under a screen, too small or gone, it shows nothing", () => {
  for (const o of [{ hidden: true }, { inert: true }, { away: true }, { at: [0, 0, 4, 300] }]) assert.deepEqual(slot(o), { shown: false }, JSON.stringify(o));
  assert.deepEqual(slotOf({ ...page().stage, isConnected: false }, page().doc), { shown: false });
  assert.deepEqual(slotOf(null, page().doc), { shown: false });
});

test("the website is told of a place once, and again when asked anew", () => {
  /** @type {any[]} */
  const said = [];
  /** @type {(() => void)[]} */
  const frames = [];
  const pane = createSitePane({ say: (s) => said.push(s.shown), w: { document: page().doc, performance: { now: () => 0 }, requestAnimationFrame: (/** @type {() => void} */ f) => frames.push(f) } });
  const drawn = () => frames.splice(0).forEach((f) => f());
  pane.check();
  pane.check();
  assert.equal(frames.length, 1, "looked at once a frame");
  drawn();
  pane.check();
  drawn();
  assert.deepEqual(said, [false]);
  pane.again();
  drawn();
  assert.deepEqual(said, [false, false]);
});
