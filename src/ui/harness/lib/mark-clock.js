// @ts-check
// One clock for the marks that move forever on the page off the compositor (pf-shimmer): a gradient's sweep across a
// running label (background-position), a pulse's ring (box-shadow), a bar's slide (left). While any of them runs,
// Chromium restyles the page every frame its screen shows, whatever the animation's steps: four shimmers read 157
// restyles a second in a bare Electron page, 5.5% of the page's core and 4.3% of the GPU's (11-30), though none changes
// more than 30 times a second (test/forever-motion.test.js) and a shimmer stands still half its cycle. The clock pauses
// each such animation as it starts and sets its time itself: on each beat, 30 a second, while one of its properties
// moves, and not at all while they stand — 20 restyles a second, 2% and 2%; the perf drive's chat of four sub-agents at
// work, 1318 restyles in 8 s → 343, the page's core 22% → 13%. Each keeps its own keyframes and timing, its phase moved
// at most half a beat onto the clock's: steps on the beat (a shimmer's, 60 in 2 s) show as CSS shows them; a step off
// it (a pulse's 37.5 ms) is sampled on the beat, as a 60 Hz screen samples it. What the compositor moves (a transform,
// an opacity) costs the page's thread nothing and runs as CSS runs it, and so does what ends: one made to end — the
// system's reduced motion, which turns every animation into one short run — is handed back. One played again from
// outside — a draw that puts an animation on its time (ui/lib/dom.js `keepTime`) — is taken anew at the clock's next
// tick, at the time it was put on.

/** The clock's beat: the most a forever mark changes in a second. */
export const MARK_STEP_MS = 1000 / 30;
/** How near an edge — a span's, an iteration's — a time is at it, ms: adding up a beat's thirds of a millisecond leaves a hair. */
const EDGE_MS = 1e-6;
/** What the compositor moves without the page's thread: an animation of these alone runs as CSS runs it. */
const COMPOSITED = new Set(["transform", "translate", "rotate", "scale", "opacity", "filter", "backdropFilter"]);
/** A keyframe's own fields, not properties it sets. */
const NOT_PROPERTIES = new Set(["offset", "computedOffset", "easing", "composite"]);

/** Spans of progress, in order, those that touch made one. @param {[number, number][]} spans @returns {[number, number][]} */
const merged = (spans) => {
  /** @type {[number, number][]} */
  const out = [];
  for (const [a, b] of [...spans].filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
};

/**
 * Where an animation's keyframes move, as spans of its iteration's progress (0 to 1); null where nothing of it is off
 * the compositor. Each property is read along the keyframes that set it: between two whose values differ it moves,
 * between equal ones it stands, and where its first or last leaves the start or the end of the iteration unsaid it
 * moves there.
 * @param {readonly Record<string, unknown>[]} keyframes
 * @returns {[number, number][] | null}
 */
export function movingSpans(keyframes) {
  /** @param {Record<string, unknown>} k */
  const at = (k) => Number(k.computedOffset ?? k.offset);
  const props = new Set(keyframes.flatMap((k) => Object.keys(k).filter((p) => !NOT_PROPERTIES.has(p))));
  if (![...props].some((p) => !COMPOSITED.has(p))) return null;
  /** @type {[number, number][]} */
  const spans = [];
  for (const p of props) {
    const own = keyframes.filter((k) => p in k);
    if (at(own[0]) > 0) spans.push([0, at(own[0])]);
    for (let i = 0; i + 1 < own.length; i++) if (String(own[i][p]) !== String(own[i + 1][p])) spans.push([at(own[i]), at(own[i + 1])]);
    if (at(own[own.length - 1]) < 1) spans.push([at(own[own.length - 1]), 1]);
  }
  return merged(spans);
}

/**
 * Where an animation stands at its time `t` (ms since it started): whether it moves now, and how long until it next
 * does where it stands — its iteration played forwards or back as its direction says.
 * @param {number} t @param {{ duration: number, delay: number, direction: string }} timing @param {[number, number][]} spans
 */
export function standingOf(t, timing, spans) {
  const d = timing.duration;
  if (!spans.length) return { moving: false, wait: Infinity };
  const local = t - timing.delay + EDGE_MS;
  const k = Math.floor(local / d);
  const q = local - k * d;
  /** Whether iteration `i` plays backwards. @param {number} i */
  const back = (i) => timing.direction === "reverse" || (timing.direction === "alternate" && i % 2 === 1) || (timing.direction === "alternate-reverse" && i % 2 === 0);
  /** The spans of iteration `i` in its own time, as it plays, the first first. @param {number} i @returns {[number, number][]} */
  const timed = (i) => merged(spans.map(([a, b]) => (back(i) ? [(1 - b) * d, (1 - a) * d] : [a * d, b * d])));
  if (local < 0) return { moving: false, wait: -local + timed(0)[0][0] + EDGE_MS };
  const now = timed(k);
  if (now.some(([a, b]) => q >= a && q < b)) return { moving: true, wait: 0 };
  const later = now.find(([a]) => a > q);
  return { moving: false, wait: (later ? later[0] - q : d - q + timed(k + 1)[0][0]) + EDGE_MS };
}

/**
 * The clock's next beat after `at` on the document's timeline: one a hair away, which rounding puts there, is the
 * beat just struck, and the next is taken. @param {number} at
 */
export const nextBeat = (at) => {
  const next = (Math.floor(at / MARK_STEP_MS) + 1) * MARK_STEP_MS;
  return next - at < 1 ? next + MARK_STEP_MS : next;
};

/**
 * An animation the clock drives: its start on the document's timeline, on the clock's beat, and where it moves.
 * @typedef {{ start: number, spans: [number, number][], settled: boolean }} Driven
 */

/**
 * The clock on a document: an animation that starts forever and moves off the compositor is taken as it starts, and so
 * is any running as the clock starts or as the page shows again. Out of sight it waits: what CSS cancelled meanwhile
 * (harness.css `data-out-of-sight`) is let go of as the page shows, what it did not goes on at its phase. → its stop,
 * which hands each back to CSS. `now`: the time on the document's timeline now — performance's clock, which it counts
 * from; its own `currentTime` is the last frame's.
 * @param {{ doc?: any, now?: () => number, setTimer?: (fn: () => void, ms: number) => unknown, clearTimer?: (t: any) => void }} [o]
 */
export function startMarkClock({ doc = globalThis.document, now = () => performance.now(), setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (t) => clearTimeout(t) } = {}) {
  if (!doc?.timeline || typeof doc.getAnimations !== "function") return () => {};
  /** A CSS animation as the page gives it (a CSSAnimation): its effect's target, its name. @type {Map<any, Driven>} */
  const driven = new Map();
  /** Where the animations of each name move, read off the first of the name: null for one the compositor moves. @type {Map<string, [number, number][] | null>} */
  const kinds = new Map();
  /** @type {unknown} */
  let timer = null;
  /** @param {any} a */
  const forever = (a) => {
    const t = a.effect?.getTiming?.();
    return t?.iterations === Infinity && Number(t.duration) > 0 && (a.playbackRate ?? 1) === 1;
  };
  /** A CSS animation's spans, by its name: read once, running or not, ended or forever, so a name the compositor moves is passed over unread after. @param {any} a */
  const spansOf = (a) => {
    const name = String(a.animationName);
    if (!kinds.has(name)) kinds.set(name, movingSpans(a.effect?.getKeyframes?.() ?? []));
    return kinds.get(name) ?? null;
  };
  /** A CSS animation that runs forever off the compositor, CSS's to give: a transition or a script's is not. @param {any} a */
  const takeable = (a) => typeof a.animationName === "string" && !!spansOf(a) && !driven.has(a) && a.playState === "running" && forever(a);
  /**
   * The ones of `list` the clock takes, each paused onto the beat at most half a step from where it was, so its steps
   * fall on the ticks. Each is read before any is paused: a read after a pause would restyle the page once for each.
   * @param {Iterable<any>} list @returns {number} how many it took
   */
  const take = (list) => {
    const at = now();
    /** @type {[any, number][]} */
    const fresh = [];
    for (const a of list) if (takeable(a)) fresh.push([a, Math.round((at - (Number(a.currentTime) || 0)) / MARK_STEP_MS) * MARK_STEP_MS]);
    for (const [a, start] of fresh) {
      a.pause();
      driven.set(a, { start, spans: /** @type {[number, number][]} */ (spansOf(a)), settled: false });
    }
    return fresh.length;
  };
  const tick = () => {
    timer = null;
    if (doc.visibilityState === "hidden") return;
    const at = now();
    let wake = Infinity;
    /** @type {any[]} */
    const handBack = [];
    /** @type {any[]} */
    const again = [];
    /** @type {[any, number][]} */
    const sets = [];
    // Every animation read before any is written: a read after a write would restyle the page once for each.
    for (const a of [...driven.keys()]) {
      if (a.playState === "idle" || !a.effect?.target?.isConnected) {
        driven.delete(a);
        continue;
      }
      if (!forever(a)) {
        // Made to end (the system's reduced motion turns each into one short run): CSS's again.
        driven.delete(a);
        if (a.playState === "paused") handBack.push(a);
        continue;
      }
      const d = /** @type {Driven} */ (driven.get(a));
      if (a.playState === "running") {
        // Played again from outside (a draw that put it on its time, a pause and play of every animation): on the
        // clock again, at its phase now.
        d.start = Math.round((at - (Number(a.currentTime) || 0)) / MARK_STEP_MS) * MARK_STEP_MS;
        d.settled = false;
        again.push(a);
      }
      // Its time at the beat this tick stands nearest: a tick a hair early or late — a timer's delay is whole
      // milliseconds, and late by what the page was doing — still shows the step of its beat.
      const t = Math.round((at - d.start) / MARK_STEP_MS) * MARK_STEP_MS + EDGE_MS;
      const own = a.effect.getTiming();
      const duration = Number(a.effect.getComputedTiming?.().duration ?? own.duration);
      const s = standingOf(t, { duration, delay: Number(own.delay) || 0, direction: String(own.direction || "normal") }, d.spans);
      // A span's last step is set at the first beat past it, and then nothing until the next span.
      if (s.moving || !d.settled) sets.push([a, t]);
      d.settled = !s.moving;
      wake = Math.min(wake, s.moving ? nextBeat(at) : d.start + t + s.wait);
    }
    for (const a of handBack) a.play();
    for (const a of again) a.pause();
    for (const [a, t] of sets) a.currentTime = t;
    if (driven.size && wake < Infinity) timer = setTimer(tick, Math.max(1, Math.ceil(wake - at)));
  };
  const soon = () => {
    if (timer !== null) clearTimer(timer);
    timer = setTimer(tick, 0);
  };
  /** @param {any} e */
  const started = (e) => {
    const target = e?.target;
    if (!target?.getAnimations || kinds.get(String(e.animationName)) === null) return;
    const pseudo = e.pseudoElement || null;
    const mine = (pseudo ? target.getAnimations({ subtree: true }) : target.getAnimations()).filter(
      (/** @type {any} */ a) => a.animationName === e.animationName && a.effect?.target === target && (a.effect?.pseudoElement || null) === pseudo,
    );
    if (take(mine)) soon();
  };
  const sight = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (doc.visibilityState === "hidden") return;
    // What CSS cancelled while out of sight is let go of at the tick; what it did not goes on at its phase.
    take(doc.getAnimations());
    if (driven.size) soon();
  };
  doc.addEventListener("animationstart", started, true);
  doc.addEventListener("visibilitychange", sight);
  if (take(doc.getAnimations())) soon();
  return () => {
    doc.removeEventListener("animationstart", started, true);
    doc.removeEventListener("visibilitychange", sight);
    if (timer !== null) clearTimer(timer);
    timer = null;
    for (const a of driven.keys()) if (a.playState === "paused") a.play();
    driven.clear();
  };
}
