// @ts-check
// The line a machine holds for a copy driven on the other one (services/move/lines.js): each call reaches it once, in
// whatever request waits, and one that was lost on the way is handed out again without a guess.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createLines } from "../src/services/move/lines.js";
import { until } from "./helpers/wait.js";

const T = "a".repeat(32);
const bytes = (/** @type {string} */ s) => new Uint8Array(Buffer.from(s));
const open = (/** @type {Parameters<typeof createLines>[0]} */ o = {}) => {
  const lines = createLines({ waitMs: 5000, ...o });
  const stop = new AbortController();
  /** @type {[boolean, string][]} */
  const said = [];
  return { lines, stop, said, ask: lines.end({ transfer: T, signal: stop.signal, onLink: (up, why) => said.push([up, why]) }) };
};

describe("the line held for a copy", () => {
  test("a call goes out on a request that waits, and its answer comes with the next one", async () => {
    const { lines, ask } = open();
    const waits = lines.take(T, { n: 1 });
    const asked = ask({ op: "put", n: 7 }, bytes("a crab"));
    const got = await waits;
    assert.deepEqual([got.call?.head, Buffer.from(got.body ?? []).toString()], [{ op: "put", n: 7 }, "a crab"]);
    const next = lines.take(T, { n: 2, answer: got.call?.id, head: { has: 1 } }, bytes("sand"));
    const r = await asked;
    assert.deepEqual([r.head, Buffer.from(r.body ?? []).toString()], [{ has: 1 }, "sand"]);
    // A failure is a failure there, with its files.
    const fails = assert.rejects(ask({ op: "land" }), { code: "ROOM", message: "no room", files: ["a"] });
    const second = await next;
    void lines.take(T, { n: 3, answer: second.call?.id, head: { error: "no room", code: "ROOM", files: ["a"] } });
    await fails;
    lines.close(T);
  });

  test("a call is handed out once, and again as soon as that machine knows nothing of it", async () => {
    const { lines, ask } = open();
    const [a, b] = [ask({ op: "a" }), ask({ op: "b" })];
    const one = await lines.take(T, { n: 1 });
    // The next request says what the first one brought: that is not lost, and the other call goes out.
    const two = await lines.take(T, { n: 2, busy: [String(one.call?.id)] });
    assert.deepEqual([one.call?.head.op, two.call?.head.op], ["a", "b"]);
    // The answer of request 2 never came: request 3 knows of no such call, nor waits for that request.
    const three = await lines.take(T, { n: 3, busy: [String(one.call?.id)] });
    assert.equal(three.call?.id, two.call?.id);
    // Sent before it, and late: it waits for request 3 as far as it knows, and takes nothing from it.
    const late = lines.take(T, { n: 2, polls: [], busy: [String(one.call?.id)] });
    // The same request again, its connection broken: what it was handed goes with it.
    const again = await lines.take(T, { n: 3, busy: [String(one.call?.id)] });
    assert.equal(again.call?.id, two.call?.id);
    void lines.take(T, { n: 4, answer: one.call?.id, head: { ok: 1 } });
    void lines.take(T, { n: 5, answer: again.call?.id, head: { ok: 2 } });
    assert.deepEqual([(await a).head, (await b).head], [{ ok: 1 }, { ok: 2 }]);
    lines.close(T);
    assert.deepEqual(await late, {});
  });

  test("the news goes with whatever is answered next, the newest alone, once", async () => {
    const { lines } = open();
    lines.tell(T, { state: "nobody hears this" });
    assert.equal(lines.held(T), false);
    lines.open(T, { state: "look" });
    lines.tell(T, { state: "asked" });
    const first = await lines.take(T, { n: 1 });
    assert.deepEqual(first.news?.what, { state: "asked" });
    const next = lines.take(T, { n: 2, seen: first.news?.v });
    lines.tell(T, { state: "copying" });
    assert.deepEqual((await next).news?.what, { state: "copying" });
    lines.close(T);
  });

  test("a line nobody holds is said, and that it is held again; one that is stopped asks no more", async () => {
    const { lines, ask, said, stop } = open({ quietMs: 80 });
    const asked = ask({ op: "a" });
    await until(() => said.length === 1, "the silence said");
    assert.deepEqual(said[0], [false, "it does not hold its line"]);
    const got = await lines.take(T, { n: 1 });
    void lines.take(T, { n: 2, answer: got.call?.id, head: {} });
    await asked;
    assert.equal(said.at(-1)?.[0], true);
    lines.close(T);
    const other = assert.rejects(ask({ op: "b" }), /the move was stopped/);
    stop.abort(new Error("the move was stopped"));
    await other;
    await assert.rejects(ask({ op: "c" }), /the move was stopped/);
  });

  test("with nothing to say, a request is answered after a while", async () => {
    const { lines } = open({ waitMs: 30 });
    assert.deepEqual(await lines.take(T, { n: 1 }), {});
  });
});
