// @ts-check
// Notifications while nobody is at the computer (desktop/lib/away.js): held, then one note on return, without what was
// settled meanwhile.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHeld, isAway } from "../desktop/lib/away.js";

const chat = (/** @type {string} */ chain, /** @type {any} */ more = {}) => ({ title: `Chat ${chain}`, chain, fact: "asks: x", ...more });
const done = (/** @type {string} */ chain) => ({ title: `Chat ${chain}`, project: "", chain, failed: false, ms: 5 * 60_000, told: true });
const part = (/** @type {any} */ p) => ({ machine: "local", needs: [], ended: [], space: [], ...p });
const stands = (/** @type {any} */ rows, flags = ["marks-unread"]) => new Map([["local", { rows: { needs: [], works: [], done: [], ...rows }, flags }]]);

// (fails before: yes — the owner's of 01-02: each went to Windows as it came, which played them one by one on return)
test("what came while nobody was there is one note as somebody is back", () => {
  const held = createHeld();
  for (let i = 0; i < 30; i++) held.add([part({ ended: [done(`d${i}`)] })]);
  held.add([part({ needs: [chat("n1")] }), part({ machine: "mac", name: "Mac", ended: [done("m1")] })]);
  held.keep({ title: "Filament 1.2.3 is ready", text: "Restart to update.", tone: "info" });
  assert.equal(held.waits(), true);
  const all = Array.from({ length: 30 }, (_, i) => chat(`d${i}`));
  const back = held.take([], stands({ needs: [chat("n1")], done: all }), null, "local");
  assert.equal(back?.note.title, "While you were away");
  assert.match(String(back?.note.text), /^Chat n1: asks you something\. 31 chats done: Chat d0, Chat d1, Chat d2 and 28 more\. Also: Filament 1\.2\.3 is ready\.$/);
  assert.equal(back?.machine, null);
  assert.deepEqual([held.waits(), held.take([], stands({}), null, "local")], [false, null], "told once");
});

test("what was answered, read or taken up again meanwhile is not told; a chat is told as it stood last", () => {
  const held = createHeld();
  held.add([part({ needs: [chat("answered"), chat("asks")], ended: [done("read"), done("works"), done("new")] })]);
  const now = stands({ needs: [chat("asks")], works: [chat("works")], done: [chat("new")] });
  assert.equal(held.take([], now, null, "local")?.note.text, "Chat asks: asks you something. Chat new: done, after 5 min.");
  // One left: its own note, which opens it.
  held.add([part({ needs: [chat("answered"), chat("asks")] })]);
  const one = held.take([], now, null, "local");
  assert.deepEqual([one?.note.title, one?.chat?.chain], ["Chat asks", "asks"]);
  held.add([part({ needs: [chat("answered")] })]);
  assert.equal(held.take([], now, null, "local"), null, "nothing left: nothing told");
  // It asked, was answered, and ended: one chat, as it is now. A machine that did not answer yet is told as it was.
  held.add([part({ needs: [chat("new")] })]);
  held.add([part({ ended: [done("new")] }), part({ machine: "mac", name: "Mac", needs: [chat("far")] })]);
  assert.equal(held.take([], now, null, "local")?.note.text, "Chat far on Mac: asks you something. Chat new: done, after 5 min.");
  // A Filament that marks no chat unread says not which was read.
  held.add([part({ ended: [done("old")] })]);
  assert.equal(held.take([], stands({}, []), null, "local")?.note.title, "Chat old");
});

test("with somebody there a tick is told as it always was, what its look brought now with no mark yet too", () => {
  const held = createHeld();
  const tick = held.take([part({ ended: [done("a"), done("b")] })], stands({}), null, "local");
  assert.equal(tick?.note.title, "2 chats done");
  held.keep({ title: "Workflow", text: "It stopped.", tone: "warning" });
  assert.deepEqual(held.take([], stands({}), null, "local"), { note: { title: "Workflow", text: "It stopped.", tone: "warning" }, machine: "local", chat: null, home: false });
  held.keep({ title: "Workflow", text: "It stopped.", tone: "warning" });
  held.keep({ title: "2 alerts", text: "One — and 1 more on the card.", tone: "warning" });
  assert.equal(held.take([], stands({}), null, "local")?.note.text, "Workflow, 2 alerts.");
  assert.deepEqual(["active", "idle", "locked", "unknown"].map(isAway), [false, true, true, false]);
});
