// @ts-check
// Presets of the Fallback order (the owner's of 12-30): whole orders saved under names of their own, beside the default
// one, and the one a chat picks in its message box.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fallbackOrderErrors, goesOnAfterCut, inFallbackOrder, onPreset, orderWidens, paidUseShut } from "../src/core/fallback-order.js";
import { orderOf } from "../src/core/account-priority.js";
import { withoutUpstreams } from "../src/core/routing.js";
import { startApp, fakeUpstream } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";

const up = (/** @type {string} */ id) => ({ id, type: "codex", acp: { account: { id, home: `C:/${id}` } } });
const order = { rows: [{ upstream: "a", model: null }, { upstream: "b", model: null }], then: "next", goBack: true, goOn: false, paid: {} };
const night = { id: "night", name: "Night", rows: [{ upstream: "b", model: null }, { upstream: "key", model: "key/fast", effort: "high" }], then: "next", goBack: false, goOn: true, paid: { key: "skip" } };
const cfg = /** @type {any} */ ({ upstreams: [up("a"), up("b"), { id: "key", type: "anthropic", baseUrl: "https://example.invalid" }],
  routes: [{ match: "a/*", upstream: "a" }, { match: "b/*", upstream: "b" }, { match: "key/*", upstream: "key" }], sessions: { fallbackOrder: order, fallbackPresets: [night] } });
/** @param {any} preset */
const withPresets = (...preset) => ({ ...cfg, sessions: { ...cfg.sessions, fallbackPresets: preset } });

test("a chat on a preset reads that order in the default one's place; an id not here reads the default", () => {
  assert.equal(onPreset(cfg, "night").sessions.fallbackOrder, night);
  assert.equal(onPreset(cfg, "night"), onPreset(cfg, "night"), "one reading for the same settings");
  assert.equal(onPreset(cfg, null), cfg);
  assert.equal(onPreset(cfg, "deleted"), cfg);
  assert.deepEqual(["night", null].map((fallbackPreset) => goesOnAfterCut(cfg, { model: { fallbackOrder: true, fallbackPreset } })), [true, false]);
  assert.deepEqual(orderOf(cfg, "a/gpt")?.order, ["a", "b"]);
  assert.deepEqual(orderOf(cfg, "b/gpt", "night")?.order, ["b"]);
});

test("a preset is checked as the order is, under an id and a name of its own", () => {
  assert.deepEqual(fallbackOrderErrors(cfg), []);
  const said = (/** @type {any[]} */ ...p) => fallbackOrderErrors(withPresets(...p)).join("\n");
  assert.match(said({ ...night, rows: [{ upstream: "gone", model: null }] }), /fallbackPresets\[0\]\.rows\[0\]: name a connection that exists/);
  assert.match(said(night, { ...night, id: "other" }), /another preset has the name "Night"/);
  assert.match(said({ ...night, id: "Not an id" }), /\.id is lower-case/);
  assert.match(said({ ...night, name: " " }), /\.name is 1 to 40/);
  assert.match(said({ ...night, name: "default" }), /Default is the order every chat uses/);
});

test("a preset new, or one that lets chats do more, asks for a press; a name, a row out or one deleted asks none", () => {
  assert.equal(orderWidens(withPresets(), cfg), true);
  assert.equal(orderWidens(cfg, withPresets()), false);
  assert.equal(orderWidens(cfg, withPresets({ ...night, name: "Late" })), false);
  assert.equal(orderWidens(cfg, withPresets({ ...night, rows: night.rows.slice(1) })), false);
  assert.equal(orderWidens(cfg, withPresets({ ...night, paid: {} })), true, "paid use asked about where it was skipped");
  assert.equal(orderWidens(cfg, withPresets(night, { ...order, id: "empty", name: "Empty", rows: [] })), false);
});

test("a connection in a preset alone is one the person may approve paid use of, unless every order that lists it skips it", () => {
  assert.equal(inFallbackOrder(cfg, "key"), true);
  assert.match(String(paidUseShut(cfg, "key")), /skips paid use/);
  assert.equal(paidUseShut(withPresets(night, { ...night, id: "day", name: "Day", paid: {} }), "key"), null);
  assert.deepEqual(withoutUpstreams(cfg, new Set(["key"])).sessions.fallbackPresets[0], { ...night, rows: night.rows.slice(0, 1), paid: {} }, "a connection removed leaves the presets too");
});

test("a chat on a preset falls back by it, at its own effort, and goes on with another preset picked meanwhile", async () => {
  const root = mkdtempSync(join(tmpdir(), "fallback-presets-"));
  const ups = await Promise.all([0, 1, 2].map(() => fakeUpstream(() => undefined)));
  const row = (/** @type {string} */ id) => ({ upstream: id, model: `m-${id}` });
  const preset = (/** @type {string} */ id, /** @type {string} */ to) => ({ id, name: id, rows: [row(to)], then: "next", goBack: true, goOn: false, paid: {} });
  const shim = await startApp({ configure(/** @type {any} */ c) {
    c.upstreams = ups.map((u, i) => ({ id: "u" + i, name: "u" + i, type: "anthropic", baseUrl: u.url, apiKey: "s", enabled: true }));
    c.routes = ups.map((_, i) => ({ match: `m-u${i}`, upstream: "u" + i, upstreamModel: `m-u${i}` }));
    c.agentLoop.roots = [root];
    c.sessions.fallbackOrder = { rows: [], then: "next", goBack: true, goOn: false, paid: {} };
  } });
  const read = async (/** @type {string} */ path, o = /** @type {any} */ (undefined)) => {
    const r = await shim.api(path, o);
    const body = await r.json();
    assert.equal(r.status, 200, JSON.stringify(body));
    return body;
  };
  try {
    const save = (/** @type {any} */ was, /** @type {any} */ presets) => shim.api("/api/fallback-order", { method: "PUT", body: { was, presets } });
    const two = [preset("one", "u1"), preset("two", "u2")];
    const saved = await (await save([], two)).json();
    assert.deepEqual([saved.presets, saved.presetRows.one.map((/** @type {any} */ r) => [r.upstream, r.reason])], [two, [["u1", null]]]);
    assert.equal((await save([], [])).status, 409, "written over what was read alone");
    assert.equal((await save(two, [{ ...two[0], rows: [row("nowhere")] }])).status, 400);

    const { id } = await read("/api/sessions", { method: "POST", body: { cwd: root, model: "m-u0", settings: { model: { fallbackOrder: true, fallbackPreset: "one", effort: "high" } } } });
    assert.deepEqual((await read("/api/fallback-order/chats")).presets, { one: 1 });
    shim.app.health.noteWall("u0", { kind: "out", models: ["m-u0"], resets: Date.now() + 3_600_000 });
    const next = async () => (await read(`/api/sessions/${id}/fallback`)).row?.model;
    assert.equal(await next(), "m-u1");
    const turn = async () => (await shim.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content: "go", stream: false } })).text();
    await turn();
    const settings = () => shim.app.memory.archive?.chainSettings(id).model;
    assert.deepEqual([settings().name, settings().fallbackPreset], ["m-u1", "one"], "on the fallback, still on its preset");

    await read(`/api/sessions/${id}/settings`, { method: "PATCH", body: { patch: { model: { fallbackPreset: "two" } } } });
    const { fallback } = shim.app.memory.archive?.getChain(id).meta;
    assert.deepEqual([fallback.from.name, fallback.from.fallbackPreset], ["m-u0", "two"], "what it goes back to stays, on the preset picked now");
    assert.equal(await next(), "m-u2");
    const child = shim.app.sessions.create({ cwd: root, model: "m-u0", thread: id, order: true });
    assert.equal(shim.app.memory.archive?.chainSettings(child.id).model.fallbackPreset, "two", "a chat made from it takes its preset");

    await save(two, [two[0]]);
    assert.equal((await read(`/api/sessions/${id}/fallback`))?.row ?? null, null, "a preset deleted leaves its chats on the default order, here an empty one");
  } finally {
    await shim.stop();
    await Promise.all(ups.map((u) => u.close?.()));
    await removeDirs(root);
  }
});
