// @ts-check
// What a chat's tools say of the machines paired for this Filament's agents. bash_background and a coding agent's
// background_command take machine and cwd, with one sentence (c-tools), and the thread tool machine and branch, with one
// sentence (rt2a, version 134). Since version 144 (a18b, the lead's ruling 3 of 12-18) they take them wherever the chat may
// send work to a machine of this Filament's at all — a fact of the chat, never of what is paired now: a pairing moves no
// tool's bytes, the machines paired are named in the list beside the agent tool (tools.js `launchesNow`), and a call
// that names a machine none is kept as is refused in words that say how to pair one. Another machine's agents' chat
// and a sub-agent take none. The agent tool took them too until version 146 (the owner's of 2027-01-01): a sub-agent runs
// on this machine alone, and a call that names a machine is told of the thread tool's.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentTurns } from "../src/app/agent-inbox.js";
import { toolGuide } from "../src/app/agent/tool-guides.js";
import { createAgentTools } from "../src/app/agent-tools.js";
import { PROMPT_VERSION, TOOL_TEXT } from "../src/app/agent/prompt.js";
import { AGENT_TOOL, CODER_AGENT_TOOL, COMMAND_MACHINE_FIELDS, agentsMachines, launchesNow, loopToolArgs } from "../src/app/agent/tools.js";
import { BACKGROUND_COMMAND_TOOL, createBackgroundCommands } from "../src/app/agent/commands.js";
import { HAND_TOOLS } from "../src/adapters/tools/hands.js";
import { THREAD_TOOL_THERE } from "../src/app/agent/thread-tool.js";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { asV116Tools, asV119Tools, asV122Tools } from "./helpers/words-then.js";
import { removeDirs } from "./helpers/wait.js";

const sha = (/** @type {unknown} */ x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
// The tools a chat that sends no work to a machine is offered, whole: main's, byte for byte (version 105's, pinned again
// as main's was merged). A release that changes them on purpose pins them again; version 117 moved the agent tool's
// line on what a sub-agent goes without alone, read back as version 116's (asV116Tools); version 120 a coding agent's
// task field alone, read back as version 119's (asV119Tools); version 122 both tools' stop and their sentences on it
// (ag-stop), read back as version 121's by the same two, first of all; version 127 both tools' attach, read back as
// version 126's by the same two, first of all; version 144 the kind field's words and enum (a18b), read back as version
// 143's by the same two, first of all.
const LOOP_AGENT_TOOL_SHA = "4bdb16d0b07eeea317232afc2947400321f00400a6d941ca85bf176a4226b6f4";
const CODER_AGENT_TOOL_SHA = "d8a867a55fe7ae3e2de6c91d3ab45293e946b5a8931d167c654a77044d514311";
// bash_background as main sends it, whole (version 105's; version 123 adds its sentence on the filtered environment,
// which asV122Tools takes back). background_command's words name this machine's shell, so it is held to the tool as it
// is defined (`BACKGROUND_COMMAND_TOOL`) and its own fields instead.
const BASH_BACKGROUND_SHA = "d8f77193cf181d430f5ecb7c385b8b739e20d8bac50aee0c5002db20188acffb";
const BASH_BACKGROUND_KEYS = ["command", "grace", "watch"];
const BACKGROUND_COMMAND_KEYS = ["command", "description", "watch", "id", "stop", "list"];
const COMMAND_MACHINE_KEYS = ["machine", "cwd"];
/** bash_background as the hands define it. */
const OWN_BASH_BACKGROUND = /** @type {any} */ (HAND_TOOLS.find((t) => t.name === "bash_background"));
/** A tool as a coding agent's list gives it, in the shape the loop's are. @param {any} t */
const asDefined = (t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema });
const OWN_KEYS = ["action", "description", "prompt", "subagent_type", "saved_agent", "model", "provider", "effort", "run_in_background", "agent_id", "stop", "apply_changes", "overlap", "reason", "mark_applied", "sync", "context", "changes", "attach", "check", "list_models"];
const CODER_KEYS = ["action", "description", "prompt", "subagent_type", "saved_agent", "model", "provider", "effort", "run_in_background", "agent_id", "stop", "apply_changes", "overlap", "reason", "mark_applied", "sync", "task", "context", "changes", "attach", "check", "list_models"];
/** @type {import("../src/app/agent/tools.js").Askable[]} */
const ASKS = [
  { tag: "pm", name: "PM", goodFor: "Scope, priority and what to leave out.", may: "read", from: null },
  { tag: "designer", name: "Designer", goodFor: "How it reads and feels", may: "read", from: null },
];
/** A row of remotes.json: `scope` "agent" for an agents' device, "full" for the person's. */
const remote = (/** @type {string} */ name, /** @type {string} */ scope) => ({ name, url: "https://127.0.0.1:1", token: `tok-${name}-${scope}`, machine: { id: `id-${name}`, name }, device: { id: `dev-${name}`, name: "here", scope }, connectedAt: 1 });
/** The machines store as the agent tools read it. @param {any[]} rows */
const storeOf = (rows) => ({ list: () => rows.map(({ token: _t, ...m }) => m) });

test("the version is 146", () => {
  assert.equal(PROMPT_VERSION, 146);
});

// (fails before: yes — the agent tool took machine, cwd and list_machines wherever a chat may send work to a machine: a
// sub-agent ran on another computer, which the owner had gone on 2027-01-01)
describe("the agent tool takes no machine", () => {
  test("the loop's and a coding agent's, whole, the same whether or not the chat may send work to a machine", () => {
    for (const set of [loopToolArgs({}), loopToolArgs({ machines: true }), loopToolArgs({ machines: true, disabled: ["bash_background", "thread"] })])
      assert.equal(set.find((t) => t.name === "agent"), AGENT_TOOL);
    assert.equal(sha(asV116Tools(AGENT_TOOL)), LOOP_AGENT_TOOL_SHA);
    assert.deepEqual(Object.keys(AGENT_TOOL.input_schema.properties), OWN_KEYS);
    assert.equal(sha(asV119Tools(CODER_AGENT_TOOL)), CODER_AGENT_TOOL_SHA);
    assert.deepEqual(Object.keys(CODER_AGENT_TOOL.input_schema.properties), CODER_KEYS);
    for (const t of [AGENT_TOOL, CODER_AGENT_TOOL]) assert.doesNotMatch(JSON.stringify(t), /machine/i);
  });

  test("with bash_background and thread off, machines moves nothing; each takes machine on its own switch", () => {
    const off = ["bash_background", "thread"];
    assert.equal(sha(loopToolArgs({ machines: true, disabled: off })), sha(loopToolArgs({ disabled: off })), "with both off, nothing moves");
    assert.deepEqual(
      loopToolArgs({ machines: true, disabled: ["bash_background"] }).map((t) => (t.name === "thread" ? t : sha(t))),
      loopToolArgs({ disabled: ["bash_background"] }).map((t) => (t.name === "thread" ? THREAD_TOOL_THERE : sha(t))),
      "with bash_background off, thread alone takes machine",
    );
  });

  test("its guide says where work for another machine goes", () => {
    for (const coder of [false, true])
      assert.match(toolGuide("agent", { coder, machines: false }) || "", /A worker runs on this machine alone\. For work on another machine start a thread there, where your thread tool takes machine\./);
  });

  test("a person's device alone is no machine for its agents", () => {
    assert.deepEqual(agentsMachines(null), []);
    assert.deepEqual(agentsMachines(/** @type {any} */ (storeOf([]))), []);
    assert.deepEqual(agentsMachines(/** @type {any} */ (storeOf([remote("Mac", "full")]))), []);
    assert.deepEqual(agentsMachines(/** @type {any} */ (storeOf([remote("Mac", "full"), remote("Mac", "agent")]))), ["Mac"]);
  });
});

describe("the machines paired, and who may send work there", () => {
  // (fails before: yes — the tool named the machines kept and the saved agents, so a pairing or a card's edit moved it)
  test("who it launches and the machines paired are said beside the tool, never in it", () => {
    const list = launchesNow({ asks: ASKS, machines: ["Mac", "Build box"] }, "your tools");
    assert.match(list, /^Who Filament's agent tool launches now \(subagent_type\): builder \(the default\): your tools under this session's permission mode\. reviewer: read-only/);
    assert.match(list, /\nSaved agents you may ask, by tag: `pm` \(PM\): Scope, priority and what to leave out \(reads only\)\. `designer` \(Designer\): How it reads and feels \(reads only\)\./);
    assert.match(list, /\nMachines paired for Filament's agents, for a thread or a background command there \(machine\): Mac, Build box\.$/);
    assert.match(launchesNow({ machines: [] }, "your tools"), /\nNo machine is paired for Filament's agents now\.$/);
    assert.doesNotMatch(launchesNow({}, "your tools"), /[Mm]achine/, "a chat that sends no work to a machine hears of none");
    for (const t of [AGENT_TOOL, CODER_AGENT_TOOL]) {
      const words = JSON.stringify(t);
      for (const named of ["`pm`", "Designer", "Mac"]) assert.ok(!words.includes(named), `${named} is no part of the tool`);
      assert.ok(!("enum" in t.input_schema.properties.subagent_type), "the kind field takes any tag, checked at the call");
    }
  });

  test("a command's cwd is the clone there where none is named", () => {
    const command = /** @type {any} */ (loopToolArgs({ machines: true }).find((t) => t.name === "bash_background")).input_schema.properties.cwd.description;
    assert.equal(command, "With machine: the folder there it runs in. Left out: its clone of this project there, found by its git remote.");
  });

  // (fails before: yes — a coding agent's thread took machine only beside the agent tool, where the loop's takes it
  // wherever its chat has the thread tool)
  test("a coding agent's thread takes machine wherever its chat has the thread tool, the agent tool or none", () => {
    const thread = /** @type {any} */ ({ starts: () => true, on: () => true });
    const tools = createAgentTools({ memory: null, memoryToolsOn: () => false, graphs: () => null, turns: createAgentTurns(), subagents: () => /** @type {any} */ ({ offer: () => ({ asks: [] }) }), thread });
    const ctx = /** @type {any} */ ({ cwd: tmpdir(), upstream: "claude-code", chain: "c1", turn: null, graph: false, launch: true, thread: true });
    for (const c of [ctx, { ...ctx, launch: false }]) {
      const t = /** @type {any} */ (tools.list(c).find((x) => x.name === "thread"));
      assert.equal(t.description, THREAD_TOOL_THERE.description);
      assert.deepEqual(t.inputSchema, THREAD_TOOL_THERE.input_schema);
    }
  });

  // (fails before: yes — a chat whose meta could not be read was read as the person's: machine was offered on it)
  test("a chat whose meta cannot be read is taken as another machine's agents': its commands' tool and its thread tool offer no machine", () => {
    const thread = /** @type {any} */ ({ starts: () => true, on: () => true });
    const ctx = /** @type {any} */ ({ cwd: tmpdir(), upstream: "claude-code", chain: "c1", turn: null, graph: false, launch: true, thread: true });
    const listOf = (/** @type {any} */ memory) => createAgentTools({ memory, memoryToolsOn: () => false, graphs: () => null, turns: createAgentTurns(), subagents: () => /** @type {any} */ ({ offer: () => ({ asks: [] }) }), commands: createBackgroundCommands(), thread }).list(ctx);
    const takes = (/** @type {any[]} */ list) => list.filter((t) => "machine" in t.inputSchema.properties).map((t) => t.name).sort();
    assert.deepEqual(takes(listOf(null)), ["background_command", "thread"]);
    assert.deepEqual(takes(listOf({ archive: { metaOf: () => { throw new SyntaxError("Unexpected token } in JSON at position 3"); } } })), []);
  });
});

// (fails before: no — it guards that a call that sends no command to a machine is offered bash_background and
// background_command as they always were, byte for byte)
describe("c-tools, no machine field: the commands' tools as they were", () => {
  test("bash_background, whole, in every set that takes no machine; a sub-agent's background_command as it is defined", () => {
    assert.equal(sha(asV122Tools(OWN_BASH_BACKGROUND)), BASH_BACKGROUND_SHA);
    assert.deepEqual(Object.keys(OWN_BASH_BACKGROUND.input_schema.properties), BASH_BACKGROUND_KEYS);
    for (const set of [loopToolArgs({}), loopToolArgs({ machines: false }), loopToolArgs({ machines: false, disabled: ["agent"] })])
      assert.equal(set.find((t) => t.name === "bash_background"), OWN_BASH_BACKGROUND);
    assert.deepEqual(Object.keys(BACKGROUND_COMMAND_TOOL.input_schema.properties), BACKGROUND_COMMAND_KEYS);
    const tools = createAgentTools({ memory: null, memoryToolsOn: () => false, graphs: () => null, turns: createAgentTurns(), subagents: () => /** @type {any} */ ({ offer: () => ({ asks: [] }) }), commands: createBackgroundCommands() });
    const offered = tools.list(/** @type {any} */ ({ cwd: tmpdir(), upstream: "claude-code", chain: "c1", turn: null, graph: false, launch: false, by: { id: "sa_1" } })).find((t) => t.name === "background_command");
    assert.equal(JSON.stringify(asDefined(offered)), JSON.stringify(BACKGROUND_COMMAND_TOOL), "a sub-agent's: as it was");
  });
});

// (fails before: yes — bash_background and background_command took no machine: a command ran on this machine alone, and
// no text said it could run on another)
describe("c-tools: machine and cwd on the commands' tools", () => {
  test("bash_background: its two fields after its own, its sentence after its text, on its own switch", () => {
    const bg = /** @type {any} */ (loopToolArgs({ machines: true }).find((t) => t.name === "bash_background"));
    assert.notEqual(bg, OWN_BASH_BACKGROUND);
    assert.ok(Object.isFrozen(bg));
    assert.equal(bg.description, `${OWN_BASH_BACKGROUND.description} ${TOOL_TEXT.commandMachine}`);
    assert.deepEqual(Object.keys(bg.input_schema.properties), [...BASH_BACKGROUND_KEYS, ...COMMAND_MACHINE_KEYS]);
    assert.deepEqual(bg.input_schema.required, ["command"]);
    for (const k of BASH_BACKGROUND_KEYS) assert.equal(JSON.stringify(bg.input_schema.properties[k]), JSON.stringify(OWN_BASH_BACKGROUND.input_schema.properties[k]), `${k} as it was`);
    assert.equal(bg.input_schema.properties.cwd, COMMAND_MACHINE_FIELDS.cwd);
    assert.equal(loopToolArgs({ machines: true }).find((t) => t.name === "bash_background"), bg, "one frozen tool, the same bytes each turn");
    // On its own switch: with the agent tool off it still takes machine; switched off, it is gone.
    assert.equal(loopToolArgs({ machines: true, disabled: ["agent"] }).find((t) => t.name === "bash_background"), bg);
    assert.ok(!loopToolArgs({ machines: true, disabled: ["bash_background"] }).some((t) => t.name === "bash_background"));
    assert.ok(TOOL_TEXT.commandMachine.length < 300, "one short sentence");
  });

  test("a coding agent's background_command: the same two fields and sentence, whatever is paired", () => {
    const tools = createAgentTools({ memory: null, memoryToolsOn: () => false, graphs: () => null, turns: createAgentTurns(), subagents: () => /** @type {any} */ ({ offer: () => ({ asks: [] }), asks: () => [] }), commands: createBackgroundCommands() });
    const ctx = /** @type {any} */ ({ cwd: tmpdir(), upstream: "claude-code", chain: "c1", turn: null, graph: false, launch: true });
    const list = tools.list(ctx);
    const bg = /** @type {any} */ (list.find((t) => t.name === "background_command"));
    assert.equal(bg.description, `${BACKGROUND_COMMAND_TOOL.description} ${TOOL_TEXT.commandMachine}`);
    assert.deepEqual(Object.keys(bg.inputSchema.properties), [...BACKGROUND_COMMAND_KEYS, ...COMMAND_MACHINE_KEYS]);
    assert.equal(JSON.stringify(bg.inputSchema.properties.machine), JSON.stringify(COMMAND_MACHINE_FIELDS.machine));
  });
});

// (fails before: yes — a turn's tools took machine only while a machine was kept, so a pairing rewrote the chat's prefix)
describe("a loop turn: machine in its tools whatever is paired, the machines named in its prompt", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  /** @type {string} */
  let root;
  /** @type {any[]} */
  let bodies = [];
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-machines-tool-"));
    up = await fakeUpstream(async (call) => {
      if (call.kind !== "anthropic") return undefined;
      bodies.push(call.body);
      return anthropicReply("", { model: call.body.model, stop: "end_turn", blocks: [{ type: "text", text: "Done." }], usage: { input_tokens: 30, output_tokens: 4 } });
    });
    shim = await startApp({
      memory: true,
      keep: true,
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.memory.autopilot = { enabled: false };
        cfg.agentLoop = { enabled: true, permissions: "edit", roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    await shim?.stop();
    await up?.close();
    for (const dir of [shim?.dataDir, root]) {
      try {
        if (dir) await removeDirs(dir);
      } catch {}
    }
  });

  /** One turn on a fresh session: the agent tool and bash_background its first request carried, its system, and the turn's record. */
  const turn = async () => {
    const created = await (await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "agent/m-1", preset: "plain", settings: {} } })).json();
    bodies = [];
    const r = await shim.api(`/api/sessions/${encodeURIComponent(created.id)}/turns`, { method: "POST", body: { content: "say hello", stream: false } });
    assert.equal(r.status, 200, await r.clone().text());
    await r.json();
    const rec = /** @type {any} */ (await shim.record(r.headers.get("x-filament-request-id")));
    const sent = bodies.find((b) => Array.isArray(b.tools));
    assert.ok(sent, "the turn sent its tools");
    return { agent: sent.tools.find((/** @type {any} */ t) => t.name === "agent"), bg: sent.tools.find((/** @type {any} */ t) => t.name === "bash_background"), system: JSON.stringify(sent.system), rec };
  };
  const keep = (/** @type {any[]} */ rows) => writeFileSync(join(shim.dataDir, "remotes.json"), `${JSON.stringify({ remotes: rows }, null, 2)}\n`);
  const NONE = "No machine is paired for Filament's agents now.";
  const MAC = "Machines paired for Filament's agents, for a thread or a background command there (machine): Mac.";

  test("none kept, the person's device alone, an agents' device: the same tools each time, the prompt's list naming the machine", async () => {
    const none = await turn();
    assert.deepEqual(Object.keys(none.agent.input_schema.properties), OWN_KEYS);
    assert.deepEqual(Object.keys(none.bg.input_schema.properties), [...BASH_BACKGROUND_KEYS, ...COMMAND_MACHINE_KEYS]);
    assert.equal(none.bg.description, `${OWN_BASH_BACKGROUND.description} ${TOOL_TEXT.commandMachine}`);
    assert.ok(none.system.includes(NONE), none.system);
    keep([remote("Mac", "full")]);
    const person = await turn();
    assert.equal(JSON.stringify([person.agent, person.bg]), JSON.stringify([none.agent, none.bg]), "a machine paired for the person moves no tool");
    assert.ok(person.system.includes(NONE));
    keep([remote("Mac", "full"), remote("Mac", "agent")]);
    const kept = await turn();
    assert.equal(JSON.stringify([kept.agent, kept.bg]), JSON.stringify([none.agent, none.bg]), "nor one paired for its agents");
    assert.ok(kept.system.includes(MAC), kept.system);
    assert.ok(!kept.system.includes(NONE));
  });

  // (fails before: yes — turn.js read a meta it could not read as the person's chat's: its turn was offered the machine
  // kept for this Filament's agents, the browser and the web, where server.js and the agent tools read it as theirs)
  test("a chat whose meta cannot be read runs its turn as another machine's agents' chat: no machine, browser or web; read again, the person's", async () => {
    keep([remote("Mac", "agent")]);
    const archive = /** @type {any} */ (shim.app).memory.archive;
    const metaOf = archive.metaOf;
    archive.metaOf = (/** @type {string} */ id, /** @type {string[]} */ keys) => {
      if (Array.isArray(keys) && keys.includes("agentDevice")) throw new SyntaxError("Unexpected token in JSON at position 3");
      return metaOf.call(archive, id, keys);
    };
    /** @type {Awaited<ReturnType<typeof turn>>} */
    let unread;
    try {
      unread = await turn();
    } finally {
      archive.metaOf = metaOf;
    }
    assert.deepEqual(Object.keys(unread.bg.input_schema.properties), BASH_BACKGROUND_KEYS, "no machine");
    assert.ok(!/[Mm]achines? (is )?paired for Filament's agents/.test(unread.system), "its list names no machine");
    const names = bodies.find((b) => Array.isArray(b.tools)).tools.map((/** @type {any} */ t) => t.name);
    for (const off of ["browser", "web_fetch", "web_search"]) assert.ok(!names.includes(off), `${off} is not offered: ${names.join(", ")}`);
    assert.ok(unread.rec.changes.some((/** @type {string} */ c) => /could not be read: the turn runs as theirs/.test(c)), unread.rec.changes.join("\n"));
    const read = await turn();
    assert.deepEqual(Object.keys(read.bg.input_schema.properties), [...BASH_BACKGROUND_KEYS, ...COMMAND_MACHINE_KEYS], "read, the person's: machine is offered");
  });
});
