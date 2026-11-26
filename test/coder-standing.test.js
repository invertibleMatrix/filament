// @ts-check
// What a coding agent's own program leaves out of its session's start, Filament gives in its standing context
// (s4-standing): the loop's care with actions (SS-14) and the environment Filament captured as the chat began (SS-16),
// where the catalogue says its program gives neither (catalogues.js `agentOwnContext`) — Codex and Antigravity — and
// nothing of either where its own program says them (Claude Code). The environment is captured once a chat and kept on
// its chain: its bytes hold across turns and a restart. Codex: fixtures/fake-codex-app-server.mjs; Antigravity and
// Claude Code: fixtures/fake-acp-agent.mjs through a program of each one's name, as the catalogue knows them by it.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FIXTURES, TEST_ENVIRONMENT, startApp } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";
import { PROMPT } from "../src/app/agent/prompt.js";

const FAKE_ACP = join(FIXTURES, "fake-acp-agent.mjs");
const FAKE_CODEX = join(FIXTURES, "fake-codex-app-server.mjs");

describe("care with actions and the environment for an agent whose own program gives neither (s4-standing)", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  const root = mkdtempSync(join(tmpdir(), "filament-coder-standing-"));
  const projDir = join(root, "project");
  const dataDir = join(root, "data");
  const logs = { codex: join(root, "codex-calls.jsonl"), agy: join(root, "agy-seen.jsonl"), claude: join(root, "claude-seen.jsonl") };
  /** The captures made, by folder, in order: each one's clock says which it was. @type {string[]} */
  const captures = [];
  /** A capture that says which it was in its time: one taken again would read another. @param {string} folder */
  const capture = async (folder) => {
    captures.push(folder);
    const facts = await TEST_ENVIRONMENT(folder);
    return { ...facts, clock: { ...facts.clock, time: `09:${String(29 + captures.length).padStart(2, "0")}` } };
  };
  /** The fake beside a program named `name`, as the catalogue knows the agent by it (an npm shim on Windows). @param {string} name */
  const programNamed = (name) => {
    const dir = join(root, name);
    mkdirSync(dir);
    if (process.platform === "win32") {
      copyFileSync(FAKE_ACP, join(dir, "fake-acp-agent.mjs"));
      copyFileSync(join(FIXTURES, "person-words.mjs"), join(dir, "person-words.mjs"));
      writeFileSync(join(dir, `${name}.cmd`), `@"%~dp0\\node.exe" "%dp0%\\fake-acp-agent.mjs" %*\r\n`);
      return join(dir, `${name}.cmd`);
    }
    writeFileSync(join(dir, name), `#!/bin/sh\nexec "${process.execPath}" "${FAKE_ACP}" "$@"\n`);
    chmodSync(join(dir, name), 0o755);
    return join(dir, name);
  };
  /** @type {any[]} */
  let upstreams = [];
  /** The app on `dataDir`, kept for the next. */
  const start = () =>
    startApp({
      memory: true,
      dataDir,
      keep: true,
      environment: capture,
      configure: (cfg) => {
        cfg.upstreams = upstreams;
        cfg.routes = ["cx", "agycli", "claude"].map((u) => ({ match: `${u}/*`, upstream: u, upstreamModel: "{1}", enabled: true }));
        cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
        cfg.memory.engine = { ...(cfg.memory.engine || {}), autoInstall: false };
      },
    });
  before(async () => {
    mkdirSync(projDir);
    mkdirSync(dataDir);
    upstreams = [
      { id: "cx", name: "Codex", type: "codex", acp: { command: process.execPath, args: [FAKE_CODEX], env: { FAKE_CODEX_CALLS: logs.codex, FAKE_CODEX_HOOKS: "0" }, cwdDefault: projDir, permissions: "allow-all" } },
      { id: "agycli", name: "Antigravity", type: "acp", acp: { command: programNamed("agy"), args: [], env: { FAKE_ACP_AGY: "1", FAKE_ACP_SEEN: logs.agy }, cwdDefault: projDir, permissions: "allow-all", hints: false } },
      { id: "claude", name: "Claude", type: "acp", acp: { command: programNamed("claude-agent-acp"), args: [], env: { FAKE_ACP_CLAUDE: "1", FAKE_ACP_SEEN: logs.claude }, cwdDefault: projDir, permissions: "allow-all", hints: false } },
    ];
    shim = await start();
  });
  after(async () => {
    await shim?.stop();
    await removeDirs(root);
  });

  /** A harness session on a model. @param {string} model */
  const session = async (model) => {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: projDir, model, preset: "plain" } });
    assert.equal(r.status, 200, await r.clone().text());
    return String((await r.json()).id);
  };
  /** A harness turn, ended. @param {string} id @param {string} content */
  const turn = async (id, content) => {
    const res = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: false } });
    assert.equal(res.status, 200, await res.clone().text());
    await res.json();
  };
  /** @param {string} file @returns {any[]} */
  const lines = (file) => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  /** Codex's opens (thread/start, thread/resume), in order. */
  const codexOpens = () => lines(logs.codex).filter((c) => c.method === "thread/start" || c.method === "thread/resume");
  /** What Codex was prompted with, a turn each. */
  const codexPrompts = () => lines(logs.codex).filter((c) => c.method === "turn/start").map((c) => (c.params?.input || []).map((/** @type {any} */ i) => i.text || "").join(""));
  /** What reached an ACP fake's model: its system prompt where its session took one, and each prompt. @param {string} file */
  const acpSeen = (file) => lines(file).map((c) => String(c.text ?? c.system ?? ""));
  /** The block of a kind in a text, or null. @param {string} text @param {string} kind */
  const blockOf = (text, kind) => text.match(new RegExp(`<filament-context kind="${kind}">\\n[^]*?\\n</filament-context>`))?.[0] ?? null;

  // (fails before: yes — Codex's thread opened with neither: SS-14 and SS-16 "never sent")
  test("a Codex thread opens with the loop's care and the environment; the next turn says neither again, and a restart's thread holds the same bytes", async () => {
    const id = await session("cx/gpt-6-astra");
    await turn(id, "hello");
    const [first] = codexOpens();
    const dev = String(first?.params?.developerInstructions);
    const care = blockOf(dev, "care");
    assert.equal(care, `<filament-context kind="care">\n${PROMPT.headCare}\n${PROMPT.careLook}\n${PROMPT.careAsk}\n${PROMPT.care}\n</filament-context>`, dev);
    const env = blockOf(dev, "environment");
    assert.match(String(env), /^<filament-context kind="environment">\n# Environment\nCaptured when this session started: Monday 2026-01-05, 09:\d\d /);
    assert.ok(env?.includes("for the time now, ask your shell;"), "its shell is its own");
    assert.ok(!env?.includes("the bash tool runs") && !env?.includes("Filament, the harness you run in:"), "nothing of Filament's own shell tools or harness line");
    assert.ok(env?.includes(`- Working folder: ${projDir}`), String(env));

    await turn(id, "again");
    assert.ok(!codexPrompts().at(-1)?.includes('kind="environment"') && !codexPrompts().at(-1)?.includes('kind="care"'), "the same bytes: nothing said again");

    // Every capture reads a later time: one taken again for the chat would read another.
    await shim.stop();
    shim = await start();
    await turn(id, "after a restart");
    const opened = codexOpens().at(-1);
    assert.ok(opened && codexOpens().length > 1, "the thread opened again in Codex's new process");
    assert.equal(blockOf(String(opened.params?.developerInstructions), "environment"), env, "the chat's capture, kept on its chain: none taken again");
    assert.ok(!codexPrompts().at(-1)?.includes('kind="environment"'), "nothing changed to say");
  });

  // (fails before: yes — the same, for Antigravity)
  test("Antigravity's session opens with both; Claude Code's own program says them, and it is given neither", async () => {
    const agy = await session("agycli/gemini-test-high");
    await turn(agy, "hello");
    const heard = acpSeen(logs.agy).join("\n");
    assert.ok(blockOf(heard, "care")?.includes("never force-push"), heard.slice(0, 2000));
    assert.ok(blockOf(heard, "environment")?.includes("Captured when this session started"), heard.slice(0, 2000));

    const claude = await session("claude/sonnet");
    await turn(claude, "hello");
    const told = acpSeen(logs.claude).join("\n");
    assert.ok(told.includes('<filament-context kind="work">'), "the working rules stand: the fake saw Filament's context");
    assert.equal(blockOf(told, "care"), null);
    assert.equal(blockOf(told, "environment"), null);
  });
});
