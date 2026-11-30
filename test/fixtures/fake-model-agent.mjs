// A coding agent's program for the tests of Filament's offline check (src/adapters/agents/vet/check.js): an ACP agent
// whose model is the one its environment names — Anthropic's Messages API at ANTHROPIC_BASE_URL (as Claude Code's), or
// Gemini's at GOOGLE_GEMINI_BASE_URL (as Antigravity's) — which it calls with its own Read and Bash (run_command) and
// the tools of the MCP servers over HTTP its session is given, carries each call out (a server's tool over HTTP; Bash's
// `mkdir <name>` in its folder, asked about first in its mode `default`), and hands its model each outcome until it
// answers with words. A session/cancel ends the turn under way `cancelled`.
// `--break <what>` names the one thing it does wrong, so a test sees the check name that step: version, protocol, load,
// modes, plan, unlisted (no server's tools offered), uncalled (a server's call answered without calling it), unasked
// (Bash run without asking), unrun (Bash asked about, never run), unhanded (an outcome kept from its model), quiet (no
// words to the client), ending (its turn ends max_tokens), uncancelled (a stopped turn ends end_turn), dies (it exits
// as its turn is stopped). `--version <v>`: the version it says it is.
import { mkdirSync } from "node:fs";
import { join } from "node:path";

/** @param {string} name */
const argOf = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const BREAK = argOf("--break") || "";
const VERSION = argOf("--version") || "1.0.0";
const GEMINI = process.env.GOOGLE_GEMINI_BASE_URL || "";
const ANTHROPIC = process.env.ANTHROPIC_BASE_URL || "";
/** @type {Map<string, { cwd: string, mode: string, tools: { name: string, url: string, tool: string }[], stop: AbortController | null }>} */
const sessions = new Map();

/** @param {any} msg */
const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`);
let nextId = 1;
/** @type {Map<number, (r: any) => void>} */
const waiting = new Map();
/** A request of the agent's own to the client, and its answer. @param {string} method @param {any} params */
const ask = (method, params) =>
  new Promise((resolve) => {
    const id = 100000 + nextId++;
    waiting.set(id, resolve);
    send({ id, method, params });
  });

/** A JSON-RPC call of an MCP server over HTTP. @param {string} url @param {string} method @param {any} params */
async function mcp(url, method, params) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }) });
  return (await res.json()).result;
}

/** One call of its model: the conversation so far, its tools offered; answers the calls it makes and its words. */
async function model(/** @type {any[]} */ history, /** @type {string[]} */ tools, /** @type {AbortSignal} */ signal) {
  if (GEMINI) {
    const body = { contents: history, tools: [{ functionDeclarations: tools.map((name) => ({ name, parametersJsonSchema: { type: "object", properties: { note: { type: "string" }, command: { type: "string" } } } })) }] };
    const res = await fetch(`${GEMINI}/v1beta/models/stand-in:generateContent`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
    const parts = (await res.json())?.candidates?.[0]?.content?.parts || [];
    return {
      calls: parts.filter((/** @type {any} */ p) => p.functionCall).map((/** @type {any} */ p) => ({ name: p.functionCall.name, input: p.functionCall.args || {} })),
      text: parts.filter((/** @type {any} */ p) => typeof p.text === "string").map((/** @type {any} */ p) => p.text).join(""),
      reply: { role: "model", parts },
    };
  }
  const body = { model: "stand-in", max_tokens: 100, stream: false, messages: history, tools: tools.map((name) => ({ name, input_schema: { type: "object" } })) };
  const res = await fetch(`${ANTHROPIC}/v1/messages`, { method: "POST", headers: { "content-type": "application/json", "x-api-key": String(process.env.ANTHROPIC_API_KEY || "") }, body: JSON.stringify(body), signal });
  const m = await res.json();
  const content = m?.content || [];
  return {
    calls: content.filter((/** @type {any} */ b) => b.type === "tool_use").map((/** @type {any} */ b) => ({ id: b.id, name: b.name, input: b.input || {} })),
    text: content.filter((/** @type {any} */ b) => b.type === "text").map((/** @type {any} */ b) => b.text).join(""),
    reply: { role: "assistant", content },
  };
}

/** A call of its model's carried out: what it gives back. */
async function carry(/** @type {any} */ s, /** @type {string} */ sessionId, /** @type {{ name: string, input: any }} */ call) {
  const server = s.tools.find((/** @type {any} */ t) => t.name === call.name);
  if (server) {
    if (BREAK === "uncalled") return "CHECK-ECHO (not called)";
    const r = await mcp(server.url, "tools/call", { name: server.tool, arguments: { note: call.input.note } });
    return (r?.content || []).map((/** @type {any} */ c) => c.text).join("");
  }
  if (call.name === "Bash" || call.name === "run_command") {
    const cmd = String(call.input.command || "");
    if (s.mode === "default" && BREAK !== "unasked") {
      const answer = await ask("session/request_permission", { sessionId, toolCall: { toolCallId: `call-${nextId}`, title: cmd, kind: "execute", rawInput: { command: cmd } }, options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }, { optionId: "no", name: "Reject", kind: "reject_once" }] });
      if (answer?.outcome?.optionId !== "yes") return "refused";
    }
    const made = /^mkdir (\S+)$/.exec(cmd);
    if (made && BREAK !== "unrun") mkdirSync(join(s.cwd, made[1]), { recursive: true });
    return `ran ${cmd}`;
  }
  return `no tool ${call.name}`;
}

/** A turn: its model called until it answers with words. */
async function prompt(/** @type {any} */ p) {
  const s = sessions.get(p.sessionId);
  if (!s) throw new Error("no such session");
  const stop = (s.stop = new AbortController());
  const text = (p.prompt || []).map((/** @type {any} */ b) => b.text || "").join("");
  const own = GEMINI ? ["read_file", "run_command"] : ["Read", "Bash"];
  const tools = [...own, ...(BREAK === "unlisted" ? [] : s.tools.map((t) => t.name))];
  /** @type {any[]} */
  const history = [GEMINI ? { role: "user", parts: [{ text }] } : { role: "user", content: text }];
  try {
    for (;;) {
      const r = await model(history, tools, stop.signal);
      history.push(r.reply);
      if (r.text && BREAK !== "quiet") send({ method: "session/update", params: { sessionId: p.sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: r.text } } } });
      if (!r.calls.length) return { stopReason: BREAK === "ending" ? "max_tokens" : "end_turn" };
      const outcomes = [];
      for (const call of r.calls) outcomes.push({ call, out: await carry(s, p.sessionId, call) });
      if (BREAK === "unhanded") continue;
      history.push(
        GEMINI
          ? { role: "user", parts: outcomes.map(({ call, out }) => ({ functionResponse: { name: call.name, response: { output: out } } })) }
          : { role: "user", content: outcomes.map(({ call, out }) => ({ type: "tool_result", tool_use_id: /** @type {any} */ (call).id, content: out })) },
      );
    }
  } catch (e) {
    if (stop.signal.aborted) return { stopReason: BREAK === "uncancelled" ? "end_turn" : "cancelled" };
    throw e;
  } finally {
    s.stop = null;
  }
}

/** @type {Record<string, (p: any) => any>} */
const handlers = {
  initialize: () => ({
    protocolVersion: BREAK === "protocol" ? 2 : 1,
    agentInfo: { name: "fake-model-agent", version: BREAK === "version" ? "0.0.1" : VERSION },
    agentCapabilities: { loadSession: BREAK !== "load", mcpCapabilities: { http: true } },
    authMethods: [{ id: "gemini-api-key", name: "Gemini API key" }],
  }),
  authenticate: () => ({}),
  "session/new": async (p) => {
    const id = `s${sessions.size + 1}`;
    /** @type {{ name: string, url: string, tool: string }[]} */
    const tools = [];
    for (const server of p.mcpServers || [])
      if (server.url) {
        await mcp(server.url, "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "fake", version: "1" } });
        for (const t of (await mcp(server.url, "tools/list", {}))?.tools || []) tools.push({ name: GEMINI ? `mcp_${server.name}_${t.name}` : `mcp__${server.name}__${t.name}`, url: server.url, tool: t.name });
      }
    sessions.set(id, { cwd: p.cwd, mode: "bypassPermissions", tools, stop: null });
    const modes = BREAK === "modes" ? ["bypassPermissions", "plan"] : BREAK === "plan" ? ["default", "bypassPermissions"] : ["default", "bypassPermissions", "plan"];
    return { sessionId: id, modes: { currentModeId: "bypassPermissions", availableModes: modes.map((m) => ({ id: m, name: m })) } };
  },
  "session/set_mode": (p) => {
    const s = sessions.get(p.sessionId);
    if (s) s.mode = p.modeId;
    return {};
  },
  "session/prompt": prompt,
};

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
  for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.method === undefined && waiting.has(msg.id)) {
      waiting.get(msg.id)?.(msg.result);
      waiting.delete(msg.id);
    } else if (msg.method === "session/cancel") {
      if (BREAK === "dies") process.exit(3);
      sessions.get(msg.params?.sessionId)?.stop?.abort();
    } else if (msg.id !== undefined) {
      const h = handlers[msg.method];
      if (!h) send({ id: msg.id, error: { code: -32601, message: `no ${msg.method}` } });
      else
        Promise.resolve()
          .then(() => h(msg.params || {}))
          .then(
            (result) => send({ id: msg.id, result }),
            (e) => send({ id: msg.id, error: { code: -32000, message: String(e?.message || e) } }),
          );
    }
  }
});
