// @ts-check
// The strip under the message box holds one line (the owner's of 12-08, a turn running in a wide window: "the token,
// the cache and spend chips are not on the same line"). The status, the branch with its line counts and the meters
// were wider than the strip, which sent the meters under the rest. Now it folds by the room it finds, as the typing row
// does (composer/bar-fit.js): while it is wider than its room one part more gives up its words, in STRIP_FOLDS' order,
// down to one glyph per chip; only past the last fold does the right group go under the left.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STRIP_FOLDS, foldToFit } from "../src/ui/harness/composer/bar-fit.js";
import { stubDocument } from "./helpers/dom-stub.js";
import { createComposer } from "../src/ui/harness/composer/composer.js";

const g = /** @type {any} */ (globalThis);
const css = (/** @type {string} */ f) => readFileSync(new URL(`../src/ui/${f}`, import.meta.url), "utf8");

/** What each fold gives back, in pixels, and the strip's whole width with nothing folded. */
const SAVES = { status: 90, diff: 70, place: 110, speed: 60, more: 80, cache: 60, spend: 45 };
const WHOLE = 960;

/** A ResizeObserver the test drives. */
function watcher() {
  /** @type {any[]} */
  const made = [];
  class Observer {
    /** @param {(moved: any[]) => void} cb */
    constructor(cb) {
      this.cb = cb;
      /** @type {any[]} */
      this.seen = [];
      made.push(this);
    }
    /** @param {any} el */
    observe(el) { this.seen.push(el); }
    disconnect() {}
  }
  return { Observer, made };
}

/** Lays the strip out as a browser would, on one line: its meters end where its parts, less what its folds give back,
 *  end. @param {any} strip @param {number} room */
function laidOut(strip, room) {
  let width = room;
  const ends = () => WHOLE - STRIP_FOLDS.reduce((s, f) => s + (strip.classList.contains(`fold-${f}`) ? SAVES[/** @type {keyof typeof SAVES} */ (f)] : 0), 0);
  strip.getBoundingClientRect = () => ({ left: 0, right: width, width });
  const parts = Array.from(strip.children);
  parts.forEach((p, i) => (p.getBoundingClientRect = () => (i === parts.length - 1 ? { left: ends() - 200, right: ends(), width: 200 } : { left: 0, right: 0, width: 0 })));
  return { resize: (/** @type {number} */ w) => void (width = w) };
}
const folded = (/** @type {any} */ strip) => STRIP_FOLDS.filter((f) => strip.classList.contains(`fold-${f}`));

// (fails before: yes — the lower strip wrapped with the status and meter labels still visible)
test("the strip folds its chips to icons from left to right", () => {
  assert.deepEqual([...STRIP_FOLDS], ["status", "diff", "place", "speed", "more", "cache", "spend"]);
});

// (fails before: yes — nothing watched the strip; it wrapped as soon as it was short of room)
test("the composer folds its strip by the room it finds, one part more as room runs out, the last first as it comes back; past the last it may wrap", () => {
  const doc = stubDocument();
  const before = g.ResizeObserver;
  const { Observer, made } = watcher();
  g.ResizeObserver = Observer;
  try {
    const host = /** @type {any} */ (doc.document.createElement("div"));
    createComposer(host, { onSend: () => true, onStop: () => {}, getChat: () => ({ chainId: "c1", turns: [] }) });
    const strip = host.querySelector(".composer-strip");
    const watch = made.find((o) => o.seen.includes(strip));
    assert.ok(watch, "the strip is watched");
    for (const part of ["session-extras", "grow", "slot-meters"])
      assert.ok(watch.seen.some((/** @type {any} */ n) => n.classList?.contains(part)), `and its ${part}`);
    const room = laidOut(strip, 1000);
    watch.cb([{ target: strip }]);
    assert.deepEqual(folded(strip), [], "room enough: every word");
    let used = WHOLE;
    for (const [i, fold] of STRIP_FOLDS.entries()) {
      room.resize(used - 2);
      watch.cb([{ target: strip }]);
      assert.deepEqual(folded(strip), STRIP_FOLDS.slice(0, i + 1), `then ${fold} folds`);
      assert.equal(strip.classList.contains("is-squeezed"), false);
      used -= SAVES[fold];
    }
    room.resize(used - 2);
    watch.cb([{ target: strip }]);
    assert.deepEqual(folded(strip), [...STRIP_FOLDS], "every chip is folded");
    assert.equal(strip.classList.contains("is-squeezed"), true, "past the last fold: it may wrap");
    room.resize(890);
    watch.cb([{ target: strip }]);
    assert.deepEqual(folded(strip), ["status"], "room back: the last folded come back first");
    assert.equal(strip.classList.contains("is-squeezed"), false);
  } finally {
    g.ResizeObserver = before;
    doc.restore();
  }
});

test("the typing row keeps its own folds", () => {
  const doc = stubDocument();
  try {
    const host = /** @type {any} */ (doc.document.createElement("div"));
    createComposer(host, { onSend: () => true, onStop: () => {}, getChat: () => ({ chainId: "c1", turns: [] }) });
    const strip = host.querySelector(".composer-strip");
    const bar = host.querySelector(".composer-bar");
    laidOut(strip, 400);
    const fit = foldToFit(strip, { Observer: undefined, folds: STRIP_FOLDS });
    assert.equal(fit.fit(), STRIP_FOLDS.length);
    assert.equal(bar.classList.contains("fold-mode"), false, "the strip's folds are its own");
  } finally {
    doc.restore();
  }
});

// (fails before: yes — the strip wrapped as soon as it was short of room, and its status could shrink under its words)
test("one line until the last fold, each part at its own width; compact chips retain their glyphs", () => {
  const inst = css("harness/instruments.css");
  assert.match(inst, /\n\.composer-strip \{ gap: 4px; flex-wrap: nowrap; row-gap: 2px; \}\n\.composer-strip\.is-squeezed \{ flex-wrap: wrap; \}/);
  assert.match(inst, /\n\.composer-strip:not\(\.is-squeezed\) \.status-capsule \{ flex-shrink: 0; \}/, "the status never shrinks under its words");
  assert.match(inst, /\n\.composer-strip \.session-extras \{ gap: 2px; flex: 1 0 auto; min-width: auto; \}/);
  assert.match(inst, /\n\.composer-strip\.fold-diff \.c-diff, \.composer-strip\.fold-more \.widget-pill\.is-named \.widget-more:not\(:empty\) \{ display: none; \}/);
  // The branch's chip has no aria-label: folded, its name leaves the eye, not a screen reader.
  assert.match(inst, /\n\.composer-strip\.fold-place \.place-chip \.place-name \{\n {2}position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset\(50%\);/);
  assert.match(inst, /\n\.composer-strip\.fold-place \.place-chip :is\(\.place-ahead, \.place-more\) \{ display: none; \}/);
  assert.match(inst, /\.composer-strip\.fold-status \.status-capsule :is\(\.sc-lead, \.sc-rule, \.sc-more\) \{ display: none; \}/);
  for (const meter of ["speed", "cache", "spend"])
    assert.ok(inst.includes(`.composer-strip.fold-${meter} .widget-${meter} :is(.widget-label, .widget-value, .widget-more)`), meter);
});
