// @ts-check
// A lead chat's Threads pane (the owner's design of 11-30, "Left bar, limits and threads", screen 6; the owner's answers
// of 12-02): its threads in words (lib/threads-pane.js) — Needs you, then Working, then Done, each thread's own under it,
// an archived one left out —, each card's facts, its request answered in place with Allow once or Deny, its Archive where
// nothing is left to merge; the pane on the stub document (panes/threads-pane.js); and the header's Threads button,
// shown while the chat has threads and marked while one needs you (panes/pane-buttons.js), as the page wires it (app.js),
// and the Agents tab's line on the same threads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stubDocument } from "./helpers/dom-stub.js";
import { readAsks } from "../src/ui/harness/desk-inbox.js";
import {
  ALLOW_ONCE, DENY, NO_THREADS, THREADS_FOOT, THREADS_LINE_OPENS, askShown, lastLetterFrom, mergedOf, nothingToMerge, threadCardFacts, threadsLine, threadsMark, threadsUnder,
} from "../src/ui/harness/lib/threads-pane.js";
import { runnerWords } from "../src/ui/harness/lib/thread-letters.js";
import { refreshThreadsPane, renderThreadsPane, threadCardsHeard } from "../src/ui/harness/panes/threads-pane.js";
import { createPaneHost } from "../src/ui/harness/panes/pane-host.js";
import { createPaneButtons } from "../src/ui/harness/panes/pane-buttons.js";

/** @typedef {import("../src/ui/harness/lib/threads-pane.js").ChatNow} ChatNow */

/** A chat as the page knows it: these facts over a done one's in the lead's folder. @param {Partial<ChatNow>} [o] @returns {ChatNow} */
const chatNow = (o = {}) => ({ listed: true, archived: false, title: "", on: null, state: "done", fact: "", cwd: "H:\\repo", place: null, agents: [], threads: [], at: 0, ...o });
/** The lead's place: on its base. */
const LEAD_PLACE = { ok: true, place: "H:/repo", base: "main", onBase: true, branch: "main", head: "a1b2c3d", ahead: 0, behind: 0, fresh: false, uncommitted: { files: 0 } };
/** A thread's place apart from its base: a branch with commits of its own, all of them in main, unless `o` says else. @param {any} [o] */
const apart = (o = {}) => ({ ok: true, place: "H:/repo-threads/x", base: "main", onBase: false, branch: "th/x", head: "d4e5f6a", ahead: 0, behind: 3, fresh: false, uncommitted: { files: 0 }, ...o });
const CODEX = { model: "gpt-5.5", agent: "codex", upstream: "cx" };
const KNOWN = { accounts: [{ upstream: "cx", agentName: "Codex" }], models: [], upstreams: [] };
/** A permission a thread waits on, as its machine lists it. @param {string} id @param {string} command */
const permission = (id, command) => ({ id, kind: "permission", from: "chat", command, options: [{ id: "allow", label: "Allow" }, { id: "deny", label: "Deny" }], at: 1 });

// (fails before: yes — lib/threads-pane.js did not exist: nothing ordered a lead's threads)
test("a lead's threads: Needs you, then Working, then Done (a failed one among them), newest first; each thread's own under it; an archived one left out; a loop cut", () => {
  const world = new Map(Object.entries({
    L: chatNow({ threads: ["t-list", "t-done-old"] }),
    "t-needs": chatNow({ state: "needs", at: 10 }),
    "t-works": chatNow({ state: "works", at: 20 }),
    "t-done-old": chatNow({ at: 30 }),
    "t-done-new": chatNow({ at: 40, threads: ["t-grand"] }),
    "t-grand": chatNow({ at: 35, threads: ["t-done-new", "L"] }),
    "t-failed": chatNow({ state: "failed", at: 45 }),
    "t-list": chatNow({ state: "works", at: 50 }),
    "t-arch": chatNow({ at: 60 }),
    "t-gone": chatNow({ at: 70, archived: true }),
  }));
  const now = (/** @type {string} */ id) => world.get(id) || null;
  /** @type {{ id: string, archived?: boolean }[]} */
  const started = ["t-done-old", "t-works", "t-needs", "t-done-new", "t-failed", "t-gone"].map((id) => ({ id }));
  const read = { started: [...started, { id: "t-arch", archived: true }] };
  const order = () => threadsUnder("L", read, now).map((t) => `${t.id}:${t.step}:${t.parent}`);
  assert.deepEqual(order(), [
    "t-needs:1:L",
    "t-list:1:L",
    "t-works:1:L",
    "t-failed:1:L",
    "t-done-new:1:L",
    "t-grand:2:t-done-new",
    "t-done-old:1:L",
  ], "the list's thread with the transcript's; the transcript's archived one, and the list's, left out; a link back to the lead or up cut");
  // A done thread whose own thread now needs you stands with those that need you, newest first among them.
  world.set("t-grand", chatNow({ state: "needs", at: 35 }));
  assert.deepEqual(order().slice(0, 3), ["t-done-new:1:L", "t-grand:2:t-done-new", "t-needs:1:L"]);
  assert.deepEqual(threadsUnder("L", null, () => null), [], "a chat with no threads");
});

// (fails before: yes — no card's facts were made anywhere)
test("a thread's card: its maker and name, model · effort · runner, its branch merged or not, its state, its last letter, how many agents it runs", () => {
  const letters = [
    { way: "in", with: { id: "t1", title: "Docs" }, at: 5, words: true, subject: "", text: "First draft.", chars: 12 },
    { way: "in", with: { id: "t1", title: "Docs" }, at: 9, words: true, subject: "", text: "Docs updated: GUIDE.md and the skill.", chars: 37 },
    { way: "out", with: { id: "t1", title: "Docs" }, at: 11, words: true, subject: "", text: "Thanks.", chars: 7 },
    { way: "in", with: { id: "t2", title: "Tests" }, at: 12, words: true, subject: "", text: "Not mine.", chars: 9 },
  ];
  const letter = lastLetterFrom(/** @type {any} */ (letters), "t1");
  assert.equal(letter?.text, "Docs updated: GUIDE.md and the skill.", "its own newest letter in, never one the lead wrote it, nor another's");
  const t = chatNow({ title: "Docs", on: CODEX, place: apart({ branch: "th/docs" }), agents: [{ model: "claude-opus-5-5" }, null] });
  const f = threadCardFacts({ at: { id: "t1", step: 1, parent: "L" }, now: t, lead: chatNow({ place: LEAD_PLACE }), started: { on: CODEX, effort: "high" }, letter, asks: [], runner: runnerWords(CODEX, KNOWN) });
  assert.equal(f.title, "Docs");
  assert.equal(f.maker.key, "openai");
  assert.equal(f.sub, "GPT-5.5 · high · Codex");
  assert.equal(f.branch, "th/docs");
  assert.equal(f.merged, true);
  assert.deepEqual([f.state, f.stateWords], ["done", "Done"]);
  assert.equal(f.letter, "Docs updated: GUIDE.md and the skill.");
  assert.equal(f.ask, null);
  assert.equal(f.agentsWords, "2 agents");
  assert.deepEqual(f.agents.map((m) => m.key), ["anthropic", "other"]);
  // A private one's words are not kept: the card says so instead.
  const hidden = threadCardFacts({ at: { id: "t1", step: 1, parent: "L" }, now: t, lead: null, started: null, letter: /** @type {any} */ ({ way: "in", with: { id: "t1" }, at: 1, words: false, text: "", chars: 0 }), asks: [], runner: "" });
  assert.deepEqual([hidden.letter, hidden.letterNote], ["", "Its words are not kept: one of these chats is private."]);
  // Waiting on you, the request shows instead of the letter.
  const waits = threadCardFacts({ at: { id: "t1", step: 2, parent: "t0" }, now: { ...t, state: "needs" }, lead: null, started: null, letter, asks: readAsks({ asks: [permission("ask-1", "npm test")] }), runner: "" });
  assert.deepEqual([waits.stateWords, waits.letter, waits.ask?.command, waits.ask?.answerable, waits.step], ["Needs you", "", "npm test", true, 2]);
  assert.equal(threadCardFacts({ at: { id: "t1", step: 1, parent: "L" }, now: { ...t, state: "works" }, lead: null, started: null, letter, asks: [], runner: "" }).stateWords, "Working");
});

// (fails before: yes — merged was said of no thread)
test("merged: a branch apart from its base with commits of its own, all in its base, nothing uncommitted; nothing to merge: the lead's folder or place, or no commits off its base", () => {
  assert.equal(mergedOf(apart()), true);
  assert.equal(mergedOf(apart({ ahead: 2 })), false, "commits not in main yet");
  assert.equal(mergedOf(apart({ fresh: true })), false, "a branch never moved has nothing merged: it has nothing to merge");
  assert.equal(mergedOf(apart({ uncommitted: { files: 3 } })), false, "work not committed");
  assert.equal(mergedOf(LEAD_PLACE), false, "on the base itself");
  assert.equal(mergedOf(apart({ ok: false })), false);
  assert.equal(mergedOf(null), false, "not read yet");

  const lead = chatNow({ cwd: "H:\\repo", place: LEAD_PLACE });
  assert.equal(nothingToMerge(chatNow({ cwd: "h:/Repo/" }), lead), true, "the lead's folder, however its path is spelled");
  assert.equal(nothingToMerge(chatNow({ cwd: "H:\\repo\\sub", place: { ...LEAD_PLACE } }), lead), true, "the place git names the lead's");
  assert.equal(nothingToMerge(chatNow({ cwd: "H:\\wt", place: apart({ fresh: true }) }), lead), true, "a branch made and never moved");
  assert.equal(nothingToMerge(chatNow({ cwd: "H:\\wt", place: { ...LEAD_PLACE, place: "H:/wt" } }), lead), true, "its own folder on the base");
  assert.equal(nothingToMerge(chatNow({ cwd: "H:\\wt", place: apart({ fresh: true, uncommitted: { files: 1 } }) }), lead), false, "work not committed");
  assert.equal(nothingToMerge(chatNow({ cwd: "H:\\wt", place: apart({ ahead: 2 }) }), lead), false);
  assert.equal(nothingToMerge(chatNow({ cwd: "H:\\wt" }), lead), false, "not read yet");
});

// (fails before: yes — the owner's addition of 12-02: no card had Archive)
test("Archive stands on a done thread alone, merged or with nothing to merge", () => {
  const lead = chatNow({ cwd: "H:\\repo", place: LEAD_PLACE });
  /** @param {Partial<ChatNow>} o */
  const archivable = (o) => threadCardFacts({ at: { id: "t", step: 1, parent: "L" }, now: chatNow({ cwd: "H:\\wt", ...o }), lead, started: null, letter: null, asks: [], runner: "" }).archivable;
  assert.equal(archivable({ place: apart() }), true, "merged");
  assert.equal(archivable({ place: apart({ fresh: true }) }), true, "no commits off its base");
  assert.equal(archivable({ cwd: "H:\\repo" }), true, "the lead's folder");
  assert.equal(archivable({ place: apart({ ahead: 1 }) }), false, "something left to merge");
  assert.equal(archivable({ place: apart(), state: "works" }), false, "at work");
  assert.equal(archivable({ place: apart(), state: "needs" }), false, "waiting on you");
  assert.equal(archivable({ place: apart(), state: "failed" }), false, "its last run failed");
  assert.equal(archivable({}), false, "its place not read");
});

// (fails before: yes — no card showed a thread's request)
test("the request a card shows: the first permission answered here, else the first ask, said in its chat", () => {
  const asks = readAsks({ asks: [{ id: "q1", kind: "question", from: "chat", question: "Which port?", options: [], words: true, at: 1 }, permission("p1", "npm test")] });
  assert.deepEqual(askShown(asks), { id: "p1", head: "Asks to run", command: "npm test", answerable: true, apart: "" });
  assert.deepEqual(askShown(asks.slice(0, 1)), { id: "q1", head: "Which port?", command: "", answerable: false, apart: "Answer it in its chat" });
  const edit = readAsks({ asks: [{ ...permission("e1", ""), form: { judged: { changes: [{ path: "a.js" }] } } }] });
  assert.deepEqual(askShown(edit), { id: "e1", head: "Asks your leave", command: "", answerable: false, apart: "Its changes are shown in its chat" });
  assert.equal(askShown([]), null);
});

// (fails before: yes — nothing said which thread needed you)
test("the Threads button's dot: the thread that needs you by its name, or how many; none while none does", () => {
  assert.equal(threadsMark([{ title: "Docs", state: "done" }, { title: "Tests", state: "works" }]), null);
  assert.equal(threadsMark([{ title: "Docs", state: "done" }, { title: "Tests", state: "needs" }]), "Tests needs you");
  assert.equal(threadsMark([{ title: "Docs", state: "needs" }, { title: "Tests", state: "needs" }]), "2 threads need you");
});

// (fails before: yes — the owner's of 12-02: the Agents tab said nothing of the threads the chat started; threadsLine did
// not exist)
test("the Agents tab's line on a chat's threads: how many, and how many need you; its tip says what it opens and names the one that waits; none while it has none", () => {
  assert.equal(threadsLine([]), null);
  assert.deepEqual(threadsLine([{ title: "Docs", state: "done" }]), { words: "This chat also has 1 thread", title: THREADS_LINE_OPENS });
  assert.deepEqual(threadsLine([{ title: "Docs", state: "done" }, { title: "Tests", state: "needs" }, { title: "Pairing", state: "works" }]),
    { words: "This chat also has 3 threads · 1 needs you", title: `${THREADS_LINE_OPENS}. Tests needs you` });
  assert.deepEqual(threadsLine([{ title: "Docs", state: "needs" }, { title: "Tests", state: "needs" }, { title: "Pairing", state: "failed" }]),
    { words: "This chat also has 3 threads · 2 need you", title: `${THREADS_LINE_OPENS}. 2 threads need you` });
  assert.match(THREADS_LINE_OPENS, /^The Threads pane beside the chat/, "its tip says what it opens");
});

/** A promise and its two hands. */
function hold() {
  /** @type {(v?: any) => void} */
  let resolve = () => {};
  /** @type {(e?: any) => void} */
  let reject = () => {};
  /** @type {Promise<any>} */
  const p = new Promise((y, n) => { resolve = y; reject = n; });
  return { p, resolve, reject };
}
/** What the page's promises settle to. */
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };
/** A refusal as the page's api throws one: its words, and its body's. @param {number} status @param {string} error @param {any} [more] */
const refused = (status, error, more = {}) => Object.assign(new Error(error), { status, body: { error, ...more } });

/**
 * A lead with four threads on the stub document: Tests waits on you to run `npm test`, Pairing works with two agents and
 * has a thread of its own, Docs is done and merged. Its replies are the test's own (`reply`).
 */
function leadWorld() {
  const doc = stubDocument();
  const world = new Map(Object.entries({
    L: chatNow({ title: "Ship remote access v2", state: "works", place: LEAD_PLACE }),
    "t-needs": chatNow({ title: "Tests", state: "needs", fact: "Asks to run npm test", on: CODEX, at: 30, cwd: "H:\\wt\\tests", place: apart({ branch: "th/tests", ahead: 2 }) }),
    "t-works": chatNow({ title: "Pairing", state: "works", on: { model: "glm-5.3" }, at: 20, cwd: "H:\\wt\\pair", agents: [{ model: "claude-opus-5-5" }, { model: "gpt-5.5" }], threads: ["t-grand"] }),
    "t-grand": chatNow({ title: "Pairing tests", at: 10, cwd: "H:\\wt\\pair2", place: apart({ branch: "th/pairing-tests", ahead: 1 }) }),
    "t-done": chatNow({ title: "Docs", at: 40, cwd: "H:\\wt\\docs", place: apart({ branch: "th/docs" }) }),
  }));
  /** @type {{ path: string, init: any }[]} */
  const calls = [];
  /** @type {{ fn: () => void, ms: number }[]} */
  const timers = [];
  /** @type {string[]} */
  const opened = [];
  /** @type {string[]} */
  const archived = [];
  let badge = -1;
  /** The test's replies, by what was asked. @type {Record<string, (path: string) => Promise<any>>} */
  const reply = {
    cards: async (path) => (path === "/sessions/L/thread-cards"
      ? { letters: [{ way: "in", with: { id: "t-done", title: "Docs" }, at: 9, words: true, subject: "", text: "Docs updated: GUIDE.md and the skill.", chars: 37 }], started: [{ threads: [{ id: "t-needs", title: "Tests", on: CODEX, effort: "high" }] }] }
      : { letters: [], started: [] }),
    asks: async () => ({ asks: [permission("ask-1", "npm test")] }),
    answer: () => new Promise(() => {}),
    settings: async () => ({ ok: true }),
  };
  const chat = { id: "p1", chainId: "L", threads: { from: null, started: [{ id: "t-needs", title: "Tests" }, { id: "t-works", title: "Pairing" }, { id: "t-done", title: "Docs" }] } };
  /** @type {import("../src/ui/harness/panes/threads-pane.js").ThreadsCtx} */
  const ctx = {
    chat,
    setBadge: (n) => { badge = n; },
    api: (path, init) => {
      calls.push({ path, init });
      if (path.endsWith("/thread-cards")) return reply.cards(path);
      if (path.endsWith("/asks")) return reply.asks(path);
      if (path.endsWith("/answer")) return reply.answer(path);
      if (path.endsWith("/settings")) return reply.settings(path);
      return Promise.reject(new Error(`nothing answers ${path}`));
    },
    now: (id) => world.get(id) || chatNow({ listed: false }),
    known: () => KNOWN,
    open: (id) => void opened.push(id),
    archived: (id) => void archived.push(id),
    later: (fn, ms) => void timers.push({ fn, ms }),
  };
  const body = /** @type {any} */ (doc.document.createElement("div"));
  doc.document.body.append(body);
  /** @param {string} id @returns {any} */
  const card = (id) => body.querySelector(`[data-key='thread:${id}']`);
  return {
    doc, world, calls, timers, opened, archived, reply, ctx, body, card,
    badge: () => badge,
    /** The cards in the pane's order, by their threads. */
    order: () => body.querySelectorAll(".thp-card").map((/** @type {any} */ c) => String(c.getAttribute("data-key")).replace(/^thread:/, "")),
    /** A card's buttons, by their words. @param {string} id @returns {string[]} */
    buttons: (id) => card(id).querySelectorAll("button").map((/** @type {any} */ b) => b.textContent),
    /** @param {string} id @param {string} key @returns {any} */
    press: (id, key) => card(id).querySelector(`button[data-key='${key}']`).dispatch("click"),
    /** @param {string} id @param {string} sel */
    text: (id, sel) => String(card(id)?.querySelector(sel)?.textContent ?? ""),
  };
}

// (fails before: yes — panes/threads-pane.js did not exist: no pane listed a lead's threads)
test("the pane lists a lead's threads, a card each with its facts, its thread's own under it, and Open showing its chat", async () => {
  const w = leadWorld();
  try {
    renderThreadsPane(w.body, w.ctx);
    await settle();
    assert.deepEqual(w.order(), ["t-needs", "t-works", "t-grand", "t-done"]);
    assert.ok(w.card("t-grand").classList.contains("is-under"), "a thread's own, a step in");
    assert.equal(w.badge(), 4);

    assert.equal(w.text("t-needs", ".thp-name"), "Tests");
    assert.equal(w.text("t-needs", ".thp-line"), "GPT-5.5 · high · Codex", "model · effort (its start card's) · runner");
    assert.ok(w.card("t-needs").querySelector(".now-tile.t-maker"), "its maker's mark");
    assert.equal(w.text("t-needs", ".thp-branch"), "th/tests", "not merged: commits ahead");
    assert.equal(w.text("t-needs", ".thp-state"), "Needs you");
    assert.equal(w.text("t-needs", ".thp-ask-head"), "Asks to run");
    assert.equal(w.text("t-needs", ".thp-cmd"), "npm test");
    assert.deepEqual(w.buttons("t-needs"), [ALLOW_ONCE, DENY, "Open"]);
    assert.ok(w.calls.some((c) => c.path === "/sessions/t-needs/asks"), "its asks read, as it needs you");
    assert.ok(!w.calls.some((c) => c.path === "/sessions/t-done/asks"), "a done thread's asks are never read");

    assert.equal(w.text("t-works", ".thp-state"), "Working");
    assert.ok(w.card("t-works").querySelector(".thp-ring"), "a ring turning while it works");
    assert.equal(w.text("t-works", ".thp-line"), "GLM-5.3 · Filament's agent");
    assert.equal(w.text("t-works", ".thp-agents-n"), "2 agents");
    assert.equal(w.card("t-works").querySelectorAll(".thp-agents .mk").length, 2, "their makers' marks");
    assert.deepEqual(w.buttons("t-works"), ["Open"]);

    assert.equal(w.text("t-done", ".thp-branch"), "th/docs · merged");
    assert.equal(w.text("t-done", ".thp-state"), "Done");
    assert.equal(w.text("t-done", ".thp-letter-text"), "Docs updated: GUIDE.md and the skill.", "its last letter");
    assert.deepEqual(w.buttons("t-done"), ["Archive", "Open"]);
    assert.deepEqual(w.buttons("t-grand"), ["Open"], "done, its branch not merged: no Archive");
    assert.ok(w.calls.some((c) => c.path === "/sessions/t-works/thread-cards"), "a thread's own's letters read from its starter");

    w.press("t-done", "open");
    assert.deepEqual(w.opened, ["t-done"]);

    // Drawn again in place: the same cards stand; the feed's word on the lead's letters reads them again.
    const before = w.card("t-needs");
    w.world.set("t-works", { .../** @type {ChatNow} */ (w.world.get("t-works")), state: "done" });
    refreshThreadsPane(w.body, w.ctx);
    assert.equal(w.card("t-needs"), before);
    assert.equal(w.text("t-works", ".thp-state"), "Done");
    const read = w.calls.filter((c) => c.path === "/sessions/L/thread-cards").length;
    threadCardsHeard(["L"]);
    await settle();
    assert.equal(w.calls.filter((c) => c.path === "/sessions/L/thread-cards").length, read + 1);
  } finally {
    w.doc.restore();
  }
});

// (fails before: yes — no pane answered a thread's request)
test("Allow once posts to that thread's asks route and is let be — its turn runs inside the reply —, the card saying it went; its asks read again a moment on", async () => {
  const w = leadWorld();
  try {
    renderThreadsPane(w.body, w.ctx);
    await settle();
    w.press("t-needs", "allow");
    const sent = w.calls.filter((c) => c.path.endsWith("/answer"));
    assert.deepEqual(sent, [{ path: "/sessions/t-needs/asks/ask-1/answer", init: { method: "POST", body: { allow: true }, take: false } }]);
    // Its reply never comes (the thread's turn runs on inside it): the card says it went all the same.
    assert.equal(w.text("t-needs", ".thp-went"), "Allowed once: it goes on.");
    assert.deepEqual(w.buttons("t-needs"), ["Open"], "no second press");
    w.press("t-needs", "open");
    assert.equal(w.timers.length, 1);
    const reads = w.calls.filter((c) => c.path === "/sessions/t-needs/asks").length;
    w.reply.asks = async () => ({ asks: [] });
    w.timers[0].fn();
    await settle();
    assert.equal(w.calls.filter((c) => c.path === "/sessions/t-needs/asks").length, reads + 1, "read again");
  } finally {
    w.doc.restore();
  }
});

// (fails before: yes — as above; and a 409 for a page that does not write the thread must reach the person in words)
test("Deny posts allow: false; a refusal — the thread written in another window — comes back to the card in the server's words, its request answerable again", async () => {
  const w = leadWorld();
  try {
    renderThreadsPane(w.body, w.ctx);
    await settle();
    const words = "Another window writes this chat: take it over there to answer";
    w.reply.answer = async () => { throw refused(409, words, { readOnly: true }); };
    w.press("t-needs", "deny");
    assert.deepEqual(w.calls.filter((c) => c.path.endsWith("/answer")).map((c) => c.init.body), [{ allow: false }]);
    assert.equal(w.text("t-needs", ".thp-went"), "Denied: it is told so.");
    await settle();
    assert.equal(w.text("t-needs", ".thp-said"), `Not answered: ${words}`);
    assert.deepEqual(w.buttons("t-needs"), [ALLOW_ONCE, DENY, "Open"], "its asks read again: still waiting, answerable");
  } finally {
    w.doc.restore();
  }
});

// (fails before: yes — the owner's addition of 12-02: no card had Archive)
test("Archive on a done, merged thread archives that thread alone and the card leaves the pane; a refusal stays on the card in words", async () => {
  const w = leadWorld();
  try {
    renderThreadsPane(w.body, w.ctx);
    await settle();
    const done = hold();
    w.reply.settings = () => done.p;
    w.press("t-done", "archive");
    assert.deepEqual(w.calls.filter((c) => c.path.endsWith("/settings")), [{ path: "/sessions/t-done/settings", init: { method: "PATCH", body: { patch: { display: { archived: true } } }, take: false } }]);
    const btn = w.card("t-done").querySelector("button[data-key='archive']");
    assert.equal(btn.textContent, "Archiving…");
    assert.ok(btn.hasAttribute("disabled"), "no second press");
    done.resolve({ ok: true });
    await settle();
    assert.equal(w.card("t-done"), null, "archived: it leaves the pane");
    assert.deepEqual(w.archived, ["t-done"], "the page told: it reads its list again");
    assert.equal(w.badge(), 3);

    // Refused: the card stays, saying why, its Archive pressable again.
    w.world.set("t-grand", { .../** @type {ChatNow} */ (w.world.get("t-grand")), place: apart({ branch: "th/pairing-tests", fresh: true }) });
    refreshThreadsPane(w.body, w.ctx);
    w.reply.settings = async () => { throw refused(409, "Another window writes this chat"); };
    w.press("t-grand", "archive");
    await settle();
    assert.equal(w.text("t-grand", ".thp-said"), "Not archived: Another window writes this chat");
    assert.deepEqual(w.buttons("t-grand"), ["Archive", "Open"]);
    assert.deepEqual(w.archived, ["t-done"]);
  } finally {
    w.doc.restore();
  }
});

// (fails before: yes — no pane drew the design's foot)
test("the pane's foot says threads run with this chat's permissions, write here as letters, and that archiving this chat asks about them; with none, the pane says so", async () => {
  assert.equal(THREADS_FOOT, "Threads run with this chat's permissions and write here as letters. Archiving this chat asks whether to archive them too.");
  const w = leadWorld();
  try {
    w.ctx.chat = { id: "p2", chainId: "lone", threads: { from: null, started: [] } };
    renderThreadsPane(w.body, w.ctx);
    await settle();
    assert.equal(String(w.body.querySelector(".thp-foot")?.textContent), THREADS_FOOT);
    assert.equal(String(w.body.querySelector(".thp-empty")?.textContent), NO_THREADS);
    assert.equal(w.badge(), 0);
  } finally {
    w.doc.restore();
  }
});

/** The header's buttons over a real pane host on the stub document, Threads among its panes as the page has it (`byChat`). */
function header() {
  const { document, restore } = stubDocument();
  const g = /** @type {any} */ (globalThis);
  const saved = { local: g.localStorage, session: g.sessionStorage };
  /** @param {Map<string, string>} kept */
  const storage = (kept) => ({ getItem: (/** @type {string} */ k) => kept.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => void kept.set(k, String(v)), removeItem: (/** @type {string} */ k) => void kept.delete(k) });
  g.localStorage = storage(new Map());
  g.sessionStorage = storage(new Map());
  const frame = document.createElement("aside");
  document.body.append(frame);
  const pane = (/** @type {string} */ id, /** @type {string} */ label, byChat = false) => ({ id, label, icon: "globe", byChat, render: (/** @type {any} */ body) => void body.append(document.createElement("div")) });
  /** @type {any} */
  let buttons = null;
  const host = createPaneHost(/** @type {any} */ (frame), {
    panes: [pane("changes", "Changes"), pane("terminal", "Terminal"), pane("plan", "Plan"), pane("threads", "Threads", true)],
    room: () => ({ row: 1600, win: 1920, height: 900 }),
    paint: () => {},
    onChange: () => buttons?.paint(),
  });
  host.setChat({ id: "p1", chainId: "c1" });
  const slot = document.createElement("span");
  const head = document.createElement("header");
  document.body.append(slot, head);
  buttons = createPaneButtons({ host, slot: /** @type {any} */ (slot), layoutSlot: /** @type {any} */ (document.createElement("span")), header: /** @type {any} */ (head) });
  /** @returns {any[]} */
  const all = () => slot.querySelectorAll(".pbtn");
  /** The rows of the last menu opened, by their words. */
  const lastMenu = () => {
    const menus = document.querySelectorAll(".zc-menu");
    return menus[menus.length - 1].querySelectorAll(".zc-menu-text").map((/** @type {any} */ t) => t.textContent);
  };
  return {
    host, buttons,
    shown: () => all().map((b) => b.getAttribute("data-pane")),
    /** @param {string} id @returns {any} */
    button: (id) => all().find((b) => b.getAttribute("data-pane") === id) || null,
    /** ⋯'s rows, by their words. */
    more: () => {
      const more = slot.querySelector(".pbtn-more");
      more.dispatch("click");
      const words = lastMenu();
      more.dispatch("click");
      return words;
    },
    /** The header's right-click menu: the buttons the person picks. */
    picks: () => {
      head.dispatch("contextmenu");
      return lastMenu();
    },
    restore: () => {
      g.localStorage = saved.local;
      g.sessionStorage = saved.session;
      restore();
    },
  };
}

// (fails before: yes — the owner's answer of 12-02: the pane opens from its own header button, shown only while the chat
// has threads, never in ⋯, marked while a thread needs you)
test("the Threads button shows first while the chat has threads, marked while one needs you; never in ⋯ nor among the buttons the person picks", () => {
  const at = header();
  try {
    assert.deepEqual(at.shown(), ["changes", "terminal"], "no threads: no button");
    assert.ok(!at.more().includes("Threads"), "nor in ⋯");
    at.buttons.shows("threads", true);
    assert.deepEqual(at.shown(), ["threads", "changes", "terminal"], "first: the kept buttons stay where they stand");
    assert.ok(!at.more().includes("Threads"));
    assert.ok(at.more().includes("Plan"), "⋯ keeps the other panes");
    assert.ok(!at.picks().includes("Threads"), "the person picks no button for it: the chat shows it");
    assert.equal(at.button("threads").querySelector(".pbtn-dot"), null, "no thread needs you");
    at.buttons.mark("threads", "Tests needs you");
    assert.equal(at.button("threads").querySelector(".pbtn-dot")?.getAttribute("title"), "Tests needs you");
    at.button("threads").dispatch("click");
    assert.equal(at.host.whereIs("threads"), "front", "its press opens the pane");
    assert.ok(at.button("threads").classList.contains("on"));
    at.buttons.mark("threads", null);
    assert.equal(at.button("threads").querySelector(".pbtn-dot"), null);
    at.buttons.shows("threads", false);
    assert.deepEqual(at.shown(), ["changes", "terminal"], "its threads gone: no button");
    assert.equal(at.buttons.offers("threads"), false);
  } finally {
    at.restore();
  }
});

// (fails before: yes — the page had no Threads pane and painted no button for it)
test("the page wires the pane and its button: a chat-shown pane, painted with the chat, the left bar's moves and the feed's word on thread cards", () => {
  const app = readFileSync("src/ui/harness/app.js", "utf8");
  assert.match(app, /\{ id: "threads", label: "Threads", icon: "messagesSquare", [^\n]*byChat: true,/);
  assert.match(app, /\n  paneButtons\?\.shows\("threads", under\.length > 0\);\n  paneButtons\?\.mark\("threads", words\);\n/);
  assert.match(app, /\n  const under = lead \? threadsUnder\(lead, chat\?\.threads, now\) : \[\];\n  const words = threadsMark\(under\.map\(\(t\) => now\(t\.id\)\)\);\n/, "the button counts what the pane lists: an archived thread not");
  assert.match(app, /\n  onNow: \(\) => threadsSoon\(\),\n/, "the left bar's word that a chat moved");
  assert.match(app, /threadCardsHeard\(msg\.chainIds\.map\(String\)\)/);
  assert.match(app, /!p\.byChat \|\| !!paneButtons\?\.offers\(p\.id\)/, "the command center offers it while its button shows");
  const bar = readFileSync("src/ui/harness/sidebar.js", "utf8");
  assert.match(bar, /\n    chatNow: \(chain\) => \{\n/);
});

// (fails before: yes — the owner's of 12-02: the page handed the Agents tab nothing of the chat's threads)
test("the page hands the Agents tab the threads its Threads button counts, paints the tab again as they move, and the tab's line opens the Threads pane", () => {
  const app = readFileSync("src/ui/harness/app.js", "utf8");
  const at = app.indexOf("\nfunction paintThreadsButton() {");
  const paint = app.slice(at, app.indexOf("\n}\n", at) + 3);
  assert.match(paint, /\n  const line = threadsLine\(under\.map\(\(t\) => now\(t\.id\)\)\);\n/, "the same threads the button counts, by the same chat's facts");
  assert.match(paint, /\n  if \(lead !== threadsLineOn\.chain \|\| JSON\.stringify\(line\) !== JSON\.stringify\(threadsLineOn\.line\)\) \{\n    threadsLineOn = \{ chain: lead, line \};\n    views\.side\.paint\(\);\n  \}\n/,
    "painted again where what it says moved, on the signals the button rides (`threadsSoon`): a thread started, archived, brought back, waiting");
  assert.match(app, /\n    chatThreads: \(\) => \(threadsLineOn\.chain && threadsLineOn\.chain === String\(chatOf\(state\.currentId\)\?\.chainId \|\| ""\) \? threadsLineOn\.line : null\),\n/,
    "the chat shown's alone: another chat's line never stands in it");
  assert.match(app, /\n    openChatThreads: \(\) => rail\.openTab\("threads"\),\n/);
});
