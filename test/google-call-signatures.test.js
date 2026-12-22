// @ts-check
// Gemini 3 and later refuse a tool step whose first call comes back without the thought signature it was given.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { sseToJson, jsonToSse } from "../src/core/wire/sse.js";
import { applyCallSignatures } from "../src/core/wire/tool-calls.js";
import { anthropicToOpenaiRequest, createOpenaiToAnthropicStream, openaiToAnthropicResponse } from "../src/core/wire/translate.js";
import { startApp } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";

const GOOGLE = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const signed = (/** @type {string} */ s) => ({ extra_content: { google: { thought_signature: s } } });
const call = (/** @type {string} */ id, more = {}) => ({ id, type: "function", function: { name: "read", arguments: '{"path":"a.txt"}' }, ...more });
const chunk = (/** @type {any} */ delta, finish_reason = /** @type {string | null} */ (null)) => `data: ${JSON.stringify({ id: "chatcmpl-1", model: "m", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;

test("a call keeps its signature through every reader and goes back with it", () => {
  // As Google streams them: each call whole, with no index, the first alone signed.
  const text = chunk({ role: "assistant", tool_calls: [call("c1", signed("S1"))] }) + chunk({ tool_calls: [call("c2")] }) + chunk({}, "tool_calls") + "data: [DONE]\n\n";
  const folded = sseToJson("openai", text);
  assert.deepEqual(folded.choices[0].message.tool_calls, [call("c1", signed("S1")), call("c2")]);
  const stream = createOpenaiToAnthropicStream({ model: "m" });
  const streamed = sseToJson("anthropic", stream.push(text) + stream.end()).content;
  const whole = openaiToAnthropicResponse(folded, { model: "m" });
  const want = [{ type: "tool_use", id: "c1", name: "read", input: { path: "a.txt" }, ...signed("S1") }, { type: "tool_use", id: "c2", name: "read", input: { path: "a.txt" } }];
  assert.deepEqual(streamed, want);
  assert.deepEqual(whole.content, want);
  assert.deepEqual(sseToJson("anthropic", jsonToSse("anthropic", whole)).content, want);
  const { body } = anthropicToOpenaiRequest({ model: "m", max_tokens: 1, messages: [{ role: "assistant", content: want }] });
  assert.deepEqual(body.messages[0].tool_calls, [call("c1", signed("S1")), call("c2")]);
});

test("Google gets a signature on each step's first call, its placeholder where none was given; no other model gets any", () => {
  const step = (/** @type {any[]} */ ...tool_calls) => ({ role: "assistant", content: null, tool_calls });
  /** @param {string} url @param {string} model */
  const sent = (url, model) => {
    const body = { messages: [{ role: "user", content: "go" }, step(call("c1", signed("S1")), call("c2")), step(call("c3"), call("c4"))] };
    const kept = structuredClone(body), changes = /** @type {string[]} */ ([]), given = { ...body };
    applyCallSignatures(given, "openai", url, model, changes);
    assert.deepEqual(body, kept);
    return { calls: given.messages.slice(1).flatMap((m) => /** @type {any} */ (m).tool_calls.map((/** @type {any} */ c) => c.extra_content?.google.thought_signature)), changes, same: given.messages === body.messages };
  };
  const filled = ["S1", undefined, "skip_thought_signature_validator", undefined];
  for (const model of ["gemini-3-pro-preview", "models/gemini-3.6-flash", "gemini-4-pro", "gemini-flash-latest", "gemini-12-pro"]) assert.deepEqual(sent(GOOGLE, model).calls, filled, model);
  assert.equal(sent(GOOGLE, "gemini-4-pro").changes.length, 1);
  assert.deepEqual(sent("https://us-central1-aiplatform.googleapis.com/v1/projects/p/locations/l/endpoints/openapi", "google/gemini-3-pro").calls, filled);
  for (const model of ["gemini-2.5-pro", "gemini-2.5-flash-lite", "gemma-4"]) assert.equal(sent(GOOGLE, model).same, true, model);
  assert.deepEqual(sent("https://aiplatform.us.rep.googleapis.com/v1/projects/p/locations/us/endpoints/openapi", "google/gemini-3-pro").calls, filled);
  for (const url of ["https://api.openai.com/v1", "https://generativelanguage.googleapis.com.evil.example/v1"]) assert.deepEqual(sent(url, "gpt-5.7").calls, [undefined, undefined, undefined, undefined]);
  // A gateway that passes a Gemini model's calls on needs them as Google gave them.
  assert.equal(sent("https://gateway.example/v1/compat", "google-ai-studio/gemini-3-pro").same, true);
  const block = { type: "tool_use", id: "c1", name: "read", input: {} };
  const claude = { messages: [{ role: "assistant", content: [{ ...block, ...signed("S1") }] }] };
  applyCallSignatures(claude, "anthropic", "https://api.anthropic.com", "claude-opus-5-6", []);
  assert.deepEqual(claude.messages[0].content, [block]);
});

// (fails before: yes — the second request goes back without the signature, which Google answers with a 400)
test("an agent's tool step on a Gemini key goes back signed, in the same turn and in the next one", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "filament-google-"));
  writeFileSync(join(root, "a.txt"), "alpha\n");
  /** @type {any[]} */
  const sent = [];
  const original = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (/** @type {string} */ url, /** @type {any} */ init) => {
    if (/^http:\/\/127\.0\.0\.1:|^data:/.test(String(url))) return original(url, init);
    if (String(url) !== GOOGLE) return new Response("", { status: 404 });
    const body = JSON.parse(String(init.body));
    if (!body.tools?.length) return Response.json({ id: "x", model: body.model, choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 9, completion_tokens: 1 } });
    sent.push(body);
    const steps = body.messages.filter((/** @type {any} */ m) => m.tool_calls);
    if (steps.some((/** @type {any} */ m) => !m.tool_calls[0].extra_content)) return Response.json({ error: { message: "Function call is missing a thought_signature" } }, { status: 400 });
    const reads = !steps.length;
    const delta = reads ? { role: "assistant", tool_calls: [{ id: "g1", type: "function", function: { name: "read", arguments: JSON.stringify({ path: "a.txt" }) }, ...signed("SIG-1") }] } : { role: "assistant", content: "It says alpha." };
    const usage = { prompt_tokens: 5000, completion_tokens: 20 };
    if (!body.stream) return Response.json({ id: "x", model: body.model, choices: [{ index: 0, message: { content: null, ...delta }, finish_reason: reads ? "tool_calls" : "stop" }], usage });
    return new Response(chunk(delta) + chunk({}, reads ? "tool_calls" : "stop") + `data: ${JSON.stringify({ id: "x", choices: [], usage })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
  });
  const model = "gemini-3.6-flash";
  const app = await startApp({
    memory: true,
    configure(cfg) {
      cfg.upstreams = [{ id: "gemini", name: "gemini", type: "openai-compatible", baseUrl: GOOGLE, apiKey: "stub", enabled: true, pricing: { [model]: { input: 1, output: 1, contextTokens: 1000000 } } }];
      cfg.routes = [{ match: model, upstream: "gemini", upstreamModel: model, enabled: true }];
      cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
    },
  });
  t.after(async () => {
    await app.stop();
    await removeDirs(root);
  });
  const { id } = await (await app.post("/api/sessions", { cwd: root, model: "agent/" + model, preset: "plain", settings: { loop: { permissions: "auto" } } })).json();
  for (const content of ["Read a.txt", "And again?"]) {
    const r = await app.post(`/api/sessions/${id}/turns`, { content, stream: false });
    assert.equal(r.status, 200, (await r.text()).slice(0, 400));
  }
  assert.equal(sent.length, 3);
  for (const body of sent.slice(1)) assert.deepEqual(body.messages.find((/** @type {any} */ m) => m.tool_calls).tool_calls[0].extra_content, signed("SIG-1").extra_content);
});
