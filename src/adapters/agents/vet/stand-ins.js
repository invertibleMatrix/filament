// @ts-check
// Stand-ins on this machine for what a coding agent's program calls while Filament checks a version of it offline
// (check.js): its model's API — Anthropic's Messages (Claude Code), OpenAI's Responses (Codex), Gemini's (Antigravity)
// — each request kept whole and answered with the parts a script gives, streamed as the API streams them; and an MCP
// server over HTTP with tools of the check's own. No model is called and nothing of the person's plan is spent. The
// parity probe's (scripts/parity-probe.mjs) were their first form.
import { createServer } from "node:http";

/**
 * A reply the stand-in holds open until the program gives its request up — its turn cancelled — or the stand-in
 * closes: what a check cancels a turn under.
 */
export const HELD = Symbol("held");

/**
 * A stand-in's server: each request's body read whole and handed to `answer` with its path and its response, every
 * connection ended as it closes (a held reply's with it).
 * @param {(path: string, url: string, body: any, res: import("node:http").ServerResponse) => void | Promise<void>} answer
 * @returns {Promise<{ port: number, close: () => void }>}
 */
async function listen(answer) {
  const server = createServer((req, res) => {
    let raw = "";
    // Decoded as it streams: a character split between two pieces comes through whole.
    req.setEncoding("utf8");
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      const url = String(req.url || "");
      /** @type {any} */
      let body = null;
      try {
        body = raw ? JSON.parse(raw) : null;
      } catch {}
      // No stream of the server's own (an MCP client's GET) and no listing: only what is posted is answered.
      if (req.method !== "POST") return void res.writeHead(405).end();
      Promise.resolve(answer(url.replace(/\?.*$/, ""), url, body, res)).catch(() => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(null)));
  const port = /** @type {import("node:net").AddressInfo} */ (server.address()).port;
  return {
    port,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

/**
 * The parts a script answers a request with, or a wait until the program gives the request up (`HELD`).
 * @template T
 * @param {(body: any, n: number) => T[] | typeof HELD | Promise<T[] | typeof HELD>} reply @param {any} body @param {number} n
 * @param {import("node:http").ServerResponse} res @param {T[]} fallback
 * @returns {Promise<T[] | null>}  null: held, and given up
 */
async function partsOf(reply, body, n, res, fallback) {
  let out;
  try {
    out = await reply(body, n);
  } catch {
    // A script's own fault ends the turn as the model's words, which the check reads as a step not met.
    out = fallback;
  }
  if (out !== HELD) return out;
  await new Promise((r) => res.once("close", () => r(null)));
  return null;
}

/**
 * Anthropic's Messages API, where Claude Code's model calls go (ANTHROPIC_BASE_URL). A request offering Claude Code's
 * own Read is its main loop's: kept (`requests`) and answered with `reply`'s blocks — `{ type: "text", text }` or
 * `{ type: "tool_use", name, input }`; any other (a title, a check of its own) is answered "ok" and kept apart (`side`).
 * `context`: the tokens each main request says it wrote to an hour's prompt cache, so its session reads as that large
 * and cached for an hour, as a program compacts only such a session when it is left idle.
 * @param {(body: any, n: number) => any[] | typeof HELD | Promise<any[] | typeof HELD>} reply  the n-th main request's blocks
 * @param {{ context?: number }} [o]
 */
export async function anthropicStandIn(reply, { context = 0 } = {}) {
  /** @type {any[]} */
  const requests = [];
  /** @type {any[]} */
  const side = [];
  const s = await listen(async (path, _url, body, res) => {
    if (path.endsWith("/v1/messages/count_tokens")) return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ input_tokens: 1 }));
    if (!path.endsWith("/v1/messages")) return void res.writeHead(404).end();
    body ||= {};
    let n = 0;
    /** @type {any[] | null} */
    let blocks = [{ type: "text", text: "ok" }];
    if ((body.tools || []).some((/** @type {any} */ t) => t?.name === "Read")) {
      requests.push(body);
      n = requests.length;
      blocks = await partsOf(reply, body, n, res, [{ type: "text", text: "ok" }]);
      if (!blocks) return;
    } else side.push(body);
    const content = blocks.map((b, i) => (b.type === "tool_use" ? { type: "tool_use", id: `toolu_check_${n}_${i}`, name: b.name, input: b.input } : { type: "text", text: String(b.text) }));
    const stop = content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn";
    const id = `msg_check_${n}_${side.length}`;
    const cached = n && context ? context : 0;
    const usage = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: cached, cache_read_input_tokens: 0, ...(cached ? { cache_creation: { ephemeral_1h_input_tokens: cached, ephemeral_5m_input_tokens: 0 } } : {}) };
    if (body.stream !== true) return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id, type: "message", role: "assistant", model: body.model, content, stop_reason: stop, stop_sequence: null, usage }));
    res.writeHead(200, { "content-type": "text/event-stream" });
    const event = (/** @type {string} */ type, /** @type {any} */ data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    event("message_start", { message: { id, type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } });
    content.forEach((b, index) => {
      if (b.type === "tool_use") {
        event("content_block_start", { index, content_block: { ...b, input: {} } });
        event("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(b.input) } });
      } else {
        event("content_block_start", { index, content_block: { type: "text", text: "" } });
        event("content_block_delta", { index, delta: { type: "text_delta", text: b.text } });
      }
      event("content_block_stop", { index });
    });
    event("message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1 } });
    event("message_stop", {});
    res.end();
  });
  return { base: `http://127.0.0.1:${s.port}`, requests, side, close: s.close };
}

/** The tools a request to Anthropic's API offers, by name. @param {any} body @returns {string[]} */
export const anthropicToolsOf = (body) => (Array.isArray(body?.tools) ? body.tools : []).map((/** @type {any} */ t) => String(t?.name || ""));
/** What the model's calls gave back, in a request to Anthropic's API: each tool_result's words. @param {any} body @returns {string[]} */
export const anthropicOutcomesOf = (body) =>
  (Array.isArray(body?.messages) ? body.messages : [])
    .flatMap((/** @type {any} */ m) => (Array.isArray(m?.content) ? m.content : []))
    .filter((/** @type {any} */ c) => c?.type === "tool_result")
    .map((/** @type {any} */ c) => (typeof c.content === "string" ? c.content : JSON.stringify(c.content ?? "")));

/**
 * OpenAI's Responses API, as a Codex thread's provider (its `base_url`): a request offering tools is its turn's,
 * kept (`requests`) and answered with `reply`'s output items; any other (a title) is answered "ok".
 * @param {(body: any, n: number) => any[] | typeof HELD | Promise<any[] | typeof HELD>} reply  the n-th turn request's items
 */
export async function responsesStandIn(reply) {
  /** @type {any[]} */
  const requests = [];
  const s = await listen(async (path, _url, body, res) => {
    if (!path.endsWith("/responses")) return void res.writeHead(404).end();
    body ||= {};
    let n = 0;
    /** @type {any[] | null} */
    let items = [responsesSays("ok", 0)];
    if (responsesToolsOf(body).length) {
      requests.push(body);
      n = requests.length;
      items = await partsOf(reply, body, n, res, [responsesSays("ok", n)]);
      if (!items) return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const event = (/** @type {any} */ o) => res.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`);
    const id = `resp_check_${n}`;
    event({ type: "response.created", response: { id } });
    for (const item of items) event({ type: "response.output_item.done", item });
    event({ type: "response.completed", response: { id, usage: { input_tokens: 0, input_tokens_details: null, output_tokens: 0, output_tokens_details: null, total_tokens: 0 } } });
    res.end();
  });
  return { base: `http://127.0.0.1:${s.port}/v1`, requests, close: s.close };
}

/** The stand-in model's words, which end its turn. @param {string} text @param {number} n */
export const responsesSays = (text, n) => ({ type: "message", role: "assistant", id: `msg_check_${n}`, content: [{ type: "output_text", text }] });
/**
 * The stand-in model's call of a tool its request offers: as a function call where it is one of the request's own
 * tools, else from inside Codex's exec, which runs its tools as `tools.<name>` (`nested`).
 * @param {{ name: string, nested?: boolean }} tool @param {Record<string, unknown>} args @param {number} n
 */
export const responsesCall = (tool, args, n) =>
  tool.nested
    ? { type: "custom_tool_call", id: `ctc_check_${n}`, call_id: `call_check_${n}`, name: "exec", input: `text(JSON.stringify(await tools[${JSON.stringify(tool.name)}](${JSON.stringify(args)})));` }
    : { type: "function_call", id: `fc_check_${n}`, call_id: `call_check_${n}`, name: tool.name, arguments: JSON.stringify(args) };
/**
 * The tools a request of Codex's offers its model: its `tools` and its `additional_tools` items, each namespace opened,
 * and in code mode those its exec runs, each under a heading of exec's description (`nested`).
 * @param {any} body @returns {{ name: string, nested?: boolean }[]}
 */
export function responsesToolsOf(body) {
  /** @type {{ name: string, nested?: boolean }[]} */
  const out = [];
  const walk = (/** @type {any} */ t) => {
    if (t?.type === "namespace") return (t.tools || []).forEach(walk);
    out.push({ name: String(t?.name || t?.type) });
    if (t?.name === "exec") for (const m of String(t?.description || "").matchAll(/^### `([^`]+)`/gm)) out.push({ name: m[1], nested: true });
  };
  const input = Array.isArray(body?.input) ? body.input : [];
  [...(Array.isArray(body?.tools) ? body.tools : []), ...input.filter((/** @type {any} */ i) => i?.type === "additional_tools").flatMap((/** @type {any} */ i) => i.tools || [])].forEach(walk);
  return out;
}
/** What the model's calls gave back, in a request's items. @param {any} body @returns {string[]} */
export const responsesOutcomesOf = (body) =>
  (Array.isArray(body?.input) ? body.input : [])
    .filter((/** @type {any} */ i) => i?.type === "custom_tool_call_output" || i?.type === "function_call_output")
    .map((/** @type {any} */ i) => (typeof i.output === "string" ? i.output : JSON.stringify(i.output ?? "")));

/**
 * Gemini's API, which Antigravity calls where it signs in with an API key and its settings name Gemini its model's
 * provider (GOOGLE_GEMINI_BASE_URL): a request declaring tools is its turn's, kept (`requests`) and answered with
 * `reply`'s parts as the model's whole reply; any other (a title) is answered "ok".
 * @param {(body: any, n: number) => any[] | typeof HELD | Promise<any[] | typeof HELD>} reply  the n-th turn request's parts
 */
export async function geminiStandIn(reply) {
  /** @type {any[]} */
  const requests = [];
  const s = await listen(async (path, url, body, res) => {
    if (!/:(streamGenerateContent|generateContent)$/.test(path)) return void res.writeHead(404).end();
    body ||= {};
    /** @type {any[] | null} */
    let parts = [{ text: "ok" }];
    if (geminiToolsOf(body).length) {
      requests.push(body);
      parts = await partsOf(reply, body, requests.length, res, [{ text: "ok" }]);
      if (!parts) return;
    }
    const chunk = { candidates: [{ content: { role: "model", parts }, finishReason: "STOP", index: 0 }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } };
    if (/[?&]alt=sse\b/.test(url)) return void res.writeHead(200, { "content-type": "text/event-stream" }).end(`data: ${JSON.stringify(chunk)}\r\n\r\n`);
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(path.endsWith(":streamGenerateContent") ? [chunk] : chunk));
  });
  return { base: `http://127.0.0.1:${s.port}`, requests, close: s.close };
}

/** A request's function declarations to Gemini's API. @param {any} body @returns {any[]} */
const declsOf = (body) => (Array.isArray(body?.tools) ? body.tools : []).flatMap((/** @type {any} */ t) => (Array.isArray(t?.functionDeclarations) ? t.functionDeclarations : []));
/** The tools a request to Gemini's API declares, by name. @param {any} body @returns {string[]} */
export const geminiToolsOf = (body) => declsOf(body).map((/** @type {any} */ f) => String(f?.name || ""));
/** The declaration of one tool a request to Gemini's API offers, or null. @param {any} body @param {string} name */
export const geminiDeclOf = (body, name) => declsOf(body).find((/** @type {any} */ f) => f?.name === name) || null;
/** What the model's calls gave back, in a request to Gemini's API: each functionResponse's response, as JSON. @param {any} body @returns {string[]} */
export const geminiOutcomesOf = (body) =>
  (Array.isArray(body?.contents) ? body.contents : [])
    .flatMap((/** @type {any} */ c) => (Array.isArray(c?.parts) ? c.parts : []))
    .filter((/** @type {any} */ p) => p?.functionResponse)
    .map((/** @type {any} */ p) => JSON.stringify(p.functionResponse.response ?? {}));
/**
 * Arguments a tool takes by its declaration's schema: each property a pattern of `values` names, at its value, and each
 * other one the schema requires at its type's least.
 * @param {any} decl @param {[RegExp, unknown][]} values
 */
export function argsFor(decl, values) {
  const schema = decl?.parametersJsonSchema || decl?.parameters || decl?.input_schema || {};
  const required = Array.isArray(schema.required) ? schema.required : [];
  /** @type {Record<string, unknown>} */
  const LEAST = { string: "", boolean: false, integer: 0, number: 0, array: [], object: {} };
  return Object.fromEntries(
    Object.entries(schema.properties || {}).flatMap(([name, /** @type {any} */ p]) => {
      const named = values.find(([re]) => re.test(name));
      if (named) return [[name, named[1]]];
      return required.includes(name) ? [[name, LEAST[String(p?.type || "string").toLowerCase()] ?? ""]] : [];
    }),
  );
}

/**
 * An MCP server over streamable HTTP (a JSON answer to each POST) with `tools` of the check's own, each call answered
 * by `called` with its arguments and kept (`calls`).
 * @param {{ name: string, description: string, inputSchema: object }[]} tools
 * @param {(name: string, args: any) => string} called
 */
export async function stubMcpServer(tools, called) {
  /** @type {{ name: string, args: any }[]} */
  const calls = [];
  const s = await listen((_path, _url, m, res) => {
    if (!m) return void res.writeHead(400).end();
    // A notification is answered with nothing.
    if (m.id == null) return void res.writeHead(202).end();
    const reply = (/** @type {any} */ body) => void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: m.id, ...body }));
    if (m.method === "initialize") return reply({ result: { protocolVersion: m.params?.protocolVersion || "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "filament-check", version: "1" } } });
    if (m.method === "tools/list") return reply({ result: { tools } });
    if (m.method === "ping") return reply({ result: {} });
    if (m.method === "tools/call" && tools.some((t) => t.name === m.params?.name)) {
      const name = String(m.params.name);
      const args = m.params.arguments || {};
      calls.push({ name, args });
      return reply({ result: { content: [{ type: "text", text: called(name, args) }] } });
    }
    reply({ error: { code: -32601, message: `no ${m.method} here` } });
  });
  return { url: `http://127.0.0.1:${s.port}/mcp`, calls, close: s.close };
}
