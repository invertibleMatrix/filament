// @ts-check
// Cursor through its SDK (adapters/agents/cursor-sdk.js) in a harness chat: Filament's thread tool reaches it as a
// custom tool from the list every coding agent's session reads (agent-tools.js), beside the envelope its letters go by,
// and its call starts a linked chat whose first turn is the brief (the owner's of 12-02: every coding agent works with
// what is new in Filament).
import "./helpers/clean-env.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startApp } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";

const FAKE = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-cursor-sdk.mjs")).href;
const root = mkdtempSync(join(tmpdir(), "filament-sdk-thread-"));
const logFile = join(root, "sdk.log");
const S = (/** @type {string} */ id) => `/api/sessions/${encodeURIComponent(id)}`;
/** @type {Awaited<ReturnType<typeof startApp>>} */
let shim;
/** What the fake SDK was sent, in order. @returns {any[]} */
const events = () => (existsSync(logFile) ? readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
/** A message's words, its text blocks alone. @param {any} m */
const textOf = (m) => (typeof m?.content === "string" ? m.content : (Array.isArray(m?.content) ? m.content : []).map((/** @type {any} */ b) => (b?.type === "text" ? b.text : "")).join(""));

before(async () => {
  process.env.FAKE_SDK_LOG = logFile;
  shim = await startApp({
    configure: (cfg) => {
      cfg.upstreams = [{ id: "csdk", name: "Cursor SDK", type: "cursor-sdk", apiKey: "ck-test", acp: { cwdDefault: root, permissions: "allow-all", hints: false, clientBridge: "prompts" } }];
      cfg.routes = [{ match: "csdk/*", upstream: "csdk", upstreamModel: "{1}", format: "auto" }];
    },
    overrides: { cursorSdkLoader: () => import(FAKE) },
  });
});
after(async () => {
  await shim?.stop();
  delete process.env.FAKE_SDK_LOG;
  await removeDirs(root);
});

// (fails before: no — a guard: Cursor's SDK takes Filament's tools as custom tools, and no test started a thread from it)
test("a harness chat on Cursor's SDK is handed thread and envelope, and its call of thread starts a linked chat whose first turn is the brief", async () => {
  const made = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "csdk/grok-4.6", preset: "plain" } });
  assert.equal(made.status, 200, await made.clone().text());
  const id = String((await made.json()).id);
  const r = await shim.api(`${S(id)}/turns`, { method: "POST", body: { content: `~ctool thread ${JSON.stringify({ title: "Advisor", brief: "Review each diff I send you." })}`, stream: false, sendAsIs: true } });
  assert.equal(r.status, 200, await r.clone().text());
  assert.match(textOf(await r.json()), /ctool:Started the thread "Advisor" \(\w+\) on \S+ in \S+, sharing this chat's files as it is not in a git repository: it reads your brief now\./);
  const handed = events().find((e) => (e.event === "create" || e.event === "send") && Array.isArray(e.customTools) && e.customTools.includes("thread"))?.customTools || [];
  assert.ok(handed.includes("thread") && handed.includes("envelope"), `its custom tools: ${handed.join(", ")}`);
  const archive = /** @type {any} */ (shim.app).memory.archive;
  const [t] = archive.threadsOf(id).started.map(String);
  assert.ok(t, "linked to its starter");
  assert.equal(archive.threadsOf(t).from, id);
  const first = await until(
    async () => {
      const turns = /** @type {any} */ (await (await shim.api(`${S(t)}/transcript`)).json()).turns;
      return turns?.[0]?.final ? turns[0] : null;
    },
    "the thread's first turn",
    { timeoutMs: 20_000 },
  );
  assert.deepEqual(first.brief, { from: id });
});
