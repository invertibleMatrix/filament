// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";
import { until, removeDirs } from "./helpers/wait.js";
import { flowOf } from "../src/core/flow.js";
import { createFlowStore } from "../src/services/flow-store.js";
import { mockTimers } from "./helpers/clock.js";
import { createChatEvents } from "../src/app/sessions/mcp-events.js";
import { createEventBus } from "../src/services/events.js";

const events = ["turn.settled", "input.needed", "input.resolved", "flow.changed"];

test("the last expired grant detaches the event observers, and a new grant can start again", async (t) => {
  const shim = await startApp({ memory: true });
  t.after(() => shim.stop());
  const { memory, sessionTurns, usage } = shim.app;
  const archive = memory.archive;
  assert.ok(archive);
  const row = archive.chainForKey("expires", { cwd: shim.dataDir, meta: { native: true } });
  const bus = createEventBus();
  const subscribe = bus.subscribe;
  let listeners = 0;
  bus.subscribe = (topic, fn) => {
    listeners++;
    const off = subscribe(topic, fn);
    return () => { listeners--; off(); };
  };
  mockTimers(t.mock.timers, { apis: ["Date", "setInterval"], now: Date.now() });
  const feed = createChatEvents({ events: bus, memory, sessionTurns, usage, file: ":memory:", quiet: () => false, watchLapse: shim.app.sessions.asking, log: () => {} });
  try {
    assert.equal(listeners, 0);
    const issue = () => feed.issue({ events, chatId: row.id, projectId: String(row.project_id), expiresAt: Date.now() + 100 });
    issue();
    assert.equal(listeners, 2);
    t.mock.timers.tick(60001);
    assert.equal(listeners, 0);
    const next = issue();
    assert.equal(listeners, 2);
    feed.revoke(next.grant.id);
    assert.equal(listeners, 0);
  } finally {
    feed.close();
    t.mock.timers.reset();
  }
});

test("an unreadable opt-in journal cannot prevent Filament from starting", async (t) => {
  const first = await startApp({ keep: true });
  const { dataDir } = first;
  t.after(() => removeDirs(dataDir));
  await first.stop();
  writeFileSync(join(dataDir, "mcp-events.db"), "broken");
  const next = await startApp({ dataDir, keep: true });
  try {
    const response = await next.api("/api/memory/sessions");
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).sessions, []);
    assert.equal(next.app.mcpEvents.authenticate("no-access"), null);
    assert.throws(() => next.app.mcpEvents.issue({ events, chatId: null, projectId: "project", expiresAt: Date.now() + 60000 }));
  } finally { await next.stop(); }
});

// Before recovery tracked replies, taking the lock lost the question on restart.
for (const interrupted of [false, true]) test(`a parked question ${interrupted ? "reopens after a reply was interrupted and" : "survives archiving and"} lapses on an idle restart`, async (t) => {
  const first = await startApp({ memory: true, keep: true });
  const { app, dataDir } = first;
  t.after(() => removeDirs(dataDir));
  const db = app.memory.archive;
  assert.ok(db);
  const row = db.chainForKey("question", { cwd: dataDir, meta: { native: true } });
  const chatId = row.id;
  const feed = app.mcpEvents;
  const selection = { projectId: String(row.project_id), chatId, events, expiresAt: Date.now() + 60000 };
  const { grant } = feed.issue(selection);
  const from = feed.read(grant.id, "input.needed").cursor;
  const end = feed.read(grant.id, "input.resolved").cursor;
  const at = Date.now() - 1;
  const expires = at + 30000;
  const paused = { kind: "ask", requestId: "parked", at, expires };
  let late;
  try {
    db.mergeMeta(chatId, { paused });
    app.events.publish("turns", { type: "turn", chainId: chatId, holder: null });
    assert.equal(feed.read(grant.id, "input.needed", { cursor: from }).events.length, 1);
    if (interrupted) {
      assert.ok(app.sessionTurns.acquire("question").ok);
      db.mergeMeta(chatId, { paused: { ...paused, answeredBy: "lost" } });
      assert.equal(feed.read(grant.id, "input.resolved", { cursor: end }).events.length, 1);
    }
    const id = feed.issue(selection).grant.id;
    late = { id, cursor: feed.read(id, "input.needed").cursor };
    if (!interrupted) db.setProjectArchived(selection.projectId, true);
  } finally {
    await first.stop();
  }
  mockTimers(t.mock.timers, { apis: ["Date", "setTimeout"], now: at + 1000 });
  const live = await startApp({ memory: true, dataDir, keep: true });
  try {
    if (!interrupted) live.app.memory.archive?.setProjectArchived(selection.projectId, false);
    const read = live.app.mcpEvents.read;
    const needed = read(grant.id, "input.needed", { cursor: from }).events;
    assert.equal(needed.length, interrupted ? 2 : 1, "restore only interrupted replies");
    assert.equal(read(late.id, "input.needed", { cursor: late.cursor }).events.length, 0);
    assert.equal(read(grant.id, "input.resolved", { cursor: end }).events.length, interrupted ? 1 : 0);
    t.mock.timers.tick(expires - Date.now() + 1);
    const done = read(grant.id, "input.resolved", { cursor: end }).events;
    assert.deepEqual(done.map((e) => e.event.data), needed.map((e) => e.event.data), "idle questions lapse");
  } finally {
    t.mock.timers.reset();
    await live.stop();
  }
});

test("on restart an interrupted flow is cut and a lost run question closes, but a parked question waits", async (t) => {
  const first = await startApp({ memory: true, keep: true });
  const { dataDir, app } = first;
  let live = first;
  t.after(async () => {
    await live?.stop();
    await removeDirs(dataDir);
  });
  const db = app.memory.archive;
  assert.ok(db);
  const chat = db.chainForKey("native", { cwd: dataDir, meta: { native: true } });
  const chatId = chat.id;
  const { grant } = app.mcpEvents.issue({ projectId: String(chat.project_id), chatId, events, expiresAt: Date.now() + 60000 });
  const feed = app.mcpEvents;
  const starts = new Map(events.map((name) => [name, feed.read(grant.id, name).cursor]));
  const flow = flowOf({ goal: "private task", steps: [{ boxes: [{ id: "one", agent: "pm", words: "Plan it." }] }] },
    { cards: [{ tag: "pm", name: "Product", goodFor: "planning", may: "read", meta: false }] },
    { id: "fl-abcdef12", chainId: chatId, at: Date.now() });
  flow.state = "running";
  flow.steps[0].boxes[0].state = "working";
  createFlowStore({ dir: join(dataDir, "flows") }).put(chatId, flow);
  for (let i = 0; i < 2; i++) app.events.publish("turns", { type: "flow", id: flow.id, chainId: chatId, state: "running" });
  db.mergeMeta(chatId, { paused: { kind: "ask", requestId: "parked", at: Date.now(), expires: Date.now() + 50000 } });
  app.events.publish("turns", { type: "turn", chainId: chatId, holder: null });
  app.events.publish("turns", { type: "ask", chainId: chatId, id: "run.1", open: true });
  assert.equal(feed.read(grant.id, "input.needed", { cursor: starts.get("input.needed") }).events.length, 2);
  await first.stop();
  live = await startApp({ memory: true, dataDir, keep: true });
  /** @param {string} name */
  const read = (name) => live.app.mcpEvents.read(grant.id, name, { cursor: starts.get(name) }).events.map((e) => e.event.data);
  await until(() => read("flow.changed").length === 2, "the interrupted flow to be cut");
  assert.deepEqual(read("flow.changed"), ["running", "cut"].map((state) => ({ chatId, flowId: flow.id, state })));
  const [parked, lost] = read("input.needed");
  assert.deepEqual(read("input.resolved"), [lost]);
  live.app.memory.archive?.mergeMeta(chatId, { paused: null });
  live.app.events.publish("compactions", { type: "question-over", chainId: chatId });
  assert.deepEqual(read("input.resolved"), [lost, parked]);
  assert.deepEqual(read("turn.settled"), []);
});

test("a real paused turn opens one input, settles only on the reply and keeps the question private", async (t) => {
  const up = await fakeUpstream(async (call) => {
    const last = call.body?.messages?.at(-1);
    const answer = Array.isArray(last?.content) && last.content.some((/** @type {any} */ b) => b.type === "tool_result");
    return answer ? anthropicReply("private reply", { model: "m-1" }) : anthropicReply("", {
      model: "m-1", stop: "tool_use",
      blocks: [{ type: "tool_use", id: "question", name: "ask", input: { question: "private question?", options: [{ label: "a" }, { label: "b" }] } }],
    });
  });
  t.after(() => up.close());
  const shim = await startApp({
    memory: true,
    configure(cfg) {
      cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true,
        pricing: { "m-1": { input: 1, output: 1, contextTokens: 200000 } } }];
      cfg.routes = [{ match: "m-1", upstream: "m", upstreamModel: "{model}", enabled: true }];
    },
  });
  t.after(() => shim.stop());
  const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: shim.dataDir, model: "m-1" } });
  assert.equal(r.status, 200, await r.clone().text());
  const { id } = await r.json();
  const db = shim.app.memory.archive;
  assert.ok(db);
  const projectId = db.chainHead(id)?.project_id;
  assert.ok(projectId);
  const feed = shim.app.mcpEvents;
  assert.ok(feed);
  assert.equal(existsSync(join(shim.dataDir, "mcp-events.db")), false);
  const { grant } = feed.issue({ chatId: id, projectId, events, expiresAt: Date.now() + 60000 });
  const from = new Map(events.map((name) => [name, feed.read(grant.id, name).cursor]));
  /** @param {string} name */
  const seen = (name) => feed.read(grant.id, name, { cursor: from.get(name) }).events.map((e) => e.event);
  /** @param {string} content */
  const send = async (content) => {
    const response = await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content } });
    assert.equal(response.status, 200, await response.clone().text());
    return response.text();
  };
  assert.match(await send("start"), /private question/);
  await until(() => seen("input.needed").length, "the pause to appear");
  assert.deepEqual(seen("turn.settled"), []);
  assert.deepEqual(seen("input.resolved"), []);
  assert.match(await send("b"), /private reply/);
  await until(() => seen("turn.settled").length, "the turn to settle");
  const needed = seen("input.needed");
  const resolved = seen("input.resolved");
  assert.equal(needed.length, 1);
  assert.equal(resolved.length, 1);
  assert.deepEqual(resolved[0].data, needed[0].data);
  assert.equal(seen("turn.settled").length, 1);
  assert.doesNotMatch(JSON.stringify(events.map(seen)), /private/);
  db.setProjectArchived(projectId, true);
  assert.throws(() => seen("input.needed"), /access/i);
  db.setProjectArchived(projectId, false);
  assert.ok(feed.revoke(grant.id));
  assert.throws(() => seen("turn.settled"), /access/i);
});
