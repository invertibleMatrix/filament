// @ts-check
// The query-map rail stands beside the transcript alone (the owner's of 10-31: "we have this scroller on the left to
// shift the transcript around, it's length should not go below the composer"): it ran the chat frame's height, down
// beside the dock under the transcript. It stands from the transcript's top to where it ends, read as the "↓ latest"
// pill reads it, shows only while the pointer is near the left edge beside it, and a rail shorter than its ticks keeps
// the current turn's tick in sight.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stubDocument } from "./helpers/dom-stub.js";

/** @type {ReturnType<typeof stubDocument>} */
let dom;
const g = /** @type {any} */ (globalThis);
const ADDED = ["requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver", "getComputedStyle", "localStorage", "sessionStorage"].filter((k) => !(k in g));
const hadResize = g.ResizeObserver;
/** Each ResizeObserver the page made, its callback and what it watches. @type {{ cb: Function, watched: any[] }[]} */
const observers = [];

before(() => {
  dom = stubDocument();
  g.requestAnimationFrame ||= () => 0;
  g.cancelAnimationFrame ||= () => {};
  g.IntersectionObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  g.ResizeObserver = class {
    /** @param {Function} cb */
    constructor(cb) {
      /** @type {any[]} */
      this.watched = [];
      observers.push({ cb, watched: this.watched });
    }
    /** @param {any} el */
    observe(el) { this.watched.push(el); }
    unobserve() {}
    disconnect() {}
  };
  g.getComputedStyle ||= () => ({});
  g.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
  g.sessionStorage ||= g.localStorage;
  Object.assign(g.window, { setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, getSelection: () => ({ toString: () => "", removeAllRanges() {}, rangeCount: 0 }) });
  const d = /** @type {any} */ (dom.document);
  d.addEventListener ||= () => {};
  d.removeEventListener ||= () => {};
});
after(() => {
  for (const k of ADDED) delete g[k];
  if (hadResize === undefined) delete g.ResizeObserver;
  else g.ResizeObserver = hadResize;
  dom.restore();
});

/** A chat's frame with its transcript laid out: 800px tall, a 40px band over the transcript and a 200px dock under it. */
async function laidOut() {
  const { createTimeline } = await import("../src/ui/harness/conversation/timeline.js");
  const host = /** @type {any} */ (document.createElement("div"));
  createTimeline(host, /** @type {any} */ ({}));
  const scroller = host.querySelector(".transcript");
  const rail = host.querySelector(".turn-nav");
  assert.ok(rail, "the rail");
  const watching = observers.find((o) => o.watched.includes(scroller));
  assert.ok(watching, "the transcript's box is watched");
  host.clientHeight = 800;
  scroller.offsetTop = 40;
  scroller.offsetHeight = 560;
  watching.cb([]);
  return { host, scroller, rail, watching };
}

// (fails before: yes — the rail stood from the frame's top to its foot, `top: 0; bottom: 0`, down beside the composer)
test("the rail stands from the transcript's top to where it ends, however tall the dock under it grows", async () => {
  const { scroller, rail, watching } = await laidOut();
  assert.equal(rail.style["--head-gap"], "40px");
  assert.equal(rail.style["--tail-gap"], "200px");
  // A long draft and the steer line: the dock grows to 290px, and the rail's foot rises with the transcript's end.
  scroller.offsetHeight = 470;
  watching.cb([]);
  assert.equal(rail.style["--tail-gap"], "290px");
  // The stylesheet stands the rail on them; without them, the frame's height as before.
  const css = readFileSync(new URL("../src/ui/harness.css", import.meta.url), "utf8");
  const rule = /\n\.turn-nav \{([^}]*)\}/.exec(css)?.[1] || "";
  assert.match(rule, /top: var\(--head-gap, 0px\);/);
  assert.match(rule, /bottom: var\(--tail-gap, 0px\);/);
  assert.doesNotMatch(rule, /\b(top|bottom): 0;/);
});

// (fails before: yes — the pointer by the dock's left edge showed the rail as it did beside the transcript)
test("the rail shows only while the pointer is near the left edge beside the transcript, not by the dock or the band over it", async () => {
  const { host, rail } = await laidOut();
  host.getBoundingClientRect = () => ({ top: 100, left: 300, right: 1200, bottom: 900, width: 900, height: 800 });
  /** @param {number} x @param {number} y frame's own */
  const at = (x, y) => {
    host.dispatch("pointermove", { clientX: 300 + x, clientY: 100 + y });
    return rail.classList.contains("armed");
  };
  assert.equal(at(20, 300), true, "beside the transcript");
  assert.equal(at(20, 41), true, "at its top");
  assert.equal(at(20, 599), true, "just above where it ends");
  assert.equal(at(20, 700), false, "beside the dock");
  assert.equal(at(20, 20), false, "over the band above it");
  assert.equal(at(120, 300), false, "away from the edge");
  host.dispatch("pointerleave");
  assert.equal(rail.classList.contains("armed"), false);
});

/** A rail of `n` turns laid out: each tick its own 10px, the column `shown` px tall. @param {number} n @param {number} shown */
async function railOf(n, shown) {
  const { createNavigator } = await import("../src/ui/harness/conversation/navigator.js");
  const nav = createNavigator({ onJump: () => {}, previewOf: () => ({ query: "", answer: "" }) });
  nav.setCount(n);
  const ticks = /** @type {any} */ (nav.el.querySelector(".nav-ticks"));
  const marks = /** @type {any[]} */ (Array.from(nav.el.querySelectorAll(".nav-tick")));
  marks.forEach((m, i) => Object.assign(m, { offsetTop: i * 10, offsetHeight: 10 }));
  Object.assign(ticks, { clientHeight: Math.min(shown, n * 10), scrollHeight: n * 10, scrollTop: 0 });
  return { nav, ticks, marks };
}

// (fails before: yes — the ticks kept their scroll, and on a rail shorter than them the current turn's tick stood off its end)
test("a rail shorter than its ticks keeps the current turn's tick in sight", async () => {
  // Eighty turns, twenty ticks shown: 800px of them in a 200px column.
  const { nav, ticks, marks } = await railOf(80, 200);
  assert.equal(marks.length, 80);
  nav.setActive(79);
  assert.equal(ticks.scrollTop, 600, "the latest turn's tick at the rail's foot");
  nav.setActive(65);
  assert.equal(ticks.scrollTop, 600, "a tick in sight moves nothing");
  nav.setActive(3);
  assert.equal(ticks.scrollTop, 6, "an early turn's tick at the rail's top, clear of the fade there");
  // The dock grows and the rail shortens under the current tick: it rises into sight.
  nav.setActive(10);
  assert.equal(ticks.scrollTop, 6);
  ticks.clientHeight = 100;
  nav.place(40, 290, 470);
  assert.equal(ticks.scrollTop, 34, "the current tick at the shorter rail's foot, clear of the fade there");
  assert.equal(nav.el.style["--tail-gap"], "290px");
  // (fails before: yes — the performance pass of 12-04 looked again only where the bands over and under the transcript
  // moved) The window shortened, the bands as they were: the rail shortens with the transcript, the tick kept in sight.
  ticks.clientHeight = 50;
  nav.place(40, 290, 420);
  assert.equal(ticks.scrollTop, 84, "the current tick at the foot of the rail the window left");
});

// (fails before: yes — the owner's of 12-01: a long chat's ticks shrank to their 2px floor, a filled block, and the
// column had no end to say there were more)
test("a long chat's rail shows twenty dots at most, each its own room, and fades at an end with more past it", async () => {
  const { nav, ticks } = await railOf(80, 200);
  const faded = () => [ticks.classList.contains("up"), ticks.classList.contains("down")];
  nav.setActive(0);
  assert.deepEqual(faded(), [false, true], "at the first turn: more below");
  nav.setActive(40);
  assert.deepEqual(faded(), [true, true], "in the middle: more both ways");
  // The current turn's dot stands clear of the 24px fades, which would dim it.
  assert.ok(400 >= ticks.scrollTop + 24 && 410 <= ticks.scrollTop + ticks.clientHeight - 24, `tick 40 at ${400 - ticks.scrollTop}px of 200`);
  nav.setActive(79);
  assert.deepEqual(faded(), [true, false], "at the latest: more above");
  // The person scrolls the column itself.
  ticks.scrollTop = 0;
  ticks.dispatch("scroll");
  assert.deepEqual(faded(), [false, true]);
  const short = await railOf(5, 200);
  short.nav.setActive(4);
  assert.deepEqual([short.ticks.classList.contains("up"), short.ticks.classList.contains("down")], [false, false], "a short chat: no fade");
  // Each a dot, the current one swelled; the stylesheet keeps each tick's 10px and shows twenty.
  const dots = /** @type {any[]} */ (Array.from(nav.el.querySelectorAll(".nav-dot")));
  assert.equal(dots.length, 80);
  assert.equal(dots[79].style.transform, "scale(1.75)");
  assert.ok(dots[79].classList.contains("current"));
  assert.equal(dots[78].style.transform, "scale(1.35)");
  assert.equal(dots[0].style.transform, "scale(1)");
  const css = readFileSync(new URL("../src/ui/harness.css", import.meta.url), "utf8");
  const rule = (/** @type {string} */ sel) => new RegExp(`\\n${sel.replace(".", "\\.")} \\{([^}]*)\\}`).exec(css)?.[1] || "";
  assert.match(rule(".nav-tick"), /flex: none; height: 10px;/, "a tick never shrinks");
  assert.match(rule(".nav-ticks"), /max-height: min\(calc\(100% - 96px\), 200px\);/, "twenty ticks of 10px at most");
  assert.match(rule(".nav-dot"), /height: 4px; width: 4px; border-radius: 50%;/);
  assert.match(css, /\n\.nav-ticks\.up \{ --fade-up: 24px; \}\n\.nav-ticks\.down \{ --fade-down: 24px; \}/, "the fades navigator.js keeps the current dot clear of");
});
