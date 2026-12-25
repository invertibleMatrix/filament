// @ts-check
// The pictures a run's calls handed their model, read off its own log (services/run-seen.js) for the chat's list of what
// its agent looked at (app/sessions/made-list.js).
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRunSeen } from "../src/services/run-seen.js";
import { removeTreeSync } from "../src/files/remove-tree.js";

const ref = (/** @type {string} */ c) => `${c.repeat(32)}.png`;
const image = (/** @type {string} */ c) => ({ ref: ref(c), type: "image/png", label: "PNG", bytes: 12 });
let n = 0;
/** @param {any} e */
const line = (e) => `${JSON.stringify({ ...e, n: ++n, ts: 1000 + n, runId: "r" })}\n`;
const start = (/** @type {string} */ id, /** @type {any} */ card, type = "tool-start") => line({ type, round: 1, name: "read", args: {}, card, id });
/** A line of another call's words, `chars` long. @param {number} chars */
const words = (chars) => line({ type: "round-text", text: "x".repeat(chars) });

describe("the pictures a run looked at, from its log", () => {
  /** @type {string} */
  let dir;
  before(() => {
    dir = mkdtempSync(join(tmpdir(), "filament-run-seen-"));
  });
  after(() => removeTreeSync(dir));
  const fileOf = (/** @type {string} */ id) => join(dir, `${id}.jsonl`);
  /** @param {Partial<Parameters<typeof createRunSeen>[0]>} [o] */
  const reader = (o = {}) => createRunSeen({ fileOf, written: () => null, ...o });
  const names = async (/** @type {Promise<import("../src/services/run-seen.js").Seen[]>} */ p) => (await p).map((x) => `${x.ref[0]} ${x.name}`);

  test("each by the name its card gives it: the loop's end carries no card, so its start's; an agent's own; a sub-agent's", async () => {
    writeFileSync(fileOf("a"), [
      start("t1", { kind: "read", title: "Read", subject: "shots/one.png" }),
      line({ type: "tool-output", id: "t1", text: 'its own words say "images":[{"ref":"' }),
      line({ type: "tool-end", id: "t1", name: "read", ok: true, images: [image("a"), image("b")] }),
      line({ type: "tool-end", id: "t2", name: "Read", card: { kind: "read", title: "Read", subject: "two.png" }, images: [image("c")] }),
      start("s1", { kind: "other", title: "Took a screenshot" }, "subagent-tool-start"),
      line({ type: "subagent-tool-end", parent: "p", id: "s1", name: "shot", images: [image("d")] }),
      line({ type: "tool-end", id: "gone", name: "grab", images: [image("e")] }),
      line({ type: "steer", images: [{ ...image("f"), name: "sent.png" }] }),
    ].join(""));
    assert.deepEqual(await names(reader()("a")), ["a shots/one.png", "b shots/one.png", "c two.png", "d Took a screenshot", "e grab"]);
    assert.deepEqual(await reader()("none"), [], "no log");
  });

  test("lines longer than a read, a start far above its end, and a last line half written", async () => {
    const id = "long";
    writeFileSync(fileOf(id), start("t1", { subject: "far.png" }) + words(1_500_000) + words(700_000) + line({ type: "tool-end", id: "t1", name: "read", images: [image("a")] }));
    const seenIn = reader();
    assert.deepEqual(await names(seenIn(id)), ["a far.png"]);
    const next = line({ type: "tool-end", id: "t2", name: "read", card: { subject: "near.png" }, images: [image("b")] });
    appendFileSync(fileOf(id), next.slice(0, 60));
    assert.deepEqual(await names(seenIn(id)), ["a far.png"], "a line cut short is not read yet");
    appendFileSync(fileOf(id), next.slice(60));
    assert.deepEqual(await names(seenIn(id)), ["a far.png", "b near.png"]);
  });

  test("only what the log grew by is read again; another log under its name is read whole; one that went has none", async () => {
    const id = "grows";
    writeFileSync(fileOf(id), words(10) + line({ type: "tool-end", id: "t1", name: "one", images: [image("a")] }));
    const seenIn = reader();
    assert.deepEqual(await names(seenIn(id)), ["a one"]);
    // What was read of it before is overwritten in place: a read that went back to it would lose the first picture.
    const was = statSync(fileOf(id)).size;
    writeFileSync(fileOf(id), `${" ".repeat(was - 1)}\n${line({ type: "tool-end", id: "t2", name: "two", images: [image("b")] })}`);
    assert.deepEqual(await names(seenIn(id)), ["a one", "b two"]);
    writeFileSync(fileOf(id), line({ type: "tool-end", id: "t3", name: "three", images: [image("c")] }));
    assert.deepEqual(await names(seenIn(id)), ["c three"]);
    rmSync(fileOf(id));
    assert.deepEqual(await names(seenIn(id)), []);
  });

  test("a log that cannot be read now says what was read of it last, and is taken up again", async () => {
    const id = "busy";
    const seen = (/** @type {string} */ c) => line({ type: "tool-end", id: c, name: "read", card: { subject: `${c}.png` }, images: [image(c)] });
    writeFileSync(fileOf(id), seen("a"));
    let busy = false;
    const seenIn = reader({ written: () => (busy ? Promise.reject(Object.assign(new Error("busy"), { code: "EBUSY" })) : null) });
    assert.deepEqual(await names(seenIn(id)), ["a a.png"]);
    appendFileSync(fileOf(id), seen("b"));
    busy = true;
    assert.deepEqual(await names(seenIn(id)), ["a a.png"]);
    busy = false;
    assert.deepEqual(await names(seenIn(id)), ["a a.png", "b b.png"]);
  });

  test("asked again while a read is on its way, the answer holds what was said by then", async () => {
    const id = "meanwhile";
    writeFileSync(fileOf(id), line({ type: "tool-end", id: "t1", name: "one", images: [image("a")] }));
    /** @type {(() => void)[]} */
    const held = [];
    const seenIn = reader({ written: () => new Promise((r) => held.push(() => r(null))) });
    const first = seenIn(id);
    const [second, third] = [seenIn(id), seenIn(id)];
    held[0]();
    assert.deepEqual(await names(first), ["a one"]);
    appendFileSync(fileOf(id), line({ type: "tool-end", id: "t2", name: "two", images: [image("b")] }));
    await new Promise((r) => setImmediate(r));
    held[1]();
    assert.deepEqual(await names(second), ["a one", "b two"]);
    assert.deepEqual(await names(third), ["a one", "b two"]);
    assert.equal(held.length, 2, "the two that waited shared one read");
  });
});
