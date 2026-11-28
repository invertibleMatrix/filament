// @ts-check
// An agent that keeps only so much of its MCP servers' tools (the owner's chat of 11-25: Antigravity's agy 1.5.15 fills
// one budget for every server's tools, smallest first, and leaves the rest out of its model's prompt without a word —
// beside a GitHub server, Filament's task graph, agent tool, mailbox, artifact, browser, flow and background command were
// left out). Filament's own tools are fitted to their share first, and every other server lists only what is left,
// smallest first, through the allowance relay.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { firstSentence, fitTools, keepSmallest, shareBudget, shortenTool, toolBytes, toolGuide } from "../src/core/tool-budget.js";
import { allowanceFilter, ALLOWANCE_VAR } from "../src/adapters/agents/acp/mcp-allowance.js";
import { ALLOWANCE_SCRIPT, budgetOf, relayServer, withinBudget } from "../src/adapters/agents/acp/toolset.js";
import { RELAY_ADDRESS_VAR } from "../src/adapters/agents/acp/mcp-relay.js";
import { readProfile } from "../src/adapters/agents/acp/profile.js";
import { confirmedOf } from "../src/core/catalogues.js";
import { toolLimitsAt } from "../src/core/tool-limits.js";
import { PROBED_TOOL_LIMITS } from "../src/core/tool-limits-probed.js";
import { McpToolServer } from "../src/http/mcp.js";

/** A tool of about `n` bytes as the agent measures it. @param {string} name @param {number} n */
const sized = (name, n) => {
  const params = { type: "object", properties: { x: { type: "string", description: "Anything." } } };
  const base = toolBytes({ name, description: "", inputSchema: params });
  return { name, description: "w".repeat(Math.max(0, n - base)), inputSchema: params };
};

describe("a tool measured as Antigravity measures it", () => {
  // (fails before: yes — there was no measure: Filament never knew how much of an agent's budget its tools took)
  test("the bytes of { name, description, parameters } as Go writes them, < > & escaped", () => {
    const t = { name: "a", description: "x<y", inputSchema: { type: "object" } };
    assert.equal(toolBytes(t), JSON.stringify({ name: "a", description: "x<y", parameters: { type: "object" } }).length + 5, "< as \\u003c, five bytes more");
    assert.equal(toolBytes({ name: "é", description: "" }), JSON.stringify({ name: "é", description: "", parameters: {} }).length + 1, "UTF-8 bytes, not characters");
    assert.equal(toolBytes(sized("t", 2000)), 2000);
  });
  test("a sentence ends where a new one starts, not at an abbreviation", () => {
    assert.equal(firstSentence("Run it, e.g. a build. Then wait."), "Run it, e.g. a build.");
    assert.equal(firstSentence("One `x`. `y` too"), "One `x`.");
    assert.equal(firstSentence("No end here"), "No end here");
  });
});

describe("Filament's own tools fitted to their share", () => {
  const agent = {
    name: "agent",
    description: "Launch a sub-agent. It works on its own and reports back.",
    inputSchema: { type: "object", properties: { prompt: { type: "string", description: `The whole task. ${"Say what to read and what to report. ".repeat(60)}` }, model: { type: "string", enum: ["a", "b"], description: `The model. ${"Left out, the chat's own. ".repeat(40)}` } }, required: ["prompt"] },
  };
  const small = sized("checklist", 900);
  // (fails before: yes — Filament served every tool whole, 54,639 bytes in the owner's chat beside GitHub's 50 KB, and
  // Antigravity left its seven largest out)
  test("whole where they fit; else the largest shortened, a step at a time, and every tool still listed", () => {
    const whole = fitTools([agent, small], 100_000);
    assert.deepEqual([whole.shortened, whole.over, whole.tools[0]], [[], false, agent]);
    const fit = fitTools([agent, small], toolBytes(agent) - 1000 + toolBytes(small));
    assert.deepEqual(fit.shortened, ["agent"]);
    assert.equal(fit.over, false);
    assert.deepEqual(fit.tools.map((t) => t.name), ["agent", "checklist"]);
    assert.equal(fit.tools[1], small, "the small one untouched");
    assert.equal(fit.tools[0].inputSchema.properties.prompt.description, "The whole task.", "its first sentence");
    assert.deepEqual(fit.tools[0].inputSchema.properties.model.enum, ["a", "b"], "the shape kept");
    assert.deepEqual(fit.tools[0].inputSchema.required, ["prompt"]);
    assert.equal(fit.tools[0].description, agent.description, "its own words kept at the first step");
    assert.ok(fit.bytes <= toolBytes(agent) - 1000 + toolBytes(small));
  });
  test("the second step leaves the parameters' words out and keeps the tool's first sentence; past it, said over", () => {
    const two = shortenTool(agent, 2);
    assert.equal(two.description, "Launch a sub-agent.");
    assert.equal(two.inputSchema.properties.prompt.description, undefined);
    assert.equal(two.inputSchema.properties.prompt.type, "string");
    const tight = fitTools([agent, small], 10);
    assert.equal(tight.over, true);
    assert.deepEqual(tight.tools.map((t) => t.name), ["agent", "checklist"], "none left out: a shortened tool beats one never seen");
  });
  // (fails before: yes — the owner's of 11-25: beside GitHub, agent, tasks and artifact lost every parameter's words,
  // which no longer reached the agent anywhere)
  test("what a shortened tool said, in full: its own words, then each parameter's by its path", () => {
    const tasks = {
      name: "tasks",
      description: "The graph. Kept across turns.",
      inputSchema: { type: "object", properties: { action: { type: "string", description: "add: new tasks. done: a finished one." }, tasks: { type: "array", items: { type: "object", properties: { goal: { description: "What must be true. Said whole." }, id: { type: "string" } } } } } },
    };
    const guide = toolGuide([agent, tasks, small], ["tasks"]);
    assert.equal(guide, "## tasks\nThe graph. Kept across turns.\n- `action`: add: new tasks. done: a finished one.\n- `tasks[].goal`: What must be true. Said whole.");
    assert.equal(toolGuide([agent, tasks], []), "", "none shortened, none said");
    assert.match(toolGuide([agent], ["agent"]), /^## agent\nLaunch a sub-agent\. It works on its own and reports back\.\n- `prompt`: The whole task\. Say what/);
  });
});

describe("another server's tools within what is left", () => {
  test("smallest first, in the server's own order, the rest named", () => {
    const tools = [sized("big", 3000), sized("a", 1000), sized("mid", 2000), sized("b", 1000)];
    const kept = keepSmallest(tools, 4100);
    assert.deepEqual(kept.tools.map((t) => t.name), ["a", "mid", "b"]);
    assert.deepEqual([kept.left, kept.bytes], [["big"], 4000]);
  });
  test("Filament's own come first: a third of the budget for the others, split evenly", () => {
    assert.deepEqual(shareBudget(56_000, 0), { own: 56_000, each: 0 });
    assert.deepEqual(shareBudget(56_000, 2), { own: 37_334, each: 9_333 });
  });
  // (fails before: yes — the chat's servers went to Antigravity as they were, and its smallest-first fill took the
  // room of Filament's largest tools)
  test("the relay passes everything through but the list of tools, which it cuts across its pages", () => {
    const said = /** @type {string[]} */ ([]);
    const f = allowanceFilter(2500, (w) => said.push(w));
    assert.equal(f.toServer('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'), '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}');
    assert.equal(f.toAgent("not json"), "not json");
    f.toServer(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }));
    const page1 = JSON.parse(f.toAgent(JSON.stringify({ jsonrpc: "2.0", id: 2, result: { tools: [sized("x", 2000), sized("y", 1000)], nextCursor: "c" } })));
    assert.deepEqual([page1.result.tools.map((/** @type {any} */ t) => t.name), page1.result.nextCursor], [["y"], "c"]);
    f.toServer(JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list", params: { cursor: "c" } }));
    const page2 = JSON.parse(f.toAgent(JSON.stringify({ jsonrpc: "2.0", id: 3, result: { tools: [sized("z", 1000), sized("w", 1000)] } })));
    assert.deepEqual(page2.result.tools.map((/** @type {any} */ t) => t.name), ["z"], "what the first page took is gone");
    assert.match(said.join("\n"), /left out: x/);
    const other = JSON.stringify({ jsonrpc: "2.0", id: 9, result: { tools: [sized("q", 5000)] } });
    assert.equal(f.toAgent(other), other, "an answer to no list of the agent's is its own");
    f.toServer(JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/list" }));
    const again = JSON.parse(f.toAgent(JSON.stringify({ jsonrpc: "2.0", id: 4, result: { tools: [sized("x", 2000)] } })));
    assert.deepEqual(again.result.tools.map((/** @type {any} */ t) => t.name), ["x"], "a list asked again begins the allowance again");
    // (fails before: yes — the review of 11-25: two lists at once shared one allowance, the second cut by what the first took)
    f.toServer(JSON.stringify({ jsonrpc: "2.0", id: 5, method: "tools/list" }));
    f.toServer(JSON.stringify({ jsonrpc: "2.0", id: 6, method: "tools/list" }));
    const a = JSON.parse(f.toAgent(JSON.stringify({ jsonrpc: "2.0", id: 5, result: { tools: [sized("x", 2000)] } })));
    const b = JSON.parse(f.toAgent(JSON.stringify({ jsonrpc: "2.0", id: 6, result: { tools: [sized("x", 2000)] } })));
    assert.deepEqual([a.result.tools.length, b.result.tools.length], [1, 1], "each listing its own allowance");
  });
  test("the relay starts the server and cuts its list, end to end", async () => {
    const server = `
      const rl = require("readline").createInterface({ input: process.stdin });
      const pad = (n) => ({ name: "t" + n, description: "w".repeat(n), inputSchema: { type: "object" } });
      rl.on("line", (l) => { const m = JSON.parse(l); if (m.method === "tools/list") process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { tools: [pad(3000), pad(100), pad(200)] } }) + "\\n"); });`;
    const p = spawn(process.execPath, [ALLOWANCE_SCRIPT, process.execPath, "-e", server], { env: { ...process.env, [ALLOWANCE_VAR]: "800" }, stdio: ["pipe", "pipe", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    const line = new Promise((r) => createInterface({ input: p.stdout }).once("line", r));
    p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })}\n`);
    const got = JSON.parse(String(await line));
    p.stdin.end();
    const code = await new Promise((r) => p.once("close", r));
    assert.deepEqual(got.result.tools.map((/** @type {any} */ t) => t.name), ["t100", "t200"]);
    assert.match(err, /left out: t3000/);
    assert.equal(code, 0, "out as its server goes");
  });
});

describe("Antigravity's session given its servers within its budget", () => {
  const agy = { id: "antigravity-acp", acp: { command: "agy" } };
  const init = (/** @type {string} */ version) => ({ agentInfo: { name: "Antigravity ACP Server", version }, agentCapabilities: { _meta: { antigravity: { tier: true, systemPrompt: { append: true } } } } });
  test("its profile says its budget as probed on its version, an older one held to the oldest probed; Claude's says none", () => {
    const probed = toolLimitsAt("antigravity-acp", "1.5.15");
    assert.equal(typeof probed?.budget?.bytes, "number");
    assert.deepEqual(readProfile(init("1.5.15"), confirmedOf(agy)).toolLimits, probed);
    assert.equal(budgetOf(readProfile(init("1.5.15"), confirmedOf(agy))), probed?.budget?.bytes);
    assert.equal(budgetOf(readProfile(init("1.4.5"), confirmedOf(agy))), PROBED_TOOL_LIMITS["antigravity-acp"][0].limits.budget?.bytes, "no warrant that an older one has none");
    // (fails before: yes — the review of 11-28: the program Antigravity ran until an update, never probed, was held to
    // its new program's limits by version numbers of another program's)
    assert.equal(readProfile(init("1.5.2"), confirmedOf({ acp: { command: "agy_acp_server" } })).toolLimits, null, "its former program: none");
    assert.equal(budgetOf(readProfile(init("1.5.15"), confirmedOf({ acp: { command: "claude-agent-acp" } }))), null);
    assert.equal(budgetOf(readProfile(init("1.5.15"), confirmedOf({ acp: { command: "some-agent-acp" } }))), null, "an agent never probed: none");
  });
  test("each other server over stdio starts through the relay with its share; one over HTTP is given as it is, said", () => {
    const github = { name: "github", command: "github-mcp-server", args: ["stdio"], env: [{ name: "GITHUB_TOKEN", value: "t" }] };
    const web = { type: "http", name: "web", url: "https://example.com/mcp", headers: [] };
    const out = withinBudget([github, web], 56_000, { title: "Antigravity", execPath: "/app/filament", electron: true, here: true });
    assert.equal(out.own, 37_334);
    assert.equal(out.each, 9_333, "each other server's share, which the door's words are served by (s6 g-door)");
    const [g, w] = out.servers;
    assert.deepEqual([g.name, g.command, g.args], ["github", "/app/filament", [ALLOWANCE_SCRIPT, "github-mcp-server", "stdio"]]);
    assert.deepEqual(g.env, [{ name: "GITHUB_TOKEN", value: "t" }, { name: ALLOWANCE_VAR, value: "9333" }, { name: "ELECTRON_RUN_AS_NODE", value: "1" }, { name: "FILAMENT_MCP_ADDED", value: "ELECTRON_RUN_AS_NODE" }]);
    assert.equal(w, web);
    assert.match(out.words.join("\n"), /fitted to 37 KB/);
    assert.match(out.words.join("\n"), /web is given to Antigravity as it is \(reached over HTTP\)/);
    assert.deepEqual(withinBudget([github], null, { title: "Claude" }), { servers: [github], own: null, each: null, words: [] }, "no budget: as they are");
    assert.equal(withinBudget([], 56_000, { title: "Antigravity" }).own, 56_000, "alone, Filament's own have it all");
  });
  // (fails before: yes — s6 g-gateway: a chat's server at Filament's door was reached over HTTP, given as it was, its
  // tools free to crowd Filament's own out)
  test("a chat's server at Filament's door, over HTTP or through the relay, is given its share in its address", () => {
    const base = "http://127.0.0.1:4321";
    const door = { type: "http", name: "github", url: `${base}/mcp/c/chat/github/sig`, headers: [] };
    const relayed = { ...relayServer(`${base}/mcp/c/chat/linear/sig`, { name: "linear", execPath: "/app/filament", electron: false }) };
    const elsewhere = { type: "http", name: "web", url: "https://example.com/mcp", headers: [] };
    const out = withinBudget([door, relayed, elsewhere], 56_000, { title: "Antigravity", base, here: true });
    const [d, r, e] = out.servers;
    assert.equal(d.url, `${base}/mcp/c/chat/github/sig?allowance=6222`);
    assert.deepEqual(r.env, [{ name: RELAY_ADDRESS_VAR, value: `${base}/mcp/c/chat/linear/sig?allowance=6222` }]);
    assert.equal(e, elsewhere, "another's address, given as it is");
    assert.match(out.words.join("\n"), /\(github, linear\) list 6 KB of their tools each, their smallest first/);
  });
  // (fails before: yes — tools/list served every tool whole whatever the agent keeps)
  test("Filament's server lists its tools fitted to the session's share", async () => {
    const big = { name: "tasks", description: "The graph. More.", inputSchema: { type: "object", properties: { action: { type: "string", description: `What to do. ${"Long words. ".repeat(400)}` } } } };
    const tools = { list: () => [big, sized("wait", 600)], has: () => false, teamsOn: () => true };
    const listOf = async (/** @type {number | null} */ budget) => {
      const mcp = new McpToolServer({ bridge: { contextForMcpToken: () => ({ conv: null, turn: null, cwd: "/w", upstream: { id: "agy" }, native: false, chain: null, turnId: null, graph: true, budget }) }, tools: /** @type {any} */ (tools) });
      let body = "";
      const res = { writeHead() {}, end: (/** @type {string} */ s) => void (body = s), on() {} };
      await mcp.handle(/** @type {any} */ ({ method: "POST" }), /** @type {any} */ (res), "tok", { jsonrpc: "2.0", id: 1, method: "tools/list" });
      return JSON.parse(body).result.tools;
    };
    const whole = await listOf(null);
    assert.equal(whole[0].inputSchema.properties.action.description.length > 4000, true);
    const fitted = await listOf(1500);
    assert.deepEqual(fitted.map((/** @type {any} */ t) => t.name), ["tasks", "wait"]);
    assert.equal(fitted[0].inputSchema.properties.action.description, "What to do.");
  });
  // (fails before: yes — the shortened words went nowhere: the agent saw only the first sentence of each)
  test("the server says what the session's list shortens, in full, for its context; nothing where it shortens none", () => {
    const big = { name: "tasks", description: "The graph. More.", inputSchema: { type: "object", properties: { action: { type: "string", description: `What to do. ${"Long words. ".repeat(400)}` } } } };
    const tools = { list: () => [big, sized("wait", 600)], has: () => false, teamsOn: () => true };
    const guideAt = (/** @type {number | null} */ budget) =>
      new McpToolServer({ bridge: { contextForMcpToken: (/** @type {string} */ t) => (t === "tok" ? { conv: null, turn: null, cwd: "/w", upstream: { id: "agy" }, native: false, chain: null, turnId: null, graph: true, budget } : null) }, tools: /** @type {any} */ (tools) });
    const guide = guideAt(1500).guideFor("tok");
    assert.equal(guide, toolGuide([big], ["tasks"]));
    assert.ok(guide?.includes(big.inputSchema.properties.action.description.trim()), "the parameter's words whole");
    assert.equal(guideAt(100_000).guideFor("tok"), null, "whole where they fit");
    assert.equal(guideAt(null).guideFor("tok"), null, "no budget, no guide");
    assert.equal(guideAt(1500).guideFor("gone"), null, "no session behind the token");
  });
});

