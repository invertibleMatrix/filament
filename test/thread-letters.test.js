// @ts-check
// A thread's letters and the threads a chat's agent started, in both chats' transcripts (the owner's design of 11-30,
// "Left bar, limits and threads", screens 6 and 7; the owner's answer of 12-02): each letter between a thread and its
// lead is kept for both chats — its time, its text, a long one's head —, whatever either chat's learning or search
// index says; a card whose kept words cannot be opened says so; a chat deleted takes its letters with it. The lead's
// transcript says the threads a turn started, and while it rests on threads at work, that it waits for them; a
// letter's card says which way it went, with whom and when, a long one held to six lines until Show all.
import { describe, test, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Archive, SCHEMA_VERSION } from "../src/services/memory/archive.js";
import { briefBlock } from "../src/core/threads.js";
import { RESULT_PREVIEW_CHARS } from "../src/core/tool-vocab.js";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { stubDocument } from "./helpers/dom-stub.js";
import { scratchDir } from "./helpers/scratch.js";
import { removeDirs } from "./helpers/wait.js";
import { LETTER_LINES, OWN_AGENT, cardKey, cardsInWork, leftAfter, letterHead, letterNote, runnerWords, startedHead, startedRowWords, threadsWaitWords, threadsWaiting } from "../src/ui/harness/lib/thread-letters.js";
import { letterCard, startCard, threadsWaitRow } from "../src/ui/harness/conversation/thread-cards.js";
import { briefRow } from "../src/ui/harness/conversation/turn.js";
import { holdsRow, mergedTurns, placeBoundary, transcriptTurns } from "../src/ui/harness/conversation/history.js";
import { createTimeline } from "../src/ui/harness/conversation/timeline.js";
import { appSource, harnessCss } from "./helpers/page-source.js";

/** What each element waits to be seen to do (lib/when-shown.js): the page's watcher, which a test fires. @type {{ fn: (entries: any[]) => void, el: any }[]} */
const watched = [];
/** The element `el` seen: what waited on it runs. @param {any} el */
const seen = (el) => {
  for (const w of watched.filter((x) => x.el === el)) w.fn([{ isIntersecting: true, target: el }]);
};

/** The globals a drawn card or timeline reads that node lacks, put in for one test and taken out after. @returns {() => void} */
function pageGlobals() {
  const g = /** @type {any} */ (globalThis);
  const added = ["requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver", "ResizeObserver", "getComputedStyle", "localStorage", "sessionStorage"].filter((k) => !(k in g));
  g.requestAnimationFrame ||= () => 0;
  g.cancelAnimationFrame ||= () => {};
  g.IntersectionObserver ||= class {
    /** @param {(entries: any[]) => void} fn */
    constructor(fn) { this.fn = fn; }
    /** @param {any} el */
    observe(el) { watched.push({ fn: this.fn, el }); }
    unobserve() {}
    disconnect() {}
  };
  g.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  g.getComputedStyle ||= () => ({});
  g.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
  g.sessionStorage ||= g.localStorage;
  Object.assign(g.window, { setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, getSelection: () => ({ toString: () => "", removeAllRanges() {}, rangeCount: 0 }) });
  const d = /** @type {any} */ (document);
  d.addEventListener ||= () => {};
  d.removeEventListener ||= () => {};
  return () => { for (const k of added) delete g[k]; };
}

/** @param {any} el @param {string} sel */
const texts = (el, sel) => Array.from(/** @type {any[]} */ (el.querySelectorAll(sel))).map((x) => x.textContent);

/**
 * A letter's row as the transcript says it. @param {Partial<import("../src/ui/harness/lib/thread-letters.js").LetterRow>} [o]
 * @returns {import("../src/ui/harness/lib/thread-letters.js").LetterRow}
 */
const letter = (o = {}) => ({ type: "letter", id: "lt_1", at: Date.now() - 12 * 60_000, afterTurn: 1, way: "in", with: { id: "t1", title: "Owner gate", lead: false }, subject: "The gate", text: "Gate is on every path now.", chars: 26, words: true, ...o });

/** A round of a run's log: its start at `ts`, after `blocksBefore` of the reply's blocks, and one command it ran. @param {number} r @param {number} blocksBefore @param {number} ts @param {string} command */
const round = (r, blocksBefore, ts, command) => [
  { type: "round-start", round: r, blocksBefore, ts },
  { type: "tool-start", round: r, id: `c${r}`, name: "bash", args: { command }, ts: ts + 50 },
  { type: "tool-end", round: r, id: `c${r}`, name: "bash", ok: true, ts: ts + 900 },
];
/** A turn's calls and its cards of its threads, in the order drawn: each call by its command, each card by its head. @param {any} el */
const drawnOrder = (el) =>
  el.querySelectorAll(".tool-row, .thread-card-row").map((/** @type {any} */ x) =>
    x.classList.contains("thread-card-row")
      ? x.querySelector(".tc-count")?.textContent ?? `${x.querySelector(".lt-way").textContent} ${x.querySelector(".lt-name").textContent}`
      : /cmd-\w+/.exec(x.textContent)?.[0] ?? x.textContent);

describe("the words of a thread's cards (lib/thread-letters.js)", () => {
  // (fails before: yes — a letter whose words were not there said one of the chats was private, which neither is)
  test("a letter's head: which way, with whom — the lead as \"the lead\" —; what of it is not kept or could not be read", () => {
    assert.deepEqual(letterHead(letter()), { way: "From", name: "Owner gate", subject: "The gate", machine: null });
    assert.deepEqual(letterHead(letter({ way: "out", with: { id: "l1", title: "Ship remote access v2", lead: true } })), { way: "To", name: "the lead", subject: "The gate", machine: null });
    // (fails before: yes — rt3b: a lead on another machine was named as one here)
    assert.deepEqual(letterHead(letter({ with: { id: "l1", title: "Ship remote access v2", lead: true, machine: "Mac", machineId: "0B7E4C1A-2F3D-4E5A-9B8C-7D6E5F4A3B2C" } })), { way: "From", name: "the lead", subject: "The gate", machine: { id: "0b7e4c1a-2f3d-4e5a-9b8c-7d6e5f4a3b2c", name: "Mac" } });
    assert.deepEqual(letterHead(letter({ with: { id: "l1", title: "", lead: true, machine: "" } })).machine, { id: "", name: "another machine" }, "its machine keeps no name here");
    assert.equal(letterNote(letter()), "", "a whole one says nothing more");
    assert.equal(letterNote(letter({ text: "x".repeat(2000), chars: 12_345 })), "Its first 2,000 of 12,345 characters are kept here.");
    assert.equal(letterNote(letter({ words: false, text: "", subject: "" })), "Its words could not be read here.");
    assert.equal(letterHead(letter({ words: false, subject: "" })).subject, "");
  });

  // (fails before: yes — no card said the threads a turn started)
  test("the start card's head and rows: how many, the permissions they share, and each by what it runs on and who runs it", () => {
    const row = { type: /** @type {const} */ ("threads"), afterTurn: 2, at: 1, mode: "edit", threads: [] };
    assert.deepEqual(startedHead({ ...row, threads: [{ id: "a", title: "A", on: null, effort: null, mode: "edit" }, { id: "b", title: "B", on: null, effort: null, mode: "edit" }, { id: "c", title: "C", on: null, effort: null, mode: "edit" }] }), { lead: "Started 3 threads", mode: "with this chat's permissions: Edit" });
    assert.deepEqual(startedHead({ ...row, mode: null, threads: [{ id: "a", title: "A", on: null, effort: null, mode: "edit" }] }), { lead: "Started 1 thread", mode: "" }, "modes that differ: none said");
    const known = { accounts: [{ upstream: "cx", agentName: "Codex" }, { upstream: "agy", agentName: "Antigravity" }], models: [{ id: "agy/gemini-3.5-pro", codingAgent: true, upstream: "agy" }], upstreams: [] };
    const codex = { model: "gpt-5.5", agent: "codex", upstream: "cx" };
    assert.equal(startedRowWords({ id: "a", title: "Owner gate", on: codex, effort: "high", mode: "edit" }, runnerWords(codex, known)).sub, "GPT-5.5 · high · Codex");
    const agy = { model: "agy/gemini-3.5-pro" };
    assert.equal(startedRowWords({ id: "b", title: "Pairing", on: agy, effort: null, mode: "edit" }, runnerWords(agy, known)).sub, "Gemini 3.5 Pro · Antigravity", "a model a coding agent runs, before its first turn says so");
    const glm = { model: "glm-5.3" };
    assert.equal(runnerWords(glm, known), OWN_AGENT);
    assert.equal(startedRowWords({ id: "c", title: "Docs", on: glm, effort: null, mode: "edit" }, runnerWords(glm, known)).sub, "GLM-5.3 · Filament's agent");
    assert.equal(runnerWords(null, known), "", "nothing says what it runs on");
  });

  // (fails before: yes — the owner's of 12-03: no card had a place in its turn's work, each stood after its turn)
  test("each card's place in its turn's work: a letter at its moment, the threads a turn started by the round each started in; the rest after the turn", () => {
    /** Rounds of a second each from 1,000; before them -1; past 5,000 the turn is over. @param {number} at */
    const roundOf = (at) => (at > 5000 ? null : at < 1000 ? -1 : Math.floor(at / 1000));
    const t = (/** @type {string} */ id, /** @type {number} */ at, mode = "edit") => ({ id, title: id.toUpperCase(), at, on: null, effort: null, mode });
    const started = { type: /** @type {const} */ ("threads"), afterTurn: 1, at: 1100, mode: null, threads: [t("a", 1100), t("b", 3100, "full"), t("c", 1200), t("d", 6000)] };
    const sent = letter({ id: "lt_out", at: 2100, way: "out" });
    const early = letter({ id: "lt_early", at: 500 });
    const late = letter({ id: "lt_late", at: 7000 });
    const held = { type: "held", id: "hl_1", at: 1500 };
    const cards = cardsInWork([late, started, sent, held, early], roundOf);
    assert.deepEqual(cards.map((c) => [c.key, c.round, c.at, c.holds]), [
      ["letter:lt_early", -1, 500, ["letter:lt_early"]],
      ["threads:a", 1, 1100, ["thread:a", "thread:c"]],
      ["letter:lt_out", 2, 2100, ["letter:lt_out"]],
      ["threads:b", 3, 3100, ["thread:b"]],
    ], "oldest first; one that came once the turn was over, and any other row, none");
    assert.deepEqual(cards[1].row, { ...started, mode: "edit", threads: [t("a", 1100), t("c", 1200)] }, "one card for a round's threads, with the permissions they share");
    assert.equal(/** @type {any} */ (cards[3].row).mode, "full");
    assert.equal(cardsInWork([{ ...started, threads: [{ ...t("e", 0), at: undefined }] }], roundOf)[0].round, 1, "a thread that says no moment: its card's");
    const here = new Set(cards.flatMap((c) => c.holds));
    assert.deepEqual(leftAfter(sent, here), [], "a letter its work holds stands there alone");
    assert.deepEqual(leftAfter(late, here), [late], "one that came once the turn was over stands after it");
    assert.deepEqual(leftAfter(started, here), [{ ...started, mode: "edit", threads: [t("d", 6000)] }], "the threads its work does not hold, on a card of their own");
    assert.deepEqual(leftAfter(started, new Set(["thread:a", "thread:b", "thread:c", "thread:d"])), [], "all held: none");
    assert.deepEqual(leftAfter(started, new Set()), [started]);
    assert.deepEqual(leftAfter(held, here), [held], "any other row as it is");
    assert.equal(cardKey(started), cardKey(/** @type {any} */ (cards[1].row)), "the card after the turn is the one that moves into its work");
  });

  // (fails before: yes — no line said a chat waited on its threads)
  test("the waiting line stands while the chat's newest turn is over and threads it started are at work, and goes as its turn runs again", () => {
    const at = { phase: "ended", compacting: false, stopped: false, waits: ["t1", "t2"] };
    assert.equal(threadsWaiting(at), 2);
    assert.equal(threadsWaitWords(2), "Waiting for 2 threads. It continues when one of them writes.");
    assert.equal(threadsWaitWords(1), "Waiting for 1 thread. It continues when the thread writes.");
    assert.equal(threadsWaiting({ ...at, phase: "running" }), 0, "a letter woke it: its turn runs");
    assert.equal(threadsWaiting({ ...at, phase: "asks" }), 0, "it asks the person");
    assert.equal(threadsWaiting({ ...at, stopped: true }), 0, "the person stopped it: nothing wakes it");
    assert.equal(threadsWaiting({ ...at, compacting: true }), 0);
    assert.equal(threadsWaiting({ ...at, waits: [] }), 0, "no thread at work");
    assert.equal(threadsWaiting({ ...at, waits: undefined }), 0);
  });
});

describe("the cards drawn", () => {
  /** @type {ReturnType<typeof stubDocument>} */
  let doc;
  /** @type {() => void} */
  let restore;
  beforeEach(() => { doc = stubDocument(); restore = pageGlobals(); });
  afterEach(() => { restore(); doc.restore(); });

  // (fails before: yes — the card of a letter whose words were not there said one of the chats was private)
  test(`a letter's card: from or to whom, when, its text as plain text, held to ${LETTER_LINES} lines with Show all where it has more`, () => {
    const card = /** @type {any} */ (letterCard(letter({ text: "**not bold**\n<b>nor this</b>" })));
    assert.deepEqual(texts(card, ".lt-way, .lt-name, .lt-time"), ["From", "Owner gate", "12 min ago"]);
    assert.equal(card.classList.contains("out"), false, "received: a thread's indigo rule");
    assert.equal(card.querySelector(".lt-name").getAttribute("data-chat"), "t1", "its name opens that chat");
    const text = card.querySelector(".lt-text");
    assert.equal(text.textContent, "**not bold**\n<b>nor this</b>", "plain text: no markdown, no markup");
    assert.equal(text.querySelector("b"), null);
    assert.equal(card.getAttribute("style"), `--lt-lines:${LETTER_LINES}`);
    const css = harnessCss();
    assert.match(css, /\.lt-text \{[^}]*-webkit-line-clamp: var\(--lt-lines, 6\);[^}]*overflow: hidden;/, "held to its lines");
    assert.match(css, /\.lt-text\.open \{[^}]*-webkit-line-clamp: unset;/);
    const more = card.querySelector(".lt-more");
    assert.equal(more.classList.contains("hidden"), true, "Show all waits for its measure");
    text.scrollHeight = 400;
    text.clientHeight = 130;
    seen(text);
    assert.equal(more.classList.contains("hidden"), false, "more than its lines hold: Show all");
    more.dispatch("click");
    assert.deepEqual([text.classList.contains("open"), more.textContent], [true, "Show less"]);
    more.dispatch("click");
    assert.deepEqual([text.classList.contains("open"), more.textContent], [false, "Show all"]);

    const short = /** @type {any} */ (letterCard(letter({ id: "lt_2" })));
    const t2 = short.querySelector(".lt-text");
    t2.scrollHeight = 40;
    t2.clientHeight = 40;
    seen(t2);
    assert.equal(short.querySelector(".lt-more").classList.contains("hidden"), true, "a short one: no Show all");

    const out = /** @type {any} */ (letterCard(letter({ id: "lt_3", way: "out", with: { id: "l1", title: "Ship remote access v2", lead: true } })));
    assert.equal(out.classList.contains("out"), true, "written: the neutral rule");
    assert.deepEqual(texts(out, ".lt-way, .lt-name"), ["To", "the lead"]);
    const shut = /** @type {any} */ (letterCard(letter({ id: "lt_4", words: false, text: "", subject: "" })));
    assert.equal(shut.querySelector(".lt-text"), null, "its words not read: none drawn");
    assert.equal(shut.querySelector(".lt-note").textContent, "Its words could not be read here.");
    // (fails before: yes — rt3b: a thread's letters with its lead on another machine linked that chat's id as one here)
    const far = { id: "lead0001", title: "Ship remote access v2", lead: true, machine: "Mac", machineId: "0b7e4c1a-2f3d-4e5a-9b8c-7d6e5f4a3b2c" };
    for (const way of /** @type {const} */ (["in", "out"])) {
      const c = /** @type {any} */ (letterCard(letter({ id: `lt_${way}`, way, with: far })));
      assert.deepEqual(texts(c, ".lt-way, .lt-name"), [way === "in" ? "From" : "To", "the lead", "on Mac"], `${way}: the lead, on its machine`);
      assert.equal(c.querySelector("a.ref-chip"), null, "no link to a chat of this machine's");
      assert.equal(c.querySelector(".lt-name").getAttribute("data-chat"), null);
    }
  });

  // (fails before: yes — there was no card of the threads a turn started)
  test("the start card lists the threads it started, each by its maker's tile, its name and what it runs on", () => {
    const card = /** @type {any} */ (startCard({ type: "threads", afterTurn: 2, at: 1, mode: "edit", threads: [
      { id: "t1", title: "Owner gate", on: { model: "gpt-5.5", agent: "codex", upstream: "cx" }, effort: "high", mode: "edit" },
      { id: "t2", title: "Docs", on: { model: "glm-5.3" }, effort: null, mode: "edit" },
    ] }, { accounts: [{ upstream: "cx", agentName: "Codex" }], models: [], upstreams: [] }));
    assert.deepEqual(texts(card, ".tc-count, .tc-mode"), ["Started 2 threads", "with this chat's permissions: Edit"]);
    assert.deepEqual(texts(card, ".tc-name"), ["Owner gate", "Docs"]);
    assert.deepEqual(Array.from(/** @type {any[]} */ (card.querySelectorAll(".tc-name"))).map((a) => a.getAttribute("data-chat")), ["t1", "t2"], "each name opens its thread");
    assert.deepEqual(texts(card, ".tc-sub"), ["GPT-5.5 · high · Codex", "GLM-5.3 · Filament's agent"]);
    assert.deepEqual(Array.from(/** @type {any[]} */ (card.querySelectorAll(".tc-row .now-tile"))).map((x) => x.getAttribute("data-maker")), ["openai", "zhipu"]);
  });

  // (fails before: yes — the brief's card said no time)
  test("the brief's card says when it came", () => {
    const turn = { n: 1, startedAt: Date.now() - 22 * 60_000, by: "thread", brief: { from: "l1", title: "Ship remote access v2", text: "Put the owner gate on every path." } };
    const row = /** @type {any} */ (briefRow(turn, { onCopy: () => {} }));
    assert.equal(row.querySelector(".brief-head .brief-time")?.textContent, "22 min ago");
    assert.equal(/** @type {any} */ (briefRow({ ...turn, startedAt: 0 }, { onCopy: () => {} })).querySelector(".brief-time"), null);
  });

  // (fails before: yes — the timeline drew neither card, and said nothing of the threads a chat waited on)
  test("the transcript places each card after its turn, once, a changed one in its place; the waiting line comes and goes", () => {
    const host = /** @type {any} */ (document.createElement("div"));
    document.body.append(host);
    const tl = /** @type {any} */ (createTimeline(host, /** @type {any} */ ({})));
    const turns = [1, 2].map((n) => ({ n, status: "done", past: false, blocks: [{ type: "text", text: `Turn ${n}.` }], steers: [], segments: [], boundaries: [], boundariesAfter: [], startedAt: Date.now() }));
    tl.render({ turns, live: null });
    const started = { type: "threads", afterTurn: 1, at: 1, mode: "edit", threads: [{ id: "t1", title: "Owner gate", on: { model: "glm-5.3" }, effort: null, mode: "edit" }] };
    const l = letter({ afterTurn: 2 });
    for (const b of [started, l]) {
      const home = placeBoundary(turns, b);
      assert.ok(home);
      tl.drawBoundaries(home);
    }
    assert.equal(placeBoundary(turns, structuredClone(l)), null, "the same letter read again: placed once");
    const sec = (/** @type {number} */ n) => host.querySelector(`section.turn[data-turn='${n}']`);
    assert.ok(sec(2).querySelector(".lt-card"), "a letter after the turn begun before it, the last");
    // (changed with the owner's of 12-03: a card is the turn's it happened in, whatever follows — with no run to place
    // it in, it stands after that turn, where the next turn's head had held it)
    assert.deepEqual(texts(sec(1), ".tc-name"), ["Owner gate"], "the start card after the turn it was started in");
    assert.deepEqual(texts(sec(2), ".tc-name"), [], "never before the next turn's message");
    const more = { ...started, threads: [...started.threads, { id: "t2", title: "Docs", on: null, effort: null, mode: "edit" }] };
    const home = placeBoundary(turns, more);
    assert.equal(home, turns[0]);
    tl.drawBoundaries(home);
    assert.deepEqual(texts(host, ".tc-name"), ["Owner gate", "Docs"], "a thread more: the card drawn anew in its place, never twice");

    tl.threadsWaiting(2);
    assert.deepEqual(texts(host, ".threads-wait-words"), ["Waiting for 2 threads. It continues when one of them writes."]);
    tl.threadsWaiting(1);
    assert.deepEqual(texts(host, ".threads-wait-words"), ["Waiting for 1 thread. It continues when the thread writes."]);
    tl.threadsWaiting(0);
    assert.equal(host.querySelector(".threads-wait"), null, "a letter came: its turn runs, the line goes");
    const css = harnessCss();
    assert.match(css, /\.transcript-tail:has\([^{]*\):has\(> \.transcript-threads-wait:empty\) \{ display: none; \}/, "the tail stays shown while the line stands in it");
    assert.equal(threadsWaitRow(3).getAttribute("data-threads"), "3");
  });

  // (fails before: yes — the owner's of 12-03: a running turn's cards stood at its foot, after every call, and the calls
  // and thinking that came after them were drawn above them)
  test("a running turn's cards stand in its work at the round each happened in, what it does after them comes under them, and each is drawn once", () => {
    const host = /** @type {any} */ (document.createElement("div"));
    document.body.append(host);
    const tl = /** @type {any} */ (createTimeline(host, /** @type {any} */ ({})));
    const turn = { n: 1, status: "streaming", past: false, runId: "run-lead", blocks: ["Starting a thread.", "Writing to it.", "Reading its art."].map((text) => ({ type: "text", text })), steers: [], segments: [], boundaries: [], boundariesAfter: [], startedAt: 500 };
    const chat = { chainId: "lead", turns: [turn], live: null };
    tl.render(chat);
    const events = [{ type: "run-start", ts: 600 }, ...round(1, 0, 1000, "cmd-start"), ...round(2, 1, 2000, "cmd-write")];
    tl.applyEvents(turn, events);
    const art = { id: "t1", title: "ZSwarm UI art", lead: false };
    // The thread its round-1 call started and the letter its round-2 call wrote, read as the feed says each was kept.
    for (const b of [
      { type: "threads", afterTurn: 1, at: 1100, mode: "full", threads: [{ id: "t1", title: "ZSwarm UI art", at: 1100, on: { model: "glm-5.3" }, effort: null, mode: "full" }] },
      letter({ id: "lt_to", at: 2100, way: "out", with: art }),
    ]) {
      const home = placeBoundary(chat.turns, b);
      assert.equal(home, turn, "the running turn holds it");
      tl.drawBoundaries(home);
    }
    events.push(...round(3, 2, 3000, "cmd-read"));
    tl.applyEvents(turn, events);
    const sec = host.querySelector("section.turn[data-turn='1']");
    assert.deepEqual(drawnOrder(sec), ["cmd-start", "Started 1 thread", "cmd-write", "To ZSwarm UI art", "cmd-read"], "each card after its round's call; the next round's under it");
    // Its answer comes while round 3's call runs, and no event follows for a while: placed at once.
    tl.threadCardsMoved(placeBoundary(chat.turns, letter({ id: "lt_from", at: 3100, with: art })));
    assert.deepEqual(drawnOrder(sec).slice(-2), ["cmd-read", "From ZSwarm UI art"]);
    const card = sec.querySelector("[data-letter='lt_from']");
    // The agent works on: its next round comes under every card, which stand as they were drawn.
    events.push(...round(4, 3, 4000, "cmd-next"));
    tl.applyEvents(turn, events);
    assert.deepEqual(drawnOrder(sec), ["cmd-start", "Started 1 thread", "cmd-write", "To ZSwarm UI art", "cmd-read", "From ZSwarm UI art", "cmd-next"]);
    assert.equal(sec.querySelector("[data-letter='lt_from']"), card, "the card that stood: never made again");
    assert.equal(sec.querySelectorAll(".thread-card-row").length, 3, "each card once");
    assert.equal(sec.lastElementChild.querySelector(".thread-card-row"), null, "none left after the turn");
  });

  // (fails before: yes — a turn drawn again from its run had its cards before the next turn's message, after all its
  // work)
  test("a turn read again from its run has its cards in its work where each happened; one that came after its run ended stands after it", () => {
    const host = /** @type {any} */ (document.createElement("div"));
    document.body.append(host);
    const tl = /** @type {any} */ (createTimeline(host, /** @type {any} */ ({})));
    /** A turn as the transcript lists it. @param {number} n @param {number} startedAt @param {number} endedAt */
    const said = (n, startedAt, endedAt) => ({ n, turnId: `turn-${n}`, requestIds: [`req-${n}`], run: true, startedAt, endedAt, user: { role: "user", content: [{ type: "text", text: `Turn ${n}.` }] }, final: { role: "assistant", content: [{ type: "text", text: `Turn ${n} done.` }] } });
    const art = { id: "t1", title: "ZSwarm UI art", lead: false };
    const thread = (/** @type {string} */ id, /** @type {number} */ at) => ({ id, title: id === "t1" ? "ZSwarm UI art" : "Docs", at, on: { model: "glm-5.3" }, effort: null, mode: "full" });
    const turns = transcriptTurns({
      turns: [said(1, 500, 5000), said(2, 9000, 9500)],
      boundaries: [
        { type: "threads", afterTurn: 1, at: 1100, mode: "full", threads: [thread("t1", 1100), thread("t2", 3100)] },
        letter({ id: "lt_to", at: 2100, way: "out", with: art }),
        letter({ id: "lt_woke", at: 8000, with: art }),
      ],
    });
    const chat = { chainId: "lead", turns, live: null };
    tl.render(chat);
    const sec = (/** @type {number} */ n) => host.querySelector(`section.turn[data-turn='${n}']`);
    assert.deepEqual(drawnOrder(sec(1)), ["Started 2 threads", "To ZSwarm UI art", "From ZSwarm UI art"], "before its run is read: after the turn");
    const started = sec(1).querySelector(".thread-card-row.is-started");
    tl.applyEvents(turns[0], [{ type: "run-start", ts: 600 }, ...round(1, 0, 1000, "cmd-start"), ...round(2, 0, 2000, "cmd-write"), ...round(3, 0, 3000, "cmd-docs"), { type: "round-start", round: 4, blocksBefore: 0, ts: 4000 }, { type: "run-end", status: "done", ts: 4900 }]);
    // Its work opened to read it: a closed fold holds no rows (timeline.js `letFoldedGo`).
    const work = sec(1).querySelector("details.work-fold");
    work.open = true;
    work.dispatch("toggle");
    assert.deepEqual(drawnOrder(sec(1)), ["cmd-start", "Started 1 thread", "cmd-write", "To ZSwarm UI art", "cmd-docs", "Started 1 thread", "From ZSwarm UI art"], "each in its work at its round, a thread's card each; the letter that woke the chat after it");
    assert.deepEqual(texts(sec(1).lastElementChild, ".lt-name"), ["ZSwarm UI art"], "the letter that came once the turn was over, after it");
    assert.equal(sec(1).querySelector(".thread-card-row.is-started"), started, "the card that stood after the turn is the one that moved into its work");
    assert.deepEqual(drawnOrder(sec(2)), [], "nothing before the next turn's message");
  });

  // (fails before: yes — the page neither kept what a chat waited on nor read a letter kept)
  test("the page keeps what a chat waits on from its transcript and the feed, draws the line from it, and reads the cards again as the feed says", () => {
    const app = appSource();
    assert.match(app, /chat\.threads = tr\.threads \|\| null;\n(?:[^\n]*\n){2}\s+chat\.remote = tr\.remote \|\| null;\n[^\n]*\n\s+setThreadWaits\(String\(chat\.chainId\), tr\.waits\);/);
    assert.match(app, /if \(msg\?\.type === "waits" && msg\.chainId\) setThreadWaits\(String\(msg\.chainId\), msg\.waits\);/);
    assert.match(app, /if \(msg\?\.type === "thread-cards" && Array\.isArray\(msg\.chainIds\)\) for \(const id of new Set\(msg\.chainIds\.map\(String\)\)\) void readThreadCards\(chatByChain\(id\)\);/);
    assert.match(app, /transcript\.threadsWaiting\(chat\?\.chainId \? threadsWaiting\(\{\n\s+phase: model\.turn\?\.phase \|\| "none",[^]{0,200}?waits: state\.threadWaits\.get\(String\(chat\.chainId\)\),/);
    assert.match(app, /api\(`\/sessions\/\$\{encodeURIComponent\(String\(chat\.chainId\)\)\}\/thread-cards`\)/);
    const server = readFileSync(new URL("../src/server.js", import.meta.url), "utf8");
    assert.match(server, /kept: \(l\) => \{\s*events\.publish\("turns", \{ type: "thread-cards", chainIds: \[l\.from, l\.to\] \}\);\s*sessions\.threadInTurn\(l\.from, l\.to\);/);
    assert.match(server, /started: \(starterId, threadId\) => \{\s*events\.publish\("turns", \{ type: "thread-cards", chainIds: \[starterId\] \}\);\s*sessions\.threadInTurn\(starterId, threadId\);/);
    const threads = readFileSync(new URL("../src/app/threads.js", import.meta.url), "utf8");
    assert.match(threads, /kept = \{ \.\.\.kept, answered: true \};\n\s+keepStart\(chat\.id, kept\);\n\s+deps\.started\?\.\(starter\.id, chat\.id\);/, "said once its brief's post is taken");
  });
});

describe("the cards' rows when the page reads the chat again (history.js)", () => {
  const started = (/** @type {number} */ afterTurn, /** @type {string[]} */ ids) => ({ type: "threads", afterTurn, at: afterTurn * 1000, mode: "edit", threads: ids.map((id) => ({ id, title: id, at: afterTurn * 1000, on: null, effort: null, mode: "edit" })) });
  /** Each row of a turn's, by what it is. @param {any} t */
  const rowsOf = (t) => [...t.boundaries, ...t.boundariesAfter].map((/** @type {any} */ b) => (b.type === "letter" ? b.id : `${b.type}:${b.afterTurn}:${b.threads.map((/** @type {any} */ x) => x.id).join(",")}`));

  // (fails before: yes — a letter's row and the row of the threads a turn started had no key of their own, so every one
  // was the same row as every other (`settings:undefined`) wherever one of the two had no id: a read that held any
  // letter dropped the page's card of threads the read lacked, one that held the threads a turn started dropped the
  // page's letters, and the threads one turn started dropped those another turn started)
  test("a read keeps the page's cards it does not hold yet, and holds each it does once: a letter by its id, the threads a turn started by that turn", () => {
    const old = letter({ id: "lt_old", afterTurn: 1 });
    const fresh = letter({ id: "lt_new", afterTurn: 2 });
    const server = [
      { n: 1, boundaries: [], boundariesAfter: [old, started(1, ["a", "b"])] },
      { n: 2, boundaries: [], boundariesAfter: [] },
    ];
    const page = [
      { n: 1, past: true, boundaries: [], boundariesAfter: [] },
      { n: 2, mine: true, status: "done", boundaries: [], boundariesAfter: [started(2, ["c"]), fresh] },
    ];
    const turns = mergedTurns(page, server);
    assert.deepEqual(turns.map(rowsOf), [["lt_old", "threads:1:a,b"], ["threads:2:c", "lt_new"]], "the page's letter and its card of threads, beside the read's");
    const again = mergedTurns(turns, [server[0], { ...server[1], boundariesAfter: [{ ...fresh }, started(2, ["c", "d"])] }]);
    assert.deepEqual(again.map(rowsOf), [["lt_old", "threads:1:a,b"], ["lt_new", "threads:2:c,d"]], "once the read holds them, one row each: the read's, a thread more on it");
    const at = (/** @type {any[]} */ rows) => [{ n: 1, boundaries: [], boundariesAfter: rows }];
    assert.equal(holdsRow(at([old]), started(1, ["a"])), false, "a letter is no card of threads");
    assert.equal(holdsRow(at([started(1, ["a"])]), fresh), false, "nor the other way");
    assert.equal(holdsRow(at([started(1, ["a"])]), started(2, ["a"])), false, "the threads another turn started");
    assert.equal(holdsRow(at([started(1, ["a"])]), started(1, ["a", "b"])), true, "the same turn's, a thread more");
    assert.equal(holdsRow(at([old]), letter({ id: "lt_old", afterTurn: 1, text: "Changed." })), true, "the same letter");
    assert.equal(holdsRow(at([{ type: "settings", beforeTurn: 3, from: "a", to: "b" }]), { type: "unheard", beforeTurn: 3 }), false, "a kind with no key of its own is no settings change");
  });
});

describe("the letters kept (archive.js)", () => {
  const dir = mkdtempSync(join(tmpdir(), "filament-thread-letters-"));
  after(() => removeDirs(dir));

  // (fails before: yes — keepLetter also said whether it kept the words, which it now always does)
  test("a file kept before letters were gains their table as it opens, its version as it was", () => {
    const file = join(dir, "old.db");
    new Archive({ file }).close();
    const db = new DatabaseSync(file);
    try {
      db.exec("DROP TABLE letters");
    } finally {
      db.close();
    }
    const a = new Archive({ file });
    try {
      assert.equal(a.schemaMetaGet("version"), SCHEMA_VERSION, "no upgrade step: a file opened by an older Filament still opens");
      assert.deepEqual(a.keepLetter({ id: "lt_1", from: "a", to: "b", at: 5, subject: "S", text: "Hello." }), { kept: true });
      assert.deepEqual(a.keepLetter({ id: "lt_1", from: "a", to: "b", at: 6, subject: "S", text: "Again." }), { kept: false }, "one letter, kept once");
      assert.deepEqual(a.lettersOf("b"), [{ id: "lt_1", from: "a", to: "b", at: 5, subject: "S", text: "Hello.", chars: 6, words: true }]);
    } finally {
      a.close();
    }
  });

  // (fails before: yes — two letters of a chat kept in one millisecond were listed by their ids, which say nothing of
  // their order: a thread's cards drew them either way round, and remote-thread-there's lead letters flaked)
  test("a chat's letters kept in one millisecond, or as the clock steps back, list in the order they were kept: each after every letter either chat kept before it", () => {
    const a = new Archive({ file: join(dir, "order.db") });
    try {
      a.keepLetter({ id: "lt_ffff", from: "lead", to: "thread", at: 50, subject: "In", text: "first" });
      a.keepLetter({ id: "lt_0000", from: "thread", to: "lead", at: 50, subject: "Out", text: "second" });
      a.keepLetter({ id: "lt_8888", from: "other", to: "thread", at: 40, subject: "Back", text: "third" });
      a.keepLetter({ id: "lt_1111", from: "x", to: "y", at: 10, subject: "Apart", text: "none of theirs" });
      assert.deepEqual(a.lettersOf("thread").map((l) => [l.id, l.at]), [["lt_ffff", 50], ["lt_0000", 51], ["lt_8888", 52]]);
      assert.deepEqual(a.lettersOf("lead").map((l) => l.id), ["lt_ffff", "lt_0000"]);
      assert.deepEqual(a.lettersOf("y").map((l) => l.at), [10], "the letters of chats with none before keep their own time");
    } finally {
      a.close();
    }
  });

  // (fails before: yes — a letter sealed under another key threw out of lettersOf, and took every card of both chats
  // with it)
  test("a letter whose kept words cannot be opened — sealed under another key, or damaged — says so, and the others still read", () => {
    const file = join(dir, "rekeyed.db");
    const first = new Archive({ file, key: randomBytes(32) });
    try {
      first.keepLetter({ id: "lt_old", from: "a", to: "b", at: 5, subject: "Old", text: "Sealed under the first key." });
    } finally {
      first.close();
    }
    const a = new Archive({ file, key: randomBytes(32) });
    try {
      a.keepLetter({ id: "lt_new", from: "b", to: "a", at: 6, subject: "New", text: "Sealed under the second." });
      const said = () => a.lettersOf("a").map((l) => [l.id, l.words, l.subject, l.text, l.chars]);
      assert.deepEqual(said(), [["lt_old", false, "", "", 27], ["lt_new", true, "New", "Sealed under the second.", 24]]);
      assert.deepEqual(said(), a.lettersOf("b").map((l) => [l.id, l.words, l.subject, l.text, l.chars]), "both chats read them alike");
    } finally {
      a.close();
    }
    const plain = join(dir, "damaged.db");
    const p = new Archive({ file: plain });
    try {
      p.keepLetter({ id: "lt_1", from: "a", to: "b", at: 5, subject: "S", text: "Hello." });
      p.keepLetter({ id: "lt_2", from: "a", to: "b", at: 6, subject: "S", text: "Again." });
    } finally {
      p.close();
    }
    const db = new DatabaseSync(plain);
    try {
      db.prepare("UPDATE letters SET words = ? WHERE id = ?").run(Buffer.from("not a letter", "utf8"), "lt_1");
    } finally {
      db.close();
    }
    const q = new Archive({ file: plain });
    try {
      assert.deepEqual(q.lettersOf("b").map((l) => [l.id, l.words, l.text]), [["lt_1", false, ""], ["lt_2", true, "Again."]]);
    } finally {
      q.close();
    }
  });
});

describe("a thread's letters in a running Filament", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  // Removed as the process exits (helpers/scratch.js): a turn a letter woke may still hold it as Filament stops.
  const root = scratchDir("thread-letters-app-");
  const S = (/** @type {string} */ id) => `/api/sessions/${encodeURIComponent(id)}`;
  /** @param {string} path @param {any} [body] @param {string} [method] */
  const call = async (path, body, method = body === undefined ? "GET" : "POST") => {
    const r = await shim.api(path, { method, ...(body === undefined ? {} : { body }) });
    const text = await r.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: r.status, json, text };
  };
  /** Wait until `fn` holds, or fail after a while. @param {() => boolean | Promise<boolean>} fn @param {string} what */
  const until = async (fn, what) => {
    for (let i = 0; i < 200; i++) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.fail(`never: ${what}`);
  };
  /** A chat and a thread of it, as a chat's agent starts one. @param {string} title @param {any} [settings] */
  const linked = (title, settings) => {
    const sessions = /** @type {any} */ (shim.app).sessions;
    const lead = sessions.create({ cwd: root, model: "agent/brain-model", title, preset: "plain", ...(settings ? { settings } : {}) });
    const t = sessions.create({ cwd: root, model: "agent/brain-model", title: `${title}: a part`, preset: "plain", ...(settings ? { settings } : {}), thread: lead.id });
    return { lead, t };
  };
  /** @param {string} from @param {string} to @param {string} text */
  const write = (from, to, text) => /** @type {any} */ (shim.app).letters.send(from, { to, subject: "A note", text });
  /** Both chats at rest: what their letters woke has ended. @param {string[]} ids */
  const rested = (ids) => until(async () => (await Promise.all(ids.map(async (id) => (await call(`${S(id)}/transcript?work=0`)).json?.live ?? null))).every((l) => !l), "both chats at rest");

  before(async () => {
    up = await fakeUpstream(async () => anthropicReply("ON IT", { model: "brain-model" }));
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "edit", roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
  });

  // (fails before: yes — a letter went into its chat's turn and was kept nowhere a card could read it)
  test("a letter each way is kept with its time and text, and both chats read it back, each its own way", async () => {
    const { lead, t } = linked("Ship remote access v2");
    const t0 = Date.now();
    assert.equal(write(lead.id, t.id, "Put the owner gate on every path.").ok, true);
    assert.equal(write(t.id, lead.id, "Done: the gate is on every path.").ok, true);
    const ofLead = (await call(`${S(lead.id)}/thread-cards`)).json;
    const ofThread = (await call(`${S(t.id)}/thread-cards`)).json;
    const said = (/** @type {any[]} */ rows) => rows.map((r) => [r.way, r.with.id, r.with.title, r.with.lead, r.text, r.words]);
    assert.deepEqual(said(ofLead.letters), [
      ["out", t.id, "Ship remote access v2: a part", false, "Put the owner gate on every path.", true],
      ["in", t.id, "Ship remote access v2: a part", false, "Done: the gate is on every path.", true],
    ]);
    assert.deepEqual(said(ofThread.letters), [
      ["in", lead.id, "Ship remote access v2", true, "Put the owner gate on every path.", true],
      ["out", lead.id, "Ship remote access v2", true, "Done: the gate is on every path.", true],
    ]);
    for (const l of [...ofLead.letters, ...ofThread.letters]) {
      assert.ok(l.at >= t0 && l.at <= Date.now(), "its time");
      assert.equal(l.subject, "A note");
    }
    const tr = (await call(`${S(t.id)}/transcript?work=0`)).json;
    assert.deepEqual(tr.boundaries.filter((/** @type {any} */ b) => b.type === "letter").map((/** @type {any} */ b) => b.id), ofThread.letters.map((/** @type {any} */ l) => l.id), "its transcript's rows");
    // A long one keeps its head, and says how long it was.
    const long = "x".repeat(RESULT_PREVIEW_CHARS + 500);
    assert.equal(write(t.id, lead.id, long).ok, true);
    const kept = (await call(`${S(lead.id)}/thread-cards`)).json.letters.at(-1);
    assert.deepEqual([kept.text.length, kept.chars], [RESULT_PREVIEW_CHARS, long.length]);
    await rested([lead.id, t.id]);
  });

  // (fails before: yes — both transcripts drew no letter's card)
  test("both chats' transcripts draw the cards, with their time and text", async () => {
    const { lead, t } = linked("Owner gate review");
    // A turn of each, as a thread starts: its brief, and the lead's own.
    const brief = await call(`${S(t.id)}/turns`, { content: [briefBlock({ from: lead.id, title: "Owner gate review", brief: "Review the gate." })], thread: true, stream: false });
    assert.equal(brief.status, 200, brief.text);
    const own = await call(`${S(lead.id)}/turns`, { content: "Start.", stream: false });
    assert.equal(own.status, 200, own.text);
    await rested([lead.id, t.id]);
    assert.equal(write(t.id, lead.id, "Reviewed: one gap in the pairing path.").ok, true);
    await rested([lead.id, t.id]);
    const doc = stubDocument();
    const restore = pageGlobals();
    try {
      for (const [id, way, name] of [[lead.id, "From", "Owner gate review: a part"], [t.id, "To", "the lead"]]) {
        const tr = (await call(`${S(id)}/transcript?work=0`)).json;
        const turns = transcriptTurns(tr);
        const host = /** @type {any} */ (document.createElement("div"));
        document.body.append(host);
        const tl = /** @type {any} */ (createTimeline(host, /** @type {any} */ ({})));
        tl.render({ turns, live: null });
        const card = host.querySelector(".lt-card");
        assert.ok(card, `a card in ${way === "From" ? "the lead" : "the thread"}`);
        assert.deepEqual(texts(card, ".lt-way, .lt-name, .lt-time"), [way, name, "just now"]);
        assert.equal(card.querySelector(".lt-text").textContent, "Reviewed: one gap in the pairing path.");
      }
    } finally {
      restore();
      doc.restore();
    }
  });

  // (fails before: yes — the transcript said no thread a turn started)
  test("the lead's transcript has a card of the threads its agent started, each by its name and what it runs on, with the permissions they took", async () => {
    const sessions = /** @type {any} */ (shim.app).sessions;
    const lead = sessions.create({ cwd: root, model: "agent/brain-model", title: "Launch", preset: "plain", settings: { loop: { permissions: "edit" } } });
    const a = sessions.create({ cwd: root, model: "agent/brain-model", title: "Owner gate", preset: "plain", settings: { loop: { permissions: "edit" } }, thread: lead.id });
    const b = sessions.create({ cwd: root, model: "agent/brain-model", title: "Docs", preset: "plain", settings: { loop: { permissions: "edit" } }, thread: lead.id });
    const rows = (await call(`${S(lead.id)}/transcript?work=0`)).json.boundaries.filter((/** @type {any} */ x) => x.type === "threads");
    assert.equal(rows.length, 1, "one card: they started before any turn of it");
    assert.equal(rows[0].mode, "edit");
    assert.deepEqual(rows[0].threads.map((/** @type {any} */ x) => [x.id, x.title, x.on?.model, x.mode]), [[a.id, "Owner gate", "agent/brain-model", "edit"], [b.id, "Docs", "agent/brain-model", "edit"]]);
    assert.deepEqual((await call(`${S(lead.id)}/thread-cards`)).json.started, rows, "the read the feed asks for says the same");
    assert.deepEqual((await call(`${S(a.id)}/transcript?work=0`)).json.boundaries.filter((/** @type {any} */ x) => x.type === "threads"), [], "a thread that started none has no card");
  });

  // (fails before: yes — nothing said what a chat waited on among its threads)
  test("the lead waits on its threads at work while it rests: said by its transcript, and on the feed as a turn takes or lets go of its chat", async () => {
    const { lead, t } = linked("Waits");
    const archive = /** @type {any} */ (shim.app).memory.archive;
    const waitsOf = async (/** @type {string} */ id) => (await call(`${S(id)}/transcript?work=0`)).json.waits;
    // A turn of the lead's own: a letter wakes a chat that has had one.
    const own = await call(`${S(lead.id)}/turns`, { content: "Start.", stream: false });
    assert.equal(own.status, 200, own.text);
    await rested([lead.id]);
    assert.deepEqual(await waitsOf(lead.id), [], "its thread at rest: nothing to wait on");
    assert.equal(await waitsOf(t.id), undefined, "a chat that started none says nothing of it");
    // The thread asks the person: at work, as far as its lead goes.
    archive.mergeMeta(t.id, { paused: { kind: "ask", at: Date.now(), question: "Which path?" } });
    assert.deepEqual(await waitsOf(lead.id), [t.id]);
    /** @type {any[]} */
    const heard = [];
    const off = /** @type {any} */ (shim.app).events.subscribe("turns", (/** @type {any} */ p) => p?.type === "waits" && p.chainId === lead.id && heard.push(p.waits));
    try {
      // Its thread writes: the letter wakes it, its turn takes its chat and the line goes; its turn over, it waits again.
      assert.equal(write(t.id, lead.id, "One question for the person first.").ok, true);
      await until(() => heard.some((w) => w.length === 0) && JSON.stringify(heard.at(-1)) === JSON.stringify([t.id]), "said as the turn the letter woke took and let go of its chat");
      assert.deepEqual(heard[0], [], "while the turn the letter woke runs: none");
    } finally {
      off();
    }
    await rested([lead.id]);
    archive.mergeMeta(lead.id, { lastStop: { turn: archive.newestTurnN(lead.id), at: Date.now() } });
    assert.deepEqual(await waitsOf(lead.id), [], "the person stopped it: nothing wakes it, it waits on none");
  });

  // (fails before: yes — a chat deleted left nothing of its letters to take; now they are kept, and go with it)
  test("a chat deleted takes its letters with it", async () => {
    const { lead, t } = linked("Deleted");
    assert.equal(write(lead.id, t.id, "Start on the docs.").ok, true);
    const archive = /** @type {any} */ (shim.app).memory.archive;
    assert.equal(archive.lettersOf(lead.id).length, 1);
    await rested([lead.id, t.id]);
    await /** @type {any} */ (shim.app).memory.deleteSession(t.id);
    assert.deepEqual([archive.lettersOf(lead.id), archive.lettersOf(t.id)], [[], []]);
    assert.deepEqual((await call(`${S(lead.id)}/thread-cards`)).json.letters, []);
  });

  // (fails before: yes — a chat with learning or its search index off kept no letter's words, and one turned so dropped
  // those it had kept, though both chats' transcripts hold them and memory never reads the cards' copy)
  test("a chat with learning off and one with its search index off keep their letters' words, turning either off later keeps those kept, and both chats' cards show the text", async () => {
    const archive = /** @type {any} */ (shim.app).memory.archive;
    const patch = async (/** @type {string} */ id, /** @type {any} */ privacy) => assert.equal((await call(`${S(id)}/settings`, { patch: { privacy } }, "PATCH")).status, 200);
    const noLearn = linked("Learning off");
    await patch(noLearn.lead.id, { learn: false });
    const noIndex = linked("Index off");
    await patch(noIndex.t.id, { index: false });
    assert.deepEqual([archive.metaOf(noLearn.lead.id, ["noLearn"]), archive.metaOf(noIndex.t.id, ["noIndex"])], [{ noLearn: true }, { noIndex: true }], "each keeps its words from memory");
    assert.equal(write(noLearn.t.id, noLearn.lead.id, "The plan, learning off.").ok, true);
    assert.equal(write(noIndex.lead.id, noIndex.t.id, "The plan, index off.").ok, true);
    const later = linked("Turned off later");
    assert.equal(write(later.lead.id, later.t.id, "Kept before.").ok, true);
    await patch(later.t.id, { learn: false });
    await patch(later.lead.id, { index: false });
    assert.deepEqual([archive.metaOf(later.t.id, ["noLearn"]), archive.metaOf(later.lead.id, ["noIndex"])], [{ noLearn: true }, { noIndex: true }]);
    const doc = stubDocument();
    const restore = pageGlobals();
    try {
      for (const [pair, text] of /** @type {const} */ ([[noLearn, "The plan, learning off."], [noIndex, "The plan, index off."], [later, "Kept before."]]))
        for (const id of [pair.lead.id, pair.t.id]) {
          const rows = (await call(`${S(id)}/thread-cards`)).json.letters;
          assert.deepEqual(rows.map((/** @type {any} */ l) => [l.words, l.subject, l.text]), [[true, "A note", text]], `kept for ${id === pair.lead.id ? "the lead" : "the thread"}`);
          const card = /** @type {any} */ (letterCard(rows[0]));
          assert.equal(card.querySelector(".lt-text")?.textContent, text);
          assert.equal(card.querySelector(".lt-note"), null, "nothing said of its words");
        }
    } finally {
      restore();
      doc.restore();
    }
    await rested([noLearn.lead.id, noLearn.t.id, noIndex.lead.id, noIndex.t.id, later.lead.id, later.t.id]);
  });
});
