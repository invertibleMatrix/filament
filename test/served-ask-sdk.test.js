// @ts-check
// Filament's ask on Cursor's SDK route (SS-08 there): the SDK answers every question of Cursor's own in a local run
// itself, refused ("Interactive questions are not supported in local SDK runs", read in @cursor/sdk 1.0.31), so Cursor's
// own goes off (cursor-sdk.js `CURSOR_OWN_ASK`) and a chat's main agent is served Filament's ask, whose card reaches the
// person and whose answer reaches the agent.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { FIXTURES, startApp, parseSse } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";

const CHOICES = { question: "Which database?", options: [{ label: "SQLite (recommended)", description: "one file" }, { label: "Postgres" }] };

describe("Filament's ask on Cursor's SDK route (SS-08)", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  const root = mkdtempSync(join(tmpdir(), "filament-served-ask-sdk-"));
  const projDir = join(root, "project");
  const sdkLog = join(root, "sdk.jsonl");
  before(async () => {
    mkdirSync(projDir);
    writeFileSync(join(projDir, "README.md"), "hello agent\n");
    process.env.FAKE_SDK_LOG = sdkLog;
    shim = await startApp({
      memory: true,
      configure: (cfg) => {
        cfg.upstreams = [{ id: "cursor", name: "Cursor", type: "cursor-sdk", apiKey: "ck-test", acp: { cwdDefault: projDir, permissions: "allow-all", hints: false } }];
        cfg.routes = [{ match: "cursor/*", upstream: "cursor", upstreamModel: "{1}", enabled: true }];
        cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
      },
      overrides: { cursorSdkLoader: () => import(pathToFileURL(join(FIXTURES, "fake-cursor-sdk.mjs")).href) },
    });
  });
  after(async () => {
    await shim.stop();
    delete process.env.FAKE_SDK_LOG;
    await removeDirs(root);
  });

  /** What the fake SDK logged, a JSON line each. @returns {any[]} */
  const logged = () => (existsSync(sdkLog) ? readFileSync(sdkLog, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  /** @param {string} runId @returns {Promise<any[]>} */
  const runEvents = async (runId) => (await (await shim.api(`/api/runs/${encodeURIComponent(runId)}/events?since=0&limit=5000`)).json()).events;
  /** @param {Response} res */
  const words = async (res) => {
    let said = "";
    for (const { event, data } of parseSse(await res.text())) if (event !== "filament_run" && data?.type === "content_block_delta") said += data.delta?.text ?? "";
    return said;
  };

  // (fails before: yes — the SDK route kept Cursor's own question, which its SDK refuses in every local run, and was
  // served none of Filament's: its question reached nobody)
  test("Cursor's own question is off, Filament's ask is given with its rule, its card reaches the person and the answer the agent", async () => {
    const made = await shim.api("/api/sessions", { method: "POST", body: { cwd: projDir, model: "cursor/grok-4.6", preset: "plain" } });
    assert.equal(made.status, 200, await made.clone().text());
    const id = String((await made.json()).id);
    const res = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content: `~ask ${JSON.stringify(CHOICES)}`, stream: true, runEvents: true } });
    assert.equal(res.status, 200);
    const runId = String(res.headers.get("x-filament-request-id"));
    const ask = await until(async () => (await runEvents(runId)).find((e) => e.type === "ask") || null, "the question on the card");
    assert.deepEqual([ask.kind, ask.waits, ask.form.from, ask.form.questions[0].prompt], ["question", true, "filament-ask", "Which database?"]);
    const r = await shim.api(`/api/runs/${encodeURIComponent(runId)}/answer`, { method: "POST", body: { ask: ask.id, outcome: "answered", answers: { answer: { chosen: ["Postgres"] } } } });
    assert.equal(r.status, 200, await r.clone().text());
    assert.match(await words(res), /ask:The developer answered your question \(ask 1\): "Postgres"/);
    const opened = logged().find((e) => e.event === "create");
    assert.ok(opened?.disallowedTools?.includes("askQuestion"), `Cursor's own question off: ${JSON.stringify(opened?.disallowedTools)}`);
    assert.ok(opened?.customTools?.includes("ask"), `Filament's ask given: ${JSON.stringify(opened?.customTools)}`);
    const sent = logged().find((e) => e.event === "send");
    assert.match(String(sent?.prompt || ""), /- Use Filament's ask when the decision is genuinely the developer's/, "its standing rules name it");
  });
});
