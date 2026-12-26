// @ts-check
// HarnessV3-Launch LD-D9 (2026-10-03): the agent loop's synthetic entry (`__agent__`) is how a turn enters the
// pipeline, not a provider, and a command Filament answers itself calls no model. The tour found Usage listing
// "__agent__ — removed" as an upstream and counting those answers as requests (9 for 6 model calls), and Home's Latest
// showing "__agent__ / null". Now Usage counts model calls alone, and the console names the entries in words.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";
import { UsageStore } from "../src/services/records.js";
import { localDay } from "../src/services/daily-usage.js";
import { upstreamWords } from "../src/ui/lib/format.js";
import { removeTreeSync } from "../src/files/remove-tree.js";
import { removeDirs } from "./helpers/wait.js";

describe("Usage counts model calls, not the loop's way in", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  /** @type {string} */
  let root;
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-usage-synthetic-"));
    up = await fakeUpstream((call) => (call.kind === "anthropic" ? anthropicReply("all done", { model: String(call.body?.model || "m"), usage: { input_tokens: 100, output_tokens: 7 } }) : undefined));
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "Acme", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
    try {
      await removeDirs(root);
    } catch {}
  });

  // (fails before: the command's answer was counted as a request — 4 for 3 model calls)
  test("three agent turns and a command: three model calls on the provider's row, no row for the entry or the command", async () => {
    const created = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "agent/brain-model", preset: "plain" } });
    const id = String((await created.json()).id);
    up.reset();
    for (const content of ["one", "/help", "two", "three"]) {
      const r = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: false } });
      assert.equal(r.status, 200);
      await r.text();
    }
    const calls = up.received.filter((c) => c.kind === "anthropic").length;
    assert.equal(calls, 3, "one model call per model turn; Filament answered /help itself");
    const days = await (await shim.api("/api/usage/days?limit=3")).json();
    const rows = days.total?.rows || [];
    assert.deepEqual(rows.filter((/** @type {any} */ r) => String(r.upstream).startsWith("__")).map((/** @type {any} */ r) => r.upstream), [], "no synthetic upstream is a row of Usage");
    assert.equal(days.total.requests, calls, `Usage counts the model calls (${days.total.requests} counted for ${calls} calls)`);
    const m = rows.find((/** @type {any} */ r) => r.upstream === "m");
    assert.equal(m?.requests, calls);
    assert.equal(m?.output, 21, "and their tokens, once");
  });
});

// The days Usage keeps are counted as each record lands, through the store's filter: what a turn writes besides its
// model calls — its parent, the commands' answers, the doors' errors — is no call.
describe("the days Usage keeps count model calls alone", () => {
  const ts = new Date().toISOString();
  const today = localDay();
  const tick = { id: "t1", ts, status: "ok", model: "brain-model", upstream: "m", upstreamModel: "brain-model", source: "agent-tick", agentOf: "p1", tokens: { input: 100, output: 7 }, cost: 0.001, totalMs: 900 };
  const lines = [
    { id: "p1", ts, status: "ok", model: "agent/brain-model", upstream: "agent-loop", upstreamModel: "brain-model", source: "agent-loop", agent: { status: "done", rounds: 1 }, tokens: { input: 100, output: 7 }, cost: 0.001, totalMs: 1000 },
    tick,
    { id: "h1", ts, status: "ok", model: "agent/brain-model", upstream: "m", upstreamModel: null, memory: { command: true }, tokens: {}, totalMs: 3 },
    { id: "r1", ts, status: "ok", model: "agent/brain-model", upstream: "__agent__", upstreamModel: null, local: true, memory: { command: true }, tokens: {}, totalMs: 4 },
    { id: "e1", ts, status: "error", model: "agent/brain-model", upstream: "__agent__", upstreamModel: "brain-model", tokens: {}, totalMs: 2 },
  ];
  test("a turn's lines count as the one model call they hold: the tick alone", async () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-usage-days-"));
    const s = new UsageStore({ dataDir: dir, options: { logFile: "", broadcast: false } });
    try {
      for (const r of lines) s.dailyStore.add(r);
      const day = s.dailyStore.aggregate({ from: today, to: today });
      assert.equal(day.requests, 1, `one model call (${day.requests} counted)`);
      assert.deepEqual(day.rows.map((/** @type {any} */ r) => [r.upstream, r.requests, r.output]), [["m", 1, 7]]);
    } finally {
      await s.flush();
      removeTreeSync(dir);
    }
  });
});

// (fails before: none of these existed — the table printed "__agent__ / null" and "m / null", a row per call)
describe("the console says where a request went, and draws a turn as one row", () => {
  test("Filament's own ids read in words; a provider's stays its id", () => {
    assert.equal(upstreamWords("__agent__"), "Filament agent loop");
    assert.equal(upstreamWords("agent-loop"), "Filament agent loop", "the loop turn's own record");
    assert.equal(upstreamWords("zai"), null);
    assert.equal(upstreamWords("toString"), null, "only the table's own keys");
    assert.equal(upstreamWords(null), null);
  });
});
