// @ts-check
// An MCP server's event past what Filament reads of one (core/event-stream.js: `LINE_MAX`, a test's own most here): the
// reader drops it and says so in its place, holding no more of it than the most as it comes, and reads on; the MCP
// client fails in words the call it would have answered, and refuses a request of the server's own it was; the stdio
// relay answers in words the agent's request it would have answered. Fake servers only: a fetch of the test's own, and
// one on loopback for the relay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { PassThrough } from "node:stream";
import { eventStreamReader, overWords } from "../src/core/event-stream.js";
import { overFields } from "../src/core/lines.js";
import { connectMcp, McpError } from "../src/adapters/tools/mcp-client.js";
import { relay } from "../src/adapters/agents/acp/mcp-relay.js";
import { until } from "./helpers/wait.js";

/** @typedef {import("../src/core/event-stream.js").EventOver} EventOver */

/** The most characters of an event the readers here hold. */
const MAX = 1000;
/** A dropped event's words, its length any. */
const PAST = String.raw`an event of [\d,]+ characters, past the 1,000 characters Filament reads of one`;
/** An SSE event carrying one message. @param {any} m */
const event = (m) => `event: message\ndata: ${JSON.stringify(m)}\n\n`;
const encoder = new TextEncoder();
/** A stream of `text` in pieces of 1 KB, as a server's comes. @param {string} text */
const piecesOf = (text) => {
  let at = 0;
  return new ReadableStream({
    pull(c) {
      if (at >= text.length) return c.close();
      c.enqueue(encoder.encode(text.slice(at, (at += 1024))));
    },
  });
};
/** A tools/call result 64 times the most, its id after its result as the TypeScript SDK writes one. @param {unknown} id */
const longAnswer = (id) => event({ result: { content: [{ type: "text", text: "x".repeat(64 * MAX) }] }, jsonrpc: "2.0", id });

// (fails before: yes — the reader held whatever a server sent: a line that never ended grew without bound, and nothing
// said what was lost)
test("a line past the reader's most is dropped with its event and said in its place: what it holds stays within the most, and the next event reads", () => {
  /** @type {{ event: string, data: string, id: string }[]} */
  const got = [];
  /** @type {EventOver[]} */
  const over = [];
  const sse = eventStreamReader((e) => void got.push(e), { max: MAX, onOver: (o) => void over.push(o) });
  const start = 'data: {"result":{"content":[{"type":"text","text":"';
  const end = '"}]},"jsonrpc":"2.0","id":3}';
  sse.push(`id: 4\nevent: message\n${start}`);
  let held = 0;
  for (let i = 0; i < 2000; i++) {
    sse.push("x".repeat(97));
    held = Math.max(held, sse.held);
  }
  assert.deepEqual(over, [], "said at its end, in its place");
  sse.push(`${end}\r\n\r\ndata: {"jsonrpc":"2.0","id":5,"result":{}}\n\n`);
  assert.ok(held > 0 && held <= MAX, `it held ${held} characters at most`);
  assert.equal(over.length, 1, "said once");
  const [o] = over;
  assert.deepEqual([o.event, o.id, o.length, o.max], ["message", "4", "id: 4".length + "event: message".length + start.length + 2000 * 97 + end.length, MAX]);
  assert.deepEqual(overFields(o), { id: 3 }, "its data's ends say what it answered: its id, after its result");
  assert.equal(overWords(o), `an event of ${o.length.toLocaleString("en-US")} characters, past the 1,000 characters Filament reads of one`);
  assert.deepEqual(got, [{ event: "message", data: '{"jsonrpc":"2.0","id":5,"result":{}}', id: "4" }], "the next event reads");
});

// (fails before: yes — an event's data lines were all held until the blank line that ended it, however many came)
test("an event whose data lines together pass the most is dropped and said, its data's ends kept as a dispatch joins them; one the stream ends inside is said at its end", () => {
  /** @type {string[]} */
  const got = [];
  /** @type {EventOver[]} */
  const over = [];
  const sse = eventStreamReader((e) => void got.push(e.data), { max: MAX, onOver: (o) => void over.push(o) });
  sse.push('data: {"jsonrpc":"2.0","id":7,"result":{"lines":[\n');
  let held = 0;
  for (let i = 0; i < 200; i++) {
    sse.push(`data: "line ${i}",\n`);
    held = Math.max(held, sse.held);
  }
  sse.push('data: "end"]}}\n\nevent: message\ndata: next\n\n');
  assert.ok(held > 0 && held <= MAX, `it held ${held} characters at most`);
  assert.deepEqual(got, ["next"], "the next event reads");
  assert.equal(over.length, 1);
  assert.deepEqual(overFields(over[0]), { jsonrpc: "2.0", id: 7 });
  assert.ok(over[0].start.startsWith('{"jsonrpc":"2.0","id":7,"result":{"lines":[\n"line 0",\n"line 1",'), over[0].start.slice(0, 80));
  assert.ok(over[0].end.endsWith('"line 199",\n"end"]}}'), over[0].end.slice(-40));
  sse.push(`data: ${"y".repeat(3 * MAX)}`);
  sse.end();
  assert.deepEqual(over.slice(1).map((o) => [o.length, o.start.length]), [[6 + 3 * MAX, 3 * MAX]], "the stream's end says the one it ended inside");
  assert.deepEqual(got, ["next"]);
});

// (fails before: yes — a server's answer past any size was held whole as it streamed, and its call waited on it)
test("streamable HTTP: a call whose answer passes the most fails in words, a question of the server's own past it is refused, the log says each, and the next call answers", async () => {
  /** What the client sent. @type {any[]} */
  const sent = [];
  /** @type {[string, string][]} */
  const logged = [];
  /** @type {typeof fetch} */
  const fetchImpl = async (_url, init) => {
    const m = JSON.parse(String(init?.body));
    sent.push(m);
    if (m.id === undefined || m.method === undefined) return new Response(null, { status: 202 });
    if (m.method === "initialize") return Response.json({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "s" } } });
    if (m.method === "tools/list") return Response.json({ jsonrpc: "2.0", id: m.id, result: { tools: [{ name: "big", inputSchema: { type: "object" } }, { name: "small", inputSchema: { type: "object" } }] } });
    const sse = { headers: { "content-type": "text/event-stream" } };
    if (m.params.name === "small") return new Response(event({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: "small" }] } }), sse);
    const question = event({ jsonrpc: "2.0", id: "q1", method: "elicitation/create", params: { message: "x".repeat(64 * MAX), requestedSchema: { type: "object" } } });
    return new Response(piecesOf(question + longAnswer(m.id)), sse);
  };
  const c = await connectMcp({ name: "s", url: "http://127.0.0.1:1/mcp" }, { fetchImpl, log: (level, msg) => void logged.push([level, msg]), eventMax: MAX });
  try {
    await assert.rejects(c.call("big", {}), (e) => {
      assert.ok(e instanceof McpError);
      assert.match(e.message, new RegExp(`^s: big: the server's answer was ${PAST}, so Filament dropped it unread$`));
      return true;
    });
    const refused = await until(() => sent.find((m) => m.id === "q1"), "the question's refusal");
    assert.match(refused.error.message, new RegExp(`^Filament dropped this elicitation/create request unread: it was ${PAST}$`));
    assert.deepEqual(
      logged.filter(([level]) => level === "warn").map(([, msg]) => msg.replace(/[\d,]+ characters, past/, "N characters, past")),
      [
        "mcp s: its elicitation/create request was an event of N characters, past the 1,000 characters Filament reads of one: dropped unread, and refused",
        "mcp s: its answer to tools/call was an event of N characters, past the 1,000 characters Filament reads of one: dropped unread",
      ],
    );
    assert.equal(await c.call("small", {}), "small", "the next call answers");
  } finally {
    await c.close();
  }
});

// (fails before: yes — the older transport's one stream held an answer past any size whole, and its call waited on it)
test("HTTP+SSE: a call whose answer on the server's stream passes the most fails in words, by the id its end names, and the stream reads on", async () => {
  /** @type {ReadableStreamDefaultController<Uint8Array> | null} */
  let stream = null;
  /** @param {string} text */
  const put = (text) => stream?.enqueue(encoder.encode(text));
  /** @type {typeof fetch} */
  const fetchImpl = async (_url, init) => {
    if (init?.method === "GET") {
      const body = new ReadableStream({
        start(c) {
          stream = c;
          c.enqueue(encoder.encode("event: endpoint\ndata: /messages\n\n"));
        },
      });
      init.signal?.addEventListener("abort", () => stream?.error(new Error("closed")));
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    }
    const m = JSON.parse(String(init?.body));
    if (m.method === "initialize") put(event({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "old" } } }));
    else if (m.method === "tools/list") put(event({ jsonrpc: "2.0", id: m.id, result: { tools: [{ name: "big", inputSchema: { type: "object" } }, { name: "small", inputSchema: { type: "object" } }] } }));
    else if (m.method === "tools/call" && m.params.name === "small") put(event({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text: "small" }] } }));
    else if (m.method === "tools/call") {
      const long = longAnswer(m.id);
      for (let at = 0; at < long.length; at += 1024) put(long.slice(at, at + 1024));
    }
    return new Response(null, { status: 202 });
  };
  const c = await connectMcp({ name: "old", url: "http://127.0.0.1:1/sse", type: "sse" }, { fetchImpl, eventMax: MAX });
  try {
    assert.equal(c.transport, "sse");
    await assert.rejects(c.call("big", {}), (e) => e instanceof McpError && new RegExp(`^old: big: the server's answer was ${PAST}, so Filament dropped it unread$`).test(e.message));
    assert.equal(await c.call("small", {}), "small", "the stream reads on");
  } finally {
    await c.close();
  }
});

// (fails before: yes — the relay held an answer's event whole however long, and the agent's request waited on it)
test("the relay answers in words the agent's request whose answer passes the most, refuses a question of the server's own past it, closes that call at Filament, and the next request answers", async () => {
  /** What the relay posted that asks for no answer. @type {any[]} */
  const posted = [];
  /** The calls whose connection closed before their answer ended, by id. @type {unknown[]} */
  const closedEarly = [];
  const server = createServer((req, res) => {
    if (req.method === "GET") return void res.writeHead(405, { allow: "POST" }).end();
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      const m = JSON.parse(body);
      if (m.id === undefined || m.method === undefined) {
        posted.push(m);
        return void res.writeHead(202).end();
      }
      res.writeHead(200, { "content-type": "text/event-stream", "mcp-session-id": "s-1" });
      if (m.method !== "big") return void res.end(event({ jsonrpc: "2.0", id: m.id, result: { method: m.method } }));
      // Its question and its answer, each past the most, and then nothing: the stream stays open until the relay closes it.
      res.on("close", () => void (res.writableEnded || closedEarly.push(m.id)));
      const long = event({ jsonrpc: "2.0", id: "q1", method: "sampling/createMessage", params: { messages: [{ role: "user", content: { type: "text", text: "x".repeat(64 * MAX) } }] } }) + longAnswer(m.id);
      for (let at = 0; at < long.length; at += 1024) if (!res.write(long.slice(at, at + 1024))) await once(res, "drain");
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
  try {
    const input = new PassThrough();
    const output = new PassThrough();
    /** @type {any[]} */
    const got = [];
    let buf = "";
    output.on("data", (c) => {
      buf += c;
      for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
        got.push(JSON.parse(buf.slice(0, i)));
        buf = buf.slice(i + 1);
      }
    });
    const send = (/** @type {any} */ m) => input.write(`${JSON.stringify(m)}\n`);
    const done = relay(`http://127.0.0.1:${/** @type {any} */ (server.address()).port}/mcp/tok`, input, output, { max: MAX });
    send({ jsonrpc: "2.0", id: 1, method: "initialize" });
    await until(() => got.length === 1, "the handshake's answer");
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    send({ jsonrpc: "2.0", id: 2, method: "big" });
    const answer = await until(() => got.find((m) => m.id === 2), "the big request's answer");
    assert.equal(answer.result, undefined);
    assert.match(answer.error.message, new RegExp(`^Filament's MCP server answered with ${PAST}: the relay dropped it unread$`));
    const refused = await until(() => posted.find((m) => m.id === "q1"), "the question's refusal at Filament");
    assert.match(refused.error.message, new RegExp(`^Filament's MCP relay dropped this sampling/createMessage request unread: it was ${PAST}$`));
    await until(() => closedEarly.includes(2), "the call closed at Filament");
    send({ jsonrpc: "2.0", id: 3, method: "quick" });
    assert.deepEqual((await until(() => got.find((m) => m.id === 3), "the next answer")).result, { method: "quick" });
    assert.deepEqual(got.map((m) => m.id), [1, 2, 3], "nothing else reached the agent");
    input.end();
    await done;
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(() => r(undefined)));
  }
});
