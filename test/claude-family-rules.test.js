// The rules each Claude model is sent by (core/schema.js FAMILIES, core/model-traits.js), as Anthropic's docs list them in
// December 2026: a model that thinks always is never sent `disabled`, the level used when none is sent, and its prices.
// (fails before: yes — Opus 5.6 and Sonnet 5.6 were read as Opus 5 and Sonnet 5)
import { test } from "node:test";
import assert from "node:assert/strict";
import { traitsOf } from "../src/core/model-traits.js";
import { priceCard } from "../src/core/pricing.js";
import { mergeRules, parseModelSuffix, shapeAnthropic, takesEffortInPlace } from "../src/core/shaping.js";
import { anthropicToOpenaiResponse } from "../src/core/wire/translate.js";

/** What Anthropic is sent for `body` on `model`. @param {string} model @param {any} [body] */
const sent = (model, body = {}) =>
  shapeAnthropic({ body: { model, max_tokens: 100, messages: [{ role: "user", content: "hi" }], ...body }, rules: mergeRules(), requested: parseModelSuffix(model) }).body;

test("thinking turned off is never sent to a model that refuses it", () => {
  const off = (/** @type {string} */ model) => sent(model, { thinking: { type: "disabled" } }).thinking?.type ?? null;
  for (const model of ["claude-opus-5-5", "claude-opus-5-6", "claude-opus-5.6", "claude-opus-5-6-20261201", "claude-sonnet-5-6", "claude-fable-5-2", "claude-opus-5-10"]) assert.equal(off(model), null, model);
  assert.equal(off("claude-sonnet-5-5"), "between_tools");
  for (const model of ["claude-opus-5", "claude-opus-5-20260401", "claude-sonnet-5", "claude-haiku-5-5"]) assert.equal(off(model), "disabled", model);
});

test("the level a model uses when none is sent", () => {
  for (const model of ["claude-opus-5-5", "claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5"]) assert.equal(traitsOf(model)?.effortDefault, "medium", model);
  for (const model of ["claude-opus-5", "claude-sonnet-5", "claude-sonnet-5-5", "claude-fable-5-2"]) assert.equal(traitsOf(model)?.effortDefault, "high", model);
  for (const model of ["claude-opus-5-6", "claude-sonnet-5-6", "claude-fable-5-2"]) assert.deepEqual(traitsOf(model)?.windows, [200_000, 1_000_000], model);
});

test("a forced tool goes as auto where the model refuses it, and a new level rides the conversation", () => {
  const tools = [{ name: "a", input_schema: { type: "object" } }];
  const forced = (/** @type {string} */ model) => sent(model, { tools, tool_choice: { type: "any" } }).tool_choice.type;
  for (const model of ["claude-opus-5-6", "claude-sonnet-5-6", "claude-fable-5-1"]) assert.equal(forced(model), "auto", model);
  for (const model of ["claude-opus-5", "claude-haiku-5-5", "claude-fable-5"]) assert.equal(forced(model), "any", model);
  for (const model of ["claude-opus-5-6", "claude-sonnet-5-6"]) assert.ok(takesEffortInPlace(model, mergeRules()), model);
  assert.equal(takesEffortInPlace("claude-haiku-5-5", mergeRules()), false);
});

test("Opus 5.6 and Sonnet 5.6 are billed at their own prices", () => {
  const of = (/** @type {string} */ model) => {
    const c = priceCard(model, null);
    return [c?.input, c?.output, c?.cacheRead, c?.cacheWrite];
  };
  assert.deepEqual(of("claude-opus-5-6"), [4, 20, 0.2, 5]);
  assert.deepEqual(of("claude-sonnet-5-6"), [2, 10, 0.1, 2.5]);
});

test("a structured output that never matched its schema does not read as whole to an OpenAI client", () => {
  const out = anthropicToOpenaiResponse({ content: [{ type: "text", text: "{\"a\":" }], stop_reason: "schema_enforcement_failed", usage: {} }, { model: "m" });
  assert.equal(out.choices[0].finish_reason, "length");
});
