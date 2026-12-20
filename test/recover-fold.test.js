// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { recoverFold } from "../src/app/sessions/recover-fold.js";
import { estimateTokens } from "../src/core/tokens.js";

const head = { method: "own", from_turn: 1, to_turn: 3, detail: { pointer: true, session: "old", upstream: "cx" } };
const turns = [1, 2, 3, 4].map(n => ({
  n, user: { role: "user", content: "request-" + n }, work: [],
  final: { role: "assistant", content: "response-" + n + " detail".repeat(200) }, meta: {},
}));
const options = { head, upstream: "cx", session: "old", turns, instant: 20_000, used: 0, recall: true };

test("archive recovery requires the original thread and a matching pointer, never a message claiming a cut", () => {
  assert.equal(recoverFold({ ...options, session: "unrelated" }), null);
  assert.equal(recoverFold({ ...options, upstream: "other" }), null);
  assert.equal(recoverFold({ ...options, head: { ...head, method: "summary" } }), null);
  assert.equal(recoverFold({ ...options, instant: 0 }), null);
  assert.equal(recoverFold({ ...options, instant: 80_000, used: 20_000 }), null);
});

test("the local fold preserves complete turns within the remaining allowance and reports omissions", () => {
  const whole = recoverFold(options);
  assert.ok(whole && !whole.partial);
  assert.equal(whole.tokens, estimateTokens(whole.text));
  assert.match(whole.text, /request-1[\s\S]*response-1[\s\S]*request-2[\s\S]*response-3/);
  assert.doesNotMatch(whole.text, /request-4/);
  const budget = whole.tokens - 80;
  const tail = recoverFold({ ...options, used: 20_000 - budget });
  assert.ok(tail?.partial && tail.tokens <= budget);
  assert.deepEqual([tail.from, tail.to], [2, 3]);
  assert.doesNotMatch(tail.text, /request-1|response-1/);
  assert.match(tail.text, /request-2[\s\S]*response-3/);
  const during = recoverFold({ ...options, head: { ...head, detail: { ...head.detail, during: 3, cutAfter: "tool" } } });
  assert.ok(during?.partial);
  assert.equal(during.to, 2);
  assert.doesNotMatch(during.text, /request-3|response-3/);
});
