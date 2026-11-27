// @ts-check
// Antigravity's own file tools — write_file, edit_file, read_file — run asking nobody in every mode agy 1.5.15 has, so a
// chat's switch never met them (t-agy-own-edits). Its hooks before a call do meet them: Filament gives each
// conversation a folder of its own among its session's folders (ACP's `additionalDirectories`), whose
// `.agents/hooks.json` relays every call to the session's hook door (acp/agy-hooks.js, acp/agy-hook-relay.js), the
// chat's switch answering it (acp/bridge.js `#agyHookAnswer`) — as probed offline on agy 1.5.15 (scripts/parity-probe.mjs
// `agyHooks`): a deny keeps its turn going, its model reading the reason; an allow leaves its own ask for a command
// standing, which takes the judgement made at the hook. The fake plays agy's hooks under FAKE_ACP_AGY_HOOKS
// (fixtures/fake-acp-agent.mjs `~agyfile`, `~agyrun`), through a program named agy.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { FIXTURES, parseSse, startApp } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";
import { readProfile } from "../src/adapters/agents/acp/profile.js";
import { confirmedOf } from "../src/core/catalogues.js";
import { HOOK_ASK_S, loopCalls } from "../src/adapters/agents/turn-bridge.js";
import { addressFileOf, agyFileOf, agyHookCall, agyHookFiles, agyHooksFolder, agyOwnArtifact, insideOf, pruneAgyHooks, writeAgyHooks } from "../src/adapters/agents/acp/agy-hooks.js";
import { AGY_ALLOW, answerFor, relayHook } from "../src/adapters/agents/acp/agy-hook-relay.js";

const FAKE_ACP = join(FIXTURES, "fake-acp-agent.mjs");
const HOOK = `node "${fileURLToPath(new URL("./fixtures/hook.mjs", import.meta.url))}"`;

/** The fake in `root` beside a program named `name`, as the catalogue knows the agent by it (an npm shim on Windows). @param {string} root @param {string} name */
const programNamed = (root, name) => {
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
/** @param {string} file @returns {any[]} */
const lines = (file) => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
/** The text a turn's reply said. @param {string} body */
const replyOf = (body) =>
  parseSse(body)
    .filter(({ event, data }) => event !== "filament_run" && data?.type === "content_block_delta")
    .map(({ data }) => data.delta?.text ?? "")
    .join("");

describe("Filament's hooks folder for Antigravity", () => {
  const root = mkdtempSync(join(tmpdir(), "filament-agy-hooks-unit-"));
  after(() => removeDirs(root));

  // (fails before: yes — on Windows the hook ran a batch file, which cmd reads in the console's code page: a path's
  // letters outside it were lost, and every hook failed)
  test("its hook runs the relay for every call, given a day for the person's answer — on Windows its whole command line, elsewhere a launcher —; the address sits beside the folder", () => {
    const folder = join(root, "a b");
    const win = agyHookFiles(folder, { address: "http://127.0.0.1:5/mcp/tok", execPath: "C:\\Program Files\\Filament\\Filament.exe", electron: true, platform: "win32", relay: "C:\\Program Files\\Filament\\relay.js" });
    assert.ok(!("why" in win));
    assert.equal(win.launcher, null);
    const hooks = JSON.parse(win.files[join(folder, ".agents", "hooks.json")]);
    const command = `set "ELECTRON_RUN_AS_NODE=1"&& "C:\\Program Files\\Filament\\Filament.exe" "C:\\Program Files\\Filament\\relay.js" "${addressFileOf(folder)}"`;
    assert.deepEqual(hooks, { filament: { PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command, timeout: HOOK_ASK_S }] }] } });
    assert.deepEqual(Object.keys(win.files).sort(), [join(folder, ".agents", "hooks.json"), addressFileOf(folder)].sort());
    // Filament on Node itself: the same line, led by its `set`, so it never begins with a quote `cmd /s` would take off.
    const plain = agyHookFiles(folder, { address: "x", execPath: "C:\\Program Files\\nodejs\\node.exe", electron: false, platform: "win32", relay: "C:\\r.js" });
    assert.ok(!("why" in plain));
    assert.equal(JSON.parse(plain.files[join(folder, ".agents", "hooks.json")]).filament.PreToolUse[0].hooks[0].command, `set "ELECTRON_RUN_AS_NODE=1"&& "C:\\Program Files\\nodejs\\node.exe" "C:\\r.js" "${addressFileOf(folder)}"`);
    // The address — the session's token in it — is in a file outside the folder agy is given, never on a command line.
    assert.equal(win.files[addressFileOf(folder)], "http://127.0.0.1:5/mcp/tok\n");
    assert.ok(!addressFileOf(folder).startsWith(join(folder, "/")));
    const sh = agyHookFiles("/data/agent-hooks/abc", { address: "http://x", execPath: "/opt/it's/filament", electron: false, platform: "linux", relay: "/opt/relay.js" });
    assert.ok(!("why" in sh) && sh.launcher);
    assert.equal(sh.files[sh.launcher], `#!/bin/sh\nexec '/opt/it'\\''s/filament' '/opt/relay.js' '/data/agent-hooks/abc.address'\n`);
    assert.match(JSON.parse(sh.files[join("/data/agent-hooks/abc", ".agents", "hooks.json")]).filament.PreToolUse[0].hooks[0].command, /^'.*filament-hook\.sh'$/);
    // A path cmd cannot take quoted is refused, never half-named.
    assert.match(String(/** @type {any} */ (agyHookFiles("C:\\Users\\a%b\\hooks", { address: "x", execPath: "C:\\f.exe", platform: "win32", relay: "C:\\r.js" })).why), /cannot take quoted/);
  });

  // (fails before: yes — the batch file's paths came out as "J├│zef", and node found no relay)
  test("on Windows its command runs as agy runs it — `cmd /s /c`, in its `.agents` folder, the line quoted whole or not — from folders named with a space and letters outside the console's code page", { skip: process.platform !== "win32" }, async () => {
    const odd = join(root, "Józef Ünïcode");
    const folder = join(odd, "agent-hooks", "abc");
    mkdirSync(odd, { recursive: true });
    const relay = join(odd, "agy-hook-relay.js");
    copyFileSync(fileURLToPath(new URL("../src/adapters/agents/acp/agy-hook-relay.js", import.meta.url)), relay);
    writeFileSync(join(odd, "package.json"), `{"type":"module"}`);
    const server = createServer((req, res) => {
      req.resume();
      req.on("end", () => res.end(JSON.stringify({ decision: "deny", reason: `reached ${req.url}` })));
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
    try {
      // Filament on Node itself, the program's path quoted as one with a space would be.
      writeAgyHooks(folder, { address: `http://127.0.0.1:${/** @type {any} */ (server.address()).port}/mcp/tok`, electron: false, relay });
      const command = JSON.parse(readFileSync(join(folder, ".agents", "hooks.json"), "utf8")).filament.PreToolUse[0].hooks[0].command;
      for (const line of [`"${command}"`, command]) {
        const out = await new Promise((resolve, reject) => {
          const child = spawn("cmd.exe", ["/s", "/c", line], { cwd: join(folder, ".agents"), windowsVerbatimArguments: true, windowsHide: true });
          let text = "";
          let err = "";
          child.stdout.on("data", (d) => (text += d));
          child.stderr.on("data", (d) => (err += d));
          child.on("error", reject);
          child.on("close", (code) => (code === 0 ? resolve(text) : reject(new Error(`exit ${code}: ${err}`))));
          child.stdin.end(JSON.stringify({ hookEventName: "PreToolUse", toolCall: { id: "c", name: "write_file", args: {} } }));
        });
        assert.deepEqual(JSON.parse(String(out)), { decision: "deny", reason: "reached /mcp/tok/hooks/PreToolUse" }, line);
      }
    } finally {
      await new Promise((r) => server.close(() => r(undefined)));
    }
  });

  test("written where a file differs — the address follows the token, a changed hooks file is put back — and folders no conversation holds are let go of", () => {
    const hooksRoot = join(root, "agent-hooks");
    const folder = agyHooksFolder(hooksRoot, "chat-1|agy");
    assert.equal(agyHooksFolder(hooksRoot, "chat-1|agy"), folder, "the same folder for the conversation's life");
    assert.ok(!folder.includes("chat-1"), "named by a hash, not the chat");
    const o = { address: "http://127.0.0.1:5/mcp/one" };
    assert.equal(writeAgyHooks(folder, o).written.length, process.platform === "win32" ? 2 : 3);
    assert.deepEqual(writeAgyHooks(folder, o).written, []);
    assert.deepEqual(writeAgyHooks(folder, { address: "http://127.0.0.1:5/mcp/two" }).written, [addressFileOf(folder)]);
    writeFileSync(join(folder, ".agents", "hooks.json"), "{}");
    assert.deepEqual(writeAgyHooks(folder, { address: "http://127.0.0.1:5/mcp/two" }).written, [join(folder, ".agents", "hooks.json")]);
    const other = agyHooksFolder(hooksRoot, "chat-gone|agy");
    writeAgyHooks(other, o);
    assert.deepEqual(pruneAgyHooks(hooksRoot, new Set([folder])), [other]);
    assert.deepEqual(readdirSync(hooksRoot).sort(), [`${folder.split(/[\\/]/).pop()}`, `${folder.split(/[\\/]/).pop()}.address`].sort());
  });

  test("agy's call as the switch reads it: a command, a file written whole or added to, a text replaced, a file read, a web search", () => {
    const payload = (/** @type {string} */ name, /** @type {any} */ args) => ({ hookEventName: "PreToolUse", toolCall: { id: "c1", name, args } });
    const read = (/** @type {string} */ name, /** @type {any} */ args) => loopCalls(agyHookCall(payload(name, args)), "agy", "win32");
    assert.deepEqual(read("run_command", { CommandLine: "npm test", WaitMsBeforeAsync: 500, toolSummary: "t" }), [{ name: "powershell", input: { command: "npm test" } }]);
    assert.deepEqual(read("write_file", { Path: "C:\\p\\a.txt", Content: "hi", Overwrite: true }), [{ name: "write", input: { path: "C:\\p\\a.txt", content: "hi" } }]);
    assert.deepEqual(read("write_file", { Path: "C:\\p\\a.txt", Content: "more", Append: true }), [{ name: "edit", input: { path: "C:\\p\\a.txt" } }]);
    assert.deepEqual(read("edit_file", { Path: "C:\\p\\a.txt", Target: "x", Replacement: "y" }), [{ name: "edit", input: { path: "C:\\p\\a.txt", edits: [{ oldText: "x", newText: "y", replaceAll: false }] } }]);
    assert.deepEqual(read("read_file", { Path: "C:\\p\\a.txt", StartLine: 1 }), [{ name: "read", input: { path: "C:\\p\\a.txt" } }]);
    assert.deepEqual(read("search_web", { query: "acp", domain: "" }), [{ name: "web_search", input: { query: "acp" } }]);
    assert.equal(agyHookCall(payload("manage_task", {})), null, "its own tasks are nobody's to judge");
    assert.equal(agyHookCall({ hookEventName: "PreToolUse", toolCall: { name: "write_file" } }), null, "no call without its id");
  });

  test("the relay: Filament's decision as it is; none, or Filament unreachable, refuses agy's own file tools in Filament's words and lets anything else go on to agy's ask", async () => {
    const write = { toolCall: { id: "c", name: "write_file", args: {} } };
    const run = { toolCall: { id: "c", name: "run_command", args: {} } };
    assert.deepEqual(answerFor(write, { body: { decision: "deny", reason: "Not run: read-only." }, why: "" }), { decision: "deny", reason: "Not run: read-only." });
    assert.deepEqual(answerFor(write, { body: { decision: "allow" }, why: "" }), AGY_ALLOW);
    assert.deepEqual(answerFor(run, { body: {}, why: "" }), AGY_ALLOW);
    assert.match(String(/** @type {any} */ (answerFor(write, { body: null, why: "no turn" })).reason), /^Not run: Filament could not judge this call \(no turn\).* Try it again in a moment/);
    // The door's `{}`, said for what it is, never as empty words.
    assert.match(String(/** @type {any} */ (answerFor(write, { body: {}, why: "" })).reason), /\(it said nothing of it: no turn of this chat was running to judge it, or Filament faulted\)/);
    // One too large for the door is no better a moment later.
    assert.match(String(/** @type {any} */ (answerFor(write, { body: null, why: "too large", again: false })).reason), /Do it in smaller parts/);
    // Over the wire: its payload posted to the address its file names, under the event's hook.
    /** @type {any[]} */
    const posted = [];
    let tooLarge = false;
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        if (tooLarge) return void ((res.statusCode = 413), res.end("{}"));
        posted.push({ url: req.url, body: JSON.parse(body) });
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ decision: "deny", reason: "Not run: this session is read-only." }));
      });
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
    const address = join(root, "relay.address");
    writeFileSync(address, `http://127.0.0.1:${/** @type {any} */ (server.address()).port}/mcp/tok\n`);
    const said = async (/** @type {string} */ file, /** @type {any} */ payload) => {
      const input = new PassThrough();
      const output = new PassThrough();
      let out = "";
      output.on("data", (d) => (out += d));
      input.end(JSON.stringify(payload));
      await relayHook(file, input, output);
      return JSON.parse(out);
    };
    assert.deepEqual(await said(address, { hookEventName: "PreToolUse", ...write }), { decision: "deny", reason: "Not run: this session is read-only." });
    assert.equal(posted[0].url, "/mcp/tok/hooks/PreToolUse");
    assert.equal(posted[0].body.toolCall.name, "write_file");
    tooLarge = true;
    assert.match((await said(address, { hookEventName: "PreToolUse", ...write })).reason, /\(the call is larger than Filament's hook takes\).* Do it in smaller parts/);
    await new Promise((r) => server.close(() => r(undefined)));
    assert.match((await said(address, { hookEventName: "PreToolUse", ...write })).reason, /^Not run: Filament could not judge this call \(Filament could not be reached/);
    assert.deepEqual(await said(address, { hookEventName: "PreToolUse", ...run }), AGY_ALLOW);
    assert.match((await said(join(root, "none.address"), { hookEventName: "PreToolUse", ...write })).reason, /its address could not be read/);
  });

  // (fails before: yes — agy's plans and notes in its own app-data were judged as the project's files: refused in a
  // Read-only chat, a card for each in an Ask one)
  test("a file tool's place read whole; agy's own artifacts are its own, in the folder its hook names and never one of the session's", () => {
    const proj = join(root, "proj");
    const brain = join(root, "gemini", "brain", "conv-1");
    const p = (/** @type {string} */ name, /** @type {string} */ Path, /** @type {any} */ more = {}) => ({ cwd: proj, artifactDirectoryPath: brain, conversationId: "conv-1", toolCall: { id: "c", name, args: { Path } }, ...more });
    assert.equal(agyFileOf(p("write_file", "a.txt")), join(proj, "a.txt"));
    assert.equal(agyFileOf(p("read_file", join(root, "b.txt"))), join(root, "b.txt"));
    assert.equal(agyFileOf(p("run_command", "a.txt")), null);
    assert.equal(agyFileOf({ toolCall: { id: "c", name: "write_file", args: { Path: "a.txt" } } }), null, "a relative path with no cwd to read it from");
    assert.equal(agyOwnArtifact(p("write_file", join(brain, "task.md")), [proj]), true);
    assert.equal(agyOwnArtifact(p("edit_file", join(brain, "notes", "plan.md")), [proj]), true);
    assert.equal(agyOwnArtifact(p("write_file", join(proj, "task.md")), [proj]), false);
    assert.equal(agyOwnArtifact(p("write_file", join(brain, "..", "conv-2", "task.md")), [proj]), false, "out of its folder by `..`");
    assert.equal(agyOwnArtifact(p("write_file", brain), [proj]), false, "the folder itself is no file of it");
    assert.equal(agyOwnArtifact(p("write_file", join(proj, "x.md"), { artifactDirectoryPath: proj }), [proj]), false, "a session's folder is never agy's own");
    assert.equal(agyOwnArtifact(p("write_file", join(proj, "sub", "x.md"), { artifactDirectoryPath: join(proj, "sub") }), [proj]), false, "nor one inside one");
    assert.equal(agyOwnArtifact(p("write_file", join(root, "x.md"), { artifactDirectoryPath: root }), [proj]), false, "nor one holding one");
    assert.equal(agyOwnArtifact(p("write_file", join(brain, "x.md"), { artifactDirectoryPath: "brain" }), [proj]), false, "a folder not named whole");
    assert.equal(agyOwnArtifact(p("write_file", join(root, "elsewhere", "x.md"), { artifactDirectoryPath: join(root, "elsewhere") }), [proj]), false, "a folder not its brain/<conversation>");
    assert.equal(agyOwnArtifact(p("write_file", join(brain, "x.md"), { conversationId: "conv-2" }), [proj]), false, "another conversation's");
    if (process.platform === "win32") assert.ok(insideOf("C:\\Data\\Brain", "c:\\data\\brain\\x.md"), "Windows compares paths without case");
    // A link in its folder that leads into the project leads no write there as agy's own.
    mkdirSync(join(proj, "src"), { recursive: true });
    mkdirSync(brain, { recursive: true });
    symlinkSync(join(proj, "src"), join(brain, "into-project"), "junction");
    assert.equal(agyOwnArtifact(p("write_file", join(brain, "into-project", "main.js")), [proj]), false);
    assert.ok(insideOf(proj, join(brain, "into-project", "not-yet", "x.md")), "followed as far as the path exists");
  });

  test("its profile says its session runs an added folder's hooks from 1.5.15, as probed; no other agent's does", () => {
    const agy = { type: "acp", acp: { command: "agy" } };
    const init = (/** @type {string} */ version) => ({ agentInfo: { name: "Antigravity ACP Server", version } });
    assert.deepEqual(["1.5.15", "1.6.0", "1.5.14", ""].map((v) => readProfile(init(v), confirmedOf(agy)).toolHooks), [true, true, false, false]);
    assert.equal(readProfile(init("1.5.15"), confirmedOf({ type: "acp", acp: { command: "claude-agent-acp" } })).toolHooks, false);
  });
});

describe("Antigravity's own file tools and commands are judged by the chat's switch at its hook before them", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  const root = mkdtempSync(join(tmpdir(), "filament-agy-hooks-"));
  const projDir = join(root, "project");
  /** Where agy keeps each conversation's artifacts, as its hook names the folder (its app-data's brain). */
  const brainDir = join(root, "gemini", "brain");
  /** Where the fake's model proposes a call it was told to hold (`~tick`), once its file is there. */
  const ticks = join(root, "ticks");
  const logs = { prompts: join(root, "agy-prompts.jsonl"), seen: join(root, "agy-seen.jsonl"), calls: join(root, "agy-calls.jsonl") };
  before(async () => {
    mkdirSync(projDir);
    mkdirSync(ticks);
    shim = await startApp({
      memory: true,
      configure: (cfg) => {
        const agy = programNamed(root, "agy");
        // Its session's capabilities as agy 1.5.15 declares them (the parity probe's `init`): added folders among them.
        const env = { FAKE_ACP_AGY: "1", FAKE_ACP_AGY_STEER: "1", FAKE_ACP_AGY_HOOKS: "1", FAKE_ACP_SESSION_CAPS: "additionalDirectories,close,list,resume", FAKE_ACP_AGY_BRAIN: brainDir, FAKE_ACP_TICK_DIR: ticks, FAKE_ACP_LOG: logs.prompts, FAKE_ACP_SEEN: logs.seen, FAKE_ACP_CALLS: logs.calls };
        cfg.upstreams = [{ id: "agycli", name: "Antigravity", type: "acp", acp: { command: agy, args: [], env, cwdDefault: projDir, permissions: "allow-all", hints: false } }];
        cfg.routes = [{ match: "agycli/*", upstream: "agycli", upstreamModel: "{1}", enabled: true }];
        cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
        cfg.memory.engine = { ...(cfg.memory.engine || {}), autoInstall: false };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await removeDirs(root);
  });

  /** A harness session on Antigravity, Read-only unless another mode is named. @param {string} [mode] @param {Record<string, unknown>} [more] */
  const session = async (mode = "read-only", more = {}) => {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: projDir, model: "agycli/gemini-3.8-flash-high", preset: "plain", settings: { loop: { permissions: mode }, ...more } } });
    assert.equal(r.status, 200, await r.clone().text());
    return String((await r.json()).id);
  };
  /** A harness turn: its run's id, and its reply's text to come. @param {string} id @param {string} content */
  const turn = async (id, content) => {
    const res = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: true, runEvents: true } });
    assert.equal(res.status, 200);
    return { runId: String(res.headers.get("x-filament-request-id")), body: res.text() };
  };
  /** @param {string} runId */
  const runEvents = async (runId) => (await (await shim.api(`/api/runs/${encodeURIComponent(runId)}/events?since=0&limit=5000`)).json()).events;
  /** The page's answer on the run's card. @param {string} runId @param {"allow" | "deny"} chosen @param {string} [words] */
  const answer = async (runId, chosen, words = "") => {
    const ask = await until(async () => (await runEvents(runId)).find((/** @type {any} */ e) => e.type === "ask") || null, "the card");
    const r = await shim.api(`/api/runs/${encodeURIComponent(runId)}/answer`, { method: "POST", body: { ask: ask.id, outcome: "answered", answers: { permission: { chosen: [chosen], ...(words ? { words } : {}) } } } });
    assert.equal(r.status, 200, await r.clone().text());
    return ask;
  };
  /** What Antigravity was prompted with, from `from` on. @param {number} from */
  const prompts = (from) => lines(logs.prompts).slice(from).map((p) => String(p.text));
  /** What Antigravity was answered when it asked, from `from` on. @param {number} from */
  const answers = (from) => lines(logs.seen).slice(from).filter((l) => l.what === "permission");

  // (fails before: yes — agy's write_file ran unasked, a Read-only chat's file changed)
  test("a Read-only chat's write: refused at the hook in Filament's words, the file untouched, its turn going on, nothing carried on after", async () => {
    const id = await session();
    const from = lines(logs.prompts).length;
    const t = await turn(id, "~agyfile write notes.txt hello");
    const said = replyOf(await t.body);
    assert.ok(!existsSync(join(projDir, "notes.txt")), `not written: ${JSON.stringify({ said, hooks: lines(logs.seen).filter((l) => l.what === "agy hook"), opened: lines(logs.calls).filter((c) => c.method === "session/new").at(-1)?.dirs ?? null })}`);
    assert.match(said, /agyfile: refused: tool call denied by pre-tool hook: Not run: this session is read-only/);
    assert.equal(prompts(from).length, 1, "its model read Filament's words in the call's result: no prompt carries the turn on");
    // Its session opened with Filament's folder among its folders, one of the data folder's.
    const opened = lines(logs.calls).filter((c) => c.method === "session/new").at(-1);
    assert.ok(opened.dirs?.some((/** @type {string} */ d) => d.startsWith(join(shim.dataDir, "agent-hooks"))), JSON.stringify(opened));
  });

  test("a Read-only chat's read runs; Auto's write runs", async () => {
    writeFileSync(join(projDir, "readme.txt"), "the readme");
    const ro = await session();
    assert.match(replyOf(await (await turn(ro, "~agyfile read readme.txt")).body), /agyfile: read readme\.txt: the readme/);
    const auto = await session("auto");
    assert.match(replyOf(await (await turn(auto, "~agyfile write written.txt by agy")).body), /agyfile: wrote written\.txt/);
    assert.equal(readFileSync(join(projDir, "written.txt"), "utf8"), "by agy");
  });

  // (fails before: yes — nobody was asked, the edit made)
  test("an Ask chat's edit puts the card up from the hook, which holds for the answer: Deny with words refuses it in them, Allow makes it", async () => {
    writeFileSync(join(projDir, "todo.txt"), "do TODO now");
    const id = await session("ask");
    const denied = await turn(id, "~agyfile edit todo.txt done");
    const card = await answer(denied.runId, "deny", "leave it for me");
    assert.match(replyOf(await denied.body), /agyfile: refused: tool call denied by pre-tool hook: Not run: the developer declined — "leave it for me"/);
    assert.equal(readFileSync(join(projDir, "todo.txt"), "utf8"), "do TODO now");
    assert.ok(JSON.stringify(card).includes("todo.txt"), "the card names the file");
    const allowed = await turn(id, "~agyfile edit todo.txt done");
    await answer(allowed.runId, "allow");
    assert.match(replyOf(await allowed.body), /agyfile: edited todo\.txt/);
    assert.equal(readFileSync(join(projDir, "todo.txt"), "utf8"), "do done now");
  });

  // (fails before: yes — the refusal came at agy's ask, which ended its turn, carried on by a prompt of Filament's)
  test("a Read-only chat's command is refused at the hook, agy's ask never made, its turn going on with Filament's words", async () => {
    const id = await session();
    const from = lines(logs.prompts).length;
    const asked = lines(logs.seen).length;
    const t = await turn(id, "~agyrun");
    assert.match(replyOf(await t.body), /agyrun: refused: tool call denied by pre-tool hook: Not run: this session is read-only/);
    assert.deepEqual(answers(asked), [], "agy asked nothing");
    assert.equal(prompts(from).length, 1);
  });

  test("a command the switch runs: allowed at the hook, and agy's ask after takes that judgement, no card", async () => {
    const id = await session("auto");
    const asked = lines(logs.seen).length;
    const t = await turn(id, "~agyrun");
    assert.match(replyOf(await t.body), /agyrun: ran rm -rf build/);
    assert.deepEqual(answers(asked).map((a) => a.outcome?.optionId), ["allow"]);
    assert.ok(!(await runEvents(t.runId)).some((/** @type {any} */ e) => e.type === "ask"), "no card");
  });

  // (fails before: yes — the person's hooks before a call ran on none of agy's own file tools)
  test("the person's pre-tool hook blocks agy's write at the hook, in the loop's words", async () => {
    const id = await session("auto", { hooks: [{ on: "pre-tool", tool: "write", command: `${HOOK} block not that file` }] });
    const t = await turn(id, "~agyfile write blocked.txt no");
    assert.match(replyOf(await t.body), /agyfile: refused: tool call denied by pre-tool hook: .*blocked Write — not that file/);
    assert.ok(!existsSync(join(projDir, "blocked.txt")));
  });

  // (fails before: no — a guard: the rules met at the hook are not met again at agy's ask for the same call)
  test("the person's pre-tool hook runs once for a command agy then asks about: at the hook, not again at its ask", async () => {
    const ran = join(root, "pre-tool-runs.jsonl");
    const shell = process.platform === "win32" ? "powershell" : "bash";
    const id = await session("auto", { hooks: [{ on: "pre-tool", tool: shell, command: `${HOOK} record "${ran}" allow` }] });
    const asked = lines(logs.seen).length;
    const t = await turn(id, "~agyrun");
    assert.match(replyOf(await t.body), /agyrun: ran rm -rf build/);
    assert.deepEqual(answers(asked).map((a) => a.outcome?.optionId), ["allow"], "agy asked, and was allowed");
    assert.equal(lines(ran).length, 1, "the person's hook ran once");
  });

  // (fails before: no — a guard: the card put up at the hook is the call's one card)
  test("an Ask chat's command: the card goes up from the hook, and agy's ask after takes the person's Allow, no second card", async () => {
    const id = await session("ask");
    const asked = lines(logs.seen).length;
    const t = await turn(id, "~agyrun");
    await answer(t.runId, "allow");
    assert.match(replyOf(await t.body), /agyrun: ran rm -rf build/);
    assert.deepEqual(answers(asked).map((a) => a.outcome?.optionId), ["allow"]);
    assert.equal((await runEvents(t.runId)).filter((/** @type {any} */ e) => e.type === "ask").length, 1, "one card");
  });

  // (fails before: no — a guard: the person's hook is stopped with the turn, which refuses the call; past it, a turn
  // that ended before the switch judged a call refuses it too)
  test("the turn stopped while the person's pre-tool hook runs on agy's write: the call is refused, the file untouched", async () => {
    const ran = join(root, "slow-pre-tool-runs.jsonl");
    const id = await session("auto", { hooks: [{ on: "pre-tool", tool: "write", command: `${HOOK} record "${ran}" sleep 2500` }] });
    const seenFrom = lines(logs.seen).length;
    const t = await turn(id, "~agyfile write slow.txt not now");
    await until(() => (lines(ran).length ? true : null), "the person's hook running");
    const stop = await shim.api(`/api/sessions/${encodeURIComponent(id)}/stop`, { method: "POST", body: {} });
    assert.equal(stop.status, 200, await stop.clone().text());
    await t.body;
    const refused = await until(() => lines(logs.seen).slice(seenFrom).find((l) => l.what === "hook" && l.tool === "write_file") || null, "the hook's refusal", { timeoutMs: 15_000 });
    assert.match(String(refused.text), /tool call denied by pre-tool hook: Not run: .*(stopped with the turn|the turn ended before this call was judged)/);
    assert.ok(!existsSync(join(projDir, "slow.txt")));
  });

  // (fails before: no — a guard: a card still up as the turn stops is no answer)
  test("the turn stopped while the hook holds for the person's answer: the call is refused, the file untouched", async () => {
    const id = await session("ask");
    const seenFrom = lines(logs.seen).length;
    const t = await turn(id, "~agyfile write held.txt not now");
    await until(async () => (await runEvents(t.runId)).find((/** @type {any} */ e) => e.type === "ask") || null, "the card");
    const stop = await shim.api(`/api/sessions/${encodeURIComponent(id)}/stop`, { method: "POST", body: {} });
    assert.equal(stop.status, 200, await stop.clone().text());
    await t.body;
    const refused = await until(() => lines(logs.seen).slice(seenFrom).find((l) => l.what === "hook" && l.tool === "write_file") || null, "the hook's refusal");
    assert.match(String(refused.text), /tool call denied by pre-tool hook: Not run: /);
    assert.ok(!existsSync(join(projDir, "held.txt")));
  });

  // (fails before: yes — the call was marked met at the hook under agy's own name, which the person's hooks never see,
  // and its ask, where they did, was skipped)
  test("agy's call to an MCP server's tool goes on to its ask, where the person's pre-tool hook meets it under the server's name", async () => {
    const ran = join(root, "mcp-pre-tool-runs.jsonl");
    const id = await session("auto", { hooks: [{ on: "pre-tool", tool: "mcp__github__list_issues", command: `${HOOK} record "${ran}" block not that server` }] });
    const asked = lines(logs.seen).length;
    const t = await turn(id, "~agymcp github_list_issues");
    const said = replyOf(await t.body);
    assert.match(said, /agymcp: refused at its ask:.*not that server/, JSON.stringify({ asked: answers(asked), ran: lines(ran), events: (await runEvents(t.runId)).filter((/** @type {any} */ e) => /tool|note|ask/.test(e.type)).map((/** @type {any} */ e) => ({ type: e.type, name: e.name, text: e.text })) }));
    assert.equal(lines(ran).length, 1, "the person's hook ran once");
    const auto = await session("auto");
    assert.match(replyOf(await (await turn(auto, "~agymcp github_list_issues")).body), /agymcp: ran mcp_github_list_issues/);
  });

  // (fails before: yes — the objection reached agy's command only at its ask, which ended its turn, carried on by a
  // prompt of Filament's)
  test("the person's objection refuses agy's next command at the hook, in their words, its turn going on, agy asking nothing", async () => {
    const id = await session("auto");
    const from = lines(logs.prompts).length;
    const asked = lines(logs.seen).length;
    const t = await turn(id, "~agyrun ~tick");
    await until(() => prompts(from).length > 0, "agy's prompt");
    const r = await shim.api(`/api/runs/${encodeURIComponent(t.runId)}/steer`, { method: "POST", body: { kind: "veto", text: "keep the build", from: "chat" } });
    assert.equal(r.status, 200, await r.clone().text());
    writeFileSync(join(ticks, "agyrun"), "");
    assert.match(replyOf(await t.body), /agyrun: refused: tool call denied by pre-tool hook: Not run: the developer objected before it ran — "keep the build"/);
    assert.deepEqual(answers(asked), [], "agy asked nothing");
    assert.equal(prompts(from).length, 1, "its model read their words in the call's result: no prompt carries the turn on");
  });

  // (fails before: yes — a call the hook could not read went on to agy's ask unrefused by it, and to none where agy asks nothing)
  test("the person's objection refuses agy's call to an MCP server's tool at the hook too", async () => {
    const id = await session("auto");
    const from = lines(logs.prompts).length;
    const t = await turn(id, "~agymcp github_list_issues ~tick");
    await until(() => prompts(from).length > 0, "agy's prompt");
    const r = await shim.api(`/api/runs/${encodeURIComponent(t.runId)}/steer`, { method: "POST", body: { kind: "veto", text: "not the issues", from: "chat" } });
    assert.equal(r.status, 200, await r.clone().text());
    writeFileSync(join(ticks, "agymcp"), "");
    assert.match(replyOf(await t.body), /agymcp: refused at its hook: tool call denied by pre-tool hook: Not run: the developer objected before it ran — "not the issues"/);
  });

  // (fails before: yes — a Read-only chat refused agy's own plan, kept in its app-data)
  test("agy's own artifacts are its own: a Read-only chat lets it write its plan in the folder its hook names", async () => {
    const id = await session();
    assert.match(replyOf(await (await turn(id, "~agyfile write ~brain/task.md the plan")).body), /agyfile: wrote ~brain\/task\.md/);
    const conv = readdirSync(brainDir);
    assert.equal(conv.length, 1);
    assert.equal(readFileSync(join(brainDir, conv[0], "task.md"), "utf8"), "the plan");
  });

  // (fails before: yes — in Auto, agy could write Filament's hooks file blank, and its calls went unjudged after)
  test("Filament's own hooks folder is never agy's to change, whatever the mode", async () => {
    const id = await session("auto");
    await (await turn(id, "~agyfile read readme.txt")).body;
    const folder = lines(logs.calls).filter((c) => c.method === "session/new").at(-1)?.dirs?.find((/** @type {string} */ d) => d.startsWith(join(shim.dataDir, "agent-hooks")));
    assert.ok(folder, "its session holds the folder");
    const hooksFile = join(folder, ".agents", "hooks.json");
    const had = readFileSync(hooksFile, "utf8");
    assert.match(replyOf(await (await turn(id, `~agyfile write ${hooksFile} {}`)).body), /agyfile: refused: .*is in Filament's own folder of hooks, which judges your calls/);
    assert.equal(readFileSync(hooksFile, "utf8"), had);
  });
});

// A session's hooks folder as it is opened again (t-agy-hooks-reopen): given where it was opened without one, owed while
// it stays open without it, and its address at the token it is opened again with — a turn's (`#establish`) or a way of
// its agent's own after a restart (`#openAgain`, here Filament's summary), over HTTP or through the relay over stdio.
describe("Antigravity's hooks folder as its session opens again", () => {
  const root = mkdtempSync(join(tmpdir(), "filament-agy-reopen-"));
  const projDir = join(root, "project");
  /** @type {string} */
  let agy;
  /** The data folders each test's Filaments ran in, kept for its restart: let go of at the end. @type {string[]} */
  const dataDirs = [];
  before(() => {
    mkdirSync(projDir);
    agy = programNamed(root, "agy");
  });
  after(async () => {
    await removeDirs(...dataDirs, root);
  });

  /**
   * Filament with Antigravity on the fake, its session methods as agy 1.5.15 declares them: in `dataDir` where one is
   * named (a restart), kept for the next. `env` is more of the fake's.
   * @param {string} calls @param {{ dataDir?: string, env?: Record<string, string> }} [o]
   */
  const start = async (calls, { dataDir, env = {} } = {}) => {
    const shim = await startApp({
      dataDir,
      keep: true,
      configure: (cfg) => {
        const all = { FAKE_ACP_AGY: "1", FAKE_ACP_AGY_STEER: "1", FAKE_ACP_AGY_HOOKS: "1", FAKE_ACP_SESSION_CAPS: "additionalDirectories,close,list,resume", FAKE_ACP_CALLS: calls, ...env };
        cfg.upstreams = [{ id: "agycli", name: "Antigravity", type: "acp", acp: { command: agy, args: [], env: all, cwdDefault: projDir, permissions: "allow-all", hints: false } }];
        cfg.routes = [{ match: "agycli/*", upstream: "agycli", upstreamModel: "{1}", enabled: true }];
        cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
      },
    });
    if (!dataDirs.includes(shim.dataDir)) dataDirs.push(shim.dataDir);
    return shim;
  };
  /** A Read-only harness session on Antigravity. @param {Awaited<ReturnType<typeof start>>} shim */
  const session = async (shim) => {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: projDir, model: "agycli/gemini-3.8-flash-high", preset: "plain", settings: { loop: { permissions: "read-only" } } } });
    assert.equal(r.status, 200, await r.clone().text());
    return String((await r.json()).id);
  };
  /** A harness turn run through: what it said, and the notes on its record. @param {Awaited<ReturnType<typeof start>>} shim @param {string} id @param {string} content */
  const turn = async (shim, id, content) => {
    const res = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: true, runEvents: true } });
    assert.equal(res.status, 200);
    const said = replyOf(await res.text());
    const rec = await shim.record(String(res.headers.get("x-filament-request-id")));
    return { said, notes: /** @type {string[]} */ (rec.changes || []) };
  };
  /** The session's opens the fake was sent, `session/new` and `session/resume`, in order. @param {string} calls */
  const opens = (calls) => lines(calls).filter((c) => c.method === "session/new" || c.method === "session/resume");
  /** The hooks folder among what an open was given. @param {any} open @param {string} dataDir @returns {string | null} */
  const hooksIn = (open, dataDir) => (open?.dirs || []).find((/** @type {string} */ d) => d.startsWith(join(dataDir, "agent-hooks"))) ?? null;
  const ADDED = /^acp: session \w{8} was opened before Filament judged Antigravity's own file tools: opened again now, it is given Filament's hooks before its calls/;
  const OWED = /^acp: session \w{8} was opened before Filament judged Antigravity's own file tools \(write_file, edit_file, read_file\): they run as its own settings let them until it is next opened/;
  const count = (/** @type {string[]} */ notes, /** @type {RegExp} */ re) => notes.filter((n) => re.test(n)).length;

  // (fails before: no — written for t-agy-hooks-reopen; fails with the reopen's `hooksAdded` off: the note missing)
  test("a session opened by an agy that ran no folder's hooks is given Filament's as it opens again on one that does: said once, its own write judged from then on", async () => {
    const calls = join(root, "added-calls.jsonl");
    const first = await start(calls, { env: { FAKE_ACP_AGY_VERSION: "1.5.14" } });
    let id = "";
    try {
      id = await session(first);
      await turn(first, id, "hello");
      assert.equal(hooksIn(opens(calls).at(-1), first.dataDir), null, "agy 1.5.14 runs none: its session opens without them");
    } finally {
      await first.stop();
    }
    // agy updated itself: Filament starts again on 1.5.15.
    const shim = await start(calls, { dataDir: first.dataDir });
    try {
      const t = await turn(shim, id, "~agyfile write notes.txt hello");
      const open = opens(calls).at(-1);
      assert.equal(open.method, "session/resume");
      assert.ok(hooksIn(open, shim.dataDir), `opened again with the folder: ${JSON.stringify(open.dirs)}`);
      assert.equal(count(t.notes, ADDED), 1, t.notes.join("\n"));
      assert.match(t.said, /agyfile: refused: tool call denied by pre-tool hook: Not run: this session is read-only/);
      assert.ok(!existsSync(join(projDir, "notes.txt")));
      const next = await turn(shim, id, "again");
      assert.equal(count(next.notes, ADDED), 0, "said once");
      assert.deepEqual(opens(calls).at(-1), open, "open as it was opened: not opened again");
    } finally {
      await shim.stop();
    }
  });

  // (fails before: no — written for t-agy-hooks-reopen; fails with the `hooksOwed` mark off: the note at every turn)
  test("a session opened while Filament's hooks could not be written goes on without them while it stays open, said once; opened again, it is given them", async () => {
    const calls = join(root, "owed-calls.jsonl");
    const shim = await start(calls);
    const hooksDir = join(shim.dataDir, "agent-hooks");
    let id = "";
    try {
      // A file where the folder of Filament's hooks goes: none of it can be written.
      writeFileSync(hooksDir, "");
      id = await session(shim);
      const one = await turn(shim, id, "hello");
      assert.ok(one.notes.some((n) => /^acp: Antigravity's own file tools \(write_file, edit_file, read_file\) go judged by nobody in this turn: Filament's hooks before its calls could not be written/.test(n)), one.notes.join("\n"));
      assert.equal(hooksIn(opens(calls).at(-1), shim.dataDir), null);
      rmSync(hooksDir);
      const two = await turn(shim, id, "two");
      const three = await turn(shim, id, "three");
      assert.deepEqual([count(two.notes, OWED), count(three.notes, OWED)], [1, 0], [...two.notes, "--", ...three.notes].join("\n"));
      assert.equal(opens(calls).length, 1, "open as it was opened: not opened again for them");
    } finally {
      await shim.stop();
    }
    const again = await start(calls, { dataDir: shim.dataDir });
    try {
      const t = await turn(again, id, "~agyfile write owed.txt hello");
      assert.ok(hooksIn(opens(calls).at(-1), again.dataDir), "opened again with the folder");
      assert.equal(count(t.notes, ADDED), 1, t.notes.join("\n"));
      assert.match(t.said, /agyfile: refused: .*this session is read-only/);
      assert.ok(!existsSync(join(projDir, "owed.txt")));
    } finally {
      await again.stop();
    }
  });

  for (const [over, caps] of /** @type {const} */ ([["over HTTP", "http"], ["through the relay over stdio", "none"]])) {
    // (fails before: through the relay, yes — its address file kept the token Filament's last start had given; over
    // HTTP, no: fails with `#openAgain`'s write off)
    test(`opened again outside a turn after a restart, for Filament's summary, its hook door's address is the one the session was opened again at, ${over}`, async () => {
      const calls = join(root, `summary-${caps}-calls.jsonl`);
      const env = { FAKE_ACP_MCP_CAPS: caps };
      const first = await start(calls, { env });
      let id = "";
      let folder = "";
      try {
        id = await session(first);
        await turn(first, id, "hello");
        folder = hooksIn(opens(calls).at(-1), first.dataDir) || "";
        assert.ok(folder, "its session holds the folder");
        assert.equal(readFileSync(addressFileOf(folder), "utf8"), `${opens(calls).at(-1).mcpUrl}\n`, "a turn's: the session's address");
      } finally {
        await first.stop();
      }
      const shim = await start(calls, { dataDir: first.dataDir, env });
      try {
        const had = readFileSync(addressFileOf(folder), "utf8");
        const upstream = shim.app.config.upstreams.find((/** @type {any} */ u) => u.id === "agycli");
        await shim.app.acp.summarize({ upstream, cwdHint: projDir, conversationId: `chain:${id}`, instruction: "Summarize the conversation." });
        const open = opens(calls).at(-1);
        assert.equal(open.method, "session/resume", "opened again for the summary");
        assert.ok(open.mcpUrl && `${open.mcpUrl}\n` !== had, "at a new token");
        assert.equal(readFileSync(addressFileOf(folder), "utf8"), `${open.mcpUrl}\n`);
      } finally {
        await shim.stop();
      }
    });
  }
});
