// @ts-check
// A settled turn's work folded away holds no rows (the owner's of 12-11: "i feel the filament get's slower on longer
// sessions"). Every turn that ran while its chat stood open kept a row for each of its calls, folded away under "Worked
// for…": the memory log showed the page at 300,000 elements in a long chat, back to 50,000 once it was drawn anew. A
// closed fold now lets its rows go, and they are drawn again as it opens, or as Find reads the chat. The real timeline
// is drawn here, on the stub document.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";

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

/** A turn of three rounds of commands, each between words. @param {string} status */
const turnOf = (status) => {
  const turn = /** @type {any} */ ({ n: 1, status, past: false, blocks: [{ type: "text", text: "First." }, { type: "text", text: "Then." }, { type: "text", text: "Done." }], steers: [], segments: [], runId: "r1", startedAt: Date.now() - 5000 });
  /** @type {any[]} */
  const events = [];
  for (const [round, cmd] of [[1, "npm test"], [2, "npm run lint"], [3, "git status"]]) {
    events.push({ type: "round-start", round, blocksBefore: Number(round) - 1 });
    events.push({ type: "tool-start", round, name: "bash", args: cmd, id: `t${round}`, input: { command: cmd } });
    events.push({ type: "tool-end", round, name: "bash", ok: true, ms: 40, id: `t${round}`, chars: 2, preview: "ok" });
  }
  turn.aligned = alignEvents(events);
  const chat = /** @type {any} */ ({ turns: [turn], live: null });
  return { turn, chat };
};
const fold = () => host.querySelector("details.work-fold");
const rows = () => host.querySelectorAll(".tool-row").length;
/** The fold opened or closed, as the browser says so: its `toggle`. @param {boolean} open */
const toggle = (open) => {
  fold().open = open;
  fold().dispatch("toggle");
};

// (fails before: yes — the closed fold held every row, and each drawing of the chat drew them again)
test("a settled turn's closed fold holds no rows; opened, they are drawn; closed again, let go", () => {
  const { chat } = turnOf("done");
  tl.render(chat);
  assert.equal(fold().open, false, "a finished turn's work is folded");
  assert.equal(rows(), 0, "folded away: no rows on the page");
  assert.equal(host.querySelectorAll(".work-fold .cards").length, 3, "each box stands, empty, where it was");
  toggle(true);
  assert.equal(rows(), 3, "opened: each call's row");
  toggle(false);
  assert.equal(rows(), 0, "closed again: let go");
  // The chat drawn again draws no row its closed fold would hide.
  const doc = /** @type {any} */ (document);
  const make = doc.createElement;
  /** @type {any[]} */
  const made = [];
  doc.createElement = (/** @type {string} */ tag) => {
    const el = make(tag);
    made.push(el);
    return el;
  };
  try {
    tl.render(chat);
  } finally {
    doc.createElement = make;
  }
  assert.equal(made.filter((el) => el.classList?.contains("tool-row")).length, 0, "no row made for a fold that stays closed");
  toggle(true);
  assert.equal(rows(), 3, "and opened after, drawn whole");
  toggle(false);
});

// (fails before: yes — the review of the change: the archive's boxes are kept on the turn's held parts, drawn again only
// as the part grows, so a fold opened over them showed them empty until the page was loaded again)
test("a turn read from the archive alone: its closed fold holds no rows, and opened, they are drawn", () => {
  const tools = ["npm test", "npm run lint", "git status"].map((args, i) => ({ id: `h${i}`, name: "bash", state: "done", args }));
  const turn = /** @type {any} */ ({
    n: 1, status: "done", history: true, past: false, blocks: [{ type: "text", text: "Done." }], steers: [], segments: [], startedAt: Date.now() - 5000, endedAt: Date.now(),
    held: { parts: [{ tools }], tail: { blocks: [], toolCalls: 3, toolLegs: 3 }, next: null, total: 1, calls: 3, legs: 3 },
  });
  const chat = /** @type {any} */ ({ chainId: "c-arch", turns: [turn], live: null });
  tl.render(chat);
  assert.equal(rows(), 0, "folded away: no rows");
  toggle(true);
  // The three commands' row of the Terminal and each of its calls.
  assert.equal(rows(), 4, "opened: drawn from the archive's read");
  toggle(false);
  assert.equal(rows(), 0, "closed again: let go");
  tl.render(chat);
  assert.equal(rows(), 0, "drawn again, still folded: none");
  toggle(true);
  assert.equal(rows(), 4, "and opened after, drawn whole");
  toggle(false);
});

// (fails before: no — a guard: Find searches what is drawn)
test("Find draws the work folded away while it reads the chat, and lets it go once closed", async () => {
  const { chat } = turnOf("done");
  tl.render(chat);
  assert.equal(rows(), 0);
  await tl.readWork();
  assert.equal(rows(), 3, "Find open: every row drawn for it to search");
  assert.equal(fold().open, false, "the fold itself stays as it was");
  tl.foldWork();
  assert.equal(rows(), 0, "Find closed: let go again");
});

// (fails before: no — a guard: the work at hand stays)
test("a running turn keeps its rows when its fold is closed", () => {
  const { turn, chat } = turnOf("streaming");
  const live = /** @type {any} */ ({ turn, reply: { blocks: turn.blocks, tailClosed: false }, blockHandles: [], chat });
  chat.live = live;
  tl.render(chat);
  tl.startLive(live);
  assert.equal(fold().open, true, "a running turn's work is open");
  toggle(false);
  assert.equal(rows(), 3, "closed by hand while it runs: its rows stay");
});
