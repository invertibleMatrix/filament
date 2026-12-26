// @ts-check
// A long turn's work on the page (the bug hunt of 12-22): a turn that worked for hours kept a row for each of its calls
// drawn until it ended, 119,000 elements after nine hours, and every event of it went over them all. Its newest rounds
// stand now, and room as tall as the ones before, drawn again as the reader nears it: nothing to press (the owner's of
// 12-23). The rules, then the real timeline on the stub document.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { nearByHand } from "./helpers/near.js";
import { longWork, workAway, workEnds, workOpened, workRooms, WORK_KEPT, WORK_STEP } from "../src/ui/harness/lib/work-window.js";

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
  test("what the reader is near stays, whatever its age", () => {
    const away = workAway(boxesOf(200), null, (round) => round < 100);
    assert.deepEqual([away?.size, away?.has(99), away?.has(100)], [99, true, false]);
    assert.equal(workAway(boxesOf(200), null, () => false), null);
  });
  test("a turn that ended keeps what its reader is near alone, its newest too let go", () => {
    assert.deepEqual([...(workAway(boxesOf(200), null, (r) => r > 40, 0) || [])].length, 160);
    assert.equal(workAway(boxesOf(80), null, () => true, 0), null, "a short one is held whole");
  });

  test("a fold opens on its start, one that holds few more on all of it", () => {
    const all = new Set(boxesOf(200).map((b) => b.round));
    const left = /** @type {Set<number>} */ (workOpened(boxesOf(200), all));
    assert.deepEqual([left.size, left.has(WORK_KEPT), left.has(WORK_KEPT + 1)], [200 - WORK_KEPT, false, true]);
    assert.equal(workOpened(boxesOf(LONG - 1), all)?.size, 200 - (LONG - 1));
  });
  test("a room stands where boxes hold no rows, with the words that led to them; a picture stays between two", () => {
    /** @type {any[]} */
    const parts = ["w1", 1, "w2", 2, "pic", "w3", 3, "w4", 4, "w5"];
    const boxOf = (/** @type {any} */ p) => (typeof p === "number" ? { round: p, rounds: 1 } : null);
    const laid = (/** @type {Set<number>} */ away) => workRooms(parts, boxOf, (p) => p === "pic", away).map((p) => ("room" in p ? p.room.map((b) => b.round) : p.part));
    assert.deepEqual(laid(new Set([1, 2, 3])), [[1, 2], "pic", [3], "w4", 4, "w5"]);
    assert.deepEqual(laid(new Set([2])), ["w1", 1, [2], "pic", "w3", 3, "w4", 4, "w5"]);
    assert.deepEqual(laid(new Set()), parts);
    const many = boxesOf(3 * WORK_STEP);
    assert.deepEqual(workRooms(many, (b) => b, () => false, new Set(many.map((b) => b.round))).map((p) => ("room" in p ? p.room.length : 0)), [WORK_STEP, WORK_STEP, WORK_STEP], "each of a size to draw at once");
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
const screen = nearByHand();
const ADDED = ["requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver", "ResizeObserver", "getComputedStyle", "localStorage", "sessionStorage"].filter((k) => !(k in g));

before(async () => {
  dom = stubDocument();
  g.requestAnimationFrame ||= () => 0;
  g.cancelAnimationFrame ||= () => {};
  g.IntersectionObserver ||= screen.Near;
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
  document.body.append(host);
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
const rooms = () => host.querySelectorAll(".transcript-inner .work-room");
const words = () => fold().querySelectorAll(".a-md").length;
/** @param {boolean} open */
const toggle = (open) => {
  fold().open = open;
  fold().dispatch("toggle");
};

// (fails before: yes — all 200 rounds stood drawn)
test("a turn at work keeps its newest rounds; the rest leave the page, words and all, and come back as the reader nears them", () => {
  const { chat } = turnOf(200, "streaming");
  assert.deepEqual([runs()[0], runs().at(-1), runs().length], [141, 200, WORK_KEPT]);
  assert.ok(words() <= WORK_KEPT, `the words of the work let go went with it: ${words()} stand`);
  assert.deepEqual([rooms().length, host.querySelectorAll(".transcript-inner button.work-earlier").length], [140 / WORK_STEP, 0], "room for the 140, and nothing to press");
  assert.equal(fold().querySelectorAll(".a")[0].firstChild, rooms()[0], "where they stood: ahead of the rest");
  assert.ok(rooms().every((/** @type {any} */ r) => parseInt(r.style.height, 10) > 0));
  chat.following = false;
  screen.near(rooms().at(-1));
  assert.deepEqual([runs()[0], runs().length, rooms().length], [121, WORK_KEPT + WORK_STEP, 6]);
  screen.near(rooms()[0]);
  assert.deepEqual([runs()[0], runs()[19], runs()[20], rooms().length], [1, 20, 141, 6], "gone to the start at once: it is drawn, none between, and what they left is let go");
});

/** The page as it is laid out for one who reads at `at`, each round's work 300 px tall on a screen of 900: what `fn`
 *  does then, handed what draws the frame asked for. @param {() => number} at @param {(drawFrame: () => void) => void} fn */
const readAt = (at, fn) => {
  const proto = Object.getPrototypeOf(fold());
  const scroller = host.querySelector(".transcript");
  const [rect, frame] = [proto.getBoundingClientRect, g.requestAnimationFrame];
  proto.getBoundingClientRect = function () {
    const top = this === scroller ? 0 : (Number(/run (\d+)/.exec(this.textContent)?.[1] ?? 1) - at()) * 300;
    return { top, bottom: this === scroller ? 900 : top + 300, left: 0, right: 0, width: 0, height: 0 };
  };
  /** @type {(() => void)[]} */
  const frames = [];
  g.requestAnimationFrame = (/** @type {() => void} */ f) => frames.push(f);
  scroller.clientHeight = 900;
  try {
    fn(() => { for (const f of frames.splice(0)) f(); });
  } finally {
    proto.getBoundingClientRect = rect;
    g.requestAnimationFrame = frame;
    delete scroller.clientHeight;
  }
};

// (fails before: yes — one who read back a day's turn held every row from there to its newest: 22,700 elements after 700
// rounds, 2,000 more a minute)
test("one who reads back holds what is near them and the newest, however far they go and however long it works on", () => {
  const { chat, more } = turnOf(400, "streaming");
  chat.following = false;
  let at = 330;
  readAt(() => at, (drawFrame) => {
    for (; at > 100; at -= 5) {
      const near = rooms().filter((/** @type {any} */ r) => r.isConnected).at(-1);
      const top = runs().find((r) => r > at - 5) ?? 0;
      if (top > at - 5 && near) screen.near(near);
      assert.ok(runs().length <= WORK_KEPT + 60, `${runs().length} rounds drawn at round ${at}`);
    }
    const read = runs().filter((r) => r < 341);
    assert.ok(read.length && Number(read.at(-1)) - read[0] < 60, `around the reader alone: ${read[0]} to ${read.at(-1)}`);
    const row = [...host.querySelectorAll(".transcript-inner .term-cmd")].find((el) => /run (\d+)/.exec(el.textContent)?.[1] === String(read[0] + 2));
    at = read[0] + 2;
    more(700);
    drawFrame();
    assert.ok(row.isConnected, "what they read stands");
    assert.deepEqual([runs().at(-1), runs().length <= WORK_KEPT + 60], [700, true], `${runs().length} rounds drawn after 300 more`);
  });
});

// (fails before: yes — an ended turn's work read through was held whole)
test("a long turn that ended lets go of what its reader has gone past", () => {
  turnOf(400, "done");
  toggle(true);
  let at = 1;
  readAt(() => at, () => {
    for (; at < 300; at += 10) if ((runs().at(-1) || 0) < at + 15) screen.near(rooms().find((/** @type {any} */ r, /** @type {number} */ i, /** @type {any[]} */ all) => i === all.length - Math.ceil((400 - (runs().at(-1) || 0)) / WORK_STEP)));
    assert.ok(runs()[0] > 200 && Number(runs().at(-1)) >= 300, `${runs()[0]} to ${runs().at(-1)}`);
    assert.ok(runs().length <= WORK_KEPT + 2 * WORK_STEP, `${runs().length} rounds drawn`);
  });
});

// (fails before: yes — what was let go was brought back by a press alone, and let go again at the next event)
test("what its reader is near at its newest stays drawn as the turn works on", () => {
  const { more } = turnOf(200, "streaming");
  screen.near(rooms().at(-1));
  assert.equal(runs()[0], 121, "a tall screen shows more than its newest rounds");
  const proto = Object.getPrototypeOf(fold());
  const was = proto.getBoundingClientRect;
  const scroller = host.querySelector(".transcript");
  scroller.clientHeight = 1000;
  // Every box on the screen; then those of the first rounds far above it.
  let far = 0;
  proto.getBoundingClientRect = function () {
    const round = Number(/run (\d+)/.exec(this.textContent)?.[1] ?? 1e9);
    return { top: 0, bottom: this !== scroller && round < far ? -9000 : 500, left: 0, right: 0, width: 0, height: 0 };
  };
  try {
    more(230);
    assert.equal(runs()[0], 121);
    far = 200;
    more(260);
    assert.equal(runs()[0], 200, "once the reader is far below them");
  } finally {
    proto.getBoundingClientRect = was;
    delete scroller.clientHeight;
  }
});

// (fails before: yes)
test("it moves on as the turn works, while its reader follows it", () => {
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
  assert.deepEqual([runs()[0], runs().at(-1)], [22, 140], "read back: nothing leaves before the next frame, which weighs where they read");
  chat.following = true;
  more(141);
  assert.deepEqual([runs()[0], runs().at(-1)], [82, 141]);
});

// (fails before: yes — one box held every round of it)
test("work with no word between its rounds is let go too", () => {
  const { more } = turnOf(200, "streaming", { words: false });
  assert.deepEqual([runs()[0], runs().at(-1)], [141, 200]);
  assert.equal(rooms().length, 140 / WORK_STEP);
  more(222);
  assert.equal(runs().at(-1), 222);
  assert.ok(runs().length <= WORK_KEPT + WORK_STEP + WORK_STEP, `${runs().length} drawn`);
});

// (fails before: yes — the fold opened drew all of it)
test("a long turn that ended opens on its start, the rest drawn as the reader goes on; closed, it holds none", () => {
  turnOf(200, "done");
  assert.equal(runs().length, 0, "folded away");
  toggle(true);
  assert.deepEqual([runs()[0], runs().at(-1)], [1, WORK_KEPT]);
  assert.equal(fold().querySelectorAll(".a")[0].children.at(-1), rooms().at(-1), "room for the rest under them");
  screen.near(rooms()[0]);
  assert.deepEqual([runs()[0], runs().at(-1)], [1, WORK_KEPT + WORK_STEP]);
  toggle(false);
  assert.equal(runs().length, 0);
});

// (fails before: yes — the chat followed its latest turn on, and the page went to the end of the work that came in)
test("a finished turn's work opened at the latest turn is read from its header: the page stays there", () => {
  const { chat } = turnOf(200, "done");
  const scroller = host.querySelector(".transcript");
  const frame = g.requestAnimationFrame;
  g.requestAnimationFrame = (/** @type {() => void} */ fn) => (fn(), 0);
  try {
    Object.assign(scroller, { scrollHeight: 9000, scrollTop: 300, clientHeight: 700 });
    assert.equal(chat.following, true);
    const press = () => fold().parentNode.dispatch("click", { target: fold().querySelector("summary") });
    fold().open = true;
    press();
    assert.deepEqual([chat.following, scroller.scrollTop], [false, 300]);
    chat.following = true;
    scroller.scrollHeight = 1000;
    press();
    assert.equal(chat.following, true, "one with nothing more below is at the latest turn still");
  } finally {
    g.requestAnimationFrame = frame;
    for (const k of ["scrollHeight", "scrollTop", "clientHeight"]) delete scroller[k];
  }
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
test("a long turn's parts each open on their own start", () => {
  const { chat } = turnOf(300, "done", { extra: { 150: [{ type: "compaction", round: 150, own: true, by: "claude", tokensBefore: 9, tokensAfter: 1, ts: Date.now() }] } });
  const folds = [...host.querySelectorAll(".transcript-inner details.work-fold")];
  assert.equal(folds.length, 2);
  folds[0].open = true;
  folds[0].dispatch("toggle");
  assert.deepEqual([runs()[0], runs().at(-1)], [1, WORK_KEPT]);
  assert.equal(folds[1].querySelectorAll(".term-cmd").length, 0, "the other stays folded away");
  folds[0].open = false;
  folds[0].dispatch("toggle");
  assert.equal(runs().length, 0);
  assert.ok(chat);
});
