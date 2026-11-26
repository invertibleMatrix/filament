// @ts-check
// The hook door (k1): every Claude session Filament opens carries HTTP hooks at its own MCP address, token-checked
// (`/mcp/<token>/hooks/<Event>`); each hook reaches the session's running turn, whose handle answers `{}` (carry on) for
// now and counts it on the turn's record; a hook never holds the agent — Filament answers `{}` on any fault of its own
// and says it once on the turn's record. The hooks are kept off the session's record on disk, as their addresses carry
// the token, and given again at the new token when the session opens again.
// (fails before: yes — there was no door: Filament's words reached Claude mid-turn only as queued prompts, which it
// reads as the person's)
import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAKE_ACP_AGENT, startApp } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";
import { createAgentHookDoor, HOOK_ANSWER_MS } from "../src/http/agent-hooks.js";
import { pathShown } from "../src/http/front-door.js";
import { HOOK_EVENTS, HOOK_TIMEOUT_S, LiveTurn, hookAddress } from "../src/adapters/agents/turn-bridge.js";
import { AcpBridge } from "../src/adapters/agents/acp/bridge.js";
import { SessionMap } from "../src/adapters/agents/acp/sessions.js";
import { HOOKS_FROM, readProfile } from "../src/adapters/agents/acp/profile.js";
import { CLAUDE_HEADERS_VAR, claudeHooks, claudeHooksRefused, claudeManagedSettings, planToolset, withSettingsHeaders, withSettingsHooks } from "../src/adapters/agents/acp/toolset.js";
import { confirmedOf } from "../src/core/catalogues.js";

/** @type {(() => Promise<void>)[]} */
const closing = [];
after(async () => {
  for (const close of closing.reverse()) await close();
});

/** JSON lines of a file, oldest first. @param {string} file */
const lines = (file) => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

// The answer claude-agent-acp gives `initialize`, as far as the profile reads it.
/** @param {string} version */
const claudeInit = (version) => ({
  protocolVersion: 1,
  agentCapabilities: {
    _meta: { claudeCode: { promptQueueing: true }, authStatus: {} },
    promptCapabilities: { image: true, embeddedContext: true },
    mcpCapabilities: { http: true, sse: true },
    loadSession: true,
    sessionCapabilities: { close: {}, fork: {}, list: {}, resume: {} },
  },
  agentInfo: { name: "@agentclientprotocol/claude-agent-acp", title: "Claude Agent", version },
});
const CLAUDE = { id: "claude-code", name: "Claude Code", type: "acp", acp: { command: "claude-agent-acp" } };

describe("the door, over HTTP", () => {
  const TOKEN = "0123456789abcdef01234567";
  const IDLE = "fedcba9876543210fedcba98";
  /** What reached the live turn's handle, and the faults said on its record. */
  const heard = /** @type {{ event: string, payload: any }[]} */ ([]);
  const faults = /** @type {string[]} */ ([]);
  /** The live turn's handle: answers `{}`, or as `answer` says. @type {(event: string, payload: any) => Promise<any>} */
  let answer = async () => ({});

  test("an unknown token is refused before its body is read; a known one with a live turn reaches its handle and is answered {}; with none, {}; a page of another site is refused; a bad event is refused", async () => {
    const t = await startApp({ configure: (cfg) => void (cfg.server.maxBodyBytes = 2000) });
    closing.push(() => t.stop());
    const mcp = /** @type {any} */ (t.app).mcp;
    const known = mcp.contextFor;
    mcp.contextFor = (/** @type {string} */ token) =>
      token === TOKEN
        ? { turn: { done: false }, hookAnswer: async (/** @type {string} */ event, /** @type {any} */ payload) => (heard.push({ event, payload }), answer(event, payload)), hookFault: (/** @type {string} */ why) => void faults.push(why) }
        : token === IDLE
          ? { turn: { done: true }, hookAnswer: null, hookFault: null }
          : known(token);
    /** @param {string} token @param {string} event @param {string} body @param {Record<string, string>} [headers] */
    const post = (token, event, body, headers = {}) => fetch(`${t.url}/mcp/${token}/hooks/${event}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body });
    const payload = JSON.stringify({ session_id: "s1", hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "ls" } });

    const gone = await post("0123abcd", "PreToolUse", JSON.stringify({ pad: "x".repeat(5000) }));
    assert.deepEqual([gone.status, (await gone.json()).error], [404, "unknown Filament MCP token (the conversation is gone)"], "its token is looked at before its body");

    const ok = await post(TOKEN, "PreToolUse", payload);
    assert.deepEqual([ok.status, await ok.json()], [200, {}], "carry on");
    assert.deepEqual(heard, [{ event: "PreToolUse", payload: JSON.parse(payload) }], "the live turn's handle heard it, its event and payload as they came");

    const idle = await post(IDLE, "Stop", "{}");
    assert.deepEqual([idle.status, await idle.json()], [200, {}], "no turn running: carry on");
    assert.equal(heard.length, 1);

    const page = await post(TOKEN, "PreToolUse", payload, { Origin: "http://evil.example" });
    assert.equal(page.status, 403, "a page of another site reaches no hook");
    const bad = await post(TOKEN, "Notification", payload);
    assert.equal(bad.status, 404, "an event Filament takes no hook at");
    assert.match((await bad.json()).error, /PreToolUse, PostToolUse, UserPromptSubmit, Stop, PreCompact/);
    const get = await fetch(`${t.url}/mcp/${TOKEN}/hooks/PreToolUse`);
    assert.equal(get.status, 405);
    const big = await post(TOKEN, "PostToolUse", JSON.stringify({ tool_response: "x".repeat(5000) }));
    assert.equal(big.status, 413, "past the cap");
    const notJson = await post(TOKEN, "Stop", "{ not json");
    assert.equal(notJson.status, 400);
    assert.equal(heard.length, 1, "none of those reached the turn");
    assert.equal(faults.length, 1, "the one past the cap is said on the turn's record");
    assert.match(faults[0], /^the agent's PostToolUse hook was answered \{\} \(carry on\): its payload was past/);

    // A handle that throws, or answers no object: carry on, said on the turn's record.
    answer = async () => {
      throw new Error("boom");
    };
    const threw = await post(TOKEN, "UserPromptSubmit", JSON.stringify({ prompt: "hi" }));
    assert.deepEqual([threw.status, await threw.json()], [200, {}]);
    answer = async () => /** @type {any} */ ("words");
    const wrong = await post(TOKEN, "PostToolUse", "{}");
    assert.deepEqual([wrong.status, await wrong.json()], [200, {}]);
    assert.deepEqual(faults.slice(1), ["the agent's UserPromptSubmit hook was answered {} (carry on): Filament's answer failed (boom)", "the agent's PostToolUse hook was answered {} (carry on): Filament's answer was no object"]);
    mcp.contextFor = known;
  });

  test("a handle that takes past its deadline is answered {} within the hook's own time, said once", async () => {
    assert.ok(HOOK_ANSWER_MS < HOOK_TIMEOUT_S * 1000, "the door answers before the agent's hook gives up");
    const said = /** @type {string[]} */ ([]);
    const door = createAgentHookDoor({
      contextFor: () => ({ conv: null, turn: { done: false }, cwd: "", upstream: null, native: false, chain: null, turnId: null, graph: false, emit: null, hookAnswer: () => new Promise(() => {}), hookFault: (why) => void said.push(why) }),
      server: () => ({ maxBodyBytes: 1_000_000 }),
      answerMs: 50,
    });
    const server = http.createServer((req, res) => void door(req, res, "tok", "Stop"));
    await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
    closing.push(() => new Promise((r) => server.close(() => r(undefined))));
    const r = await fetch(`http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}/`, { method: "POST", body: "{}" });
    assert.deepEqual([r.status, await r.json()], [200, {}]);
    assert.deepEqual(said, ["the agent's Stop hook was answered {} (carry on): Filament's answer took past 0.05 s"]);
  });

  test("the log says a hook's path by its door, never by its token", () => {
    assert.equal(pathShown(`/mcp/${TOKEN}/hooks/PreToolUse`), "/mcp/…");
  });
});

describe("the token's live turn", () => {
  test("the bridge hands the door the running turn's own handle, none between turns, and says a fault once on that turn's record", async () => {
    const bridge = new AcpBridge({ log: () => {} });
    try {
      const answered = /** @type {string[]} */ ([]);
      const turn = new LiveTurn({ toolsAt: { chain: null, turn: null, graph: false, hookAnswer: async (event) => (answered.push(event), {}) } });
      // The turn's record's notes, as the bridge lays them on a turn it runs.
      const notes = /** @type {string[]} */ ([]);
      /** @type {any} */ (turn).notes = notes;
      bridge.convs.set("k", /** @type {any} */ ({ sessionId: "s1", cwd: "/w", upstreamId: "cc", mcpToken: "tok1" }));
      bridge.turns.set("s1", turn);
      const ctx = bridge.contextForMcpToken("tok1");
      assert.equal(typeof ctx?.hookAnswer, "function");
      assert.deepEqual(await ctx?.hookAnswer?.("PreToolUse", {}), {});
      assert.deepEqual(answered, ["PreToolUse"]);
      ctx?.hookFault?.("first");
      ctx?.hookFault?.("second");
      assert.deepEqual(notes, ["acp: first"], "once a turn");
      turn.finish({}, null);
      assert.equal(turn.toolsAt?.hookAnswer, undefined, "an ended turn keeps no handle");
      const later = bridge.contextForMcpToken("tok1");
      assert.deepEqual([later?.hookAnswer, later?.hookFault], [null, null], "between turns: none");
    } finally {
      bridge.shutdown();
    }
  });
});

describe("the session's options", () => {
  /**
   * One turn's plan for a Claude session at `version`. @param {string} version
   * @param {{ memoryWanted?: boolean, token?: string | null, mcpBase?: string | null, hooksRefused?: (url: string) => string | null }} [o]
   */
  const plan = (version, { memoryWanted = true, token = "tok", mcpBase = "http://127.0.0.1:20399", hooksRefused } = {}) => {
    const init = claudeInit(version);
    /** @type {string[]} */
    const notes = [];
    const p = planToolset({ acp: CLAUDE.acp, upstream: CLAUDE, proc: { initResult: init }, profile: readProfile(init, confirmedOf(CLAUDE)), turn: { bridge: "prompts", toolsAt: {} }, fullBridge: false, cwd: "/w", mcpBase, memoryWanted, existingToken: token, notes, ...(hooksRefused ? { hooksRefused } : {}) });
    return { p, notes, settings: /** @type {any} */ (p.sessionMeta)._meta?.claudeCode?.options?.settings };
  };

  test("a Claude session offered Filament's server carries a hook at each event under its MCP address; without the server, or on an adapter before the one read, none", () => {
    const { p, settings, notes } = plan(HOOKS_FROM);
    assert.equal(p.wantMcp, true);
    assert.deepEqual(Object.keys(settings.hooks), [...HOOK_EVENTS]);
    for (const event of HOOK_EVENTS)
      assert.deepEqual(settings.hooks[event], [{ hooks: [{ type: "http", url: `http://127.0.0.1:20399/mcp/tok/hooks/${event}`, timeout: HOOK_TIMEOUT_S }] }], "no matcher: every tool's calls");
    assert.ok(!notes.some((n) => /hooks/.test(n)), notes.join("\n"));
    assert.equal(plan(HOOKS_FROM, { memoryWanted: false }).settings.hooks, undefined, "no server of Filament's offered: no token, no hooks");
    assert.equal(plan(HOOKS_FROM, { mcpBase: null, memoryWanted: false }).settings.hooks, undefined);
    const older = plan("0.92.0");
    assert.equal(older.settings.hooks, undefined);
    assert.ok(older.notes.includes(`acp: Claude Code's adapter is given none of Filament's hooks: it is older than ${HOOKS_FROM}, the one read taking them in a session's settings`), older.notes.join("\n"));
  });

  test("its options, the session's fingerprint, stay the same across turns at the same token, and move with a new one", () => {
    const optionsOf = (/** @type {any} */ p) => JSON.stringify(p.sessionMeta._meta.claudeCode.options);
    assert.equal(optionsOf(plan(HOOKS_FROM).p), optionsOf(plan(HOOKS_FROM).p));
    assert.notEqual(optionsOf(plan(HOOKS_FROM).p), optionsOf(plan(HOOKS_FROM, { token: "other" }).p));
  });

  test("where the person's own settings may keep the hooks from Claude Code, the record says why, naming no address", () => {
    const at = (/** @type {Record<string, any>} */ files, platform = "linux") =>
      claudeHooksRefused({ cwd: "/p", env: { CLAUDE_CONFIG_DIR: "/home/me/.claude" }, platform, read: (f) => {
        const k = f.replace(/\\/g, "/");
        if (!(k in files)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
        return JSON.stringify(files[k]);
      } });
    const url = hookAddress("http://127.0.0.1:20399/mcp/tok", "PreToolUse");
    assert.equal(at({})(url), null, "nothing set: nothing refuses them");
    assert.equal(at({ "/home/me/.claude/settings.json": { disableAllHooks: true } })(url), "/home/me/.claude/settings.json sets disableAllHooks".replace(/\//g, process.platform === "win32" ? "\\" : "/"));
    assert.equal(at({ "/etc/claude-code/managed-settings.json": { allowManagedHooksOnly: true } })(url), `the organization's managed settings (${claudeManagedSettings("linux")}) allow only managed hooks (allowManagedHooksOnly)`);
    assert.equal(at({ "/home/me/.claude/settings.json": { allowManagedHooksOnly: true } })(url), null, "only managed settings say it");
    assert.match(String(at({ "/p/.claude/settings.json": { allowedHttpHookUrls: ["https://hooks.example.com/*"] } })(url)), /^allowedHttpHookUrls \(.*settings\.json\) names no address of Filament's hooks$/);
    assert.equal(at({ "/p/.claude/settings.json": { allowedHttpHookUrls: ["https://hooks.example.com/*"] }, "/home/me/.claude/settings.json": { allowedHttpHookUrls: ["http://127.0.0.1:*/mcp/*"] } })(url), null, "merged across the files");
    assert.equal(at({ "/p/.claude/settings.local.json": { allowedHttpHookUrls: ["*"] } })(url), null);
    assert.equal(claudeManagedSettings("win32"), "C:\\Program Files\\ClaudeCode\\managed-settings.json");
    assert.equal(claudeManagedSettings("darwin"), "/Library/Application Support/ClaudeCode/managed-settings.json");
    const { notes } = plan(HOOKS_FROM, { hooksRefused: () => "/p/.claude/settings.json sets disableAllHooks" });
    const said = notes.filter((n) => n.includes("may keep Filament's hooks"));
    assert.deepEqual(said, ["acp: Claude Code's own settings may keep Filament's hooks from reaching it: /p/.claude/settings.json sets disableAllHooks"]);
    assert.ok(!said[0].includes("tok"), "no token in the record");
  });

  test("the session's record on disk keeps no hook, as their addresses carry its token; opened again it is given them at its new token, the person's headers still last", async () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-hooks-kept-"));
    try {
      const stateFile = join(dir, "acp-sessions.json");
      const map = new SessionMap({ stateFile, log: () => {} });
      const settings = { attribution: { commit: "" }, hooks: claudeHooks("http://127.0.0.1:20399/mcp/secret0token"), env: { [CLAUDE_HEADERS_VAR]: "X-Mine: 1" } };
      map.set("one", /** @type {any} */ ({ sessionId: "s-one", upstreamId: "cc", cwd: dir, turns: 1, lastUsed: Date.now(), opened: { modelId: "m", mcpServers: [{ type: "http", name: "filament", url: "http://127.0.0.1:20399/mcp/secret0token", headers: [] }], sessionMeta: { _meta: { claudeCode: { options: { settings } } } } } }));
      map.flush();
      assert.ok(!readFileSync(stateFile, "utf8").includes("secret0token"), "no token on disk");
      const again = new SessionMap({ stateFile, log: () => {} });
      again.load();
      const meta = /** @type {any} */ (again.get("one")).opened.sessionMeta;
      assert.deepEqual(meta._meta.claudeCode.options.settings, { attribution: { commit: "" } });
      // As the bridge's #openAgain gives them again: the hooks at the address its own server is given now, then the
      // person's headers as they stand.
      const opened = withSettingsHeaders(withSettingsHooks(meta, "http://127.0.0.1:20399/mcp/newtoken"), "X-Mine: 1");
      assert.deepEqual(Object.keys(opened._meta.claudeCode.options.settings), ["attribution", "hooks", "env"], "as a turn lays them, so its fingerprint is a turn's");
      assert.equal(opened._meta.claudeCode.options.settings.hooks.Stop[0].hooks[0].url, "http://127.0.0.1:20399/mcp/newtoken/hooks/Stop");
      assert.deepEqual(withSettingsHooks({ _meta: { claudeCode: { options: {} } } }, "http://x/mcp/t"), { _meta: { claudeCode: { options: {} } } }, "a session that takes no settings takes none");
    } finally {
      await removeDirs(dir);
    }
  });
});

describe("end to end, with Claude's fake adapter", () => {
  test("each hook a turn's Claude POSTs reaches the turn, is answered {}, and is counted on its record; the next turn at the same token opens nothing again", async () => {
    let calls = "";
    const t = await startApp({
      configure: (cfg, { dataDir }) => {
        calls = join(dataDir, "calls.jsonl");
        // Steering offers Filament's server to an outside client's turn: the session holds a token of Filament's.
        cfg.upstreams = [{ id: "cc", name: "cc", type: "acp", acp: { command: process.execPath, args: [FAKE_ACP_AGENT], env: { FAKE_ACP_CLAUDE: "1", FAKE_ACP_CALLS: calls, FAKE_ACP_SESSION_CAPS: "resume,close" }, cwdDefault: dataDir, permissions: "allow-all", steering: true } }];
        cfg.routes = [{ match: "cc/*", upstream: "cc", upstreamModel: "{1}", enabled: true }];
      },
    });
    closing.push(() => t.stop());
    const conv = { "x-filament-conversation": "hooked" };
    /** @param {any[]} messages */
    const ask = async (messages) => {
      const seen = new Set((await t.records(20)).map((/** @type {any} */ x) => x.id));
      const r = await t.post("/v1/messages", { model: "cc/fake-a", max_tokens: 100, messages }, conv);
      assert.equal(r.status, 200, await r.clone().text());
      await r.text();
      return until(() => t.records(20).then((rs) => rs.find((/** @type {any} */ x) => !seen.has(x.id) && x.status !== "pending")), "the turn's record");
    };
    const rec = await ask([{ role: "user", content: "~hooked" }]);
    const hooks = lines(calls).filter((c) => c.method === "hook");
    assert.deepEqual(hooks.map((h) => [h.event, h.status, h.answer]), ["UserPromptSubmit", "PreToolUse", "PostToolUse", "Stop"].map((e) => [e, 200, "{}"]), JSON.stringify(hooks));
    assert.deepEqual(rec.acp?.hooks, { UserPromptSubmit: 1, PreToolUse: 1, PostToolUse: 1, Stop: 1 }, "each reached the turn");
    const [open] = lines(calls).filter((c) => c.method === "session/new");
    const token = String(open.mcpUrl).split("/").pop();
    assert.equal(open.settings?.hooks?.PreToolUse?.[0]?.hooks?.[0]?.url, `${open.mcpUrl}/hooks/PreToolUse`, "at the session's own MCP address");
    const second = await ask([{ role: "user", content: "~hooked" }, { role: "assistant", content: "Hooked." }, { role: "user", content: "~hooked again" }]);
    assert.deepEqual(lines(calls).filter((c) => /^session\/(new|resume|load)$/.test(c.method)).map((c) => c.method), ["session/new"], "the same options: nothing opened again");
    assert.deepEqual(second.acp?.hooks, { UserPromptSubmit: 1, PreToolUse: 1, PostToolUse: 1, Stop: 1 }, "the second turn's own");
    assert.ok(lines(calls).filter((c) => c.method === "hook").slice(4).every((h) => h.status === 200), "at the same token");
    assert.ok(!JSON.stringify(rec).includes(String(token)), "no token on the record");
  });

  test("a session opened again after a restart, outside a turn, is given its hooks at its new token", async () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-hooks-restart-"));
    const stateFile = join(dir, "acp-sessions.json");
    const calls = join(dir, "calls.jsonl");
    const up = { id: "cc", name: "cc", type: "acp", acp: { command: process.execPath, args: [FAKE_ACP_AGENT], env: { FAKE_ACP_CLAUDE: "1", FAKE_ACP_CALLS: calls, FAKE_ACP_OWN_COMPACT: "1", FAKE_ACP_SESSION_CAPS: "resume,close" }, cwdDefault: dir, permissions: "allow-all", steering: true } };
    const MCP = "http://127.0.0.1:9";
    /** @param {AcpBridge} b @param {string} text */
    const say = (b, text) => b.run({ upstream: up, modelId: "fake-a", format: "anthropic", body: { model: "m", max_tokens: 100, messages: [{ role: "user", content: text }] }, conversationId: "chat", onEvent: () => {}, mcpBase: MCP, toolsAt: { chain: null, turn: null, graph: false } });
    const one = new AcpBridge(/** @type {any} */ ({ log: () => {}, stateFile }));
    /** @type {AcpBridge | null} */
    let two = null;
    try {
      const first = await say(one, "hello");
      await until(() => existsSync(stateFile) && readFileSync(stateFile, "utf8").includes(String(first.sessionId)), "the chat saved, for a restart to read");
      one.shutdown();
      assert.ok(!readFileSync(stateFile, "utf8").includes("/hooks/"), "no hook on disk");
      two = new AcpBridge(/** @type {any} */ ({ log: () => {}, stateFile }));
      await two.compactOwn({ upstream: up, conversationId: "chat", keep: "", fork: false, record: () => 1 });
      const [open] = lines(calls).filter((c) => c.method === "session/new");
      const reopened = lines(calls).filter((c) => c.method === "session/resume").at(-1);
      assert.ok(reopened, "opened again outside a turn");
      const url = String(reopened.mcpUrl);
      assert.notEqual(url, open.mcpUrl, "at a new token");
      for (const event of HOOK_EVENTS) assert.equal(reopened.settings?.hooks?.[event]?.[0]?.hooks?.[0]?.url, `${url}/hooks/${event}`, event);
      assert.equal(two.contextForMcpToken(url.split("/").pop())?.conv?.sessionId, first.sessionId, "the new token finds the session");
    } finally {
      one.shutdown();
      two?.shutdown();
      await removeDirs(dir);
    }
  });
});
