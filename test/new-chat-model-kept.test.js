// @ts-check
// "New chats start on" (x81a) is the data folder's `ui.newChatModel`, so every device, the app and the command line start
// new chats on one model: the page reads it from the configuration, writes it there and lets this browser's own choice
// go; a write the server refuses leaves both as they were; a browser's own choice from before the data folder held one
// counts for that browser alone until the data folder names one; and one that names a mode is a press.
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

// (fails before: yes — the page wrote a browser's own choice to the data folder wherever it named none, undoing a newer
// "the one used last" another device had chosen, which the data folder cannot tell from none chosen; x81a's second read)
test("a browser's own choice counts for that browser alone, is never written for every device, and goes once the data folder names one", () => {
  kept.set(KEY, "own/model");
  mod.state.config = { ui: { newChatModel: "" } };
  mod.letGoOwnNewChatModel();
  assert.equal(asked.length, 0, "nothing written: another device may have chosen the one used last");
  assert.equal(kept.get(KEY), "own/model");
  assert.equal(mod.newChatModelPref(), "own/model", "it still counts in this browser");
  mod.state.config = { ui: { newChatModel: "a/opus" } };
  mod.letGoOwnNewChatModel();
  assert.equal(asked.length, 0);
  assert.equal(kept.get(KEY), "", "the data folder's wins, and this browser's own is let go");
  assert.equal(mod.newChatModelPref(), "a/opus");
});

// (fails before: yes — a model new chats start on that names a mode was no press, so an agent could set one the page
// then sent with the app's press; x81a's second read)
test("the model new chats start on naming a coding agent's mode is weighed as your defaults' model is", async () => {
  const { configAsksLess } = await import("../src/services/session-settings.js");
  const at = (/** @type {string} */ m) => ({ ui: { newChatModel: m } });
  assert.equal(configAsksLess(at(""), at("claude-code/opus@bypassPermissions")), true, "a mode named is a press");
  assert.equal(configAsksLess(at("claude-code/opus@bypassPermissions"), at("claude-code/opus@bypassPermissions")), false, "the same one again is not");
  assert.equal(configAsksLess(at(""), at("a/opus")), false, "a plain model is no press");
  assert.equal(configAsksLess(at("claude-code/opus@bypassPermissions"), at("")), false, "the one used last again is no press");
});
