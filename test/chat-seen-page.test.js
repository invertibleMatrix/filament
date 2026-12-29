// @ts-check
// A chat's unread mark on the page: the left bar draws it as the feed says it (Filament marks it: app/chats-finished.js,
// test/chat-seen.test.js), and the page says with the chat it shows whether anyone has it in sight (lib/in-sight.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mockTimers } from "./helpers/clock.js";
import { stubDocument } from "./helpers/dom-stub.js";
import { until } from "./helpers/wait.js";
import { BACK_MS, createInSight } from "../src/ui/harness/lib/in-sight.js";

/** Every element under `el` that wears the class, in order. @param {any} el @param {string} cls @returns {any[]} */
const all = (el, cls) => [...(el.classList?.contains(cls) ? [el] : []), ...[...(el.children || [])].flatMap((k) => all(k, cls))];
/** A chat's row in the list. @param {any} host @param {string} chain */
const rowOf = (host, chain) => all(host, "sess-row").find((r) => r.getAttribute("data-chain") === chain) || null;

// (fails before: yes — the page marked a finished chat itself, so with no page open none was; and a mark set or taken
// anywhere else was drawn by the next read of the list alone)
test("a chat's unread mark is drawn as the feed says it: a finished thread stands as it is marked, and goes behind the finished line as it is seen, here or anywhere", async () => {
  const doc = stubDocument();
  const g = /** @type {any} */ (globalThis);
  const had = { EventSource: g.EventSource, fetch: g.fetch, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener, localStorage: g.localStorage };
  const d = /** @type {any} */ (document);
  d.addEventListener = () => {};
  d.removeEventListener = () => {};
  /** @type {any} */
  let feed = null;
  g.EventSource = class {
    constructor() {
      feed = this;
    }
    addEventListener() {}
    close() {}
  };
  g.addEventListener = () => {};
  g.removeEventListener = () => {};
  const kept = new Map([["harness.sidebar.leadsOpen", JSON.stringify(["lead"])]]);
  g.localStorage = { getItem: (/** @type {string} */ k) => (k === "harness.sidebar.nowOpen" ? "0" : kept.get(k) ?? null), setItem: (/** @type {string} */ k, /** @type {string} */ v) => void kept.set(k, String(v)), removeItem() {} };
  const chat = (/** @type {string} */ id, /** @type {string | null} */ threadOf = "lead") => ({ id, title: `Chat ${id}`, when: new Date(Date.now() - 60_000).toISOString(), project: "p1", cwd: "/x", ...(threadOf ? { threadOf } : {}) });
  const sessions = [chat("lead", null), chat("one"), chat("two"), chat("alone", null)];
  /** @type {string[]} */
  const wrote = [];
  /** The rows read again since the feed's words. */
  let read = 0;
  g.fetch = async (/** @type {string} */ url, /** @type {any} */ init = {}) => {
    if (init.method && init.method !== "GET") wrote.push(`${init.method} ${url}`);
    if (String(url).includes("ids=")) setImmediate(() => read++);
    return { ok: true, status: 200, json: async () => (String(url).includes("/sessions/holders") ? { holders: [] } : { sessions: [...sessions], projects: [{ id: "p1", name: "/x" }], runs: [] }) };
  };
  try {
    const { createSidebar } = await import("../src/ui/harness/sidebar.js");
    const host = document.createElement("div");
    const sb = createSidebar(/** @type {any} */ (host), { onNew() {}, onSettings() {}, onHide() {}, onSelectChat() {}, onOpen() {}, onChanged() {} });
    await sb.load();
    const drawn = () => (all(host, "row-threads").find((w) => w.getAttribute("data-key") === "threads:lead")?.children || []).map((/** @type {any} */ k) => k.getAttribute("data-key"));
    /** The server marks one and says so, or says so of one opened or left to go quiet. @param {string} id @param {boolean} unread */
    const marked = (id, unread) => {
      Object.assign(/** @type {any} */ (sessions.find((s) => s.id === id)), { unread });
      feed.onmessage({ data: JSON.stringify({ type: "settings", chainId: id, unread }) });
    };
    assert.deepEqual(drawn(), ["finished:lead"], "both finished and seen");
    marked("two", true);
    marked("alone", true);
    assert.deepEqual([drawn(), rowOf(host, "two").classList.contains("unr"), rowOf(host, "alone").classList.contains("unr")], [["chat:two", "finished:lead"], true, true], "at once, with no read");
    marked("two", false);
    marked("alone", false);
    assert.deepEqual([drawn(), rowOf(host, "alone").classList.contains("unr")], [["finished:lead"], false]);
    await sb.loadRuns();
    await until(() => read > 0, "their rows read again");
    assert.deepEqual([drawn(), wrote], [["finished:lead"], []], "the bar marks none itself");
  } finally {
    for (const [k, v] of Object.entries(had)) {
      if (v === undefined) delete g[k];
      else g[k] = v;
    }
    doc.restore();
  }
});

// (fails before: yes — nothing said it: a chat left open on a screen nobody sat at was read as seen, and a phone was told nothing)
test("the page says it is out of sight as it is hidden, and once nobody has touched it for a while; a touch, or shown again, takes it back", (t) => {
  mockTimers(t.mock.timers, { apis: ["setTimeout", "Date"], now: 1_000_000 });
  const target = new EventTarget();
  /** @type {any[]} */
  const said = [];
  const sight = createInSight({ awayMs: 60_000, target, onMove: () => said.push(sight.said()) });
  const here = (ms = BACK_MS) => ({ awayMs: ms });
  const gone = { hidden: true, awayMs: 0 };
  assert.deepEqual(sight.said(), here(0), "in sight as it opens");
  sight.outOfSight(true);
  sight.outOfSight(true);
  t.mock.timers.tick(200_000);
  sight.outOfSight(false);
  assert.deepEqual([sight.said(), said.splice(0)], [here(0), [gone]], "hidden, said once");
  t.mock.timers.tick(BACK_MS);
  assert.deepEqual(said.splice(0), [here()], "and back, said once it stays: the chat is passed on the way to another");
  sight.outOfSight(true, "screen");
  sight.outOfSight(true);
  sight.outOfSight(false, "screen");
  assert.deepEqual(said.splice(0), [gone], "Settings over it, then its window hidden: under one still");
  sight.outOfSight(false);
  sight.outOfSight(true, "guest");
  assert.deepEqual(said.splice(0), [gone], "another machine's chat over it at once: never in sight between");
  sight.outOfSight(false, "guest");
  t.mock.timers.tick(BACK_MS);
  t.mock.timers.tick(50_000 - BACK_MS);
  assert.deepEqual([said.splice(0), sight.said()], [[here()], here(50_000)], "how long ago the person was at it, for a stream that comes back");
  target.dispatchEvent(new Event("keydown"));
  t.mock.timers.tick(50_000);
  assert.deepEqual(said, [], "touched within the while");
  t.mock.timers.tick(10_000);
  assert.deepEqual(said.splice(0), [{ hidden: true, awayMs: 60_000 }], "left alone since that key");
  t.mock.timers.tick(500_000);
  target.dispatchEvent(new Event("pointermove"));
  t.mock.timers.tick(BACK_MS);
  assert.deepEqual(said.splice(0), [here()], "somebody is back");
  t.mock.timers.tick(60_000 - BACK_MS);
  assert.deepEqual(said, [{ hidden: true, awayMs: 60_000 }], "and left again");
});
