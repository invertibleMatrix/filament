// @ts-check
// What the chat page's box holds stays with the chat it was written in: a draft beside a passage added, a queued
// message sent late or taken back to edit, a file still being read, a name being typed, a Stop already pressed. So does
// what is typed in a Doc while it saves.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { lift } from "./helpers/app-lift.js";
import { createComposer } from "../src/ui/harness/composer/composer.js";
import { createAttachments } from "../src/ui/harness/composer/attachments.js";
import { createHeader } from "../src/ui/harness/header.js";
import { queueState } from "../src/ui/harness/lib/queue-rules.js";

const g = /** @type {any} */ (globalThis);
/** @type {ReturnType<typeof stubDocument>} */
let doc;
const was = { fetch: g.fetch, FileReader: g.FileReader };
beforeEach(() => {
  doc = stubDocument();
  g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
});
afterEach(() => {
  delete g.localStorage;
  g.fetch = was.fetch;
  if (was.FileReader) g.FileReader = was.FileReader;
  else delete g.FileReader;
  doc.restore();
});
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};
const held = () => {
  /** @type {(v?: any) => void} */
  let go = () => {};
  return { wait: new Promise((r) => (go = r)), go: (/** @type {any} */ v = undefined) => go(v) };
};
/** @param {Record<string, any>} cb */
const box = (cb) => {
  const host = /** @type {any} */ (doc.document.createElement("div"));
  const c = createComposer(host, /** @type {any} */ ({ onSend: () => true, onStop() {}, ...cb }));
  return { c, host, ta: host.querySelector(".composer-input") };
};
/** @param {string} text */
const file = (text, name = "notes.txt", wait = /** @type {any} */ (null)) => /** @type {any} */ ({ name, size: text.length, type: "text/plain", text: async () => (await wait, text) });

test("a passage added to the chat goes under the draft, the caret after it", () => {
  const { c, ta } = box({ getChat: () => ({ chainId: "a", turns: [] }) });
  c.setDraft("half a thought");
  c.add("> Assistant message: this\n\n", { select: false });
  assert.equal(ta.value, "half a thought\n\n> Assistant message: this\n\n");
  assert.deepEqual([ta.selectionStart, ta.selectionEnd], [ta.value.length, ta.value.length]);
});

test("a queued message refused once another chat is shown goes back to the chat it was queued in", async () => {
  const [a, b] = [queueState(), queueState()];
  const late = held();
  let chat = /** @type {any} */ ({ chainId: "a", turns: [] });
  const { c } = box({ getChat: () => chat, onSend: (/** @type {any} */ _t, /** @type {any} */ _f, /** @type {any} */ _m, /** @type {any} */ o) => { o.why.said = "no account"; return late.wait; } });
  c.setQueue(a);
  c.setLive(true, { kind: "agent-loop" });
  c.enqueue(["for A"]);
  c.setLive(false, null, "done");
  chat = { chainId: "b", turns: [] };
  c.setQueue(b);
  late.go(false);
  await settle();
  assert.deepEqual([a.items, a.paused, a.said, b.items, b.paused], [["for A"], true, "no account", [], false]);
});

test("a queued message taken back to edit goes before what the box holds, its files beside the box's", async () => {
  const { c, host, ta } = box({ getChat: () => ({ chainId: "a", turns: [] }) });
  const q = queueState();
  c.setQueue(q);
  c.setLive(true, { kind: "agent-loop" });
  c.enqueue([{ text: "queued", files: [{ kind: "text", name: "q.txt", size: 1, text: "q" }] }]);
  c.setDraft("typed since");
  await c.attachFiles([file("x", "box.txt")]);
  host.querySelectorAll("button").find((/** @type {any} */ b) => b.getAttribute("aria-label") === "Edit").click();
  assert.equal(ta.value, "queued\n\ntyped since");
  assert.deepEqual(c.files().map((/** @type {any} */ f) => f.name), ["q.txt", "box.txt"]);
});

test("a message sent while its file is still read goes with the file", async () => {
  /** @type {any[]} */
  const sent = [];
  const { c, ta } = box({ getChat: () => chat, onSend: (/** @type {string} */ t, /** @type {any[]} */ f) => (sent.push([t, f.map((x) => x.name)]), true) });
  const chat = { chainId: "a", turns: [] };
  const read = held();
  void c.attachFiles([file("x", "shot.txt", read.wait)]);
  ta.value = "look at this";
  ta.dispatch("keydown", { key: "Enter", shiftKey: false, ctrlKey: false, metaKey: false, isComposing: false, keyCode: 13, preventDefault() {} });
  await settle();
  assert.deepEqual(sent, [], "it waits for the file");
  read.go();
  await settle();
  assert.deepEqual(sent, [["look at this", ["shot.txt"]]]);
});

test("a folder dropped with a file is refused in words, and the file is shown", async () => {
  /** @type {string[]} */
  const said = [];
  const atts = createAttachments({ onReject: (m) => void said.push(m) });
  await atts.add([file("a", "good.txt"), /** @type {any} */ ({ name: "src", size: 0, type: "", text: () => Promise.reject(new Error("NotReadable")) })]);
  assert.deepEqual(atts.list().map((a) => a.name), ["good.txt"]);
  assert.ok(!atts.el.classList.contains("hidden"));
  assert.deepEqual(said, ["src could not be read: attach files, not a folder"]);
});

test("a name being typed is saved to the chat it was begun on, whichever chat is shown by then", async () => {
  /** @type {string[]} */
  const urls = [];
  g.fetch = async (/** @type {string} */ url) => (urls.push(String(url)), new Response("{}", { headers: { "content-type": "application/json" } }));
  /** @type {any[]} */
  const renamed = [];
  const [a, b] = [{ chainId: "a", turns: [] }, { chainId: "b", turns: [] }];
  const hd = /** @type {any} */ (createHeader(/** @type {any} */ ({ onFork() {}, onReload() {}, onArchived() {}, onToast() {}, getChat: () => a, onRenamed: (/** @type {string} */ t, /** @type {any} */ c) => renamed.push([t, c.chainId]) })));
  hd.setChat(a);
  hd.el.querySelector(".c-title-btn").dispatch("dblclick", {});
  hd.el.querySelector(".c-title-edit").value = "A's new name";
  hd.setChat(b);
  await settle();
  assert.deepEqual(renamed, [["A's new name", "a"]]);
  assert.ok(urls.some((u) => u.includes("/sessions/a/settings")) && !urls.some((u) => u.includes("/sessions/b/settings")), urls.join(" "));
});

test("a chat shown again shows the Stop already pressed, and Force stop once it was offered", () => {
  /** @type {any[]} */
  const calls = [];
  const composer = { setStopping: (/** @type {any} */ ...a) => calls.push(["stopping", ...a]), offerForce: (/** @type {any} */ on) => calls.push(["force", on]) };
  const { paintStop } = lift(["paintStop"], { composer });
  paintStop({ live: null });
  paintStop({ live: {} });
  assert.deepEqual(calls, []);
  paintStop({ live: { stopSent: true } });
  paintStop({ live: { stopSent: true, forceOffered: true } });
  paintStop({ live: { stopSent: true, forceOffered: true, forceSent: true } });
  assert.deepEqual(calls, [["stopping", true, false], ["stopping", true, false], ["force", true], ["stopping", true, false]]);
});

test("a message sent before an opened chat's transcript lands waits for the chat's own model", async () => {
  /** @type {any[]} */
  const wrote = [];
  const chat = /** @type {any} */ ({ id: "c", chainId: "s", cwd: "H:/a", model: "", turns: [] });
  const state = { currentId: "c", models: [] };
  const landings = new WeakMap();
  const read = held();
  landings.set(chat, read.wait);
  const composer = { modelName: () => chat.model || "the-chat-before", permissionMode: () => "", effortValue: () => "", openModel() {} };
  const { readySession } = lift(["readySession", "whenLanded", "refuserOf"], {
    landings, state, composer, chatOf: () => chat, folderIn: { value: "" }, ensureSession: async () => "s", lastModel: () => "", baseModelOf: (/** @type {string} */ m) => m,
    writeSessionSettings: async (/** @type {any} */ _c, /** @type {any} */ b) => (wrote.push(b), true),
  });
  const ready = readySession(chat);
  chat.model = "its-own";
  read.go(true);
  assert.equal((await ready).model, "its-own");
  assert.deepEqual(wrote, []);
  landings.set(chat, Promise.resolve(false));
  const why = { said: "" };
  assert.equal(await readySession(chat, { why }), null, "a chat that could not be read takes no message");
});

test("what is typed in a Doc while a save is on its way stays in Edit, over the version just kept", async (t) => {
  const { artifactEditor } = await import("../src/ui/harness/artifact-edit.js");
  /** @type {any[]} */
  const timers = [];
  Object.assign(g.window, { setTimeout: (/** @type {() => void} */ f, /** @type {number} */ ms) => timers[timers.push(setTimeout(f, ms)) - 1], clearTimeout });
  t.after(() => timers.forEach(clearTimeout));
  g.requestAnimationFrame ??= (/** @type {() => void} */ f) => setTimeout(f, 0);
  /** @type {any[]} */
  const sent = [];
  const save = held();
  g.fetch = async (/** @type {string} */ url, /** @type {any} */ o) => {
    const say = (/** @type {any} */ v) => new Response(JSON.stringify(v), { status: 200, headers: { "content-type": "application/json" } });
    if (String(url).endsWith("/text")) return say({ v: 1, markdown: "one" });
    sent.push(JSON.parse(o.body));
    if (sent.length === 1) await save.wait;
    return say({ name: "doc-ab12", title: "Doc", type: "doc", versions: Array.from({ length: sent.length + 1 }, (_, i) => ({ v: i + 1, at: 0, model: "", chain: null })), chats: {} });
  };
  let left = 0;
  const e = artifactEditor("doc-ab12", { draft() {}, onLeave: () => void left++, onChange() {} });
  await e.begin(/** @type {any} */ ({ name: "doc-ab12", title: "Doc", type: "doc", versions: [{ v: 1 }], chats: {} }));
  const text = /** @type {any} */ (e.el).querySelector(".artifact-edit-text");
  const type = (/** @type {string} */ words) => ((text.value = words), text.dispatch("input", {}));
  type("one two");
  const going = e.save(false);
  type("one two three");
  save.go();
  await going;
  assert.deepEqual([left, e.open, e.changed, text.value], [0, true, true, "one two three"]);
  await e.save(false);
  assert.deepEqual([left, e.open], [1, false]);
  assert.deepEqual(sent.map((b) => [b.markdown, b.base]), [["one two", 1], ["one two three", 2]]);
});
