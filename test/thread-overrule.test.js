// @ts-check
// Overrule where a saved agent's answer to the main agent stands: in the agent's own thread, beside Copy. Its row in the
// chat is every sub-agent's and says no answer. Offered only for an answer the main agent has from its own call, and
// where the page's words can reach it.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { agentRow } from "./helpers/side-view.js";
import { until } from "./helpers/wait.js";

const g = /** @type {any} */ (globalThis);
const realFetch = g.fetch;
const PM = { tag: "pm", name: "PM" };
/** @param {Record<string, any>} [over] */
const answer = (over = {}) => ({ description: "Queue or fail?", prompt: "Should a fifth launch queue or fail?", by: "agent", status: "done", startedAt: 1_000, endedAt: 22_000, delivery: "tool", report: "**Fail it**, and name the `limit`.\n\nA queue hides what the wait costs.", ...over });
/** @param {string} id @param {any[]} exchanges @param {Record<string, any>} [over] */
const thread = (id, exchanges, over = {}) => agentRow(id, { card: PM, origin: "agent", exchanges, ...over });
/** @type {Record<string, any>} */
const rows = {
  sa_pm: thread("sa_pm", [answer(), answer({ prompt: "And a sixth?", delivery: "auto", report: "The same." })]),
  sa_others: thread("sa_others", [
    answer({ status: "failed", report: "half an answer", error: "HTTP 500" }),
    answer({ by: "owner", delivery: "held" }),
    answer({ by: "owner", delivery: "sent" }),
  ]),
  sa_worker: thread("sa_worker", [answer()], { asked: false, card: { tag: "builder", name: "Builder" } }),
};
g.fetch = async (/** @type {string} */ url) => {
  const id = Object.keys(rows).find((k) => String(url).split("?")[0].endsWith(`/subagents/${k}`));
  return id ? new Response(JSON.stringify({ subagent: rows[id] }), { status: 200, headers: { "content-type": "application/json" } }) : new Promise(() => {});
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

/**
 * A thread on the page: its answers' rows, as their words and their buttons.
 * @param {string} id @param {Partial<import("../src/ui/harness/subagent-viewer.js").MainDoor>} main
 */
async function opened(id, main) {
  const { subagentConversation } = await import("../src/ui/harness/subagent-viewer.js");
  const { h } = await import("../src/ui/lib/dom.js");
  const conv = subagentConversation({ chainId: "c1", id, toast: () => {}, main: { state: () => "idle", outside: () => null, start: () => {}, write: () => {}, ...main } });
  const scroll = h("div", { class: "scroll" }, conv.body);
  doc.document.body.append(h("div", { class: "host" }, conv.head, scroll, conv.foot));
  conv.mount(scroll);
  const acts = () => /** @type {any[]} */ (/** @type {any} */ (conv.body).querySelectorAll(".sav-acts"));
  await until(() => acts().length === rows[id].exchanges.length, "its exchanges drawn");
  const buttons = (/** @type {any} */ a) => a.querySelectorAll("button").map((/** @type {any} */ b) => String(b.textContent));
  return {
    acts,
    says: () => acts().map((a) => [String(a.querySelector(".sav-acts-note")?.textContent ?? ""), ...buttons(a)]),
    press: (/** @type {number} */ i, /** @type {string} */ label) => acts()[i].querySelectorAll("button").find((/** @type {any} */ b) => b.textContent === label).dispatch("click"),
    close: () => conv.close(),
  };
}

// (fails before: yes — an answer to the main agent offered Copy alone in its thread: Overrule stood on its card in the chat)
test("an answer a saved agent gave the main agent: Overrule hands on whose answer, to which question; overruled, it says with which words", async () => {
  /** @type {any[]} */
  const calls = [];
  /** @type {Map<string, { words: string }>} */
  const over = new Map();
  /** @type {string | null} */
  let outside = null;
  const t = await opened("sa_pm", { outside: () => outside, overrule: (o) => void calls.push(o), overruled: (id, x) => over.get(`${id}:${x}`) || null });
  try {
    assert.deepEqual(t.says(), [["It answered the main agent's call", "Overrule", "Copy"], ["It went to the main agent", "Overrule", "Copy"]]);
    t.press(0, "Overrule");
    t.press(1, "Overrule");
    assert.deepEqual(calls, [
      { agentId: "sa_pm", exchange: 0, name: "PM", question: "Should a fifth launch queue or fail?", answer: "Fail it, and name the limit." },
      { agentId: "sa_pm", exchange: 1, name: "PM", question: "And a sixth?", answer: "The same." },
    ]);
    over.set("sa_pm:0", { words: "no: queue it" });
    await until(() => t.says()[0][0] !== "It answered the main agent's call", "the words it was overruled with", { timeoutMs: 3000 });
    assert.deepEqual(t.says(), [["Overruled by you: “no: queue it”", "Overrule again", "Copy"], ["It went to the main agent", "Overrule", "Copy"]], "that answer alone");
    outside = "Claude Code";
    await until(() => !t.says()[0].includes("Overrule again"), "no Overrule while another client writes the turns", { timeoutMs: 3000 });
    assert.deepEqual(t.says(), [["Overruled by you: “no: queue it”", "Copy"], ["It went to the main agent", "Copy"]]);
  } finally {
    t.close();
  }
});

test("none under an answer that did not finish, one you asked for or sent on, a worker's, or on a page that takes no overrule", async () => {
  const overrule = () => {};
  for (const [id, main] of /** @type {[string, any][]} */ ([["sa_others", { overrule }], ["sa_worker", { overrule }], ["sa_pm", {}]])) {
    const t = await opened(id, main);
    try {
      assert.ok(!t.says().flat().some((w) => w.startsWith("Overrule")), `${id}: ${JSON.stringify(t.says())}`);
    } finally {
      t.close();
    }
  }
});
