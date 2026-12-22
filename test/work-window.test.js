// @ts-check
// A long turn's work on the page (the bug hunt of 12-22): a turn that worked for hours kept a row for each of its calls
// drawn until it ended, 119,000 elements after nine hours, and every event of it went over them all. Its newest rounds
// stand now, the ones before come back with Show earlier work. The rules, then the real timeline on the stub document.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { longWork, workAway, workBack, workEnds, WORK_KEPT, WORK_MORE, WORK_STEP } from "../src/ui/harness/lib/work-window.js";

/** @param {number} n @param {number} [rounds] */
const boxesOf = (n, rounds = 1) => Array.from({ length: n }, (_, i) => ({ round: i * rounds + 1, rounds }));
const LONG = WORK_KEPT + WORK_STEP + 1;

describe("the rule", () => {
  test("a turn lets nothing go until it is long, then all but its newest rounds", () => {
    assert.equal(workAway(boxesOf(LONG - 1)), null);
    assert.equal(workAway(boxesOf(LONG))?.size, WORK_STEP + 1);
    assert.ok(!workAway(boxesOf(LONG))?.has(WORK_STEP + 2), "the first one kept");
  });
  test("it moves on a step at a time, not at each round", () => {
    const away = workAway(boxesOf(LONG));
    assert.deepEqual(workAway(boxesOf(LONG + WORK_STEP), away), away);
    assert.equal(workAway(boxesOf(LONG + WORK_STEP + 1), away)?.size, 2 * (WORK_STEP + 1));
  });
  test("a turn whose every box was let go starts over at its newest", () => {
    const all = new Set(boxesOf(200).map((b) => b.round));
    assert.equal(workAway(boxesOf(200), all)?.size, 200 - WORK_KEPT);
  });
  test("asked for, the rounds before the first one drawn come back, the oldest last", () => {
    const boxes = boxesOf(300);
    const away = /** @type {Set<number>} */ (workAway(boxes));
    const once = /** @type {Set<number>} */ (workBack(boxes, away, WORK_MORE));
    assert.deepEqual([once.size, once.has(140), once.has(141)], [140, true, false]);
    const twice = /** @type {Set<number>} */ (workBack(boxes, once, WORK_MORE));
    assert.equal(workBack(boxes, twice, WORK_MORE), null, "the last of them");
  });
  test("work with no word between ends its boxes on the way, in a long turn alone", () => {
    const rounds = Array.from({ length: LONG }, (_, i) => i + 1);
    assert.deepEqual(workEnds(rounds), [20, 40, 60, 80]);
    assert.deepEqual(workEnds(rounds.slice(1)), []);
    assert.equal(longWork(LONG - 1), false);
  });
});

/** @type {ReturnType<typeof stubDocument>} */
let dom;
/** @type {any} */
let tl;
/** @type {any} */
let host;
/** @type {typeof import("../src/ui/harness/lib/labels.js").alignEvents} */
let alignEvents;
const g = /** @type {any} */ (globalThis);
const ADDED = ["requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver", "ResizeObserver", "getComputedStyle", "localStorage", "sessionStorage"].filter((k) => !(k in g));

before(async () => {
  dom = stubDocument();
  g.requestAnimationFrame ||= () => 0;
  g.cancelAnimationFrame ||= () => {};
  g.IntersectionObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  g.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  g.getComputedStyle ||= () => ({});
  g.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
  g.sessionStorage ||= g.localStorage;
  Object.assign(g.window, { setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, getSelection: () => ({ toString: () => "", removeAllRanges() {}, rangeCount: 0 }) });
  const d = /** @type {any} */ (dom.document);
  d.addEventListener ||= () => {};
  d.removeEventListener ||= () => {};
  ({ alignEvents } = await import("../src/ui/harness/lib/labels.js"));
  const { createTimeline } = await import("../src/ui/harness/conversation/timeline.js");
  host = document.createElement("div");
  tl = createTimeline(host, /** @type {any} */ ({ onPauseChange() {} }));
});
after(() => {
  for (const k of ADDED) delete g[k];
  dom.restore();
});

/** The events of rounds 1 to `n`, a command each. @param {number} n @param {{ words?: boolean, extra?: Record<number, any[]> }} o */
const eventsOf = (n, { words = true, extra = {} }) => Array.from({ length: n }, (_, i) => i + 1).flatMap((round) => [
  { type: "round-start", round, blocksBefore: words ? round - 1 : 0 },
  { type: "tool-start", round, name: "bash", args: `run ${round}`, id: `t${round}`, input: { command: `run ${round}` } },
  { type: "tool-end", round, name: "bash", ok: true, ms: 40, id: `t${round}`, chars: 2, preview: "ok" },
  ...(extra[round] || []),
]);
/** A turn of `n` rounds, words before each (or none at all). @param {number} n @param {string} status @param {{ words?: boolean, extra?: Record<number, any[]> }} [o] */
const turnOf = (n, status, o = {}) => {
  const said = o.words === false ? [] : Array.from({ length: n }, (_, i) => ({ type: "text", text: `step ${i + 1}.` }));
  const turn = /** @type {any} */ ({ n: 1, status, past: false, blocks: [...said, { type: "text", text: "Done." }], steers: [], segments: [], runId: "r1", startedAt: Date.now() - 5000 });
  turn.aligned = alignEvents(eventsOf(n, o));
  const chat = /** @type {any} */ ({ turns: [turn], live: null });
  if (status === "streaming") {
    turn.blocks = said;
    chat.live = { turn, reply: { blocks: said, tailClosed: false }, blockHandles: [], chat };
  }
  tl.render(chat);
  if (chat.live) tl.startLive(chat.live);
  return { turn, chat, more: (/** @type {number} */ to) => tl.placeCards(turn, alignEvents(eventsOf(to, o))) };
};
const fold = () => host.querySelector(".transcript-inner details.work-fold");
/** The commands drawn, by their round. */
const runs = () => [...new Set([...host.querySelectorAll(".transcript-inner .term-cmd")].map((el) => Number(/run (\d+)/.exec(el.textContent)?.[1])))].sort((a, b) => a - b);
const button = () => host.querySelector(".transcript-inner .work-earlier");
const words = () => fold().querySelectorAll(".a-md").length;
/** @param {boolean} open */
const toggle = (open) => {
  fold().open = open;
  fold().dispatch("toggle");
};

// (fails before: yes — all 200 rounds stood drawn)
test("a turn at work keeps its newest rounds; the rest leave the page, words and all, and a press brings them back", () => {
  const { chat } = turnOf(200, "streaming");
  assert.deepEqual([runs()[0], runs().at(-1), runs().length], [141, 200, WORK_KEPT]);
  assert.ok(words() <= WORK_KEPT, `the words of the work let go went with it: ${words()} stand`);
  assert.equal(button().textContent, "Show earlier work (140 calls)");
  assert.equal(fold().querySelectorAll(".a")[0].firstChild, button(), "at the top of the work");
  const scroller = host.querySelector(".transcript");
  Object.assign(scroller, { scrollHeight: 5000, scrollTop: 300 });
  button().dispatch("click");
  assert.deepEqual([runs()[0], runs().length], [41, WORK_KEPT + WORK_MORE]);
  assert.equal(button().textContent, "Show earlier work (40 calls)");
  assert.equal(chat.following, false, "the reader reads back: the chat follows its newest no more");
  button().dispatch("click");
  assert.equal(runs().length, 200, "the whole turn");
  assert.equal(button(), null);
});

// (fails before: yes)
test("it moves on as the turn works, while its reader follows it; one who reads back keeps what stands", () => {
  const { chat, more } = turnOf(70, "streaming");
  assert.equal(runs().length, 70, "not long yet: whole");
  more(80);
  assert.equal(runs().length, 80);
  more(81);
  assert.deepEqual([runs()[0], runs().at(-1)], [22, 81]);
  const row = host.querySelectorAll(".transcript-inner .term-cmd").at(-1);
  more(90);
  assert.deepEqual([runs()[0], runs().at(-1)], [22, 90], "a step at a time");
  assert.ok(host.querySelectorAll(".transcript-inner .term-cmd").includes(row), "a row that stands is the one that stood");
  chat.following = false;
  more(140);
  assert.deepEqual([runs()[0], runs().at(-1)], [22, 140], "read back: nothing leaves under the reader");
  chat.following = true;
  more(141);
  assert.deepEqual([runs()[0], runs().at(-1)], [82, 141]);
});

// (fails before: yes — one box held every round of it)
test("work with no word between its rounds is let go too", () => {
  const { more } = turnOf(200, "streaming", { words: false });
  assert.deepEqual([runs()[0], runs().at(-1)], [141, 200]);
  assert.equal(button().textContent, "Show earlier work (140 calls)");
  more(222);
  assert.equal(runs().at(-1), 222);
  assert.ok(runs().length <= WORK_KEPT + WORK_STEP + WORK_STEP, `${runs().length} drawn`);
});

// (fails before: yes — the fold opened drew all of it)
test("a long turn that ended opens on its newest rounds, the rest behind the button; closed, it holds none", () => {
  turnOf(200, "done");
  assert.equal(runs().length, 0, "folded away");
  toggle(true);
  assert.deepEqual([runs()[0], runs().at(-1)], [141, 200]);
  button().dispatch("click");
  assert.deepEqual([runs()[0], runs().length], [41, WORK_KEPT + WORK_MORE]);
  toggle(false);
  assert.equal(runs().length, 0);
});

// (fails before: no — a guard)
test("Find reads the whole of a long turn, at work or ended", async () => {
  for (const status of ["streaming", "done"]) {
    turnOf(200, status);
    await tl.readWork();
    assert.equal(runs().length, 200, status);
    tl.foldWork();
  }
});

// A turn's work splits where its agent read a message or compacted its own context: each part folds by itself.
test("a long turn's parts each open on their own newest rounds", () => {
  const { chat } = turnOf(300, "done", { extra: { 150: [{ type: "compaction", round: 150, own: true, by: "claude", tokensBefore: 9, tokensAfter: 1, ts: Date.now() }] } });
  const folds = [...host.querySelectorAll(".transcript-inner details.work-fold")];
  assert.equal(folds.length, 2);
  folds[0].open = true;
  folds[0].dispatch("toggle");
  assert.deepEqual([runs()[0], runs().at(-1), runs().length], [91, 150, WORK_KEPT], "the part before the line, not the turn's newest");
  assert.equal(folds[0].querySelector(".work-earlier").textContent, "Show earlier work (90 calls)");
  assert.equal(folds[1].querySelectorAll(".term-cmd").length, 0, "the other stays folded away");
  folds[0].open = false;
  folds[0].dispatch("toggle");
  assert.equal(runs().length, 0);
  assert.ok(chat);
});
