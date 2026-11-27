// @ts-check
// A new chat's effort follows your defaults until one is picked in it, as its mode follows New chats start in (x84):
// the composer's chip showed this browser's last pick, and the first send carried it always, so `filament set
// model.effort high --defaults` and the welcome tour's "How hard it thinks" never reached a new chat. Now the chip shows
// your defaults' `model.effort` with a note saying whose it is, an untouched chat's first send carries no effort (the
// server's layers decide, now and after they change), and one picked in the chat goes, Auto as an explicit null.
import { test, describe, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { sessionStartBody } from "../src/ui/harness/session-start.js";

const g = /** @type {any} */ (globalThis);
const hadStorage = g.localStorage;
/** @type {Map<string, string>} */
const kept = new Map();
g.localStorage = { getItem: (/** @type {string} */ k) => kept.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => void kept.set(k, String(v)), removeItem: (/** @type {string} */ k) => void kept.delete(k) };
const doc = stubDocument();
if (typeof g.window.setTimeout !== "function") g.window.setTimeout = () => 0;
const { createComposer } = await import("../src/ui/harness/composer/composer.js");
const { h } = await import("../src/ui/lib/dom.js");

after(() => {
  doc.restore();
  if (hadStorage === undefined) delete g.localStorage;
  else g.localStorage = hadStorage;
});
beforeEach(() => {
  doc.document.body.replaceChildren();
  kept.clear();
});

const FAMILIES = [{ id: "a/opus", upstream: "a", effort: { levels: ["low", "medium", "high", "max"], via: "setting" }, members: [{ id: "a/opus" }] }];

/**
 * The composer on the stub page with an unborn chat, its defaults' effort `defaults.effort`, on a model that takes one.
 * @param {{ effort: string | null }} defaults
 */
const box = (defaults) => {
  const host = /** @type {any} */ (h("div"));
  doc.document.body.append(host);
  /** @type {any} */
  const chat = { id: "new-1", turns: [] };
  const c = createComposer(host, { onSend: () => true, onStop: () => {}, getChat: () => chat, newChatEffort: () => defaults.effort });
  c.setFamilies(FAMILIES);
  c.setModel("a/opus");
  c.setSessionView(null, false);
  const chip = host.querySelector(".tune-chip");
  /** The chip's level, its title, and what the first send would carry. */
  const now = () => ({ label: chip.querySelector(".tune-label").textContent, title: chip.title, value: c.effortValue(), body: sessionStartBody(chat, "C:\\x", "a/opus", "", "", c.effortValue(), c.heldSettings()) });
  return { c, chat, now };
};

describe("a new chat's effort (x84)", () => {
  // (fails before: yes — the chip showed this browser's last pick, Low here, and every first send carried it)
  test("defaults' model.effort high: an untouched new chat's chip says High from your defaults, and its first send carries no model.effort", () => {
    kept.set("harness.lastEffort", "low");
    const b = box({ effort: "high" });
    const n = b.now();
    assert.equal(n.label, "High");
    assert.match(n.title, /\(from your defaults until you change it\)/);
    assert.equal(n.value, "high");
    assert.equal(n.body.settings?.model?.effort, undefined, JSON.stringify(n.body));
    assert.equal(b.chat.effortTouched, undefined);
  });

  test("an effort picked in the chat is sent and kept when your defaults change; Auto picked is an explicit null over your defaults'", () => {
    const defaults = { effort: /** @type {string | null} */ ("high") };
    const b = box(defaults);
    assert.equal(b.c.tune("effort", "low"), true);
    let n = b.now();
    assert.deepEqual([n.label, b.chat.effortTouched, n.body.settings?.model?.effort], ["Low", true, "low"]);
    assert.match(n.title, /\(the new chat\)/);
    // Your defaults change after the pick: the chat keeps its own.
    defaults.effort = "max";
    b.c.newChatDefaultsRead();
    assert.equal(b.now().label, "Low");
    b.c.tune("effort", null);
    n = b.now();
    assert.equal(n.body.settings?.model?.effort, null, "Auto, picked, overrules your defaults' level");
    assert.equal("effort" in (n.body.settings?.model || {}), true);
  });

  test("your defaults read anew reach an untouched chat's chip; with none, the chip stands on the model's own and says nothing of defaults", () => {
    const defaults = { effort: /** @type {string | null} */ (null) };
    const b = box(defaults);
    let n = b.now();
    assert.equal(n.value, "", "Auto: the model's own");
    assert.doesNotMatch(n.title, /from your defaults/);
    assert.equal("settings" in n.body, false, JSON.stringify(n.body));
    defaults.effort = "medium";
    b.c.newChatDefaultsRead();
    n = b.now();
    assert.equal(n.label, "Medium");
    assert.match(n.title, /from your defaults/);
    assert.equal("settings" in n.body, false, "still untouched: the server's layers decide");
  });

  // (fails before: yes — the second read of x84: defaults' Max on a model that tops at High said "from your defaults"
  // over High, and a model whose ids spell the level said it too, though its level is its id's)
  test("the note says the level shown where it is not your defaults'; a model whose ids spell the level says nothing of them, and its create neutralizes the effort", () => {
    const capped = box({ effort: "max" });
    capped.c.setFamilies([{ id: "a/opus", upstream: "a", effort: { levels: ["low", "medium", "high"], via: "setting" }, members: [{ id: "a/opus" }] }]);
    capped.c.setModel("a/opus");
    capped.c.setSessionView(null, false);
    assert.match(capped.now().title, /\(your defaults say Max: High on this model until you change it\)/);
    assert.equal(capped.c.effortInName(), false);
    const named = box({ effort: "high" });
    named.c.setFamilies([{ id: "c/opus", upstream: "c", kind: "variants", effort: { levels: ["low", "high"], via: "name", plain: false }, members: [{ id: "c/opus-low", effort: "low" }, { id: "c/opus-high", effort: "high" }] }]);
    named.c.setModel("c/opus-low");
    named.c.setSessionView(null, false);
    assert.doesNotMatch(named.now().title, /defaults/);
    assert.equal(named.c.effortInName(), true, "app.js says such a chat's effort (effortSaid): none, as null");
    assert.deepEqual(sessionStartBody({ effortTouched: true }, "C:\\x", "c/opus-low", "", "", named.c.effortValue()).settings, { model: { effort: null } });
  });

  test("sessionStartBody: model.effort only where the chat's effort was picked, never over the board's own", () => {
    assert.equal("settings" in sessionStartBody({}, "C:\\x", "a/m", "", "", "high"), false);
    assert.deepEqual(sessionStartBody({ effortTouched: true }, "C:\\x", "a/m", "", "", "high").settings, { model: { effort: "high" } });
    assert.deepEqual(sessionStartBody({ effortTouched: true }, "C:\\x", "a/m", "", "", "").settings, { model: { effort: null } });
    assert.deepEqual(sessionStartBody({ effortTouched: true, held: { "model.effort": "max" } }, "C:\\x", "a/m", "", "", "low").settings, { model: { effort: "max" } });
  });
});
