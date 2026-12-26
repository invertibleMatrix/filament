// @ts-check
// What a call was worth and what the cache saved on it (the owner's of 12-26: "saved by cache is zero"): a coding
// agent's turn is booked under the name it was asked for, `opus-xhigh`, which no card prices, so its saving was written
// down as $0. It is priced by the models the agent says it ran on, and what is not known is never a zero.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cacheSaving, countedRows, figuresByModel, savingOf, worthOf } from "../src/core/call-price.js";
import { ledgerEntry } from "../src/app/finish.js";
import { withSavings } from "../src/app/spend-savings.js";
import { priceCard } from "../src/core/pricing.js";
import { usageOf } from "../src/services/spend.js";
import { UsageStore } from "../src/services/records.js";
import { MemoryService } from "../src/memory-service.js";
import { removeDirs } from "./helpers/wait.js";

const CLAUDE = { id: "claude-code", type: "acp", acp: { command: "claude-agent-acp" } };
const CODEX = { id: "codex", type: "codex", acp: { command: "codex" } };
const HOUR = 3_600_000;
const M = 1_000_000;

/** A coding agent's turn as it closes, with its store. @param {any} patch @param {any} [upstream] @param {any} [table] */
function closed(patch, upstream = CLAUDE, table = null) {
  const store = new UsageStore({ dataDir: ".", options: { logFile: "", broadcast: false } });
  const { model = "opus-xhigh", call = null, billing = "plan", ...rest } = patch;
  const rec = /** @type {any} */ (store.start({ model: `${upstream.id}/${model}`, upstreamModel: model, upstream: upstream.id }));
  rec._lastModelCall = call;
  store.finish(rec, { status: "ok", ...rest }, table, { billing, upstream });
  return { rec, store };
}
const opus = (/** @type {any} */ o = {}) => ({ model: "claude-opus-5-6", input: 0, output: 0, cacheRead: 0, cacheWrite: 0, ...o });
const sum = (/** @type {any[]} */ rows) => Object.fromEntries(["input", "output", "cacheRead", "cacheWrite"].map((k) => [k, rows.reduce((n, r) => n + r[k], 0)]));

describe("what the cache saved", () => {
  const card = { "zeta-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 } };
  test("the prompt billed as new input, less what it was billed; less than nothing where only written; null with no card or no cache price", () => {
    assert.equal(cacheSaving("zeta-5", { cacheRead: M, cacheWrite: 100_000 }, card), 1.75);
    assert.equal(cacheSaving("zeta-5", { cacheWrite: M }, card), -0.5);
    assert.equal(cacheSaving("zeta-5", { cacheWrite: M, cacheWrite1h: M }, card), -2, "an hour-long write costs twice the input price");
    assert.equal(cacheSaving("nobody-1", { cacheRead: M }, card), null);
    assert.equal(cacheSaving("plain", { cacheRead: M }, { plain: { input: 1, output: 2 } }), null, "its reads are billed as input there");
  });

  // (fails before: yes — savedUsd 0)
  test("a coding agent's turn on a plan is priced by the models it ran on, whatever name it was asked for", () => {
    const rows = [opus({ input: 1000, output: 50_000, cacheRead: 9 * M, cacheWrite: 200_000 }), { model: "claude-haiku-4-5-20251001", input: 5000, output: 900, cacheRead: M, cacheWrite: 0 }];
    const { rec } = closed({ tokens: { ...sum(rows), cacheSeen: true }, cost: 0, listCost: 4.2, acp: { modelUsage: rows, agentModel: "claude-opus-5-6[1m]" }, call: { ttlMs: HOUR } });
    // 9M × ($4 − $0.20) − 200K × ($8 − $4), and Haiku's 1M × ($1 − $0.10).
    assert.equal(rec.cacheSaved, 34.3);
    const entry = ledgerEntry(rec, CLAUDE, true);
    assert.deepEqual([entry.savedUsd, entry.usd, entry.listUsd, entry.unpriced, entry.listUnpriced], [34.3, 0, 4.2, 0, 0]);
    // Its figures by model add up to the turn's own.
    const by = /** @type {any[]} */ (entry.models);
    assert.deepEqual(by.map((m) => m.model), ["claude-opus-5-6", "claude-haiku-4-5-20251001"]);
    assert.equal(Math.round(by.reduce((n, m) => n + m.listUsd, 0) * 1e6) / 1e6, 4.2);
    assert.ok(by[0].listUsd > by[1].listUsd);
  });

  test("the hour goes to the model that answered: the one named, else the longest prompt", () => {
    const rows = [opus({ cacheRead: 5, cacheWrite: 10 }), { ...opus({ cacheRead: 500, cacheWrite: 20 }), model: "claude-sonnet-5-6" }];
    const hours = (/** @type {any} */ agentModel) => countedRows({ upstreamModel: "opus", acp: { modelUsage: rows, agentModel }, _lastModelCall: { ttlMs: HOUR } }).map((r) => r.cacheWrite1h);
    assert.deepEqual(hours("claude-opus-5-6[1m]"), [10, undefined]);
    assert.deepEqual(hours("Opus"), [undefined, 20]);
    assert.equal(countedRows({ upstreamModel: "opus", acp: { modelUsage: rows }, _lastModelCall: { ttlMs: 300_000 } })[1].cacheWrite1h, undefined);
  });

  test("not known is null: no card, a usage that said no cache numbers, tokens Filament estimated", () => {
    const seen = { input: 10, cacheRead: M, cacheWrite: 0, output: 5, cacheSeen: true };
    assert.equal(closed({ model: "mystery", tokens: seen, cost: 0 }).rec.cacheSaved, null);
    assert.equal(ledgerEntry(closed({ model: "mystery", tokens: seen, cost: 0 }).rec, CLAUDE, true).savedUsd, null);
    assert.equal(savingOf({ upstreamModel: "claude-opus-5-6", tokens: { input: 10, output: 5 } }), null);
    assert.equal(savingOf({ upstreamModel: "claude-opus-5-6", tokens: seen, estimatedTokens: true }), null);
    assert.equal(savingOf({ upstreamModel: "claude-opus-5-6", tokens: { input: 10, output: 5, cacheSeen: true } }), 0, "a cache that was counted and held nothing saved nothing");
  });

  // (fails before: yes — null: the card needed OpenAI's own address and the exact name)
  test("a coding agent's OpenAI model is worth its maker's list price, whatever effort its name carries", () => {
    const tokens = { input: 100_000, cacheRead: 900_000, cacheWrite: 0, output: 10_000, cacheSeen: true };
    const { rec } = closed({ model: "gpt-6.3-astra-xhigh", tokens, cost: 0 }, CODEX);
    assert.equal(rec.listCost, 0.8 + 0.36 + 0.4);
    assert.equal(rec.cacheSaved, 6.84);
    assert.equal(priceCard("gpt-6.3-astra-xhigh", null, { upstream: { type: "openai-compatible" } }), null, "another provider's price is not known");
    assert.equal(priceCard("gpt-6.3-astra-mini", null, { upstream: CODEX }), null, "another model is not this one");
  });

  test("the operator's own price for the name asked for is their word; one model without a card leaves the name's own", () => {
    const rows = [opus({ input: M, output: 0 })];
    const rec = { upstreamModel: "opus-xhigh", tokens: sum(rows), acp: { modelUsage: rows } };
    assert.equal(worthOf(rec, null), 4);
    assert.equal(worthOf(rec, { opus: { input: 9, output: 1 } }), 9);
    const two = [...rows, { ...opus({ input: M }), model: "mystery" }];
    assert.equal(worthOf({ upstreamModel: "opus-xhigh", tokens: sum(two), acp: { modelUsage: two } }), null);
    assert.equal(worthOf({ upstreamModel: "claude-opus-5-6", tokens: sum(two), acp: { modelUsage: two } }), 8);
    // With no card for one of them, a figure is shared out by the tokens each counted.
    const shared = figuresByModel({ upstreamModel: "opus-xhigh", listCost: 3, cost: null, tokens: sum(two), acp: { modelUsage: two } });
    assert.deepEqual(shared.map((r) => [r.usd, r.listUsd]), [[null, 1.5], [null, 1.5]]);
  });
});

describe("the chat's ledger", () => {
  /** @type {string} */ let dir;
  /** @type {any} */ let memory;
  before(() => {
    dir = mkdtempSync(join(tmpdir(), "filament-call-price-"));
    const cfg = { server: { port: 20398, inboundKeys: ["k"] }, memory: { enabled: true, folder: join(dir, "memory"), engine: { embeddings: false, bank: "default" }, autopilot: { enabled: false }, capture: { turns: true, learn: false }, commands: { enabled: true, prefix: "@mem" }, privacy: { encryptArchive: false } } };
    memory = new MemoryService({ getConfig: () => cfg, dataDir: dir, log: () => {}, selfBase: () => "http://127.0.0.1:20398", getModelNames: () => [] });
    memory.start();
  });
  after(async () => {
    await memory?.store?.stop?.();
    memory?.stop();
    await removeDirs(dir);
  });
  let n = 0;
  const start = () => {
    const id = String(memory.archive.chainForKey(`n:cost-${++n}`, { project: "p", client: "harness", model: "opus-xhigh" }).id);
    return { id, usage: () => usageOf(memory.archive.getChain(id)) };
  };
  const seen = (/** @type {any} */ t) => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheSeen: true, ...t });

  // (fails before: yes — a write alone was booked as nothing saved, and the read after it whole)
  test("a call that only wrote takes off what it cost, and only the calls whose saving is known are counted", () => {
    const { id, usage } = start();
    const book = (/** @type {any} */ patch, /** @type {any} */ up = CLAUDE) => memory.spendAdd(id, ledgerEntry(closed(patch, up).rec, up, true));
    book({ tokens: seen({ cacheWrite: M }), cost: 0, acp: { modelUsage: [opus({ cacheWrite: M })] } });
    assert.deepEqual([usage().savedUsd, usage().savedRequests], [-1, 1]);
    book({ tokens: seen({ cacheRead: M }), cost: 0, acp: { modelUsage: [opus({ cacheRead: M })] } });
    book({ model: "mystery", tokens: seen({ cacheRead: M }), cost: 0 });
    assert.deepEqual([usage().savedUsd, usage().savedRequests, usage().requests], [2.8, 2, 3]);
    // By the models that ran, an unpriced one said so.
    assert.deepEqual(Object.keys(usage().byModel), ["claude-opus-5-6", "mystery"]);
    assert.deepEqual([usage().byModel.mystery.listUnpricedRequests, usage().unpriced], [1, 0], "a plan paid $0 for it, which is known");
  });

  // (fails before: yes — the note stayed for good once a price was set)
  test("the note on a missing price goes once a call of that model has one", () => {
    const { id, usage } = start();
    const up = { id: "p", type: "anthropic-compatible", baseUrl: "https://p.example.test" };
    const book = (/** @type {any} */ model, /** @type {any} */ table) => memory.spendAdd(id, ledgerEntry(closed({ model, billing: "metered", tokens: seen({ input: 10 }) }, up, table).rec, { ...up, pricing: table }, true));
    book("new-1", null);
    assert.deepEqual(usage().missing, { model: "new-1", upstream: "p", reason: "price" });
    book("claude-opus-5-6", null);
    assert.equal(usage().missing?.model, "new-1", "another model's price is no word on it");
    book("new-1", { "new-1": { input: 1, output: 2 } });
    assert.equal(usage().missing, undefined);
  });

  // (fails before: yes — an older chat said $0.00 for good)
  test("a ledger begun before the count is worked out once, from what its turns kept", () => {
    const { id } = start();
    const a = memory.archive;
    const cfg = { upstreams: [CLAUDE] };
    const facts = [
      { model: "opus-xhigh", agentModel: "claude-opus-5-6", calls: 1, listUsd: 3, tokens: seen({ cacheRead: 9 * M, cacheWrite: 100_000, cacheSeen: 9_100_000 }), models: [opus({ cacheRead: 9 * M, cacheWrite: 100_000 })] },
      { model: "mystery", agentModel: null, calls: 1, listUsd: null, tokens: seen({ cacheRead: M, cacheSeen: M }), models: null },
      { model: "claude-sonnet-5-6", agentModel: null, calls: 2, listUsd: 1, tokens: seen({ cacheRead: M, cacheSeen: M }), models: null },
    ];
    for (const f of facts) a.mergeTurnMeta(a.beginTurn(id, { requestId: `r-${f.model}`, model: f.model, upstream: "claude-code", userMessage: { role: "user", content: f.model } }).turnId, { facts: f });
    a.mergeMeta(id, { spend: { usd: 0, listUsd: 4, savedUsd: 0, requests: 4, cacheReadTokens: 11 * M, by: [{ agent: null, provider: "claude-code", model: "opus-xhigh" }], last: { ttlMs: HOUR } } });
    const read = usageOf(withSavings(a, cfg, a.getChain(id)));
    // Opus: 9M × $3.80 − 100K × $4 for an hour; Sonnet: 1M × ($2 − $0.10).
    assert.deepEqual([read.savedUsd, read.savedRequests, read.requests], [35.7, 3, 4]);
    assert.deepEqual(a.getChain(id).meta.spend.savedRequests, 3, "written, so the next read asks no turn");
    memory.spendAdd(id, ledgerEntry(closed({ tokens: seen({ cacheRead: M }), cost: 0, acp: { modelUsage: [opus({ cacheRead: M })] } }).rec, CLAUDE, true));
    const after = usageOf(a.getChain(id));
    assert.deepEqual([after.savedUsd, after.savedRequests], [39.5, 4], "and the next call goes on from there");
    // Until it is worked out, a call adds to it uncounted, and the read then counts them all.
    a.mergeMeta(id, { spend: { requests: 1, savedUsd: 0 } });
    memory.spendAdd(id, ledgerEntry(closed({ tokens: seen({ cacheRead: M }), cost: 0, acp: { modelUsage: [opus({ cacheRead: M })] } }).rec, CLAUDE, true));
    assert.equal(usageOf(a.getChain(id)).savedRequests, undefined);
    // A fork's first turns are copies, which the chat they came from paid for.
    const fork = a.getChain(id);
    assert.equal(usageOf(withSavings({ ...a, turnFactsOf: a.turnFactsOf.bind(a), updateMeta: () => null }, cfg, { ...fork, meta: { ...fork.meta, fork: { atTurn: 3 } } })).savedUsd, 0);
  });
});
