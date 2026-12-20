// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { guardedTokens, providerCounts, sizeRisk } from "../src/app/provider-count.js";
import { addedTokens } from "../src/core/tokens.js";

test("new blocks keep their own weight and small appends stay local", () => {
  assert.equal(addedTokens(19327, 36300), 36300);
  assert.equal(addedTokens(8200, 7600), 8200);
  const p = { whole: 15490, added: 12, usable: 36270, window: 39000 };
  assert.equal(sizeRisk(p).reason, null);
  assert.equal(sizeRisk({ ...p, whole: 34805, added: 19327 }).unsafe, true);
  assert.equal(sizeRisk({ whole: 140000, added: 125000, usable: 239940, window: 258000 }).unsafe, false, "the projection already includes the paste");
  assert.equal(sizeRisk({ ...p, whole: 34805, added: 19327, usable: 239940, window: 258000 }).reason, "large");
  assert.equal(sizeRisk({ ...p, whole: 35500 }).reason, "near");
  assert.equal(sizeRisk({ ...p, whole: 36270 }).reason, "over");
  assert.equal(sizeRisk({ ...p, usable: 39000 }).hard, 37976);
  assert.equal(sizeRisk({ ...p, maxInput: 14000 }).reason, "over");
  assert.equal(sizeRisk({ ...p, uncertain: true }).reason, "changed");
  const reading = { tokens: 36000, claude: false, ms: 1, reused: false };
  assert.equal(guardedTokens(reading), 36000);
  assert.ok(Number(guardedTokens({ ...reading, claude: true })) > 36270);
});
import { createInputCounter } from "../src/adapters/providers/input-count.js";

test("reuse is limited to identical prepared input and the selected account for one operation", async t => {
  const client = createInputCounter();
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ input_tokens: 514 }));
  const open = providerCounts(client.ticket, () => {}, () => null);
  const a = open();
  const oa = {
    upstream: { id: "oa", apiKey: "dummy", enabled: true, type: "openai" }, url: "https://api.openai.com/v1/responses",
    headers: { authorization: "Bearer dummy" }, wireApi: "responses", upstreamFormat: "openai", shaped: { body: { model: "m", input: "one" } },
  };
  const changed = (/** @type {any} */ patch) => ({ ...oa, shaped: { body: { ...oa.shaped.body, ...patch } } });
  const replies = await Promise.all([a.check(oa, null), a.check(changed({ stream: true, max_output_tokens: 4200 }), null)]);
  assert.deepEqual(replies.map(r => [r?.tokens, r?.reused]), [[514, false], [514, true]]);
  await a.check(oa, null);
  assert.equal(fetch.mock.callCount(), 1);
  for (const p of [
    changed({ input: "two" }), changed({ model: "m2" }), changed({ tools: [{ name: "tool" }] }),
    { ...oa, headers: { ...oa.headers, "openai-project": "next" } },
    { ...oa, upstream: { ...oa.upstream, id: "other" } },
    { ...oa, upstream: { ...oa.upstream, apiKey: "rotated" }, headers: { authorization: "Bearer rotated" } },
  ]) assert.equal((await a.check(p, null))?.reused, false);
  assert.equal((await open().check(oa, null))?.reused, false);
  assert.equal(fetch.mock.callCount(), 8);
  assert.equal(await a.check(oa, AbortSignal.abort()), null);
  assert.equal(await a.check({ ...oa, url: "https://proxy.invalid/v1/responses" }, null), null);
  assert.equal(fetch.mock.callCount(), 8);
});

test("never discover or count a fallback, a subscription or an unselected route", async () => {
  const cfg = {
    rules: {}, upstreams: [{ id: "one", type: "openai", enabled: true }, { id: "two", type: "anthropic", enabled: true }, { id: "sub", type: "codex", enabled: true }],
    routes: [{ match: "m", upstream: "one", upstreamModel: "m", enabled: true, fallbacks: [{ upstream: "two" }] }, { match: "sub", upstream: "sub", enabled: true }],
  };
  const scope = providerCounts(() => assert.fail("unexpected count"), () => assert.fail("unexpected plan"), () => cfg)();
  assert.equal(await scope.composed({ model: "m" }, null), null);
  assert.equal(await scope.composed({ model: "sub" }, null), null);
  assert.equal(await scope.composed({ model: "m" }, null, {}, "two"), null);
  assert.equal(await scope.composed({ model: "unknown" }, null), null);
  assert.ok(scope.selected("m", "one"));
});
