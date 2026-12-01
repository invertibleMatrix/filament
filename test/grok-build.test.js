// @ts-check
// Cursor is Grok Build's since 2026-11-30 (t-grok-merge): Grok Build's TUI (`grok`, an ACP server as `grok agent stdio`)
// is a known agent beside Cursor's CLI, its registry entry its card. Its installer, and Cursor's own
// `update --channel grok`, point the name `agent` at Grok Build's program: Cursor's connection runs Cursor's own build
// whatever that name starts. What Grok Build says over ACP, as read offline on 1.0.96 (a stand-in for xAI's API, its
// turns run against it): its usage on its prompt result's `_meta.usage`, its commands run by Windows PowerShell on
// Windows, its whole-file write carrying its text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { AGENT_CATALOGUE, KNOWN_AGENTS, agentHomeVar, agentKey, agentUpstream, entryOf, installCommand } from "../src/core/catalogues.js";
import { commandExists, installDirsOf, resolveAgentCommand } from "../src/adapters/agents/agent-process.js";
import { loginEnv } from "../src/adapters/agents/acp/detect.js";
import { readModelUsage, readUsage, turnUsage } from "../src/adapters/agents/acp/updates.js";
import { loopCalls } from "../src/adapters/agents/turn-bridge.js";

const GROK = /** @type {import("../src/core/catalogues.js").KnownAgent} */ (KNOWN_AGENTS.find((a) => a.id === "grok-build"));

/**
 * Runs `fn` with these variables set (undefined: unset) and, where `platform` is given, the computer said to be that
 * one; each put back after.
 * @param {Record<string, string | undefined>} vars @param {string | null} platform @param {() => void} fn
 */
function withComputer(vars, platform, fn) {
  const was = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  const plat = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(process, "platform"));
  const cwd = process.cwd();
  try {
    for (const [k, v] of Object.entries(vars)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (platform) Object.defineProperty(process, "platform", { ...plat, value: platform });
    fn();
  } finally {
    process.chdir(cwd);
    Object.defineProperty(process, "platform", plat);
    for (const [k, v] of Object.entries(was)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}
/** A file, with its folders. @param {string} f */
const touch = (f) => {
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, "");
};

// (fails before: yes — Grok Build was no agent Filament knew: the registry's npx entry alone, nothing detected `grok`)
test("Grok Build is a known agent beside Cursor's: its program, install, sign-in and folder; the registry's entry is its card", () => {
  const ids = AGENT_CATALOGUE.map((a) => a.id);
  assert.deepEqual(ids.slice(ids.indexOf("cursor"), ids.indexOf("cursor") + 3), ["cursor", "cursor-sdk", "grok-build"], "beside Cursor's two ways");
  assert.deepEqual(
    [GROK.command, GROK.args, GROK.prefix, GROK.registry, GROK.modelSelection, GROK.home, GROK.signIn, GROK.onByDefault, GROK.installDirs, GROK.docs],
    ["grok", ["agent", "stdio"], "grok-build", "grok-build", "session", "GROK_HOME", ["grok", "login"], undefined, ["~/.grok/bin"], "https://docs.grok.com/build/overview"],
  );
  assert.equal(installCommand(GROK, "win32")?.line, "irm https://x.ai/cli/install.ps1 | iex");
  assert.equal(installCommand(GROK, "linux")?.line, "curl -fsSL https://x.ai/cli/install.sh | bash");
  // Known by its program wherever it is, its account's folder by GROK_HOME.
  for (const command of ["grok", "C:\\Users\\x\\.grok\\bin\\grok.exe", "/home/x/.grok/bin/grok"]) {
    const u = { type: "acp", acp: { command } };
    assert.equal(agentKey(u), "grok-build", command);
    assert.equal(agentHomeVar(u), "GROK_HOME", command);
  }
  // A connection made from the registry's entry before keeps its card: the registry's id is the catalogue's.
  assert.equal(entryOf({ id: "grok-build", type: "acp", acp: { command: "C:\\Filament\\agents\\installed\\grok-build\\1.0.97\\grok.cmd" } }, new Set(["grok-build"])), "grok-build");
  const u = /** @type {any} */ (agentUpstream(GROK));
  assert.deepEqual([u.enabled, u.acp.command, u.acp.args, u.acp.modelSelection, u.acp.authenticate], [false, "grok", ["agent", "stdio"], "session", false], "added off; it signs in with what it holds");
  // Cursor's page on its ACP mode leads to Grok Build's now.
  assert.equal(KNOWN_AGENTS.find((a) => a.id === "cursor")?.docs, "https://docs.grok.com/build/cli/headless-scripting#acp");
});

// (fails before: yes — off Windows `agent` was whatever the PATH started: Grok Build's program once its installer, or
// Cursor's switch, took the name, so Cursor's connection drove Grok Build; and ~/.grok/bin was looked in nowhere)
test("off Windows, Cursor's connection runs Cursor's own build whatever `agent` on the PATH starts; Grok Build is found in ~/.grok/bin", () => {
  const root = mkdtempSync(join(tmpdir(), "filament-grok-posix-"));
  const home = join(root, "home");
  const versions = join(home, ".local", "share", "cursor-agent", "versions");
  try {
    for (const v of ["2026.10.01-ffffff1", "2026.11.22-e9042b2", "2026.11.30-0a1b2c3.new"]) touch(join(versions, v, "cursor-agent"));
    touch(join(root, "onpath", "agent"));
    touch(join(home, ".grok", "bin", "grok"));
    // The PATH's one folder is named from the working folder: a Windows folder's whole name holds the ":" a PATH is
    // split at.
    withComputer({ HOME: home, USERPROFILE: home, PATH: "onpath" }, "linux", () => {
      process.chdir(root);
      const cursor = join(versions, "2026.11.22-e9042b2", "cursor-agent");
      assert.deepEqual(resolveAgentCommand("agent", ["acp"]), { file: cursor, args: ["acp"], resolved: "cursor-agent 2026.11.22-e9042b2" }, "its newest build, not the one its updater staged");
      assert.equal(commandExists("cursor-agent"), true);
      assert.deepEqual(installDirsOf("grok"), [join(home, ".grok", "bin")]);
      const grok = join(home, ".grok", "bin", "grok");
      assert.equal(commandExists("grok"), true, "in its installer's folder, which the PATH lacks");
      assert.deepEqual(resolveAgentCommand("grok", ["agent", "stdio"]), { file: grok, args: ["agent", "stdio"], resolved: `grok (${grok})` });
      // With no build of Cursor's kept, `agent` is what the PATH starts, as before.
      rmSync(versions, { recursive: true, force: true });
      assert.deepEqual(resolveAgentCommand("agent", ["acp"]), { file: "agent", args: ["acp"], resolved: "agent" });
    });
    // (fails before: yes — review of t-grok-merge: with Cursor's CLI not installed, Grok Build's `agent` was taken for
    // Cursor's: detected as Cursor, turned on by a fresh install, and run under Cursor's connection)
    touch(join(home, ".grok", "bin", "agent"));
    const refused = /^Error: `agent` on this computer is Grok Build's program \(.+\), and Cursor's own isn't installed here$/;
    withComputer({ HOME: home, USERPROFILE: home, PATH: join("home", ".grok", "bin") }, "linux", () => {
      process.chdir(root);
      assert.equal(commandExists("agent"), false, "Grok Build's, on the PATH");
      assert.throws(() => resolveAgentCommand("agent", ["acp"]), refused);
    });
    // Linked from ~/.local/bin, as its installer links it there.
    let linked = true;
    try {
      mkdirSync(join(home, ".local", "bin"), { recursive: true });
      symlinkSync(join(home, ".grok", "bin", "agent"), join(home, ".local", "bin", "agent"));
    } catch {
      linked = false; // Windows without the right to make a link
    }
    if (linked)
      withComputer({ HOME: home, USERPROFILE: home, PATH: "nowhere" }, "linux", () => {
        process.chdir(root);
        assert.equal(commandExists("agent"), false, "Grok Build's, by its link");
        assert.throws(() => resolveAgentCommand("agent", ["acp"]), refused);
      });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// (fails before: yes — on Windows a program that is no npm shim started through cmd.exe, which looks on the PATH alone:
// Grok Build installed since Filament started wasn't found; and a build Cursor's updater staged could run)
test("on Windows Grok Build's grok.exe starts itself, from the PATH or its installer's folder; a launcher first on the PATH goes through cmd.exe; Cursor's staged build is none", { skip: process.platform !== "win32" ? "Windows' own lookup" : false }, () => {
  const root = mkdtempSync(join(tmpdir(), "filament-grok-win-"));
  const home = join(root, "home");
  const local = join(root, "local");
  try {
    touch(join(home, ".grok", "bin", "grok.exe"));
    mkdirSync(join(root, "appdata"), { recursive: true });
    mkdirSync(join(root, "empty"), { recursive: true });
    for (const v of ["2026.11.22-e9042b2", "2026.11.30-0a1b2c3.new"]) for (const f of ["node.exe", "index.js"]) touch(join(local, "cursor-agent", "versions", v, f));
    const own = join(home, ".grok", "bin", "grok.exe");
    withComputer({ USERPROFILE: home, APPDATA: join(root, "appdata"), LOCALAPPDATA: local, PATH: join(root, "empty"), PATHEXT: ".COM;.EXE;.BAT;.CMD" }, null, () => {
      assert.equal(commandExists("grok"), true);
      assert.deepEqual(resolveAgentCommand("grok", ["agent", "stdio"]), { file: own, args: ["agent", "stdio"], resolved: `grok (${own})` }, "found where its installer put it");
      assert.equal(resolveAgentCommand("agent", ["acp"]).resolved, "cursor-agent 2026.11.22-e9042b2", "not the build its updater staged");
    });
    // One on the PATH comes first, as cmd.exe would find it.
    touch(join(root, "onpath", "grok.exe"));
    withComputer({ USERPROFILE: home, APPDATA: join(root, "appdata"), PATH: join(root, "onpath"), PATHEXT: ".COM;.EXE;.BAT;.CMD" }, null, () => {
      const first = join(root, "onpath", "grok.exe");
      assert.deepEqual(resolveAgentCommand("grok", []), { file: first, args: [], resolved: `grok (${first})` });
    });
    // Cursor's switch's launcher (grok.cmd) first on the PATH: what it starts is cmd.exe's to find.
    touch(join(root, "launchers", "grok.cmd"));
    withComputer({ USERPROFILE: home, APPDATA: join(root, "appdata"), PATH: [join(root, "launchers"), join(root, "onpath")].join(delimiter), PATHEXT: ".COM;.EXE;.BAT;.CMD" }, null, () => {
      assert.deepEqual(resolveAgentCommand("grok", ["agent", "stdio"]), { file: "cmd.exe", args: ["/c", "grok", "agent", "stdio"], resolved: "grok (via cmd.exe)" });
    });
    // (fails before: yes — review of t-grok-merge: with Cursor's CLI not installed, Grok Build's agent.exe on the PATH was
    // taken for Cursor's, and started under Cursor's connection)
    touch(join(home, ".grok", "bin", "agent.exe"));
    withComputer({ USERPROFILE: home, APPDATA: join(root, "appdata"), LOCALAPPDATA: join(root, "empty"), PATH: join(home, ".grok", "bin"), PATHEXT: ".COM;.EXE;.BAT;.CMD" }, null, () => {
      assert.equal(commandExists("agent"), false);
      assert.throws(() => resolveAgentCommand("agent", ["acp"]), { message: `\`agent\` on this computer is Grok Build's program (${join(home, ".grok", "bin", "agent.exe")}), and Cursor's own isn't installed here` });
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// (fails before: yes — the sign-in's console had the PATH Filament read as it started, which lacks a folder an install
// added since: `grok login` wasn't found there)
test("Grok Build's sign-in console finds its program in its installer's folder; another agent's PATH is as it was", () => {
  const home = mkdtempSync(join(tmpdir(), "filament-grok-login-"));
  try {
    withComputer({ HOME: home, USERPROFILE: home }, null, () => {
      const env = loginEnv(GROK, {});
      const keys = Object.keys(env).filter((k) => k.toUpperCase() === "PATH");
      assert.equal(keys.length, 1, "one PATH, whatever its case");
      assert.deepEqual(env[keys[0]].split(delimiter).slice(-1), [join(home, ".grok", "bin")]);
      const cursor = loginEnv(KNOWN_AGENTS.find((a) => a.id === "cursor"), {});
      const path = Object.keys(cursor).find((k) => k.toUpperCase() === "PATH") || "";
      assert.equal(cursor[path].includes(join(home, ".grok", "bin")), false);
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

/** Grok Build 1.0.96's answer to a prompt, as read offline: 1,200 input, 1,000 of them from its cache, 7 output. */
const GROK_RESULT = {
  stopReason: "end_turn",
  _meta: {
    sessionId: "01a22f1c-d67e-73a3-bc0d-73238a89bd11",
    totalTokens: 1207,
    modelId: "grok-4.6",
    inputTokens: 1200,
    outputTokens: 7,
    cachedReadTokens: 1000,
    reasoningTokens: 0,
    usage: {
      inputTokens: 1200, outputTokens: 7, totalTokens: 1207, cachedReadTokens: 1000, cacheCreationTokens: 0, reasoningTokens: 0, modelCalls: 1, apiDurationMs: 12,
      modelUsage: { "grok-4.6": { inputTokens: 1200, outputTokens: 7, totalTokens: 1207, cachedReadTokens: 1000, cacheCreationTokens: 0, reasoningTokens: 0, modelCalls: 1, apiDurationMs: 12 } },
      numTurns: 1,
    },
  },
};

// (fails before: yes — Grok Build's usage, on its result's `_meta.usage`, was read nowhere: its turns were estimated)
test("Grok Build's usage is read from its prompt result's _meta.usage, its input beside its cache as its total says, by model too", () => {
  const usage = { input: 200, output: 7, cacheRead: 1000, cacheWrite: 0, total: 1207, cacheSeen: true };
  assert.deepEqual(readUsage(GROK_RESULT), usage);
  assert.deepEqual(readModelUsage(GROK_RESULT), [{ model: "grok-4.6", input: 200, output: 7, cacheRead: 1000, cacheWrite: 0 }]);
  assert.deepEqual(turnUsage([GROK_RESULT]), { usage, modelUsage: [{ model: "grok-4.6", input: 200, output: 7, cacheRead: 1000, cacheWrite: 0 }] });
  // ACP's own `usage` beside it is the one read, as before.
  assert.deepEqual(readUsage({ usage: { inputTokens: 10, outputTokens: 2 }, _meta: GROK_RESULT._meta }), { input: 10, output: 2, cacheRead: 0, cacheWrite: 0, total: null });
});

// Grok Build's asks, as read offline on 1.0.96: a command, and a file written whole.
const GROK_COMMAND = {
  toolCallId: "call_5",
  kind: "execute",
  title: "Execute `$PSVersionTable.PSEdition; $env:ComSpec`",
  rawInput: { variant: "Bash", command: "$PSVersionTable.PSEdition; $env:ComSpec", description: "Which shell", is_background: false },
  _meta: { "x.ai/tool": { version: 1, name: "run_terminal_command", kind: "execute", namespace: "grok_build", label: "Run Command", read_only: false } },
};
const GROK_WRITE = {
  toolCallId: "call_8",
  kind: "edit",
  title: "Write `C:\\work\\new.txt` (unreadable, no preview)",
  rawInput: { variant: "Write", file_path: "C:\\work\\new.txt", content: "PROBE-WRITE" },
  _meta: { "x.ai/tool": { version: 1, name: "write", kind: "write", namespace: "grok_build", label: "Write", read_only: false } },
};

// (fails before: yes — its command was read as bash's on Windows, where Windows PowerShell runs it, and its write had no
// text on its card)
test("Grok Build's command is judged as PowerShell's on Windows and bash's elsewhere; its write is a file written whole, its text on the card", () => {
  assert.deepEqual(loopCalls(GROK_COMMAND, "grok-build", "win32"), [{ name: "powershell", input: { command: "$PSVersionTable.PSEdition; $env:ComSpec" } }]);
  assert.deepEqual(loopCalls(GROK_COMMAND, "grok-build", "linux"), [{ name: "bash", input: { command: "$PSVersionTable.PSEdition; $env:ComSpec" } }]);
  // Another agent's tool of that name, which Grok Build's word on it doesn't name, is a command as before.
  const other = { ...GROK_COMMAND, _meta: {} };
  assert.deepEqual(loopCalls(other, "some-agent", "win32"), [{ name: "bash", input: { command: "$PSVersionTable.PSEdition; $env:ComSpec" } }]);
  assert.deepEqual(loopCalls(GROK_WRITE, "grok-build", "win32"), [{ name: "write", input: { path: "C:\\work\\new.txt", content: "PROBE-WRITE" } }]);
});
