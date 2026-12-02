// @ts-check
// Filament's try again at a woken turn that failed, on the page (app/sessions/wake.js `ended`; the follow-up of GitHub
// issue #13): while Filament waits to try it — a minute, or until a limit's reset —, the chat's rows say when, in the
// page's own time words: its row under Needs you for the failure while unread, its row under Projects read or not. The
// server says it on the `turns` topic (`wake-again`) and in the holders read (`wakesAgain`); the page keeps it in
// `state.wakesAgain`, tells the open chat's status at each move, and clears it at once as its own Don't try again
// lands. The left bar is drawn here on the stub document, the feed and the admin API stood in — its own file: the
// page's API binds the `fetch` of when it loads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { until } from "./helpers/wait.js";
import { wakeAgainFact, wakeAgainTitle } from "../src/ui/harness/lib/come-back.js";
import { messageTimeLabel } from "../src/ui/harness/lib/labels.js";
import { nowRows } from "../src/ui/harness/lib/now.js";

const NOW = new Date(new Date().setHours(14, 0, 0, 0)).getTime();
/** An hour and forty minutes on: a plan's reset. */
const RESET = NOW + 100 * 60_000;
const CLOCK = messageTimeLabel(RESET, new Date(NOW));

// (fails before: yes — nothing said when Filament tries a failed woken turn again)
test("its words: in a minute for the short wait, else at its time as a come-back says one, now once it came; its title says what a message does", () => {
  assert.equal(wakeAgainFact({ at: NOW + 60_000 }, NOW), "tries again in a minute");
  assert.equal(wakeAgainFact({ at: NOW + 90_000 }, NOW), "tries again in a minute", "the first wait, as it is said a moment after it began");
  assert.equal(wakeAgainFact({ at: NOW + 5 * 60_000 }, NOW), `tries again at ${messageTimeLabel(NOW + 5 * 60_000, new Date(NOW))}`);
  assert.equal(wakeAgainFact({ at: RESET }, NOW), `tries again at ${CLOCK}`);
  const morning = new Date(NOW);
  morning.setDate(morning.getDate() + 1);
  morning.setHours(5, 1, 0, 0);
  assert.equal(wakeAgainFact({ at: morning.getTime() }, NOW), `tries again at ${messageTimeLabel(morning.getTime(), new Date(NOW))} tomorrow`, "a weekly limit's reset, the next day");
  assert.equal(wakeAgainFact({ at: NOW }, NOW), "tries again now");
  assert.equal(wakeAgainTitle({ at: RESET }, NOW), `Filament tries again at ${CLOCK}, with what the failed turn carried. A message of yours carries it now.`);
});

// (fails before: yes — Now's row for the failure said only the failure, though Filament would try the chat again)
test("Now: the failure's row under Needs you says when, while unread; read, the chat leaves Now; at work for something else, its row says it too", () => {
  const run = { id: "r-w1", kind: "agent-turn", status: "error", startedAt: NOW - 120_000, endedAt: NOW - 60_000, summary: { error: "usage limit reached" }, meta: { chain: "w1", model: "m-1" } };
  const o = {
    runs: [run], folds: new Map(), threads: new Map(), holders: new Map(), now: NOW,
    wakesAgain: new Map([["w1", { at: RESET }]]),
    chats: (/** @type {string} */ c) => ({ title: `chat ${c}`, project: "p", when: NOW - 60_000, unread: false }),
  };
  const unread = nowRows({ ...o, unread: new Set(["w1"]) });
  assert.deepEqual(unread.needs.filter((r) => r.chain === "w1").map((r) => [r.tone, r.fact]), [["error", `failed: usage limit reached · tries again at ${CLOCK}`]]);
  assert.deepEqual(unread.works.filter((r) => r.chain === "w1"), [], "nothing of it at work: not under Working");
  const read = nowRows({ ...o, unread: new Set() });
  assert.deepEqual([read.needs, read.works, read.done].map((g) => g.filter((r) => r.chain === "w1").length), [0, 0, 0], "read, it leaves Now as any failure does");
  const cmd = { id: "bg_1", command: "npm test", startedAt: NOW - 8 * 60_000, cwd: "C:\\work", agent: null, line: "", logPath: null };
  const busy = nowRows({ ...o, unread: new Set(), commands: new Map([["w1", [cmd]]]) });
  assert.equal(busy.works.find((r) => r.chain === "w1")?.fact, `1 command running: npm test · tries again at ${CLOCK}`);
  const none = nowRows({ ...o, unread: new Set(["w1"]), wakesAgain: new Map() });
  assert.equal(none.needs.find((r) => r.chain === "w1")?.fact, "failed: usage limit reached", "no try waits: the failure alone");
});

/** Every element under `el` that wears the class, in order. @param {any} el @param {string} cls @returns {any[]} */
const all = (el, cls) => [...(el.classList?.contains(cls) ? [el] : []), ...[...(el.children || [])].flatMap((k) => all(k, cls))];
/** A chat's row in the list. @param {any} host @param {string} chain */
const rowOf = (host, chain) => all(host, "sess-row").find((r) => r.getAttribute("data-chain") === chain) || null;

// (fails before: yes — the chat's row under Projects said "failed" alone, read or not, while Filament waited to try it)
test("the left bar: a chat's row under Projects says when Filament tries its failed turn again, from the feed and the holders read; its card says what a message does", async () => {
  const doc = stubDocument();
  const g = /** @type {any} */ (globalThis);
  const had = { EventSource: g.EventSource, fetch: g.fetch, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener, localStorage: g.localStorage };
  const d = /** @type {any} */ (document);
  d.addEventListener = () => {};
  d.removeEventListener = () => {};
  d.visibilityState = "visible";
  Object.assign(g.window, { setTimeout, clearTimeout, setInterval, clearInterval });
  /** @type {any} */
  let feed = null;
  g.EventSource = class {
    constructor() {
      /** @type {((e: { data: string }) => void) | null} */
      this.onmessage = null;
      feed = this;
    }
    addEventListener() {}
    close() {}
  };
  g.addEventListener = () => {};
  g.removeEventListener = () => {};
  // Now folded: the chat stays in its project, its row there.
  g.localStorage = { getItem: (/** @type {string} */ k) => (k === "harness.sidebar.nowOpen" ? "0" : null), setItem() {}, removeItem() {} };
  const t = Date.now();
  const at = new Date(t - 5 * 60_000).toISOString();
  const sessions = [{ id: "c1", title: "Chat c1", when: at, lastAt: t - 5 * 60_000, project: "p1", cwd: "/x" }];
  const runs = [{ id: "r1", kind: "agent-turn", status: "error", startedAt: t - 60_000, endedAt: t - 30_000, events: 0, meta: { chain: "c1" } }];
  /** The holders reads on their way, each answered by the test. @type {((body: any) => void)[]} */
  const reads = [];
  g.fetch = async (/** @type {string} */ url) => {
    const u = String(url);
    if (u.includes("/sessions/holders")) {
      const body = await new Promise((r) => reads.push(r));
      return { ok: true, status: 200, json: async () => body };
    }
    if (/\/runs\/r\d\/events/.test(u)) return { ok: true, status: 200, json: async () => ({ events: [] }) };
    if (u.includes("/runs?")) return { ok: true, status: 200, json: async () => ({ runs }) };
    return { ok: true, status: 200, json: async () => ({ sessions, projects: [{ id: "p1", name: "/x" }], runs: [], subagents: [] }) };
  };
  /** @param {any} msg */
  const say = (msg) => feed.onmessage({ data: JSON.stringify(msg) });
  /** Each time the open chat's status was told to read the try again. */
  let told = 0;
  try {
    const { createSidebar } = await import("../src/ui/harness/sidebar.js");
    const host = document.createElement("div");
    document.body.append(host);
    const sb = /** @type {any} */ (createSidebar(/** @type {any} */ (host), { onNew() {}, onSettings() {}, onHide() {}, onSelectChat() {}, onOpen() {}, onChanged() {}, onComeBacks: () => void told++ }));
    await sb.load();
    await sb.loadRuns();
    /** The row's second line, once it reads as `want` says. @param {RegExp} want @param {string} what */
    const line = (want, what) => until(() => {
      const two = all(rowOf(host, "c1") || {}, "row-two")[0];
      return want.test(String(two?.textContent || "")) ? String(two.textContent) : null;
    }, what);
    await line(/(^|· )failed$/, "the failure on its row");

    // The feed says Filament tries it again in a minute: its row says so, and the open chat's status is told.
    // (fails before: yes — the status was told of come-backs alone, so the open chat's said nothing of the try)
    const toldBefore = told;
    say({ type: "wake-again", chainId: "c1", wakeAgain: { at: Date.now() + 60_000 } });
    await line(/(^|· )failed · tries again in a minute$/, "the try on its row");
    assert.equal(told, toldBefore + 1, "the status told of the try");
    // Its card, the pointer resting on the row: the failure, when, and what a message does.
    const row = rowOf(host, "c1");
    const matches = row.matches.bind(row);
    row.matches = (/** @type {string} */ sel) => (sel === ":hover" ? true : matches(sel));
    row.dispatch("pointerover", { target: row.children[1], buttons: 0 });
    const card = await until(() => document.querySelector(".chat-card"), "its card shown once the pointer rested");
    assert.deepEqual(all(card, "chc-state").map((el) => [el.className, String(el.textContent)]), [
      ["chc-state is-err", "The last run failed. Filament tries again in a minute, with what the failed turn carried. A message of yours carries it now."],
    ]);
    row.dispatch("pointerleave");

    // The try began: the feed says the wait over, and the row the failure alone — the status told again.
    say({ type: "wake-again", chainId: "c1", wakeAgain: null });
    await line(/(^|· )failed$/, "the try's start clears it");
    assert.equal(told, toldBefore + 2, "the status told of its end");

    // The feed dropped a word: the holders read sets it right — a plan's reset, by its time — and its end.
    const set = sb.loadHolders();
    reads.shift()?.({ holders: [], wakesAgain: [{ chainId: "c1", wakeAgain: { at: t + 100 * 60_000 } }] });
    await set;
    // Its time in the row's own words (`wakeAgainFact`, its wording pinned above): past midnight, "at 00:20 tomorrow".
    // (fails before: yes — read as a past moment's label, it lost "tomorrow" and failed every evening from 22:20)
    await line(new RegExp(`(^|· )failed · ${wakeAgainFact({ at: t + 100 * 60_000 }, t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), "the read's word");
    const cleared = sb.loadHolders();
    reads.shift()?.({ holders: [], wakesAgain: [] });
    await cleared;
    await line(/(^|· )failed$/, "the read's end");

    // A read asked before the feed's word, answered after it, keeps the feed's: it is older.
    const older = sb.loadHolders();
    say({ type: "wake-again", chainId: "c1", wakeAgain: { at: Date.now() + 60_000 } });
    reads.shift()?.({ holders: [], wakesAgain: [] });
    await older;
    await line(/(^|· )failed · tries again in a minute$/, "the feed's word stands");

    // The page's own Don't try again, its stop landed: the row says the failure alone at once, without the feed's word,
    // and that word, coming after, changes nothing more.
    // (fails before: yes — nothing but the feed and the holders read took the try off the rows)
    const toldStop = told;
    sb.wakeAgainSaid("c1", null);
    await line(/(^|· )failed$/, "the stop's own clearing");
    assert.equal(told, toldStop + 1, "the status told at once");
    say({ type: "wake-again", chainId: "c1", wakeAgain: null });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(told, toldStop + 1, "the feed's word after it moves nothing");
    await new Promise((r) => setTimeout(r, 50));
  } finally {
    for (const [k, v] of Object.entries(had)) {
      if (v === undefined) delete g[k];
      else g[k] = v;
    }
    delete d.visibilityState;
    doc.restore();
  }
});
