// @ts-check
// Load earlier keeps the reader's place (the Hunters' pass of 10-27 over the transcript). It drew the chat again, and
// a full render opens a chat on its latest turn: the reader who asked for the turns above was thrown to the bottom.
// The real timeline is drawn here, on the stub document, with a layout of its own: each turn 100 px below the last.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";

/** @type {ReturnType<typeof stubDocument>} */
let dom;
/** @type {any} */
let tl;
/** @type {any} */
let host;
const g = /** @type {any} */ (globalThis);
const ADDED = ["requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver", "ResizeObserver", "getComputedStyle", "localStorage", "sessionStorage"].filter((k) => !(k in g));
/** @type {any} */
let proto;
/** @type {any} */
let rectWas;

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
  const { createTimeline } = await import("../src/ui/harness/conversation/timeline.js");
  host = document.createElement("div");
  tl = createTimeline(host, /** @type {any} */ ({}));
  // The layout: the scroller's top at 0; a turn's row at 100 px a turn, less how far the scroller is scrolled.
  const scroller = host.querySelector(".transcript");
  proto = Object.getPrototypeOf(scroller);
  rectWas = proto.getBoundingClientRect;
  proto.getBoundingClientRect = function () {
    const n = this.getAttribute?.("data-turn");
    const top = this === scroller || n == null ? 0 : Number(n) * 100 - Number(scroller.scrollTop || 0);
    return { top, left: 0, right: 0, bottom: top, width: 0, height: 0 };
  };
  scroller.scrollHeight = 7000;
});
after(() => {
  if (proto) proto.getBoundingClientRect = rectWas;
  for (const k of ADDED) delete g[k];
  dom.restore();
});

// (fails before: yes — the scroller went to the bottom, 7,000, and followed the latest turn again)
test("Load earlier draws the turns above and leaves the reader where they were", () => {
  const turns = Array.from({ length: 70 }, (_, i) => /** @type {any} */ ({ n: i + 1, status: "done", past: false, blocks: [{ type: "text", text: `turn ${i + 1}` }], steers: [], segments: [], startedAt: Date.now() }));
  const chat = /** @type {any} */ ({ turns, live: null });
  tl.render(chat);
  const scroller = host.querySelector(".transcript");
  const button = host.querySelector(".load-earlier");
  assert.match(button.textContent, /Load earlier messages \(10\)/, "the first 10 of 70 wait above");
  // The reader scrolls up to the top of what is shown, and lets go of the latest turn.
  scroller.scrollTop = 1150;
  chat.following = false;
  button.onclick();
  assert.equal(host.querySelectorAll(".transcript-inner section.turn").length, 70, "the earlier turns are drawn");
  assert.equal(scroller.scrollTop, 1150, "the turn that was first on the screen is where it was");
  assert.equal(chat.following, false, "and the chat does not follow its latest turn");
});

/** `count` finished turns, numbered from 1. @param {number} count @returns {any[]} */
const turnsOf = (count) => Array.from({ length: count }, (_, i) => ({ n: i + 1, status: "done", past: false, blocks: [{ type: "text", text: `turn ${i + 1}` }], steers: [], segments: [], startedAt: Date.now() }));
/** The turn numbers drawn now, oldest first: in the transcript, not the shelf of the chat drawn before. */
const drawn = () => [...host.querySelectorAll(".transcript-inner section.turn")].map((el) => Number(el.getAttribute("data-turn")));

// (fails before: yes — the page counted the turns it hid once, at the chat's first long render, and never again: a chat
// kept open drew every turn added since, 90 here, and a chat open for days drew hundreds at each of its turns' ends)
test("a chat followed at its latest turn draws its newest page however many turns are added while it is open", () => {
  const chat = /** @type {any} */ ({ turns: turnsOf(70), live: null });
  tl.render(chat);
  assert.equal(drawn().length, 60);
  chat.turns = turnsOf(100);
  chat.following = true;
  tl.render(chat);
  assert.deepEqual([drawn().length, drawn()[0], drawn().at(-1)], [60, 41, 100], "the newest 60 of 100");
  assert.match(host.querySelector(".load-earlier").textContent, /Load earlier messages \(40\)/);
});

// (fails before: no — a reader who read back kept their turns before too; this holds it as the page now trims)
test("a reader reading back keeps the turns they asked for as turns end, until they follow the latest again", () => {
  const chat = /** @type {any} */ ({ turns: turnsOf(130), live: null });
  tl.render(chat);
  const scroller = host.querySelector(".transcript");
  scroller.scrollTop = 7100;
  chat.following = false;
  host.querySelector(".load-earlier").onclick();
  assert.deepEqual([drawn().length, drawn()[0]], [120, 11], "Load earlier draws the 60 above");
  chat.turns = turnsOf(131);
  tl.render(chat);
  assert.deepEqual([drawn().length, drawn()[0]], [121, 11], "a turn's end while they read back: what they asked for stays");
  chat.following = true;
  tl.render(chat);
  assert.deepEqual([drawn().length, drawn()[0]], [60, 72], "back at the latest turn: its newest page again");
});

// (fails before: yes — each turn read from its session kept the elements it was last drawn with, each holding its
// parent: a chat the page kept, switched away from, held its whole last drawing, sixty turns of it. The chat drawn just
// before the one shown keeps its drawing, for the switch back (the performance pass of 11-30), and that one alone.)
test("a chat drawn over by two others lets its drawing go, and draws its turns whole when shown again", () => {
  const read = (/** @type {number} */ count) => turnsOf(count).map((t) => ({ ...t, past: true, history: true }));
  const away = /** @type {any} */ ({ turns: read(5), live: null });
  tl.render(away);
  assert.ok(away.turns.every((/** @type {any} */ t) => t.segments.length > 0), "drawn: each turn's parts in its segments");
  const first = away.turns.map((/** @type {any} */ t) => t.segments[0].el);
  tl.render(/** @type {any} */ ({ turns: read(2), live: null }));
  assert.ok(away.turns.every((/** @type {any} */ t, /** @type {number} */ i) => t.segments[0]?.el === first[i]), "the chat drawn just before: kept");
  tl.render(/** @type {any} */ ({ turns: read(3), live: null }));
  assert.ok(away.turns.every((/** @type {any} */ t) => t.segments.length === 0), "drawn over twice: none of its elements held");
  tl.render(away);
  assert.deepEqual(drawn(), [1, 2, 3, 4, 5]);
  assert.ok(away.turns.every((/** @type {any} */ t, /** @type {number} */ i) => t.segments.length > 0 && t.segments[0].el !== first[i]), "shown again: drawn whole, anew");
});

// (fails before: no — a jump drew the turns from it before too; this holds it as a followed chat's render now trims)
test("a jump to a turn the page hid draws from it, and the chat stops following its latest turn", () => {
  const chat = /** @type {any} */ ({ turns: turnsOf(100), live: null });
  tl.render(chat);
  assert.equal(chat.following, true);
  assert.equal(tl.scrollToTurn(5), true);
  assert.deepEqual([drawn()[0], drawn().length, chat.following], [5, 96, false]);
});

// (fails before: yes — every full render of the chat on the screen threw the reader to the bottom, following again: a
// followed turn's end, and the catch-up that reads another window's turn every two seconds)
test("the chat on the screen drawn again keeps its reader's place; one who follows the latest turn stays with it", () => {
  const turns = Array.from({ length: 30 }, (_, i) => /** @type {any} */ ({ n: i + 1, status: "done", past: false, blocks: [{ type: "text", text: `turn ${i + 1}` }], steers: [], segments: [], startedAt: Date.now() }));
  const chat = /** @type {any} */ ({ turns, live: null });
  tl.render(chat);
  const scroller = host.querySelector(".transcript");
  assert.equal(scroller.scrollTop, 7000, "a chat opens on its latest turn");
  scroller.scrollTop = 900;
  chat.following = false;
  tl.render(chat);
  assert.equal(scroller.scrollTop, 900, "the reader who scrolled up is left where they read");
  assert.equal(chat.following, false);
  chat.following = true;
  tl.render(chat);
  assert.equal(scroller.scrollTop, 7000, "the one who follows stays at the latest turn");
  const other = /** @type {any} */ ({ turns: turns.slice(0, 3).map((t) => ({ ...t, segments: [] })), live: null, following: false });
  tl.render(other);
  assert.deepEqual([scroller.scrollTop, other.following], [7000, true], "another chat opens on its latest turn, following it");
});
