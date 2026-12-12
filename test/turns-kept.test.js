// @ts-check
// A turn's end in the open chat draws what changed (the performance pass of 11-30). The page reads the chat again at
// each turn's end, and the reading made every turn anew, and the timeline drew each of them anew — every answer's
// markdown, its cards and its rows, sixty turns of a long chat for the one that ended. An ended turn the reading holds
// unchanged is now the page's own turn, and the timeline keeps the rows it drew of a turn that stands: in the chat drawn
// again, and in the chat drawn just before it, for a switch there and back. The real timeline draws here, on the stub
// document.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stubDocument } from "./helpers/dom-stub.js";
import * as history from "../src/ui/harness/conversation/history.js";

/** A turn as the transcript lists it. @param {number} n @param {Record<string, any>} [more] */
const said = (n, more = {}) => ({ n, turnId: `t${n}`, requestIds: [`req-${n}`], user: { role: "user", content: [{ type: "text", text: `turn ${n}` }] }, final: { role: "assistant", content: [{ type: "text", text: `Turn ${n} done.` }] }, ...more });
/** A compaction's row, made after turn `after`. @param {number} id @param {number} after */
const row = (id, after) => ({ type: "compaction", id, afterTurn: after, fromTurn: 1, toTurn: after, kind: "plain", method: "fold", chars: 0, at: id, detail: { before: 2, after: 1 }, undoable: false });
/** Where each compaction's row is: per turn, the ids before it and after it. @param {any[]} turns */
const where = (turns) => turns.map((t) => [t.n, ...[t.boundaries, t.boundariesAfter].map((l) => (l || []).map((/** @type {any} */ b) => b.id))]);

// (fails before: yes — every reading made every turn anew)
test("a reading keeps each ended turn it holds unchanged: the same turn, its boundary rows placed again", () => {
  const [r1, r2, r3] = [said(1), said(2), said(3)];
  const first = history.transcriptTurns({ turns: [r1, r2], boundaries: [row(5, 1)] });
  const second = history.transcriptTurns({ turns: [r1, r2, r3], boundaries: [row(5, 1), row(6, 2)] }, first);
  assert.equal(second[0], first[0], "turn 1 is the page's own");
  assert.notEqual(second[1], first[1], "turn 2 is made anew: the turn after it, whose ask its reply may say, is new");
  assert.deepEqual(where(second), [[1, [], []], [2, [5], []], [3, [6], []]], "each row once, where a reading places it");
  const third = history.transcriptTurns({ turns: [r1, r2, r3], boundaries: [row(5, 1), row(6, 2)] }, second);
  assert.ok(third.every((t, i) => t === second[i]), "the same turns");
  assert.deepEqual(where(third), where(second), "no row placed twice");
  // What the turn is made of moved: the server's turn written again, its reviews, a turn still open.
  assert.notEqual(history.transcriptTurns({ turns: [said(1), r2, r3] }, third)[0], third[0], "a turn written since");
  assert.notEqual(history.transcriptTurns({ turns: [r1, r2, r3], reviews: { 1: [{ by: "w" }] } }, third)[0], third[0], "its reviews moved");
  const open = said(4, { open: true, final: null });
  const live = history.transcriptTurns({ turns: [r1, r2, r3, open] }, third);
  assert.notEqual(history.transcriptTurns({ turns: [r1, r2, r3, open] }, live)[3], live[3], "a turn still open is read anew");
});

// (fails before: yes — the reading made the turn anew; and kept, its blocks were made again from its own work)
test("a kept turn's work read before stays as read: its blocks are not made again from it", () => {
  const raw = said(1, { workCount: 1 });
  const [turn] = history.transcriptTurns({ turns: [raw] });
  assert.ok(history.takeWork(turn, { from: 0, total: 1, next: null, work: [{ role: "assistant", content: [{ type: "text", text: "Looking." }] }] }));
  const blocks = turn.blocks;
  const [kept] = history.withReadWork(history.transcriptTurns({ turns: [raw] }, [turn]), [turn]);
  assert.equal(kept, turn);
  assert.equal(kept.blocks, blocks);
  assert.deepEqual(kept.blocks.map((/** @type {any} */ b) => b.text), ["Looking.", "Turn 1 done."]);
});

/** @type {ReturnType<typeof stubDocument>} */
let dom;
/** @type {any} */
let tl;
/** @type {any} */
let host;
const g = /** @type {any} */ (globalThis);
const ADDED = ["requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver", "ResizeObserver", "getComputedStyle", "localStorage", "sessionStorage"].filter((k) => !(k in g));
const fetchWas = g.fetch;
let near = false;

before(async () => {
  dom = stubDocument();
  g.requestAnimationFrame ||= () => 0;
  g.cancelAnimationFrame ||= () => {};
  // A row is near the screen as it is watched while `near` is on: its loads run at once.
  g.IntersectionObserver ||= class {
    /** @param {(entries: any[]) => void} cb */
    constructor(cb) { this.cb = cb; }
    /** @param {any} el */
    observe(el) { if (near) this.cb([{ isIntersecting: true, target: el }]); }
    unobserve() {}
    disconnect() {}
  };
  g.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  g.getComputedStyle ||= () => ({});
  g.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
  g.sessionStorage ||= g.localStorage;
  Object.assign(g.window, { setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, getSelection: () => ({ toString: () => "", removeAllRanges() {}, rangeCount: 0 }) });
  const d = /** @type {any} */ (dom.document);
  d.addEventListener ||= () => {};
  d.removeEventListener ||= () => {};
  g.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const { createTimeline } = await import("../src/ui/harness/conversation/timeline.js");
  host = document.createElement("div");
  document.body.append(host);
  tl = createTimeline(host, /** @type {any} */ ({}));
});
after(() => {
  g.fetch = fetchWas;
  for (const k of ADDED) delete g[k];
  dom.restore();
});

/** The turns' rows in the transcript, by their numbers. @returns {Map<string, any>} */
const rows = () => new Map(host.querySelectorAll(".transcript-inner section.turn").map((/** @type {any} */ s) => [s.getAttribute("data-turn"), s]));
/** The element under `el` that holds `text` as markup: a block's drawn markdown. @param {any} el @param {string} text @returns {any} */
const markupOf = (el, text) => {
  if (String(el.html ?? "").includes(text)) return el;
  for (const k of el.children || []) {
    const found = markupOf(k, text);
    if (found) return found;
  }
  return null;
};
/** A chat of `n` ended turns, read as the page reads one. @param {string} key @param {number} n */
const chatOf = (key, n) => ({ id: key, turns: history.transcriptTurns({ turns: Array.from({ length: n }, (_, i) => said(i + 1, { turnId: `${key}-${i + 1}` })) }), live: null });

// (fails before: yes — the render cleared every row and drew each turn anew, its markdown read again)
test("a turn's end draws the turn that changed: the rows that stand keep their elements and their answer's markdown", () => {
  const [r1, r2, r3] = [said(1), said(2), said(3)];
  const chat = { id: "c", turns: history.transcriptTurns({ turns: [r1, r2] }), live: null };
  tl.render(chat);
  const was = rows();
  const answer = markupOf(was.get("1"), "Turn 1 done.");
  assert.ok(answer, "turn 1's answer drawn");
  chat.turns = history.transcriptTurns({ turns: [r1, r2, r3] }, chat.turns);
  tl.render(chat);
  const now = rows();
  assert.deepEqual([...now.keys()], ["1", "2", "3"], "in their order");
  assert.equal(now.get("1"), was.get("1"), "turn 1's row stands");
  assert.equal(markupOf(now.get("1"), "Turn 1 done."), answer, "its answer is the element drawn before");
  assert.notEqual(now.get("2"), was.get("2"), "turn 2, read anew, is drawn anew");
  assert.equal(was.get("2").isConnected, false, "its old row is gone from the page");
  // A turn drawn live is its stream's to draw: it starts over at each render.
  const running = { ...chat.turns[2], status: "streaming", past: false, history: false };
  chat.turns = [chat.turns[0], chat.turns[1], running];
  tl.render(chat);
  const drawnLive = rows().get("3");
  tl.render(chat);
  assert.notEqual(rows().get("3"), drawnLive, "a live turn is drawn anew");
  assert.equal(rows().get("1"), was.get("1"), "beside the rows that stand");
});

// (fails before: no — every render drew every row anew; this holds it as rows are kept)
test("a turn of the page's own that moved on what its row was made from is drawn anew: numbered as it ends, its times", () => {
  const mine = /** @type {any} */ ({ n: 1, status: "done", past: false, blocks: [{ type: "text", text: "Mine done." }], steers: [], segments: [], startedAt: 1_000, endedAt: 61_000, userText: "go" });
  const chat = { id: "p", turns: [mine], live: null };
  tl.render(chat);
  const drawn = rows().get("1");
  tl.render(chat);
  assert.equal(rows().get("1"), drawn, "standing: kept");
  mine.n = 2;
  tl.render(chat);
  assert.deepEqual([...rows().keys()], ["2"], "its row says its number");
  const numbered = rows().get("2");
  assert.notEqual(numbered, drawn);
  mine.endedAt = 121_000;
  tl.render(chat);
  assert.notEqual(rows().get("2"), numbered, "its fold's time moved");
  assert.match(rows().get("2").querySelector(".work-label")?.textContent ?? "Worked for 2m", /Worked for 2m/);
});

// (fails before: yes — a switch back drew the chat anew)
test("a switch to another chat and back keeps the first chat's rows; a third chat lets them go", () => {
  const a = chatOf("a", 2);
  const b = chatOf("b", 1);
  const c = chatOf("c", 1);
  tl.render(a);
  const drawn = rows();
  tl.render(b);
  assert.notEqual(rows().get("1"), drawn.get("1"), "out of the transcript while another chat shows");
  assert.ok(host.querySelector(".transcript-shelf.hidden").contains(drawn.get("1")), "on the shelf, hidden");
  tl.render(a);
  assert.equal(rows().get("1"), drawn.get("1"), "back where it stood");
  assert.equal(rows().get("2"), drawn.get("2"));
  tl.render(b);
  tl.render(c);
  tl.render(a);
  assert.notEqual(rows().get("1"), drawn.get("1"), "drawn anew after a third chat");
  assert.notEqual(markupOf(rows().get("1"), "Turn 1 done."), markupOf(drawn.get("1"), "Turn 1 done."), "its markdown with it");
  assert.equal(drawn.get("1").isConnected, false, "the old drawing out of the document");
});

// (fails before: yes — the shelf kept all the earlier pages, then moved them back just to discard them)
test("a chat leaves only the page it can show on return, even after Load earlier", () => {
  const a = chatOf("expanded", 132);
  tl.render(a);
  const page = rows();
  const earlier = host.querySelector(".load-earlier");
  earlier.onclick();
  earlier.onclick();
  const all = rows();
  assert.equal(all.size, 132);
  tl.render(chatOf("short", 2));
  const shelf = host.querySelector(".transcript-shelf");
  assert.equal(shelf.querySelectorAll("section.turn").length, page.size);
  assert.equal(all.get("1").isConnected, false);
  assert.equal(all.get("1").children.length, 0, "no discarded drawing held by a pending frame");
  tl.render(a);
  const back = rows();
  assert.equal(back.size, page.size);
  for (const [n, row] of page) assert.equal(back.get(n), row, "the newest page kept");
  earlier.onclick();
  assert.ok(rows().get("72"));
  assert.notEqual(rows().get("72"), all.get("72"), "earlier rows can be made anew");
});

/** The newest turn with a run, its work drawn from the archive when the log is unavailable. */
const fallback = () => {
  const [turn] = history.transcriptTurns({ turns: [said(1, { run: true, workCount: 1 })] });
  assert.ok(history.takeWork(turn, { from: 0, total: 1, next: null, work: [{ role: "assistant", tools: [{ id: "read", name: "read", input: { path: "a.txt" }, result: "text" }] }] }));
  const part = turn.held.parts.find((/** @type {any} */ p) => p.tools);
  const open = async () => {
    rows().get("1").querySelector(".work-fold").open = true;
    await tl.readWork();
    tl.foldWork();
    assert.ok(part.el?.children.length, "the card has its contents");
    return part.el;
  };
  return { turn, open };
};

// (fails before: yes — the switch took apart every expanded page before it could draw the next chat)
test("earlier rows leave at once and are dismantled between frames, even on a quick return", async () => {
  const a = chatOf("return", 64);
  const { turn, open } = fallback();
  a.turns[0] = turn;
  tl.render(a);
  const original = g.requestIdleCallback;
  /** @type {Function[]} */
  const tasks = [];
  g.requestIdleCallback = (/** @type {Function} */ fn) => tasks.push(fn);
  try {
    host.querySelector(".load-earlier").onclick();
    const old = rows().get("1");
    const box = await open();
    tl.render(chatOf("other", 1));
    assert.equal(old.isConnected, false);
    assert.equal(tasks.length, 1);
    assert.ok(old.children.length);
    tl.render(a);
    host.querySelector(".load-earlier").onclick();
    const fresh = rows().get("1");
    const current = await open();
    assert.notEqual(current, box);
    assert.notEqual(fresh, old);
    for (let i = 0; i < 4 && tasks.length; i++) tasks.shift()?.({ timeRemaining: () => 0 });
    assert.equal(tasks.length, 0);
    assert.equal(old.children.length, 0);
    assert.ok(fresh.isConnected && fresh.children.length);
    assert.ok(fresh.contains(current) && current.children.length, "the old callback left the new cards alone");
  } finally {
    if (original) g.requestIdleCallback = original;
    else delete g.requestIdleCallback;
  }
});

// (fails before: yes — the collapsed turn left room on the shelf for a row outside the newest page)
test("the page boundary counts collapsed rewinds too", () => {
  const a = chatOf("rewound", 61);
  a.turns[4].rewound = { line: "r", from: 5, to: 5 };
  tl.render(a);
  assert.equal(rows().size, 59);
  host.querySelector(".load-earlier").onclick();
  const first = rows().get("1");
  assert.equal(rows().size, 60);
  tl.render(chatOf("elsewhere", 1));
  assert.equal(first.isConnected, false);
});

// (fails before: no — each render drew anew; this holds a turn to one row as rows are kept: the chat drawn before kept its
// row of a turn the chat shown holds too, and the two rows followed the turn's cards)
test("a turn has one row: the chat shown under another object takes its turns' rows back from the shelf", () => {
  const [turn] = history.transcriptTurns({ turns: [said(1, { turnId: "one-1" })] });
  tl.render({ id: "one", turns: [turn], live: null });
  const drawn = rows().get("1");
  tl.render({ id: "one", turns: [turn], live: null });
  assert.equal(rows().get("1"), drawn, "the same row, in the transcript");
  assert.equal(host.querySelectorAll("section.turn").filter((/** @type {any} */ s) => s.getAttribute("data-turn") === "1").length, 1, "and none left on the shelf");
});

// (fails before: yes — the review of 11-30: a kept turn kept its read's end, and a read that failed stood failed for the
// page's life; each reading had made the turn anew, and read it again)
test("a kept turn's run read that failed is read again at its next draw; a run the log no longer holds is asked no more", async () => {
  /** @type {Record<string, number>} the status each run's read answers */
  const answers = { "req-1": 500, "req-2": 404 };
  /** @type {string[]} */
  const asked = [];
  g.fetch = async (/** @type {string} */ url) => {
    const run = /\/runs\/([^/]+)\/events/.exec(url)?.[1];
    if (run) asked.push(run);
    const status = run ? answers[run] ?? 200 : 200;
    return { ok: status === 200, status, statusText: String(status), json: async () => (status === 200 ? { events: [], totals: {} } : { error: "no" }) };
  };
  near = true;
  try {
    const raw = [said(1, { turnId: "rr-1", run: true }), said(2, { turnId: "rr-2", run: true })];
    const chat = { id: "rr", turns: history.transcriptTurns({ turns: raw }), live: null };
    const settle = () => new Promise((r) => setTimeout(r, 20));
    tl.render(chat);
    await settle();
    assert.deepEqual(asked.sort(), ["req-1", "req-2"], "each read once");
    asked.length = 0;
    chat.turns = history.transcriptTurns({ turns: raw }, chat.turns);
    tl.render(chat);
    await settle();
    assert.deepEqual(asked, ["req-1"], "the one that failed on the way, again; the swept one, not");
  } finally {
    near = false;
    g.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
  }
});

// (fails before: yes — the rail read the rows in the order their views were made: after Load earlier, the turns drawn
// first came first)
test("the rail's turn on screen is read in the chat's order however its rows were kept", () => {
  const src = readFileSync(new URL("../src/ui/harness/conversation/timeline.js", import.meta.url), "utf8");
  assert.match(src, /const tops = \(turnTops \|\|= shownTurns\(\)\.map\(\(t\) => view\.get\(t\)\?\.root\.offsetTop \?\? -1\)\);/);
  assert.match(src, /dropTurn\(turn\) \{\s+const v = view\.get\(turn\);\s+if \(!v\) return;\s+dropView\(turn, v\);/, "a row taken out alone is let go as any other");
  const app = readFileSync(new URL("../src/ui/harness/app.js", import.meta.url), "utf8");
  assert.match(app, /const turns = withReadRuns\([^\n]+\n\s+\/\/ [^\n]+\n\s+for \(const t of turns\) if \(t\.paused\) t\.paused = null;/, "a question a kept turn held is the read's to say again");
});

// (fails before: yes — the reviews of 11-30: the chat drawn before stood off the document, and a row of it that follows a
// store (lib/follow-drawn.js: a held card, a sub-agent's mark) let the store go there, and came back on the switch back
// deaf to it; then, on a shelf in the document, it painted from the stores of the chat on screen — a sub-agent's "files
// wait · Review" went, for good)
test("a row of the chat drawn just before follows its store on the shelf, deaf, hears what it missed once back, and lets it go once a third chat is drawn", async () => {
  const { followWhileDrawn, whenBack } = await import("../src/ui/harness/lib/follow-drawn.js");
  const { isAside } = await import("../src/ui/lib/dom.js");
  const [a, b, c] = [chatOf("fa", 1), chatOf("fb", 1), chatOf("fc", 1)];
  tl.render(a);
  const row = document.createElement("div");
  rows().get("1").append(row);
  /** @type {Set<() => void>} */
  const heard = new Set();
  const speak = () => { for (const fn of [...heard]) fn(); };
  let painted = 0;
  let gone = false;
  followWhileDrawn(/** @type {any} */ (row), (fn) => (heard.add(fn), () => void heard.delete(fn)), () => void painted++, () => void (gone = true));
  await Promise.resolve();
  assert.equal(isAside(/** @type {any} */ (row)), false);
  tl.render(b);
  await Promise.resolve();
  assert.deepEqual([row.isConnected, isAside(/** @type {any} */ (row))], [true, true], "on the shelf: in the document, set aside");
  speak();
  speak();
  let back = 0;
  whenBack(/** @type {any} */ (row), () => void back++);
  assert.deepEqual([painted, gone, back], [0, false, 0], "followed, and deaf: the store speaks for the chat on screen");
  tl.render(a);
  assert.deepEqual([painted, gone, back], [1, false, 1], "back: it hears what it missed, once, and what waited for it runs");
  speak();
  assert.equal(painted, 2, "and follows on");
  tl.render(b);
  tl.render(c);
  await Promise.resolve();
  speak();
  assert.deepEqual([painted, gone, row.isConnected], [2, true, false], "let go with its chat's drawing");
});

// (fails before: yes — the review of 11-30: a switch draws the chat before its stores move to it, and a row drawn then, or
// back from the shelf, read the chat it came from: its list said this chat's sub-agent was gone, and the row let go of the
// files it had waiting, for good)
test("what a store that follows one chat says of the chat on screen is not known until it holds that chat", () => {
  const app = readFileSync(new URL("../src/ui/harness/app.js", import.meta.url), "utf8");
  assert.match(app, /const holdsShown = \(store\) => \{\s+const chat = chatOf\(state\.currentId\);\s+return !!chat\?\.chainId && String\(store\.chainId\(\) \?\? ""\) === String\(chat\.chainId\);\s+\};/);
  for (const said of [
    /chipActions\.subagentDelivery = \(id, exchange\) => \{\s+const row = holdsShown\(subagentStore\) \? subagentStore\.row\(id\) : null;/,
    /chipActions\.subagentsKnown = \(\) => holdsShown\(subagentStore\) && subagentStore\.known\(\);/,
    /const w = holdsShown\(subagentStore\) \? subagentStore\.row\(id\)\?\.work : null;/,
    /sealed: holdsShown\(subagentStore\) \? subagentStore\.sealed\(n\) : null/,
  ])
    assert.match(app, said);
});

// (fails before: yes — the review of 11-30: what the shelf holds was offered, scrolled and heard for as if on screen)
test("the shelf is heard for as the transcript is, and what comes back from it is laid out as drawn anew", () => {
  const src = readFileSync(new URL("../src/ui/harness/conversation/timeline.js", import.meta.url), "utf8");
  assert.match(src, /const shelf = h\("div", \{ class: "transcript-shelf hidden", "data-aside": "" \}\);/);
  assert.match(src, /host\.addEventListener\("load", [^]{0,200}?host\.addEventListener\("error", /, "an image that loads on the shelf stops its shimmer");
  assert.match(src, /for \(const v of coming\) if \(v\.shots\) shotsToNewest\(v\.shots\);/, "a strip moved back at its newest");
  assert.match(src, /placeChildren\(inner, rows\);\s+turnTops = null;\s+\/\/ [^\n]+\n\s+catchUp\(\);/);
  assert.match(src, /if \(isAside\(card\)\) whenBack\(card, offer\);\s+else offer\(\);/, "a card's Outputs offered once it is back");
  const ui = readFileSync(new URL("../src/ui/harness/lib/ui.js", import.meta.url), "utf8");
  assert.match(ui, /o\.anchor\?\.isConnected === false \|\| isAside\(o\.anchor\)/, "a menu anchored to a row set aside closes");
});

// (fails before: yes — the measures of 11-30 at 52b38818d: a kept turn had its footer, memory note and tree card made
// anew at each turn's end, every part under every reply put in the page again — the page's style work rose — and a
// pointer resting on one lost its hover and its press, a card the person had opened closing)
test("a kept turn's footer, memory note and tree card are drawn over the ones that stand; one the person opened stays open", () => {
  const related = { told: 2, sessions: [{ id: "s1", title: "An earlier chat" }] };
  const [r1, r2, r3] = [said(1, { turnId: "parts-1", facts: { memory: { related } } }), said(2, { turnId: "parts-2" }), said(3, { turnId: "parts-3" })];
  const chat = { id: "parts", turns: history.transcriptTurns({ turns: [r1, r2] }), live: null };
  // Its tree card, and the answer to a command it ran: a settings card whose rows fold under its words.
  Object.assign(chat.turns[0], {
    tree: { totals: { files: 1, added: 3, removed: 1 }, files: [{ path: "a.js", status: "modified", added: 3, removed: 1 }] },
    command: true,
    commandText: "/effort max",
    card: { kind: "settings-change", lead: "Effort: Max", changes: [{ path: "effort", from: "high", to: "max" }] },
  });
  tl.render(chat);
  const parts = () => ["a-foot", "memory-note", "tree-card", "shim-answer", "card-detail"].map((k) => rows().get("1").querySelector(`.${k}`));
  const was = parts();
  assert.deepEqual(was.map(Boolean), [true, true, true, true, true], "turn 1 has its footer, memory note, tree card and command's answer");
  const row = rows().get("1");
  was[2].open = true;
  was[4].open = true;
  chat.turns = history.transcriptTurns({ turns: [r1, r2, r3] }, chat.turns);
  tl.render(chat);
  assert.equal(rows().get("1"), row, "turn 1's row stands");
  assert.deepEqual(parts().map((el, i) => el === was[i]), [true, true, true, true, true], "each the element that stood");
  assert.deepEqual([was[2].open, was[4].open], [true, true], "the folds the person opened stay open: a part's own, and one inside a part");
  assert.equal(was[1].open, false, "one they left closed stays closed");
});

// (fails before: yes — the review of pf-parts, 11-30: the footer's status line and its action row were matched by their
// tag, so a line that came in above a kept row drew the row as the line and made the row anew, its buttons under the
// pointer with it)
test("a status line that comes into a kept footer leaves its action row and buttons as they stand", () => {
  const [r1, r2] = [said(1, { turnId: "foot-1" }), said(2, { turnId: "foot-2" })];
  const chat = { id: "foot", turns: history.transcriptTurns({ turns: [r1, r2] }), live: null };
  tl.render(chat);
  const foot = rows().get("1").querySelector(".a-foot");
  const row = foot.querySelector(".a-row");
  const buttons = row.querySelectorAll("button");
  assert.ok(buttons.length > 0 && !foot.querySelector(".a-status"), "its row of actions, no status line");
  chat.turns[0].unanswered = { by: "Codex" };
  tl.drawFoot(chat.turns[0]);
  assert.equal(rows().get("1").querySelector(".a-foot"), foot, "the footer that stood");
  assert.ok(foot.querySelector(".a-status")?.textContent.includes("question left unanswered"), "its line came in");
  assert.equal(foot.querySelector(".a-row"), row, "the row as it stood");
  assert.deepEqual(row.querySelectorAll("button").map((/** @type {any} */ b, /** @type {number} */ i) => b === buttons[i]), buttons.map(() => true), "each button as it stood");
});

// (fails before: yes — the review of pf-parts, 11-30: a note that could not read its words kept them so, kept on the page
// as it now is, and never read them again)
test("a memory note whose words could not be read reads them again as it opens next, drawn over or not", async () => {
  const { memoryNoteEl } = await import("../src/ui/harness/conversation/cards.js");
  const { morph } = await import("../src/ui/lib/dom.js");
  let fail = true;
  const cb = { told: async () => { if (fail) throw new Error("offline"); return ["Prefer small commits."]; } };
  const related = { told: 1, sessions: [{ id: "s1", title: "An earlier chat" }] };
  const live = memoryNoteEl(related, cb);
  const open = async () => {
    live.open = true;
    live.dispatch("toggle");
    await new Promise((r) => setImmediate(r));
    return live.querySelector(".memory-note-told").textContent;
  };
  assert.equal(await open(), "Memory could not be read just now.");
  fail = false;
  morph(live, memoryNoteEl(related, cb));
  assert.equal(await open(), "Prefer small commits.", "read again");
});

// (fails before: yes — the note read its words into the one it made, which a note drawn over the one on the page spent:
// the note on the page stayed empty, and what it had read was drawn away)
test("a memory note drawn over the one that stands reads into it, once, and keeps what it read", async () => {
  const { memoryNoteEl } = await import("../src/ui/harness/conversation/cards.js");
  const { morph } = await import("../src/ui/lib/dom.js");
  let reads = 0;
  const cb = { told: async () => (reads++, ["Prefer small commits."]) };
  const related = { told: 1, sessions: [{ id: "s1", title: "An earlier chat" }] };
  const live = memoryNoteEl(related, cb);
  assert.equal(morph(live, memoryNoteEl(related, cb)), live, "drawn over in place");
  live.open = true;
  live.dispatch("toggle");
  await new Promise((r) => setImmediate(r));
  const told = live.querySelector(".memory-note-told");
  assert.deepEqual([told.textContent, reads], ["Prefer small commits.", 1], "read into the note on the page");
  morph(live, memoryNoteEl(related, cb));
  live.open = true;
  live.dispatch("toggle");
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([live.querySelector(".memory-note-told"), told.textContent, reads], [told, "Prefer small commits.", 1], "kept, and read once");
});

// (fails before: yes — the review of pf-parts, 11-30: a press that named the element its draw made acted on one a draw
// over the page had spent, and kept it; a card that holds its own state was drawn into)
test("what a part under a reply does acts on the element that stands, and a card with its own state stands as itself", () => {
  const read = (/** @type {string} */ f) => readFileSync(new URL(`../src/ui/harness/conversation/${f}`, import.meta.url), "utf8");
  const turn = read("turn.js");
  assert.match(turn, /menu\(items, \{ anchor: e\.currentTarget,/, "Details opens on the button pressed, the one that stands");
  assert.match(turn, /onclick: \(\/\*\* @type \{any\} \*\/ e\) => \{ if \(e\.currentTarget\.classList\.contains\("is-guided"\)\) onPress\?\.\(\); \}/, "a Reviewed chip reads the chip pressed");
  assert.match(turn, /class: "turn-offer turn-plan-offer", "data-self": ""/, "the plan offer paints its depth itself");
  assert.match(turn, /class: "shim-answer" \}/, "a command's answer holds nothing of its own: drawn over in place");
  const ix = read("interaction.js");
  for (const cls of ["ix-error ix-resume ix-ask", "ix-error ix-resume ix-ask ix-switch", "ix-error ix-limit"]) assert.ok(ix.includes(`class: "${cls}", "data-self": ""`), cls);
  assert.match(ix, /card\.setAttribute\("data-self", ""\);\s+return card;/, "the error banner, whose resend is spent once");
  const tl2 = read("timeline.js");
  assert.match(tl2, /if \(was\) \{\s+v\.shim = over\(was\.shim, v\.shim\);\s+v\.offer = over\(was\.offer, v\.offer\);\s+v\.memoryNote = over\(was\.memoryNote, v\.memoryNote\);\s+v\.unused = over\(was\.unused, v\.unused\);\s+v\.foot = over\(was\.foot, v\.foot\);\s+v\.tree = over\(was\.tree, v\.tree\);\s+\}\s+layout\(turn, v\);/);
  assert.match(tl2, /v\.foot = over\(v\.foot, footerEl\(turn, footActs\(chat, turn, replyTextOf\(turn\.blocks \|\| \[\]\)\)\)\);/, "a waiting message's footer said again in place");
});

// ── What a turn with no row lets go of ───────────────────────────────────────────────────────────────────────────────
/** A run's events as a read answers them: a call, a fold of its older rounds, its checklist. @param {string} run */
const runOf = (run) => [
  { n: 1, type: "round-start", round: 1 },
  { n: 2, type: "tool-start", round: 1, id: `${run}-c`, name: "read", args: "a.txt" },
  { n: 3, type: "tool-end", round: 1, id: `${run}-c`, ok: true },
  { n: 4, type: "compaction", round: 1, fromRound: 1, toRound: 1 },
  { n: 5, type: "plan", round: 1, items: [{ text: `the plan of ${run}`, status: "doing" }] },
];
/**
 * The page's reads answered as the server answers them, each run's read counted; a read of a run `held` names waits
 * until `release` is said. @returns {{ asked: string[], held: Set<string>, release: () => void }}
 */
const reads = () => {
  /** @type {string[]} */
  const asked = [];
  /** @type {(() => void)[]} */
  const waiting = [];
  /** @type {Set<string>} */
  const held = new Set();
  g.fetch = async (/** @type {string} */ url) => {
    const m = /\/runs\/([^/]+)\/events\?since=(\d+)/.exec(url);
    if (m) asked.push(m[1]);
    if (m && held.has(m[1])) await new Promise((r) => waiting.push(() => r(undefined)));
    return { ok: true, status: 200, json: async () => ({ events: m && Number(m[2]) === 0 ? runOf(m[1]) : [], totals: {} }) };
  };
  return { asked, held, release: () => waiting.splice(0).forEach((go) => go()) };
};
const landed = () => new Promise((r) => setTimeout(r, 30));
/** A turn of a chat as the transcript lists it, with a run. @param {string} key @param {number} n */
const ran = (key, n) => said(n, { turnId: `${key}-${n}`, requestIds: [`${key}-run-${n}`], run: true });
/** A chat of `n` ended turns, each with a run, read as the page reads one. @param {string} key @param {number} n */
const ranChat = (key, n) => ({ id: key, chainId: key, turns: history.transcriptTurns({ turns: Array.from({ length: n }, (_, i) => ran(key, i + 1)) }), live: null });
/** What a turn holds of what it read: its alignment, its run's read, its answer's markdown. @param {any} t */
const readOf = (t) => ({ aligned: !!t.aligned, cache: !!t.alignCache, read: !!t.runRead, markdown: t.blocks.some((/** @type {any} */ b) => !!b.mdCache) });
const HOLDS = { aligned: true, cache: true, read: true, markdown: true };
const LET_GO = { aligned: false, cache: false, read: false, markdown: false };
const quiet = () => {
  near = false;
  g.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
};

// (fails before: yes — a turn kept what it read, its run's whole alignment and its answer's markdown, for as long as the
// page kept its chat, drawn or not: the owner's window, 56 MB to 287 MB in eight hours)
test("a turn past the chat's page lets go of what it read, and reads it again when drawn again", async () => {
  const r = reads();
  near = true;
  try {
    const raw = Array.from({ length: 62 }, (_, i) => ran("pg", i + 1));
    const chat = { id: "pg", chainId: "pg", turns: history.transcriptTurns({ turns: raw }), live: null };
    tl.render(chat);
    await landed();
    const [t1, t2, t3, t4] = chat.turns;
    assert.deepEqual([readOf(t1).aligned, readOf(t2).aligned, readOf(t3), readOf(t4)], [false, false, HOLDS, HOLDS], "the newest 60 drawn and read");
    chat.turns = history.transcriptTurns({ turns: [...raw, ran("pg", 63)] }, chat.turns);
    tl.render(chat);
    await landed();
    assert.equal(chat.turns[2], t3, "the same turn, kept by the reading");
    assert.deepEqual([readOf(t3), readOf(t4)], [LET_GO, HOLDS], "past the page: let go of");
    r.asked.length = 0;
    host.querySelector(".load-earlier").onclick();
    await landed();
    assert.deepEqual([r.asked.sort(), readOf(t3)], [["pg-run-1", "pg-run-2", "pg-run-3"], HOLDS], "drawn again: read again");
    tl.render(chatOf("next", 1));
    assert.deepEqual([readOf(t3), readOf(t4)], [LET_GO, HOLDS], "the shelf holds only the newest page's reads");
    tl.render(chat);
    host.querySelector(".load-earlier").onclick();
    await landed();
    assert.deepEqual(readOf(t3), HOLDS, "loading earlier still works after returning");
  } finally {
    quiet();
  }
});

// (fails before: yes — retaining the newest run for Plan kept a dismantled box of cards)
test("the newest run can redraw its archived fallback cards after its row is gone", async () => {
  const { turn, open } = fallback();
  const a = { id: "fallback", turns: [turn], live: null };
  tl.render(a);
  const box = await open();
  tl.render(chatOf("elsewhere", 1));
  tl.render(chatOf("third", 1));
  tl.render(a);
  assert.notEqual(await open(), box);
});

// (fails before: yes — a chat's drawing let go kept every turn's reads, and its archived work's boxes of cards)
test("a chat whose drawing is let go lets go of its turns' reads but its newest that ran's, which the Plan view reads; drawn again, those read again", async () => {
  const { planOf } = await import("../src/ui/harness/views/plan.js");
  const r = reads();
  near = true;
  try {
    const raw = [ran("ka", 1), ran("ka", 2), ran("ka", 3), said(4, { turnId: "ka-4", workCount: 1 })];
    const a = { id: "ka", chainId: "ka", turns: history.transcriptTurns({ turns: raw }), live: null };
    const [t1, t2, t3, t4] = a.turns;
    assert.ok(history.takeWork(t4, { from: 0, total: 1, next: null, work: [{ role: "assistant", content: [{ type: "text", text: "Looking." }], tools: [{ id: "w1", name: "read", input: { path: "a.txt" }, result: "the words" }] }] }));
    const boxOf = () => t4.held.parts.find((/** @type {any} */ p) => p.tools)?.el;
    tl.render(a);
    await landed();
    const box = boxOf();
    assert.ok(box, "the archived work's cards drawn");
    assert.deepEqual(planOf(a, null).plan.map((/** @type {any} */ p) => p.text), ["the plan of ka-run-3"]);
    tl.render(ranChat("kb", 1));
    tl.render(ranChat("kc", 1));
    await landed();
    assert.deepEqual([readOf(t1), readOf(t2), readOf(t3).aligned], [LET_GO, LET_GO, true], "the newest that ran keeps its own");
    assert.equal(boxOf(), undefined, "the archived cards' box let go of");
    assert.deepEqual(planOf(a, null).plan.map((/** @type {any} */ p) => p.text), ["the plan of ka-run-3"], "the Plan's checklist as it was");
    r.asked.length = 0;
    tl.render(a);
    await landed();
    assert.deepEqual([r.asked.sort(), readOf(t1)], [["ka-run-1", "ka-run-2"], HOLDS], "drawn again: read again");
    assert.ok(boxOf() && boxOf() !== box, "its cards drawn anew");
  } finally {
    quiet();
  }
});

// (fails before: yes — a read on its way landed on a turn whose row was let go, which held it then for the page's life)
test("a run's read on its way as its turn's row is let go lands nowhere; drawn again, the turn reads anew", async () => {
  const r = reads();
  near = true;
  try {
    const a = ranChat("wa", 2);
    const [t1] = a.turns;
    r.held.add("wa-run-1");
    tl.render(a);
    await landed();
    assert.equal(readOf(t1).read, true, "on its way");
    tl.render(ranChat("wb", 1));
    tl.render(ranChat("wc", 1));
    assert.equal(readOf(t1).read, false);
    r.held.clear();
    r.release();
    await landed();
    assert.deepEqual(readOf(t1), LET_GO, "it landed nowhere");
    r.asked.length = 0;
    tl.render(a);
    await landed();
    assert.deepEqual([r.asked, readOf(t1)], [["wa-run-1"], HOLDS]);
  } finally {
    quiet();
  }
});

// (fails before: yes — `letGoOfRun` did not exist: a chat at work out of sight kept every turn its follow aligned)
test("a turn followed to its end in a chat out of sight lets go of the reads of the chat's turns with no row; its own stays, the newest that ran", () => {
  const chat = ranChat("out", 3);
  const [t1, t2, t3] = chat.turns;
  for (const t of chat.turns) tl.applyEvents(t, runOf(t.runId), false);
  assert.equal(tl.letGoOfRun(chat, t3, runOf(t3.runId)), false, "a log it does not hold whole is kept");
  const events = runOf(t3.runId);
  tl.applyEvents(t3, events, false);
  assert.equal(tl.letGoOfRun(chat, t3, events), true);
  assert.deepEqual([!!t1.aligned, !!t2.aligned, !!t3.aligned, t3.alignCache.whole], [false, false, true, true]);
});

/** A turn the page sent and followed (app.js `sendMessage`), ended, its run named. @param {number} n @param {string} runId */
const sent = (n, runId) => ({ n, userText: `mine ${n}`, sendId: `send-${n}`, userContent: [{ type: "text", text: `mine ${n}` }], blocks: [{ type: "text", text: `Mine ${n} done.` }], steers: [], status: "done", segments: [], requestId: runId, runId, boundaries: [], boundariesAfter: [] });

// (fails before: yes — kept, its alignment and its markdown stayed for the page's life; let go of and drawn again, a turn
// of the page's own read nothing: only a turn read from its session read its run as it drew, and it showed no cards)
test("a turn of the page's own its follow saw to its end lets go of what it read with its row, and reads its run when drawn again; one whose log is not whole keeps it", async () => {
  const r = reads();
  near = true;
  try {
    const chat = ranChat("po", 2);
    const [mine, open, newest] = [sent(3, "po-run-3"), sent(4, "po-run-4"), sent(5, "po-run-5")];
    chat.turns.push(mine, open, newest);
    for (const t of [newest, mine]) {
      const events = [...runOf(t.runId), { n: 6, type: "run-end" }];
      tl.applyEvents(t, events, false);
      assert.equal(tl.letGoOfRun(chat, t, events), true);
    }
    // Its follow saw no run-end: the log stays the turn's (app.js `letGoOfRun`).
    tl.applyEvents(open, runOf(open.runId), false);
    tl.render(chat);
    await landed();
    assert.deepEqual([r.asked.sort(), readOf(mine)], [["po-run-1", "po-run-2"], { ...HOLDS, read: false }], "its follow's alignment drawn: no read");
    tl.render(ranChat("pb", 1));
    tl.render(ranChat("pc", 1));
    await landed();
    assert.deepEqual([readOf(mine), !!open.aligned, !!open.alignCache.list, !!newest.aligned], [LET_GO, true, true, true]);
    r.asked.length = 0;
    tl.render(chat);
    await landed();
    assert.deepEqual([r.asked.sort(), readOf(mine), mine.alignCache?.whole], [["po-run-1", "po-run-2", "po-run-3"], HOLDS, true], "drawn again: read again");
    assert.ok(mine.segments.some((/** @type {any} */ s) => s.kind === "cards"), "its cards drawn");
  } finally {
    quiet();
  }
});
