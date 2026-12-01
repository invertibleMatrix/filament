#!/usr/bin/env node
// The reference MCP server for the transparency suite (s6 g-client): one server of the 2025-06-18 spec over each of its
// transports — stdio (the default), streamable HTTP (`--http <port>`: POST answered as an SSE stream, the session's id
// echoed, a GET stream for what it pushes, DELETE ending the session) and the older HTTP+SSE (`--sse <port>`: a GET
// stream whose `endpoint` event names where to POST) — signed in or not (`--auth <token>`: every request must carry it
// as a Bearer, else 401 with a Bearer challenge). Streamable HTTP's GET as other servers answer it (`--get refused`: 405
// to every GET, before the sign-in, as a server with no GET route; `--get streams`: a GET without a session kept open as
// a stream that names nothing, as a stateless server's); `--no-push`: capabilities that say nothing it pushes. Every message it sends and every one it receives is written, as JSON,
// to the tap file `MCP_REF_TAP` names (one line each, `{ dir: "out" | "in", msg, headers? }`), so the suite compares
// what Filament's client hands on with what the server sent, and what the server got with what Filament's handlers gave.
//
// It logs a line as it starts, before initialize's answer. What it serves: its tools two to a page, each with a long description, a title, an outputSchema, annotations and
// _meta; prompts and resources with their lists; logging/setLevel; completion/complete; ping. Its tools:
// - report: three progress notifications (where a progressToken is given) and a log line, then a result with text,
//   structured content and _meta — `hold` ms later, where given;
// - add_tool: lists one more tool and says its tools changed;
// - ask: asks the client roots/list, elicitation/create, sampling/createMessage and ping, and answers with what each
//   answer was (an error's code and words where it refused); given `sampling`, asks only sampling/createMessage with it;
// - later: answers at once, then pushes a log line 100 ms after — streamable HTTP's on its GET stream;
// - big: 300,000 characters of text;
// - wait: answers after `ms`, or never — a client's notifications/cancelled is tapped.
import { createServer } from "node:http";
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
const flag = (/** @type {string} */ name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const TAP = process.env.MCP_REF_TAP || "";
const AUTH = flag("--auth");
const GET = flag("--get");
/** `--no-push`: it says no list of its changes, has no subscriptions and no logging, as many servers do. */
const NO_PUSH = args.includes("--no-push");
const VERSION = "2025-06-18";

/** @param {"out" | "in"} dir @param {any} msg @param {Record<string, any>} [more] */
const tap = (dir, msg, more = {}) => {
  if (TAP) appendFileSync(TAP, `${JSON.stringify({ dir, msg, ...more })}\n`);
};

const LONG = (/** @type {string} */ what) => `${what} `.repeat(Math.ceil(5000 / (what.length + 1))).slice(0, 5000);
/** @type {any[]} */
const TOOLS = [
  {
    name: "report",
    title: "Report",
    description: LONG("Reports on a thing, with progress and a log line."),
    inputSchema: { type: "object", properties: { thing: { type: "string" } }, required: ["thing"] },
    outputSchema: { type: "object", properties: { thing: { type: "string" }, steps: { type: "number" } } },
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { "reference/kind": "report" },
  },
  { name: "add_tool", description: "Lists one more tool.", inputSchema: { type: "object", properties: {} } },
  { name: "ask", description: "Asks the client its roots, a question, a sampling and a ping; or only the sampling it is given.", inputSchema: { type: "object", properties: { sampling: { type: "object" } } }, annotations: { readOnlyHint: true } },
  { name: "later", description: "Answers, then pushes a log line.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "big", description: "300,000 characters.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "wait", description: "Answers after ms, or never.", inputSchema: { type: "object", properties: { ms: { type: "number" } } } },
];
const PROMPTS = [{ name: "review", title: "Review", description: "Review a file.", arguments: [{ name: "file", description: "The file", required: true }] }];
const RESOURCES = [{ uri: "ref://notes/one", name: "one", title: "Note one", mimeType: "text/markdown", size: 12 }];
const PER_PAGE = 2;

/**
 * One client's session: what it sends handled, its answers to the server's own requests matched to them.
 * `send(msg, related)`: a message to the client — `related` the request it answers or belongs to, null where it
 * belongs to none (streamable HTTP pushes those on its GET stream).
 * @param {(msg: any, related: any) => void} send
 */
function session(send) {
  let next = 1;
  /** @type {Map<string, (msg: any) => void>} */
  const asked = new Map();
  /** @param {string} method @param {any} params @param {any} related */
  const ask = (method, params, related) =>
    new Promise((resolve) => {
      const id = `srv-${next++}`;
      asked.set(id, resolve);
      send({ jsonrpc: "2.0", id, method, params }, related);
    });
  /** @param {any} id @param {any} result */
  const answer = (id, result) => send({ jsonrpc: "2.0", id, result }, id);
  /** @param {any} msg */
  async function handle(msg) {
    if (msg.id !== undefined && msg.method === undefined) {
      asked.get(String(msg.id))?.(msg);
      asked.delete(String(msg.id));
      return;
    }
    if (msg.id === undefined) return;
    const p = msg.params || {};
    switch (msg.method) {
      case "initialize":
        // A log line as it starts, before its answer (the spec lets a server log then): heard like any other.
        send({ jsonrpc: "2.0", method: "notifications/message", params: { level: "info", logger: "reference", data: "starting" } }, msg.id);
        return answer(msg.id, {
          protocolVersion: VERSION,
          capabilities: NO_PUSH ? { tools: {}, prompts: {}, resources: {}, completions: {} } : { tools: { listChanged: true }, prompts: { listChanged: true }, resources: { listChanged: true, subscribe: false }, logging: {}, completions: {} },
          serverInfo: { name: "reference", title: "The reference server", version: "1.0" },
          instructions: "Call report first.",
        });
      case "ping":
      case "logging/setLevel":
        return answer(msg.id, {});
      case "tools/list": {
        const at = p.cursor ? Number(String(p.cursor).slice(5)) : 0;
        const page = TOOLS.slice(at, at + PER_PAGE);
        return answer(msg.id, { tools: page, ...(at + PER_PAGE < TOOLS.length ? { nextCursor: `page-${at + PER_PAGE}` } : {}) });
      }
      case "prompts/list":
        return answer(msg.id, { prompts: PROMPTS });
      case "prompts/get":
        return answer(msg.id, { description: "Review a file.", messages: [{ role: "user", content: { type: "text", text: `Review ${p.arguments?.file}.` } }] });
      case "resources/list":
        return answer(msg.id, { resources: RESOURCES });
      case "resources/templates/list":
        return answer(msg.id, { resourceTemplates: [{ uriTemplate: "ref://notes/{name}", name: "note" }] });
      case "resources/read":
        // `ref://cwd`: the folder it runs in, which a client that starts it chose; `ref://pid`, its process, which tells
        // one started anew from one kept; `ref://env/<NAME>`, a variable it was started with ("" for none).
        if (p.uri === "ref://cwd") return answer(msg.id, { contents: [{ uri: p.uri, mimeType: "text/plain", text: process.cwd() }] });
        if (p.uri === "ref://pid") return answer(msg.id, { contents: [{ uri: p.uri, mimeType: "text/plain", text: String(process.pid) }] });
        if (String(p.uri).startsWith("ref://env/")) return answer(msg.id, { contents: [{ uri: p.uri, mimeType: "text/plain", text: process.env[String(p.uri).slice("ref://env/".length)] || "" }] });
        return answer(msg.id, { contents: [{ uri: p.uri, mimeType: "text/markdown", text: "# One\n\nbody", _meta: { "reference/read": true } }] });
      case "completion/complete":
        return answer(msg.id, { completion: { values: ["a.js", "b.js"], total: 2, hasMore: false } });
      case "tools/call":
        return call(msg, p);
      default:
        return send({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: `Method not found: ${msg.method}`, data: { method: msg.method } } }, msg.id);
    }
  }
  /** @param {any} msg @param {any} p */
  async function call(msg, p) {
    const token = p._meta?.progressToken;
    const a = p.arguments || {};
    switch (p.name) {
      case "report":
        for (let i = 1; i <= 3; i++) if (token !== undefined) send({ jsonrpc: "2.0", method: "notifications/progress", params: { progressToken: token, progress: i, total: 3, message: `step ${i}` } }, msg.id);
        send({ jsonrpc: "2.0", method: "notifications/message", params: { level: "info", logger: "reference", data: { reported: a.thing } } }, msg.id);
        {
          const result = { content: [{ type: "text", text: `Reported ${a.thing}.` }], structuredContent: { thing: a.thing, steps: 3 }, _meta: { "reference/took": 3 } };
          if (Number(a.hold) > 0) return void setTimeout(() => answer(msg.id, result), Number(a.hold));
          return answer(msg.id, result);
        }
      case "add_tool":
        if (!TOOLS.some((t) => t.name === "added")) TOOLS.push({ name: "added", description: "Added at a call.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } });
        send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" }, null);
        return answer(msg.id, { content: [{ type: "text", text: "added" }] });
      case "ask": {
        const said = (/** @type {any} */ m) => (m.error ? { error: { code: m.error.code, message: m.error.message } } : { result: m.result });
        if (a.sampling) return answer(msg.id, { content: [{ type: "text", text: "sampled" }], structuredContent: { sampled: said(await ask("sampling/createMessage", a.sampling, msg.id)) } });
        const roots = await ask("roots/list", {}, msg.id);
        const elicited = await ask("elicitation/create", { message: "Which branch?", requestedSchema: { type: "object", properties: { branch: { type: "string" } }, required: ["branch"] } }, msg.id);
        const sampled = await ask("sampling/createMessage", { messages: [{ role: "user", content: { type: "text", text: "Say hi" } }], maxTokens: 20 }, msg.id);
        const pinged = await ask("ping", {}, msg.id);
        return answer(msg.id, { content: [{ type: "text", text: "asked" }], structuredContent: { roots: said(roots), elicited: said(elicited), sampled: said(sampled), pinged: said(pinged) } });
      }
      case "later":
        setTimeout(() => send({ jsonrpc: "2.0", method: "notifications/message", params: { level: "notice", logger: "reference", data: "later" } }, null), 100);
        return answer(msg.id, { content: [{ type: "text", text: "now" }] });
      case "big":
        return answer(msg.id, { content: [{ type: "text", text: "0123456789".repeat(30_000) }] });
      case "wait":
        if (Number(a.ms) >= 0) setTimeout(() => answer(msg.id, { content: [{ type: "text", text: "waited" }] }), Number(a.ms));
        return;
      default:
        return answer(msg.id, { content: [{ type: "text", text: `unknown tool ${p.name}` }], isError: true });
    }
  }
  return { handle };
}

/** The JSON-RPC messages a body holds: one, or a batch's each. @param {string} text */
const messagesOf = (text) => {
  const j = JSON.parse(text);
  return Array.isArray(j) ? j : [j];
};

/** Whether a request carries the token, where the server asks for one; a 401 with Bearer's challenge where not. @param {any} req @param {any} res */
const signedIn = (req, res) => {
  if (!AUTH || req.headers.authorization === `Bearer ${AUTH}`) return true;
  tap("in", null, { refused: req.headers.authorization || "" });
  res.writeHead(401, { "www-authenticate": 'Bearer realm="reference"', "content-type": "application/json" }).end(JSON.stringify({ error: "invalid_token" }));
  return false;
};

/** @param {any} req @returns {Promise<string>} */
const bodyOf = (req) =>
  new Promise((resolve) => {
    let b = "";
    req.on("data", (/** @type {Buffer} */ d) => (b += d));
    req.on("end", () => resolve(b));
  });

/** One SSE event, as the server frames it. @param {any} msg @param {string} [id] */
const event = (msg, id) => `${id ? `id: ${id}\n` : ""}event: message\ndata: ${JSON.stringify(msg)}\n\n`;

if (flag("--http") !== null) {
  /** Each session by its id: the session, its GET stream, and the POST streams still open by the request they answer. */
  /** @type {Map<string, { s: ReturnType<typeof session>, get: any, posts: Map<string, { res: any, waits: Set<string> }>, seq: number }>} */
  const sessions = new Map();
  let made = 0;
  const server = createServer(async (req, res) => {
    if (req.method === "GET" && GET === "refused") return void res.writeHead(405).end();
    if (!signedIn(req, res)) return;
    const sid = String(req.headers["mcp-session-id"] || "");
    if (req.method === "GET") {
      const s = sessions.get(sid);
      if (!s && GET === "streams") {
        tap("in", null, { get: true, sessionless: true });
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
        return void res.write(": open\n\n");
      }
      if (!s) return void res.writeHead(400).end();
      tap("in", null, { get: true, headers: { "mcp-protocol-version": req.headers["mcp-protocol-version"] || "" } });
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      res.write(": open\n\n");
      s.get = res;
      req.on("close", () => {
        if (s.get === res) s.get = null;
      });
      return;
    }
    if (req.method === "DELETE") {
      tap("in", null, { deleted: sid });
      sessions.get(sid)?.get?.end();
      sessions.delete(sid);
      return void res.writeHead(200).end();
    }
    if (req.method !== "POST") return void res.writeHead(405).end();
    const msgs = messagesOf(await bodyOf(req));
    const init = msgs.find((m) => m.method === "initialize");
    let s = sessions.get(sid);
    if (!s && !init) return void res.writeHead(sid ? 404 : 400).end();
    for (const m of msgs) tap("in", m, { headers: { "mcp-protocol-version": req.headers["mcp-protocol-version"] || "", "mcp-session-id": sid } });
    if (!s) {
      const id = `session-${++made}`;
      const st = { s: /** @type {any} */ (null), get: /** @type {any} */ (null), posts: new Map(), seq: 0 };
      st.s = session((msg, related) => {
        tap("out", msg);
        // Where it belongs: the POST stream of the request it answers or belongs to, else the GET stream, else the
        // newest POST stream still open.
        const post = related != null ? st.posts.get(String(related)) : null;
        const to = post?.res || (related == null ? st.get : null) || [...st.posts.values()].at(-1)?.res;
        to?.write(event(msg, String(++st.seq)));
        // A request's stream ends with its answer.
        if (post && msg.id !== undefined && String(msg.id) === String(related) && msg.method === undefined) {
          post.res.end();
          st.posts.delete(String(related));
        }
      });
      sessions.set(id, st);
      s = st;
      res.setHeader("mcp-session-id", id);
    }
    const requests = msgs.filter((m) => m.method !== undefined && m.id !== undefined);
    if (!requests.length) {
      res.writeHead(202).end();
      for (const m of msgs) void s.s.handle(m);
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    for (const m of requests) s.posts.set(String(m.id), { res, waits: new Set() });
    for (const m of msgs) void s.s.handle(m);
  });
  server.listen(Number(flag("--http")) || 0, "127.0.0.1", () => process.stdout.write(`listening ${/** @type {any} */ (server.address()).port}\n`));
} else if (flag("--sse") !== null) {
  /** @type {Map<string, { s: ReturnType<typeof session>, res: any }>} */
  const streams = new Map();
  let made = 0;
  const server = createServer(async (req, res) => {
    if (!signedIn(req, res)) return;
    const url = new URL(String(req.url), "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/sse") {
      const id = `stream-${++made}`;
      tap("in", null, { get: true });
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      const st = { res, s: session((msg) => (tap("out", msg), res.write(event(msg)))) };
      streams.set(id, st);
      res.write(`event: endpoint\ndata: /messages?sessionId=${id}\n\n`);
      req.on("close", () => streams.delete(id));
      return;
    }
    if (req.method === "POST" && url.pathname === "/messages") {
      const st = streams.get(String(url.searchParams.get("sessionId")));
      if (!st) return void res.writeHead(404).end();
      const msgs = messagesOf(await bodyOf(req));
      for (const m of msgs) tap("in", m);
      res.writeHead(202).end("Accepted");
      for (const m of msgs) void st.s.handle(m);
      return;
    }
    res.writeHead(req.method === "POST" ? 405 : 404).end();
  });
  server.listen(Number(flag("--sse")) || 0, "127.0.0.1", () => process.stdout.write(`listening ${/** @type {any} */ (server.address()).port}\n`));
} else {
  const s = session((msg) => {
    tap("out", msg);
    process.stdout.write(`${JSON.stringify(msg)}\n`);
  });
  createInterface({ input: process.stdin }).on("line", (line) => {
    if (!line.trim()) return;
    for (const m of messagesOf(line)) {
      tap("in", m);
      void s.handle(m);
    }
  });
}
