// @ts-check
// A chat's move into a clone of its project (app/project-clone.js), or home from one, whatever breaks: both machines
// killed at every write that says how it stands, the disks full from it on, the network cut (broken-move.js) — in the
// clone's own folder, and beside the person's work in it. What the person has in the clone is as it was.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { anthropicReply, fakeUpstream } from "./app.js";
import { PAIRS, PARTS, broken, each, pair, partOf } from "./broken-move.js";

/** @param {{ back: boolean }} way  `back`: home again */
export function cloneFaults({ back }) {
  for (const into of /** @type {const} */ (["in", "beside"]))
    describe(`a chat ${back ? "home from " : ""}${into === "in" ? (back ? "a clone's own folder" : "into a clone's own folder") : "beside a clone"}, whatever breaks`, () => {
      /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
      let up;
      /** @type {import("./broken-move.js").Two[]} */
      const pairs = [];
      /** What the machine it goes from passes on the way, and the one it goes to. @type {{ from: string[], to: string[] }} */
      const passed = { from: [], to: [] };
      /** The writes broken here: every one in the clone's own folder; beside it, which goes through the same ones, those its place is made and taken by. @param {string} p */
      const broke = (p) => into === "in" || / (arrival|folder|joined|owner here) /.test(p);
      const parts = into === "in" ? PARTS : [1];
      /** @type {typeof partOf} */
      const some = (faults, part) => (into === "in" ? partOf(faults, part) : faults);
      const o = { into, back };

      before(async () => {
        up = await fakeUpstream(async (c) => (c.kind === "anthropic" ? anthropicReply("OK", { model: "m-1" }) : undefined));
        pairs.push(...(await Promise.all(Array.from({ length: PAIRS }, () => pair(up.url)))));
        const [two] = pairs;
        assert.deepEqual(await broken(two, "whole", {}, o), []);
        const [from, to] = back ? [two.there.points(), two.here.points()] : [two.here.points(), two.there.points()];
        Object.assign(passed, { from, to });
      });
      after(async () => {
        await Promise.all(pairs.flatMap((p) => [p.here.stop(), p.there.stop()]));
        await up?.close();
      });
      /** Each point of each once, the last of one with the middle of the other. @param {string} [side] @returns {{ here: string, there: string }[]} */
      const both = (side = "") => {
        const [from, to] = [passed.from, passed.to].map((ps) => ps.filter((p) => p.startsWith(side) && broke(p)));
        return Array.from({ length: Math.max(from.length, to.length) }, (_, i) => ({ here: from[i] ?? "", there: to.length ? to[(i + (to.length >> 1)) % to.length] : "" }));
      };

      for (const part of parts)
        test(`both machines killed just before and just after ${into === "in" ? "every write that says how it stands" : "each write its place is made by"}, ${part} of ${parts.length}`, async () => {
          for (const at of ["owner here 1", ...(back ? ["joined 1"] : ["arrival 1", ...(into === "in" ? ["index 1"] : [])])])
            for (const side of ["before", "after"]) assert.ok(passed.to.includes(`${side} ${at}`), at);
          await each(pairs, some(both().map((f, i) => [`killed${i}`, f]), part), o);
        });
      for (const part of parts)
        test(`the disk of either full at every such write, ${part} of ${parts.length}`, async () => {
          await each(pairs, some(both("before").map((full, i) => [`full${i}`, { full }]), part), o);
        });
      test("the network cut again and again", async () => {
        await each(pairs, [2500, 7300, 12_100].map((cut, i) => [`cut${i}`, { cut }]), o);
      });
    });
}
