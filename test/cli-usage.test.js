// @ts-check
// `filament usage` (the owner's of 12-26): a range in words, one account or model, the figures in lines or a
// spreadsheet — over a scripted client, and over a real Filament's own answer.
import { test, after, before, describe } from "node:test";
import assert from "node:assert/strict";
import { startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";
import { usageRead } from "../src/cli/usage.js";
import { runCli } from "../src/cli/main.js";

const table = (/** @type {any[][]} */ rows) => rows.map((r) => r.join(" | ")).join("\n");
const row = (/** @type {any} */ o) => ({ requests: 1, input: 10, output: 5, cacheRead: 100, cacheWrite: 0, cost: 0, costN: 1, listCost: 0.5, listCostN: 1, planListCost: 0.5, ...o });
const answer = (/** @type {any[]} */ rows) => ({
  from: "2026-12-22T14:30", to: null, zone: "Asia/Karachi", whole: ["2026-12-22"], kept: { first: "2026-12-01" },
  every: { accounts: ["claude-code", "m"], models: ["opus-xhigh", "opus-high", "haiku"] },
  accounts: { "claude-code": { name: "Claude Code · Work" }, m: { name: "Anthropic" } },
  cache: { usd: 1234.5 },
  total: { ...rows.reduce((t, r) => { for (const k of Object.keys(t)) t[k] += r[k]; return t; }, { requests: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, costN: 0, listCost: 0, listCostN: 0, planListCost: 0 }), rows },
});

test("the range goes as it was typed, an account by its name, a model at every effort; the figures come in lines", async () => {
  /** @type {string[]} */
  const asked = [];
  const client = { get: async (/** @type {string} */ path) => (asked.push(path), path.includes(".csv") ? { text: "day,upstream\n2026-12-22,m\n" } : answer([row({ upstream: "claude-code", model: "opus-xhigh" }), row({ upstream: "claude-code", model: "opus-high" })])) };
  const said = await usageRead(client, ["since", "tuesday", "14:30"], { account: "claude code · work", model: "opus" }, { table });
  assert.deepEqual(asked, ["/usage/breakdown?range=since+tuesday+14%3A30", "/usage/breakdown?range=since+tuesday+14%3A30&account=claude-code&model=opus-xhigh&model=opus-high"]);
  assert.deepEqual(said.text.split("\n").slice(0, 5), [
    "2026-12-22 14:30 to now, Asia/Karachi: 2 calls, 230 tokens",
    "Paid $0.00. At list price $1.00, $1.00 of it covered by plans. The cache saved $1,234.50.",
    "",
    "ACCOUNT | CALLS | NEW INPUT | CACHE READ | CACHE WRITE | OUTPUT | PAID | LIST PRICE",
    "Claude Code · Work | 2 | 20 | 200 | 0 | 10 | $0.00 | $1.00",
  ]);
  assert.match(said.text, /\n2026-12-22 is counted whole: the times of its calls were not kept\.$/);
  assert.deepEqual(await usageRead(client, [], { csv: true }, { table }), { text: "day,upstream\n2026-12-22,m", json: null });
  await assert.rejects(usageRead(client, [], { model: "gpt" }, { table }), /no call of this range ran on "gpt": opus-xhigh, opus-high, haiku/);
  await assert.rejects(usageRead({ get: async () => ({ total: {} }) }, [], {}, { table }), /older than this command/);
});

describe("over a real Filament", () => {
  /** @type {any} */ let up;
  /** @type {any} */ let app;
  before(async () => {
    up = await fakeUpstream(async () => anthropicReply("ok.", { model: "m-1" }));
    app = await startApp({ configure: (/** @type {any} */ cfg) => {
      cfg.upstreams = [{ id: "m", name: "Acme", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
      cfg.routes = [{ match: "m-1", upstream: "m", upstreamModel: "{model}", enabled: true }];
    } });
  });
  after(async () => { await app.stop(); await up.close(); });

  test("filament usage last hour counts the call just made, and a range it cannot read is said in words", async () => {
    const r = await app.api("/v1/messages", { method: "POST", headers: { "anthropic-version": "2023-06-01" }, body: { model: "m-1", max_tokens: 5, messages: [{ role: "user", content: "hi" }] } });
    assert.equal(r.status, 200, await r.text());
    /** @type {string[]} */
    const out = [];
    /** @type {string[]} */
    const err = [];
    const run = (/** @type {string[]} */ argv) => runCli(argv, { dataDir: app.dataDir, out: (s) => void out.push(s), err: (s) => void err.push(s) });
    assert.equal(await run(["usage", "last", "hour"]), 0, err.join("\n"));
    assert.match(out.join("\n"), / to now, .+: 1 call, \d+ tokens\n/);
    assert.match(out.join("\n"), /\nAcme +1 /);
    assert.notEqual(await run(["usage", "since", "someday"]), 0);
    assert.match(err.join("\n"), /“someday” is no day or time I can read\./);
  });
});
