// @ts-check
// Inside a thread (core/threads.js; the owner's design of 12-01, "Left bar, limits and threads", screen 7): its header
// tags it Thread after its name and says the model it runs on and the plan window its account spends; its brief's card
// ends with how it asks, its branch and that it writes to its lead by letter; its box, while nothing runs, says the
// person's words come before the brief. A chat that is no thread says none of it (lib/thread-head.js, header.js,
// turn.js, composer.js, app.js `paintThreadHead`; the transcript names its lead's mode).
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stubDocument } from "./helpers/dom-stub.js";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { briefBlock } from "../src/core/threads.js";
import { transcriptTurns } from "../src/ui/harness/conversation/history.js";
import { briefRow } from "../src/ui/harness/conversation/turn.js";
import { createHeader } from "../src/ui/harness/header.js";
import { createComposer } from "../src/ui/harness/composer/composer.js";
import { THREAD_HINT, THREAD_LETTERS, THREAD_TAG, accountPillOf, threadAsksWords, threadHeadOf } from "../src/ui/harness/lib/thread-head.js";

const NOW = Date.UTC(2026, 11, 1, 12);
/** A coding agent's account on a plan, its 5-hour window the fullest, as the page keeps it. @param {any} [over] @returns {any} */
const account = (over = {}) => ({
  upstream: "codex", agent: "codex", type: "codex", agentName: "Codex", label: "Default",
  account: {
    identity: { kind: "account", label: "ada@northwind.dev", plan: "plus", email: "ada@northwind.dev", organization: null, detail: null, billing: "plan" },
    signedOut: false, identityAt: NOW,
    windows: [{ id: "5h", kind: "session", label: "5-hour", usedPercent: 22, resetsAt: null, windowMins: 300, status: null, at: NOW, source: "agent", state: "ok", pace: null }],
    fullest: "5h", spent: false, freeAt: null, extra: null, credits: null, resetCredits: null, reached: null, noWindows: null, at: NOW,
  },
  ...over,
});
/** A thread's inputs as app.js `paintThreadHead` reads them: on Codex, in Edit as its lead is, on its own branch. @param {any} [over] */
const inputs = (over = {}) => {
  const codex = account();
  return { from: { id: "lead" }, model: "gpt-5.5", agent: "codex", words: "GPT-5.5", effort: "high", account: codex, rows: [codex], mode: "edit", lead: "edit", branch: "thread/owner-gate", ...over };
};

describe("what a thread says of itself, as lib/thread-head.js words it", () => {
  // (fails before: yes — no lib/thread-head.js: a thread's header, brief and box said what any chat's say)
  test("a thread: its tag, its model with its effort, its account's fullest window, how it asks, its branch, its letters; a chat that is no thread, none", () => {
    const head = threadHeadOf(inputs());
    assert.equal(THREAD_TAG, "Thread");
    assert.equal(head?.maker.key, "openai", "its model's maker, for the pill's mark");
    assert.equal(head?.model, "GPT-5.5 · high");
    assert.deepEqual(head?.account, { name: "Codex", glance: "5h 22%", tone: "", share: 0.22, reads: "ok" });
    assert.deepEqual([head?.asks, head?.branch, head?.letters], ["Edit, same as its lead", "thread/owner-gate", "Writes to the lead by letter"]);
    assert.equal(THREAD_LETTERS, "Writes to the lead by letter");
    assert.equal(THREAD_HINT, "Write in this thread. What you write counts before the lead's brief.");
    assert.equal(threadHeadOf(inputs({ from: null })), null, "a chat that is no thread says none of it");
    assert.equal(threadHeadOf(inputs({ effort: null }))?.model, "GPT-5.5", "no effort set: the model alone");
    assert.equal(threadHeadOf(inputs({ account: null, rows: [] }))?.account, null, "a model no coding agent runs: no account's pill");
    assert.equal(threadHeadOf(inputs({ branch: "" }))?.branch, "", "git names no branch: none said");
  });

  // (fails before: yes — no words for a thread's mode beside its lead's)
  test("how it asks: 'same as its lead' only while its lead's mode in force is the same", () => {
    assert.equal(threadAsksWords("edit", "edit"), "Edit, same as its lead");
    assert.equal(threadAsksWords("ask", "edit"), "Ask", "the person changed one of the two: the thread's own alone");
    assert.equal(threadAsksWords("read-only", null), "Read-only", "its lead's not known (deleted): the thread's own alone");
    assert.equal(threadAsksWords("auto", "auto"), "Full access, same as its lead");
    assert.deepEqual([threadAsksWords(null, "edit"), threadAsksWords("sideways", "sideways")], ["", ""], "a mode not known says nothing");
  });

  // (fails before: yes — no account's pill for a thread)
  test("its account's pill: named by its agent where that agent has one account, by the account where it has more; none where nobody says who", () => {
    const own = account({ upstream: "cc", agent: "claude-code", type: "claude-code", agentName: "Claude Code", label: "Default" });
    const work = account({ upstream: "cc-work", agent: "claude-code", type: "claude-code", agentName: "Claude Code", label: "Work" });
    assert.equal(accountPillOf(own, [own, work])?.name, "Default", "two accounts of one agent: the account's own name");
    assert.equal(accountPillOf(own, [own, { ...work, off: true }])?.name, "Claude Code", "the other one off: the agent's");
    const spent = account({ account: { ...account().account, windows: [{ ...account().account.windows[0], usedPercent: 100, state: "spent" }] } });
    assert.deepEqual(accountPillOf(spent, [spent]), { name: "Codex", glance: "5h spent", tone: "error", share: 1, reads: "spent" });
    const nobody = account({ account: { ...account().account, identity: null } });
    const out = account({ account: { ...account().account, signedOut: true } });
    const none = account({ account: { ...account().account, identity: { ...account().account.identity, kind: "none" } } });
    assert.deepEqual([nobody, out, none, account({ account: null })].map((r) => accountPillOf(r, [r])), [null, null, null, null]);
    assert.equal(accountPillOf(null, []), null);
  });
});

describe("the page draws a thread's words, and a chat that is no thread's none", () => {
  /** @type {ReturnType<typeof stubDocument>} */
  let doc;
  beforeEach(() => { doc = stubDocument(); });
  afterEach(() => doc.restore());
  const noop = () => {};
  const header = () => /** @type {any} */ (createHeader({ onFork: noop, onReload: noop, onRenamed: noop, onArchived: noop, onToast: noop, getChat: () => null }));
  /** @param {any} el @param {string} sel */
  const texts = (el, sel) => Array.from(/** @type {any[]} */ (el.querySelectorAll(sel))).map((x) => x.textContent);
  /** @param {any} el */
  const hidden = (el) => el.classList.contains("hidden");

  // (fails before: yes — header.js had no setThreadHead: no tag, no pills, no brief's foot)
  test("the header: the tag after the chat's name, the model and account pills at its end, the brief's foot; all gone for a chat that is no thread", () => {
    const hd = header();
    const tag = hd.el.querySelector(".c-thread-tag");
    const crumb = Array.from(/** @type {any[]} */ (hd.el.querySelector(".c-crumb").children)).map((x) => String(x.getAttribute("class")).split(" ")[0]);
    assert.deepEqual(crumb.slice(2, 4), ["c-title-btn", "c-thread-tag"], "the tag right after the chat's name");
    const left = Array.from(/** @type {any[]} */ (hd.el.querySelector(".c-left").children)).map((x) => String(x.getAttribute("class")).split(" ")[0]);
    assert.deepEqual(left.slice(-2), ["c-thread", "c-run"], "the pills at the conversation's header's end, after the linked chats' chip");
    assert.deepEqual([hidden(tag), hidden(hd.el.querySelector(".c-run")), hidden(hd.briefFoot)], [true, true, true], "a chat that is no thread: none of it");

    hd.setThreadHead(threadHeadOf(inputs()));
    assert.equal(tag.textContent, "Thread");
    assert.deepEqual([hidden(tag), hidden(hd.el.querySelector(".c-run")), hidden(hd.briefFoot)], [false, false, false]);
    assert.deepEqual(texts(hd.el, ".c-run-pill .c-run-words"), ["GPT-5.5 · high", "Codex · 5h 22%"]);
    assert.equal(hd.el.querySelector(".c-run-pill .mk")?.getAttribute("data-maker"), "openai", "the model's maker's mark");
    assert.match(String(hd.el.querySelector(".c-run-gauge")?.innerHTML), /inst-arc/, "the account's gauge, filled to its window's share");
    assert.deepEqual(texts(hd.briefFoot, ".brief-fact"), ["Edit, same as its lead", "thread/owner-gate", "Writes to the lead by letter"]);

    hd.setThreadHead(threadHeadOf(inputs({ account: null, rows: [], branch: "", lead: "ask" })));
    assert.equal(hidden(hd.el.querySelectorAll(".c-run-pill")[1]), true, "no account's pill where none says who it runs as");
    assert.deepEqual(texts(hd.briefFoot, ".brief-fact"), ["Edit", "Writes to the lead by letter"], "no branch, and its lead's mode differs");

    hd.setThreadHead(threadHeadOf(inputs({ from: null })));
    assert.deepEqual([hidden(tag), hidden(hd.el.querySelector(".c-run")), hidden(hd.briefFoot)], [true, true, true]);
    assert.deepEqual([texts(hd.el, ".c-run-words"), texts(hd.briefFoot, ".brief-fact")], [[], []], "nothing left behind");
  });

  // (fails before: yes — the pills were words alone; the owner's answer of 12-02: a press opens the box's own control)
  test("a pill pressed opens the box's own control: the model picker, the Account instrument", () => {
    /** @type {string[]} */
    const pressed = [];
    const hd = /** @type {any} */ (createHeader({ onFork: noop, onReload: noop, onRenamed: noop, onArchived: noop, onToast: noop, getChat: () => null, onRunModel: () => pressed.push("model"), onRunAccount: () => pressed.push("account") }));
    hd.setThreadHead(threadHeadOf(inputs()));
    const [model, account] = Array.from(/** @type {any[]} */ (hd.el.querySelectorAll(".c-run-pill")));
    assert.deepEqual([model.tagName, account.tagName, model.getAttribute("type")], ["BUTTON", "BUTTON", "button"]);
    model.dispatch("click");
    account.dispatch("click");
    assert.deepEqual(pressed, ["model", "account"]);
    assert.match(model.title, /change the model$/);
    assert.match(account.title, /see or switch the account$/);
    const app = readFileSync(new URL("../src/ui/harness/app.js", import.meta.url), "utf8");
    assert.match(app, /onRunModel: \(\) => composer\.openModel\(\),\n\s+onRunAccount: \(\) => widgets\.show\("account"\),/, "the box's own: its picker, the plan notice's Details' instrument");
  });

  // (fails before: yes — the brief's card ended with its words)
  test("the brief's card ends with the thread's facts; the timeline gives every drawing of it the header's foot, the shown chat's row wearing it", () => {
    const hd = header();
    hd.setThreadHead(threadHeadOf(inputs()));
    const turn = { n: 1, turnId: 1, by: "thread", brief: { from: "lead" }, user: { role: "user", content: [briefBlock({ from: "lead", title: "Ship remote access v2", brief: "Put the owner gate on every path." })] }, final: { role: "assistant", content: [{ type: "text", text: "On it." }] } };
    const [t] = transcriptTurns({ turns: [turn] });
    const row = /** @type {any} */ (briefRow(t, { onCopy: noop, foot: hd.briefFoot }));
    const card = row.querySelector(".brief-card");
    assert.equal(card.lastElementChild, hd.briefFoot, "under the brief's words");
    assert.deepEqual(texts(card, ".brief-fact"), ["Edit, same as its lead", "thread/owner-gate", "Writes to the lead by letter"]);
    assert.equal(/** @type {any} */ (briefRow(t, { onCopy: noop })).querySelector(".brief-foot"), null, "none handed, none drawn");
    const tl = readFileSync(new URL("../src/ui/harness/conversation/timeline.js", import.meta.url), "utf8");
    assert.match(tl, /turn\.brief \? briefRow\(turn, \{ onCopy: [^\n]*, foot: cb\.briefFoot\?\.\(\) \?\? null \}\)/);
    assert.match(tl, /placeChildren\(inner, rows\);[^]{0,300}?letStripsGo\(\);\n\s+wearFoot\(\);/, "a row back from the shelf takes it again");
  });

  // (fails before: yes — a thread's box said "Ask for follow-up changes", as any chat's)
  test("the box: the thread's words while nothing runs, the running turn's while one does; a chat that is no thread's own", () => {
    const host = /** @type {any} */ (doc.document.createElement("div"));
    const c = /** @type {any} */ (createComposer(host, { onSend: () => true, onStop: noop, getChat: () => ({ chainId: "t1", turns: [{ n: 1 }] }) }));
    c.setThread(true);
    assert.equal(c.box.placeholder, THREAD_HINT);
    c.setLive(true, { kind: "loop" });
    assert.notEqual(c.box.placeholder, THREAD_HINT, "what a send does while a turn runs stays said");
    c.setLive(false, null, "done");
    assert.equal(c.box.placeholder, THREAD_HINT);
    c.setThread(false);
    assert.equal(c.box.placeholder, "Ask for follow-up changes");
  });

  // (fails before: yes — app.js painted a thread's chip alone)
  test("the app paints them with the linked chats, and again as the chat's settings, the accounts, the model and its place move", () => {
    const app = readFileSync(new URL("../src/ui/harness/app.js", import.meta.url), "utf8");
    assert.match(app, /headerModule\.setThreads\(threadsLinked\(chat\?\.chainId, chat\?\.threads, state\.sessions \|\| \[\]\)\);\n\s+paintThreadHead\(chat\);/);
    assert.match(app, /lead: chat\?\.threads\?\.from\?\.permissions \?\? null,/, "its lead's mode, as the transcript names it");
    assert.match(app, /mode: chat\?\.view\?\.settings\?\.effective\?\.loop\?\.permissions \?\? null,/);
    assert.match(app, /headerModule\.setThreadHead\(head\);\n\s+composer\.setThread\(!!head\);/);
    assert.match(app, /meterFollows\(chat\); paintThreadHead\(chat\);/, "the chat's settings moved: its mode, its effort");
    assert.match(app, /composer\.setAccounts\(state\.accounts\);\n\s+paintThreadHead\(chatOf\(state\.currentId\)\);/, "the accounts or the model moved");
    assert.match(app, /rail\.refreshInPlace\(\);\n\s+paintThreadHead\(chatOf\(state\.currentId\)\);/, "its place read: its branch");
    assert.match(app, /briefFoot: \(\) => headerModule\.briefFoot,/);
  });
});

describe("a thread's lead's mode in a running Filament", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  const root = mkdtempSync(join(tmpdir(), "filament-thread-head-"));
  before(async () => {
    up = await fakeUpstream(async () => anthropicReply("ON IT", { model: "brain-model" }));
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  // (fails before: yes — the transcript named a thread's lead by its id and title alone)
  test("the transcript names its lead's permission mode in force, as it stands at each read; its lead's own names none", async () => {
    const sessions = /** @type {any} */ (shim.app).sessions;
    const lead = sessions.create({ cwd: root, model: "agent/brain-model", title: "Ship remote access v2", preset: "plain", settings: { loop: { permissions: "ask" } } });
    const t = sessions.create({ cwd: root, model: "agent/brain-model", title: "Owner gate", preset: "plain", settings: { loop: { permissions: "ask" } }, thread: lead.id });
    const read = async (/** @type {string} */ id) => (await (await shim.api(`/api/sessions/${encodeURIComponent(id)}/transcript`)).json());
    assert.deepEqual((await read(t.id)).threads?.from, { id: lead.id, title: "Ship remote access v2", permissions: "ask" });
    const r = await shim.api(`/api/sessions/${encodeURIComponent(lead.id)}/settings`, { method: "PATCH", body: { patch: { loop: { permissions: "edit" } } }, headers: { "content-type": "application/json" } });
    assert.equal(r.status, 200);
    assert.equal((await read(t.id)).threads?.from?.permissions, "edit", "its lead's mode moved: the next read says so");
    assert.equal("permissions" in ((await read(lead.id)).threads?.from || {}), false, "the lead is no thread: no starter, no mode");
  });
});
