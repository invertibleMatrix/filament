// @ts-check
// What a coding agent's own account brings by itself — claude.ai's connectors, skills and plugins into Claude Code, the
// ChatGPT account's apps into Codex — stays out of a chat until `plugins.accounts` is on for it: one row among the
// connectors, switched at every place as theirs are, for every agent.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { runCli } from "../src/cli/main.js";
import { accountsRow } from "../src/services/mcp-servers.js";
import { asksLess } from "../src/services/session-settings.js";
import { createMcpServers } from "../src/app/sessions/mcp-servers.js";
import { claudeAccountToolsOff } from "../src/adapters/agents/acp/toolset.js";
import { FAKE_ACP_AGENT, FIXTURES, anthropicReply, copyFakeAcp, fakeUpstream, pairedAgents, startApp } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";
import { callsIn } from "./helpers/fake-calls.js";
import { NODE } from "./helpers/runtime.js";

/** The fake agent under the program name Claude Code's adapter has. @param {string} dir */
function claudeProgram(dir) {
  const win = process.platform === "win32";
  mkdirSync(dir);
  if (win) {
    copyFakeAcp(dir);
    writeFileSync(join(dir, "claude-agent-acp.cmd"), `@"%~dp0\\node.exe" "%dp0%\\fake-acp-agent.mjs" %*\r\n`);
  } else {
    writeFileSync(join(dir, "claude-agent-acp"), `#!/bin/sh\nexec "${NODE}" "${FAKE_ACP_AGENT}" "$@"\n`);
    chmodSync(join(dir, "claude-agent-acp"), 0o755);
  }
  return join(dir, win ? "claude-agent-acp.cmd" : "claude-agent-acp");
}

describe("what an agent's own account brings, off until switched on", () => {
  test("the narrowest place that says something has the word", () => {
    const on = (/** @type {any[]} */ ...layers) => accountsRow(layers).on;
    assert.equal(on(), false);
    assert.equal(on({ at: "global", value: true }), true);
    assert.equal(on({ at: "global", value: true }, { at: "project", value: false }), false);
    assert.equal(on({ at: "global", value: undefined }, { at: "session", value: true }), true);
  });

  test("switched on, or its word taken back to a layer that may have it on, it is the person's to press; off is not", () => {
    for (const change of [{ patch: { plugins: { accounts: true } } }, { unset: ["plugins.accounts"] }, { unset: ["plugins"] }, { patch: { "plugins.accounts": null } }]) assert.equal(asksLess(change), true, JSON.stringify(change));
    assert.equal(asksLess({ patch: { plugins: { accounts: false } } }), false);
  });

  test("a pack's word on it stands under the person's own, in the list and at each place", () => {
    /** @type {any} */
    const defaults = {};
    const servers = createMcpServers({
      sessions: /** @type {any} */ ({ patchDefaults: (/** @type {any} */ b) => { for (const k of b.unset || []) delete defaults[k]; Object.assign(defaults, b.patch); } }),
      memory: { archive: { getProject: () => null, spaceOf: () => null, projectLayers: () => [], chainLayers: () => [] } },
      config: { get: () => ({ sessions: { defaults } }) }, home: "/home/me", ownName: () => null, pack: /** @type {any} */ ({ settings: { "plugins.accounts": true }, start: (/** @type {any} */ spec) => ({ spec, unset: [] }) }),
    });
    const at = () => [servers.list("all").accounts.on, servers.whereAll().states["agent-accounts"].all.on];
    assert.deepEqual(at(), [true, true]);
    servers.put("all", "agent-accounts", { enabled: false });
    assert.deepEqual([defaults, at()], [{ "plugins.accounts": false }, [false, false]], "off is kept, not taken for what stands beneath");
    servers.put("all", "agent-accounts", { enabled: true });
    assert.deepEqual([defaults, at()], [{}, [true, true]]);
  });

  test("Claude Code: its synced plugins go by name with its skills and connectors; one whose record cannot be read names none", () => {
    const env = { CLAUDE_CONFIG_DIR: "/home/me/.claude" };
    const at = (/** @type {string} */ p) => p.replaceAll("\\", "/");
    const list = (/** @type {string} */ dir) => ({ "/home/me/.claude/plugins/synced": ["acc1", "acc2"] })[at(dir)] || [];
    const read = (/** @type {string} */ file) => {
      if (at(file) === "/home/me/.claude/plugins/synced/acc1/manifest.json") return { plugins: [{ name: "figma" }, { name: "asana" }, {}] };
      throw new Error("no such file");
    };
    assert.deepEqual(claudeAccountToolsOff({ env, list, read }), { disableClaudeAiConnectors: true, enabledPlugins: { "asana@synced": false, "figma@synced": false } });
  });
});

describe("the row and its switch, through the app", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  /** The device of another machine's agents. */
  let laptop = "";
  let root = "", projDir = "";
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-agent-accounts-"));
    projDir = join(root, "project");
    mkdirSync(projDir);
    writeFileSync(join(projDir, "a.txt"), "a\n");
    up = await fakeUpstream(() => anthropicReply("ok", { model: "m-1", usage: { input_tokens: 10, output_tokens: 5 } }));
    shim = await startApp({
      configure: (cfg, { dataDir }) => {
        laptop = pairedAgents(dataDir);
        cfg.upstreams = [
          { id: "own", name: "own", type: "acp", acp: { command: claudeProgram(join(root, "claude")), env: { FAKE_ACP_CALLS: join(root, "own.jsonl"), FAKE_ACP_CLAUDE: "1", FAKE_ACP_MCP_CAPS: "http", CLAUDE_CONFIG_DIR: join(root, "account") }, cwdDefault: projDir, permissions: "allow-all", hints: false } },
          { id: "byNode", name: "Claude by node", type: "acp", acp: { command: NODE, args: [FAKE_ACP_AGENT], env: { FAKE_ACP_CALLS: join(root, "node.jsonl"), FAKE_ACP_CLAUDE: "1", FAKE_ACP_MCP_CAPS: "http", CLAUDE_CONFIG_DIR: join(root, "account") }, cwdDefault: projDir, permissions: "allow-all", hints: false } },
          { id: "old", name: "Old Claude", type: "acp", acp: { command: claudeProgram(join(root, "old")), env: { FAKE_ACP_CALLS: join(root, "old.jsonl"), FAKE_ACP_CLAUDE: "1", FAKE_ACP_CLAUDE_VERSION: "0.80.0", FAKE_ACP_MCP_CAPS: "http", CLAUDE_CONFIG_DIR: join(root, "account") }, cwdDefault: projDir, permissions: "allow-all", hints: false } },
          { id: "cx", name: "Codex", type: "codex", acp: { command: NODE, args: [join(FIXTURES, "fake-codex-app-server.mjs")], env: { FAKE_CODEX_CALLS: join(root, "cx.jsonl") }, cwdDefault: projDir, permissions: "allow-all" } },
          { id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true, pricing: { "m-1": { input: 1, output: 1, contextTokens: 200000 } } },
        ];
        cfg.routes = [
          { match: "own/*", upstream: "own", upstreamModel: "{1}", enabled: true },
          { match: "node/*", upstream: "byNode", upstreamModel: "{1}", enabled: true },
          { match: "old/*", upstream: "old", upstreamModel: "{1}", enabled: true },
          { match: "cx/*", upstream: "cx", upstreamModel: "{1}", enabled: true },
          { match: "m-1", upstream: "m", upstreamModel: "{model}", enabled: true },
        ];
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
    await removeDirs(root);
  });
  /** @param {string} path @param {any} [init] */
  const json = async (path, init) => (await shim.api(path, init)).json();
  const open = async (/** @type {string} */ model) => String((await json("/api/sessions", { method: "POST", body: { cwd: projDir, model, preset: "plain" } })).id);
  const say = async (/** @type {string} */ id, /** @type {string} */ content) => {
    const res = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: false } });
    assert.equal(res.status, 200, await res.clone().text());
    return shim.record(String(res.headers.get("x-filament-request-id")));
  };
  const cli = async (/** @type {string[]} */ ...argv) => {
    /** @type {string[]} */
    const out = [];
    const term = { stdin: new PassThrough(), stdout: new PassThrough(), isTTY: false, env: {} };
    const code = await runCli(["library", "connectors", ...argv], { dataDir: shim.dataDir, term: /** @type {any} */ (term), out: (/** @type {string} */ s) => void out.push(s), err: (/** @type {string} */ s) => void out.push(s) });
    return { code, text: out.join("\n") };
  };
  const list = (scope = "all") => json(`/api/mcp-servers?scope=${encodeURIComponent(scope)}`);
  const put = (/** @type {string} */ scope, /** @type {any} */ body) => shim.api(`/api/mcp-servers/${encodeURIComponent(scope)}/agent-accounts`, { method: "PUT", body });

  test("a row of its own beside the servers, switched for all chats and one chat, taken back by each; the CLI too", async () => {
    const id = await open("own/fake-a");
    const first = await list();
    assert.deepEqual([first.accounts.name, first.accounts.on, first.accounts.from], ["agent-accounts", false, "builtin"]);
    assert.ok(!first.servers.some((/** @type {any} */ s) => s.name === "agent-accounts"), "no server of Filament's");
    assert.equal((await put("all", { enabled: true })).status, 200);
    assert.equal((await list()).accounts.on, true);
    const chat = `chat:${id}`;
    assert.equal((await list(chat)).accounts.on, true);
    assert.equal((await put(chat, { enabled: false })).status, 200, "off for one chat");
    assert.deepEqual([(await list(chat)).accounts.on, (await list()).accounts.on], [false, true]);
    const where = await cli("where", "agent-accounts");
    assert.match(where.text, /all chats/i, where.text);
    assert.equal((await cli("inherit", "agent-accounts", "--chat", id)).code, 0);
    assert.equal((await list(chat)).accounts.on, true);
    assert.equal((await cli("off", "agent-accounts")).code, 0);
    assert.equal((await list()).accounts.on, false);
    assert.match((await cli("list")).text, /agent-accounts is what your claude\.ai and ChatGPT accounts add to Claude Code and Codex by themselves: off here\./);
    assert.equal((await put("all", { command: "node" })).status, 400, "nothing of it is set but its switch");
    assert.equal((await shim.api("/api/mcp-servers/all/mine", { method: "PUT", body: { name: "agent-accounts", command: "node" } })).status, 409, "no server may take its name");
  });

  test("Claude Code opens without them, and again with them once switched on for its chat; Codex the same", async () => {
    const sessions = (/** @type {string} */ file) => callsIn(join(root, file)).filter((c) => /^(session|thread)\/(new|load|resume|start)/.test(String(c.method))).map((c) => JSON.stringify(c));
    const offAt = { "own.jsonl": /disableClaudeAiConnectors\\*":\s*true/, "node.jsonl": /disableClaudeAiConnectors\\*":\s*true/, "cx.jsonl": /features\.apps\\*":\s*false/ };
    for (const [file, model] of /** @type {const} */ ([["own.jsonl", "own/fake-a"], ["node.jsonl", "node/fake-a"], ["cx.jsonl", "cx/gpt-5.5"]])) {
      const id = await open(model);
      await say(id, "one");
      assert.match(sessions(file).at(-1) || "", offAt[file], file);
      const opened = sessions(file).length;
      await say(id, "two");
      assert.equal(sessions(file).length, opened, "the same switch opens nothing again");
      assert.equal((await put(`chat:${id}`, { enabled: true })).status, 200);
      await say(id, "three");
      assert.ok(sessions(file).length > opened, `${file}: opened again`);
      assert.doesNotMatch(sessions(file).at(-1) || "", offAt[file], file);
    }
  });

  test("an adapter too old to take a session's settings: the turn's record says what it may still bring", async () => {
    const notes = (/** @type {any} */ rec) => [...(rec.changes || []), ...(rec.priorChanges || [])].join("\n");
    const id = await open("old/fake-a");
    assert.match(notes(await say(id, "one")), /Old Claude may bring its claude\.ai account's connectors, skills and plugins into this chat, which has them off/);
    assert.doesNotMatch(notes(await say(await open("own/fake-a"), "one")), /may bring its claude\.ai/);
  });

  test("a sub-agent another machine started here never has them, whatever this machine's chats have", async () => {
    assert.equal((await put("all", { enabled: true })).status, 200);
    const id = await open("own/fake-a");
    /** @type {any} */ (shim.app.memory).archive.mergeMeta(id, { agentDevice: laptop, agentWorker: true });
    await say(id, "one");
    const opened = callsIn(join(root, "own.jsonl")).filter((c) => c.method === "session/new").at(-1);
    assert.match(JSON.stringify(opened), /"disableClaudeAiConnectors":true/);
    assert.equal((await put("all", { enabled: false })).status, 200);
  });
});
