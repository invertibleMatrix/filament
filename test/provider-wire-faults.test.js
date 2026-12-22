// @ts-check
// Requests to providers: call ids each provider accepts, calls streamed with no index, usage stated on every chunk,
// reasoning counted apart, empty text, and a Responses conversation continued with items Filament does not read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyCallIds, createCallNumbers, fitCallIds } from "../src/core/wire/tool-calls.js";
import { createOpenaiToAnthropicStream, openaiToAnthropicRequest } from "../src/core/wire/translate.js";
import { createChatToResponsesStream, responsesToChat } from "../src/core/wire/responses.js";
import { sseToJson } from "../src/core/wire/sse.js";
import { usageFromOpenAI } from "../src/core/wire/usage.js";
import { createMemoryToolStream } from "../src/app/memory-tools.js";
import { createResponsesFrontDoor } from "../src/http/responses.js";

const call = (/** @type {string} */ id, /** @type {string} */ path) => ({ id, type: "function", function: { name: "Read", arguments: JSON.stringify({ path }) } });
const sse = (/** @type {any[]} */ chunks) => chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n";
const chunk = (/** @type {any} */ delta, finish_reason = null, more = {}) => ({ id: "c", model: "m", choices: [{ index: 0, delta, finish_reason }], ...more });

test("a Kimi conversation's tool ids are written as Claude accepts them, each result with its call, the same way every time", () => {
  const { body } = openaiToAnthropicRequest({ model: "claude-opus-5-6", messages: [
    { role: "user", content: "go" },
    { role: "assistant", content: null, tool_calls: [call("functions.Read:0", "a"), call("functions.Read:1", "b")] },
    { role: "tool", tool_call_id: "functions.Read:0", content: "A" },
    { role: "tool", tool_call_id: "functions.Read:1", content: "B" },
    { role: "assistant", content: null, tool_calls: [call("functions.Read:0", "c")] },
    { role: "tool", tool_call_id: "functions.Read:0", content: "C" },
  ] });
  const kept = structuredClone(body.messages);
  const out = fitCallIds(body.messages, "anthropic");
  const calls = out.flatMap((m) => m.content.filter((/** @type {any} */ b) => b.type === "tool_use").map((/** @type {any} */ b) => b.id));
  const results = out.flatMap((m) => m.content.filter((/** @type {any} */ b) => b.type === "tool_result"));
  assert.ok(calls.every((id) => /^[a-zA-Z0-9_-]+$/.test(id)), calls.join(" "));
  assert.equal(new Set(calls).size, 3, "an id the provider used twice is two ids");
  assert.deepEqual(results.map((r) => [r.tool_use_id, r.content]), [[calls[0], "A"], [calls[1], "B"], [calls[2], "C"]]);
  assert.deepEqual(body.messages, kept, "the messages handed in are not changed");
  assert.deepEqual(fitCallIds(body.messages.slice(0, 3), "anthropic"), out.slice(0, 3), "a longer history keeps the earlier ids");
});

test("ids that fit stay, and Mistral gets nine letters and digits", () => {
  const own = [{ role: "assistant", content: [{ type: "tool_use", id: "toolu_01Ab", name: "Read", input: {} }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_01Ab", content: "x" }] }];
  assert.equal(fitCallIds(own, "anthropic"), own);
  const messages = [{ role: "assistant", content: null, tool_calls: [call("toolu_01Ab", "a")] }, { role: "tool", tool_call_id: "toolu_01Ab", content: "x" }];
  const body = { messages };
  applyCallIds(body, "openai", "https://api.openai.com/v1", []);
  assert.equal(body.messages, messages);
  applyCallIds(body, "openai", "https://api.mistral.ai/v1", []);
  const id = /** @type {any} */ (body.messages[0]).tool_calls[0].id;
  assert.match(id, /^[a-zA-Z0-9]{9}$/);
  assert.equal(body.messages[1].tool_call_id, id);
});

for (const [name, index] of /** @type {[string, (i: number) => any][]} */ ([["all at index 0", () => ({ index: 0 })], ["with no index", () => ({})]]))
  test(`two whole calls streamed ${name} stay two calls, in every reader`, () => {
    const text = sse([chunk({ role: "assistant", tool_calls: [{ ...index(0), ...call("x1", "a") }] }), chunk({ tool_calls: [{ ...index(1), ...call("x2", "b") }] }), chunk({}, /** @type {any} */ ("tool_calls"))]);
    const want = [["x1", { path: "a" }], ["x2", { path: "b" }]];
    const folded = sseToJson("openai", text).choices[0].message.tool_calls;
    assert.deepEqual(folded.map((/** @type {any} */ c) => [c.id, JSON.parse(c.function.arguments)]), want);
    const tr = createOpenaiToAnthropicStream({ model: "m" });
    assert.deepEqual(sseToJson("anthropic", tr.push(text) + tr.end()).content.map((/** @type {any} */ b) => [b.id, b.input]), want);
    const rs = createChatToResponsesStream({ model: "m" }, { id: "resp_x", created: 1 });
    rs.push(text);
    rs.end();
    assert.deepEqual(rs.resp.output.map((/** @type {any} */ o) => [o.call_id, JSON.parse(o.arguments)]), want);
    const mem = createMemoryToolStream("openai");
    mem.push(text);
    assert.deepEqual(mem.endResponse().generic.blocks.map((/** @type {any} */ b) => [b.id, b.input]), want);
  });

test("a call streamed in pieces stays one call: a later id without a name, a repeated name, a second index", () => {
  const n = createCallNumbers();
  const seq = [{ index: 0, id: "a", function: { name: "Read", arguments: "" } }, { index: 0, id: "b", function: { arguments: '{"p' } }, { index: 0, id: "a", function: { name: "Read", arguments: '":1}' } }, { index: 1, id: "c", function: { name: "Read" } }, { index: 0, function: { arguments: " " } }];
  assert.deepEqual(seq.map((tc) => n.of(tc)), [0, 0, 0, 1, 0]);
  const bare = createCallNumbers();
  assert.deepEqual([{ function: { name: "Read", arguments: '{"a"' } }, { function: { name: "Read", arguments: ":1}" } }, { function: { name: "Read", arguments: "{}" } }].map((tc) => bare.of(tc)), [0, 0, 1]);
});

test("usage stated as a running total on every chunk counts once", () => {
  const s = createMemoryToolStream("openai");
  s.push(sse([1, 2, 3].map((n) => chunk({ content: "x" }, n === 3 ? /** @type {any} */ ("stop") : null, { usage: { prompt_tokens: 1000, completion_tokens: n } }))));
  const spent = s.totalUsage();
  assert.deepEqual([spent?.input, spent?.output], [1000, 3]);
});

test("reasoning a provider counts beside its reply is output; a total that is something else changes nothing", () => {
  const read = (/** @type {any} */ u) => { const t = usageFromOpenAI(u); return [t.output, t.thinking]; };
  assert.deepEqual(read({ prompt_tokens: 32, completion_tokens: 9, total_tokens: 135, completion_tokens_details: { reasoning_tokens: 94 } }), [103, 94], "xAI");
  assert.deepEqual(read({ prompt_tokens: 10, completion_tokens: 5, total_tokens: 65 }), [55, 50], "Gemini");
  assert.deepEqual(read({ prompt_tokens: 10, completion_tokens: 100, total_tokens: 110, completion_tokens_details: { reasoning_tokens: 94 } }), [100, 94], "OpenAI");
  assert.deepEqual(read({ prompt_tokens: 10, completion_tokens: 5, total_tokens: 45, prompt_tokens_details: { cached_tokens: 30 } }), [5, undefined], "a total that adds the cache");
});

test("no empty text goes to Anthropic: a picture with no words, an empty reply, an empty message", () => {
  const { body } = openaiToAnthropicRequest({ model: "claude-opus-5-6", messages: [
    { role: "user", content: [{ type: "text", text: "" }, { type: "image_url", image_url: { url: "data:image/png;base64,aGk=" } }] },
    { role: "assistant", content: "" },
    { role: "user", content: "" },
  ] });
  assert.ok(!JSON.stringify(body.messages).includes('"text":""'), JSON.stringify(body.messages));
  assert.equal(body.messages[0].content[0].type, "image");
});

test("a continued response goes on with every item as it was written, and memory's words land on the right one", async () => {
  /** @type {any} */
  let sent = null;
  const door = createResponsesFrontDoor({
    config: { get: () => ({ server: { maxBodyBytes: 1e6 } }) },
    pipeline: { handle: (/** @type {any} */ _q, /** @type {any} */ res, /** @type {any} */ _f, /** @type {any} */ pre) => {
      sent = pre;
      res.noteResponse({ object: "response", id: "r1", output: [{ type: "reasoning", id: "rs_1", encrypted_content: "sealed", summary: [] }, { type: "web_search_call", id: "ws_1" }, { type: "message", role: "assistant", content: [{ type: "output_text", text: "found" }] }] });
    } },
  });
  const ask = async (/** @type {any} */ body) => {
    const { Readable } = await import("node:stream");
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { headers: {}, socket: { remoteAddress: "127.0.0.1" } });
    await door.handle(/** @type {any} */ (req), /** @type {any} */ ({ writeHead() { return this; }, end() {}, setHeader() {}, getHeader() {} }));
    return sent;
  };
  await ask({ model: "m", input: [{ role: "user", content: "look" }, { type: "custom_tool_call_output", call_id: "k", output: "7" }] });
  const { responsesBody, responsesSources } = await ask({ model: "m", input: "and?", previous_response_id: "r1" });
  assert.deepEqual(responsesBody.input.map((/** @type {any} */ i) => i.type || i.role), ["user", "custom_tool_call_output", "reasoning", "web_search_call", "message", "message"]);
  assert.equal(responsesBody.input[2].encrypted_content, "sealed");
  assert.deepEqual(responsesSources.map((/** @type {any} */ s) => s.at), [0, 5]);
  assert.equal(responsesToChat({ model: "m", input: "x" }).input, "x");
});
