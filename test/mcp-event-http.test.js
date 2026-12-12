// @ts-check
import { test } from "node:test";
import { Writable } from "node:stream";
import { randomBytes } from "node:crypto";
import { ownerHeaders } from "../src/services/owner.js";
import { streamEvents } from "../src/http/mcp-events.js";
import assert from "node:assert/strict";
import { startApp } from "./helpers/app.js";
import { until } from "./helpers/wait.js";

const protocol = "2026-07-28";
const extension = "io.modelcontextprotocol/events";
const name = "turn.settled";
const meta = {
  "io.modelcontextprotocol/protocolVersion": protocol,
  "io.modelcontextprotocol/clientCapabilities": { extensions: { [extension]: {} } },
};

/** @param {import("node:test").TestContext} t */
async function reader(t) {
  const shim = await startApp({ memory: true });
  t.after(() => shim.stop());
  const { mcpEvents: feed, memory } = shim.app;
  const db = memory.archive;
  assert.ok(db);
  const chat = db.chainForKey("reader", { cwd: shim.dataDir, meta: { native: true } });
  const chatId = chat.id;
  const selection = { projectId: String(chat.project_id), chatId, events: [name], expiresAt: Date.now() + 60000 };
  const { grant, token } = feed.issue(selection);
  const url = shim.url + "/mcp/events";
  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    authorization: "Bearer " + token,
    "mcp-protocol-version": protocol,
  };
  /** @param {string} method @param {Record<string, any>} [params] @param {Record<string, string>} [extra] */
  function call(method, params = {}, extra = {}) {
    return fetch(url, { method: "POST", headers: { ...headers, "mcp-method": method,
      ...(params.name ? { "mcp-name": params.name } : {}), ...extra },
      body: JSON.stringify({ jsonrpc: "2.0", id: "reader", method, params: { _meta: meta, ...params } }),
    });
  }
  /** @param {number} turn */
  const settle = (turn) => feed.turnEnded(chatId, { turn });
  return { shim, db, feed, call, url, headers, grant, selection, chatId, settle };
}

test("the dedicated MCP reader requires a separate grant even on a trusted local connection", async (t) => {
  const { shim, call, url, headers, feed, grant } = await reader(t);
  assert.equal((await shim.api("/mcp/events", { method: "POST", body: {} })).status, 401);
  assert.equal((await fetch(url, { headers })).status, 405);
  assert.equal((await call("events/list", {}, { origin: "https://outside.example" })).status, 403);
  const hello = await call("server/discover", { _meta: { ...meta, "io.modelcontextprotocol/clientCapabilities": {} } });
  assert.equal(hello.status, 200);
  const { result } = await hello.json();
  assert.deepEqual(result.supportedVersions, [protocol]);
  assert.deepEqual(result.capabilities, { extensions: { [extension]: {} } });
  assert.equal(result.resultType, "complete");
  const list = await (await call("events/list")).json();
  assert.deepEqual(list.result.events.map((/** @type {any} */ e) => e.name), [name]);
  assert.equal((await (await call("tools/list")).json()).error.code, -32601);
  feed.revoke(grant.id);
  assert.equal((await call("events/list")).status, 401);
});

test("requests validate transport metadata and filters before any live stream opens", async (t) => {
  const { call } = await reader(t);
  /** @param {Promise<Response>} pending @param {number} code */
  const rejects = async (pending, code) => {
    const response = await pending;
    assert.equal(response.headers.get("content-type")?.split(";")[0], "application/json");
    assert.equal((await response.json()).error.code, code);
    if ([-32602, -32022, -32020].includes(code)) assert.equal(response.status, 400);
  };
  await rejects(call("events/list", { _meta: {} }), -32602);
  await rejects(call("events/list", {}, { "mcp-method": "events/poll" }), -32020);
  await rejects(call("events/list", {}, { "mcp-protocol-version": "2025-06-18" }), -32020);
  await rejects(call("events/list", { _meta: { ...meta, "io.modelcontextprotocol/protocolVersion": "2025-06-18" } },
    { "mcp-protocol-version": "2025-06-18" }), -32022);
  await rejects(call("events/stream", { name }, { "mcp-name": "flow.changed" }), -32020);
  await rejects(call("events/stream", { name, cursor: "not a cursor" }), -32602);
  await rejects(call("events/stream", { name, heartbeatMs: -1 }), -32602);
  await rejects(call("events/poll", { name, arguments: { projectId: "another" } }), -32602);
  await rejects(call("events/poll", { name, arguments: { chatId: "abcd1234" } }), -32024);
  await rejects(call("events/poll", { name: "unknown" }), -32023);
  await rejects(call("events/poll", { name: "flow.changed" }), -32024);
  await rejects(call("events/poll", { name, maxEvents: 0 }), -32602);
});

/** @param {Response} response */
async function frames(response) {
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") || "", /^text\/event-stream/);
  assert.ok(response.body);
  const stream = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  return {
    async next() {
      while (!buffer.includes("\n\n")) {
        const { value, done } = await stream.read();
        if (done) return null;
        buffer += decoder.decode(value, { stream: true });
      }
      const at = buffer.indexOf("\n\n");
      const data = buffer.slice(0, at);
      buffer = buffer.slice(at + 2);
      assert.match(data, /^data: /);
      return JSON.parse(data.slice(6));
    },
    cancel: () => stream.cancel(),
  };
}

test("poll pages and the stream share a cursor, with no lost handover or duplicate on reconnect", { timeout: 15000 }, async (t) => {
  const { call, settle, grant, feed, chatId } = await reader(t);
  settle(1);
  const first = (await (await call("events/poll", { name })).json()).result;
  assert.deepEqual(first.events, []);
  assert.equal(first.truncated, false);
  for (let i = 2; i <= 70; i++) settle(i);
  const page = (await (await call("events/poll", { name, cursor: first.cursor, maxEvents: 2 })).json()).result;
  assert.equal(page.hasMore, true);
  assert.deepEqual(page.events.map((/** @type {any} */ e) => e.data.turn), [2, 3]);
  const stream = await frames(await call("events/stream", { name, cursor: page.cursor, heartbeatMs: 1000 }));
  try {
    const active = await stream.next();
    assert.equal(active.method, "notifications/events/active");
    assert.equal(active.params.cursor, page.cursor);
    assert.equal(active.params.truncated, false);
    settle(71);
    let cursor;
    for (let turn = 4; turn <= 71; turn++) {
      const item = await stream.next();
      assert.equal(item.method, "notifications/events/event");
      assert.equal(item.params._meta["io.modelcontextprotocol/subscriptionId"], "reader");
      assert.deepEqual(item.params.data, { chatId, turn, outcome: "done" });
      cursor = item.params.cursor;
    }
    assert.equal((await stream.next()).method, "notifications/events/heartbeat");
    await stream.cancel();
    settle(72);
    const resume = await frames(await call("events/stream", { name, cursor }));
    assert.equal((await resume.next()).method, "notifications/events/active");
    const next = (await resume.next()).params;
    assert.equal(next.data.turn, 72);
    const replay = (await (await call("events/poll", { name, cursor })).json()).result;
    assert.equal(replay.events.length, 1);
    assert.equal(replay.events[0].eventId, next.eventId);
    assert.equal(replay.cursor, next.cursor);
    feed.revoke(grant.id);
    const last = await resume.next();
    assert.equal(last.method, "notifications/events/terminated");
    assert.equal(last.params.error.code, -32024);
    assert.equal((await resume.next()).result.resultType, "complete");
    assert.equal(await resume.next(), null);
  } finally { await stream.cancel(); }
});

test("project and chat streams end on access loss even if nothing else happens", { timeout: 15000 }, async (t) => {
  const { feed, call, db, selection } = await reader(t);
  const project = feed.issue({ ...selection, chatId: null });
  const auth = { authorization: "Bearer " + project.token };
  const readers = await Promise.all([{}, auth].map(async (h) =>
    frames(await call("events/stream", { name, heartbeatMs: 1000 }, h))));
  for (const stream of readers) assert.equal((await stream.next()).method, "notifications/events/active");
  db.setProjectArchived(selection.projectId, true);
  for (const stream of readers) assert.equal((await stream.next()).method, "notifications/events/terminated");
  assert.ok(!(await call("events/list", {}, auth)).ok);
  assert.throws(() => feed.issue({ ...selection, chatId: null }), /access/i);
});

/** @param {Awaited<ReturnType<typeof reader>>["feed"]} feed */
function countReaders(feed) {
  let count = 0;
  const follow = feed.follow;
  feed.follow = (id, wake) => {
    const off = follow(id, wake);
    count++;
    return () => { count--; off(); };
  };
  return () => count;
}

test("idle disconnect, expiry and shutdown release independent readers", { timeout: 15000 }, async (t) => {
  const { feed, call, selection } = await reader(t);
  const count = countReaders(feed);
  const stay = await frames(await call("events/stream", { name }));
  assert.equal((await stay.next()).method, "notifications/events/active");
  const leave = await frames(await call("events/stream", { name }));
  assert.equal(count(), 2);
  await leave.cancel();
  await until(() => count() === 1, "the aborted stream to release its listener");
  const short = feed.issue({ ...selection, expiresAt: Date.now() + 1500 });
  const expires = await frames(await call("events/stream", { name }, { authorization: "Bearer " + short.token }));
  assert.equal((await expires.next()).method, "notifications/events/active");
  assert.equal((await expires.next()).method, "notifications/events/terminated");
  assert.equal(count(), 1);
  feed.close();
  assert.equal((await stay.next()).result.resultType, "complete");
  assert.equal(count(), 0);
});

test("a stalled writer is dropped at the backlog bound and its last delivered cursor still works", async (t) => {
  const { feed, grant, settle } = await reader(t);
  const count = countReaders(feed);
  const page = feed.read(grant.id, name);
  // Leave the first write in flight, just as a socket which never drains would.
  const blocked = Object.assign(new Writable({ highWaterMark: 1, write() {} }), { writeHead() {} });
  streamEvents(/** @type {any} */ (blocked), feed, grant, "slow", { name }, page);
  assert.equal(count(), 1);
  for (let turn = 1; turn <= 550; turn++) settle(turn);
  await until(() => blocked.destroyed, "the stalled event consumer to be disconnected");
  assert.equal(count(), 0);
  assert.ok(blocked.writableLength <= 128 * 1024);
  assert.equal(feed.read(grant.id, name, { cursor: page.cursor }).events[0].event.data.chatId, grant.chatId);
});

test("a gap restarts replay with an active cursor and the age limit leaves live delivery alone", { timeout: 15000 }, async (t) => {
  const { feed, call, grant, settle } = await reader(t);
  const cursor = feed.read(grant.id, name).cursor;
  settle(1);
  const recorded = Date.now();
  await until(() => Date.now() > recorded, "the first occurrence to be older than the age limit");
  const gap = await frames(await call("events/stream", { name, cursor, maxAgeMs: 0 }));
  try {
    const active = await gap.next();
    assert.equal(active.params.truncated, true);
    assert.notEqual(active.params.cursor, cursor);
    settle(2);
    assert.equal((await gap.next()).params.data.turn, 2);
  } finally { await gap.cancel(); }
});

test("a healthy reader can drain a replay page larger than the socket buffer", async (t) => {
  const { feed, grant, settle } = await reader(t);
  const cursor = feed.read(grant.id, name).cursor;
  for (let n = 1; n <= 50; n++) settle(n);
  const turns = [];
  const output = Object.assign(new Writable({
    highWaterMark: 1,
    write(chunk, encoding, callback) {
      const f = JSON.parse(chunk.toString().slice(6));
      if (f.method === "notifications/events/event") turns.push(f.params.data.turn);
      process.nextTick(callback);
    },
  }), { writeHead() {} });
  try {
    streamEvents(/** @type {any} */ (output), feed, grant, "x".repeat(4096), { name }, feed.read(grant.id, name, { cursor }));
    await until(() => turns.length === 50 || output.destroyed, "the queued writes to drain");
    assert.equal(output.destroyed, false);
    assert.deepEqual(turns, Array.from({ length: 50 }, (_, i) => i + 1));
  } finally { output.destroy(); }
});

test("only an owner-approved reader discovers and manages webhook delivery", async (t) => {
  const { feed, call, selection, settle, shim } = await reader(t);
  // Delivery to this address is refused locally, before a connection.
  const url = "https://127.0.0.1/receiver/stream?private=channel";
  const secret = "whsec_" + randomBytes(32).toString("base64");
  const delivery = { mode: "webhook", url, secret };
  const subscribe = { name, delivery };
  const unsubscribe = { name, delivery: { url } };
  const made = feed.prepare({ ...selection, callbackUrl: url, lifetimeMs: 60000 });
  const headers = { authorization: "Bearer " + made.token };
  const grant = feed.activate(made.grant.id);
  assert.ok(grant);
  const plain = await (await call("events/list")).json();
  assert.deepEqual(plain.result.events[0].delivery, ["poll", "push"]);
  const types = await (await call("events/list", {}, headers)).json();
  assert.deepEqual(types.result.events[0].delivery, ["poll", "push", "webhook"]);
  assert.equal((await (await call("events/subscribe", subscribe)).json()).error.code, -32024);
  assert.equal((await (await call("events/subscribe", subscribe, { ...headers, "mcp-name": "flow.changed" })).json()).error.code, -32020);
  for (const [fields, code] of [
    [{ ...delivery, url: url + "2" }, -32024], [{ ...delivery, secret: "invalid" }, -32602],
    [{ ...delivery, mode: "push" }, -32026], [{ ...delivery, mode: undefined }, -32602],
  ]) {
    const bad = await (await call("events/subscribe", { name, delivery: fields }, headers)).json();
    assert.equal(bad.error.code, code);
    assert.ok(!JSON.stringify(bad).includes(secret));
  }
  const first = await (await call("events/subscribe", subscribe, headers)).json();
  assert.equal(first.result.resultType, "complete");
  assert.ok(first.result.id.startsWith("sub_"));
  assert.equal(Date.parse(first.result.refreshBefore), grant.expiresAt);
  assert.equal(first.result.deliveryStatus.lastError, null);
  assert.ok(first.result.cursor);
  settle(1);
  const owner = ownerHeaders(shim.dataDir, shim.url);
  const grants = async () => (await shim.api("/api/mcp-events", { headers: owner })).json();
  await until(async () => {
    const rows = (await grants()).grants;
    return rows.find((/** @type {any} */ g) => g.id === grant.id)?.webhook.subscriptions?.[0]?.deliveryStatus.lastError === "connection_refused";
  }, "the owner to see a local refusal");
  const again = await (await call("events/subscribe", { ...subscribe, cursor: first.result.cursor }, headers)).json();
  assert.equal(again.result.id, first.result.id);
  assert.equal(again.result.cursor, first.result.cursor);
  assert.equal(again.result.deliveryStatus.lastError, "connection_refused");
  const visible = JSON.stringify([types, first, again, await grants()]);
  for (const hidden of [secret, made.token, "private=channel", "receiver/stream", grant.webhook?.digest]) {
    assert.ok(hidden && !visible.includes(hidden));
  }
  const end = await (await call("events/unsubscribe", unsubscribe, headers)).json();
  assert.equal(end.result.resultType, "complete");
  const absent = await (await call("events/unsubscribe", unsubscribe, headers)).json();
  assert.equal(absent.error.code, -32023);
  assert.equal(absent.error.data.kind, "subscription");
  assert.ok((await call("events/subscribe", subscribe, headers)).ok);
  assert.equal(feed.webhooks.list(grant.id).length, 1);
  assert.equal(feed.revoke(grant.id), true);
  assert.deepEqual(feed.webhooks.list(grant.id), []);
  assert.equal((await call("events/subscribe", subscribe, headers)).status, 401);
});

test("a refused renewal retires active subscriptions even if the owner restores the project", async (t) => {
  const { feed, call, selection, db } = await reader(t);
  for (const chatId of [null, selection.chatId]) {
    const url = "https://127.0.0.1/receiver";
    const made = feed.prepare({ ...selection, chatId, callbackUrl: url, lifetimeMs: 60000 });
    const grant = feed.activate(made.grant.id);
    assert.ok(grant);
    const delivery = { mode: "webhook", url, secret: "whsec_" + randomBytes(32).toString("base64") };
    const headers = { authorization: "Bearer " + made.token };
    const renew = () => call("events/subscribe", { name, delivery }, headers);
    assert.equal((await renew()).status, 200);
    db.setProjectArchived(selection.projectId, true);
    assert.equal((await renew()).status, 401);
    db.setProjectArchived(selection.projectId, false);
    assert.deepEqual(feed.webhooks.list(grant.id), []);
    assert.equal((await renew()).status, 200);
    feed.revoke(grant.id);
  }
});
