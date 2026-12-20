// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { countInput } from "../src/adapters/providers/input-count.js";

test("Responses counts developer instructions, tool results, schemas and images as sent", () => {
  const input = [{ role: "developer", content: "standing" }, { role: "user", content: [{ type: "input_text", text: "memory" }, { type: "input_image", image_url: "data:image/png;base64,iVBORw==" }] }, { type: "function_call_output", call_id: "c", output: "file" }];
  const expected = { model: "gpt-6.3-astra", instructions: "request", input, reasoning: { effort: "low" }, text: { format: { type: "text" } }, tools: [{ type: "function", name: "read" }], parallel_tool_calls: true, tool_choice: "auto", truncation: "disabled" };
  const actual = { ...expected, max_output_tokens: 4096, store: false, stream: true, service_tier: "auto", prompt_cache_options: { ttl: "30m" }, metadata: { chat: "local" } };
  const before = JSON.stringify(actual);
  assert.deepEqual(countInput("responses", actual), expected);
  assert.equal(JSON.stringify(actual), before);
});

test("Messages keeps the prepared prefix, tools, thinking and PDF blocks while counting", () => {
  const expected = {
    model: "claude-sonnet-4-6", system: [{ type: "text", text: "system", cache_control: { type: "ephemeral", ttl: "5m" } }],
    messages: [{ role: "user", content: [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: "JVBERi0=" } }] }],
    tools: [{ name: "read", input_schema: { type: "object" } }], tool_choice: { type: "auto" }, thinking: { type: "adaptive" }, output_config: { effort: "low" },
  };
  const actual = { ...expected, max_tokens: 4096, stream: true, temperature: 0.5, metadata: { user_id: "private" } };
  assert.deepEqual(countInput("anthropic", actual), expected);
  assert.equal(actual.max_tokens, 4096);
});

test("unknown shapes and provider-side history cannot produce a partial count", () => {
  for (const input of [{}, { model: "m", messages: [] }, { model: "m", input: [], previous_response_id: "p" }, { model: "m", input: "text", conversation: "c" }])
    assert.equal(countInput("responses", input), null);
  assert.equal(countInput("anthropic", { model: "m", input: "text" }), null);
  assert.equal(countInput("anthropic", { model: "m", messages: [], container: "previous" }), null);
});
