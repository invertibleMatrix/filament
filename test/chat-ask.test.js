// @ts-check
// "This chat" while another machine's chat is shown in place over this page's own column (the owner's of 12-29: a
// machine reached from another "can feel like it is native on that machine"): Ctrl+K's actions, settings and files, and
// the chat's keys pressed in the left bar, are that chat's, asked of its own page through the desktop app — never the
// chat of this computer's lying hidden under it.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { stubDocument } from "./helpers/dom-stub.js";
import { lift } from "./helpers/app-lift.js";
import { ANSWER_MAX, askOf, createChatAsks } from "../desktop/lib/chat-asks.js";

const g = /** @type {any} */ (globalThis);
const realFetch = g.fetch;
/** What each page's Filament was asked. @type {string[]} */
const fetched = [];
g.fetch = async (/** @type {string} */ url) => {
  fetched.push(String(url));
  const body = String(url).startsWith("/api/files/search?") ? { files: [{ path: "src/crab.js" }] } : String(url).startsWith("/api/memory/sessions?") ? { sessions: [] } : {};
  return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
};
const { createCommandCenter } = await import("../src/ui/harness/command-center.js");
const { CHAT_KEYS, readChatFiles, readChatPart } = await import("../src/ui/harness/lib/chat-ask.js");
const { DESK_KEYS } = await import("../src/ui/harness/lib/chat-only.js");
const { SHORTCUTS } = await import("../src/ui/harness/shortcuts.js");
after(() => { g.fetch = realFetch; });

// (fails before: yes — the review of 12-30: another machine's page could set this computer's chat to Full access unasked)
test("what a page asks of the chat over it: reading any time, a change of it at the person's press there alone, its known fields and no more", () => {
  const set = { machine: "m-here", op: "set", row: { label: "Full access", change: { write: {} } }, preset: "x" };
  const [no, yes] = [() => false, () => true];
  assert.deepEqual(askOf({ machine: "m-here", op: "part", raw: "a", text: 4 }, no), { machine: "m-here", op: "part", raw: "a" });
  for (const op of ["act", "set", "insert", "key"]) {
    assert.equal(askOf({ ...set, op }, no), null, op);
    assert.deepEqual(askOf({ ...set, op }, yes), { machine: "m-here", op, row: set.row }, op);
  }
  assert.equal(askOf({ machine: "m-here", op: "delete" }, yes), null);
  assert.equal(askOf({ ...set, row: { a: "x".repeat(60_000) } }, yes), null);
  assert.equal(askOf(null, yes), null);
});

const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 1)); };

/** A chat's facts, its mode as given. @param {string} permission */
const facts = (permission) => ({ chat: true, permission, reading: null, memory: { on: true, source: "default" } });

/** The page of a chat on another machine, as it answers the desk; and what was done on it. */
function theirPage() {
  /** @type {any[]} */
  const did = [];
  const center = createCommandCenter({
    actions: () => [
      { id: "settings", label: "Settings", run: () => did.push("settings") },
      { id: "find", of: "chat", label: "Find in chat", icon: "search", tone: "var(--color-sys-orange)", shortcut: "find", run: () => did.push("find") },
      { id: "view-plan", of: "chat", label: "Show Plan", when: () => false, run: () => did.push("plan") },
    ],
    onOpenTask() {},
    getFolder: () => "/w/there",
    onInsert: (text) => did.push(["insert", text]),
    settings: () => facts("edit"),
    onSetting: (row) => did.push(["set", row.label, row.change]),
  });
  return { did, answer: center.answer };
}

/** This computer's Ctrl+K, a chat of its own open and — `there` — another machine's over it. @param {import("node:test").TestContext} t @param {any} there */
function deskOn(t, there) {
  const doc = stubDocument();
  const was = { frame: g.requestAnimationFrame, element: g.HTMLElement, local: g.localStorage };
  g.requestAnimationFrame = (/** @type {() => void} */ fn) => setTimeout(fn, 0);
  g.HTMLElement = class {};
  g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  t.after(() => {
    g.requestAnimationFrame = was.frame;
    g.HTMLElement = was.element;
    g.localStorage = was.local;
    doc.restore();
  });
  /** @type {any[]} */
  const here = [];
  const d = /** @type {any} */ (globalThis.document);
  createCommandCenter({
    actions: () => [
      { id: "settings", label: "Settings", run: () => here.push("settings") },
      { id: "find", of: "chat", label: "Find in chat", run: () => here.push("find") },
    ],
    onOpenTask() {},
    getFolder: () => "/w/here",
    onInsert: (text) => here.push(["insert", text]),
    settings: () => facts("ask"),
    onSetting: (row) => here.push(["set", row.label]),
    chatThere: () => there.now,
  }).open();
  const input = d.querySelector(".cc-input");
  const rows = () => /** @type {any[]} */ (d.querySelectorAll(".cc-row"));
  const nameOf = (/** @type {any} */ e) => e.querySelector(".cc-name")?.textContent ?? "";
  return {
    here,
    type: async (/** @type {string} */ v) => { input.value = v; input.dispatch("input"); await settle(); },
    names: () => rows().map(nameOf),
    whys: () => /** @type {any[]} */ (d.querySelectorAll(".cc-why")).map((e) => e.textContent),
    scope: async (/** @type {string} */ label) => { d.querySelectorAll("button").find((/** @type {any} */ b) => b.textContent === label).click(); await settle(); },
    press: async (/** @type {string} */ name) => { rows().find((e) => nameOf(e) === name).click(); await settle(); },
  };
}
/** @param {(p: any) => Promise<any>} answer */
const thereOf = (answer) => ({ key: "studio c1", name: "Studio", ask: answer, act: (/** @type {any} */ p) => void answer(p) });

test("over another machine's chat, Ctrl+K offers and does what is that chat's: its actions, its settings, its folder's files", async (t) => {
  const page = theirPage();
  const there = { now: thereOf(page.answer) };
  const k = deskOn(t, there);
  await settle();
  assert.deepEqual(k.names(), ["Settings", "Find in chat"], "this computer's own places, then the chat's actions as its page offers them now");
  await k.press("Find in chat");
  assert.deepEqual([k.here, page.did], [[], ["find"]]);

  const again = deskOn(t, there);
  fetched.length = 0;
  await again.type("ask");
  assert.deepEqual(again.names().filter((n) => /ask/i.test(n)).length, 1, "its mode is Edit there, so Ask is a change of it, though the chat under it here asks already");
  await again.press(again.names().find((n) => /ask/i.test(n)) || "");
  assert.deepEqual([again.here, page.did.at(-1)?.[0]], [[], "set"]);

  const files = deskOn(t, there);
  fetched.length = 0;
  await files.type("crab");
  assert.deepEqual(fetched.filter((u) => u.includes("/files/")).map((u) => new URL(u, "http://x").searchParams.get("cwd")), ["/w/there"]);
  await files.press("src/crab.js");
  assert.deepEqual([files.here, page.did.at(-1)], [[], ["insert", "@src/crab.js "]]);
});

test("another chat came over meanwhile: a row of the one before does nothing; none shown, all is this computer's chat's", async (t) => {
  const page = theirPage();
  const there = { now: /** @type {any} */ (thereOf(page.answer)) };
  const k = deskOn(t, there);
  await settle();
  there.now = { ...there.now, key: "studio c2" };
  await k.press("Find in chat");
  assert.deepEqual([k.here, page.did], [[], []]);
  there.now = null;
  const own = deskOn(t, there);
  await settle();
  await own.press("Find in chat");
  assert.deepEqual([own.here, page.did], [["find"], []]);
});

test("a page there that answers nothing — an older Filament's — offers nothing of the chat, and nothing of the hidden one; Settings says why", async (t) => {
  const k = deskOn(t, { now: thereOf(async () => null) });
  await k.type("ask");
  assert.deepEqual(k.names(), []);
  await k.scope("Settings");
  assert.match(k.whys().join(" "), /^Studio's Filament takes no settings from here until it is updated$/);
});

test("what that page answers is read as text: no unknown icon or colour, no endless list, no control characters", () => {
  const part = readChatPart({
    actions: [{ id: "x", label: "A\n\u0007b", icon: "constructor", tone: "red;background:url(//evil)", shortcut: "find" }, { id: "", label: "none" }, "words", ...Array.from({ length: 500 }, (_, i) => ({ id: `a${i}`, label: "l".repeat(900) }))],
    settings: { chat: true, rows: [{ id: "r", label: "Ask", now: 5, effect: null, change: { write: {} } }, { id: "s", label: "No change" }], why: ["because", 7], examples: [{ code: "ask", words: "Ask" }] },
  });
  assert.deepEqual(part.actions[0], { id: "x", label: "A b", shortcut: "find", icon: "arrowRight", tone: "var(--color-sys-gray)" });
  assert.equal(part.actions.length <= 80, true);
  assert.equal(part.actions[1].label.length, 300);
  assert.deepEqual(part.settings?.rows.map((r) => [r.label, r.now, r.effect]), [["Ask", "", ""]]);
  assert.deepEqual(part.settings?.why, ["because"]);
  assert.deepEqual(readChatPart(null), { actions: [], settings: null });
  assert.deepEqual(readChatFiles({ files: [{ path: "a.js", status: "M", added: "3" }, { path: 4 }, null] }, 6), [{ path: "a.js", status: "M", added: 3, removed: 0 }]);
});

test("a key of the chat's pressed in the left bar is run by the chat shown; the list's own keys stay here", () => {
  const all = new Set(SHORTCUTS.map((s) => s.id));
  assert.ok(CHAT_KEYS.every((id) => all.has(id) && !DESK_KEYS.includes(id)), "shortcuts of the page's own, none of them the list's");
  /** @type {any[]} */
  const asked = [];
  /** @type {any} */
  let there = { act: (/** @type {any} */ p) => void asked.push(p) };
  let given = 0;
  const { onShortcutKey } = lift(["OPENS_DIALOG", "VIEW_ONLY_KEYS_OFF", "CHAT_ONLY_OFF", "onShortcutKey"], {
    CHAT_ONLY: false, toDesk: null, CHAT_KEYS, DESK_KEYS, viewOnlyPage: () => false, chatThere: () => there,
    onScreen: () => false, location: { hash: "#/" }, document: { querySelector: () => null },
    deskGuest: { handed: () => void given++ },
    composer: { cycleMode: () => asked.push("here") }, moveFocus: () => asked.push("moved here"),
  });
  for (const id of CHAT_KEYS) onShortcutKey(null, id);
  assert.deepEqual(asked, CHAT_KEYS.map((id) => ({ op: "key", id })));
  onShortcutKey(null, "focus-next");
  assert.deepEqual([given, asked.length], [1, CHAT_KEYS.length], "the part after the bar is that chat");
  there = null;
  onShortcutKey(null, "mode");
  assert.equal(asked.at(-1), "here");
});

test("the app carries an ask to the chat's page and takes one answer, from that machine alone; none in time, or one too long, is none", async () => {
  const asks = createChatAsks({ waitMs: 40 });
  /** @type {any[]} */
  const sent = [];
  const page = { send: (/** @type {any[]} */ ...a) => void sent.push(a) };
  const first = asks.ask("m-studio", page, { op: "part" });
  const [channel, n, p] = sent[0];
  assert.deepEqual([channel, p], ["filament:machines-ask", { op: "part" }]);
  asks.answered("m-lab", n, "a stranger's");
  asks.answered("m-studio", n + 9, "to nothing asked");
  asks.answered("m-studio", n, { actions: [] });
  assert.deepEqual(await first, { actions: [] });
  assert.equal(await asks.ask("m-studio", page, { op: "part" }), null, "no answer in time");
  const long = asks.ask("m-studio", page, { op: "part" });
  asks.answered("m-studio", sent.at(-1)[1], "x".repeat(ANSWER_MAX));
  assert.equal(await long, null);
});

test("the machine's page's bridge answers with what the page gave it; a page that gave none, or that failed, answers null at once", async () => {
  /** @type {Record<string, any>} */
  const bridges = {};
  /** @type {Map<string, Function>} */
  const on = new Map();
  /** @type {any[]} */
  const sent = [];
  const electron = {
    contextBridge: { exposeInMainWorld: (/** @type {string} */ k, /** @type {any} */ v) => void (bridges[k] = v) },
    ipcRenderer: { sendSync: () => null, send: (/** @type {any[]} */ ...a) => void sent.push(a), on: (/** @type {string} */ c, /** @type {Function} */ fn) => void on.set(c, fn), invoke: async () => null },
  };
  vm.runInNewContext(readFileSync(new URL("../desktop/machine-preload.cjs", import.meta.url), "utf8"), { require: () => electron });
  const ask = /** @type {Function} */ (on.get("filament:machines-ask"));
  await ask({}, 1, { op: "part" });
  bridges.filamentMachines.onAsk(async (/** @type {any} */ p) => ({ op: p.op }));
  await ask({}, 2, { op: "files" });
  bridges.filamentMachines.onAsk(async () => { throw new Error("no"); });
  await ask({}, 3, { op: "files" });
  assert.deepEqual(sent.map(([c, n, a]) => [c, n, a && { ...a }]), [["filament:machines-answer", 1, null], ["filament:machines-answer", 2, { op: "files" }], ["filament:machines-answer", 3, null]]);
});
