// @ts-check
// The tools the person switched off for a chat (`loop.tools`), for a coding agent as for the loop (k13, the parity
// contract's SS-28): Claude Code's own that a switch stands for are held back as its session opens (`disallowedTools`),
// Filament's checklist goes with the loop's plan, and the agent's standing context names what its session is opened
// without — only that, never one it still has. A flip that opens the session again asks first, as a server connected
// does: no prompt cache is written anew unasked.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAKE_ACP_AGENT, startApp } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";
import { CLAUDE_HELD_FOR, planToolset } from "../src/adapters/agents/acp/toolset.js";
import { SESSION_ENV_FROM, readProfile } from "../src/adapters/agents/acp/profile.js";
import { confirmedOf } from "../src/core/catalogues.js";
import { TOOLS_OFF_WORDS } from "../src/core/tools-off.js";
import { UPDATE_HEAD } from "../src/adapters/agents/context.js";
import { NODE } from "./helpers/runtime.js";

// The answer an agent gives `initialize`, as far as the profile reads it: Claude's adapter, which takes Filament's
// session options (`_meta.claudeCode`), or another agent.
/** @param {boolean} claude */
const initOf = (claude) => ({
  protocolVersion: 1,
  agentCapabilities: {
    ...(claude ? { _meta: { claudeCode: { promptQueueing: true }, authStatus: {} } } : {}),
    promptCapabilities: { image: true, embeddedContext: true },
    mcpCapabilities: { http: true, sse: true },
    loadSession: true,
    sessionCapabilities: { close: {}, fork: {}, list: {}, resume: {} },
  },
  agentInfo: claude ? { name: "@agentclientprotocol/claude-agent-acp", title: "Claude Agent", version: SESSION_ENV_FROM } : { name: "other", title: "Other", version: "1.0.0" },
});

/** What a turn whose chat switched `off` off opens with. @param {boolean} claude @param {string[]} off @param {any} [acp] */
const planned = (claude, off, acp = {}) => {
  const upstream = claude ? { id: "claude-code", acp: { command: "claude-agent-acp", ...acp } } : { id: "other", acp: { command: "other-agent", ...acp } };
  const init = initOf(claude);
  /** @type {string[]} */
  const notes = [];
  const p = planToolset({ acp: upstream.acp, upstream, proc: { initResult: init }, profile: readProfile(init, confirmedOf(upstream)), turn: { toolsAt: off.length ? { off } : {} }, cwd: "/w", mcpBase: "http://127.0.0.1:9", memoryWanted: false, graphWanted: true, existingToken: "tok", notes, relay: true });
  const options = /** @type {any} */ (p.sessionMeta)._meta?.claudeCode?.options || {};
  return { held: options.disallowedTools || [], env: options.env || {}, named: p.offNamed, pending: /** @type {any} */ (p.pending) };
};

describe("what a switched-off tool holds back as the session opens", () => {
  // (fails before: yes — k13: Claude Code kept its own Bash, Glob and TodoWrite whatever the chat switched off, and
  // Filament's checklist stood with the graph)
  test("Claude Code goes without its own tools the switches stand for, its background shells by their variable, and Filament's checklist with the plan; its context names them", () => {
    const off = planned(true, ["bash", "glob", "plan", "bash_output", "bash_kill"]);
    for (const t of ["Bash", "Glob", "TodoWrite", "TaskCreate", "TaskUpdate"]) assert.ok(off.held.includes(t), `${t}: ${off.held.join(", ")}`);
    assert.deepEqual(off.named, ["Bash", "Glob", "TodoWrite", "TaskCreate", "TaskUpdate", "TaskList", "TaskGet", "Filament's checklist"], "named as the agent knows each, in the switches' order: its plan is its todo list and its task tools both");
    assert.equal(off.pending?.checklist, false, "its tool list goes without the checklist");
    // A shell's output and its end hold nothing back: Claude Code names those tools otherwise from one release to the next.
    assert.ok(!off.held.some((/** @type {string} */ t) => /Output|Kill|TaskStop/.test(t)), off.held.join(", "));
    const background = planned(true, ["bash_background"]);
    assert.equal(background.env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS, "1");
    assert.deepEqual(background.named, ["Bash's run_in_background (its background shells)"]);
    // Its Edit goes with its NotebookEdit.
    const edit = planned(true, ["edit"]);
    assert.ok(edit.held.includes("Edit") && edit.held.includes("NotebookEdit"), edit.held.join(", "));
    assert.deepEqual(edit.named, ["Edit", "NotebookEdit"]);
    assert.deepEqual(Object.keys(CLAUDE_HELD_FOR), ["read", "write", "edit", "bash", "powershell", "grep", "glob", "ask", "plan", "web_fetch", "web_search"]);
  });

  // (fails before: no — held: what no switch asks moves nothing)
  test("nothing switched off holds nothing back and names nothing; another agent, which holds none of its own back, is told only of Filament's checklist", () => {
    const none = planned(true, []);
    assert.ok(!none.held.some((/** @type {string} */ t) => ["Bash", "Glob", "TodoWrite", "Read"].includes(t)), none.held.join(", "));
    assert.deepEqual([none.named, none.pending?.checklist], [[], undefined]);
    const other = planned(false, ["bash", "plan"]);
    assert.deepEqual([other.held, other.named, other.pending?.checklist], [[], ["Filament's checklist"], false], "its own Bash stays, so it is never named");
  });
});

describe("a Claude Code chat with tools switched off", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  const root = mkdtempSync(join(tmpdir(), "filament-tools-off-"));
  const projDir = join(root, "project");
  const calls = join(root, "calls.jsonl");
  const prompts = join(root, "prompts.jsonl");
  const seen = join(root, "seen.jsonl");
  before(async () => {
    mkdirSync(projDir);
    shim = await startApp({
      configure: (cfg) => {
        const env = { FAKE_ACP_CLAUDE: "1", FAKE_ACP_CLAUDE_VERSION: SESSION_ENV_FROM, FAKE_ACP_CALLS: calls, FAKE_ACP_LOG: prompts, FAKE_ACP_SESSION_CAPS: "resume,close" };
        cfg.upstreams = [
          { id: "own", name: "own", type: "acp", acp: { command: NODE, args: [FAKE_ACP_AGENT], env, cwdDefault: projDir, permissions: "allow-all", hints: false } },
          // Claude Code in native mode: its own tools off, Filament's file tools in their place.
          { id: "nat", name: "nat", type: "acp", acp: { command: NODE, args: [FAKE_ACP_AGENT], env: { ...env, FAKE_ACP_MCP_CAPS: "http", FAKE_ACP_SEEN: seen }, cwdDefault: projDir, permissions: "allow-all", hints: false } },
        ];
        cfg.routes = [
          { match: "own/*", upstream: "own", upstreamModel: "{1}", enabled: true },
          { match: "nat/*", upstream: "nat", upstreamModel: "{1}", enabled: true },
        ];
        cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await removeDirs(root);
  });
  /** @param {string} id @param {string} content @param {boolean} [sendAsIs] */
  const send = async (id, content, sendAsIs = false) => {
    const r = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { stream: false, content, ...(sendAsIs ? { sendAsIs: true } : {}) } });
    return { status: r.status, body: /** @type {any} */ (await r.json().catch(() => null)) };
  };
  /** The session opens the fake was sent, oldest first. */
  const opens = () =>
    readFileSync(calls, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((c) => c.method === "session/new" || c.method === "session/resume" || c.method === "session/load");

  // (fails before: yes — k13: Claude Code's own Bash stood whatever the chat switched off, and nothing named it; a flip
  // would have opened the session again, its cache written anew, asking nobody)
  test("its session opens without Claude Code's Bash, its context names it; switching Glob off too asks first, and Send as it is opens it again without both, said ahead of the prompt", async () => {
    // The agent has started here before, as Claude Code's adapter: it said it holds its own tools back by name. (Before
    // that, its program's name says so; this one's, the fake's, is node's.)
    const first = await shim.api("/api/sessions", { method: "POST", body: { cwd: projDir, model: "own/fake-a", preset: "plain" } });
    assert.equal((await send(String((await first.json()).id), "hello")).status, 200);
    const created = await shim.api("/api/sessions", { method: "POST", body: { cwd: projDir, model: "own/fake-a", preset: "plain", settings: { loop: { tools: { bash: false } } } } });
    assert.equal(created.status, 200, await created.clone().text());
    const id = String((await created.json()).id);
    const before = opens().length;
    assert.equal((await send(id, "one")).status, 200);
    const [opened] = opens().slice(before);
    assert.equal(opened?.method, "session/new");
    assert.ok(opened.disallowed?.includes("Bash"), JSON.stringify(opened.disallowed));
    assert.ok(String(opened.system).includes(`${TOOLS_OFF_WORDS} Bash.`), opened.system);
    // The chat grew past what the agent brings of its own (its first count, the share no way removes): making room first
    // would leave less, so the next message asks (X11).
    assert.equal((await send(id, "grew ~holds 40000")).status, 200);
    const patched = await shim.api(`/api/sessions/${encodeURIComponent(id)}/settings`, { method: "PATCH", body: { patch: { loop: { tools: { bash: false, glob: false } } } } });
    assert.equal(patched.status, 200, await patched.clone().text());
    const asked = await send(id, "two");
    assert.equal(asked.status, 409, JSON.stringify(asked.body));
    const q = asked.body?.errorBody?.resumeQuestion ?? asked.body?.resumeQuestion;
    assert.deepEqual([q?.why, q?.changes], ["changed", ["tools switched off: glob"]]);
    assert.equal((await send(id, "two", true)).status, 200, "Send as it is goes");
    const again = opens().at(-1);
    assert.equal(again?.method, "session/resume", "the same session, opened again with its new options");
    assert.ok(again.disallowed?.includes("Bash") && again.disallowed?.includes("Glob"), JSON.stringify(again.disallowed));
    const said = readFileSync(prompts, "utf8");
    assert.ok(said.includes(UPDATE_HEAD) && said.includes(`${TOOLS_OFF_WORDS} Bash, Glob.`), said.slice(-2000));
    assert.equal((await send(id, "three")).status, 200, "nothing changed since: no question");
  });

  // (fails before: yes — the background shells' switch asked before the next message, with nothing to open again:
  // Filament's agent tool keeps Claude Code's background shells off already)
  test("its background shells switched off move none of its options: no question, the session stays, and the agent is told ahead of the prompt", async () => {
    const created = await shim.api("/api/sessions", { method: "POST", body: { cwd: projDir, model: "own/fake-a", preset: "plain" } });
    const id = String((await created.json()).id);
    assert.equal((await send(id, "shells on")).status, 200);
    const opened = opens().length;
    const patched = await shim.api(`/api/sessions/${encodeURIComponent(id)}/settings`, { method: "PATCH", body: { patch: { loop: { tools: { bash_background: false } } } } });
    assert.equal(patched.status, 200, await patched.clone().text());
    const r = await send(id, "shells off");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(opens().length, opened, "the session stays as it was opened");
    const told = String(readFileSync(prompts, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((p) => String(p.text).includes("shells off"))?.prompt);
    assert.ok(told.includes(UPDATE_HEAD) && told.includes(`${TOOLS_OFF_WORDS} Bash's run_in_background (its background shells).`), told.slice(0, 2000));
  });
});
