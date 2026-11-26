// @ts-check
// "New chats start on" (x81a) is the data folder's `ui.newChatModel`, so every device, the app and the command line start
// new chats on one model: the page reads it from the configuration, writes it there and lets this browser's own choice
// go; a write the server refuses leaves both as they were; and a browser's own choice from before the data folder held
// one is carried there once, or let go where the data folder holds one already.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

const g = /** @type {any} */ (globalThis);
const had = { fetch: g.fetch, localStorage: g.localStorage };
/** What the page asked of the server. @type {{ path: string, method: string, body: any }[]} */
const asked = [];
/** The status the server answers a write with. */
let answer = 200;
/** @type {Map<string, string>} */
const kept = new Map();
/** @type {typeof import("../src/ui/harness/state.js")} */
let mod;
const KEY = "filament.harness.newChatModel";

before(async () => {
  g.localStorage = { getItem: (/** @type {string} */ k) => kept.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => void kept.set(k, String(v)), removeItem: (/** @type {string} */ k) => void kept.delete(k) };
  g.fetch = async (/** @type {string} */ path, /** @type {any} */ init) => {
    asked.push({ path, method: String(init?.method || "GET"), body: init?.body ? JSON.parse(init.body) : null });
    return { ok: answer < 400, status: answer, statusText: "refused", json: async () => (answer < 400 ? { ok: true } : { error: "a view-only device writes no setting" }) };
  };
  mod = await import("../src/ui/harness/state.js");
});
after(() => {
  g.fetch = had.fetch;
  if (had.localStorage === undefined) delete g.localStorage;
  else g.localStorage = had.localStorage;
});
beforeEach(() => {
  asked.length = 0;
  answer = 200;
  kept.clear();
  mod.state.config = {};
});

// (fails before: yes — the choice was this browser's alone: no other device, no agent and no command line could set it)
test("chosen: kept for the data folder, read from the configuration first, and this browser's own let go", async () => {
  kept.set(KEY, "own/model");
  assert.equal(mod.newChatModelPref(), "own/model", "a browser's own counts while the data folder holds none");
  const r = await mod.setNewChatModelPref("a/opus");
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(asked, [{ path: "/api/config/fields", method: "PATCH", body: { set: { "ui.newChatModel": "a/opus" } } }]);
  assert.equal(mod.state.config.ui.newChatModel, "a/opus");
  assert.equal(kept.get(KEY), "", "this browser's own is let go");
  assert.equal(mod.newChatModelPref(), "a/opus");
  mod.state.config = { ui: { newChatModel: "b/sonnet" } };
  assert.equal(mod.newChatModelPref(), "b/sonnet", "the configuration as the page reads it again (another device, the command line)");
  await mod.setNewChatModelPref("");
  assert.equal(asked.at(-1)?.body?.set?.["ui.newChatModel"], "", "the one used last again");
  assert.equal(mod.newChatModelPref(), "");
});

test("a write the server refuses: said back, and the configuration's copy and this browser's own as they were", async () => {
  mod.state.config = { ui: { newChatModel: "a/opus" } };
  kept.set(KEY, "own/model");
  answer = 403;
  const r = await mod.setNewChatModelPref("c/haiku");
  assert.deepEqual(r, { ok: false, error: "a view-only device writes no setting" });
  assert.equal(mod.state.config.ui.newChatModel, "a/opus");
  assert.equal(kept.get(KEY), "own/model");
});

test("a browser's own choice is carried to the data folder once; one the data folder holds already wins", async () => {
  kept.set(KEY, "own/model");
  await mod.carryNewChatModel();
  assert.deepEqual(asked.map((a) => a.body?.set), [{ "ui.newChatModel": "own/model" }]);
  assert.equal(kept.get(KEY), "");
  asked.length = 0;
  await mod.carryNewChatModel();
  assert.equal(asked.length, 0, "nothing more to carry");
  kept.set(KEY, "stale/model");
  mod.state.config = { ui: { newChatModel: "a/opus" } };
  await mod.carryNewChatModel();
  assert.equal(asked.length, 0, "nothing written over the data folder's");
  assert.equal(kept.get(KEY), "", "and this browser's own let go");
  assert.equal(mod.newChatModelPref(), "a/opus");
});
