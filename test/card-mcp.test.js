// @ts-check
// Which of a chat's MCP servers an agent is given (core/card-mcp.js): a card's `servers` names the only ones, where
// another agent uses it — its sub-agent is offered their tools alone, and a chat another agent started as it is refused
// the rest in words, its tools unchanged —, and never in a chat the person gives it. And a rule on every tool of one
// server, `mcp__<server>__*`.
// (fails before: yes — an agent had every server the chat had, or none; a rule named one tool)
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { removeDirs } from "./helpers/wait.js";
import { startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";
import { NODE } from "./helpers/runtime.js";
import { CARD_SERVERS_MOST, cardServers, givesServer, serverOfTool } from "../src/core/card-mcp.js";
import { CUSTOM_BLOCK, cardHold, heldContextText, metaContextText } from "../src/core/meta-words.js";
import { MCP_DOOR } from "../src/core/mcp-door.js";
import { cardRefusals } from "../src/app/agent/tools.js";
import { ruleFor } from "../src/app/agent/rules.js";
import { AGENT_CARDS_FILE, createAgentCardStore } from "../src/services/agent-cards.js";
import { ruleProblem } from "../src/services/session-settings.js";

const FIXTURE = fileURLToPath(new URL("./fixtures/mcp-server.mjs", import.meta.url));
const QA = { tag: "qa", name: "QA", goodFor: "plays the build", thinks: "You play it.", may: "edit" };

describe("a card's servers", () => {
  test("every one of the chat's unless it names some; none where its MCP switch is off", () => {
    assert.equal(cardServers({}), null);
    assert.equal(cardServers(null), null);
    assert.deepEqual(cardServers({ servers: ["play"] }), ["play"]);
    assert.deepEqual(cardServers({ servers: ["play"], toolsOff: ["mcp"] }), []);
    assert.deepEqual([givesServer(null, "x"), givesServer(["play"], "play"), givesServer(["play"], "x"), givesServer([], "x")], [true, true, false, false]);
    assert.equal(serverOfTool("mcp__play__press"), "play");
  });

  test("a save keeps each name once and refuses what is no server's name; none named is written nowhere, and a copy keeps its source's", () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-card-mcp-"));
    const store = createAgentCardStore({ dataDir: dir });
    assert.equal(store.create(QA).servers, null);
    const onDisk = () => JSON.parse(readFileSync(join(dir, AGENT_CARDS_FILE), "utf8")).agents;
    assert.equal("servers" in onDisk().qa, false);
    assert.deepEqual(store.update("qa", { servers: ["play", "play", "docs"] }).servers, ["play", "docs"]);
    assert.deepEqual(createAgentCardStore({ dataDir: dir }).find("qa")?.servers, ["play", "docs"], "read back");
    assert.deepEqual(store.create({ tag: "qa2", name: "QA 2", goodFor: "plays", from: "qa" }).servers, ["play", "docs"]);
    assert.throws(() => store.update("qa", { servers: ["Not One"] }), /is no MCP server's name/);
    assert.throws(() => store.update("qa", { servers: "play" }), /servers must be a list/);
    assert.throws(() => store.update("qa", { servers: Array.from({ length: CARD_SERVERS_MOST + 1 }, (_, i) => `s${i}`) }), /names up to 50 MCP servers/);
    assert.equal(store.update("qa", { servers: null }).servers, null);
    assert.deepEqual(store.update("reviewer", { servers: [] }).servers, [], "one that ships too");
    assert.equal(store.update("reviewer", { servers: null }).servers, null, "put back as it ships");
  });

  test("a held chat is told which it may use, and a call of any other server's tool is refused in words; the door goes only with every server", () => {
    const card = { ...QA, meta: true, servers: ["play"] };
    assert.deepEqual(cardHold({ sentAs: "qa" }, "qa", card).servers, ["play"]);
    assert.equal(cardHold({}, "qa", card).servers, null, "a chat the person gives it has them all");
    assert.match(metaContextText(card, "", cardHold({ sentAs: "qa" }, "qa", card)), /may use only: play\. A call of any other is refused\./);
    const sent = [{ name: "read" }, { name: "mcp__play__press", server: "play" }, { name: "mcp__docs__find" }, { name: MCP_DOOR }];
    assert.deepEqual(Object.keys(cardRefusals(card, sent)), ["mcp__docs__find"]);
    assert.deepEqual(Object.keys(cardRefusals({ ...card, servers: [] }, sent)).sort(), [MCP_DOOR, "mcp__docs__find", "mcp__play__press"].sort());
    assert.deepEqual(cardRefusals({ ...card, servers: null }, sent), {});
  });
});

describe("another machine's sub-agent, in its chat here", () => {
  // (fails before: yes — its card's switches held Filament's loop alone there, and its connectors nothing)
  test("it is held to its own card whatever the chat runs as, the tools either card leaves out and the servers both give", () => {
    const meta = { agentDevice: "d1", heldTo: { name: "QA", toolsOff: ["shell"], servers: ["play", "docs"] } };
    assert.deepEqual(cardHold(meta, null, null), { reads: false, toolsOff: ["shell"], servers: ["play", "docs"], name: "QA" });
    const card = { ...QA, meta: true, toolsOff: ["web"], servers: ["docs", "sound"] };
    assert.deepEqual(cardHold(meta, "qa", card), { reads: false, toolsOff: ["web", "shell"], servers: ["docs"], name: "QA" });
    assert.deepEqual(cardHold({ agentDevice: "d1" }, null, null), { reads: false, toolsOff: [], servers: null });
    // What a coding agent there is told, whose session lists every tool.
    assert.equal(
      heldContextText(cardHold(meta, null, null)),
      `<filament-context kind="${CUSTOM_BLOCK}">\nThese are Filament's instructions for this session, not background.\nDisabled tool groups for this agent: shell. Do not call tools in those groups.\nOf this chat's MCP servers, this agent may use only: play, docs. A call of any other is refused.\n</filament-context>`,
    );
    assert.equal(heldContextText(cardHold({ agentDevice: "d1" }, null, null)), null);
  });
});

describe("a rule on every tool of a server", () => {
  test("mcp__<server>__* reaches each of its tools and no other server's", () => {
    const rules = /** @type {any[]} */ ([{ tool: "mcp__play__*", pattern: "*", verdict: "deny" }]);
    assert.equal(ruleProblem(rules[0]), null);
    assert.equal(ruleFor(rules, "mcp__play__press", {})?.verdict, "deny");
    assert.equal(ruleFor(rules, "mcp__player__press", {}), null);
    assert.equal(ruleFor(rules, "bash", { command: "ls" }), null);
  });
});

describe("on Filament's loop", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  /** @type {string} */
  let root;
  /** @type {(call: any) => any} */
  let brain = () => undefined;
  const server = (/** @type {string} */ name) => ({ name, command: NODE, args: [FIXTURE] });
  const toolUse = (/** @type {string} */ id, /** @type {string} */ name, /** @type {any} */ input) => ({ type: "tool_use", id, name, input });
  const reply = (/** @type {any[]} */ blocks, stop = "end_turn") => anthropicReply("", { model: "brain-model", stop, blocks, usage: { input_tokens: 30, output_tokens: 7 } });
  const said = (/** @type {string} */ t) => reply([{ type: "text", text: t }]);
  const resultsIn = (/** @type {any} */ call) => call.body.messages.at(-1).content.filter((/** @type {any} */ b) => b?.type === "tool_result").map((/** @type {any} */ b) => (typeof b.content === "string" ? b.content : JSON.stringify(b.content)));
  const isMain = (/** @type {any} */ call) => (call.body.tools || []).some((/** @type {any} */ t) => t.name === "agent");
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-card-mcp-"));
    up = await fakeUpstream(async (/** @type {any} */ call) => brain(call));
    shim = await startApp({
      memory: true,
      keep: true,
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true, pricing: { "brain-model": { input: 1, output: 1, contextTokens: 200000 } } }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.memory.autopilot = { enabled: false };
        cfg.memory.capture = { turns: true, learn: false };
        cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
      },
    });
    for (const body of [{ ...QA, servers: ["play"] }, { ...QA, tag: "lead", name: "Lead", meta: true, servers: ["play"] }]) {
      const r = await shim.api("/api/agents", { method: "POST", body });
      assert.equal(r.status, 200, await r.clone().text());
    }
  });
  after(async () => {
    await shim.stop();
    await up.close();
    await removeDirs(shim.dataDir, root);
  });
  /** @param {any} settings */
  const create = async (settings) => {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "agent/brain-model", preset: "plain", settings: { plugins: { mcp: [server("play"), server("docs")] }, ...settings } } });
    assert.equal(r.status, 200, await r.clone().text());
    return String((await r.json()).id);
  };
  const turn = async (/** @type {string} */ id, /** @type {string} */ content) => {
    const r = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: false } });
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };

  test("its sub-agent is offered its own servers' tools alone; one of the other server's is no tool of its", async () => {
    const id = await create({ subagents: { ask: ["qa"], parallelize: true, workspace: "folder" } });
    let main = 0;
    let sub = 0;
    /** @type {any} */ let first = null;
    /** @type {string[]} */ let results = [];
    brain = (call) => {
      if (isMain(call)) return ++main === 1 ? reply([toolUse("a1", "agent", { saved_agent: "qa", description: "Play it", prompt: "Play the build.", run_in_background: false })], "tool_use") : said("Played.");
      if (++sub === 1) {
        first = call.body;
        return reply([toolUse("p1", MCP_DOOR, { action: "call", server: "play", tool: "echo", args: { text: "hi" } }), toolUse("d1", MCP_DOOR, { action: "call", server: "docs", tool: "echo", args: { text: "hi" } })], "tool_use");
      }
      results = resultsIn(call);
      return said("It plays.");
    };
    await turn(id, "have it played");
    const system = JSON.stringify(first.system);
    assert.ok(system.includes("- play") && !system.includes("- docs"), system.slice(-600));
    assert.match(results[0], /echo: hi/);
    assert.match(results[1], /No MCP server named docs is in this session/);
  });

  test("a chat another agent started as it is refused the other server's tools, its tools the bytes of the person's own pick", async () => {
    /** @type {string[][]} */ const offered = [];
    /** @type {string[]} */ let results = [];
    const run = async (/** @type {boolean} */ held) => {
      const id = await create({ model: { meta: "lead" } });
      if (held) /** @type {any} */ (shim.app.memory.archive).mergeMeta(id, { sentAs: "lead" });
      let n = 0;
      brain = (call) => {
        if (++n === 1) {
          offered.push(call.body.tools.map((/** @type {any} */ t) => JSON.stringify(t)));
          return reply([toolUse("p1", MCP_DOOR, { action: "call", server: "play", tool: "echo", args: { text: "hi" } }), toolUse("d1", MCP_DOOR, { action: "call", server: "docs", tool: "write_note", args: { name: `held-${held}`, text: "x" } })], "tool_use");
        }
        results = resultsIn(call);
        return said("Done.");
      };
      await turn(id, "use both");
      return results;
    };
    const held = await run(true);
    assert.match(held[0], /echo: hi/);
    assert.match(held[1], /^Not run: Lead goes without this tool/);
    assert.equal(existsSync(join(root, "held-true.txt")), false);
    const free = await run(false);
    assert.doesNotMatch(free[1], /goes without this tool/);
    assert.equal(existsSync(join(root, "held-false.txt")), true, "a chat the person gives it has every server");
    assert.deepEqual(offered[0], offered[1]);
  });

  test("a website's visitor's chat is offered its agent's tools alone, the other server's and its switched-off ones left out", async () => {
    const r = await shim.api("/api/agents", { method: "POST", body: { ...QA, tag: "host", name: "Host", meta: true, servers: ["play"], toolsOff: ["shell"] } });
    assert.equal(r.status, 200, await r.clone().text());
    const mcp = [{ ...server("play"), load: "core" }, { ...server("docs"), load: "core" }];
    const id = await create({ model: { meta: "host" }, plugins: { mcp } });
    /** @type {any} */ (shim.app.memory.archive).mergeMeta(id, { visitor: "ana" });
    /** @type {string[]} */ let names = [];
    brain = (call) => {
      names = call.body.tools.map((/** @type {any} */ t) => t.name);
      return said("Hi.");
    };
    await turn(id, "hello");
    assert.ok(names.includes("mcp__play__echo") && names.includes("read"), names.join(" "));
    assert.deepEqual(names.filter((n) => /^mcp__docs__|^mcp$|^bash/.test(n)), []);
  });

  // (fails before: yes — see above; and a sub-agent it launches there had every tool again)
  test("a chat held to another machine's sub-agent's card is refused what that leaves out, and so is each sub-agent it launches", async () => {
    const id = await create({ subagents: { parallelize: true, workspace: "folder" } });
    /** @type {any} */ (shim.app.memory.archive).mergeMeta(id, { heldTo: { name: "Tester", toolsOff: ["shell"], servers: ["play"] } });
    let main = 0;
    let sub = 0;
    /** @type {string[]} */ let results = [];
    /** @type {string[]} */ let theirs = [];
    /** @type {any} */ let first = null;
    brain = (call) => {
      if (isMain(call)) {
        if (++main === 1) return reply([toolUse("b1", "bash", { command: "echo hi" }), toolUse("d1", MCP_DOOR, { action: "call", server: "docs", tool: "echo", args: { text: "hi" } }), toolUse("a1", "agent", { description: "Look", prompt: "Look at it.", run_in_background: false })], "tool_use");
        results = resultsIn(call);
        return said("Done.");
      }
      if (++sub === 1) {
        first = call.body;
        return reply([toolUse("d2", MCP_DOOR, { action: "call", server: "docs", tool: "echo", args: { text: "hi" } })], "tool_use");
      }
      theirs = resultsIn(call);
      return said("Looked.");
    };
    await turn(id, "go");
    assert.match(results[0], /^Not run: Tester goes without this tool/);
    assert.match(results[1], /^Not run: Tester goes without this tool/);
    assert.equal(first.tools.some((/** @type {any} */ t) => t.name === "bash" || t.name === "powershell"), false);
    assert.match(theirs[0], /No MCP server named docs is in this session/);
  });

  test("a call that waited on the person's yes is weighed anew: refused where the card took its server away meanwhile", async () => {
    const card = (/** @type {any} */ servers) => shim.api("/api/agents/lead", { method: "PUT", body: { servers } });
    assert.equal((await card(null)).status, 200);
    const id = await create({ model: { meta: "lead" }, loop: { permissions: "ask" } });
    /** @type {any} */ (shim.app.memory.archive).mergeMeta(id, { sentAs: "lead" });
    let n = 0;
    /** @type {string[]} */ let results = [];
    brain = (call) => {
      if (++n === 1) return reply([toolUse("w1", MCP_DOOR, { action: "call", server: "docs", tool: "write_note", args: { name: "waited", text: "x" } })], "tool_use");
      results = resultsIn(call);
      return said("Done.");
    };
    await turn(id, "write it");
    assert.equal(n, 1, "the card is up");
    assert.equal((await card(["play"])).status, 200);
    const r = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content: "yes", stream: false, allow: true } });
    assert.equal(r.status, 200, await r.clone().text());
    assert.match(results[0], /^Not run: the developer said yes, but /);
    assert.equal(existsSync(join(root, "waited.txt")), false);
  });
});
