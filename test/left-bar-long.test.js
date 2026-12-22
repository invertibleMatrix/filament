// @ts-check
// A long list in the left bar: every chat is listed, read a page at a time, and a project draws its newest rows with a
// line that shows older ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { until } from "./helpers/wait.js";

/** @param {any} el @param {string} cls @returns {any[]} */
const all = (el, cls) => [...(el.classList?.contains(cls) ? [el] : []), ...[...(el.children || [])].flatMap((k) => all(k, cls))];

// (fails before: yes — the newest 200 chats of all projects were read and no more: a pinned chat past them, and a
// project whose chats all were, showed nothing)
test("every chat past the newest 200 is listed: a pinned one, a quiet project's, and a long project's under Show older", async () => {
  const doc = stubDocument();
  const g = /** @type {any} */ (globalThis);
  const had = { EventSource: g.EventSource, fetch: g.fetch, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener, localStorage: g.localStorage };
  const d = /** @type {any} */ (document);
  d.addEventListener = () => {};
  d.removeEventListener = () => {};
  g.EventSource = class { addEventListener() {} close() {} };
  g.addEventListener = () => {};
  g.removeEventListener = () => {};
  g.localStorage = { getItem: (/** @type {string} */ k) => (k === "harness.sidebar.nowOpen" ? "0" : null), setItem() {}, removeItem() {} };
  const chat = (/** @type {string} */ id, /** @type {number} */ minutes, /** @type {any} */ over = {}) => {
    const at = Date.now() - minutes * 60_000;
    return { id, title: `Chat ${id}`, when: new Date(at).toISOString(), lastAt: at, project: "busy", cwd: `/busy/${id}`, ...over };
  };
  const sessions = [
    ...Array.from({ length: 430 }, (_, i) => chat(`b${i}`, i)),
    chat("quiet", 9_000, { project: "calm", cwd: "/calm" }),
    chat("kept", 9_100, { pinned: true }),
  ];
  /** @type {string[]} */
  const pages = [];
  /** @type {string[]} */
  const folders = [];
  g.fetch = async (/** @type {string} */ url) => {
    const u = new URL(String(url), "http://x");
    const q = u.searchParams;
    let listed = /** @type {any[]} */ ([]);
    if (u.pathname.endsWith("/memory/sessions") && !q.has("ids") && q.get("kind") !== "team") {
      const from = Number(q.get("offset")) || 0;
      pages.push(String(from));
      // A chat moves to the top between two pages.
      if (from === 200 && sessions[0].id === "b0") sessions.unshift(/** @type {any} */ (sessions.splice(3, 1)[0]));
      listed = sessions.slice(from, from + Number(q.get("limit")));
    }
    if (u.pathname.endsWith("/git/where")) folders.push(...q.getAll("cwd"));
    return { ok: true, status: 200, json: async () => ({ sessions: listed, projects: [{ id: "busy", name: "/busy", cwd: "/busy" }, { id: "calm", name: "/calm", cwd: "/calm" }], runs: [], places: {} }) };
  };
  try {
    const { createSidebar } = await import("../src/ui/harness/sidebar.js");
    const { state } = await import("../src/ui/harness/state.js");
    const host = document.createElement("div");
    const sb = createSidebar(/** @type {any} */ (host), { onNew() {}, onSettings() {}, onHide() {}, onSelectChat() {}, onOpen() {}, onChanged() {}, onAtWork() {} });
    const rows = () => all(host, "sess-row").map((r) => r.getAttribute("data-chain")).filter(Boolean);
    await sb.load();
    assert.ok(rows().includes("b0") && !rows().includes("quiet"), "the page starts on the newest chats alone");
    await until(() => rows().includes("quiet"), "the rest of the list");
    assert.equal(state.sessions?.length, 432);
    assert.equal(new Set((state.sessions || []).map((/** @type {any} */ s) => s.id)).size, 432, "each once");
    assert.ok(rows().includes("kept"), "the pinned chat stands");
    const busy = () => rows().filter((c) => c.startsWith("b")).length;
    assert.equal(busy(), 50);
    const older = () => all(host, "lb-older")[0];
    assert.equal(older().textContent, "Show older (380)");
    assert.equal(all(host, "lb-older").length, 1, "a short project says nothing of older chats");
    older().click();
    assert.equal(busy(), 100);
    assert.equal(older().textContent, "Show older (330)");
    await until(() => folders.includes("/busy/b99"), "where the chats just shown work");
    assert.ok(!folders.includes("/busy/b250"), "a chat not drawn has its folder left unread");
    // Read whole again, what was opened stays open.
    pages.length = 0;
    await sb.load();
    assert.deepEqual(pages, ["0", "200", "400"]);
    assert.equal(busy(), 100);
    // A search is one read.
    pages.length = 0;
    await sb.load("b1");
    assert.deepEqual(pages, ["0"]);
  } finally {
    Object.assign(g, had);
    doc.restore?.();
  }
});
