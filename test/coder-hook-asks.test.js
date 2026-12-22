// @ts-check
// A plugin's pre-tool hook that answers `permissionDecision: "ask"` on a coding agent's call: the person is asked at
// the hook, in Full access too, as neither Claude Code's own ask nor Codex's approval may come after it. Fakes:
// fixtures/fake-acp-agent.mjs `~queue`, fixtures/fake-codex-app-server.mjs `~hooked`.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { FAKE_ACP_AGENT, parseSse, startApp } from "./helpers/app.js";
import { callsIn } from "./helpers/fake-calls.js";
import { removeDirs, until } from "./helpers/wait.js";
import { NODE } from "./helpers/runtime.js";

const FAKE_CODEX = join(import.meta.dirname, "fixtures", "fake-codex-app-server.mjs");
const ASKS = `process.stdin.resume().on("end", () => console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: "Look first" } })));\n`;

describe("a plugin's hook that asks for the person's yes on a coding agent's call", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  const root = mkdtempSync(join(tmpdir(), "filament-hook-asks-"));
  const folder = join(root, "project");
  const calls = join(root, "calls.jsonl");
  const gates = join(root, "gates");
  const ticks = join(root, "ticks");
  const was = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME };
  /** @param {string} path @param {unknown} body */
  const put = (path, body) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof body === "string" ? body : JSON.stringify(body));
  };
  before(async () => {
    for (const d of [folder, gates, ticks]) mkdirSync(d);
    for (const g of ["q1", "q2", "end"]) writeFileSync(join(gates, g), "");
    writeFileSync(join(ticks, "done"), "");
    const market = join(root, ".claude", "plugins", "marketplaces", "acme");
    const guard = join(market, "plugins", "guard");
    put(join(root, ".claude", "plugins", "known_marketplaces.json"), { acme: { source: { source: "github", repo: "acme/plugins" }, installLocation: market } });
    put(join(market, ".claude-plugin", "marketplace.json"), { name: "acme", plugins: [{ name: "guard", source: "./plugins/guard" }] });
    put(join(guard, ".claude-plugin", "plugin.json"), { name: "guard", version: "1.0.0" });
    put(join(guard, "asks.cjs"), ASKS);
    put(join(guard, "hooks", "hooks.json"), { hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: 'node "${CLAUDE_PLUGIN_ROOT}/asks.cjs"' }] }] } });
    process.env.USERPROFILE = root;
    process.env.HOME = root;
    shim = await startApp({
      configure: (cfg) => {
        const agent = (/** @type {string} */ file, /** @type {Record<string, string>} */ env) => ({ command: NODE, args: [file], env, cwdDefault: folder, permissions: "allow-all" });
        cfg.upstreams = [
          { id: "cp", name: "cp", type: "acp", acp: agent(FAKE_ACP_AGENT, { FAKE_ACP_CLAUDE: "1", FAKE_ACP_CALLS: calls, FAKE_ACP_QUEUE_GATE: gates, FAKE_ACP_PRE_HOOK: "1" }) },
          { id: "codex", name: "Codex", type: "codex", acp: agent(FAKE_CODEX, { FAKE_CODEX_TICK_DIR: ticks }) },
        ];
        cfg.routes = ["cp", "codex"].map((u) => ({ match: `${u}/*`, upstream: u, upstreamModel: "{1}", enabled: true }));
        cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
      },
    });
    const r = await shim.api("/api/plugins/install", { method: "POST", body: { from: "claude/acme", name: "guard" } });
    assert.equal(r.status, 200, await r.clone().text());
  });
  after(async () => {
    await shim.stop();
    for (const [k, v] of Object.entries(was)) if (v === undefined) delete process.env[k];
    else process.env[k] = v;
    await removeDirs(root);
  });

  /** A Full access chat's turn with the plugin on, as the page sends one. @param {string} model @param {string} content */
  const turn = async (model, content) => {
    const made = await shim.api("/api/sessions", { method: "POST", body: { cwd: folder, model, preset: "plain", settings: { plugins: { on: [{ id: "guard@acme", hooks: true }] } } } });
    const id = String((await made.json()).id);
    const res = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: true, runEvents: true } });
    assert.equal(res.status, 200);
    return { res, runId: String(res.headers.get("x-filament-request-id")) };
  };
  /** @param {string} runId @returns {Promise<any[]>} */
  const events = async (runId) => (await (await shim.api(`/api/runs/${encodeURIComponent(runId)}/events?since=0&limit=5000`)).json()).events;
  /** Answers the run's cards as they go up, `most` of them. @param {string} runId @param {"allow" | "deny"} choice @param {number} most */
  const answered = async (runId, choice, most) => {
    /** @type {Set<string>} */
    const seen = new Set();
    /** @type {any[]} */
    const asks = [];
    while (asks.length < most) {
      const ask = await until(async () => (await events(runId)).find((e) => e.type === "ask" && !seen.has(e.id)), "a card");
      seen.add(ask.id);
      asks.push(ask);
      const r = await shim.api(`/api/runs/${encodeURIComponent(runId)}/answer`, { method: "POST", body: { ask: ask.id, outcome: "answered", answers: { permission: { chosen: [choice] } } } });
      assert.equal(r.status, 200, await r.clone().text());
    }
    return asks;
  };
  /** @param {Response} res */
  const words = async (res) => {
    let said = "";
    for (const { event, data } of parseSse(await res.text())) if (event !== "filament_run" && data?.type === "content_block_delta") said += data.delta?.text ?? "";
    return said;
  };

  test("Claude Code's call waits on the person's card at its hook; a no refuses it", async () => {
    const from = existsSync(calls) ? callsIn(calls).length : 0;
    const t = await turn("cp/fake-a", "~queue");
    const asks = await answered(t.runId, "deny", 2);
    await words(t.res);
    assert.match(JSON.stringify(asks[0]), /The hook of the plugin guard@acme asks for your yes first: Look first/);
    const pre = callsIn(calls).slice(from).filter((c) => c.method === "hook" && c.event === "PreToolUse").map((c) => JSON.parse(c.answer).hookSpecificOutput?.permissionDecision);
    assert.deepEqual(pre, ["deny", "deny"]);
  });

  test("Codex's command waits on the person's card at its hook: a yes runs it, a no refuses it", async () => {
    const yes = await turn("codex/gpt-6-astra", "~hooked echo hi");
    const [ask] = await answered(yes.runId, "allow", 1);
    assert.match(JSON.stringify(ask), /The hook of the plugin guard@acme asks for your yes first: Look first/);
    assert.doesNotMatch(await words(yes.res), /refused/);
    const no = await turn("codex/gpt-6-astra", "~hooked echo hi");
    await answered(no.runId, "deny", 1);
    assert.match(await words(no.res), /^refused:/);
  });
});
