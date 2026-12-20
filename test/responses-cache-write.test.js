// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSseScanner } from "../src/adapters/providers/http.js";
import { usageFromResponses, usageFromOpenAI } from "../src/core/wire/usage.js";
import { createResponsesToChatStream, responseToChat, usageToResponses } from "../src/core/wire/responses.js";
import { createOpenaiToAnthropicStream, openaiToAnthropicResponse } from "../src/core/wire/translate.js";
import { estimateCost, priceCard, statedPricesOf } from "../src/core/pricing.js";
import { usageAndCost } from "../src/core/usage-cost.js";
import { foldTurnFacts } from "../src/core/turn-facts.js";
import { ticks, wireChat } from "./helpers/loop-wire.js";
import { usageOf } from "../src/services/spend.js";

const usage = {
  input_tokens: 12_000,
  input_tokens_details: {
    cached_tokens: 4000,
    cache_write_tokens: 7000,
    cache_write_tokens_details: { ttl_30m_tokens: 5000, ttl_12h_tokens: 2000 },
  },
  output_tokens: 45,
  output_tokens_details: { reasoning_tokens: 9 },
  total_tokens: 12_045,
};
const normalized = { input: 1000, cacheRead: 4000, cacheWrite: 7000, cacheWrite30m: 5000, cacheWrite12h: 2000, output: 45, thinking: 9 };
const response = { id: "resp_1", object: "response", status: "completed", model: "sample", output: [], usage };
const clientUsage = { input_tokens: 1000, output_tokens: 45, cache_read_input_tokens: 4000, cache_creation_input_tokens: 7000 };

test("a native Responses session keeps its measured cache counts, cost and lifetime across a read-only hit", () =>
  wireChat({
    model: "sample",
    configure(cfg) {
      Object.assign(cfg.upstreams[0], { type: "openai", wireApi: "responses" });
      Object.assign(cfg.upstreams[0].pricing.sample, { input: 2, output: 8, cacheRead: 0.25, cacheWrite: 3, cacheWrite12h: 7 });
    },
    translated: (_body, n) => ({ json: {
      ...response, id: "resp_" + n,
      output: [{ type: "message", id: "msg_" + n, role: "assistant", status: "completed", content: [{ type: "output_text", text: "OK", annotations: [] }] }],
      usage: n === 1 ? usage : { ...usage, input_tokens_details: { cached_tokens: 11000 } },
    } }),
  }, async chat => {
    await chat.send("Check the sample.");
    const tick = ticks(chat).at(-1);
    assert.equal(tick.listCost, 0.03236);
    assert.deepEqual([tick.tokens.input, tick.tokens.cacheRead, tick.tokens.cacheWrite, tick.tokens.cacheWrite12h], [1000, 4000, 7000, 2000]);
    const ledger = () => usageOf(chat.archive.getChain(chat.id));
    assert.equal(ledger().last.ttlMs, 43_200_000);
    await chat.send("Continue.");
    const u = ledger();
    assert.deepEqual([u.input, u.cacheRead, u.cacheWrite, u.cacheWrite30m, u.cacheWrite12h], [2000, 15000, 7000, 5000, 2000]);
    assert.equal(u.last.ttlMs, 43_200_000);
  }));

test("Responses writes are a share of input, with their lifetime split counted only once", () => {
  assert.deepEqual(usageFromResponses(usage), normalized);
  const record = usageAndCost({}, usageFromResponses({ ...usage, cost_in_usd_ticks: 150000000 }));
  assert.deepEqual(record.tokens, { ...normalized, cacheSeen: true });
  assert.equal(record.cost, 0.015);
  assert.equal(record.costSource, "provider");
  assert.deepEqual(usageFromResponses({ input_tokens: 60 }), { input: 60 });
  assert.deepEqual(usageFromResponses({ input_tokens: 60, input_tokens_details: { cache_write_tokens: 0 } }), { input: 60, cacheWrite: 0 });
  assert.deepEqual(usageFromResponses({ input_tokens: 60, input_tokens_details: { cache_write_tokens: 8 } }), { input: 52, cacheWrite: 8 });
  assert.deepEqual(usageFromResponses({ input_tokens: 60, input_tokens_details: { cache_write_tokens_details: { ttl_30m_tokens: 8, ttl_12h_tokens: 0 } } }),
    { input: 52, cacheWrite: 8, cacheWrite30m: 8, cacheWrite12h: 0 });
  assert.deepEqual(usageFromResponses({ input_tokens: 40, input_tokens_details: { cached_tokens: 30, cache_write_tokens: 20, cache_write_tokens_details: { ttl_12h_tokens: 22 } } }),
    { input: 0, cacheRead: 30, cacheWrite: 10, cacheWrite12h: 10 });
});

test("Responses JSON and streamed translations preserve reported writes through the native loop's two wire conversions", () => {
  const chat = responseToChat(response);
  assert.deepEqual(usageFromOpenAI(chat.usage), normalized);
  assert.deepEqual(usageToResponses(chat.usage), usage);
  assert.deepEqual(openaiToAnthropicResponse(chat).usage, clientUsage);
  const stream = "data: " + JSON.stringify({ type: "response.completed", response }) + "\n\n";
  const scanner = createSseScanner("responses");
  scanner.feed(stream);
  scanner.end();
  assert.deepEqual(scanner.state.usage, normalized);
  const toChat = createResponsesToChatStream({ model: "sample" });
  const frames = toChat.push(stream.slice(0, 61)) + toChat.push(stream.slice(61)) + toChat.end();
  assert.deepEqual(toChat.state.usage, normalized);
  const toMessages = createOpenaiToAnthropicStream({ model: "sample" });
  const sse = toMessages.push(frames) + toMessages.end();
  assert.deepEqual(toMessages.state.usage, normalized);
  const last = sse.split("\n").find(line => line.startsWith("data: ") && JSON.parse(line.slice(6)).type === "message_delta");
  assert.ok(last);
  assert.deepEqual(JSON.parse(last.slice(6)).usage, clientUsage);
});

test("only a stated twelve-hour rate overrides the selected write rate, including zero, long and speed tiers", () => {
  const standard = { input: 2, output: 8, cacheRead: 0.25, cacheWrite: 3, fastMultiplier: 2, flexMultiplier: 0.5 };
  const sample = { ...standard, cacheWrite12h: 7, longPrompt: { over: 11_999, input: 4, output: 16, cacheWrite: 5, cacheWrite12h: 9 } };
  const writesOnly = { writesOnly: true };
  assert.equal(estimateCost("sample", normalized, { sample: standard }, writesOnly), 0.021);
  assert.equal(estimateCost("sample", normalized, { sample }, writesOnly), 0.029);
  assert.equal(estimateCost("sample", normalized, { sample }, { ...writesOnly, oneRequest: true }), 0.043);
  assert.equal(estimateCost("sample", normalized, { sample }, { ...writesOnly, fast: true }), 0.058);
  assert.equal(estimateCost("sample", normalized, { sample }, { ...writesOnly, flex: true }), 0.0145);
  assert.equal(estimateCost("sample", normalized, { sample: { ...standard, cacheWrite12h: 0 } }, writesOnly), 0.015);
  assert.equal(estimateCost("sample", normalized, { sample }), 0.03236);
  assert.equal(priceCard("sample", { sample })?.cacheWrite12h, 7);
  assert.ok(statedPricesOf("sample", { sample }).includes("cacheWrite12h"));
});

test("turn and per-model totals keep cache lifetime splits without adding them to prompt length", () => {
  const rec = { status: "ok", model: "sample", upstream: "source", tokens: normalized, ts: new Date(0).toISOString(), totalMs: 12 };
  const first = foldTurnFacts(null, rec, { round: true });
  const second = foldTurnFacts(first, rec, { round: true });
  for (const t of [second.tokens, second.models[0]]) {
    assert.deepEqual([t.input, t.cacheRead, t.cacheWrite, t.cacheWrite30m, t.cacheWrite12h, t.cacheSeen], [2000, 8000, 14000, 10000, 4000, 24000]);
  }
  assert.equal(first.tokens.cacheWrite12h, 2000);
});
