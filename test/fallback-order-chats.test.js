// Which chats use the Fallback order (the owner's of 12-19: one order for every chat, itself the consent to use its
// rows; a thread takes its parent's choice): a chat Filament makes is stamped `model.fallbackOrder` where its settings
// do not say, one made from a chat takes that chat's choice, and another machine's agents' chat never is.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startApp, fakeUpstream } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";

test("a fallback stays on its connection through the loop even when the route has a backup", async () => {
  const root = mkdtempSync(join(tmpdir(), "fallback-pin-"));
  const backup = await fakeUpstream(() => undefined);
  let retry = true;
  const primary = await fakeUpstream((call) => {
    if (call.body?.messages && retry) {
      retry = false;
      return { status: 503, json: { error: { message: "temporarily unavailable" } } };
    }
  });
  const shim = await startApp({ configure(cfg) {
    cfg.upstreams = [primary, backup].map((up, i) => ({ id: "u" + i, name: "u" + i, type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }));
    cfg.routes = [{ match: "pick", upstream: "u1", upstreamModel: "pick" },
      { match: "other", upstream: "u0", upstreamModel: "other", fallbacks: [{ upstream: "u1" }] }];
    cfg.rules.resilience.failover = true;
    cfg.agentLoop.roots = [root];
    cfg.sessions.fallbackOrder = { rows: [{ upstream: "u0", model: "other" }], then: "next", goBack: true, paid: {} };
  } });
  try {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "pick" } });
    assert.equal(r.status, 200, await r.clone().text());
    const { id } = await r.json();
    const resets = Date.now() + 3_600_000;
    shim.app.health.noteWall("u1", { kind: "out", models: ["pick"], resets });
    const url = "/api/sessions/" + id;
    const info = await shim.api(url + "/fallback");
    assert.equal(info.status, 200, await info.clone().text());
    assert.equal((await info.json()).row?.model, "other");
    const res = await shim.api(url + "/turns", { method: "POST", body: { content: "go", stream: false } });
    const text = await res.text();
    assert.ok(primary.received.some((c) => c.body?.model === "other"), text);
    assert.ok(primary.received.filter((c) => c.body?.messages).length >= 2, text);
    assert.equal(backup.received.filter((c) => c.body?.messages).length, 0);
    assert.equal(shim.app.memory.archive?.getChain(id).meta.fallback.row.model, "other");
    const settings = await (await shim.api(url + "/settings")).json();
    assert.equal(settings.fallbackActive?.upstream, "u0");
    assert.equal(settings.fallbackActive?.from, "pick");
    assert.equal(settings.fallbackActive?.payment, null);
    assert.equal(settings.fallbackActive?.back?.upstream, "u1", "it goes back to the chat's own connection");
    assert.ok(settings.fallbackActive.back.until >= resets, "once that has room");
    // Taken off the order while it runs on a fallback, the chat has its own model again.
    const off = await (await shim.api("/api/fallback-order/chats", { method: "POST", body: { chats: [{ id, on: false }, { id: "gone", on: true }] } })).json();
    assert.deepEqual(off.was, [{ id, on: true }]);
    assert.deepEqual(off.left.map((/** @type {any} */ c) => c.id), ["gone"], "one that could not be changed is said, and holds no other back");
    const chat = shim.app.memory.archive?.getChain(id);
    assert.equal(chat.meta.fallback, undefined);
    assert.deepEqual(shim.app.memory.archive?.chainSettings(id).model, { name: "pick", fallbackOrder: false });
  } finally {
    await shim.stop();
    await Promise.all([primary.close(), backup.close()]);
    await removeDirs(root);
  }
});

// (fails before: yes — the owner's of 12-29: chats made up to 0.9.98 carried the order's mark with no order made)
test("chats marked while there was no order come off it once; those of a machine with an order stay on it", async () => {
  const root = mkdtempSync(join(tmpdir(), "fallback-unmark-"));
  /** @type {Awaited<ReturnType<typeof startApp>> | null} */
  let running = null;
  const start = async (/** @type {any} */ o) => (running = await startApp(o));
  const stop = async () => { const app = running; running = null; await app?.stop(); };
  try {
    for (const rows of [[], [{ upstream: "m", model: "brain-other" }]]) {
      const configure = (/** @type {any} */ cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: "http://127.0.0.1:9", apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.sessions.fallbackOrder = { rows, then: "next", goBack: true, goOn: false, paid: {} };
      };
      const first = await start({ configure, keep: true });
      const make = (/** @type {any} */ shim, /** @type {boolean} */ fallbackOrder) => String(shim.app.sessions.create({ cwd: root, model: "brain-model", settings: { model: { fallbackOrder, effort: "high" } } }).id);
      const [on, off] = [make(first, true), make(first, false)];
      const { dataDir } = first;
      // As a file of 0.9.98 is: the step not taken yet.
      first.app.memory.archive?.schemaMetaSet("orderUnmarked", 0);
      await stop();
      const second = await start({ configure, dataDir, keep: true });
      const model = (/** @type {string} */ id) => second.app.memory.archive?.chainSettings(id).model;
      const kept = { name: "brain-model", effort: "high" };
      assert.deepEqual(model(on), rows.length ? { ...kept, fallbackOrder: true } : kept);
      assert.deepEqual(model(off), { ...kept, fallbackOrder: false });
      const chosen = make(second, true);
      await stop();
      const third = await start({ configure, dataDir });
      assert.equal(third.app.memory.archive?.chainSettings(chosen).model.fallbackOrder, true, "one the person puts on it since stays");
      await stop();
    }
  } finally {
    await stop();
    await removeDirs(root);
  }
});

describe("the chats that use the Fallback order", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  let root = "";
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-fallback-chats-"));
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: "http://127.0.0.1:9", apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
      },
    });
  });
  after(async () => {
    await shim?.stop();
    await removeDirs(root);
  });
  /** A chat made at the door, its id. @param {any} [settings] */
  const made = async (settings) => {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "brain-model", ...(settings ? { settings } : {}) } });
    assert.equal(r.status, 200, await r.clone().text());
    return String((await r.json()).id);
  };
  /** Whether the chat uses the order, and whose that is. @param {string} id */
  const order = async (id) => {
    const s = /** @type {any} */ (await (await shim.api(`/api/sessions/${encodeURIComponent(id)}/settings`)).json());
    return { on: s.flat["model.fallbackOrder"], from: s.sources["model.fallbackOrder"] };
  };
  /** @param {any} args */
  const create = (args) => String(/** @type {any} */ (shim.app).sessions.create({ cwd: root, model: "brain-model", title: "a chat", ...args }).id);

  // (fails before: yes — the owner's of 12-29: an order made in one chat took every chat made since 12-19 with it)
  test("a chat made while there is no order stays on its one account when an order is made; one made after uses it", async () => {
    const before = await made();
    const thread = create({ thread: before });
    assert.notEqual((await order(before)).from, "session", "nothing is chosen for it");
    const { config } = await (await shim.api("/api/state")).json();
    const save = async (/** @type {any[]} */ rows) => {
      const was = (await (await shim.api("/api/fallback-order")).json()).order;
      const r = await shim.api("/api/fallback-order", { method: "PUT", body: { was, order: { ...config.sessions.fallbackOrder, rows } } });
      assert.equal(r.status, 200, await r.clone().text());
    };
    await save([{ upstream: "m", model: "brain-other" }]);
    for (const id of [before, thread, create({ thread: before })]) assert.equal((await order(id)).on, false);
    assert.deepEqual(await order(await made()), { on: true, from: "session" });
    await save([]);
  });

  test("confirming a move does not grant paid use of an API key", async () => {
    const up = { id: "paid", type: "anthropic", enabled: true, name: "paid", baseUrl: "https://provider.invalid", discoverModels: false };
    const { config } = await (await shim.api("/api/state")).json();
    config.upstreams.push(up);
    config.routes.push({ match: "paid-model", upstream: "paid", upstreamModel: "paid-model" });
    config.sessions.fallbackOrder = { rows: [{ upstream: up.id, model: "paid-model" }], paid: {}, then: "next", goBack: true, goOn: false };
    const changed = await shim.api("/api/config", { method: "PUT", body: config });
    assert.equal(changed.status, 200, await changed.clone().text());
    const id = await made();
    shim.app.health.noteWall("m", { kind: "out" });
    const url = "/api/sessions/" + id;
    const view = await (await shim.api(url + "/fallback?each=1")).json();
    assert.equal(view.kind, "ask");
    assert.deepEqual(view.out.map((/** @type {any} */ r) => r.upstream), ["m"]);
    assert.ok(view.rows.every((/** @type {any} */ r) => "carry" in r), "each row says how it would take the chat over");
    assert.equal(view.row.paid, true);
    const res = await shim.api(url + "/turns", { method: "POST", body: { content: "go", stream: false, fallback: view.confirm } });
    assert.equal(res.status, 409, await res.clone().text());
    assert.equal((await res.json()).fallbackQuestion?.next?.upstream, "paid");
    assert.equal(shim.app.memory.archive?.getChain(id).model, "brain-model");
    assert.equal(shim.app.memory.archive?.newestTurnN(id), 0);
    shim.app.health.liftWall("m");
  });

  test("the chats on one connection alone are counted, put on the order together, and put back as they were", async () => {
    const archive = /** @type {any} */ (shim.app.memory.archive);
    const spoken = async (/** @type {any} */ settings) => {
      const id = await made(settings);
      const { turnId } = archive.beginTurn(id, { requestId: "req-" + id, model: "brain-model", upstream: "m", client: "harness", window: "harness", userMessage: { role: "user", content: "hi" } });
      archive.finishTurn(turnId, { finalMessage: { role: "assistant", content: "Hello." } });
      return id;
    };
    const path = "/api/fallback-order/chats";
    const post = (/** @type {any} */ body) => shim.api(path, { method: "POST", body });
    const alone = async () => (await (await shim.api(path)).json()).alone;
    const before = await alone();
    const off = await spoken({ model: { fallbackOrder: false } });
    const on = await spoken(undefined);
    archive.mergeTurnMeta(archive.turnBodies(on).at(-1).turnId, { facts: { upstream: "agent-loop", model: "brain-model", costUsd: 0.25 } });
    assert.deepEqual((await (await shim.api(`/api/sessions/${on}/fallback`)).json()).lastTurn, { upstream: "m", cost: 0.25 }, "a loop's turn cost its model's connection");
    await made({ model: { fallbackOrder: false } });
    assert.equal(await alone(), before + 1, "one on the order, and one with no turn yet, do not count");
    for (const body of [{}, { chats: [] }, { chats: [{ id: off }] }, { chats: [{ id: off, on: "yes" }] }]) assert.equal((await post(body)).status, 400, JSON.stringify(body));
    const { was } = await (await post({ all: true })).json();
    assert.deepEqual(was.find((/** @type {any} */ c) => c.id === off), { id: off, on: false });
    assert.equal(await alone(), 0);
    assert.equal((await order(off)).on, true);
    assert.equal((await post({ chats: was })).status, 200);
    assert.deepEqual(await order(off), { on: false, from: "session" });
    assert.equal(await alone(), before + 1);
  });

  // (fails before: yes — a new chat ran on its own pick alone until the composer's Automatic was chosen in it)
  test("a new chat uses it, as its own; one whose settings say otherwise keeps them", async () => {
    assert.deepEqual(await order(await made()), { on: true, from: "session" });
    assert.deepEqual(await order(await made({ model: { fallbackOrder: false } })), { on: false, from: "session" });
  });

  // (fails before: yes — as above)
  test("a thread takes its parent's choice; its own settings win", async () => {
    const on = await made();
    const off = await made({ model: { fallbackOrder: false } });
    assert.deepEqual(await order(create({ thread: on })), { on: true, from: "session" });
    assert.deepEqual(await order(create({ thread: off })), { on: false, from: "session" });
    assert.deepEqual(await order(create({ thread: off, settings: { model: { fallbackOrder: true } } })), { on: true, from: "session" });
  });

  // (fails before: no — it guards that another machine's agents never run on this machine's order)
  test("another machine's agents' chat is not stamped, nor one made with the order left out", async () => {
    assert.notEqual((await order(create({ agents: true }))).from, "session");
    assert.notEqual((await order(create({ order: false }))).from, "session");
  });
});
