// @ts-check
// A page or a picture the agent made keeps its place in the turn as the work goes on (the owner's of 12-08: "when an
// agent produces an artifact it is shown in the transcript like this, it moves up when more text is produced but as
// soon as this text is folded into the turn the artifact chip snaps back at the bottom"). While the turn ran, every
// picture made before the agent's newest words stood right over those words: each time the agent spoke again, the words
// and the work under the card went up into the fold, and the card came down to the newest words. It now stands in the
// work where it was made while the fold over that work is open, and under that fold, above the answer, while it is
// closed, so no fold hides it (VC-41). The real timeline is drawn here, on the stub document.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";

/** @type {ReturnType<typeof stubDocument>} */
let dom;
/** @type {any} */
let tl;
/** @type {any} */
let host;
/** @type {typeof import("../src/ui/harness/lib/labels.js")} */
let labels;
const g = /** @type {any} */ (globalThis);
const ADDED = ["requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver", "ResizeObserver", "getComputedStyle", "localStorage", "sessionStorage", "location"].filter((k) => !(k in g));
const fetchWas = g.fetch;

before(async () => {
  dom = stubDocument();
  g.requestAnimationFrame ||= () => 0;
  g.cancelAnimationFrame ||= () => {};
  g.IntersectionObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  g.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  g.getComputedStyle ||= () => ({});
  g.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
  g.sessionStorage ||= g.localStorage;
  // An artifact's card asks where artifacts are served: answered "not here", it links to none and asks no more.
  g.location ||= { hostname: "localhost", host: "localhost:20300", port: "20300", protocol: "http:", search: "", hash: "", href: "http://localhost:20300/" };
  g.fetch = async () => ({ ok: false, status: 404, statusText: "no such route", json: async () => ({ error: "no such route" }) });
  Object.assign(g.window, { setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, getSelection: () => ({ toString: () => "", removeAllRanges() {}, rangeCount: 0 }) });
  const d = /** @type {any} */ (dom.document);
  d.addEventListener ||= () => {};
  d.removeEventListener ||= () => {};
  labels = await import("../src/ui/harness/lib/labels.js");
  const { createTimeline } = await import("../src/ui/harness/conversation/timeline.js");
  host = document.createElement("div");
  document.body.append(host);
  tl = createTimeline(host, /** @type {any} */ ({ onPauseChange() {} }));
});
after(() => {
  for (const k of ADDED) delete g[k];
  g.fetch = fetchWas;
  dom.restore();
});

describe("where a picture stands among a turn's segments", () => {
  const seg = (/** @type {string} */ name, kind = "block") => (kind === "block" ? { kind, name, block: { type: "text", text: name } } : { kind, name });
  const names = (/** @type {any[]} */ list) => list.map((s) => s.name);
  const [cards, page, words, cards2, answer, pic] = [seg("cards", "cards"), seg("page", "artifact"), seg("words"), seg("cards2", "cards"), seg("answer"), seg("pic", "visual")];

  // (fails before: yes — a picture made before the newest words left the work and stood right over those words)
  test("live or settled, one made before the newest words stays in the work where it was made, with the work and words after it", () => {
    for (const live of [true, false]) {
      const s = labels.foldSplit([cards, page, words, cards2, answer, pic], { live });
      assert.deepEqual([names(s.fold), /** @type {any} */ (s.lastText)?.name, names(s.after)], [["cards", "page", "words", "cards2"], "answer", ["pic"]], live ? "live" : "settled");
      assert.deepEqual(names(labels.foldSplit([cards, page, cards2], { live }).fold), ["cards", "page", "cards2"], "no words yet: the work after it follows it");
      // Words and pictures alone are no work: they stand above the answer, in the order made.
      assert.deepEqual(names(labels.foldSplit([words, page, answer], { live }).lead), ["words", "page"], "no work: no fold");
    }
  });

  // (fails before: yes — no such rule: a picture never stood in the work)
  test("a fold's pictures stand in it while it is open, and out of it, in the order made, while it is closed", () => {
    const segs = [cards, page, words, pic, cards2];
    assert.deepEqual([names(labels.picturesApart(segs, true).inside), names(labels.picturesApart(segs, true).out)], [names(segs), []], "open");
    assert.deepEqual([names(labels.picturesApart(segs, false).inside), names(labels.picturesApart(segs, false).out)], [["cards", "words", "cards2"], ["page", "pic"]], "closed");
  });

  // A picture as the timeline places it: right after the box of the round that made it (placeCards), its round named.
  const box1 = { kind: "cards", round: 1, last: 1, name: "box1" };
  const box2 = { kind: "cards", round: 2, last: 2, name: "box2" };
  const page1 = { kind: "artifact", round: 1, name: "page1" };
  const pic2 = { kind: "visual", round: 2, name: "pic2" };

  // (fails before: yes — the picture went into the work after the message, past the round that made it)
  test("a settled turn split where its round read a message: the picture that round made stays with its box, before the message", () => {
    const split = labels.foldParts([box1, page1, box2], null, new Map([[1, 500]]));
    assert.deepEqual([names(split.head), split.after.map((p) => [p.heard, names(p.segs)])], [["box1", "page1"], [[500, ["box2"]]]]);
    const last = labels.foldParts([box1, page1], null, new Map([[1, 500]]));
    assert.deepEqual([names(last.head), last.after.map((p) => [p.round, p.heard, names(p.segs)])], [["box1", "page1"], [[1, 500, []]]], "the message read last still stands after the work");
    // A later round's picture, drawn with no box of its own (its calls only asked), came after the message: after it.
    const later = labels.foldParts([box1, pic2, box2], null, new Map([[1, 500]]));
    assert.deepEqual([names(later.head), later.after.map((p) => names(p.segs))], [["box1"], [["pic2", "box2"]]], "made after the message: after it");
  });

  // (fails before: yes — the reviewer's of 12-08: the picture fell into the fold after the reply alone, an empty
  // "Worked for…" once closed)
  test("a reply the agent was woken after: its round's box stands beside it, and so does the picture that round made", () => {
    const reply = { kind: "block", name: "reply", block: { type: "text", text: "Done for now." } };
    const split = labels.foldParts([box1, reply, box2, pic2], new Map([[reply, 2]]), null);
    assert.deepEqual([names(split.head), split.after.map((p) => [p.line?.name, names(p.with || []), names(p.segs)])], [["box1"], [["reply", ["box2", "pic2"], []]]]);
  });
});

/** The run of a turn that published a page in its first round, ran a command in the second and, `rounds` 3, went on. @param {number} rounds */
const eventsOf = (rounds) => [
  { type: "round-start", round: 1, blocksBefore: 0 },
  { type: "tool-start", round: 1, id: "p1", name: "artifact", args: "Storyboard" },
  { type: "artifact", round: 1, id: "p1", name: "board-k3f9", v: 1, title: "Storyboard" },
  { type: "tool-end", round: 1, id: "p1", ok: true },
  { type: "round-start", round: 2, blocksBefore: 1 },
  { type: "tool-start", round: 2, name: "bash", args: "npm test", id: "t2", input: { command: "npm test" } },
  { type: "tool-end", round: 2, name: "bash", ok: true, ms: 40, id: "t2", chars: 2, preview: "ok" },
  ...(rounds > 2 ? [{ type: "round-start", round: 3, blocksBefore: 2 }] : []),
];
const SAID = ["Publishing the board.", "startTurn overwrites the running turn.", "Found it."];

/** Every node under `root`, in the order the page draws them. @param {any} root @returns {any[]} */
const inOrder = (root) => {
  /** @type {any[]} */
  const out = [];
  const walk = (/** @type {any} */ n) => {
    out.push(n);
    for (const c of n.childNodes || []) walk(c);
  };
  walk(root);
  return out;
};
/** The page's card for the board. */
const card = () => host.querySelector(".artifact-card");
/** The turn's fold of its work. @param {number} n */
const foldOf = (n) => host.querySelector(`section[data-turn='${n}'] details.work-fold`);
/** The words said and the card, in the order they stand on the page, each by its name. @param {any[]} said */
const order = (said) => {
  const named = new Map([[card(), "page"], ...said.map((el, i) => /** @type {[any, string]} */ ([el, `t${i + 1}`]))]);
  return inOrder(host).map((n) => named.get(n)).filter(Boolean);
};
/** A press on the fold's header, as the browser gives it: the click, the fold toggles, then says so. @param {any} det */
const press = (det) => {
  det.querySelector("summary").dispatch("click");
  det.open = !det.open;
  det.dispatch("toggle");
};

/**
 * The page's own move (`moveBefore`), given to the stub for one test: a node moved within the page as itself is never
 * taken off it. → how many times the card was taken off the page otherwise.
 */
const watchCard = () => {
  const proto = Object.getPrototypeOf(host);
  const removeChild = proto.removeChild;
  let moving = false;
  const seen = { left: 0 };
  proto.moveBefore = function (/** @type {any} */ n, /** @type {any} */ ref) {
    moving = true;
    try {
      return this.insertBefore(n, ref);
    } finally {
      moving = false;
    }
  };
  proto.removeChild = function (/** @type {any} */ n) {
    const c = card();
    if (!moving && c && this.isConnected && (n === c || n.contains?.(c))) seen.left++;
    return removeChild.call(this, n);
  };
  return { seen, restore: () => { delete proto.moveBefore; proto.removeChild = removeChild; } };
};

// (fails before: yes — the owner's of 12-08: the card came down to the newest words each time the agent spoke again)
test("a running turn: the page made before the agent's next words stays where it was made as more work and words come", () => {
  const turn = /** @type {any} */ ({ n: 1, status: "streaming", past: false, blocks: [], steers: [], segments: [], runId: "r1", startedAt: Date.now() });
  turn.aligned = labels.alignEvents(eventsOf(2));
  const live = /** @type {any} */ ({ turn, reply: { blocks: SAID.slice(0, 2).map((text) => ({ type: "text", text })), tailClosed: false }, blockHandles: [] });
  const chat = { turns: [turn], live };
  live.chat = chat;
  const watch = watchCard();
  try {
    // Drawn as the app draws a chat whose turn runs: its live words with it (render's `startLive`).
    tl.render(chat);
    tl.placeCards(turn);
    const said = () => live.blockHandles.map((/** @type {any} */ x) => x.el);
    assert.deepEqual(order(said()), ["t1", "page", "t2"], "made in round 1: right after the words that led to it");
    // The agent speaks again: its words before went up into the fold, the card with them where it was made.
    live.reply.blocks.push({ type: "text", text: SAID[2] });
    tl.drawBlocks(live);
    tl.placeCards(turn, labels.alignEvents(eventsOf(3)));
    assert.deepEqual(order(said()), ["t1", "page", "t2", "t3"], "never under the newest words");
    assert.equal(card().closest("details.work-fold"), foldOf(1), "in the work, where it was made, the fold open on it");
    assert.equal(foldOf(1).open, true);
    // The reader closes the work: the card stands under it, in view; opened again, back in its place.
    press(foldOf(1));
    assert.equal(card().closest("details.work-fold"), null, "closed: out of the fold");
    assert.deepEqual(order(said()), ["t1", "t2", "page", "t3"], "under the work, over the newest words");
    press(foldOf(1));
    assert.deepEqual([order(said()), !!card().closest("details.work-fold")], [["t1", "page", "t2", "t3"], true], "opened: back where it was made");
    assert.equal(watch.seen.left, 0, "the card moved as itself, never taken off the page");
  } finally {
    watch.restore();
  }
});

// (fails before: yes — the card stood under the newest words; and a visual in the work would have drawn again as the
// turn's end moved the work into its settled fold)
test("the turn ends with its work open: the card stays where it was made; the next turn closes that work and the card stands under it", async () => {
  const turn = /** @type {any} */ ({ n: 1, status: "streaming", past: false, blocks: [], steers: [], segments: [], runId: "r1", startedAt: Date.now() });
  turn.aligned = labels.alignEvents(eventsOf(3));
  const live = /** @type {any} */ ({ turn, reply: { blocks: SAID.map((text) => ({ type: "text", text })), tailClosed: false }, blockHandles: [] });
  const chat = /** @type {any} */ ({ turns: [turn], live });
  live.chat = chat;
  const watch = watchCard();
  try {
    tl.render(chat);
    tl.placeCards(turn);
    const said = live.blockHandles.map((/** @type {any} */ x) => x.el);
    assert.deepEqual(order(said), ["t1", "page", "t2", "t3"]);
    await tl.finish(live, "done");
    assert.equal(foldOf(1).open, true, "a turn that just ended keeps its work open");
    assert.deepEqual([order(said), !!card().closest("details.work-fold")], [["t1", "page", "t2", "t3"], true], "nothing moves as it ends");
    assert.equal(watch.seen.left, 0, "the work moved into its settled fold as itself: a visual in it keeps its frame");
    // The chat's next turn starts: the work above folds away, and the card stands under it, over the answer.
    const next = /** @type {any} */ ({ n: 2, status: "streaming", past: false, blocks: [], steers: [], segments: [], runId: "r2", startedAt: Date.now() });
    chat.turns.push(next);
    tl.startTurn(next);
    assert.equal(foldOf(1).open, false, "folded as the next turn starts");
    assert.deepEqual([order(said), card().closest("details.work-fold")], [["t1", "t2", "page", "t3"], null], "in view under the work");
  } finally {
    watch.restore();
  }
});

// (fails before: yes — the reviewer's of 12-08: the turn was laid out at the fold's toggle, which the browser fires a task
// after the press, so a frame could show the card hidden in the closed fold, or the fold opened without it)
test("a press on the fold's header lays the turn out before the page next paints, not at its toggle a task later", () => {
  const turn = /** @type {any} */ ({ n: 1, status: "done", past: false, blocks: SAID.map((text) => ({ type: "text", text })), steers: [], segments: [], runId: "r1", startedAt: Date.now() - 5000, endedAt: Date.now() });
  turn.aligned = labels.alignEvents(eventsOf(3));
  tl.render({ turns: [turn], live: null });
  const said = SAID.map((w) => inOrder(host).find((n) => String(n.html || "").includes(w)));
  /** @type {Function[]} */
  const frames = [];
  const rafWas = g.requestAnimationFrame;
  g.requestAnimationFrame = (/** @type {Function} */ fn) => frames.push(fn);
  try {
    /** The press as the page has it: heard on the header, then on the turn's row it bubbles to; the fold toggles as it ends. */
    const pressOnly = () => {
      const summary = foldOf(1).querySelector("summary");
      summary.dispatch("click");
      host.querySelector("section[data-turn='1'] .assistant-turn").dispatch("click", { target: summary });
      foldOf(1).open = !foldOf(1).open;
    };
    pressOnly();
    for (const fn of frames.splice(0)) fn();
    assert.deepEqual(order(said), ["t1", "page", "t2", "t3"], "opened: in its place by the next paint");
    pressOnly();
    for (const fn of frames.splice(0)) fn();
    assert.deepEqual(order(said), ["t1", "t2", "page", "t3"], "closed: under the work by the next paint");
  } finally {
    g.requestAnimationFrame = rafWas;
  }
});

// (fails before: yes — the reviewer's of 12-08: the work after the line was the card alone, folded on its own: an empty
// "Worked for…" over it once closed)
test("a settled turn split where its agent compacted: a card made after the line with no work beside it stands after the line, no fold of its own", () => {
  const turn = /** @type {any} */ ({ n: 1, status: "done", past: false, blocks: [SAID[0], SAID[2]].map((text) => ({ type: "text", text })), steers: [], segments: [], runId: "r1", startedAt: Date.now() - 5000, endedAt: Date.now() });
  turn.aligned = labels.alignEvents([
    { type: "round-start", round: 1, blocksBefore: 0 },
    { type: "tool-start", round: 1, name: "bash", args: "npm test", id: "t1", input: { command: "npm test" } },
    { type: "tool-end", round: 1, name: "bash", ok: true, ms: 40, id: "t1", chars: 2, preview: "ok" },
    { type: "compaction", round: 1, own: true, by: "Claude Code", tokensBefore: 180000, tokensAfter: 31000, ms: 42000 },
    { type: "round-start", round: 2, blocksBefore: 1 },
    // A page its helper published in the round, which made no call of its own.
    { type: "artifact", round: 2, id: "p2", name: "board-k3f9", v: 1, title: "Storyboard" },
    { type: "round-start", round: 3, blocksBefore: 1 },
  ]);
  tl.render({ turns: [turn], live: null });
  assert.ok(card(), "its card drawn");
  assert.equal(host.querySelectorAll("section[data-turn='1'] details.work-fold.is-after").length, 0, "no fold after the line");
  assert.equal(card().parentNode, host.querySelector("section[data-turn='1'] .assistant-turn"), "in view, after the line, out of every fold");
});

// (fails before: no — a guard, the owner's of 12-08: the pictures the agent saw keep their own strip, which scrolls
// sideways right under the folded work, whatever the cards it made do)
test("the pictures the agent saw keep their strip right under the folded work, over the card and the answer, hidden while every fold is open", () => {
  const turn = /** @type {any} */ ({ n: 1, status: "done", past: false, blocks: SAID.map((text) => ({ type: "text", text })), steers: [], segments: [], runId: "r1", startedAt: Date.now() - 5000, endedAt: Date.now() });
  turn.aligned = labels.alignEvents(eventsOf(3).map((e) => (e.type === "tool-end" && e.id === "t2" ? { ...e, images: [{ ref: "shot-1", mediaType: "image/png" }] } : e)));
  tl.render({ turns: [turn], live: null });
  const group = host.querySelector("section[data-turn='1'] .assistant-turn");
  const strip = group.querySelector(".work-shots");
  const final = group.querySelector(".a-final");
  assert.ok(strip && strip.querySelector("img"), "the strip, with the picture the command handed the agent");
  const stands = () => [group.children.indexOf(foldOf(1)) < group.children.indexOf(strip), group.children.indexOf(strip) + 1 === group.children.indexOf(final), group.classList.contains("folds-open")];
  assert.deepEqual(stands(), [true, true, false], "closed: under the folded work, over the reply");
  assert.equal(card().parentNode, final, "the card stands under the strip, over the answer");
  press(foldOf(1));
  assert.deepEqual([group.querySelector(".work-shots"), ...stands()], [strip, true, true, true], "open: the same strip where it stood, hidden by the folds-open mark; the card in the work");
  press(foldOf(1));
  assert.deepEqual([group.querySelector(".work-shots"), ...stands(), card().parentNode], [strip, true, true, false, final], "closed again: as it was");
});

// (fails before: yes — opened, the work held no card: it stood under the work whatever the fold showed)
test("a finished turn drawn closed: the card stands under its work; opened, from its header or its foot, it stands where it was made", () => {
  const turn = /** @type {any} */ ({ n: 1, status: "done", past: false, blocks: SAID.map((text) => ({ type: "text", text })), steers: [], segments: [], runId: "r1", startedAt: Date.now() - 5000, endedAt: Date.now() });
  turn.aligned = labels.alignEvents(eventsOf(3));
  tl.render({ turns: [turn], live: null });
  const said = SAID.map((w) => inOrder(host).find((n) => String(n.html || "").includes(w)));
  assert.ok(said.every(Boolean) && card(), "its words and its card drawn");
  assert.equal(foldOf(1).open, false);
  assert.deepEqual(order(said), ["t1", "t2", "page", "t3"], "closed: the card under the work, over the answer");
  press(foldOf(1));
  assert.deepEqual(order(said), ["t1", "page", "t2", "t3"], "opened from its header: where it was made");
  // The footer's Collapse closes it at once: the card is out from under the fold before the page is measured.
  host.querySelector('button[data-key="fold"]').dispatch("click");
  assert.deepEqual([foldOf(1).open, order(said)], [false, ["t1", "t2", "page", "t3"]], "Collapse: under the work again");
  host.querySelector('button[data-key="fold"]').dispatch("click");
  assert.deepEqual([foldOf(1).open, order(said)], [true, ["t1", "page", "t2", "t3"]], "Expand: back in its place");
});
