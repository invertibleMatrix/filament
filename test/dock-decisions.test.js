// @ts-check
// The dock over the composer (HarnessV3-Views V3): what waits for you, a pause as its kind's block and a worker's
// question as its line, each answered there, the keys a decision takes; and the page's wiring of it, read from its
// source where the page boots a DOM at import. Kept from the Teams surfaces' tests as Teams went (the plan's p8).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { answerControls, createDecisions, dockKeys } from "../src/ui/harness/conversation/decisions.js";
import { fakeH, textOf, buttonsOf } from "./helpers/fake-dom.js";
import { NOW } from "./helpers/views-io.js";

/** Every node under `n` that `pred` picks. @param {any} n @param {(x: any) => boolean} pred @param {any[]} [out] @returns {any[]} */
const all = (n, pred, out = []) => {
  if (n && typeof n === "object") {
    if (pred(n)) out.push(n);
    for (const k of n.kids || []) all(k, pred, out);
  }
  return out;
};
/** The first node under `n` wearing a class. @param {any} n @param {string} cls */
const one = (n, cls) => all(n, (x) => String(x.attrs?.class || "").split(/\s+/).includes(cls))[0];
/** The button under `n` whose words are these. @param {any} n @param {string} words */
const btn = (n, words) => buttonsOf(n).find((b) => textOf(b) === words);
/** @param {any} p @param {any[]} k */
const place = (p, k) => p.replaceChildren(...k);
const settle = () => new Promise((r) => setImmediate(r));
/** A sub-agent's row as the list route answers it: a Builder at work unless told otherwise. @param {Record<string, any>} [o] */
const row = (o = {}) => ({
  id: "w1",
  card: { tag: "builder", name: "Builder", kind: "worker" },
  // Your agent's call, as the server launches it (app/agent/subagents.js).
  origin: "agent",
  asked: false,
  may: "edit",
  status: "running",
  startedAt: NOW - 90_000,
  description: "Build the lexer",
  model: "glm-5.3",
  progress: /** @type {any} */ (null),
  exchanges: /** @type {any[]} */ ([{ description: "Build the lexer", startedAt: NOW - 90_000, endedAt: null }]),
  ...o,
});

describe("the dock's decisions", () => {
  // (fails before: yes — a worker's waiting call could be answered nowhere in the page)
  test("a worker's answers: Allow once, Always allow while an offer stands, Deny with a line for why; one answer at a time", async () => {
    /** @type {any[]} */
    const sent = [];
    /** @type {(ok: boolean) => void} */
    let land = () => {};
    const o = {
      id: "w1",
      who: "the builder",
      offer: { itemId: 7, tool: "bash", shape: "npm test" },
      answer: (/** @type {string} */ id, /** @type {import("../src/ui/harness/conversation/interaction.js").PermissionAnswer} */ w) => { sent.push(["answer", id, w]); return new Promise((r) => { land = r; }); },
      always: (/** @type {string} */ id, /** @type {any} */ offer) => { sent.push(["always", id, offer]); return Promise.resolve(true); },
      place,
    };
    const c = answerControls(fakeH, o);
    assert.deepEqual(buttonsOf(c.el).map(textOf), ["Deny", "Always allow", "Allow"]);
    assert.deepEqual([btn(c.el, "Always allow")?.attrs.title, btn(c.el, "Allow")?.attrs.class], ["Always allow in this project: don't ask again to run npm test", "inst-btn is-primary"]);
    /** @type {any} */ (btn(c.el, "Allow")).dispatch("click");
    assert.deepEqual(sent, [["answer", "w1", { allow: true, words: "" }]]);
    assert.ok(buttonsOf(c.el).every((b) => "disabled" in b.attrs), "the buttons wait for the answer");
    land(true);
    await settle();
    assert.ok(buttonsOf(c.el).every((b) => "disabled" in b.attrs), "answered: they stay down");
    // (fails before: no — a guard the mutation pass asked for: only the buttons' disabled stood between a taken answer
    // and a second one, and the fake DOM, like a script's click, goes through it)
    /** @type {any} */ (btn(c.el, "Allow")).dispatch("click");
    assert.deepEqual(sent, [["answer", "w1", { allow: true, words: "" }]], "a taken answer is the only one");

    const d = answerControls(fakeH, { ...o, offer: null, answer: (id, w) => { sent.push(["answer", id, w]); return Promise.resolve(false); } });
    assert.deepEqual(buttonsOf(d.el).map(textOf), ["Deny", "Allow"], "no offer: no Always allow");
    /** @type {any} */ (btn(d.el, "Deny")).dispatch("click");
    const why = one(d.el, "ask-why");
    assert.deepEqual([why.focused, why.attrs.placeholder, buttonsOf(d.el).map(textOf)], [true, "Why not? the builder reads it (optional)", ["Cancel", "Deny"]]);
    why.dispatch("keydown", { key: "Escape" });
    assert.deepEqual(buttonsOf(d.el).map(textOf), ["Deny", "Allow"], "Esc: back to the answers");
    /** @type {any} */ (btn(d.el, "Deny")).dispatch("click");
    /** @type {any} */ (btn(d.el, "Deny")).dispatch("click");
    await settle();
    assert.deepEqual(sent.at(-1), ["answer", "w1", { allow: false, words: "" }]);
    assert.ok(buttonsOf(d.el).every((b) => !("disabled" in b.attrs)), "refused: the answers come back");
    why.value = "ok, but not now";
    why.dispatch("keydown", { key: "Enter" });
    assert.deepEqual(sent.at(-1), ["answer", "w1", { allow: false, words: "ok, but not now" }], "Deny says no: the why goes as typed, and an ok in it is no yes");

    const a = answerControls(fakeH, o);
    /** @type {any} */ (btn(a.el, "Always allow")).dispatch("click");
    assert.deepEqual(sent.at(-1), ["always", "w1", { itemId: 7, tool: "bash", shape: "npm test" }]);
    // (fails before: yes — HarnessV4_Tasks E3: a worker's first ask offered no Always allow; none waited as an item)
    const fresh = answerControls(fakeH, { ...o, offer: { itemId: null, tool: "bash", shape: "npm test" } });
    assert.deepEqual(buttonsOf(fresh.el).map(textOf), ["Deny", "Always allow", "Allow"]);
    /** @type {any} */ (btn(fresh.el, "Always allow")).dispatch("click");
    assert.deepEqual(sent.at(-1), ["always", "w1", { itemId: null, tool: "bash", shape: "npm test" }]);
  });

  // (fails before: yes — the pause's question sat under its turn, and a worker's question showed nowhere)
  test("the dock: the pause as its kind's block, kept while the same pause holds; a worker's line, whose name opens its thread", () => {
    /** @type {any[]} */
    const did = [];
    /** @type {{ fn: () => void, ms: number }[]} */
    const timers = [];
    const dock = createDecisions({
      answer: (chat, text) => { did.push(["answer", text]); },
      always: (chat, itemId) => { did.push(["always", itemId]); },
      workerAnswer: async (id, w) => (did.push(["worker", id, w]), true),
      workerAlways: async (id, itemId) => (did.push(["workerAlways", id, itemId]), true),
      reveal: (id) => { did.push(["reveal", id]); },
      agentAnswer: async () => "",
      agentPlan: async () => "",
      permit: () => {},
      agentPermission: () => {},
      open: () => {},
    }, { h: fakeH, place, later: (fn, ms) => { timers.push({ fn, ms }); } });
    assert.deepEqual([dock.el.attrs.role, dock.el.attrs["aria-label"], dock.el.classList.contains("is-empty")], ["region", "Waiting for you", true]);
    /** @type {any[]} */
    const turns = [{ n: 1, paused: { kind: "permission", tool: "bash", question: "May I run this command?", command: "npm publish" } }];
    const chat = { chainId: "c1", turns };
    dock.paint({ chat, rows: [] });
    const perm = dock.el.kids[0];
    assert.deepEqual([perm.attrs.class, textOf(one(perm, "ix-preview")), dock.el.classList.contains("is-empty")], ["ix-block perm", "npm publish", false]);
    dock.paint({ chat, rows: [] });
    assert.equal(dock.el.kids[0], perm, "the same pause: the same block, in whichever view shows");
    // The turn's pointer brings the developer to it, and a moment's ring says where.
    dock.focus();
    assert.deepEqual([perm.classList.contains("is-flash"), timers.map((t) => t.ms)], [true, [1200]]);
    timers[0].fn();
    assert.equal(perm.classList.contains("is-flash"), false);
    turns.push({ n: 2, paused: { kind: "question", question: "Which grammar?" } });
    dock.paint({ chat, rows: [] });
    assert.equal(dock.el.kids[0].attrs.class, "ix-block");

    turns.push({ n: 3, status: "done" });
    const asks = row({ id: "w2", progress: { asking: { tool: "bash", args: "npm test", question: "Run npm test?" } } });
    dock.paint({ chat, rows: [asks, row({ id: "w3" })] });
    // (fails before: no — a guard the mutation pass asked for: the region's empty mark, which hides it, read the pause
    // alone, so a worker's line with no pause could stand in a hidden dock)
    assert.deepEqual([dock.el.kids.length, dock.el.classList.contains("is-empty")], [1, false], "only the one that asks, shown");
    const line = dock.el.kids[0];
    // (fails before: yes — the line named who asks with its id, "Builder · w2")
    assert.deepEqual([line.attrs.class, line.attrs["aria-label"], textOf(one(line, "ask-who")), one(line, "ask-who").attrs.title, textOf(one(line, "ask-what")), textOf(one(line, "ask-cmd"))],
      ["ask-strip", "Builder w2 asks", "Builder", "w2: its card on the Agents tab", "wants to run", "npm test"]);
    one(line, "ask-who").dispatch("click");
    dock.paint({ chat, rows: [{ ...asks }] });
    assert.equal(dock.el.kids[0], line, "the same ask: the same line");
    dock.paint({ chat, rows: [] });
    assert.deepEqual([dock.el.kids, did], [[], [["reveal", "w2"]]]);
  });

  // (fails before: yes — HarnessV4_Tasks U1; HarnessV3-ACP AC3's notes: a decision never took the keys by itself, and
  // with the focus in the composer the number keys its hint names typed into the composer)
  test("a decision that appears takes the keys where the developer types nothing — never from words in the composer, another field or an open sheet", () => {
    const body = {};
    const box = {};
    let asked = "";
    const control = { closest: (/** @type {string} */ sel) => { asked = sel; return null; } };
    const field = { closest: () => ({}) };
    const keysOf = (/** @type {string} */ draft, /** @type {any} */ active, modal = false) => dockKeys({ draft, modal, active, body, box });
    assert.deepEqual(
      [keysOf("", null), keysOf("", body), keysOf("  \n", box), keysOf("", control), keysOf("", field), keysOf("fix the", box), keysOf("fix the", body), keysOf("", body, true), keysOf("", box, true)],
      ["free", "free", "resting", "resting", null, null, null, null, null],
    );
    assert.equal(asked, 'input, textarea, select, [contenteditable], [role="dialog"], [role="menu"]', "a field, or anything in a sheet, a popover or a menu, is where the developer types");

    /** @type {"free" | "resting" | null} */
    let keys = "resting";
    /** @type {{ fn: () => void, ms: number }[]} */
    const timers = [];
    const io = { answer: () => {}, always: () => {}, workerAnswer: async () => true, workerAlways: async () => true, reveal: () => {}, agentAnswer: async () => "", agentPlan: async () => "", permit: () => {}, agentPermission: () => {}, open: () => {} };
    const dock = createDecisions({ ...io, keys: () => keys }, { h: fakeH, place, later: (fn, ms) => { timers.push({ fn, ms }); } });
    /** @type {any[]} */
    const turns = [{ n: 1, paused: { kind: "permission", tool: "bash", question: "May I run this command?", command: "npm publish" } }];
    const chat = { chainId: "c1", turns };
    dock.paint({ chat, rows: [] });
    const perm = dock.el.kids[0];
    assert.deepEqual([perm.focused, perm.classList.contains("is-flash"), timers.map((t) => t.ms)], [true, true, [1200]], "the composer was empty: the keys are the decision's, and a moment's ring says where");
    timers[0].fn();
    // The run's events paint the dock again and again: the same block, and nothing is taken twice.
    perm.focused = false;
    dock.paint({ chat, rows: [] });
    assert.deepEqual([dock.el.kids[0] === perm, perm.focused, timers.length], [true, false, 1]);
    // Another appears while the developer types: it waits where it stands.
    keys = null;
    turns.push({ n: 2, paused: { kind: "question", question: "Which grammar?" } });
    dock.paint({ chat, rows: [] });
    assert.deepEqual([dock.el.kids[0] === perm, dock.el.kids[0].focused, timers.length], [false, undefined, 1]);
    // Nothing waits: nothing to take; and the next to appear takes them again.
    keys = "free";
    turns.push({ n: 3, status: "done" });
    dock.paint({ chat, rows: [] });
    turns.push({ n: 4, waiting: [{ runId: "r1", id: "q1", form: { kind: "question", agent: "Claude Code", title: "Which one?", questions: [{ question: "Which one?", options: [{ label: "A" }, { label: "B" }] }] } }] });
    dock.paint({ chat, rows: [] });
    const ask = dock.el.kids[0];
    assert.deepEqual([String(ask.attrs.class).includes("ax-block"), ask.focused, ask.classList.contains("is-flash")], [true, true, true], "a coding agent's question takes them whole: its number keys are the block's");
    // A dock whose page says nothing of the keys never takes them by itself.
    const quiet = createDecisions(io, { h: fakeH, place, later: () => {} });
    quiet.paint({ chat: { chainId: "c2", turns: [turns[0]] }, rows: [] });
    assert.equal(quiet.el.kids[0].focused, undefined);
    // The page's side (source contract): the composer's words and its box, an open sheet, and what holds the focus.
    const app = readFileSync("src/ui/harness/app.js", "utf8");
    // A view-only device's page has no dock, and gives it no keys (remote-view-ui.test.js).
    assert.match(app, /keys: \(\) => viewOnlyPage\(\) \? null : dockKeys\(\{ draft: composer\.draft\(\), modal: !!document\.querySelector\('\[aria-modal="true"\]'\), active: document\.activeElement, body: document\.body, box: composer\.box \}\),/);
    assert.match(readFileSync("src/ui/harness/composer/composer.js", "utf8"), /\n    box: ta,\n/);
  });
});

describe("the page's wiring (source contract: the page boots a DOM at import)", () => {
  const app = readFileSync("src/ui/harness/app.js", "utf8");

  // (fails before: yes — nothing waited over the composer: the pause's ask sat under its turn)
  test("the dock: mounted over the composer, painted as the chat, the list or the pause moves", () => {
    assert.match(app, /composer\.asks\.append\(decisions\.el, btwCard\.el\);/);
    assert.match(app, /subagentStore\.onChange\(\(moved\) => \{\n(?: {2}.*\n)*? {2}paintDock\(\);\n {2}transcript\.paintOrders\(\);\n {2}transcript\.paintAgentEnds\(\);\n\}\);/);
    assert.match(app, /onPauseChange: \(\) => paintDock\(\),\n {2}onToDecision: \(\) => decisions\.focus\(\),/);
    // A narrow page's ← follows the view too (lib/narrow-nav.js).
    assert.match(app, /onShow: \(chat\) => \{ syncAddress\(chat\); paintDock\(\); narrowNav\?\.paint\(\); \}/);
    // A coding agent the chat's model: the dock is told it (the decision of 11-02).
    assert.match(app, /decisions\.paint\(\{ chat, rows: chat\?\.chainId \? subagentStore\.rows\(\) : \[\], coder \}\);/);
  });

  // (fails before: yes — the V3 drive: two workers' lines in the dock stretched their answers to fill each line, so
  // Deny and Allow stood at different widths and places line to line)
  test("the dock's lines keep their answers at their own width at the end, line under line", () => {
    const css = readFileSync("src/ui/harness/views/views.css", "utf8");
    assert.match(css, /\.ask-strip \.ask-acts \.inst-btn \{ flex: none; min-width: 84px; height: 28px; \}/);
  });

  // (fails before: no — a guard: where the page keeps a pause, live and after a reload, and where the turn's pointer to
  // it is painted)
  test("a pause is kept as pauseOf makes it, live and after a reload; the turn's pointer says nothing while nothing waits", () => {
    assert.match(app, /last\.paused = pauseOf\(chat\.paused\);/);
    const timeline = readFileSync("src/ui/harness/conversation/timeline.js", "utf8");
    assert.match(timeline, /api_\.setPaused\(turn, pauseOf\(lastAsk\)\);/);
    assert.match(timeline, /paintSteers\(turn, v\);\n\s*point\(turn, v\);/);
    assert.match(timeline, /if \(!turn\.paused && !turn\.waiting\?\.length\) return "";/);
  });

  // (fails before: yes — a permission switch answered the session's own pause alone; a worker's call stayed waiting)
  test("the permission switch answers each waiting worker too, a 409 — answered meanwhile — said nowhere", () => {
    assert.match(app, /const answer = loopSwitchAnswer\(chat, mode\);\n\s*if \(answer\) sendMessage\(answer, \[\], "normal", \{ modeSwitch: true, ours: true \}\);\n\s*switchWorkers\(mode\);/);
    // None while a turn runs, nor while a coding agent is the chat's model (the decision of 11-02).
    assert.match(app, /const loopSwitchAnswer = \(chat, mode\) => \(chat\.live \|\| coderNameOf\(chat\) \? null : switchAnswer\(newestOnRecord\(chat\.turns\), mode\)\);/);
    assert.match(app, /routes\.answer\(r\.id, words, \{ modeSwitch: true \}\)/);
    assert.match(app, /x\.status === "rejected" && !\/409\/\.test\(errText\(x\.reason\)\)/);
  });
});
