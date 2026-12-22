// @ts-check
import assert from "node:assert/strict";
import { test } from "node:test";
import { discoveredCaps, discoveredWindows, fetchUpstreamModels, forgetModelCache, namesOfListing } from "../src/adapters/providers/http.js";
import { compose } from "../src/app/sessions/compose.js";
import { guardInput } from "../src/app/provider-count.js";
import { ledgerEntry } from "../src/app/finish.js";
import { UsageStore } from "../src/services/records.js";
import { scratchDir } from "./helpers/scratch.js";
import { priceCardFor } from "../src/core/routing.js";
import { capsAt, modelCapsFor, withoutOperatorCaps } from "../src/core/model-caps.js";
import { sessionWindowFor } from "../src/core/model-families.js";
import { contextWindowForModel, maxOutputForModel, wireDiscoveredCaps, wireDiscoveredWindows } from "../src/core/routing.js";

const id = "gpt-6.3-astra";
const up = { id: "any", type: "openai", baseUrl: "https://api.openai.com/v1", enabled: true };
const config = (pricing = {}) => ({ upstreams: [{ ...up, pricing }], routes: [{ match: "alias", upstream: up.id, upstreamModel: id, enabled: true }] });

test("Astra rates apply once to each direct request, with writes split by reported lifetime", () => {
  assert.deepEqual(priceCardFor(config(), "alias"), { input: 8, cacheRead: 0.4, output: 40, cacheWrite: 10, cacheWrite12h: 20 });
  const store = new UsageStore({ dataDir: scratchDir("astra-cost-"), options: { broadcast: false } });
  /** @param {number} input @param {any} [patch] @param {typeof up} [upstream] @param {"metered" | "plan"} [billing] @param {any} [pricing] */
  const close = (input, patch = {}, upstream = up, billing = "metered", pricing = null) => {
    const rec = /** @type {any} */ (store.start({ model: id, upstream: up.id }));
    const tokens = { input, cacheRead: 100000, cacheWrite: 2000, cacheWrite30m: 1000, cacheWrite12h: 1000, output: 1000 };
    store.finish(rec, { status: "ok", tokens, ...patch }, pricing, { upstream, billing, oneRequest: true });
    return rec;
  };
  assert.equal(close(170000).cost, 1.47);
  const long = close(170001);
  assert.equal(long.cost, 2.920016);
  assert.equal(ledgerEntry(long, up, true).savedUsd, 1.492);
  assert.equal(close(170001, { servedTier: "priority" }).cost, 5.840032);
  assert.equal(close(170000, { servedTier: "default", speed: "fast" }).cost, 1.47);
  assert.equal(close(170000, { servedTier: "other" }).cost, null);
  assert.equal(close(170000, { tokens: { input: 1000, cacheWrite: 100 } }).cost, null);
  assert.equal(close(170000, { cost: 0.175, costSource: "provider" }).cost, 0.175);
  assert.equal(close(170001, {}, up, "metered", { [id]: { input: 0, output: 0 } }).cost, 0);
  assert.equal(close(170000, {}, { ...up, baseUrl: "https://gateway.test/v1" }).cost, null);
  const plan = close(170001, {}, up, "plan");
  assert.deepEqual([plan.cost, plan.listCost], [0, 2.920016]);
});

test("the input ceiling is inclusive and does not reserve the output twice", async () => {
  const args = {
    turns: [], newUser: { role: "user", content: "test" }, model: id,
    settings: { context: { compaction: { thresholdPercent: 93 } } },
    maxInput: 922000, maxTokens: 128000, window: 1050000,
  };
  const equal = await compose({ ...args, measured: 922000 });
  assert.equal(equal.report.needsCompaction, false);
  assert.equal(equal.report.usable, 922001);
  assert.equal((await compose({ ...args, measured: 922001 })).report.needsCompaction, true);
  assert.equal((await compose({ ...args, window: 258000 })).report.usable, 239940);
  const prepared = { upstream: up, shaped: { body: { model: id, max_output_tokens: 128000 } } };
  const projection = { whole: 920000, added: 3000, window: 1050000, usable: 976500 };
  for (const tokens of [922000, 922001]) {
    const result = await guardInput({ check: async () => ({ tokens, reused: false, ms: 1, claude: false }) }, prepared, projection, null, () => {});
    if (tokens === 922000) assert.equal(result, null);
    else assert.match(String(result), /limit 922000/);
  }
  assert.equal(prepared.shaped.body.max_output_tokens, 128000);
});

// (fails before: yes — an ID-only listing left the direct model without a window)
test("direct Astra gets its limits and efforts from the catalogue without a refresh, including through an alias", () => {
  const cfg = config();
  for (const c of [modelCapsFor(cfg, "alias"), capsAt(cfg, up, "gpt-6-3-astra"), capsAt(cfg, { ...up, baseUrl: "https://api.openai.com" }, id)]) {
    assert.equal(c?.window.standard, 1_050_000);
    assert.equal(c?.window.standardSource, "builtin");
    assert.deepEqual(c?.maxInput, { tokens: 922_000, source: "builtin" });
    assert.deepEqual(c?.maxOutput, { tokens: 128_000, source: "builtin" });
    assert.deepEqual(c?.effort.levels, ["low", "medium", "high", "xhigh", "max"]);
  }
  assert.equal(contextWindowForModel(cfg, "alias"), 1_050_000);
  assert.equal(maxOutputForModel(cfg, "alias"), 128_000);
  assert.equal(sessionWindowFor(cfg, "alias", null).tokens, 1_050_000);
  for (const c of [capsAt(cfg, { ...up, baseUrl: "https://api.openai.com.example" }, id), capsAt(cfg, { ...up, type: "openai-compatible" }, id), capsAt(cfg, up, id + "-other")]) {
    assert.equal(c.window.standard, null);
    assert.equal(c.maxInput.tokens, null);
    assert.equal(c.maxOutput.tokens, null);
    assert.equal(c.effort.levels, null);
  }
});

test("an endpoint and Tune override only the fields they give, and clearing Tune leaves the listing intact", () => {
  const listing = namesOfListing([{ id, context_window: 400000, max_input_tokens: 388000, max_output_tokens: 12000 }]);
  wireDiscoveredCaps(() => listing.caps);
  wireDiscoveredWindows(() => listing.windows);
  try {
    const cfg = config({ [id]: { contextTokens: 258000, maxInputTokens: 235000, efforts: [] } });
    const c = modelCapsFor(cfg, "alias");
    assert.equal(c?.window.standard, 258000);
    assert.deepEqual(c?.maxInput, { tokens: 235000, source: "operator" });
    assert.deepEqual(c?.maxOutput, { tokens: 12000, source: "endpoint" });
    assert.deepEqual(c?.effort.levels, []);
    const cleared = capsAt(cfg, withoutOperatorCaps(cfg.upstreams[0]), id);
    assert.equal(cleared.window.standard, 400000);
    assert.deepEqual(cleared.maxInput, { tokens: 388000, source: "endpoint" });
    assert.equal(cleared.effort.source, "builtin");
    assert.deepEqual(namesOfListing([{ id, max_input_tokens: -1, max_output_tokens: 0 }]).caps, {});
  } finally {
    wireDiscoveredCaps(() => null);
    wireDiscoveredWindows(() => null);
  }
});

test("refreshing the same key replaces endpoint limits independently without changing Tune", async () => {
  wireDiscoveredCaps(discoveredCaps);
  wireDiscoveredWindows(discoveredWindows);
  const cfg = config({ [id]: { contextTokens: 258000 } });
  try {
    for (const max of [null, 150000, null]) {
      await fetchUpstreamModels(up, { force: true, read: async () => ({ ok: true, status: 200, ms: 1, json: null, text: "", parseError: null, list: [{ id, max_input_tokens: max }] }) });
      assert.equal(modelCapsFor(cfg, "alias")?.maxInput.tokens, max || 922000);
      assert.equal(contextWindowForModel(cfg, "alias"), 258000);
      assert.equal(contextWindowForModel(config(), "alias"), 1050000);
    }
  } finally {
    forgetModelCache(up.id);
    wireDiscoveredCaps(() => null);
    wireDiscoveredWindows(() => null);
  }
});

test("nested limits, as OpenCode's listing states them, are read apart; a field a listing already states goes first", () => {
  const { windows, caps } = namesOfListing([
    { id: "nested", limit: { context: 200000, input: 160000, output: 32000 } },
    { id: "part", limit: { context: 128000, output: 8192 } },
    { id: "both", context_length: 64000, max_input_tokens: 50000, max_output_tokens: 4000, limit: { context: 200000, input: 160000, output: 32000 } },
    { id: "odd", limit: { context: "many", input: -5, output: 0 } },
    { id: "number", limit: 200000 },
  ]);
  assert.deepEqual(windows, { nested: 200000, part: 128000, both: 64000 });
  assert.deepEqual(caps, { nested: { maxInput: 160000, maxOutput: 32000 }, part: { maxOutput: 8192 }, both: { maxInput: 50000, maxOutput: 4000 } });
});

test("Google's limits come from its own listing, asked with the key in its own header and at its own address alone", async t => {
  /** @type {{ url: string, headers: Record<string, string> }[]} */
  const asked = [];
  let own = () => Response.json({ models: [{ name: "models/gemini-3.5-pro", inputTokenLimit: 2097152, outputTokenLimit: 65536 }, { name: "models/other", inputTokenLimit: 9000 }] });
  t.mock.method(globalThis, "fetch", async (/** @type {string} */ url, /** @type {any} */ init) => {
    asked.push({ url: String(url), headers: init.headers });
    return String(url).includes("pageSize") ? own() : Response.json({ data: [{ id: "models/gemini-3.5-pro" }, { id: "models/gemini-unlisted" }] });
  });
  const google = {
    id: "google", type: "openai-compatible", enabled: true, apiKey: "key",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", modelsPath: "https://generativelanguage.googleapis.com/v1beta/openai/models",
  };
  const cfg = { upstreams: [google], routes: [{ match: "g", upstream: "google", upstreamModel: "gemini-3.5-pro", enabled: true }] };
  wireDiscoveredCaps(discoveredCaps);
  wireDiscoveredWindows(discoveredWindows);
  try {
    assert.equal((await fetchUpstreamModels(google, { force: true })).source, "discovered");
    assert.deepEqual(asked.map(a => a.url), ["https://generativelanguage.googleapis.com/v1beta/openai/models", "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000"]);
    assert.equal(asked[1].headers["x-goog-api-key"], "key");
    assert.equal(asked[1].headers.authorization, undefined);
    assert.equal(contextWindowForModel(cfg, "g"), 2097152);
    assert.equal(maxOutputForModel(cfg, "g"), 65536);
    assert.deepEqual(modelCapsFor(cfg, "g")?.maxInput, { tokens: 2097152, source: "endpoint" });
    // Its own listing refused: the names stand, with no limit made up for them.
    own = () => new Response("no", { status: 403 });
    assert.deepEqual((await fetchUpstreamModels(google, { force: true })).names, ["models/gemini-3.5-pro", "models/gemini-unlisted"]);
    assert.equal(discoveredWindows("google"), null);
    asked.length = 0;
    await fetchUpstreamModels({ ...google, id: "elsewhere", baseUrl: "https://gateway.example/v1", modelsPath: "" }, { force: true });
    assert.equal(asked.length, 1);
  } finally {
    forgetModelCache("google");
    forgetModelCache("elsewhere");
    wireDiscoveredCaps(() => null);
    wireDiscoveredWindows(() => null);
  }
});
