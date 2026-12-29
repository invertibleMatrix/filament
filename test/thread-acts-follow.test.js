// @ts-check
// The row under a finished thread's answer that waits for you says what can be done with it as things stand: Send to
// main agent while Filament writes the session's turns, the client's name and Copy alone while another client writes
// them. Who writes them moves while the thread stands finished in its window, and the row follows within its second.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { agentRow } from "./helpers/side-view.js";
import { until } from "./helpers/wait.js";

const g = /** @type {any} */ (globalThis);
const realFetch = g.fetch;
const row = agentRow("sa_d1", { report: "The build passes." });
/** A failed thread, its status as the test sets it. */
const failedRow = agentRow("sa_failed", { status: "failed", error: "the connection was reset" });
const rows = { sa_d1: row, sa_failed: failedRow };
/** The failures the page told Filament you have seen. @type {string[]} */
const told = [];
g.fetch = async (/** @type {string} */ url, /** @type {any} */ init) => {
  if (init?.method === "POST" && String(url).endsWith("/seen")) told.push(String(url).replace(/^.*\/api/, ""));
  const one = Object.entries(rows).find(([id]) => String(url).split("?")[0].endsWith(`/subagents/${id}`));
  return one ? new Response(JSON.stringify({ subagent: one[1] }), { status: 200, headers: { "content-type": "application/json" } }) : new Promise(() => {});
};
const STUBS = {
  requestAnimationFrame: (/** @type {(t: number) => void} */ f) => setTimeout(() => f(0), 0),
  MutationObserver: class { observe() {} disconnect() {} },
  EventSource: class { close() {} },
  addEventListener: () => {},
};
/** @type {ReturnType<typeof stubDocument>} */
let doc;
/** @type {Record<string, any>} */
const had = {};
before(() => {
  doc = stubDocument();
  // The page's own timers (conversation/turn.js keeps one for good): real, holding no test process open.
  const loose = (/** @type {any} */ t) => (t.unref?.(), t);
  Object.assign(g.window, {
    setInterval: (/** @type {() => void} */ f, /** @type {number} */ ms) => loose(setInterval(f, ms)),
    clearInterval,
    setTimeout: (/** @type {() => void} */ f, /** @type {number} */ ms) => loose(setTimeout(f, ms)),
    clearTimeout,
  });
  for (const [k, v] of Object.entries(STUBS)) {
    had[k] = Object.prototype.hasOwnProperty.call(g, k) ? g[k] : undefined;
    g[k] = v;
  }
});
after(() => {
  doc.restore();
  for (const k of Object.keys(STUBS)) {
    if (had[k] === undefined) delete g[k];
    else g[k] = had[k];
  }
  g.fetch = realFetch;
});

// (fails before: yes — the owner's of 12-07: the head drew every fact on lines of its own, open, with no way to fold it)
test("a thread's head stands folded to one line until its chevron opens it, and one opened stays open drawn again", async () => {
  const { subagentConversation, guestConversation } = await import("../src/ui/harness/subagent-viewer.js");
  const main = { state: () => /** @type {const} */ ("idle"), outside: () => null, start: () => {}, write: () => {} };
  const draw = () => subagentConversation({ chainId: "c1", id: "sa_fold", toast: () => {}, main });
  const conv = draw();
  const head = /** @type {any} */ (conv.head);
  const fold = head.querySelector(".sav-fold");
  try {
    assert.equal(head.classList.contains("is-folded"), true, "folded at first");
    assert.deepEqual([fold.getAttribute("aria-expanded"), fold.getAttribute("aria-label")], ["false", "Show details"]);
    fold.click();
    assert.equal(head.classList.contains("is-folded"), false);
    assert.deepEqual([fold.getAttribute("aria-expanded"), fold.getAttribute("aria-label")], ["true", "Hide details"]);
  } finally {
    conv.close();
  }
  const again = draw();
  const other = subagentConversation({ chainId: "c1", id: "sa_other", toast: () => {}, main });
  const guest = guestConversation({ id: "run1:agent1", toast: () => {}, follow: /** @type {any} */ (() => ({ stop() {} })) });
  try {
    assert.equal(/** @type {any} */ (again.head).classList.contains("is-folded"), false, "the one opened, drawn again, stays open");
    assert.equal(/** @type {any} */ (other.head).classList.contains("is-folded"), true, "another stands folded");
    assert.equal(/** @type {any} */ (guest.head).classList.contains("is-folded"), true, "a coding agent's own agent too");
    /** @type {any} */ (again.head).querySelector(".sav-fold").click();
    assert.equal(/** @type {any} */ (again.head).classList.contains("is-folded"), true, "folded again");
  } finally {
    again.close();
    other.close();
    guest.close?.();
  }
});

// (fails before: yes — a failed thread's Retry was the Agents tab's alone: opened from Now in its tile beside the chat,
// as the owner's of 12-07 has it, it offered none, and Now's row for it never went)
test("a failed thread in a host that draws no strip of its own: Retry in its foot, its failure seen, a press asks it again", async () => {
  const { subagentConversation } = await import("../src/ui/harness/subagent-viewer.js");
  const { h } = await import("../src/ui/lib/dom.js");
  const main = { state: () => /** @type {const} */ ("idle"), outside: () => null, start: () => {}, write: () => {} };
  /** @type {string[]} */
  const asked = [];
  const conv = subagentConversation({ chainId: "c1", id: "sa_failed", toast: () => {}, main, again: async (id) => void asked.push(id) });
  try {
    const scroll = h("div", { class: "scroll" }, conv.body);
    doc.document.body.append(h("div", { class: "host" }, conv.head, scroll, conv.foot));
    conv.mount(scroll);
    const foot = /** @type {any} */ (conv.foot);
    const retry = () => foot.querySelectorAll(".sav-asks button").find((/** @type {any} */ b) => String(b.textContent) === "Retry");
    await until(() => retry(), "Retry in its foot");
    assert.match(String(foot.querySelector(".sav-asks .ask-what")?.textContent), /^It failed before it answered\.$/);
    assert.deepEqual(told, [`/sessions/${failedRow.chainId}/subagents/sa_failed/seen`], "told once, and Now's row for it goes");
    retry().click();
    await until(() => asked.length === 1, "asked again");
    assert.deepEqual(asked, ["sa_failed"]);
  } finally {
    conv.close();
  }
  // A host that draws its own strip (the Agents tab) hands no door: none in the foot.
  const own = subagentConversation({ chainId: "c1", id: "sa_failed", toast: () => {}, main });
  try {
    const scroll = h("div", { class: "scroll" }, own.body);
    doc.document.body.append(h("div", { class: "host" }, own.head, scroll, own.foot));
    own.mount(scroll);
    await until(() => /** @type {any} */ (own.head).querySelector(".sav-status")?.textContent?.startsWith("Failed"), "its state read");
    assert.equal(/** @type {any} */ (own.foot).querySelectorAll(".sav-asks button").length, 0);
  } finally {
    own.close();
  }
});

// (fails before: yes — the performance pass of 12-04 kept the thread's second's tick only while it ran: once it had
// finished, the row under its answer was drawn as it stood when the thread was opened, whoever wrote the turns since)
test("a finished thread's answer: its row follows who writes the session's turns while the thread stands open", async () => {
  const { subagentConversation } = await import("../src/ui/harness/subagent-viewer.js");
  const { h } = await import("../src/ui/lib/dom.js");
  /** @type {string | null} */
  let outside = null;
  const main = { state: () => /** @type {const} */ ("idle"), outside: () => outside, start: () => {}, write: () => {} };
  const conv = subagentConversation({ chainId: "c1", id: "sa_d1", toast: () => {}, main });
  try {
    const scroll = h("div", { class: "scroll" }, conv.body);
    doc.document.body.append(h("div", { class: "host" }, conv.head, scroll, conv.foot));
    conv.mount(scroll);
    const body = /** @type {any} */ (conv.body);
    const note = () => String(body.querySelector(".sav-acts-note")?.textContent ?? "");
    const sends = () => body.querySelectorAll("button").some((/** @type {any} */ b) => /Send to main agent/.test(String(b.textContent)));
    await until(() => sends(), "Send to main agent under the answer");
    outside = "Claude Code";
    await until(() => note() === "Claude Code writes this session's turns: copy the answer over to pass it on", "the row saying who writes the turns", { timeoutMs: 3000 });
    assert.equal(sends(), false, "no Send while another client writes them");
    outside = null;
    await until(() => sends(), "Send again once Filament writes them", { timeoutMs: 3000 });
  } finally {
    conv.close();
  }
});
