// @ts-check
// A chat's readable copy (src/core/chat-export.js): from a turn's run events, from the archive's turns, and its cost.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chatCopy, costOf, picturesOf, runItems, wordsOf } from "../src/core/chat-export.js";
import { RUN_EVENT_TYPE_LIST } from "../src/services/runs.js";
import { COPY_EVENTS } from "../src/core/chat-export.js";
import { usageOf } from "../src/services/spend.js";

const items = (/** @type {any} */ e, /** @type {Record<string, any>} */ notes = {}) => runItems(e, (id) => notes[id] || null);
const PNG = { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } };

test("each run event a copy is made of is one the run log writes", () => {
  for (const t of COPY_EVENTS) assert.ok(RUN_EVENT_TYPE_LIST.includes(t), t);
});

test("a step is what the page's line says of it, and never its input or its result", () => {
  const [step] = items({ type: "tool-end", round: 2, id: "c1", name: "write", ok: false, ms: 24, preview: "KEY=secret", args: "a.txt", card: { kind: "write", title: "Write", subject: "a.txt" }, images: [{ ref: "p1", mediaType: "image/jpeg" }, { name: "gone" }] });
  assert.deepEqual(step, { type: "step", id: "c1", tool: "write", kind: "write", title: "Write", subject: "a.txt", ok: false, ms: 24, pictures: [{ ref: "p1", mediaType: "image/jpeg" }] });
});

test("a question is told open with its choices, then closed with how", () => {
  assert.deepEqual(items({ type: "ask", n: 9, kind: "question", question: "Which?", options: [{ label: "red" }, "blue"] }), [{ type: "question", id: "9", kind: "question", text: "Which?", options: ["red", "blue"], state: "open" }]);
  assert.deepEqual(items({ type: "ask-end", id: "a1", outcome: "answered", words: "red" }), [{ type: "question", id: "a1", state: "closed", outcome: "answered", words: "red" }]);
});

test("a note read is the person's own alone", () => {
  assert.deepEqual(items({ type: "steer-read", ids: ["m1", "m2"] }, { m1: { text: "bigger", images: [{ ref: "p2", mediaType: "image/png" }] } }), [{ type: "message", by: "person", id: "m1", note: true, text: "bigger", pictures: [{ ref: "p2", mediaType: "image/png" }] }]);
});

test("a chat's turns read in their order: the message, then words and steps", () => {
  const turns = [{ n: 3, requestIds: ["r1"], startedAt: 1, endedAt: 2, open: false, user: { content: [{ type: "text", text: "make it" }, PNG] }, tools: [{ id: "c1", name: "read", card: { kind: "read", title: "Read", subject: "a.js" }, isError: true }], work: [{ role: "assistant", content: [{ type: "text", text: "Looking." }, { type: "tool_use", id: "c1", name: "read", input: { path: "a.js" } }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "c1", content: "secret" }] }], final: { role: "assistant", content: "Done." } }];
  assert.deepEqual(chatCopy(turns, () => "p9"), [{ turn: 3, runs: ["r1"], at: 1, endedAt: 2, open: false, message: { by: "person", text: "make it", pictures: [{ ref: "p9", mediaType: "image/png" }] }, parts: [{ type: "message", by: "agent", text: "Looking." }, { type: "step", id: "c1", tool: "read", kind: "read", title: "Read", subject: "a.js", ok: false }, { type: "message", by: "agent", text: "Done." }] }]);
  const [cut] = chatCopy([{ n: 4, requestIds: ["r2"], startedAt: 5, open: true, failed: { cause: "invalid key", at: 6 }, user: { content: "again" } }], () => null);
  assert.deepEqual([cut.open, cut.failed, cut.parts], [true, "invalid key", []]);
  assert.equal(wordsOf("plain"), "plain");
  assert.deepEqual(picturesOf("plain"), []);
});

test("the cost is the ledger's whole, each model's part, and what had no price said apart", () => {
  const cost = costOf(usageOf({ meta: { spend: { usd: 0.5, listUsd: 1, requests: 3, listUnpricedRequests: 1, agents: { usd: 0.2, listUsd: 0.2, requests: 1 }, byModel: { m: { usd: 0.5, listUsd: 1, requests: 3, inputTokens: 10, listUnpricedRequests: 1 } } } } }));
  assert.deepEqual([cost.usd, cost.listUsd, cost.requests, cost.unpriced, cost.agents.usd], [0.5, 1, 3, 1, 0.2]);
  assert.deepEqual(cost.models.m, { usd: 0.5, listUsd: 1, requests: 3, unpriced: 1, input: 10, output: 0, cacheRead: 0, cacheWrite: 0 });
});
