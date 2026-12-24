// @ts-check
// A chat's move to another machine (app/chat-handover.js), whatever breaks: each of two Filaments killed at every write
// that says how the move stands, just before it and just after, one after the other in the same move, their disks full
// from each such write on, and the network between them cut again and again (helpers/broken-move.js).
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { anthropicReply, fakeUpstream } from "./helpers/app.js";
import { PAIRS, PARTS, broken, chatIn, each, nextId, pair, partOf } from "./helpers/broken-move.js";
import { moveOver } from "./helpers/two-machines.js";
import { until } from "./helpers/wait.js";

describe("a chat's move, whatever breaks", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {import("./helpers/broken-move.js").Two[]} */
  const pairs = [];
  /** What each machine passes on the way. */
  const passed = { here: /** @type {string[]} */ ([]), there: /** @type {string[]} */ ([]) };

  before(async () => {
    up = await fakeUpstream(async (c) => (c.kind === "anthropic" ? anthropicReply("OK", { model: "m-1" }) : undefined));
    pairs.push(...(await Promise.all(Array.from({ length: PAIRS }, () => pair(up.url)))));
    const [two] = pairs;
    assert.deepEqual(await broken(two, "whole", {}), []);
    Object.assign(passed, { here: two.here.points(), there: two.there.points() });
  });
  after(async () => {
    await Promise.all(pairs.flatMap((p) => [p.here.stop(), p.there.stop()]));
    await up?.close();
  });

  for (const part of PARTS)
    test(`both machines killed at every write that says how it stands, ${part} of ${PARTS.length}`, async () => {
      for (const at of ["after move giving 1", "before owner given 1"]) assert.ok(passed.here.includes(at), at);
      for (const at of ["after move opening 1", "before commit 1", "before owner here 1"]) assert.ok(passed.there.includes(at), at);
      // Each point of each once, the last of one with the middle of the other.
      const most = Math.max(passed.here.length, passed.there.length), half = passed.there.length >> 1;
      await each(pairs, partOf(Array.from({ length: most }, (_, i) => [`game${i}`, { here: passed.here[i] ?? "", there: passed.there[(i + half) % passed.there.length] }]), part));
    });
  for (const side of /** @type {const} */ (["here", "there"]))
    test(`the disk full at every write that says how it stands: ${side}`, async () => {
      await each(pairs, passed[side].filter((p) => p.startsWith("before")).map((at, i) => [`full${side}${i}`, { full: { [side]: at } }]));
    });

  test("what was being opened is opened as that machine starts, the other one off", async () => {
    const [two] = pairs;
    const { here, there } = two;
    const chat = await chatIn(two, "alone");
    there.die("after move opening 1");
    const move = moveOver(two, nextId());
    const sheet = await move.look(chat.id, { folder: join(two.theirs, "alone") });
    await move.go(sheet.print);
    await there.dead();
    await here.kill();
    await there.start();
    const said = () => there.api(`/api/sessions/${chat.id}/turns`, { method: "POST", body: { content: "alone here", stream: false } });
    await until(async () => (await said()).status === 200, "the chat written there");
    await here.start();
    assert.equal((await here.api(`/api/sessions/${chat.id}/turns`, { method: "POST", body: { content: "and here?", stream: false } })).status, 410);
    await until(async () => (await (await here.api(`/api/moves/${move.transfer}`)).json()).state !== "given", "that this one hears of it", { timeoutMs: 30_000 });
  });

  test("killed as the project took its place, and cancelled then: nothing of it stays there", async () => {
    const [two] = pairs;
    const { here, there, theirs } = two;
    const chat = await chatIn(two, "halfway");
    const count = passed.there.filter((p) => p.startsWith("after folder")).length;
    assert.ok(count > 1, "a folder takes its place more than once");
    there.die("after folder 1");
    const move = moveOver(two, nextId());
    await move.go((await move.look(chat.id, { folder: join(theirs, "halfway") })).print);
    await there.dead();
    // A start tidies what a cleanup left of another move, too.
    mkdirSync(join(there.dataDir, "moves", "c".repeat(32)));
    writeFileSync(join(there.dataDir, "moves", "c".repeat(32), "copy.sqlite"), "");
    await move.cancel();
    await there.start();
    await until(() => ![here, there].some((m) => existsSync(join(m.dataDir, "moves", move.transfer))), "what was kept of it gone", { timeoutMs: 30_000 });
    assert.deepEqual(readdirSync(theirs).filter((f) => f.includes("halfway")), []);
    assert.equal(existsSync(join(there.dataDir, "moves", "c".repeat(32))), false);
    assert.equal((await here.api(`/api/sessions/${chat.id}/turns`, { method: "POST", body: { content: "still here", stream: false } })).status, 200);
  });

  test("the network cut again and again", async () => {
    await each(pairs, [900, 2500, 4100, 7300, 9700, 12_100].map((cut, i) => [`cut${i}`, { cut }]));
  });
});
