// @ts-check
// Filament's MCP client carries a server whole (s6 g-client): against the reference server
// (test/fixtures/mcp-reference-server.mjs), over stdio, streamable HTTP and the older HTTP+SSE, signed in and not, what
// the client hands on is what the server sent — its initialize, every tool as listed, a call's result, its progress and
// log lines, a list that changed, a prompt, a resource — and what the server gets of Filament's handlers is what they
// gave. The server taps every message it sends and receives, so each is compared with what it said, not with another
// client's reading of it.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { connectMcp, createMcpPool } from "../src/adapters/tools/mcp-client.js";
import { REF_TOKEN as TOKEN, answerTo, asked, serve, theirs } from "./helpers/mcp-ref.js";
import { until } from "./helpers/wait.js";

const ROOTS = { roots: [{ uri: "file:///work", name: "work" }] };
const ELICITED = { action: "accept", content: { branch: "main" } };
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
  assert.deepEqual(init.params.capabilities, { roots: { listChanged: true }, elicitation: {} }, "only what the owner serves: no sampling");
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

describe("a server's questions go to the call they belong to (g-asks)", () => {
  /** A call's own answer to the server's question: its branch. @param {string} branch @param {string[]} [heard] */
  const answering = (branch, heard = []) => ({ "elicitation/create": async () => (heard.push(branch), { action: "accept", content: { branch } }) });
  /** What the server's `ask` heard of its question. @param {any} r */
  const elicited = (r) => r.structuredContent.elicited.result;

  // (fails before: yes — every question of a server went to its connection's handlers, the turn's latest, whichever call
  // it belonged to: a card could not say which call asked)
  for (const wire of /** @type {const} */ (["stdio", "http", "sse"])) {
    test(`over ${wire}: a call's own handler answers what it asks, not the connection's`, { timeout: 30_000 }, async (t) => {
      const ref = await serve(t, wire);
      /** @type {string[]} */
      const theirs = [];
      const conn = await connectMcp(/** @type {any} */ (ref.spec), {
        timeoutMs: 20_000,
        handlers: { requests: { "roots/list": async () => ROOTS, "elicitation/create": async () => (theirs.push("connection"), { action: "cancel" }) } },
      });
      t.after(() => conn.close());
      if (wire === "http") {
        // Two at once: each question rides its own call's stream, so each reaches its own call.
        const [one, two] = await Promise.all([conn.call("ask", {}, { raw: true, serve: answering("one") }), conn.call("ask", {}, { raw: true, serve: answering("two") })]);
        assert.deepEqual([elicited(one), elicited(two)], [{ action: "accept", content: { branch: "one" } }, { action: "accept", content: { branch: "two" } }]);
      } else {
        const one = await conn.call("ask", {}, { raw: true, serve: answering("one") });
        assert.deepEqual(elicited(one), { action: "accept", content: { branch: "one" } });
        // What the call does not serve is the connection's: its roots.
        assert.deepEqual(one.structuredContent.roots, { result: ROOTS });
      }
      assert.deepEqual(theirs, [], "the connection's handler was not asked");
      // A call that serves nothing: its question is the connection's.
      assert.deepEqual(elicited(await conn.call("ask", {}, { raw: true })), { action: "cancel" });
      assert.deepEqual(theirs, ["connection"]);
    });
  }

  // (fails before: yes — a question outlived the call it belonged to: its card stayed up after the call was stopped; and,
  // the second review of g-asks, a question let go with its call was never answered, its server left waiting)
  test("a call stopped while its question waits lets the question go, and the server hears it cancelled", { timeout: 30_000 }, async (t) => {
    const ref = await serve(t, "stdio");
    const conn = await connectMcp(/** @type {any} */ (ref.spec), { timeoutMs: 20_000, handlers: { requests: { "roots/list": async () => ROOTS, "elicitation/create": async () => ({ action: "decline" }) } } });
    t.after(() => conn.close());
    const stop = new AbortController();
    /** @type {AbortSignal | null} */
    let asked = null;
    const waiting = conn.call("ask", {}, {
      signal: stop.signal,
      serve: { "elicitation/create": (_p, { signal }) => ((asked = signal), new Promise((done) => signal.addEventListener("abort", () => done({ action: "cancel" }), { once: true }))) },
    });
    await until(() => asked, "the call's question");
    stop.abort();
    await assert.rejects(waiting, /cancelled/);
    assert.equal(/** @type {any} */ (asked).aborted, true, "the question let go with its call");
    const q = /** @type {{ answer: any }} */ (await until(() => theirs(ref.tap(), "elicitation/create").find((x) => x.answer), "the question answered"));
    assert.deepEqual(q.answer.result, { action: "cancel" });
  });

  // (fails before: yes — the review of g-asks: a call's clock ran while the person read its question, and one that ran
  // out was never cancelled at the server)
  test("a call's clock holds while its question waits on the person; one that runs out is cancelled at the server", { timeout: 30_000 }, async (t) => {
    const ref = await serve(t, "stdio");
    const conn = await connectMcp(/** @type {any} */ (ref.spec), { timeoutMs: 20_000, handlers: { requests: { "roots/list": async () => ROOTS } } });
    t.after(() => conn.close());
    const slow = { "elicitation/create": async () => (await new Promise((r) => setTimeout(r, 900)), { action: "accept", content: { branch: "slow" } }) };
    const r = await conn.call("ask", {}, { timeoutMs: 400, raw: true, serve: slow });
    assert.deepEqual(elicited(r), { action: "accept", content: { branch: "slow" } }, "answered after its clock would have run out");
    await assert.rejects(conn.call("wait", {}, { timeoutMs: 300 }), /did not answer within/);
    const call = asked(ref.tap(), "tools/call").at(-1);
    await until(() => ref.tap().some((e) => e.dir === "in" && e.msg?.method === "notifications/cancelled" && e.msg.params.requestId === call.id && e.msg.params.reason === "timed out"), "the server told it timed out");
  });

  // (fails before: yes — the review of g-asks: two calls of one server side by side over stdio left a question with no
  // one owner, and it went to the connection's handler, which no card could answer)
  test("over stdio, a question asked while two calls of its server wait goes to the first's", { timeout: 30_000 }, async (t) => {
    const ref = await serve(t, "stdio");
    /** @type {string[]} */
    const heard = [];
    const conn = await connectMcp(/** @type {any} */ (ref.spec), { timeoutMs: 20_000, handlers: { requests: { "roots/list": async () => ROOTS, "elicitation/create": async () => (heard.push("connection"), { action: "cancel" }) } } });
    t.after(() => conn.close());
    const [one, two] = await Promise.all([conn.call("ask", {}, { raw: true, serve: answering("one", heard) }), conn.call("ask", {}, { raw: true, serve: answering("two", heard) })]);
    assert.deepEqual([elicited(one), elicited(two)].map((e) => e.content.branch), ["one", "one"]);
    assert.deepEqual(heard, ["one", "one"], "both on the first call's card, none to nobody");
  });

  // (fails before: yes — the review of g-asks: a server that says nothing it pushes got no GET stream, so a question or
  // a roots ask it makes outside any call, once told its roots changed, reached nobody)
  test("over streamable HTTP, a server Filament answers gets its GET stream though it says nothing it pushes", { timeout: 30_000 }, async (t) => {
    for (const serves of [false, true]) {
      const ref = await serve(t, "http", { noPush: true });
      const conn = await connectMcp(/** @type {any} */ (ref.spec), { timeoutMs: 20_000, handlers: serves ? { requests: { "roots/list": async () => ROOTS } } : {} });
      try {
        if (serves) await until(() => ref.tap().some((e) => e.get), "its GET stream");
        else {
          await conn.call("later", {});
          await new Promise((r) => setTimeout(r, 300));
          assert.equal(ref.tap().some((e) => e.get), false, "no stream for a server that pushes nothing and is answered nothing");
        }
      } finally {
        await conn.close();
      }
    }
  });
});
