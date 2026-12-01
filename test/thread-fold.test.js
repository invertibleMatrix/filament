// @ts-check
// A lead's threads in the left bar's lists (the owner's design of 11-30, "Left bar, limits and threads", screen 8;
// ui-threads' th-fold): under Projects, Pinned and the list by time, a chat whose agent started threads is one row while
// folded — its threads' marks, a badge on one that waits for you or failed, a ring round one at work, and how many —;
// opened by its chevron, each thread a step in joined by a line, a thread's threads a second step, never deeper, one
// further down saying "Thread of …"; the fold is kept per lead across reloads, and a folded thread whose state moves
// draws its lead's marks again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { until } from "./helpers/wait.js";
import { THREAD_STEPS, threadPlaces, threadsBelow, threadsFolded, threadsNested } from "../src/ui/harness/lib/labels.js";

const ids = (/** @type {any[]} */ rows) => rows.map((r) => r.id);
/** Every element under `el` that wears the class, in order. @param {any} el @param {string} cls @returns {any[]} */
const all = (el, cls) => [...(el.classList?.contains(cls) ? [el] : []), ...[...(el.children || [])].flatMap((k) => all(k, cls))];
/** A chat's row in the list. @param {any} host @param {string} chain */
const rowOf = (host, chain) => all(host, "sess-row").find((r) => r.getAttribute("data-chain") === chain) || null;

// (fails before: yes — labels.js had no threadPlaces nor threadsBelow: the bar recorded each thread's depth without
// limit, and only the indent stopped at three steps)
test("each thread stands a step under its lead, two at most; one further down is drawn at the second, said deeper", () => {
  const rows = [
    { id: "lead" },
    { id: "t1", threadOf: "lead" },
    { id: "t2", threadOf: "lead" },
    { id: "t2a", threadOf: "t2" },
    { id: "t2b", threadOf: "t2a" },
    { id: "t2c", threadOf: "t2b" },
    { id: "t3", threadOf: "lead" },
    { id: "apart", threadOf: "gone" },
  ];
  const { top, under } = threadsNested(rows);
  const at = threadPlaces(top, under);
  assert.equal(THREAD_STEPS, 2);
  assert.deepEqual([...at].map(([id, a]) => [id, a.lead, a.step, a.deep]), [
    ["t1", "lead", 1, false],
    ["t2", "lead", 1, false],
    ["t2a", "lead", 2, false],
    ["t2b", "lead", 2, true],
    ["t2c", "lead", 2, true],
    ["t3", "lead", 1, false],
  ]);
  assert.deepEqual([at.has("lead"), at.has("apart")], [false, false], "a lead, and a thread apart from its starter, stand in the list");
  assert.deepEqual(ids(threadsBelow("lead", under)), ["t1", "t2", "t2a", "t2b", "t2c", "t3"], "the rows its fold hides, each before its own");
  assert.deepEqual(ids(threadsBelow("t1", under)), []);
});

// (fails before: yes — labels.js had no threadsFolded: no lead's row marked its threads)
test("a folded lead marks three of its threads at most — those that wait for you, then failed, then at work — and says them", () => {
  const m = (/** @type {"needs" | "err" | null} */ badge, /** @type {boolean} */ run, /** @type {string} */ id) => ({ badge, run, id });
  const marks = [m(null, false, "a"), m(null, true, "b"), m("err", false, "c"), m("needs", false, "d"), m(null, false, "e")];
  const { shown, said } = threadsFolded(marks, 3);
  assert.deepEqual(shown.map((x) => x.id), ["d", "c", "b"]);
  assert.equal(said, "5 threads · 1 waits for you · 1 failed · 1 working");
  const quiet = threadsFolded([m(null, false, "a"), m(null, false, "b")], 3);
  assert.deepEqual([quiet.shown.map((x) => x.id), quiet.said], [["a", "b"], "2 threads"], "quiet: each in the list's order");
  assert.equal(threadsFolded([m(null, false, "a")], 3).said, "1 thread");
});

// (fails before: yes — every thread was drawn under its lead, always open, a step further for each, and a thread's
// move drew its own row alone)
test("the bar folds a lead's threads into its row, marks them as they move, opens them two steps deep, and keeps the fold", async () => {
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
      /** @type {((e: { data: string }) => void) | null} */
      this.onmessage = null;
      feed = this;
    }
    addEventListener() {}
    close() {}
  };
  g.addEventListener = () => {};
  g.removeEventListener = () => {};
  /** What the page keeps across reloads. @type {Map<string, string>} */
  const kept = new Map();
  // Now folded: every chat stays in its project, so a turn that begins moves none.
  g.localStorage = { getItem: (/** @type {string} */ k) => (k === "harness.sidebar.nowOpen" ? "0" : kept.get(k) ?? null), setItem: (/** @type {string} */ k, /** @type {string} */ v) => void kept.set(k, String(v)), removeItem() {} };
  const ago = (/** @type {number} */ min) => new Date(Date.now() - min * 60_000).toISOString();
  const chat = (/** @type {string} */ id, /** @type {string} */ title, /** @type {number} */ min, /** @type {string | null} */ threadOf = null) => ({ id, title, when: ago(min), project: "p1", cwd: "/x", ...(threadOf ? { threadOf } : {}) });
  const sessions = [
    chat("lead", "Ship remote access v2", 1),
    chat("t1", "Owner gate on every path", 2, "lead"),
    chat("t2", "Pairing sheet UI", 3, "lead"),
    chat("t2a", "Pairing: icon set", 4, "t2"),
    chat("t2b", "Icon set: the tray's", 5, "t2a"),
    chat("t3", "Docs: remote access guide", 6, "lead"),
    chat("other", "Antigravity quota bars", 7),
  ];
  /** The chats read alone, each read's. @type {string[]} */
  const alone = [];
  g.fetch = async (/** @type {string} */ url) => {
    const named = /[?&]ids=([^&]*)/.exec(String(url));
    if (named) alone.push(decodeURIComponent(named[1]));
    const listed = named ? sessions.filter((s) => decodeURIComponent(named[1]).split(",").includes(s.id)) : [...sessions];
    return { ok: true, status: 200, json: async () => ({ sessions: listed, projects: [{ id: "p1", name: "/x" }], runs: [] }) };
  };
  const { state } = await import("../src/ui/harness/state.js");
  try {
    const { createSidebar } = await import("../src/ui/harness/sidebar.js");
    const cb = { onNew() {}, onSettings() {}, onHide() {}, onSelectChat() {}, onOpen() {}, onChanged() {} };
    // One thread waits for you, one failed.
    state.pausedChains.add("t2");
    state.erroredChains.add("t3");
    const host = document.createElement("div");
    const sb = createSidebar(/** @type {any} */ (host), cb);
    await sb.load();
    const lead = rowOf(host, "lead");
    assert.ok(lead && rowOf(host, "other"), `its project's chats drawn: ${String(host.textContent).slice(0, 300)}`);
    // Folded: the lead's row alone, its threads' marks and how many, its chevron in its age's place.
    assert.deepEqual(["t1", "t2", "t2a", "t2b", "t3"].filter((c) => rowOf(host, c)), [], "no thread has a row of its own");
    const stack = () => all(rowOf(host, "lead"), "row-stack")[0];
    const marks = () => all(stack(), "mk").map((m) => [m.getAttribute("data-b"), m.classList.contains("run")]);
    assert.deepEqual(marks(), [["needs", false], ["err", false], [null, false]], "the one that waits, the one that failed, then the first quiet one");
    assert.equal(all(stack(), "row-stack-n")[0]?.textContent, "5", "how many, its threads' threads among them");
    assert.equal(stack().getAttribute("aria-label"), "5 threads · 1 waits for you · 1 failed");
    assert.equal(all(lead, "sess-age").length, 0);
    assert.equal(all(rowOf(host, "other"), "row-fold").length, 0, "a chat with no threads has no chevron");
    const chevron = () => all(rowOf(host, "lead"), "row-fold")[0];
    assert.equal(chevron().getAttribute("aria-expanded"), "false");
    // A folded thread's turn begins: its lead's row marks it in its ring, drawn again where it stands.
    feed.onmessage({ data: JSON.stringify({ type: "turn", chainId: "t1", holder: { window: "w2", client: "opencode", label: "OpenCode" } }) });
    assert.equal(rowOf(host, "lead"), lead, "the row that stood");
    assert.deepEqual(marks(), [["needs", false], ["err", false], [null, true]]);
    assert.equal(stack().getAttribute("aria-label"), "5 threads · 1 waits for you · 1 failed · 1 working");
    feed.onmessage({ data: JSON.stringify({ type: "turn", chainId: "t1", holder: null }) });
    assert.deepEqual(marks(), [["needs", false], ["err", false], [null, false]], "its turn ended: quiet again");
    // The chat whose turn ended is read again a moment later, and drawn: the fold stands as it was.
    await until(() => alone.includes("t1"), "the thread read again");
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual([rowOf(host, "t1"), marks()], [null, [["needs", false], ["err", false], [null, false]]]);
    // Opened: each thread a step in, a thread's threads a second, and one further down at the second too, said whose.
    chevron().dispatch("click");
    const open = rowOf(host, "lead");
    assert.equal(chevron().getAttribute("aria-expanded"), "true");
    assert.equal(all(open, "row-stack").length, 0, "open, its threads speak for themselves");
    const steps = all(host, "row-threads");
    assert.deepEqual(steps.map((w) => [w.getAttribute("data-key"), w.classList.contains("is-step2")]), [["threads:lead", false], ["threads:t2", true]], "two steps, never a third");
    const rowsIn = (/** @type {any} */ w) => [...w.children].filter((k) => k.classList.contains("sess-row")).map((k) => k.getAttribute("data-chain"));
    assert.deepEqual(rowsIn(steps[0]), ["t1", "t2", "t3"]);
    assert.deepEqual(rowsIn(steps[1]), ["t2a", "t2b"]);
    assert.deepEqual([...steps[0].children].map((k) => k.getAttribute("data-key")), ["chat:t1", "chat:t2", "threads:t2", "chat:t3"], "a thread's threads after it");
    const byline = (/** @type {string} */ c) => all(rowOf(host, c), "row-thread")[0]?.textContent || "";
    assert.deepEqual(["t1", "t2", "t2a"].map(byline), ["", "", ""], "a step in says nothing more");
    assert.equal(byline("t2b"), "Thread of Pairing: icon set", "drawn shallower than it stands: whose");
    assert.ok(all(rowOf(host, "t1"), "sess-age").length, "a thread's row says its age");
    assert.deepEqual(JSON.parse(kept.get("harness.sidebar.leadsOpen") || "[]"), ["lead"]);
    // A reload opens it as it was left; folded again, it stays folded.
    const again = document.createElement("div");
    const sb2 = createSidebar(/** @type {any} */ (again), cb);
    await sb2.load();
    assert.ok(rowOf(again, "t1") && rowOf(again, "t2b"), "open after a reload");
    all(rowOf(again, "lead"), "row-fold")[0].dispatch("click");
    assert.equal(rowOf(again, "t1"), null);
    assert.deepEqual(JSON.parse(kept.get("harness.sidebar.leadsOpen") || "[]"), []);
    // (fails before: yes — only the chevron folded; the owner's answer of 12-02: → and ← on a lead's row, as a tree's)
    // → opens a folded lead's threads, ← folds them; each the other way, or with a modifier, or on a chat with none, does
    // nothing, and keeps nothing.
    const key = (/** @type {string} */ chain, /** @type {string} */ k, ev = {}) => rowOf(again, chain).dispatch("keydown", { key: k, ...ev });
    key("lead", "ArrowLeft");
    assert.equal(rowOf(again, "t1"), null, "← on a folded lead: still folded");
    key("lead", "ArrowRight", { shiftKey: true });
    assert.equal(rowOf(again, "t1"), null, "with a modifier: the key is another's");
    key("lead", "ArrowRight");
    assert.ok(rowOf(again, "t1") && rowOf(again, "t2b"), "→ opens it");
    assert.deepEqual(JSON.parse(kept.get("harness.sidebar.leadsOpen") || "[]"), ["lead"], "kept as the chevron's");
    key("lead", "ArrowRight");
    assert.ok(rowOf(again, "t1"), "→ on an open lead: still open");
    key("t1", "ArrowLeft");
    assert.ok(rowOf(again, "t1"), "← on a thread's row folds nothing");
    key("lead", "ArrowLeft");
    assert.equal(rowOf(again, "t1"), null, "← folds it");
    key("other", "ArrowRight");
    assert.deepEqual(JSON.parse(kept.get("harness.sidebar.leadsOpen") || "[]"), [], "a chat with no threads keeps nothing");
  } finally {
    state.pausedChains.delete("t2");
    state.erroredChains.delete("t3");
    for (const [k, v] of Object.entries(had)) {
      if (v === undefined) delete g[k];
      else g[k] = v;
    }
    doc.restore();
  }
});
