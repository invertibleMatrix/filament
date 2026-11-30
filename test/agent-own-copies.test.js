// @ts-check
// u3-own: Filament's own copies of the catalogue's npm agents (Claude Code's adapter, Codex), which its updates move
// them to: a version installed into Filament's folder with no terminal (`installQuietly`, npm's stand-in on the test's
// PATH), its failure and its stop in words; the folders an update keeps (a version checked and waiting, the one moved
// from) surviving every sweep; and the card of an agent whose program is Filament's copy, here though no PATH has it.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createInstalls } from "../src/adapters/agents/installs.js";
import { createCodingAgents } from "../src/app/coding-agents.js";

const win = process.platform === "win32";
const FAKE_NPM = fileURLToPath(new URL("./fixtures/fake-npm.mjs", import.meta.url));
const CLAUDE_PKG = "@agentclientprotocol/claude-agent-acp";

/** Claude's adapter at a version, as an update installs it. @param {string} version @returns {import("../src/adapters/agents/installs.js").Installable} */
const claudeAt = (version) => ({ id: "claude-code", version, npx: { name: CLAUDE_PKG, version, args: [], env: {} }, uvx: null, binary: null });

/** @type {string} */
let root;
/** @type {Record<string, string | undefined>} */
const was = {};

before(() => {
  root = mkdtempSync(join(tmpdir(), "filament-own-copies-"));
  const bin = join(root, "bin");
  mkdirSync(bin);
  // npm on the test's PATH: its stand-in, as npm's shim on Windows (which Filament reads to run its script), a script elsewhere.
  writeFileSync(join(bin, "npm.mjs"), `import ${JSON.stringify(pathToFileURL(FAKE_NPM).href)};\n`);
  if (win) writeFileSync(join(bin, "npm.cmd"), `@ECHO off\r\nnode "%dp0%\\npm.mjs" %*\r\n`);
  else {
    writeFileSync(join(bin, "npm"), `#!/bin/sh\nexec "${process.execPath}" "${join(bin, "npm.mjs")}" "$@"\n`);
    chmodSync(join(bin, "npm"), 0o755);
  }
  for (const k of ["PATH", "APPDATA", "HOME", "FAKE_NPM_FAIL", "FAKE_NPM_WAIT"]) was[k] = process.env[k];
  // Nothing of the computer's own in reach: npm is its stand-in, and no agent's program is on the PATH, in npm's own
  // folder (Windows) or in ~/.local/bin.
  process.env.PATH = bin;
  process.env.APPDATA = join(root, "appdata");
  process.env.HOME = join(root, "home");
});
after(() => {
  for (const [k, v] of Object.entries(was)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  rmSync(root, { recursive: true, force: true });
});

/** A throwaway installs folder. */
const fresh = () => mkdtempSync(join(root, "installed-"));
const io = (/** @type {AbortSignal} */ signal = new AbortController().signal) => ({ say: () => {}, signal });

describe("an update's install, with no terminal", () => {
  test("a catalogue agent's npm package installs quietly into a folder of its own, its command found and its receipt settled", async () => {
    // (fails before: yes — an npm install ran only in a terminal the person saw, and a catalogue agent's only for the whole computer)
    const dir = fresh();
    const ins = createInstalls({ dir });
    const p = ins.plan(claudeAt("0.100.0"));
    assert.ok(p);
    assert.equal(p.folder, join(dir, "claude-code", "0.100.0"));
    const command = await ins.installQuietly(p, io());
    assert.equal(command, win ? join(p.folder, "claude-agent-acp.cmd") : join(p.folder, "bin", "claude-agent-acp"));
    assert.equal(ins.receipt("claude-code"), null, "installed aside, nothing names it yet");
    const r = ins.settle(p);
    assert.deepEqual([r.version, r.way, r.package, r.command], ["0.100.0", "npx", CLAUDE_PKG, command]);
    assert.deepEqual(ins.receipt("claude-code")?.version, "0.100.0");
  });

  test("a failed install says npm's own words; a stopped one ends with its stop", async () => {
    // (fails before: yes — as above)
    const ins = createInstalls({ dir: fresh() });
    const p = ins.plan(claudeAt("9.9.9"));
    assert.ok(p);
    process.env.FAKE_NPM_FAIL = "1";
    try {
      await assert.rejects(ins.installQuietly(p, io()), /couldn't install it: npm ERR! 404 Not Found - GET https:\/\/registry\.npmjs\.org\/@agentclientprotocol\/claude-agent-acp/);
    } finally {
      delete process.env.FAKE_NPM_FAIL;
    }
    process.env.FAKE_NPM_WAIT = "1";
    try {
      const stop = new AbortController();
      const run = ins.installQuietly(p, io(stop.signal));
      setTimeout(() => stop.abort(new Error("Filament stops")), 600);
      await assert.rejects(run, /Filament stops/);
    } finally {
      delete process.env.FAKE_NPM_WAIT;
    }
  });
});

describe("the folders an update keeps", () => {
  test("a version waiting and the one moved from survive dropOthers and the start's sweep; the rest go", async () => {
    // (fails before: yes — every folder but the receipt's went at the next start or install, a checked update's and the
    // one to put back among them)
    const dir = fresh();
    /** @type {Record<string, string[]>} */
    const keeps = { "claude-code": ["0.100.0", "0.93.0"], codex: ["0.172.0"] };
    const ins = createInstalls({ dir, kept: (id) => keeps[id] || [] });
    for (const f of ["claude-code/0.93.0", "claude-code/0.99.0", "claude-code/0.100.0", "claude-code/0.101.0", "codex/0.172.0", "codex/0.170.0", "ghost/1.0.0"]) mkdirSync(join(dir, f), { recursive: true });
    const command = join(dir, "claude-code", "0.101.0", "claude-agent-acp.cmd");
    writeFileSync(command, "");
    writeFileSync(join(dir, "claude-code", "install.json"), JSON.stringify({ id: "claude-code", version: "0.101.0", way: "npx", package: CLAUDE_PKG, command, args: [], env: {}, at: 1 }));
    assert.deepEqual(await ins.dropOthers("claude-code"), []);
    assert.deepEqual(readdirSync(join(dir, "claude-code")).sort(), ["0.100.0", "0.101.0", "0.93.0", "install.json"]);
    // Codex has no receipt yet: its first update waits in its folder, which the start keeps; a stray version goes.
    await ins.sweep();
    assert.deepEqual([existsSync(join(dir, "codex", "0.172.0")), existsSync(join(dir, "codex", "0.170.0")), existsSync(join(dir, "ghost"))], [true, false, false]);
    keeps.codex = [];
    await ins.sweep();
    assert.equal(existsSync(join(dir, "codex")), false, "kept no more: an agent with no receipt goes whole");
  });
});

describe("the card of an agent run from Filament's own copy", () => {
  test("Claude Code with no adapter on the PATH is here where its program is Filament's copy", () => {
    // (fails before: yes — the card read the PATH alone, so an agent moved to Filament's copy read missing once its
    // global install went)
    const dir = fresh();
    const ins = createInstalls({ dir });
    const noop = () => {};
    const agents = createCodingAgents({
      config: /** @type {any} */ ({ get: () => ({ upstreams: [] }) }),
      destinationFor: () => ({ agent: { running: () => false } }),
      terminal: { create: () => ({ id: "t" }), kill: () => true },
      registry: /** @type {any} */ ({ view: () => ({ agents: [], at: 0, asking: false, error: null }), iconOf: () => null, stale: () => false, refresh: async () => {} }),
      installs: ins,
      models: { askAgent: async () => {}, listed: () => null, discoveryOf: () => null },
      logins: { cancelSignIn: async () => false },
      profileOf: () => null,
      publish: noop,
      log: noop,
    });
    const claude = () => agents.list().entries.find((e) => e.id === "claude-code");
    assert.equal(claude()?.state, "missing");
    const command = join(dir, "claude-code", "0.100.0", "claude-agent-acp.cmd");
    mkdirSync(join(dir, "claude-code", "0.100.0"), { recursive: true });
    writeFileSync(command, "");
    writeFileSync(join(dir, "claude-code", "install.json"), JSON.stringify({ id: "claude-code", version: "0.100.0", way: "npx", package: CLAUDE_PKG, command, args: [], env: {}, at: 1 }));
    assert.equal(claude()?.state, "ready");
  });
});
