// @ts-check
// What a turn made, folded into one chip (the owner's of 12-08: "in sessions that users are not watching these things
// could be important and when those will move up in a running session this is highly likely user will just miss
// those"; "make it such that those are folded and user can expand and see maybe? the streaming transcript in a full page
// is important the way it currently happens"). "Made 2" rides in the live line under the running turn and at the far
// end of a settled turn's footer; pressed, it lists the artifacts and pictures: an artifact opens beside the chat, a
// picture comes into view, lit. The real timeline is drawn here, on the stub document.
import { test, describe, before, after, afterEach } from "node:test";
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
/** @type {typeof import("../src/ui/harness/conversation/made-chip.js")} */
let made;
/** @type {any} */
let chipActions;
/** @type {(icon: unknown) => string} */
let markOf;
/** The artifacts the timeline was asked to open beside the chat. @type {string[]} */
const opened = [];
/** What the timeline told the person in a toast. @type {string[]} */
const toasts = [];
/** Who hears the sub-agents' store, as the page's store lets a row follow it (`chipActions.watchSubagents`). */
const storeHeard = new Set();
/** The sub-agents' store speaks: a helper's list moved. */
const storeMoved = () => {
  for (const fn of [...storeHeard]) fn();
};
const g = /** @type {any} */ (globalThis);
const ADDED = ["requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver", "ResizeObserver", "MutationObserver", "getComputedStyle", "localStorage", "sessionStorage", "location"].filter((k) => !(k in g));
const fetchWas = g.fetch;

before(async () => {
  dom = stubDocument();
  g.requestAnimationFrame ||= () => 0;
  g.cancelAnimationFrame ||= () => {};
  g.IntersectionObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  g.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  // A visual's card watches its frame's place.
  g.MutationObserver ||= class { observe() {} disconnect() {} };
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
  made = await import("../src/ui/harness/conversation/made-chip.js");
  ({ chipActions } = await import("../src/ui/harness/conversation/tools/layout.js"));
  ({ markOf } = await import("../src/ui/harness/lib/artifacts.js"));
  ({ closeOverlays } = await import("../src/ui/harness/lib/ui.js"));
  const { createTimeline } = await import("../src/ui/harness/conversation/timeline.js");
  host = document.createElement("div");
  document.body.append(host);
  chipActions.watchSubagents = (/** @type {() => void} */ fn) => (storeHeard.add(fn), () => storeHeard.delete(fn));
  tl = createTimeline(host, /** @type {any} */ ({ onPauseChange() {}, onOpenArtifact: (/** @type {string} */ name) => opened.push(name), onToast: (/** @type {string} */ m) => toasts.push(m) }));
});
/** @type {() => void} */
let closeOverlays;
// A list a failing test left open is no list of the next one's.
afterEach(() => closeOverlays());
after(() => {
  for (const k of ADDED) delete g[k];
  g.fetch = fetchWas;
  dom.restore();
});

/** A helper that drew one picture and published one artifact in its exchange 2, as the page's store would say. */
const helperSaid = () => {
  const was = { drewOf: chipActions.drewOf, madeOf: chipActions.madeOf };
  chipActions.drewOf = (/** @type {string} */ id, /** @type {number} */ exchange) => (id === "sa_1" && exchange === 2 ? { chain: "c1", drew: [{ id: "hv1", title: "Helper sketch" }] } : null);
  chipActions.madeOf = (/** @type {string} */ id, /** @type {number} */ exchange) => (id === "sa_1" && exchange === 2 ? [{ name: "notes-x1", v: 1, title: "Notes" }] : []);
  return () => Object.assign(chipActions, was);
};

describe("what a turn made", () => {
  // (fails before: yes — no such list: what a turn made was only its cards, wherever they had gone up the page)
  test("its pictures and artifacts in the order made, one artifact published again named as it was last, then its helpers'", () => {
    const segs = [
      { kind: "block" },
      { kind: "visual", id: "v1", title: "Flow", el: document.createElement("div") },
      { kind: "artifact", id: "c1", name: "board", title: "Board", icon: "chart", type: "dashboard" },
      { kind: "cards" },
      { kind: "artifact", id: "c2", name: "board", title: "Board, again" },
      { kind: "visual", id: "v2", title: "" },
    ];
    const restore = helperSaid();
    try {
      const items = made.madeItems(segs, [{ id: "t1", name: "bash" }, { id: "a1", sub: { agentId: "sa_1", exchange: 2 } }]);
      assert.deepEqual(items.map((x) => [x.kind, x.key, x.title]), [
        ["picture", "picture:v1", "Flow"],
        ["artifact", "artifact:board", "Board, again"],
        ["picture", "picture:v2", "A picture"],
        ["picture", "picture:sa_1:2:hv1", "Helper sketch"],
        ["artifact", "artifact:notes-x1", "Notes"],
      ]);
      assert.equal(/** @type {any} */ (items[0]).id, "v1", "the agent's own picture by its call's id");
      assert.equal(/** @type {any} */ (items[3]).agent, "sa_1:2", "a helper's by the card that launched it");
      // A helper that published the agent's own artifact again: still one thing.
      chipActions.madeOf = () => [{ name: "board", v: 3, title: "Board, the helper's" }];
      assert.deepEqual(made.madeItems(segs, [{ id: "a1", sub: { agentId: "sa_1", exchange: 2 } }]).filter((x) => x.kind === "artifact").map((x) => x.title), ["Board, the helper's"]);
    } finally {
      restore();
    }
    assert.deepEqual(made.madeItems([{ kind: "block" }, { kind: "cards" }]), [], "words and calls alone made nothing");
  });

  // (fails before: yes — no such words)
  test("the chip's words, and what its list says of each", () => {
    assert.deepEqual(made.madeWords([]), { text: "Made 0", title: "" });
    const items = made.madeItems([
      { kind: "artifact", id: "c1", name: "board", title: "Board", icon: "chart", type: "dashboard" },
      { kind: "visual", id: "v1", title: "Flow" },
      { kind: "visual", id: "v2", title: "Plan" },
    ]);
    assert.deepEqual(made.madeWords(items), { text: "Made 3", title: "This turn made 1 artifact and 2 pictures: press to list them" });
    assert.equal(made.madeWords(items.slice(0, 1)).title, "This turn made 1 artifact: press to list them");
    /** @type {any[]} */
    const picked = [];
    const list = made.madeList(items, (x) => picked.push(x.key));
    assert.deepEqual(list.map((x) => [x.key, x.label, x.icon, x.desc]), [
      ["artifact:board", "Board", markOf("chart"), "Dashboard: opens beside the chat"],
      ["picture:v1", "Flow", "palette", "A picture: comes into view in the chat"],
      ["picture:v2", "Plan", "palette", "A picture: comes into view in the chat"],
    ]);
    list[1].onClick();
    assert.deepEqual(picked, ["picture:v1"]);
  });
});

/** The run of a turn that published a page in round 1 and, `drew`, drew a picture in round 2. @param {boolean} drew */
const eventsOf = (drew) => [
  { type: "round-start", round: 1, blocksBefore: 0 },
  { type: "tool-start", round: 1, id: "p1", name: "artifact", args: "Storyboard" },
  { type: "artifact", round: 1, id: "p1", name: "board-k3f9", v: 1, title: "Storyboard", icon: "chart", kind: "dashboard" },
  { type: "tool-end", round: 1, id: "p1", ok: true },
  ...(drew
    ? [
        { type: "round-start", round: 2, blocksBefore: 1 },
        { type: "tool-start", round: 2, id: "v1", name: "show_visual", args: "Flow" },
        { type: "visual", round: 2, id: "v1", title: "Flow", bytes: 120 },
        { type: "tool-end", round: 2, id: "v1", ok: true },
      ]
    : []),
];

/** The chip the page shows under `root`, by where it stands. @param {string} where */
const chipIn = (where) => host.querySelector(`${where} .made-chip`);
/** The stub's page, where the list opens. @returns {any} */
const body = () => document.body;
/** The open list's rows, by their keys. @returns {string[]} */
const listed = () => [...body().querySelectorAll(".zc-menu .zc-menu-item")].map((/** @type {any} */ r) => r.getAttribute("data-key"));
/** A row of the open list pressed. @param {string} key */
const pick = (key) => body().querySelector(`.zc-menu .zc-menu-item[data-key="${key}"]`).dispatch("click");
/** Each element the page scrolled into view, while `run` runs. @param {() => void} run */
const scrolled = (run) => {
  const proto = Object.getPrototypeOf(host);
  const was = proto.scrollIntoView;
  /** @type {any[]} */
  const seen = [];
  proto.scrollIntoView = function () {
    seen.push(this);
  };
  try {
    run();
  } finally {
    proto.scrollIntoView = was;
  }
  return seen;
};

// (fails before: yes — the live line said the turn's state and clocks alone; a page it made went up the page unsaid)
test("a running turn: the live line's chip says what it made so far, and grows with it; an artifact picked opens beside the chat, a picture comes into view, lit", () => {
  const turn = /** @type {any} */ ({ n: 1, status: "streaming", past: false, blocks: [], steers: [], segments: [], runId: "r1", startedAt: Date.now() });
  turn.aligned = labels.alignEvents(eventsOf(false));
  const live = /** @type {any} */ ({ turn, reply: { blocks: [{ type: "text", text: "Publishing the board." }], tailClosed: false }, blockHandles: [] });
  const chat = /** @type {any} */ ({ turns: [turn], live, following: true });
  live.chat = chat;
  tl.render(chat);
  tl.placeCards(turn);
  const chip = chipIn(".turn-live");
  assert.ok(chip, "the live line holds the chip");
  assert.equal(chip.classList.contains("hidden"), false);
  assert.equal(chip.querySelector(".made-chip-words").textContent, "Made 1");
  // It draws a picture: the chip that stood says so.
  tl.placeCards(turn, labels.alignEvents(eventsOf(true)));
  assert.equal(chipIn(".turn-live"), chip, "the chip that stood");
  assert.equal(chip.querySelector(".made-chip-words").textContent, "Made 2");
  assert.equal(chip.getAttribute("title"), "This turn made 1 artifact and 1 picture: press to list them");
  // Pressed: the list, the artifact named by the type its run said; picked, it opens beside the chat.
  chip.dispatch("click");
  assert.deepEqual(listed(), ["artifact:board-k3f9", "picture:v1"]);
  assert.match(body().querySelector('.zc-menu-item[data-key="artifact:board-k3f9"]').textContent, /Dashboard: opens beside the chat/);
  pick("artifact:board-k3f9");
  assert.deepEqual(opened.splice(0), ["board-k3f9"]);
  assert.deepEqual(listed(), [], "picking closed the list");
  // The picture picked: its card comes into view, lit, and the page no longer follows the newest words under it.
  chip.dispatch("click");
  const card = host.querySelector('.visual-card[data-visual="v1"]');
  assert.deepEqual(scrolled(() => pick("picture:v1")), [card]);
  assert.equal(card.classList.contains("made-lit"), true);
  assert.equal(chat.following, false);
  // The list opened again, the turn ends: the live line goes, and its chip says nothing more; the list opened for the
  // turn still picks for it.
  chip.dispatch("click");
  turn.status = "done";
  turn.endedAt = Date.now();
  chat.live = null;
  tl.render(chat);
  assert.equal(host.querySelector(".turn-live").classList.contains("hidden"), true);
  assert.equal(chip.classList.contains("hidden"), true);
  // The turn drawn anew at its end drew its card anew: the one on the page now comes into view.
  const now = host.querySelector('.visual-card[data-visual="v1"]');
  assert.ok(now?.isConnected);
  assert.deepEqual(scrolled(() => pick("picture:v1")), [now], "picked after the turn ended");
});

// (fails before: yes — a helper's picture had no way back to it but the card that launched the helper, up the page)
test("a helper's picture picked while the reader had closed the running turn's work: the work opens on the helper's card, held so", () => {
  const restore = helperSaid();
  try {
    const turn = /** @type {any} */ ({ n: 2, status: "streaming", past: false, blocks: [], steers: [], segments: [], runId: "r2", startedAt: Date.now() });
    // It asked a helper, then went on with words of its own: the helper's card stands in the work.
    turn.aligned = labels.alignEvents([
      { type: "round-start", round: 1, blocksBefore: 0 },
      { type: "tool-start", round: 1, id: "a1", name: "agent", args: "Sketch the flow" },
      { type: "subagent-start", round: 1, parent: "a1", agentId: "sa_1", exchange: 2, description: "Sketch the flow" },
      { type: "round-start", round: 2, blocksBefore: 1 },
    ]);
    const live = /** @type {any} */ ({ turn, reply: { blocks: [{ type: "text", text: "Asking a helper." }, { type: "text", text: "Reading while it sketches." }], tailClosed: false }, blockHandles: [] });
    const chat = /** @type {any} */ ({ turns: [turn], live, following: true });
    live.chat = chat;
    tl.render(chat);
    tl.placeCards(turn);
    const fold = host.querySelector("section[data-turn='2'] details.work-fold");
    const helper = host.querySelector('.sub-drew[data-agent="sa_1:2"]');
    assert.ok(fold && helper && fold.contains(helper), "the helper's card in the work");
    const chip = chipIn(".turn-live");
    assert.equal(chip.querySelector(".made-chip-words").textContent, "Made 2", "its picture and its artifact");
    // The reader closes the work, then picks the helper's picture.
    fold.querySelector("summary").dispatch("click");
    fold.open = false;
    fold.dispatch("toggle");
    chip.dispatch("click");
    assert.deepEqual(listed(), ["picture:sa_1:2:hv1", "artifact:notes-x1"]);
    assert.deepEqual(scrolled(() => pick("picture:sa_1:2:hv1")), [helper]);
    assert.equal(fold.open, true, "the work opened on it");
    assert.deepEqual([turn.foldHeld, turn.foldOpen], [true, true], "held open, as a press on its header holds it");
    assert.equal(helper.classList.contains("made-lit"), true);
  } finally {
    restore();
  }
});

// (fails before: yes — a settled turn's footer had no word of what it made)
test("a settled turn: its footer's chip, at the row's far end, says what it made and lists it", () => {
  const turn = /** @type {any} */ ({ n: 3, status: "done", past: false, blocks: [{ type: "text", text: "Here is the board." }], steers: [], segments: [], runId: "r3", startedAt: Date.now() - 5000, endedAt: Date.now() });
  turn.aligned = labels.alignEvents(eventsOf(true));
  const chat = /** @type {any} */ ({ turns: [turn], live: null, following: true });
  tl.render(chat);
  const row = host.querySelector("section[data-turn='3'] .a-foot .a-row");
  const chip = row?.querySelector(".made-chip");
  assert.ok(chip, "the footer's row holds the chip");
  assert.equal(chip.parentNode, row, "beside the actions, never among them: it shows with no pointer on the turn");
  assert.equal(chip.querySelector(".made-chip-words").textContent, "Made 2");
  chip.dispatch("click");
  assert.deepEqual(listed(), ["artifact:board-k3f9", "picture:v1"]);
  pick("artifact:board-k3f9");
  assert.deepEqual(opened.splice(0), ["board-k3f9"]);
  // A turn that made nothing has the chip hidden.
  const plain = /** @type {any} */ ({ n: 4, status: "done", past: false, blocks: [{ type: "text", text: "Nothing to show." }], steers: [], segments: [], runId: "r4", startedAt: Date.now() - 5000, endedAt: Date.now() });
  plain.aligned = labels.alignEvents([{ type: "round-start", round: 1, blocksBefore: 0 }]);
  tl.render({ turns: [turn, plain], live: null, following: true });
  assert.equal(host.querySelector("section[data-turn='4'] .made-chip")?.classList.contains("hidden"), true);
});

// (fails before: yes — a chat opened again, its turns read from the archive, said nothing of what they made)
test("a turn read back from the archive: once its work is read, the chip that stood says what it made", () => {
  const turn = /** @type {any} */ ({
    n: 5, status: "done", history: true, past: false, blocks: [{ type: "text", text: "Here is the board." }], steers: [], segments: [], startedAt: Date.now() - 5000, endedAt: Date.now(),
    visuals: [{ id: "v9", title: "Flow" }],
    held: { parts: [], tail: { blocks: [], toolCalls: 0, toolLegs: 0 }, next: 0, total: 2, calls: 0, legs: 0 },
  });
  const chat = /** @type {any} */ ({ chainId: "c9", turns: [turn], live: null, following: true, made: [{ call: "p9", name: "board-k3f9", v: 1, title: "Storyboard", type: "page" }] });
  tl.render(chat);
  const chip = chipIn("section[data-turn='5'] .a-row");
  assert.ok(chip, "the footer's chip, before the work is read");
  // Its work read (`takeWork`): the call that published, and the picture's card where the transcript lists it. The turn
  // is drawn again where it stands, as the read's end draws it (`redrawPast`).
  turn.held.parts.push({ tools: [{ id: "p9", name: "artifact", state: "done", args: "Storyboard" }] });
  turn.held.next = null;
  tl.render(chat);
  assert.equal(chipIn("section[data-turn='5'] .a-row"), chip, "the chip that stood");
  assert.equal(chip.classList.contains("hidden"), false);
  assert.equal(chip.getAttribute("title"), "This turn made 1 artifact and 1 picture: press to list them");
  chip.dispatch("click");
  assert.deepEqual(listed(), ["artifact:board-k3f9", "picture:v9"]);
  pick("artifact:board-k3f9");
  assert.deepEqual(opened.splice(0), ["board-k3f9"]);
});

/** A settled turn whose call `a3` asked the saved agent sa_3 (`asked`) or launched it, as its run told it. @param {number} n @param {boolean} asked */
const helperTurn = (n, asked) => {
  const turn = /** @type {any} */ ({ n, status: "done", past: false, blocks: [{ type: "text", text: "Asked it." }], steers: [], segments: [], runId: `r${n}`, startedAt: Date.now() - 5000, endedAt: Date.now() });
  turn.aligned = labels.alignEvents([
    { type: "round-start", round: 1, blocksBefore: 0 },
    { type: "tool-start", round: 1, id: "a3", name: "agent", args: "Sketch it", card: { kind: "subagent", title: "agent", subject: "Sketch it" } },
    { type: "subagent-start", round: 1, parent: "a3", agentId: "sa_3", exchange: 0, description: "Sketch it", prompt: "Sketch it", ...(asked ? { card: { tag: "designer", name: "Designer" }, asked: true } : {}) },
    { type: "subagent-end", round: 1, parent: "a3", agentId: "sa_3", status: "done", ok: true, ms: 2000, rounds: 1, toolCalls: 1, report: "Drawn." },
    { type: "tool-end", round: 1, id: "a3", ok: true },
  ]);
  return turn;
};

// (fails before: yes — the reviewer's of 12-09: a saved agent's card is no `.sub-drew`, and a pick found nothing)
test("a picture a saved agent drew, picked: the agent's card comes into view, lit", () => {
  const was = { drewOf: chipActions.drewOf, madeOf: chipActions.madeOf };
  chipActions.drewOf = (/** @type {string} */ id) => (id === "sa_3" ? { chain: "c1", drew: [{ id: "hv3", title: "Login screen" }] } : null);
  chipActions.madeOf = () => [];
  try {
    const turn = helperTurn(6, true);
    tl.render({ turns: [turn], live: null, following: true });
    const card = host.querySelector('section[data-turn="6"] .ask-card');
    assert.ok(card, "the saved agent's card");
    const chip = chipIn("section[data-turn='6'] .a-row");
    assert.equal(chip.querySelector(".made-chip-words").textContent, "Made 1");
    chip.dispatch("click");
    assert.deepEqual(listed(), ["picture:sa_3:0:hv3"]);
    assert.deepEqual(scrolled(() => pick("picture:sa_3:0:hv3")), [card]);
    assert.equal(card.classList.contains("made-lit"), true);
  } finally {
    Object.assign(chipActions, was);
  }
});

// (fails before: yes — the reviewer's of 12-09: what a helper published after its turn ended reached its card's Made
// line, which follows the store, and never the chip, which only a lay-out read)
test("a helper that publishes once its turn has ended: the store speaks, and the footer's chip says it", () => {
  const was = { drewOf: chipActions.drewOf, madeOf: chipActions.madeOf };
  /** @type {any[]} */
  let published = [];
  chipActions.drewOf = () => null;
  chipActions.madeOf = (/** @type {string} */ id) => (id === "sa_3" ? published : []);
  try {
    const turn = helperTurn(7, false);
    tl.render({ turns: [turn], live: null, following: true });
    const chip = chipIn("section[data-turn='7'] .a-row");
    assert.equal(chip.classList.contains("hidden"), true, "nothing made yet");
    published = [{ name: "notes-x1", v: 1, title: "Notes" }];
    storeMoved();
    assert.equal(chip.classList.contains("hidden"), false);
    assert.equal(chip.getAttribute("title"), "This turn made 1 artifact: press to list them");
  } finally {
    Object.assign(chipActions, was);
  }
});

// (fails before: yes — the reviewer's of 12-09: every lay-out, one a frame while words stream, read the helpers again)
test("a lay-out that laid no card anew reads nothing again", () => {
  const was = { drewOf: chipActions.drewOf, madeOf: chipActions.madeOf };
  let reads = 0;
  chipActions.drewOf = () => (reads++, null);
  chipActions.madeOf = () => [];
  try {
    const turn = helperTurn(8, false);
    tl.render({ turns: [turn], live: null, following: true });
    const after = reads;
    assert.ok(after > 0, "read once it was drawn");
    // Its footer drawn again lays the turn out again, its cards as they stood.
    tl.drawFoot(turn);
    assert.equal(reads, after, "not read again");
    tl.placeCards(turn);
    assert.ok(reads > after, "its cards laid anew: read again");
  } finally {
    Object.assign(chipActions, was);
  }
});

// (fails before: yes — a saved agent's card leaves the chat once its answer reached the main agent: the pick scrolled to
// a hidden card, and nothing showed)
test("a saved agent's card that left the chat: picking what it drew brings that card back, into view", () => {
  const was = { drewOf: chipActions.drewOf, madeOf: chipActions.madeOf, cardClosed: chipActions.cardClosed };
  const closed = new Set(["sa_3:0"]);
  chipActions.drewOf = (/** @type {string} */ id) => (id === "sa_3" ? { chain: "c1", drew: [{ id: "hv5", title: "Login screen" }] } : null);
  chipActions.madeOf = () => [];
  chipActions.cardClosed = {
    has: (/** @type {string} */ id, /** @type {number} */ exchange) => closed.has(`${id}:${exchange}`),
    close: (/** @type {string} */ id, /** @type {number} */ exchange) => void closed.add(`${id}:${exchange}`),
    // As the page's: the card comes back, and each card paints again as the store speaks.
    open: (/** @type {string} */ id, /** @type {number} */ exchange) => {
      if (closed.delete(`${id}:${exchange}`)) storeMoved();
    },
  };
  try {
    const turn = helperTurn(9, true);
    tl.render({ turns: [turn], live: null, following: true });
    const card = host.querySelector('section[data-turn="9"] [data-helper="sa_3:0"]');
    assert.ok(card, "the agent's card, marked by its exchange");
    assert.equal(card.classList.contains("hidden"), true, "left the chat");
    chipIn("section[data-turn='9'] .a-row").dispatch("click");
    assert.deepEqual(scrolled(() => pick("picture:sa_3:0:hv5")), [card]);
    assert.equal(card.classList.contains("hidden"), false, "back in the chat");
    assert.deepEqual([...closed], []);
  } finally {
    Object.assign(chipActions, was);
  }
});

// (fails before: yes — a pick whose card was not on the page did nothing, unsaid)
test("a picture picked from a list opened before the chat was switched away: the pick says it is not in the chat now", () => {
  const restore = helperSaid();
  try {
    const turn = helperTurn(10, false);
    turn.aligned = labels.alignEvents(eventsOf(true));
    tl.render({ turns: [turn], live: null, following: true });
    chipIn("section[data-turn='10'] .a-row").dispatch("click");
    assert.deepEqual(listed(), ["artifact:board-k3f9", "picture:v1"]);
    // Another chat shown meanwhile: this one's turn is on the shelf.
    tl.render({ turns: [], live: null, following: true });
    toasts.length = 0;
    assert.deepEqual(scrolled(() => pick("picture:v1")), []);
    assert.deepEqual(toasts, ["That picture is not in the chat now."]);
  } finally {
    restore();
  }
});

test("the chip's look: quiet, at the footer's far end before the Reviewed chip, and a picked card lit with a ring that fades", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../src/ui/harness/aqua.css", import.meta.url), "utf8");
  assert.match(css, /\.a-row > \.made-chip \{ margin-left: auto; \}/);
  assert.match(css, /\.a-row > \.made-chip:not\(\.hidden\) ~ \.a-reviewed \{ margin-left: 0; \}/);
  assert.match(css, /\.made-lit \{ animation: made-lit 1200ms/);
  assert.match(css, /\.made-chip-ic \{ color: var\(--color-sys-purple-text\); \}/);
});
