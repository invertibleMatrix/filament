// @ts-check
// HarnessV3-Responsiveness R4 (2026-10-01): opening a session asked, at once, for every history turn's cards (its
// run's events) and its changes — up to 120 requests for a 60-turn page — and the browser's six connections to
// Filament queued the page's own clicks (a compaction widget's tabs, a sub-agent window) behind them. Now a turn loads
// when its row comes within a screen of view, two fetches at a time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createFetchQueue } from "../src/ui/harness/lib/fetch-queue.js";
import { stubDocument } from "./helpers/dom-stub.js";

const tick = () => new Promise((r) => setImmediate(r));

// (fails before: there was no queue)
test("the queue never runs more than its limit at once, and starts them in order", async () => {
  const q = createFetchQueue(2);
  let running = 0, most = 0;
  /** @type {number[]} */
  const started = [];
  /** @type {(() => void)[]} */
  const finish = [];
  const jobs = Array.from({ length: 6 }, (_, i) =>
    q.run(() => {
      started.push(i);
      running++;
      most = Math.max(most, running);
      return new Promise((r) => finish.push(() => { running--; r(i); }));
    }),
  );
  await tick();
  assert.deepEqual(started, [0, 1], "two start, four wait");
  assert.equal(q.active, 2);
  assert.equal(q.waiting, 4);
  while (finish.length) {
    /** @type {() => void} */ (finish.shift())();
    await tick();
    await tick();
  }
  assert.deepEqual(await Promise.all(jobs), [0, 1, 2, 3, 4, 5], "each gets its own answer");
  assert.deepEqual(started, [0, 1, 2, 3, 4, 5], "in the order asked");
  assert.equal(most, 2, "never more than two at once");
  assert.equal(q.active, 0);
});

test("a job that fails, or throws, frees its slot and says so to its caller alone", async () => {
  const q = createFetchQueue(1);
  const a = q.run(() => Promise.reject(new Error("gone")));
  const b = q.run(() => {
    throw new Error("threw");
  });
  const c = q.run(() => "ok");
  await assert.rejects(a, /gone/);
  await assert.rejects(b, /threw/);
  assert.equal(await c, "ok", "the next job still ran");
  assert.equal(q.active, 0);
  assert.equal(q.waiting, 0);
});

test("a limit below one is one", async () => {
  const q = createFetchQueue(0);
  /** @type {(() => void)[]} */
  const finish = [];
  q.run(() => new Promise((r) => finish.push(() => r(undefined))));
  q.run(() => new Promise((r) => finish.push(() => r(undefined))));
  await tick();
  assert.equal(q.active, 1);
  finish.forEach((f) => f());
});

// (fails before: render called historyCards and attachTree for every turn it drew)
test("the timeline loads a history turn's cards and changes only when its row nears the screen, through the queue", () => {
  const src = readFileSync("src/ui/harness/conversation/timeline.js", "utf8");
  // A full render draws each shown turn through `drawTurn`, which a past turn whose work has come is drawn by again.
  const full = src.slice(src.indexOf("    render(c) {"), src.indexOf("    /** The folder chip changed outside the chooser"));
  assert.match(full, /const shown = turns\.slice\(hidden\);[\s\S]{0,800}for \(const turn of shown\) drawTurn\(c, turn, rows\);/);
  const render = full + src.slice(src.indexOf("  function drawTurn(c, turn, rows = null) {"), src.indexOf("  function heldWork(c, turn) {"));
  assert.ok(render.length > 3000, "found render and drawTurn");
  assert.match(render, /whenNear\(v\.root, \(\) => historyCards\(turn\)\)/);
  assert.match(render, /whenNear\(v\.root, \(\) => attachTree\(/);
  assert.doesNotMatch(render.replace(/whenNear\(v\.root, \(\) => (historyCards|attachTree)\(/g, ""), /\b(historyCards|attachTree)\(/, "no direct call left in render");
  assert.match(src, /const cardQueue = createFetchQueue\(2\);/);
  assert.match(src, /new IntersectionObserver\([\s\S]{0,700}rootMargin: "100% 0px"/);
  // A row let go drops its waiting loads (`takeRowApart`, by which `dropView` and `letDrawingGo` let each go); a row kept,
  // still watched, has them asked again once.
  const apart = src.slice(src.indexOf("  function takeRowApart(turn, v, later = false) {"), src.indexOf("  function dropView(turn, v, drawn = view, later = false) {"));
  assert.match(apart, /nearScreen\?\.unobserve\(v\.root\);\n\s+loadsOf\.delete\(v\.root\);/);
  assert.match(src, /function dropView\(turn, v, drawn = view, later = false\) \{\n\s+takeRowApart\(turn, v, later\);/, "a row dropped");
  assert.match(src, /for \(const \[t, v\] of drawn\) \{\n\s+takeRowApart\(t, v\);/, "a chat's drawing let go");
  assert.match(src, /if \(had\) \{\s+\/\/ [^\n]+\n\s+loadsOf\.delete\(v\.root\);/);
});

// (fails before: yes — the outside review's #20: Find read only the runs already read or on their way, so a history
// turn whose row had not come near the screen had no cards for Find to search)
test("Find reads every drawn history turn's cards, near the screen or not, through the queue two at a time, and once", async () => {
  const g = /** @type {any} */ (globalThis);
  const added = ["requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver", "ResizeObserver", "getComputedStyle", "localStorage", "sessionStorage"].filter((k) => !(k in g));
  const dom = stubDocument();
  const fetchWas = g.fetch;
  const observerWas = g.IntersectionObserver;
  /** The rows watched for the screen, none of which ever comes near it. @type {Set<any>} */
  const watched = new Set();
  g.requestAnimationFrame ||= () => 0;
  g.cancelAnimationFrame ||= () => {};
  g.IntersectionObserver = class { observe(/** @type {any} */ el) { watched.add(el); } unobserve(/** @type {any} */ el) { watched.delete(el); } disconnect() {} };
  g.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  g.getComputedStyle ||= () => ({});
  g.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
  g.sessionStorage ||= g.localStorage;
  Object.assign(g.window, { setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, getSelection: () => ({ toString: () => "", removeAllRanges() {}, rangeCount: 0 }) });
  const d = /** @type {any} */ (dom.document);
  d.addEventListener ||= () => {};
  d.removeEventListener ||= () => {};
  /** The runs asked for, and how many reads were out at once at most. @type {string[]} */
  const asked = [];
  let out = 0;
  let most = 0;
  g.fetch = async (/** @type {string} */ url) => {
    const m = /\/runs\/([^/]+)\/events\?since=(\d+)/.exec(String(url));
    if (m) asked.push(m[1]);
    out++;
    most = Math.max(most, out);
    await tick();
    out--;
    // Each run read a file named after it.
    const events = m && Number(m[2]) === 0
      ? [{ n: 1, type: "round-start", round: 1 }, { n: 2, type: "tool-start", round: 1, name: "read", id: "c1", args: `notes-of-${m[1]}.md` }, { n: 3, type: "tool-end", round: 1, id: "c1", ok: true }]
      : [];
    return { ok: true, status: 200, json: async () => ({ events, totals: { files: 0 } }) };
  };
  try {
    const { createTimeline } = await import("../src/ui/harness/conversation/timeline.js");
    const root = /** @type {any} */ (document.createElement("div"));
    document.body.append(root);
    const tl = createTimeline(root, /** @type {any} */ ({}));
    const turns = [1, 2, 3, 4, 5].map((n) => /** @type {any} */ ({ n, turnId: `t${n}`, past: true, history: true, status: "done", runId: `run${n}`, blocks: [{ type: "text", text: `Answer ${n}.` }], steers: [], segments: [], boundaries: [], boundariesAfter: [], startedAt: n }));
    /** The turns' rows still watched for the screen. */
    const rowsWatched = () => [...watched].filter((el) => el.tagName === "SECTION" && el.classList.contains("turn"));
    tl.render(/** @type {any} */ ({ chainId: "c-far", turns, live: null }));
    await tick();
    assert.equal(rowsWatched().length, 5, "each row waits for the screen");
    assert.deepEqual(asked, [], "drawn far from the screen: no run read");
    assert.ok(!/notes-of-run3/.test(String(root.textContent)), "nor its cards");
    const brought = await tl.readWork();
    assert.deepEqual([...asked].sort(), ["run1", "run2", "run3", "run4", "run5"], "each run read once");
    assert.equal(most, 2, "through the queue, two at a time");
    assert.equal(brought, 5, "each turn counted: Find searches again");
    assert.ok(turns.every((t) => t.aligned?.byRound.get(1)?.tools.has("c1")), "each turn holds its cards");
    assert.match(String(root.textContent), /notes-of-run3\.md/, "drawn on its row, where Find searches");
    assert.equal(rowsWatched().length, 0, "no row waits for the screen to read them again");
    assert.deepEqual([await tl.readWork(), asked.length], [0, 5], "Find opened again: nothing new, nothing read");
    tl.foldWork();
  } finally {
    g.fetch = fetchWas;
    for (const k of added) delete g[k];
    if (observerWas) g.IntersectionObserver = observerWas;
    dom.restore();
  }
});
