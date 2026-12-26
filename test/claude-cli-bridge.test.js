// @ts-check
// Claude Code's own CLI of Filament's, as the bridge starts the adapter with it (adapters/agents/claude-cli.js; the
// owner's of 12-22): every start of Claude Code's adapter — its model listing, a turn's process — is named the CLI by
// CLAUDE_CODE_EXECUTABLE once an install of it under way is done; an account that names its own keeps it; another
// agent is named nothing. The fake agent under the adapter's name logs the variable as each start sees it.
// (fails before: yes — the bridge started the adapter with the account's variables alone)
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AcpBridge } from "../src/adapters/agents/acp/bridge.js";
import { copyFakeAcp } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";
import { NODE } from "./helpers/runtime.js";

const FAKE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-acp-agent.mjs");
const VAR = "CLAUDE_CODE_EXECUTABLE";
const MINE = "C:/Filament/agents/claude-code-cli/2.1.354/program/package/claude.exe";

describe("the bridge names Filament's CLI to each start of Claude Code's adapter", () => {
  /** @type {string} */
  let dir;
  /** @type {string} */
  let command;
  let n = 0;
  before(() => {
    dir = mkdtempSync(join(tmpdir(), "filament-cli-bridge-"));
    // The fake under the name of Claude Code's adapter, so Filament takes it for Claude Code.
    if (process.platform === "win32") {
      copyFakeAcp(dir);
      writeFileSync(join(dir, "claude-agent-acp.cmd"), `@ECHO off\r\nSET dp0=%~dp0\r\n"${NODE}" "%dp0%\\fake-acp-agent.mjs" %*\r\n`);
      command = join(dir, "claude-agent-acp.cmd");
    } else {
      writeFileSync(join(dir, "claude-agent-acp"), `#!/bin/sh\nexec "${NODE}" "${FAKE}" "$@"\n`);
      chmodSync(join(dir, "claude-agent-acp"), 0o755);
      command = join(dir, "claude-agent-acp");
    }
  });
  after(async () => {
    await removeDirs(dir);
  });

  /**
   * An account whose starts log the variable to a file of its own. @param {Record<string, string>} [env] @param {string} [cmd]
   * @returns {{ up: any, starts: () => (string | null)[] }}
   */
  const account = (env = {}, cmd = command) => {
    const log = join(dir, `env-${n}.log`);
    const up = {
      id: `cc${n++}`,
      name: "Claude Code",
      type: "acp",
      acp: { command: cmd, args: cmd === NODE ? [FAKE] : [], env: { FAKE_ACP_CONFIG: "1", FAKE_ACP_ENVLOG: log, FAKE_ACP_ENVNAMES: VAR, ...env }, cwdDefault: dir, permissions: "allow-all", modelSelection: "session" },
    };
    const starts = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split(/\r?\n/).map((l) => JSON.parse(l)[VAR]) : []);
    return { up, starts };
  };
  /** A stand-in of the server's CLI: an install under way that ends at `done`, the waits it saw. */
  const cliStandIn = () => {
    /** @type {(() => void) | null} */
    let finish = null;
    let installed = false;
    const waits = { n: 0 };
    const going = new Promise((/** @type {(v?: void) => void} */ r) => (finish = () => ((installed = true), r())));
    const cli = {
      ready: async () => {
        waits.n++;
        await going;
      },
      envFor: (/** @type {string} */ _command, /** @type {Record<string, unknown> | undefined} */ env) => (installed && !(env && Object.hasOwn(env, VAR)) ? { [VAR]: MINE } : {}),
      view: () => ({ version: "2.1.354", installed, installing: !installed, failed: null, folder: "" }),
      ensure: async () => {},
      installed: () => null,
    };
    return { cli, waits, done: () => /** @type {() => void} */ (finish)() };
  };
  const body = { model: "m", max_tokens: 100, messages: [{ role: "user", content: "hello" }] };

  test("its model listing and a turn's process wait for the install under way, then are named the CLI", async () => {
    const b = /** @type {any} */ (new AcpBridge(/** @type {any} */ ({ log: () => {} })));
    const s = cliStandIn();
    b.claudeCli = s.cli;
    const { up, starts } = account();
    try {
      const listing = b.listModels(up, { force: true });
      await new Promise((r) => setTimeout(r, 300));
      assert.deepEqual(starts(), [], "no start while the CLI installs");
      s.done();
      await listing;
      assert.deepEqual(starts(), [MINE], "the listing's start");
      await b.run({ upstream: up, modelId: "sonnet", format: "anthropic", body, conversationId: "T" });
      assert.ok(starts().length >= 2 && starts().every((v) => v === MINE), JSON.stringify(starts()));
      assert.ok(s.waits.n >= 2, "each start waited on it");
    } finally {
      b.shutdown();
    }
  });

  test("an account that names its own CLI keeps it; another agent is named nothing", async () => {
    const b = /** @type {any} */ (new AcpBridge(/** @type {any} */ ({ log: () => {} })));
    const s = cliStandIn();
    s.done();
    b.claudeCli = s.cli;
    const own = account({ [VAR]: "D:/mine/claude.exe" });
    const other = account({}, NODE);
    try {
      await b.listModels(own.up, { force: true });
      assert.deepEqual(own.starts(), ["D:/mine/claude.exe"]);
      await b.listModels(other.up, { force: true });
      assert.deepEqual(other.starts(), [null]);
    } finally {
      b.shutdown();
    }
  });
});
