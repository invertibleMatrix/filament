// @ts-check
// s6 g-door end to end: a coding agent's session given a chat's MCP server at Filament's MCP door has Filament's door,
// `mcp`, on Filament's own server. Its words in the session's context name the server; a load hands a tool's words
// whole; a call runs the tool on the chat's connection, judged as its own call — the person's hooks for its real name
// run, the run's card names it, and a Read-only chat refuses a tool that writes in Read-only's words (TL-17). Fake:
// fixtures/fake-acp-agent.mjs `~mcpcall`, which calls a tool of Filament's server and says its answer back.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAKE_ACP_AGENT, startApp } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";
import { readOnlyRefusal } from "../src/app/agent/tools.js";

const FIXTURES = join(import.meta.dirname, "fixtures");
const MCP_FIXTURE = join(FIXTURES, "mcp-server.mjs");
const HOOK_JS = join(FIXTURES, "hook.mjs");
/** The test hook, its words after it. @param {string} args */
const hook = (args) => `node "${HOOK_JS}" ${args}`;
/** @param {string} file @returns {any[]} */
const linesOf = (file) => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

describe("Filament's door for a coding agent, end to end (s6 g-door)", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  const root = mkdtempSync(join(tmpdir(), "filament-door-coder-"));
  const folder = join(root, "project");
  /** What reached the fake's program: its prompts, and each answer of Filament's tools. */
  const seen = join(root, "seen.jsonl");
  const pre = join(root, "pre.jsonl");
  const post = join(root, "post.jsonl");
  /** The chat's server: a real one over stdio, started at Filament's MCP door in the chat's folder. */
  const FILES = { name: "files", command: process.execPath, args: [MCP_FIXTURE] };
  before(async () => {
    mkdirSync(folder);
    shim = await startApp({
      memory: true,
      configure: (cfg) => {
        /** @param {Record<string, string>} more */
        const acp = (more) => ({ command: process.execPath, args: [FAKE_ACP_AGENT], env: { FAKE_ACP_SEEN: seen, FAKE_ACP_MCP_CAPS: "http", FAKE_ACP_ALLOW_LOAD: "1", FILAMENT_AGENT_ONLY: "1", ...more }, cwdDefault: folder, permissions: "allow-all", hints: false });
        // A plain agent, whose own hooks carry none of Filament's words, and a Claude-shaped one, which names each call's tool.
        cfg.upstreams = [
          { id: "coder", name: "coder", type: "acp", acp: acp({}) },
          { id: "cc", name: "cc", type: "acp", acp: acp({ FAKE_ACP_CLAUDE: "1" }) },
        ];
        cfg.routes = ["coder", "cc"].map((id) => ({ match: `${id}/*`, upstream: id, upstreamModel: "{1}", enabled: true }));
        cfg.memory.autopilot = { enabled: false };
        cfg.memory.capture = { turns: true, learn: false };
        cfg.agentLoop = { enabled: true, permissions: "edit", roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await removeDirs(root, shim.dataDir);
  });

  /** A harness session with settings of its own. @param {any} settings @param {string} [model] */
  const session = async (settings, model = "coder/fake-a") => {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: folder, model, preset: "plain", settings } });
    assert.equal(r.status, 200, await r.clone().text());
    return String((await r.json()).id);
  };
  /**
   * A harness turn as the page sends one — the session's switch judges a coding agent's requests only then —, ended:
   * the answer of Filament's tool the fake said back, and its run's events. @param {string} id @param {string} content
   */
  const turn = async (id, content) => {
    const before = linesOf(seen).filter((l) => l.what === "answer").length;
    const r = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: true, runEvents: true } });
    assert.equal(r.status, 200, await r.clone().text());
    const runId = String(r.headers.get("x-filament-request-id"));
    await r.text();
    const answer = await until(async () => linesOf(seen).filter((l) => l.what === "answer")[before] ?? null, "the answer of Filament's tool");
    const events = /** @type {any[]} */ ((await (await shim.api(`/api/runs/${encodeURIComponent(runId)}/events?since=0&limit=5000`)).json()).events);
    return { answer, events };
  };
  /** The card of the run's call of Filament's door. @param {any[]} events */
  const doorCard = (events) => events.find((e) => e.type === "tool-start" && e.name === "mcp")?.card;

  // (fails before: yes — no door was on Filament's server for a coding agent, and a call of a chat server's tool went
  // past the person's hooks and the session's switch, which saw only Filament's own tool)
  test("a coding agent loads a tool through the door, its words whole, and calls it: the person's hooks for its name run, whatever its own hooks carry", { timeout: 90_000 }, async () => {
    const id = await session({
      plugins: { mcp: [FILES] },
      hooks: [
        { on: "pre-tool", tool: "mcp__files__echo", command: hook(`record "${pre}" allow`) },
        { on: "post-tool", tool: "mcp__files__echo", command: hook(`record "${post}" note`) },
      ],
    });
    const loaded = await turn(id, '~mcpcall mcp {"action":"load","tools":["mcp__files__echo"]}');
    assert.equal(loaded.answer.error, null);
    assert.equal(
      loaded.answer.text,
      ["## mcp__files__echo (reads only)", "Echo the text back.", 'Input (JSON Schema): {"type":"object","required":["text"],"properties":{"text":{"type":"string"}}}', "Call it: mcp with action call, tool mcp__files__echo, args as above."].join("\n"),
      "word for word, as the server gave them",
    );
    const prompt = linesOf(seen).filter((l) => l.what === "prompt").map((l) => String(l.text)).join("\n");
    assert.match(prompt, /<filament-context kind="mcp">\nFilament's `mcp` tool reaches every tool of this session's MCP servers[^]*\n- files: \d+ tools\n<\/filament-context>/, "its words in the session's context");
    const called = await turn(id, '~mcpcall mcp {"action":"call","tool":"mcp__files__echo","args":{"text":"hi"}}');
    assert.equal(called.answer.error, null);
    assert.match(called.answer.text, /^echo: hi/, "run on the chat's server");
    assert.match(called.answer.text, /saw post-tool of mcp__files__echo/, "the person's post-tool hook's note goes with it");
    assert.deepEqual(linesOf(pre).map((e) => [e.event, e.tool, e.input?.text]), [["pre-tool", "mcp__files__echo", "hi"]], "their pre-tool hook, by its real name");
    assert.deepEqual(linesOf(post).map((e) => [e.event, e.tool]), [["post-tool", "mcp__files__echo"]]);
  });

  // (fails before: yes — the run drew a door call as Filament's own tool, whatever it ran)
  test("the run's card of a call through the door names the tool it runs, the server's own card", { timeout: 90_000 }, async () => {
    const id = await session({ plugins: { mcp: [FILES] } }, "cc/fake-a");
    const loaded = await turn(id, '~mcpcall mcp {"action":"load","tools":["mcp__files__echo"]}');
    assert.equal(doorCard(loaded.events)?.title, "Load tools");
    const called = await turn(id, '~mcpcall mcp {"action":"call","tool":"mcp__files__echo","args":{"text":"hi"}}');
    assert.match(called.answer.text, /^echo: hi/);
    const card = doorCard(called.events);
    assert.ok(card && /echo/.test(JSON.stringify(card)) && /files/.test(JSON.stringify(card)), `the card names the real tool: ${JSON.stringify(card)}`);
  });

  // (fails before: yes — the session's switch never saw a call through the door, and permit's refusal lost its words)
  test("a Read-only chat refuses a tool that writes through the door in Read-only's words, and it never runs", { timeout: 90_000 }, async () => {
    const id = await session({ plugins: { mcp: [FILES] }, loop: { permissions: "read-only" } }, "cc/fake-a");
    const r = await turn(id, '~mcpcall mcp {"action":"call","server":"files","tool":"write_note","args":{"name":"x","text":"y"}}');
    assert.equal(r.answer.text, readOnlyRefusal("mcp__files__write_note"));
    assert.equal(existsSync(join(folder, "x.txt")), false, "nothing written");
    const card = doorCard(r.events);
    assert.ok(card && /write_note/.test(JSON.stringify(card)), `the card names the real tool: ${JSON.stringify(card)}`);
  });
});
