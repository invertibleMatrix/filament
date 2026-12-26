// @ts-check
// The newest words of the person in a request (core/messages.js), in both wire formats.
import { test } from "node:test";
import assert from "node:assert/strict";
import { newestUserText } from "../src/core/messages.js";

test("a message that only answers tool calls holds no words of the person's; one with text gives them", () => {
  const openai = [{ role: "user", content: "hi" }, { role: "assistant", content: null, tool_calls: [{ id: "c1" }] }, { role: "tool", tool_call_id: "c1", content: "Allow" }];
  assert.equal(newestUserText("openai", { messages: openai }), "");
  assert.equal(newestUserText("openai", { messages: [...openai, { role: "user", content: "next" }] }), "next");
  const anthropic = [{ role: "user", content: "hi" }, { role: "assistant", content: [{ type: "tool_use", id: "c1", name: "Read", input: {} }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "c1", content: [{ type: "text", text: "1\tx" }] }] }];
  assert.equal(newestUserText("anthropic", { messages: anthropic }), "");
  assert.equal(newestUserText("anthropic", { messages: [{ role: "user", content: [{ type: "text", text: "next" }] }] }), "next");
});
