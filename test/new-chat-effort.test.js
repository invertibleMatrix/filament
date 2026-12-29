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
const { state } = await import("../src/ui/harness/state.js");
/** The page's copy of the configuration, its Fallback order of these logins. @param {string[]} ids */
const ordered = (...ids) => { /** @type {any} */ (state).config = { sessions: { fallbackOrder: { rows: ids.map((upstream) => ({ upstream, model: null })) } } }; };

after(() => {
  doc.restore();
  if (hadStorage === undefined) delete g.localStorage;
  else g.localStorage = hadStorage;
});
beforeEach(() => {
  doc.document.body.replaceChildren();
  kept.clear();
  ordered("a", "b");
});

const FAMILIES = [{ id: "a/opus", upstream: "a", effort: { levels: ["low", "medium", "high", "max"], via: "setting" }, members: [{ id: "a/opus" }] }];

/**
 * The composer on the stub page with an unborn chat, its defaults' effort `defaults.effort`, on a model that takes one.
 * @param {{ effort: string | null, codexSpeed?: string }} defaults
 */
const box = (defaults) => {
  const host = /** @type {any} */ (h("div"));
  doc.document.body.append(host);
  /** @type {any} */
  const chat = { id: "new-1", turns: [] };
  const c = createComposer(host, { onSend: () => true, onStop: () => {}, getChat: () => chat, newChatEffort: () => defaults.effort, newChatCodexSpeed: () => defaults.codexSpeed });
  c.setFamilies(FAMILIES);
  c.setModel("a/opus");
  c.setSessionView(null, false);
  const chip = host.querySelector(".tune-chip");
  /** The chip's level, its title, and what the first send would carry. */
  const now = () => ({ label: chip.querySelector(".tune-label").textContent, title: chip.title, value: c.effortValue(), body: sessionStartBody(chat, "C:\\x", "a/opus", "", "", c.effortValue(), c.heldSettings()) });
  return { c, chat, now };
};

// (fails before: yes — the owner's of 12-19, one Fallback order for every chat: a new chat started on one account
// alone, and a model picked ended Automatic)
const settledOrder = () => new Promise(done => setImmediate(done));
const listedOrder = (/** @type {string} */ url) => {
  if (url.endsWith("/models?all=1")) return { models: [{ id: "a/opus", upstream: "a" }, { id: "b/opus", upstream: "b" }] };
  if (url.endsWith("/fallback-order")) return { order: { rows: ["a", "b"].map(upstream => ({ upstream, model: null })) } };
  return null;
};

test("a new chat starts on the Fallback order, keeps it through a model pick, and can run on one account alone", async (t) => {
  const element = g.HTMLElement;
  const fetch = g.fetch;
  g.fetch = async url => ({ ok: true, status: 200, json: async () => listedOrder(url) || ({ chosen: { upstream: "a" }, rows: [{ upstream: "a", billing: "plan" }] }) });
  t.after(() => { g.fetch = fetch; });
  g.HTMLElement = doc.document.body.constructor;
  t.after(() => { if (element === undefined) delete g.HTMLElement; else g.HTMLElement = element; });
  const b = box({ effort: "high" });
  const page = /** @type {any} */ (doc.document.body);
  b.c.setFamilies([{ ...FAMILIES[0], codingAgent: true }]);
  const row = { upstream: "a", agent: "claude-code", agentName: "Claude Code", label: "Home", added: true, account: null };
  const priority = { policy: { order: ["a", "b"] }, askHandoff: false };
  b.c.setAccounts(/** @type {any} */ ([{ ...row, priority }, { ...row, upstream: "b", label: "Office", priority }]));
  assert.equal(b.now().body.settings, undefined, "untouched: the server puts it on the order");
  b.c.openModel();
  const pick = page.querySelector(".mp-account");
  assert.ok(pick);
  assert.match(pick.textContent, /Fallback order/);
  pick.dispatch("click");
  await settledOrder();
  const menu = page.querySelector(".fb-pinmenu");
  assert.match(menu.textContent, /Home → Office/);
  menu.querySelector(".fb-pin").dispatch("click");
  await settledOrder();
  assert.deepEqual(b.now().body.settings?.model, { fallbackOrder: true });
  b.chat.meta = "orchestrator";
  b.chat.metaPinsModel = true;
  assert.equal(b.now().body.model, "", "an orchestrator's chat keeps its card's list");
  delete b.chat.meta;
  delete b.chat.metaPinsModel;
  b.c.openModel();
  page.querySelector(".mp-row").dispatch("click");
  assert.deepEqual(b.now().body.settings?.model, { fallbackOrder: true }, "a model picked keeps the order");
  b.c.openModel();
  page.querySelector(".mp-account").dispatch("click");
  await settledOrder();
  const buttons = page.querySelectorAll(".fb-pin");
  buttons.find((/** @type {any} */ button) => button.textContent.startsWith("Only Claude Code · Home")).dispatch("click");
  await new Promise((done) => setImmediate(done));
  assert.deepEqual(b.now().body.settings?.model, { fallbackOrder: false });
  b.c.openModel();
  page.querySelector(".mp-row").dispatch("click");
  assert.deepEqual(b.now().body.settings?.model, { fallbackOrder: false }, "and one account alone likewise");
  b.chat.runOn = "other";
  b.c.openModel();
  assert.equal(page.querySelector(".mp-account"), null);
});

// (fails before: yes — the owner's of 12-29: only a model on the order's first login kept the order, as any other's was run there)
test("a model picked on any login keeps the Fallback order: the chat runs on the login picked", async (t) => {
  const element = g.HTMLElement;
  const fetch = g.fetch;
  g.fetch = async url => ({ ok: true, status: 200, json: async () => listedOrder(url) || ({ chosen: { upstream: "a" }, rows: [{ upstream: "a", billing: "plan" }] }) });
  g.HTMLElement = doc.document.body.constructor;
  t.after(() => { g.fetch = fetch; if (element === undefined) delete g.HTMLElement; else g.HTMLElement = element; });
  const families = ["a", "b"].flatMap((upstream) => ["opus", "sonnet"].map((m) => ({ ...FAMILIES[0], id: `${upstream}/${m}`, upstream, codingAgent: true, members: [{ id: `${upstream}/${m}` }] })));
  const priority = { policy: { order: ["a", "b"] }, askHandoff: false };
  const accounts = /** @type {any} */ (["a", "b"].map((upstream) => ({ upstream, agent: "claude-code", agentName: "Claude Code", label: upstream === "a" ? "Home" : "Office", added: true, account: null, priority })));
  const page = /** @type {any} */ (doc.document.body);
  /** @param {any} chat @param {any} [view] */
  const made = (chat, view = null) => {
    page.replaceChildren();
    const host = /** @type {any} */ (h("div"));
    page.append(host);
    const said = /** @type {any} */ ({ toasts: [], writes: [] });
    const c = createComposer(host, { onSend: () => true, onStop: () => {}, getChat: () => chat, newChatEffort: () => null,
      onToast: (/** @type {string} */ x) => said.toasts.push(x), onSettingsWrite: async (/** @type {any} */ x) => { said.writes.push(x); return true; } });
    c.setFamilies(families);
    c.setAccounts(accounts);
    c.setModel("a/opus");
    c.setSessionView(view && { settings: view }, !!view);
    const pick = (/** @type {string} */ id) => c.pickFamilyById(id);
    return { c, said, pick, held: () => sessionStartBody(chat, "C:\\x", c.modelName(), "", "", c.effortValue(), c.heldSettings()).settings?.model };
  };

  const fresh = made({ id: "new-1", turns: [] });
  for (const id of ["a/sonnet", "b/sonnet"]) {
    fresh.pick(id);
    assert.deepEqual([fresh.c.modelName(), fresh.held()?.fallbackOrder], [id, undefined]);
  }

  const view = (/** @type {boolean} */ fallbackOrder) => ({ effective: { model: { name: "a/opus", fallbackOrder } }, orderAgent: fallbackOrder ? "claude-code" : null, layers: { session: {} }, sources: {} });
  const started = made({ id: "c1", chainId: "c1", turns: [] }, view(true));
  started.pick("b/sonnet");
  assert.deepEqual(started.said.writes.map((/** @type {any} */ w) => [w.patch.model.name, "fallbackOrder" in w.patch.model, w.unset]), [["b/sonnet", false, undefined]]);
  await settledOrder();
  assert.deepEqual([...fresh.said.toasts, ...started.said.toasts], []);
});

// (fails before: yes — the owner's of 12-30: a chat at Extra high put on its other login alone went on at Auto)
test("a chat put on one row alone keeps its effort, speed and window, but for what the row names", async (t) => {
  const element = g.HTMLElement;
  const fetch = g.fetch;
  const rows = [{ upstream: "a", model: null }, { upstream: "b", model: null }, { upstream: "c", model: "c/gpt" }, { upstream: "d", model: "d/gpt", effort: "low", window: 1_000_000 }, { upstream: "e", model: "e/gpt", effort: "model" }];
  g.fetch = async url => ({ ok: true, status: 200, json: async () => url.endsWith("/fallback-order") ? { order: { rows } } : url.endsWith("/models?all=1") ? { models: [] } : { chosen: { upstream: "a" }, rows: [] } });
  g.HTMLElement = doc.document.body.constructor;
  t.after(() => { g.fetch = fetch; if (element === undefined) delete g.HTMLElement; else g.HTMLElement = element; });
  const levels = ["low", "medium", "high", "xhigh", "max"];
  const fam = (/** @type {string} */ id, /** @type {any} */ more = {}) => ({ id, upstream: id[0], kind: "model", codingAgent: "ab".includes(id[0]), effort: { levels, via: "setting" }, window: { options: [200_000, 1_000_000], standard: 200_000, via: "setting" }, members: [{ id }], ...more });
  const families = [fam("a/opus"), fam("b/opus"), fam("c/gpt", { effort: { levels: ["low", "high"], via: "setting" } }), fam("d/gpt"), fam("e/gpt")];
  const priority = { policy: { order: ["a", "b"] }, askHandoff: false };
  const page = /** @type {any} */ (doc.document.body);
  /** What pressing "Only <said>" writes. @param {any} chat @param {string} said @param {any} [view] */
  const only = async (chat, said, view = null) => {
    page.replaceChildren();
    const host = /** @type {any} */ (h("div"));
    page.append(host);
    /** @type {any[]} */
    const writes = [];
    const c = createComposer(host, { onSend: () => true, onStop: () => {}, getChat: () => chat, newChatEffort: () => "xhigh", onSettingsWrite: async (/** @type {any} */ x) => { writes.push(x); return true; } });
    c.setFamilies(families);
    c.setModels(families.map((f) => ({ id: f.id, upstream: f.upstream, upstreamModel: f.id.slice(2), codingAgent: f.codingAgent })));
    c.setAccounts(/** @type {any} */ (["a", "b"].map((upstream) => ({ upstream, agent: "claude-code", agentName: "Claude Code", label: upstream === "a" ? "Home" : "Office", added: true, account: null, priority }))));
    c.setModel("a/opus");
    c.setSessionView(view && { settings: view }, !!view);
    c.openModel();
    page.querySelector(".mp-account").dispatch("click");
    for (let i = 0; i < 4; i++) await settledOrder();
    const pins = page.querySelectorAll(".fb-pin");
    const pin = pins.find((/** @type {any} */ b) => b.textContent.includes(`Only ${said}`));
    assert.ok(pin, pins.map((/** @type {any} */ b) => b.textContent).join(" | "));
    pin.dispatch("click");
    await settledOrder();
    await settledOrder();
    return { write: writes[0]?.patch.model, body: () => sessionStartBody(chat, "C:\\x", c.modelName(), "", "", c.effortValue(), c.heldSettings()), c };
  };
  const started = (/** @type {string} */ said) => only({ id: "c1", chainId: "c1", turns: [] }, said, { effective: { model: { name: "a/opus", effort: "xhigh", window: 1_000_000, fallbackOrder: true } }, orderAgent: "claude-code", layers: { session: {} }, sources: {} });
  assert.deepEqual((await started("Claude Code · Office")).write, { fallbackOrder: false, name: "b/opus" }, "the same model: nothing else moves");
  assert.deepEqual((await started("c")).write, { fallbackOrder: false, name: "c/gpt", effort: "high" }, "the nearest level that model takes");
  assert.deepEqual((await started("d")).write, { fallbackOrder: false, name: "d/gpt", effort: "low" }, "the row's own, over the chat's");
  assert.deepEqual((await started("e")).write, { fallbackOrder: false, name: "e/gpt", effort: null }, "Auto where the row says so");
  const held = (/** @type {any} */ x) => ({ model: x.body().model, ...x.body().settings.model });
  assert.deepEqual(held(await only({ id: "new-1", turns: [] }, "Claude Code · Office")), { model: "b/opus", fallbackOrder: false }, "a new one goes on following your defaults");
  const wide = await only({ id: "new-2", turns: [] }, "d");
  assert.deepEqual(held(wide), { model: "d/gpt", fallbackOrder: false, effort: "low", window: 1_000_000 });
  wide.c.pickFamilyById("c/gpt");
  assert.equal(held(wide).window, undefined, "a model picked after it drops the row's window");
});

// (the owner's of 12-30: presets, picked in the composer)
test("a preset picked in the composer is the chat's, a new one's too; one row alone takes it off", async (t) => {
  const element = g.HTMLElement;
  const fetch = g.fetch;
  const rule = { then: "next", goBack: true, goOn: true, paid: {} };
  const night = { id: "night", name: "Night", rows: [{ upstream: "b", model: null }], ...rule };
  const order = { rows: [{ upstream: "a", model: null }], ...rule };
  /** @type {any[]} */
  const asked = [];
  g.fetch = async (/** @type {string} */ url, /** @type {any} */ o) => {
    if (url.endsWith("/preview")) asked.push(JSON.parse(o.body));
    return { ok: true, status: 200, json: async () => url.endsWith("/fallback-order") ? { order, rows: order.rows, presets: [night], presetRows: { night: night.rows } } : { chosen: { upstream: "b" }, rows: [{ upstream: "b", billing: "plan" }] } };
  };
  g.HTMLElement = doc.document.body.constructor;
  t.after(() => { g.fetch = fetch; if (element === undefined) delete g.HTMLElement; else g.HTMLElement = element; });
  /** @type {any} */ (state).config = { sessions: { fallbackOrder: order, fallbackPresets: [night] } };
  const page = /** @type {any} */ (doc.document.body);
  const made = (/** @type {any} */ chat, /** @type {any} */ view = null) => {
    page.replaceChildren();
    const host = /** @type {any} */ (h("div"));
    page.append(host);
    /** @type {any[]} */
    const writes = [];
    const c = createComposer(host, { onSend: () => true, onStop: () => {}, getChat: () => chat, newChatEffort: () => null, onSettingsWrite: async (/** @type {any} */ x) => { writes.push(x); return true; } });
    c.setFamilies(["a", "b"].map((id) => ({ ...FAMILIES[0], id: `${id}/opus`, upstream: id, codingAgent: true, members: [{ id: `${id}/opus` }] })));
    c.setModels(["a", "b"].map((id) => ({ id: `${id}/opus`, upstream: id, upstreamModel: "opus" })));
    c.setAccounts(/** @type {any} */ (["a", "b"].map((id) => ({ upstream: id, agent: "claude-code", agentName: "Claude Code", label: id === "a" ? "Home" : "Office", added: true, account: null, priority: { policy: { order: ["a"] }, askHandoff: false } }))));
    c.setModel("a/opus");
    c.setSessionView(view && { settings: view }, !!view);
    const pick = async (/** @type {string} */ said) => {
      if (!page.querySelector(".mp-account")) c.openModel();
      page.querySelector(".mp-account").dispatch("click");
      for (let i = 0; i < 4; i++) await settledOrder();
      page.querySelectorAll(".fb-pin").find((/** @type {any} */ b) => b.textContent.includes(said)).dispatch("click");
      for (let i = 0; i < 4; i++) await settledOrder();
    };
    return { c, writes, pick, held: () => sessionStartBody(chat, "C:\\x", c.modelName(), "", "", c.effortValue(), c.heldSettings()).settings?.model };
  };
  const fresh = made({ id: "new-1", turns: [] });
  await fresh.pick("Night");
  assert.deepEqual(fresh.held(), { fallbackOrder: true, fallbackPreset: "night" });
  assert.equal(asked.at(-1).preset, "night", "it was weighed by the preset's own order");
  fresh.c.openModel();
  assert.match(page.querySelector(".mp-account").textContent, /^Night/, "the button names it");
  await fresh.pick("Default order");
  assert.deepEqual(fresh.held(), { fallbackOrder: true });
  const view = (/** @type {any} */ more) => ({ effective: { model: { name: "a/opus", fallbackOrder: true, ...more } }, orderAgent: "claude-code", layers: { session: {} }, sources: {} });
  const writes = async (/** @type {any} */ more, /** @type {string} */ said) => { const s = made({ id: "c1", chainId: "c1", turns: [] }, view(more)); await s.pick(said); return s.writes; };
  assert.deepEqual(await writes({}, "Night"), [{ patch: { model: { fallbackOrder: true, fallbackPreset: "night" } } }]);
  assert.deepEqual(await writes({ fallbackPreset: "night" }, "Default order"), [{ patch: { model: { fallbackOrder: true } }, unset: ["model.fallbackPreset"] }]);
  assert.equal(asked.at(-1).preset, null, "weighed by the default order, not by the preset the chat is still on");
  assert.deepEqual(await writes({ fallbackPreset: "night" }, "Only Claude Code · Office"), [{ patch: { model: { fallbackOrder: false, name: "b/opus" } }, unset: ["model.accountRecovery", "model.fallbackPreset"] }]);
});

// (fails before: yes — the owner's of 12-29: every new chat said it used the order, and was marked so, with none made)
test("a new chat says it uses the Fallback order only where there is one", (t) => {
  const element = g.HTMLElement;
  const fetch = g.fetch;
  const page = /** @type {any} */ (doc.document.body);
  g.HTMLElement = page.constructor;
  g.fetch = async url => ({ ok: true, status: 200, json: async () => listedOrder(url) || ({ chosen: null, rows: [] }) });
  t.after(() => { g.fetch = fetch; if (element === undefined) delete g.HTMLElement; else g.HTMLElement = element; });
  for (const rows of [[], ["a"]]) {
    ordered(...rows);
    page.replaceChildren();
    const b = box({ effort: "high" });
    b.c.setFamilies([{ ...FAMILIES[0], codingAgent: true }]);
    b.c.setAccounts(/** @type {any} */ ([{ upstream: "a", agent: "claude-code", agentName: "Claude Code", label: "Home", added: true, account: null,
      priority: { policy: rows.length ? { order: rows } : null, askHandoff: false } }]));
    b.c.openModel();
    assert.equal(page.querySelector(".mp-account-name").textContent, rows.length ? "Fallback order" : "Only Home");
  }
});

test("an exhausted order can be saved for later, but a stale preview cannot change the chat", async (t) => {
  const element = g.HTMLElement;
  const fetch = g.fetch;
  const page = /** @type {any} */ (doc.document.body);
  g.HTMLElement = page.constructor;
  t.after(() => { g.fetch = fetch; if (element === undefined) delete g.HTMLElement; else g.HTMLElement = element; });
  let stale = true;
  let checks = 0;
  g.fetch = async url => {
    if (listedOrder(url)) return { ok: true, status: 200, json: async () => listedOrder(url) };
    checks++;
    return { ok: true, status: 200, json: async () => stale
      ? { rows: [], error: "The account settings changed." }
      : { rows: [{ upstream: "a", reason: "Plan exhausted" }], chosen: null } };
  };
  const b = box({ effort: "high" });
  b.c.setFamilies([{ ...FAMILIES[0], codingAgent: true }]);
  b.c.setAccounts(/** @type {any} */ ([{ upstream: "a", agent: "claude-code", agentName: "Claude Code", label: "Home",
    priority: { policy: { order: ["a"] }, askHandoff: false } }]));
  b.c.openModel();
  page.querySelector(".mp-account").dispatch("click");
  const menu = page.querySelector(".fb-pinmenu");
  await settledOrder();
  const use = () => menu.querySelector(".fb-pin");
  use().dispatch("click");
  await settledOrder();
  assert.match(menu.querySelector(".fb-error").textContent, /settings changed/);
  assert.equal(b.now().body.settings, undefined, "as it starts");
  stale = false;
  const before = checks;
  use().dispatch("click");
  use().dispatch("click");
  await settledOrder();
  assert.equal(checks, before + 1, "one press, one check");
  assert.deepEqual(b.now().body.settings?.model, { fallbackOrder: true });
});

test("restoring a draft keeps its Fallback order choice through a backing model picked", () => {
  const b = box({ effort: "high" });
  for (const order of [true, false]) {
    const held = { "model.fallbackOrder": order, "model.accountRecovery": true, "loop.permissions": "ask" };
    b.chat.held = { ...held };
    b.c.setModel("a/opus");
    b.c.setModel("b/opus");
    assert.deepEqual(b.chat.held, held);
  }
});

test("a saved chat can preview the order, end Automatic or reject an edit opened for a different chat", async (t) => {
  const element = g.HTMLElement;
  const fetch = g.fetch;
  const page = /** @type {any} */ (doc.document.body);
  g.HTMLElement = page.constructor;
  t.after(() => { g.fetch = fetch; if (element === undefined) delete g.HTMLElement; else g.HTMLElement = element; });
  /** @type {any[]} */
  const writes = [], reads = [];
  g.fetch = async (url, init) => {
    if (!init.body) return { ok: true, status: 200, json: async () => listedOrder(url) };
    reads.push([url, JSON.parse(init.body)]);
    return { ok: true, status: 200, json: async () => ({ active: true, chosen: { upstream: "b" }, rows: [
      { upstream: "a", reason: "Plan spent" }, { upstream: "b", billing: "plan" },
    ] }) };
  };
  const chat = { chainId: "saved", turns: [] };
  const c = createComposer(page, { getChat: () => chat, onStop() {}, onSend: () => true, onSettingsWrite: (change) => { writes.push(change); } });
  c.setFamilies([{ ...FAMILIES[0], codingAgent: true }]);
  const priority = { policy: { order: ["a", "b"] }, askHandoff: false };
  const accounts = ["a", "b"].map((upstream, i) => ({ upstream, label: i ? "Office" : "Home", agent: "claude-code", agentName: "Claude Code", priority }));
  c.setAccounts(/** @type {any} */ (accounts));
  const model = { name: "a/opus", fallbackOrder: true, accountRecovery: true };
  c.setSessionView({ settings: { effective: { model }, orderAgent: "claude-code" } }, true);
  const open = () => {
    c.openModel();
    // A menu left open is closed by the first press.
    if (!page.querySelector(".mp-account")) c.openModel();
    page.querySelector(".mp-account").dispatch("click");
    return page.querySelector(".fb-pinmenu");
  };
  const menu = open();
  assert.equal(model.accountRecovery, true);
  await new Promise((done) => setImmediate(done));
  assert.deepEqual(reads, [["/api/account-priorities/claude-code/preview", { session: "saved", model: "a/opus", preset: null, was: priority.policy }]]);
  assert.match(menu.textContent, /Home → Office/);
  assert.equal(writes.length, 0);
  menu.querySelectorAll(".fb-pin")[1].dispatch("click");
  await new Promise((done) => setImmediate(done));
  assert.deepEqual(writes, [{ patch: { model: { fallbackOrder: false } }, unset: ["model.accountRecovery"] }]);
  const next = open();
  chat.chainId = "another";
  await settledOrder();
  next.querySelector(".fb-pin").dispatch("click");
  await new Promise((done) => setImmediate(done));
  assert.equal(writes.length, 1);
  assert.match(next.querySelector(".fb-error").textContent, /chat or its model changed/);
  const stale = open();
  c.setAccounts(/** @type {any} */ (accounts.map((a) => ({ ...a, priority: { ...priority, policy: { order: ["b"] } } }))));
  await settledOrder();
  stale.querySelector(".fb-pin").dispatch("click");
  await new Promise((done) => setImmediate(done));
  assert.equal(writes.length, 1, "an order changed while the picker was open needs review");
  assert.match(stale.querySelector(".fb-error").textContent, /chat or its model changed/);
});

describe("a new chat's effort (x84)", () => {
  // (fails before: yes — Inherit was marked even when only the paired machine knew the default)
  test("an untouched paired chat says the machine decides until an explicit Codex speed is picked", () => {
    const b = box({ effort: "high", codexSpeed: "fast" });
    b.chat.runOn = "box";
    b.c.setFamilies([{ ...FAMILIES[0], codexSpeed: { supported: true, fast: true, default: null } }]);
    assert.match(b.now().title, /machine.s default/i);
    const page = /** @type {any} */ (doc.document.body);
    page.querySelector(".tune-chip").onclick({ stopPropagation() {} });
    const buttons = page.querySelector(".tp-seg").querySelectorAll(".inst-seg-btn");
    assert.ok(buttons.every((/** @type {any} */ b) => b.getAttribute("aria-checked") === "false"));
    buttons[0].dispatch("click");
    assert.deepEqual(b.c.heldSettings(), { "model.codexSpeed": "inherit" });
  });

  // (fails before: yes — Codex speed could neither follow the defaults nor be held for just this chat)
  test("Codex speed follows defaults until picked, even Inherit, without carrying to a new chat", () => {
    const families = [{ ...FAMILIES[0], codexSpeed: { supported: true, fast: true, default: null } }];
    const b = box({ effort: "high", codexSpeed: "fast" });
    b.c.setFamilies(families);
    assert.match(b.now().title, /Fast/);
    assert.equal(b.now().body.settings, undefined);
    const page = /** @type {any} */ (doc.document.body);
    page.querySelector(".tune-chip").onclick( { stopPropagation() {} });
    page.querySelectorAll(".tp-seg")[0].querySelectorAll(".inst-seg-btn")[0].dispatch("click");
    assert.deepEqual(b.now().body.settings, { model: { codexSpeed: "inherit" } });
    assert.equal(b.now().value, "high");
    page.querySelector(".tp-reset").dispatch("click");
    assert.equal(b.now().body.settings, undefined);
    assert.match(b.now().title, /Fast/);
    const next = box({ effort: "low" });
    next.c.setFamilies(families);
    assert.doesNotMatch(next.now().title, /Fast/);
    assert.equal(next.now().body.settings, undefined);
  });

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
