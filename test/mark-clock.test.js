// @ts-check
// One clock for what moves forever on the page off the compositor (pf-shimmer): a shimmer's sweep is paused as it
// starts and stepped 30 times a second while it moves, never while it stands, on its own phase; what the compositor
// moves, and what ends, runs as CSS runs it; what is cancelled or hidden is let go of.
// (fails before: yes — nothing stepped the page's forever marks: each ran on CSS's own clock, which restyles the page
// every frame while one runs — 157 restyles a second for four shimmers in a bare Electron page, 20 on the clock)
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MARK_STEP_MS, movingSpans, nextBeat, standingOf, startMarkClock } from "../src/ui/harness/lib/mark-clock.js";

/** gradient-flow as Chromium reads it: the sweep in the first half, standing in the second. */
const SWEEP = [
  { offset: 0, computedOffset: 0, easing: "steps(60)", backgroundPositionX: "100%", backgroundPositionY: "0%" },
  { offset: 0.5, computedOffset: 0.5, easing: "steps(60)", backgroundPositionX: "0%", backgroundPositionY: "0%" },
  { offset: 1, computedOffset: 1, easing: "steps(60)", backgroundPositionX: "0%", backgroundPositionY: "0%" },
];
const SPIN = [{ offset: 1, computedOffset: 1, easing: "steps(30)", transform: "rotate(360deg)" }];

/** A page as the clock reads it: its timeline moved by its timers, which run in order as the test moves time. */
function page() {
  /** @type {any[]} */
  const anims = [];
  /** @type {Record<string, ((e: any) => void)[]>} */
  const heard = {};
  /** @type {{ fn: () => void, at: number, id: number }[]} */
  let timers = [];
  let ids = 0;
  let asked = 0;
  const doc = {
    timeline: { currentTime: 5000 },
    visibilityState: "visible",
    getAnimations: () => anims.filter((a) => a.playState !== "idle"),
    addEventListener: (/** @type {string} */ type, /** @type {any} */ fn) => void (heard[type] ||= []).push(fn),
    removeEventListener: (/** @type {string} */ type, /** @type {any} */ fn) => void (heard[type] = (heard[type] || []).filter((f) => f !== fn)),
  };
  const target = {
    isConnected: true,
    getAnimations: () => {
      asked++;
      return anims.filter((a) => a.effect.target === target && a.playState !== "idle");
    },
  };
  /**
   * @param {string} name @param {any[]} keyframes
   * @param {{ duration?: number, iterations?: number, direction?: string, currentTime?: number, delay?: number }} [o]
   */
  const add = (name, keyframes, { duration = 4000, iterations = Infinity, direction = "normal", currentTime = 0, delay = 0 } = {}) => {
    const a = {
      animationName: name,
      playState: "running",
      playbackRate: 1,
      /** @type {number[]} */
      sets: [],
      _t: currentTime,
      get currentTime() {
        return this._t;
      },
      set currentTime(t) {
        this._t = t;
        this.sets.push(t);
      },
      pause() {
        this.playState = "paused";
      },
      play() {
        this.playState = "running";
      },
      effect: {
        target,
        pseudoElement: null,
        getTiming: () => ({ duration, iterations, direction, delay }),
        getComputedTiming: () => ({ duration }),
        getKeyframes: () => keyframes,
      },
    };
    anims.push(a);
    return a;
  };
  const clock = {
    now: () => doc.timeline.currentTime,
    setTimer: (/** @type {() => void} */ fn, /** @type {number} */ ms) => {
      const id = ++ids;
      timers.push({ fn, at: doc.timeline.currentTime + ms, id });
      return id;
    },
    clearTimer: (/** @type {number} */ id) => void (timers = timers.filter((t) => t.id !== id)),
  };
  /** Time moved on by `ms`, each timer due run at its time. @param {number} ms */
  const pass = (ms) => {
    const end = doc.timeline.currentTime + ms;
    for (;;) {
      timers.sort((x, y) => x.at - y.at);
      const next = timers[0];
      if (!next || next.at > end) break;
      timers.shift();
      doc.timeline.currentTime = next.at;
      next.fn();
    }
    doc.timeline.currentTime = end;
  };
  /** @param {any} a */
  const started = (a) => (heard.animationstart || []).forEach((fn) => fn({ target, animationName: a.animationName, pseudoElement: "" }));
  const hide = (/** @type {boolean} */ hidden) => {
    doc.visibilityState = hidden ? "hidden" : "visible";
    (heard.visibilitychange || []).forEach((fn) => fn({}));
  };
  return { doc, target, add, clock, pass, started, hide, timers: () => timers.length, asked: () => asked };
}

describe("the marks' clock", () => {
  test("where an animation's keyframes move: a sweep's first half, nothing for what the compositor moves, unsaid ends moving", () => {
    assert.deepEqual(movingSpans(SWEEP), [[0, 0.5]]);
    assert.equal(movingSpans(SPIN), null);
    assert.equal(movingSpans([{ offset: 0, opacity: "1" }, { offset: 1, opacity: "0.4" }]), null);
    assert.deepEqual(movingSpans([{ offset: 0.25, boxShadow: "a" }, { offset: 0.5, boxShadow: "b" }, { offset: 0.75, boxShadow: "b" }]), [[0, 0.5], [0.75, 1]]);
    /** @param {{ moving: boolean, wait: number }} s */
    const said = (s) => ({ moving: s.moving, wait: Math.round(s.wait * 1000) / 1000 });
    assert.deepEqual(said(standingOf(500, { duration: 4000, delay: 0, direction: "normal" }, [[0, 0.5]])), { moving: true, wait: 0 });
    assert.deepEqual(said(standingOf(2500, { duration: 4000, delay: 0, direction: "normal" }, [[0, 0.5]])), { moving: false, wait: 1500 });
    assert.deepEqual(said(standingOf(4500, { duration: 4000, delay: 0, direction: "alternate" }, [[0, 0.5]])), { moving: false, wait: 1500 }, "the second iteration plays back: its sweep is its second half");
    assert.equal(standingOf(6500, { duration: 4000, delay: 0, direction: "alternate" }, [[0, 0.5]]).moving, true);
    assert.equal(nextBeat(MARK_STEP_MS * 3 - 0.0001), MARK_STEP_MS * 4, "a beat a hair away is the one just struck");
    // The review of pf-shimmer: an iteration played back meets its spans in the other order, the next first.
    assert.deepEqual(said(standingOf(100, { duration: 1000, delay: 0, direction: "reverse" }, [[0, 0.2], [0.4, 0.6]])), { moving: false, wait: 300 });
    // ...and a property is read along its own keyframes: `left` moves the whole cycle though `top` stands between.
    assert.deepEqual(movingSpans([{ offset: 0, left: "0px", top: "0px" }, { offset: 0.25, top: "10px" }, { offset: 0.75, top: "10px" }, { offset: 1, left: "100px", top: "0px" }]), [[0, 1]]);
  });

  test("a shimmer is paused as the clock starts and stepped on the beat while it sweeps, set once as it stops, untouched while it stands", () => {
    const p = page();
    const shimmer = p.add("gradient-flow", SWEEP, { currentTime: 1010 });
    const stop = startMarkClock({ doc: p.doc, ...p.clock });
    assert.equal(shimmer.playState, "paused");
    p.pass(4000);
    // Its start, on the beat: 5000 - 1010 rounded to the nearest 1/30 s.
    const start = Math.round(3990 / MARK_STEP_MS) * MARK_STEP_MS;
    // Where in its cycle each set fell, to the microsecond: adding up thirds of a millisecond leaves a hair's error.
    const at = shimmer.sets.map((/** @type {number} */ t) => (Math.round(t * 1000) / 1000) % 4000);
    const sweeping = at.filter((/** @type {number} */ q) => q < 2000);
    const standing = at.filter((/** @type {number} */ q) => q >= 2000);
    assert.ok(sweeping.length >= 58 && sweeping.length <= 62, `the 2 s sweep on 30 beats a second: ${sweeping.length}`);
    assert.equal(standing.length, 1, `its last step set once at the first beat past the sweep, then nothing: ${standing}`);
    assert.ok(standing[0] - 2000 < MARK_STEP_MS);
    for (const t of shimmer.sets) assert.ok(Math.abs((((t + start) / MARK_STEP_MS) % 1) - Math.round(((t + start) / MARK_STEP_MS) % 1)) < 1e-6, "each set falls on the beat, its own phase kept");
    stop();
    assert.equal(shimmer.playState, "running", "a stop hands it back to CSS");
    assert.equal(p.timers(), 0);
  });

  test("what the compositor moves and what ends run as CSS runs them; a name the compositor moves is passed over unread after", () => {
    const p = page();
    const spin = p.add("spin", SPIN, { duration: 1000 });
    const flash = p.add("turn-hl", [{ offset: 0, backgroundColor: "a" }, { offset: 1, backgroundColor: "b" }], { iterations: 1 });
    startMarkClock({ doc: p.doc, ...p.clock });
    assert.deepEqual([spin.playState, flash.playState], ["running", "running"]);
    assert.equal(p.timers(), 0, "nothing to step: no timer");
    const again = p.add("spin", SPIN, { duration: 1000 });
    const asked = p.asked();
    p.started(again);
    assert.equal(p.asked(), asked, "a spinner's start reads nothing");
    assert.equal(again.playState, "running");
  });

  test("one that starts later is taken at its start; one cancelled or taken off the page is let go of, and the clock rests", () => {
    const p = page();
    startMarkClock({ doc: p.doc, ...p.clock });
    const late = p.add("gradient-flow", SWEEP);
    p.started(late);
    assert.equal(late.playState, "paused");
    p.pass(500);
    assert.ok(late.sets.length > 10);
    late.playState = "idle";
    p.pass(100);
    const n = late.sets.length;
    p.pass(4000);
    assert.equal(late.sets.length, n, "cancelled: never set again");
    assert.equal(p.timers(), 0, "and the clock rests");
    const gone = p.add("gradient-flow", SWEEP);
    p.started(gone);
    p.target.isConnected = false;
    p.pass(200);
    assert.equal(p.timers(), 0);
  });

  test("played again from outside, it is taken again; out of sight the clock lets everything go and takes what runs as the page shows", () => {
    const p = page();
    const shimmer = p.add("gradient-flow", SWEEP);
    startMarkClock({ doc: p.doc, ...p.clock });
    shimmer.play();
    p.pass(100);
    assert.equal(shimmer.playState, "paused", "a pause and play of every animation does not take it off the clock");
    p.hide(true);
    assert.equal(p.timers(), 0, "hidden: no timer");
    // harness.css cancels every animation out of sight; the page shown starts them anew.
    shimmer.playState = "idle";
    const shown = p.add("gradient-flow", SWEEP);
    p.hide(false);
    assert.equal(shown.playState, "paused");
    p.pass(100);
    assert.ok(shown.sets.length >= 3);
  });

  // The review of pf-shimmer: a page hidden and shown before it restyled keeps its animations, paused by the clock;
  // let go of as it hid, they stood still until drawn again.
  test("a page hidden and shown before CSS cancelled anything goes on stepping what it had", () => {
    const p = page();
    const shimmer = p.add("gradient-flow", SWEEP);
    startMarkClock({ doc: p.doc, ...p.clock });
    p.pass(100);
    p.hide(true);
    p.pass(500);
    const n = shimmer.sets.length;
    p.hide(false);
    p.pass(300);
    assert.equal(shimmer.playState, "paused");
    assert.ok(shimmer.sets.length >= n + 8, `stepped again: ${shimmer.sets.length - n} sets in 300 ms`);
  });

  // The review of pf-shimmer: the system's reduced motion turns every animation into one 0.01 ms run, in place; the
  // clock read it on, waking every few milliseconds to set what shows nothing.
  test("one made to end is handed back to CSS, and the clock rests", () => {
    const p = page();
    const shimmer = p.add("gradient-flow", SWEEP);
    startMarkClock({ doc: p.doc, ...p.clock });
    p.pass(100);
    shimmer.effect.getTiming = () => ({ duration: 0.01, iterations: 1, direction: "normal", delay: 0 });
    shimmer.effect.getComputedTiming = () => ({ duration: 0.01 });
    p.pass(100);
    assert.equal(shimmer.playState, "running");
    assert.equal(p.timers(), 0);
  });

  // The review of pf-shimmer: a timer's delay is whole milliseconds and its tick late by what the page was doing; a
  // tick set its own time, a hair before a beat showed the step before it and the next was skipped.
  test("a tick early or late shows its beat's step: a sweep's steps one after another, none twice, none skipped", () => {
    const p = page();
    const shimmer = p.add("gradient-flow", SWEEP);
    const jitter = [-0.6, 4, 11, 0, -0.3, 7];
    let i = 0;
    startMarkClock({ doc: p.doc, ...p.clock, setTimer: (fn, ms) => p.clock.setTimer(fn, Math.max(0, ms + jitter[i++ % jitter.length])) });
    p.pass(1900);
    const steps = shimmer.sets.map((/** @type {number} */ t) => Math.round(t / MARK_STEP_MS));
    assert.ok(steps.length > 40);
    assert.deepEqual(steps.slice(1).map((s, j) => s - steps[j]), steps.slice(1).map(() => 1));
  });

  test("the harness page starts the clock as it boots", () => {
    const app = readFileSync(new URL("../src/ui/harness/app.js", import.meta.url), "utf8");
    assert.match(app.slice(app.indexOf("async function boot()")), /^async function boot\(\) \{[^]*?watchTheme\(\);\n\s+startMarkClock\(\);/);
  });
});
