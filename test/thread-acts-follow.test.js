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
g.fetch = async (/** @type {string} */ url) =>
  String(url).split("?")[0].endsWith("/subagents/sa_d1") ? new Response(JSON.stringify({ subagent: row }), { status: 200, headers: { "content-type": "application/json" } }) : new Promise(() => {});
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
