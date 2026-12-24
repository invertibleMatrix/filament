// @ts-check
// A chat's way back into the project it left, which changed on both machines (app/project-return.js), whatever breaks:
// killed at every write that says how it stands, the disks full from it on, the network cut (helpers/broken-move.js). It
// ends as on a day when nothing broke: the chat's version in place, this machine's own kept once, and named.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { anthropicReply, fakeUpstream } from "./helpers/app.js";
import { PAIRS, PARTS, broken, each, pair, partOf } from "./helpers/broken-move.js";

describe("a chat's way back, whatever breaks", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {import("./helpers/broken-move.js").Two[]} */
  const pairs = [];
  /** What the machine it goes from passes on the way, and the one it comes back to. @type {{ from: string[], to: string[] }} */
  const passed = { from: [], to: [] };

  before(async () => {
    up = await fakeUpstream(async (c) => (c.kind === "anthropic" ? anthropicReply("OK", { model: "m-1" }) : undefined));
    pairs.push(...(await Promise.all(Array.from({ length: PAIRS }, () => pair(up.url)))));
    const [two] = pairs;
    assert.deepEqual(await broken(two, "whole", {}, { back: true }), []);
    Object.assign(passed, { from: two.there.points(), to: two.here.points() });
  });
  after(async () => {
    await Promise.all(pairs.flatMap((p) => [p.here.stop(), p.there.stop()]));
    await up?.close();
  });
  /** Each point of each once, the last of one with the middle of the other. @param {string[]} from @param {string[]} to */
  const both = (from, to) => Array.from({ length: Math.max(from.length, to.length) }, (_, i) => ({ here: from[i] ?? "", there: to[(i + (to.length >> 1)) % to.length] }));

  for (const side of ["before", "after"])
    for (const part of PARTS)
      test(`both machines killed just ${side} every write that says how it stands, ${part} of ${PARTS.length}`, async () => {
        for (const at of ["move opening 1", "joined 1", "commit 1", "owner here 1"]) assert.ok(passed.to.includes(`${side} ${at}`), at);
        const [from, to] = [passed.from, passed.to].map((ps) => ps.filter((p) => p.startsWith(side)));
        await each(pairs, partOf(both(from, to).map((f, i) => [`${side}${i}`, f]), part), { back: true });
      });
  for (const part of PARTS)
    test(`the disk of either full at every such write, ${part} of ${PARTS.length}`, async () => {
      const [from, to] = [passed.from, passed.to].map((ps) => ps.filter((p) => p.startsWith("before")));
      await each(pairs, partOf(both(from, to).map((full, i) => [`full${i}`, { full }]), part), { back: true });
    });
  test("the network cut again and again", async () => {
    await each(pairs, [2500, 7300, 12_100].map((cut, i) => [`cut${i}`, { cut }]), { back: true });
  });
});
