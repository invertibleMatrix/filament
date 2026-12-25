// @ts-check
// The left bar's hover card and a folded project's marks (ui-polish, the owner's design of 12-01 and answers): a chat's
// row wears no tooltip on its parts — once the pointer rests on it, its card says what they said and more, from the chat
// as the bar has it (sidebar.js `cardOf`) —, and a folded project's head carries the marks of its chats that wait for
// you, then of those at work, three at most, then how many more. Its own file: the page's API binds the `fetch` of when
// it loads.
import { test } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { until } from "./helpers/wait.js";

/** Every element under `el` that wears the class, in order. @param {any} el @param {string} cls @returns {any[]} */
const all = (el, cls) => [...(el.classList?.contains(cls) ? [el] : []), ...[...(el.children || [])].flatMap((k) => all(k, cls))];
/** Every element under `el`, itself first. @param {any} el @returns {any[]} */
const every = (el) => [el, ...[...(el.children || [])].flatMap(every)];
/** A chat's row in the list. @param {any} host @param {string} chain */
const rowOf = (host, chain) => all(host, "sess-row").find((r) => r.getAttribute("data-chain") === chain) || null;

/**
 * The left bar on a stubbed page, Now folded so every chat stays in its project, read from these chats and runs — a
 * run's events from `events`, the Library's accounts from `limits` — and handed to `check`; the page as it was after.
 * @param {{ sessions: any[], runs?: any[], events?: (url: string) => any[], limits?: any }} o
 * @param {(host: any, sb: any) => Promise<void>} check
 */
async function onBar(o, check) {
  const doc = stubDocument();
  const g = /** @type {any} */ (globalThis);
  const had = { EventSource: g.EventSource, fetch: g.fetch, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener, localStorage: g.localStorage };
  const d = /** @type {any} */ (document);
  d.addEventListener = () => {};
  d.removeEventListener = () => {};
  d.visibilityState = "visible";
  Object.assign(g.window, { setTimeout, clearTimeout, setInterval, clearInterval });
  g.EventSource = class {
    constructor() {
      this.onmessage = null;
    }
    addEventListener() {}
    close() {}
  };
  g.addEventListener = () => {};
  g.removeEventListener = () => {};
  g.localStorage = { getItem: (/** @type {string} */ k) => (k === "harness.sidebar.nowOpen" ? "0" : null), setItem() {}, removeItem() {} };
  g.fetch = async (/** @type {string} */ url) => {
    const u = String(url);
    if (/\/runs\/[^/]+\/events/.test(u)) return { ok: true, status: 200, json: async () => ({ events: o.events?.(u) || [] }) };
    if (u.includes("/runs?")) return { ok: true, status: 200, json: async () => ({ runs: o.runs || [] }) };
    return { ok: true, status: 200, json: async () => ({ sessions: o.sessions, projects: [{ id: "p1", name: "/x" }], runs: [], subagents: [] }) };
  };
  try {
    const { createSidebar } = await import("../src/ui/harness/sidebar.js");
    const host = document.createElement("div");
    // On the page, as the bar is: a card shows only for a row that stands there.
    document.body.append(host);
    const sb = createSidebar(/** @type {any} */ (host), {
      onNew() {}, onSettings() {}, onHide() {}, onSelectChat() {}, onOpen() {}, onChanged() {},
      limits: o.limits || { rows: () => [], listen: () => () => {} },
    });
    await sb.load();
    await sb.loadRuns();
    await check(host, sb);
  } finally {
    for (const [k, v] of Object.entries(had)) {
      if (v === undefined) delete g[k];
      else g[k] = v;
    }
    delete d.visibilityState;
    doc.restore();
  }
}

/** The pointer rests on a row: its card, once shown. @param {any} row @param {string} what */
async function cardOver(row, what) {
  const matches = row.matches.bind(row);
  row.matches = (/** @type {string} */ sel) => (sel === ":hover" ? true : matches(sel));
  row.dispatch("pointerover", { target: row.children[1], buttons: 0 });
  return until(() => document.querySelector(".chat-card"), what);
}

// (fails before: yes — a folded project's head wore one orange dot or a spinner, and each part of a row its own tooltip)
test("a folded project's head shows the marks of its chats that wait, then work, three at most; a row's card says its chat", async () => {
  const t = Date.now();
  const at = new Date(t - 5 * 60_000).toISOString();
  const chat = (/** @type {string} */ id, /** @type {any} */ over = {}) => ({ id, title: `Chat ${id}`, when: at, lastAt: t - 5 * 60_000, project: "p1", cwd: "/x", ...over });
  const sessions = [
    chat("c1", { turns: 46, state: "Polished the left bar." }),
    chat("c2", { ranOn: { model: "gpt-5.5" } }),
    chat("c3", { ranOn: { model: "glm-5.3" } }),
    chat("c4", { ranOn: { model: "grok-5" } }),
    chat("c5", { ranOn: { model: "gemini-3.1-pro" } }),
    chat("c6"),
  ];
  const run = (/** @type {string} */ id, /** @type {string} */ chain, /** @type {string} */ status, /** @type {any} */ meta = {}) =>
    ({ id, kind: "agent-turn", status, startedAt: t - 60_000, endedAt: null, events: 0, meta: { chain, ...meta } });
  const runs = [
    run("r1", "c1", "running", { model: "claude-opus-5-5", agentKey: "claude-code", upstream: "cc-work" }),
    run("r2", "c2", "paused"),
    run("r3", "c3", "running"),
    run("r4", "c4", "running"),
    run("r5", "c5", "paused"),
  ];
  // c2's turn asks you a question; the rest say nothing yet.
  const events = (/** @type {string} */ u) => (u.includes("/runs/r2/events") ? [{ n: 1, type: "ask", kind: "question", id: "a1", question: "Which file?", ts: t }] : []);
  // The Library's accounts: the one c1's turn spends, on a plan with its 5-hour window the fullest.
  const account = {
    upstream: "cc-work", agentName: "Claude Code", label: "Work",
    account: {
      identity: { kind: "account", label: "ada@northwind.dev", plan: "max", email: "ada@northwind.dev", organization: null, detail: null, billing: "plan" },
      signedOut: false, windows: [{ id: "5h", kind: "session", label: "5-hour", usedPercent: 64, state: "ok" }], fullest: "5h", spent: false,
    },
  };
  await onBar({ sessions, runs, events, limits: { rows: () => /** @type {any} */ ([account]), listen: () => () => {} } }, async (host, sb) => {
    const head = all(host, "sess-group")[0]?.children[0];
    const stack = all(head, "proj-stack")[0];
    assert.ok(stack, "its head carries the stack");
    const marks = all(stack, "mk").map((m) => [m.getAttribute("data-maker"), m.getAttribute("data-b"), m.classList.contains("run"), m.getAttribute("title")]);
    assert.deepEqual(marks, [["openai", "needs", false, null], ["google", "needs", false, null], ["anthropic", null, true, null]],
      "those that wait first, then those at work, as their rows wear them; the stack says it as a whole");
    assert.equal(all(stack, "proj-stack-more")[0]?.textContent, "+2", "how many more past three");
    assert.equal(stack.getAttribute("aria-label"), "2 chats in it wait for you · 3 working in it");
    assert.match(String(head.getAttribute("aria-label")), /, 2 chats in it wait for you · 3 working in it$/);

    // Its rows' parts wear no tooltip: the card says them. The Pin keeps its own, which the card gives way to.
    const row = rowOf(host, "c1");
    assert.ok(row, "c1's row drawn");
    const tipped = every(row).filter((el) => el.getAttribute?.("title")).map((el) => el.className);
    assert.deepEqual(tipped.filter((c) => !/\brow-act\b/.test(c)), [], `only its buttons have a tooltip: ${tipped.join(", ")}`);

    // The pointer rests on it: its card beside the bar.
    const card = await cardOver(row, "its card shown once the pointer rested");
    const text = (/** @type {string} */ cls) => all(card, cls).map((el) => String(el.textContent));
    assert.deepEqual(text("chc-name"), ["Chat c1"]);
    assert.match(text("chc-sub")[0], /^x · 5 min ago · 46 turns$/);
    assert.deepEqual(all(card, "chc-row").map((r) => r.children.map((/** @type {any} */ k) => String(k.textContent))), [
      ["Model", "Claude Opus 5.5 · Claude Code"],
      ["Account", "Work (Max) · 5h 64%"],
    ], "what its turn runs on and what runs it, the account it spends");
    assert.deepEqual(all(card, "chc-state").map((el) => [el.className, String(el.textContent)]), [["chc-state is-run", "Working"]]);
    assert.deepEqual(text("chc-last"), ["Polished the left bar."]);
    row.dispatch("pointerleave");
    assert.equal(document.querySelector(".chat-card"), null, "gone as the pointer leaves");

    // A chat that waits for you: its card says on what, in its mark's words as its tooltip said them, in the badge's tone.
    await until(() => {
      sb.paintAges();
      return /asks: Which file\?/.test(String(rowOf(host, "c2")?.textContent));
    }, "Now read what c2 waits on");
    const waits = rowOf(host, "c2");
    const other = await cardOver(waits, "the waiting chat's card");
    assert.deepEqual(all(other, "chc-state").map((el) => [el.className, String(el.textContent)]), [["chc-state is-needs", "Asks: Which file?"]]);
    waits.dispatch("pointerleave");
  });
});

// (fails before: yes — rt5's second read: a thread on another machine's second line said its lead's folder and "idle",
// and its card the lead's folder and nothing of its state there)
test("a thread on another machine: its second line and card say the branch its work comes back onto and its state there, naming that machine", async () => {
  const t = Date.now();
  const at = new Date(t - 5 * 60_000).toISOString();
  /** A stand-in on the Mac, in this state there. @param {string} id @param {string} state */
  const standIn = (id, state) => ({
    id, title: `Thread ${id}`, when: at, lastAt: t - 5 * 60_000, project: "p1", cwd: "/x",
    there: { machine: { id: "m-mac", name: "Mac" }, chat: `c-${id}`, branch: `thread/${id}`, state, why: null, came: false, back: null },
  });
  await onBar({ sessions: [standIn("asking", "asks"), standIn("resting", "rests")] }, async (host) => {
    /** A row's second line: its words, and whether it says so in Now's orange. @param {string} chain */
    const two = (chain) => {
      const el = all(rowOf(host, chain), "row-two")[0];
      return [String(el?.textContent), !!el?.classList.contains("needs")];
    };
    assert.deepEqual(two("asking"), ["thread/asking · asks you on Mac", true], "a question of it waits for you there");
    assert.deepEqual(two("resting"), ["thread/resting · finished on Mac", false]);
    assert.deepEqual(all(rowOf(host, "asking"), "row-on").map((el) => [el.getAttribute("aria-label"), String(el.textContent)]), [["on Mac", "Mac"]], "that machine at the end of its title's line");

    const row = rowOf(host, "asking");
    const card = await cardOver(row, "the stand-in's card");
    assert.deepEqual(all(card, "chc-row").map((r) => r.children.map((/** @type {any} */ k) => String(k.textContent))), [
      ["Where", "On Mac · it asks you there · its work comes back onto thread/asking"],
    ], "where it runs and the branch here, never its lead's folder");
    assert.deepEqual(all(card, "chc-state").map((el) => [el.className, String(el.textContent)]), [["chc-state is-needs", "Asks you on Mac"]]);
    row.dispatch("pointerleave");
  });
});
