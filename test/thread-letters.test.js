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
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Archive, SCHEMA_VERSION } from "../src/archive.js";
import { briefBlock } from "../src/core/threads.js";
import { RESULT_PREVIEW_CHARS } from "../src/core/tool-vocab.js";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { stubDocument } from "./helpers/dom-stub.js";
import { scratchDir } from "./helpers/scratch.js";
import { LETTER_LINES, OWN_AGENT, letterHead, letterNote, runnerWords, startedHead, startedRowWords, threadsWaitWords, threadsWaiting } from "../src/ui/harness/lib/thread-letters.js";
import { letterCard, startCard, threadsWaitRow } from "../src/ui/harness/conversation/thread-cards.js";
import { briefRow } from "../src/ui/harness/conversation/turn.js";
import { placeBoundary, transcriptTurns } from "../src/ui/harness/conversation/history.js";
import { createTimeline } from "../src/ui/harness/conversation/timeline.js";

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
    const css = readFileSync(new URL("../src/ui/harness.css", import.meta.url), "utf8");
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
    assert.deepEqual(texts(sec(2), ".tc-name"), ["Owner gate"], "the start card before the next turn");
    const more = { ...started, threads: [...started.threads, { id: "t2", title: "Docs", on: null, effort: null, mode: "edit" }] };
    const home = placeBoundary(turns, more);
    assert.equal(home, turns[1]);
    tl.drawBoundaries(home);
    assert.deepEqual(texts(host, ".tc-name"), ["Owner gate", "Docs"], "a thread more: the card drawn anew in its place, never twice");

    tl.threadsWaiting(2);
    assert.deepEqual(texts(host, ".threads-wait-words"), ["Waiting for 2 threads. It continues when one of them writes."]);
    tl.threadsWaiting(1);
    assert.deepEqual(texts(host, ".threads-wait-words"), ["Waiting for 1 thread. It continues when the thread writes."]);
    tl.threadsWaiting(0);
    assert.equal(host.querySelector(".threads-wait"), null, "a letter came: its turn runs, the line goes");
    const css = readFileSync(new URL("../src/ui/harness.css", import.meta.url), "utf8");
    assert.match(css, /\.transcript-tail:has\([^{]*\):has\(> \.transcript-threads-wait:empty\) \{ display: none; \}/, "the tail stays shown while the line stands in it");
    assert.equal(threadsWaitRow(3).getAttribute("data-threads"), "3");
  });

  // (fails before: yes — the page neither kept what a chat waited on nor read a letter kept)
  test("the page keeps what a chat waits on from its transcript and the feed, draws the line from it, and reads the cards again as the feed says", () => {
    const app = readFileSync(new URL("../src/ui/harness/app.js", import.meta.url), "utf8");
    assert.match(app, /chat\.threads = tr\.threads \|\| null;\n(?:[^\n]*\n){2}\s+chat\.remote = tr\.remote \|\| null;\n[^\n]*\n\s+setThreadWaits\(String\(chat\.chainId\), tr\.waits\);/);
    assert.match(app, /if \(msg\?\.type === "waits" && msg\.chainId\) setThreadWaits\(String\(msg\.chainId\), msg\.waits\);/);
    assert.match(app, /if \(msg\?\.type === "thread-cards" && Array\.isArray\(msg\.chainIds\)\) for \(const id of new Set\(msg\.chainIds\.map\(String\)\)\) void readThreadCards\(chatByChain\(id\)\);/);
    assert.match(app, /transcript\.threadsWaiting\(chat\?\.chainId \? threadsWaiting\(\{\n\s+phase: model\.turn\?\.phase \|\| "none",[^]{0,200}?waits: state\.threadWaits\.get\(String\(chat\.chainId\)\),/);
    assert.match(app, /api\(`\/sessions\/\$\{encodeURIComponent\(String\(chat\.chainId\)\)\}\/thread-cards`\)/);
    const server = readFileSync(new URL("../src/server.js", import.meta.url), "utf8");
    assert.match(server, /kept: \(l\) => events\.publish\("turns", \{ type: "thread-cards", chainIds: \[l\.from, l\.to\] \}\),/);
    assert.match(server, /started: \(starterId\) => events\.publish\("turns", \{ type: "thread-cards", chainIds: \[starterId\] \}\),/);
    const threads = readFileSync(new URL("../src/app/threads.js", import.meta.url), "utf8");
    assert.match(threads, /kept = \{ \.\.\.kept, answered: true \};\n\s+keepStart\(chat\.id, kept\);\n\s+deps\.started\?\.\(starter\.id, chat\.id\);/, "said once its brief's post is taken");
  });
});

describe("the letters kept (archive.js)", () => {
  const dir = mkdtempSync(join(tmpdir(), "filament-thread-letters-"));
  after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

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
