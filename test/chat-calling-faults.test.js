// @ts-check
// A chat asked for by the copy it left behind (app/chat-calling.js), whatever breaks: the machine that holds the line
// and the one that drives the move over it killed at every write that says how it stands, and the network cut
// (helpers/broken-move.js). It ends as on a day when nothing broke, the line held again by itself after each.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { anthropicReply, fakeUpstream } from "./helpers/app.js";
import { PAIRS, PARTS, broken, each, pair, partOf } from "./helpers/broken-move.js";

describe("a chat asked for over a line, whatever breaks", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {import("./helpers/broken-move.js").Two[]} */
  const pairs = [];
  /** What the machine it goes from passes on the way, and the one that asks for it. @type {{ from: string[], to: string[] }} */
  const passed = { from: [], to: [] };

  before(async () => {
    up = await fakeUpstream(async (c) => (c.kind === "anthropic" ? anthropicReply("OK", { model: "m-1" }) : undefined));
    pairs.push(...(await Promise.all(Array.from({ length: PAIRS }, () => pair(up.url)))));
    const [two] = pairs;
    assert.deepEqual(await broken(two, "whole", {}, { comes: true }), []);
    Object.assign(passed, { from: two.there.points(), to: two.here.points() });
  });
  after(async () => {
    await Promise.all(pairs.flatMap((p) => [p.here.stop(), p.there.stop()]));
    await up?.close();
  });

  for (const side of ["before", "after"])
    for (const part of PARTS)
      test(`both machines killed just ${side} every write that says how it stands, ${part} of ${PARTS.length}`, async () => {
        const [from, to] = [passed.from, passed.to].map((ps) => ps.filter((p) => p.startsWith(side)));
        assert.ok(from.length > 3 && to.length > 3, `${from} ${to}`);
        const faults = Array.from({ length: Math.max(from.length, to.length) }, (_, i) => ({ here: from[i] ?? "", there: to[(i + (to.length >> 1)) % to.length] }));
        await each(pairs, partOf(faults.map((f, i) => [`${side}${i}`, f]), part), { comes: true });
      });
  test("the network cut again and again", async () => {
    await each(pairs, [2500, 7300, 12_100].map((cut, i) => [`cut${i}`, { cut }]), { comes: true });
  });
});
