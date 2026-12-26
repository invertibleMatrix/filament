// @ts-check
// Who judges what a coding agent asks Filament to do: the turn the call is for, the one the session's own requests
// find; a harness chat's call with no turn of it running is refused, as nothing stands for the person's switch and the
// upstream's policy is not theirs (the ACP bridge's side, with a fake agent: test/acp-own-turns.test.js).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TurnBridge } from "../src/adapters/agents/turn-bridge.js";
import { McpToolServer } from "../src/http/mcp.js";
import { removeDirs } from "./helpers/wait.js";

const dir = mkdtempSync(join(tmpdir(), "filament-hands-permits-"));
after(() => removeDirs(dir));
const upstream = { id: "agent", name: "Agent", acp: { permissions: "allow-all" } };

/** A call to one of Filament's tools, as the agent sends it; its JSON-RPC answer. @param {McpToolServer} srv @param {string} name @param {any} args */
async function mcpCall(srv, name, args) {
  /** @type {any} */
  let out = null;
  const res = /** @type {any} */ ({ writeHead() {}, end: (/** @type {string} */ s) => (out = JSON.parse(s)) });
  await srv.handle(/** @type {any} */ ({ method: "POST" }), res, "tok", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
  return out;
}

// (fails before: yes — nothing told a harness chat's call apart: the upstream's allow-all let it through)
test("a harness chat's call with no turn of it running is refused, saying what Filament did not do; another's goes by the upstream's policy", async () => {
  const tb = new TurnBridge();
  for (const turn of [null, undefined, { done: true }])
    await assert.rejects(tb.permitLocal(/** @type {any} */ (turn), upstream, "execute", "npm test", { chat: true }), {
      code: -32000,
      message: "refused: no turn of the harness chat runs to judge it, so Filament did not run `npm test`",
    });
  await tb.permitLocal(null, upstream, "execute", "npm test");
  await tb.permitLocal(/** @type {any} */ ({ done: true }), upstream, "edit", join(dir, "x.txt"), { chat: false });
});

// (fails before: yes — the call took the session's newest turn, ended, at once, and no turn showed it)
test("an MCP call waits for the turn its session settles on: that turn serves it and shows it", async () => {
  /** @type {((v: any) => void)[]} */
  const waiting = [];
  const emit = () => {};
  const live = { done: false, emit };
  const base = { cwd: dir, upstream, chat: true };
  const bridge = {
    contextForMcpToken: () => ({ ...base, turn: { done: true }, turnId: null, emit: null, settled: () => new Promise((r) => waiting.push(r)) }),
  };
  /** @type {any} */
  let toolCtx = null;
  const tools = { has: (/** @type {string} */ n) => n === "memory_note", list: () => [], call: async (/** @type {string} */ _n, /** @type {any} */ _a, /** @type {any} */ c) => ((toolCtx = c), { text: "noted" }) };
  const srv = new McpToolServer({ bridge, tools: /** @type {any} */ (tools) });
  const noted = mcpCall(srv, "memory_note", { text: "x" });
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual([toolCtx, waiting.length], [null, 1], "the call waits: nothing runs before the turn is known");
  for (const w of waiting) w({ ...base, turn: live, turnId: "t-own", emit });
  assert.equal((await noted).result.content[0].text, "noted");
  assert.deepEqual([toolCtx.turn, toolCtx.emit === emit], ["t-own", true], "Filament's own tools stand in the turn the call is for");
});
