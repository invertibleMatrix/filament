// @ts-check
// A reply's reasoning on its way back to its provider: sent where the provider refuses a tool call without it (DeepSeek,
// Kimi), left out everywhere else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dryRunWith } from "../src/app/plan.js";
import { modelKeepsThinking, modelThinksUnasked, thinkingOnWire } from "../src/core/routing.js";
import { estimateBodyTokens } from "../src/core/tokens.js";
import { RULES, defaultsOf } from "../src/core/schema.js";

const use = (/** @type {string} */ id) => ({ type: "tool_use", id, name: "read", input: { path: `${id}.js` } });
const answer = (/** @type {string} */ id) => ({ role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "text" }] });
const think = (/** @type {string} */ words, signature = "") => ({ type: "thinking", thinking: words, ...(signature ? { signature } : {}) });

const cfgAt = (/** @type {string} */ baseUrl) => ({
  rules: defaultsOf(RULES),
  upstreams: [{ id: "u", name: "u", type: "openai-compatible", baseUrl, apiKey: "k", enabled: true }],
  routes: [{ match: "r-*", upstream: "u", upstreamModel: "{model}", enabled: true }],
});
const convo = [
  { role: "user", content: "go" },
  { role: "assistant", content: [think("First I look."), use("a")] }, answer("a"),
  { role: "assistant", content: [think("another model's", "sig"), use("b")] }, answer("b"),
  { role: "assistant", content: [{ type: "text", text: "Looked." }] },
  { role: "user", content: "again" },
];
const sentAt = (/** @type {string} */ baseUrl) => {
  const cfg = cfgAt(baseUrl);
  const p = /** @type {any} */ (dryRunWith(() => cfg, () => null, { body: { model: "r-1", max_tokens: 100, messages: convo }, format: "anthropic" }, cfg));
  assert.equal(p.ok, true, JSON.stringify(p).slice(0, 300));
  const messages = (p.shaped?.body ?? p.body).messages.filter((/** @type {any} */ m) => m.role === "assistant");
  return { cfg, reasoning: messages.map((/** @type {any} */ m) => m.reasoning_content) };
};

// (fails before: yes — every thinking block was dropped, and the second request of a turn with a tool call was refused:
// "reasoning_content is missing in assistant tool call message")
test("DeepSeek and Kimi are sent back the reasoning of their replies, a blank where it is gone; no other provider is", () => {
  for (const url of ["https://api.deepseek.com", "https://api.deepseek.com/v1", "https://api.moonshot.ai/v1", "https://api.kimi.com/coding/v1"]) {
    const { cfg, reasoning } = sentAt(url);
    assert.deepEqual(reasoning, ["First I look.", " ", undefined], url);
    assert.equal(thinkingOnWire(cfg, "r-1"), "unsigned");
    assert.ok(modelKeepsThinking(cfg, "r-1") && modelThinksUnasked(cfg, "r-1"), "kept in the chat's earlier turns, whose cached prompt holds it");
  }
  for (const url of ["https://api.z.ai/api/paas/v4", "https://openrouter.ai/api/v1", "http://127.0.0.1:9/v1"]) {
    const { cfg, reasoning } = sentAt(url);
    assert.deepEqual(reasoning, [undefined, undefined, undefined], url);
    assert.equal(thinkingOnWire(cfg, "r-1"), "none");
  }
  const weigh = (/** @type {any} */ thinking) => estimateBodyTokens({ messages: convo }, "conversation", null, { thinking });
  assert.ok(weigh("none") < weigh("unsigned") && weigh("unsigned") < weigh("all"), "the size of a request counts what is sent");
});
