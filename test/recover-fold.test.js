// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { pointedFold, recoverFold } from "../src/app/sessions/recover-fold.js";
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

// (fails before: yes — a session that starts from the copy got the pointer's line alone)
test("a session that never held the pointer's turns: the fold covers all of them, an earlier session's among them", () => {
  const { upstream: _u, session: _s, ...copy } = options;
  assert.match(pointedFold(copy)?.text || "", /request-1[\s\S]*response-3/);
  const later = { ...head, from_turn: 3, detail: { ...head.detail, pointed: { by: "Codex", from: 1, to: 2 } } };
  assert.equal(pointedFold({ ...copy, head: later })?.from, 1);
  assert.equal(recoverFold({ ...options, head: later })?.from, 3);
  assert.equal(pointedFold({ ...copy, head: { method: "summary", from_turn: 1, to_turn: 3, detail: {} } }), null);
});

// (fails before: yes — the fold stopped at the number a rewound turn left out)
test("a number no listed turn has is no gap: the fold goes on past it, and leaves nothing out", () => {
  const fold = recoverFold({ ...options, head: { ...head, to_turn: 4 }, turns: turns.filter((t) => t.n !== 2 && t.n !== 4) });
  assert.match(fold?.text || "", /request-1[\s\S]*request-3/);
  assert.deepEqual([fold?.from, fold?.to, fold?.partial], [1, 4, false]);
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
