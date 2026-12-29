// @ts-check
// What would go of a chat to one machine, as a page follows it (src/ui/harness/lib/move-look.js): a page that no feed
// tells of it asks now and then (`poll`), over calls the test answers. The sheet's own side is move-on-sheet.test.js's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { moveLook } from "../src/ui/harness/lib/move-look.js";

const tick = () => new Promise((done) => setImmediate(done));
/** A look, and each call it makes, to be answered or refused by hand. */
function looking() {
  /** @type {{ what: string, asked: any, answer: (said?: any) => Promise<void>, refuse: (words: string, status?: number) => Promise<void> }[]} */
  const calls = [];
  const call = (/** @type {string} */ what) => (/** @type {any[]} */ ...asked) =>
    new Promise((done, fail) => calls.push({ what, asked, answer: (said = {}) => (done(said), tick()), refuse: (words, status = 0) => (fail(Object.assign(new Error(words), { status })), tick()) }));
  /** @type {any[]} */
  const going = [];
  const look = moveLook({ chat: "c1", machine: "mac", calls: /** @type {any} */ ({ look: call("look"), get: call("get"), go: call("go"), cancel: call("cancel") }), newTransfer: () => "t1", paint: () => {}, onGoing: (move) => going.push(move) });
  return { look, going, next: () => { const one = calls.shift(); assert.ok(one, "a call is made"); return one; }, left: () => calls.map(({ what }) => what) };
}
const asked = (/** @type {string} */ print, o = {}) => ({ state: "asked", print, sheet: { there: { folder: "/w" }, branch: null, blockers: [], ...o } });

test("a choice that machine never heard of is not what a yes goes to: what stood before is not shown under it", async () => {
  const { look, next, left } = looking();
  void look.look();
  await next().answer();
  await next().answer(asked("p1"));
  assert.equal(look.isRead(), true);
  look.take.add("node_modules");
  void look.look();
  await next().refuse("Studio does not answer");
  // The server keeps the sheet as it was read before, whoever asks for it.
  look.poll();
  look.heard({ type: "hello" });
  look.heard({ type: "chat-move", move: { transfer: "t1", state: "asked" } });
  assert.deepEqual([left(), look.isRead(), look.words], [[], false, "Studio does not answer"]);
  await look.go();
  assert.deepEqual(left(), []);
  void look.look();
  const { asked: [sent], answer } = next();
  assert.deepEqual(sent.take, ["node_modules"]);
  await answer();
  await next().answer(asked("p2"));
  assert.deepEqual([look.isRead(), look.words, look.move.print], [true, "", "p2"]);
});

test("why the first look was refused stays said", async () => {
  const { look, next, left } = looking();
  void look.look();
  await next().refuse("Studio needs a newer Filament", 409);
  look.poll();
  assert.deepEqual([left(), look.words], [[], "Studio needs a newer Filament"]);
});

test("an answer slower than the asking is waited for, not asked for anew", async () => {
  const { look, next, left } = looking();
  void look.look();
  await next().answer();
  const slow = next();
  for (let i = 0; i < 3; i++) look.poll();
  assert.deepEqual(left(), []);
  await slow.answer({ state: "look", progress: { files: 3 } });
  look.poll();
  await next().answer(asked("p1"));
  assert.equal(look.isRead(), true);
  look.poll();
  assert.deepEqual(left(), []);
});
