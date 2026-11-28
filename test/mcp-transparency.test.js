// @ts-check
// Filament's MCP client carries a server whole (s6 g-client): against the reference server
// (test/fixtures/mcp-reference-server.mjs), over stdio, streamable HTTP and the older HTTP+SSE, signed in and not, what
// the client hands on is what the server sent — its initialize, every tool as listed, a call's result, its progress and
// log lines, a list that changed, a prompt, a resource — and what the server gets of Filament's handlers is what they
// gave. The server taps every message it sends and receives, so each is compared with what it said, not with another
// client's reading of it.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { connectMcp, createMcpPool } from "../src/adapters/tools/mcp-client.js";
import { scratchDir } from "./helpers/scratch.js";
import { until } from "./helpers/wait.js";

const REF = fileURLToPath(new URL("./fixtures/mcp-reference-server.mjs", import.meta.url));
const TOKEN = "reference-token";
const ROOTS = { roots: [{ uri: "file:///work", name: "work" }] };
const ELICITED = { action: "accept", content: { branch: "main" } };

/**
 * The reference server over `wire`, and what it tapped.
 * @param {import("node:test").TestContext} t @param {"stdio" | "http" | "sse"} wire
 * @param {{ auth?: boolean, typed?: boolean, get?: "refused" | "streams" }} [o]  `typed`: an SSE server's spec says so;
 *   else the client finds it by its POST's refusal. `get`: how a streamable HTTP server answers a GET, as some do
 */
async function serve(t, wire, { auth = false, typed = true, get } = {}) {
  const tapFile = join(scratchDir("filament-mcp-ref-"), "tap.jsonl");
  /** @returns {any[]} */
  const tap = () => (existsSync(tapFile) ? readFileSync(tapFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  if (wire === "stdio") return { spec: { name: "ref", command: process.execPath, args: [REF], env: { MCP_REF_TAP: tapFile } }, tap };
  const proc = spawn(process.execPath, [REF, `--${wire}`, "0", ...(auth ? ["--auth", TOKEN] : []), ...(get ? ["--get", get] : [])], { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, MCP_REF_TAP: tapFile } });
  t.after(() => void proc.kill());
  const port = await new Promise((resolve, reject) => {
    let buf = "";
    proc.stdout?.on("data", (d) => {
      buf += d;
      const m = /listening (\d+)/.exec(buf);
      if (m) resolve(Number(m[1]));
    });
    proc.once("exit", () => reject(new Error("the reference server exited")));
  });
  const url = `http://127.0.0.1:${port}/${wire === "http" ? "mcp" : "sse"}`;
  return { spec: { name: "ref", url, ...(wire === "sse" && typed ? { type: /** @type {const} */ ("sse") } : {}) }, tap };
}

/** The server's answer to Filament's request `id`, as it sent it. @param {any[]} tap @param {number} id */
const answerTo = (tap, id) => tap.find((e) => e.dir === "out" && e.msg?.id === id && e.msg.method === undefined)?.msg;
/** Filament's requests of `method`, as the server got them. @param {any[]} tap @param {string} method */
const asked = (tap, method) => tap.filter((e) => e.dir === "in" && e.msg?.method === method && e.msg.id !== undefined).map((e) => e.msg);
/** The server's notifications, as it sent them, each as JSON, in order. @param {any[]} tap */
const notified = (tap) => tap.filter((e) => e.dir === "out" && e.msg?.method?.startsWith("notifications/")).map((e) => JSON.stringify(e.msg));

/**
 * One wire's run: every feature asked through Filament's client, each compared with what the server tapped.
 * @param {import("node:test").TestContext} t @param {"stdio" | "http" | "sse"} wire @param {{ auth?: boolean, typed?: boolean }} [o]
 */
async function carriesWhole(t, wire, o = {}) {
  const ref = await serve(t, wire, o);
  /** @type {any[]} */
  const heard = [];
  /** @type {string[]} */
  const changed = [];
  /** @type {[string, any][]} */
  const served = [];
  // Filament's sign-ins as the client meets them: a stale token first, which the server refuses; renewed, the right one.
  let bearer = "Bearer stale";
  const auth = o.auth
    ? { header: async () => bearer, renew: async () => ((bearer = `Bearer ${TOKEN}`), { ok: true }) }
    : null;
  const conn = await connectMcp(/** @type {any} */ (ref.spec), {
    cwd: process.cwd(),
    timeoutMs: 20_000,
    auth,
    handlers: {
      requests: {
        "roots/list": async (params) => (served.push(["roots/list", params]), ROOTS),
        "elicitation/create": async (params) => (served.push(["elicitation/create", params]), ELICITED),
      },
      listChanged: (what) => void changed.push(what),
      notification: (msg) => void heard.push(msg),
    },
  });
  t.after(() => conn.close());
  assert.equal(conn.transport, wire);
  let tap = ref.tap();

  // initialize: what Filament says it serves, and all the server said of itself.
  const [init] = asked(tap, "initialize");
  assert.deepEqual(init.params.capabilities, { roots: {}, elicitation: {} }, "only what the owner serves: no sampling");
  const said = answerTo(tap, init.id).result;
  assert.deepEqual([conn.serverInfo, conn.server], [said.serverInfo, { protocolVersion: said.protocolVersion, capabilities: said.capabilities, instructions: said.instructions }]);
  assert.deepEqual([conn.prompts, conn.resources], [true, true]);

  // Every tool, every page, each as listed.
  const listed = () => asked(ref.tap(), "tools/list").flatMap((m) => answerTo(ref.tap(), m.id).result.tools);
  assert.deepEqual(conn.tools.map((x) => x.raw), listed());
  assert.equal(conn.tools.length, 6, "three pages");
  assert.equal(conn.tools[0].description.length, 5000, "a description whole");
  assert.equal(conn.more, false);

  // A call: its result as sent, its progress as sent, its log line heard.
  /** @type {any[]} */
  const progress = [];
  const raw = await conn.call("report", { thing: "x" }, { raw: true, onProgress: (p) => void progress.push(p) });
  tap = ref.tap();
  const call = asked(tap, "tools/call").at(-1);
  assert.deepEqual(raw, answerTo(tap, call.id).result, "the result whole: content, structured content, _meta");
  const sentProgress = tap.filter((e) => e.dir === "out" && e.msg.method === "notifications/progress").map((e) => e.msg.params);
  assert.equal(sentProgress.length, 3);
  assert.deepEqual(progress, sentProgress);
  assert.equal(call.params._meta.progressToken, sentProgress[0].progressToken);
  assert.equal(await conn.call("report", { thing: "y" }), "Reported y.", "the text call: its content, which is what the server means a model to read");

  // Prompts, resources, completions: each answer as sent.
  for (const [method, params] of /** @type {const} */ ([
    ["prompts/list", {}],
    ["prompts/get", { name: "review", arguments: { file: "a.js" } }],
    ["resources/list", {}],
    ["resources/templates/list", {}],
    ["resources/read", { uri: "ref://notes/one" }],
    ["completion/complete", { ref: { type: "ref/prompt", name: "review" }, argument: { name: "file", value: "" } }],
  ])) {
    const got = await /** @type {NonNullable<typeof conn.request>} */ (conn.request)(method, params);
    const sent = asked(ref.tap(), method).at(-1);
    assert.deepEqual([sent.params, got], [params, answerTo(ref.tap(), sent.id).result], method);
  }

  // Its list changed: listed again before the owner hears of it.
  await conn.call("add_tool", {});
  await until(() => changed.includes("tools"), "the owner told the tools changed");
  assert.deepEqual(conn.tools.map((x) => x.raw), listed().slice(6), "the new listing, every page");
  assert.equal(conn.tools.at(-1)?.tool, "added");

  // What it asks of Filament: the owner's handlers get its words as sent, and it gets their answers as given; what no
  // handler serves is refused, a ping answered.
  const askedBack = await conn.call("ask", {}, { raw: true });
  tap = ref.tap();
  const theirs = tap.filter((e) => e.dir === "out" && e.msg.method && e.msg.id !== undefined).map((e) => e.msg);
  assert.deepEqual(served, theirs.filter((m) => m.method === "roots/list" || m.method === "elicitation/create").map((m) => [m.method, m.params]));
  assert.deepEqual(askedBack.structuredContent, {
    roots: { result: ROOTS },
    elicited: { result: ELICITED },
    sampled: { error: { code: -32601, message: "Filament's MCP client does not support sampling/createMessage" } },
    pinged: { result: {} },
  });

  // Something it pushes after a call's answer: streamable HTTP's on the GET stream the client keeps open.
  if (wire === "http") {
    await until(() => ref.tap().some((e) => e.get), "the client's GET stream");
    assert.equal(ref.tap().find((e) => e.get).headers["mcp-protocol-version"], said.protocolVersion);
  }
  assert.equal(await conn.call("later", {}), "now");
  await until(() => heard.some((m) => m.params?.data === "later"), "the line it pushed after its answer");

  // A result as long as it is: no cut of the client's own.
  assert.equal(String(await conn.call("big", {})).length, 300_000);

  // A call stopped: let go here, and the server told which request.
  const stop = new AbortController();
  const waiting = conn.call("wait", {}, { signal: stop.signal });
  const waitCall = await until(() => asked(ref.tap(), "tools/call").find((m) => m.params.name === "wait"), "the wait call at the server");
  stop.abort();
  await assert.rejects(waiting, /the call was cancelled/);
  await until(() => ref.tap().some((e) => e.dir === "in" && e.msg?.method === "notifications/cancelled" && e.msg.params.requestId === waitCall.id), "the server told of the stop");

  // Every notification the server sent reached the owner as sent: the line it logged as it started too.
  tap = ref.tap();
  assert.ok(heard.some((m) => m.params?.data === "starting"));
  assert.deepEqual(heard.map((m) => JSON.stringify(m)).sort(), notified(tap).sort());
  if (wire === "http") {
    // After initialize, each message carries the version agreed and the session's id.
    const after = tap.filter((e) => e.dir === "in" && e.msg && e.msg.method !== "initialize");
    assert.ok(after.length && after.every((e) => e.headers["mcp-protocol-version"] === said.protocolVersion && e.headers["mcp-session-id"]), "the version and the session on every message");
  }
  if (o.auth) assert.deepEqual(tap.filter((e) => e.refused !== undefined).map((e) => e.refused), ["Bearer stale"], "refused once, then renewed");
  await conn.close();
  if (wire === "http") await until(() => ref.tap().some((e) => e.deleted), "the session ended with DELETE");
}

// (fails before: yes — s6 g-client: the client said it served nothing, answered a server's question "not supported" (or
// not at all over HTTP, where a question in the middle of a call's stream was read only once the stream had ended),
// cut descriptions and results, spoke no HTTP+SSE, and kept no GET stream)
describe("Filament's MCP client carries a server whole", () => {
  test("over stdio", { timeout: 60_000 }, (t) => carriesWhole(t, "stdio"));
  test("over streamable HTTP", { timeout: 60_000 }, (t) => carriesWhole(t, "http"));
  test("over streamable HTTP, signed in: a refused token renewed", { timeout: 60_000 }, (t) => carriesWhole(t, "http", { auth: true }));
  test("over the older HTTP+SSE, as its spec says", { timeout: 60_000 }, (t) => carriesWhole(t, "sse"));
  test("over the older HTTP+SSE, found by its POST's refusal", { timeout: 60_000 }, (t) => carriesWhole(t, "sse", { typed: false }));
  test("over the older HTTP+SSE, signed in: a refused token renewed", { timeout: 60_000 }, (t) => carriesWhole(t, "sse", { auth: true }));
});

describe("what the client waits for, and how long", () => {
  // (fails before: yes — the review of g-client: Node's fetch fails a reply whose head takes 300 s, or whose body is
  // quiet 300 s, so a long call over HTTP failed there, and an HTTP+SSE server's quiet stream ended its connection)
  test("a call over HTTP outlasts Node fetch's own waits: its quiet stream, an SSE server's quiet stream", { timeout: 60_000 }, async (t) => {
    const slot = Symbol.for("undici.globalDispatcher.1");
    const g = /** @type {any} */ (globalThis);
    const own = g[slot];
    assert.ok(own, "Node's fetch keeps its dispatcher where undici does, loaded as the client is");
    // Every fetch of this process waits 1 s at most for a head, and between two chunks of a body.
    const short = new own.constructor({ headersTimeout: 1_000, bodyTimeout: 1_000 });
    g[slot] = short;
    t.after(async () => {
      g[slot] = own;
      await short.close();
    });
    for (const wire of /** @type {const} */ (["http", "sse"])) {
      const ref = await serve(t, wire);
      const conn = await connectMcp(/** @type {any} */ (ref.spec), { timeoutMs: 20_000 });
      try {
        assert.equal(await conn.call("wait", { ms: 2_500 }), "waited", wire);
        assert.ok(conn.alive(), `${wire}: still connected`);
      } finally {
        await conn.close();
      }
    }
  });

  // (fails before: yes — the review of g-client: an SSE server's stream was asked for before its time to start ran, so
  // one that took the connection and sent nothing held the turn's start for 300 s)
  test("an SSE server that takes the connection and answers nothing is let go at its time to start", { timeout: 30_000 }, async (t) => {
    const { createServer } = await import("node:http");
    const mute = createServer(() => {});
    await new Promise((r) => mute.listen(0, "127.0.0.1", () => r(undefined)));
    t.after(() => {
      mute.closeAllConnections();
      mute.close();
    });
    const at = Date.now();
    await assert.rejects(connectMcp({ name: "mute", url: `http://127.0.0.1:${/** @type {any} */ (mute.address()).port}/sse`, type: "sse" }, { timeoutMs: 1_000 }), /mute: initialize did not answer within 1 s/);
    assert.ok(Date.now() - at < 10_000, `let go after ${Date.now() - at} ms`);
  });

  // (fails before: yes — the review of g-client: an entry written as SSE was spoken to only so; before, Filament spoke
  // streamable HTTP to every address, and a server that answers that way was reached)
  test("an entry written as SSE whose server answers the newer way is reached that way", { timeout: 30_000 }, async (t) => {
    const ref = await serve(t, "http");
    const conn = await connectMcp(/** @type {any} */ ({ ...ref.spec, type: "sse" }), { timeoutMs: 20_000 });
    t.after(() => conn.close());
    assert.deepEqual([conn.transport, conn.tools.length], ["http", 6]);
  });

  // The review of g-client: a chat's request carries the tools it was offered until its connection is made anew, as it
  // always did — a change a server announces reaches an owner that hears of changes, and g-native says when it may
  // reach a chat's request (no cache moves mid-session unasked).
  test("an owner that does not hear of changes keeps the tools as first listed; one that does has them listed again", { timeout: 30_000 }, async (t) => {
    for (const hears of [false, true]) {
      const ref = await serve(t, "stdio");
      /** @type {string[]} */
      const changed = [];
      const conn = await connectMcp(/** @type {any} */ (ref.spec), { timeoutMs: 20_000, handlers: hears ? { listChanged: (w) => void changed.push(w) } : {} });
      try {
        await conn.call("add_tool", {});
        if (hears) await until(() => changed.length, "the owner told");
        else await until(() => ref.tap().some((e) => e.msg?.method === "notifications/tools/list_changed"), "the change said");
        await new Promise((r) => setTimeout(r, 200));
        // Two tools to a page: six listed on three pages, seven on four more.
        assert.deepEqual([conn.tools.length, asked(ref.tap(), "tools/list").length], hears ? [7, 7] : [6, 3], hears ? "listed again" : "as first listed");
      } finally {
        await conn.close();
      }
    }
  });

  // (fails before: yes — the second review of g-client: a pooled connection always said its owner hears of changes, so
  // a turn's pool listed its tools again on every list_changed, and the next turn's request carried them, mid-session)
  test("through a pool, whether a change is listed again is its slot's latest asker's to say", { timeout: 30_000 }, async (t) => {
    const ref = await serve(t, "stdio");
    const pool = createMcpPool();
    t.after(() => pool.closeAll());
    const [first] = await pool.servers("chat", [/** @type {any} */ (ref.spec)], { timeoutMs: 20_000 });
    const conn = /** @type {any} */ (first.conn);
    const changes = () => ref.tap().filter((e) => e.msg?.method === "notifications/tools/list_changed").length;
    await conn.call("add_tool", {});
    await until(() => changes() === 1, "the change said");
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual([conn.tools.length, asked(ref.tap(), "tools/list").length], [6, 3], "a turn's asker hears of none: kept as first listed");
    /** @type {string[]} */
    const changed = [];
    const [again] = await pool.servers("chat", [/** @type {any} */ (ref.spec)], { timeoutMs: 20_000, handlers: { listChanged: (w) => void changed.push(w) } });
    assert.equal(again.conn, conn, "the same connection");
    await conn.call("add_tool", {});
    await until(() => changed.length, "the asker that hears told");
    // The tool added at the first call, listed now, with the others on four pages more.
    assert.deepEqual([conn.tools.length, asked(ref.tap(), "tools/list").length], [7, 7], "listed again for the asker that hears");
  });

  // (fails before: yes — the second review of g-client: a stream opened and naming no address ended in "did not answer",
  // which no other way was tried after, so an entry pasted as SSE for a server that streams a GET was left out)
  test("an entry written as SSE whose server streams a GET and names no address is reached the newer way", { timeout: 30_000 }, async (t) => {
    const ref = await serve(t, "http", { get: "streams" });
    // Its stream is waited on for its time to start, then the newer way is given it again.
    const conn = await connectMcp(/** @type {any} */ ({ ...ref.spec, type: "sse" }), { timeoutMs: 3_000 });
    t.after(() => conn.close());
    assert.deepEqual([conn.transport, conn.tools.length], ["http", 6]);
  });

  // (fails before: yes — the second review of g-client: after an SSE entry's stream was refused, streamable HTTP's own
  // words were dropped, a sign-in it asked for with them, so the row said the stream's 404 and offered no Sign in)
  test("an entry written as SSE whose server asks the newer way to sign in says so", { timeout: 30_000 }, async (t) => {
    const ref = await serve(t, "http", { auth: true, get: "refused" });
    const e = await connectMcp(/** @type {any} */ ({ ...ref.spec, type: "sse" }), { timeoutMs: 20_000 }).then(
      async (c) => (await c.close(), null),
      (x) => x,
    );
    assert.deepEqual([e?.data?.signIn, /needs you to sign in/.test(String(e?.message))], [true, true], String(e?.message));
  });
});
