// @ts-check
// Settings › Requests (the owner's of 12-26: what only the old console showed, in the app): each model call in words —
// whose it is, how it stands, who answered in whose place —, a turn one row with its calls under it, and the page over
// them: what runs on top, what comes in held back while the person reads further down, a narrowed list read from every
// request the server holds.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { briefOf } from "../src/services/records.js";
import { comparedOf, factsOf, requestRows, standingOf, triedOf, whoseOf } from "../src/ui/harness/lib/request-view.js";
import { stubDocument } from "./helpers/dom-stub.js";

const NOW = Date.parse("2026-12-26T12:00:00Z");
/** @param {string} id @param {number} ago  seconds @param {any} [o] */
const rec = (id, ago, o = {}) => ({ id, ts: new Date(NOW - ago * 1000).toISOString(), status: "ok", source: "client", api: "messages", format: "anthropic", ua: "claude-cli/2.1", model: "opus", upstream: "a", tokens: { input: 10, cacheRead: 90, cacheWrite: 0, output: 5 }, totalMs: 1200, ...o });

describe("a request in words", () => {
  test("whose it is: a chat's by the turn that began it, another program's by its own name, Filament's own", () => {
    const turn = rec("t", 9, { api: "session", ua: "Mozilla", memory: { chain: "c1" } });
    const by = new Map([["t", turn]]);
    assert.deepEqual(whoseOf(rec("x", 5, { ua: "node", agentOf: "t", source: "agent-tick" }), by), { whose: "chats", name: "", chain: "c1" });
    // Its turn is out of the list already: a call only a chat makes is a chat's still.
    assert.equal(whoseOf(rec("x", 5, { ua: "node", agentOf: "gone", source: "agent-tick" }), new Map()).whose, "chats");
    assert.deepEqual(whoseOf(rec("y", 5), new Map()), { whose: "programs", name: "Claude Code", chain: "" });
    assert.equal(whoseOf(rec("y", 5, { ua: "" }), new Map()).name, "A program that gave no name");
    assert.equal(whoseOf(rec("z", 5, { ua: "node", source: "memory", memory: { chain: "c1" } }), by).whose, "own");
    assert.equal(whoseOf(rec("z", 5, { ua: "node", source: "ping" }), by).whose, "own");
  });

  test("how it stands: sent, replying, quiet, what its turn does, done, stopped, and a failure in the agent's own kind", () => {
    const run = { status: "pending", phase: "pending" };
    assert.equal(standingOf(rec("a", 1, run)).word, "sent");
    assert.equal(standingOf(rec("a", 1, { ...run, phase: "streaming" })).word, "replying");
    assert.deepEqual([standingOf(rec("a", 1, { ...run, phase: "streaming", stalled: true, sinceOutputMs: 14200 }))].map((s) => [s.word, s.tone]), [["quiet 14.2 s", "wait"]]);
    assert.equal(standingOf(rec("a", 1, { ...run, phase: "streaming", now: { what: "tool", name: "shell" } })).word, "runs shell");
    assert.equal(standingOf(rec("a", 1)).tone, "ok");
    assert.equal(standingOf(rec("a", 1, { status: "aborted" })).tone, "quiet");
    assert.deepEqual([standingOf(rec("a", 1, { status: "error", httpStatus: 429, failure: { kind: "limit" } }))].map((s) => [s.word, s.tone]), [["limit reached", "bad"]]);
    const plain = standingOf(rec("a", 1, { status: "error", httpStatus: 500, error: '{"error":{"message":"overheated"}}' }));
    assert.deepEqual([plain.word, plain.title], ["failed 500", "overheated"]);
  });

  test("the providers tried before the one that answered, and why each was passed over", () => {
    const names = (/** @type {string} */ id) => ({ a: "Anthropic", b: "OpenRouter" })[id] || id;
    assert.equal(triedOf(rec("a", 1), names), null);
    assert.deepEqual(triedOf(rec("a", 1, { failover: { servedBy: "a", trail: [{ upstream: "b", status: 529 }, { upstream: "c", reason: "cooling down" }] } }), names), { steps: [{ name: "OpenRouter", why: "it was overloaded" }, { name: "c", why: "cooling down" }], by: "Anthropic" });
    assert.equal(triedOf(rec("a", 1, { failover: { servedBy: null, trail: [{ upstream: "b", status: 500 }] } }), names)?.by, null);
  });

  test("a turn is one row with its calls under it, priced by them, and stays where one of them is what was asked for", () => {
    const list = [
      rec("k2", 5, { ua: "node", agentOf: "t", source: "agent-tick", cost: 0.02, status: "error", httpStatus: 500, error: "lost" }),
      rec("k1", 8, { ua: "node", agentOf: "t", source: "agent-tick", cost: 0.04 }),
      rec("t", 9, { api: "session", source: "agent-loop", memory: { chain: "c1" }, tokens: {} }),
      rec("p", 20, { cost: 0, listCost: 0.5, billing: "plan" }),
    ];
    const titleOf = () => "Tidy the cave";
    const folded = requestRows(list, { titleOf });
    assert.deepEqual(folded.rows.map((r) => [r.id, r.who, r.calls, r.price]), [["t", "Tidy the cave", 2, "$0.06"], ["p", "Claude Code", 0, "$0.50 at list"]]);
    assert.deepEqual(requestRows(list, { open: new Set(["t"]) }).rows.map((r) => [r.id, r.depth]), [["t", 0], ["k2", 1], ["k1", 1], ["p", 0]]);
    assert.deepEqual(requestRows(list, { show: "failed" }).rows.map((r) => r.id), ["t"], "its failed call brings its turn");
    assert.deepEqual(requestRows(list, { whose: "programs" }).rows.map((r) => r.id), ["p"]);
    assert.deepEqual(requestRows(list, { text: "cave", titleOf }).rows.map((r) => r.id), ["t"]);
  });

  test("the details say what is known and nothing else, and what went out beside what came in", () => {
    const facts = factsOf(rec("a", 1, { cost: 0.03, listCost: 0.03, stopReason: "end_turn", ttftMs: 300 }), {});
    assert.deepEqual(facts.map((f) => f.k), ["Asked for", "Went to", "From", "Speaking", "When", "Took", "Read", "Wrote", "Cost", "Ended with", "Request"]);
    assert.match(facts.find((f) => f.k === "Took")?.v || "", /1\.2 s · first byte after 300 ms/);
    assert.match(factsOf(rec("a", 1, { status: "aborted", tokens: {}, textChars: 400, thinkingChars: 40 }), {}).find((f) => f.k === "Wrote")?.v || "", /about 100 tokens of text and 10 of thinking before it ended/);
    assert.deepEqual(comparedOf({ received: { model: "a", tools: 2, thinking: null }, sent: { model: "b", tools: 2, thinking: null } }), [{ label: "Model", got: "a", sent: "b", moved: true }, { label: "Tools", got: "2", sent: "2", moved: false }]);
  });
});

test("a list's request is sent in brief: what a row says, none of its changes, checks or chat's view", () => {
  const whole = { ...rec("a", 1, { memory: { chain: "c1", ids: [1, 2], composition: {} }, error: "x".repeat(9000), httpStatus: 500 }), changes: ["one"], priorChanges: ["two"], promptChecks: [{}], view: {}, clientIp: "127.0.0.1" };
  const brief = briefOf(whole);
  assert.deepEqual(Object.keys(brief).filter((k) => ["changes", "priorChanges", "promptChecks", "view", "clientIp"].includes(k)), []);
  assert.deepEqual([brief.memory, brief.error.length, brief.id, brief.model, brief.tokens], [{ chain: "c1", }, 400, "a", "opus", whole.tokens]);
});

describe("the page", () => {
  /** @param {any[]} list */
  async function page(list) {
    const { document: doc, restore } = stubDocument();
    const { renderRequests } = await import("../src/ui/harness/settings/requests.js");
    /** @type {string[]} */
    const asked = [];
    /** @type {(msg: any) => void} */
    let say = () => {};
    /** @type {() => void} */
    let tick = () => {};
    let unheard = 0;
    const live = { active: /** @type {any[]} */ ([]) };
    const body = /** @type {any} */ (doc.createElement("div"));
    doc.body.append(body);
    renderRequests(body, { chatTitle: () => "Tidy the cave" }, {
      api: /** @type {any} */ (async (/** @type {string} */ path) => {
        asked.push(path);
        return path === "/state" ? { config: { upstreams: [{ id: "a", name: "Anthropic" }] } } : path === "/live" ? live : { requests: list };
      }),
      listen: (fn) => ((say = fn), () => void unheard++),
      every: (fn) => ((tick = fn), () => {}),
      now: () => NOW,
    });
    await new Promise((r) => setImmediate(r));
    const ids = () => body.querySelectorAll(".rq-row").map((/** @type {any} */ r) => r.getAttribute("data-key"));
    return { body, asked, ids, live, say: async (/** @type {any} */ m) => (say(m), await new Promise((r) => setImmediate(r))), tick: async () => (tick(), await new Promise((r) => setImmediate(r))), unheard: () => unheard, done: restore };
  }

  test("what runs stands on top and moves down as it ends; one that comes in while the person reads further down waits, said", async () => {
    const p = await page([rec("b", 60), rec("a", 90, { status: "pending", phase: "streaming" })]);
    try {
      assert.deepEqual(p.ids(), ["a", "b"]);
      p.live.active = [{ id: "a", status: "pending", phase: "streaming", elapsedMs: 91000, liveOutTokens: 1200 }];
      await p.tick();
      assert.match(p.body.querySelector(".rq-row").textContent, /~1\.2k.*1 min 31 s.*replying/);
      await p.say({ type: "finish", record: rec("a", 90) });
      assert.deepEqual(p.ids(), ["b", "a"]);
      const scroller = p.body.querySelector(".rq-scroll");
      scroller.scrollTop = 400;
      await p.say({ type: "start", record: rec("n", 0, { status: "pending", phase: "pending" }) });
      assert.deepEqual(p.ids(), ["b", "a"], "what is being read stays where it is");
      const newer = p.body.querySelector(".rq-newer");
      assert.equal(newer.textContent, "1 new request");
      newer.click();
      assert.deepEqual(p.ids(), ["n", "b", "a"]);
    } finally {
      p.done();
    }
  });

  test("narrowed, it asks for every request the server holds; its stream coming back reads the list again; left, it listens no more", async () => {
    const p = await page(Array.from({ length: 200 }, (_, i) => rec(`r${i}`, i)));
    try {
      const first = p.asked.filter((x) => x.startsWith("/requests"));
      assert.deepEqual(first, ["/requests?scope=all&brief=1&limit=200"]);
      const search = p.body.querySelector(".rq-search");
      search.value = "r7";
      search.dispatch("input", { target: search });
      await new Promise((r) => setImmediate(r));
      assert.equal(p.asked.filter((x) => x.startsWith("/requests")).at(-1), "/requests?scope=all&brief=1&limit=2300");
      const reads = p.asked.length;
      await p.say({ type: "hello" });
      assert.equal(p.asked.length, reads, "the stream's first hello comes beside the page's own read");
      await p.say({ type: "hello" });
      assert.equal(p.asked.length, reads + 1);
      p.body.remove();
      await p.tick();
      assert.equal(p.unheard(), 1);
    } finally {
      p.done();
    }
  });
});
