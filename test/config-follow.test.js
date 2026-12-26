// @ts-check
// What a page read of the configuration, kept in step with it as it stands (HarnessV4_Settings_Plan HS-D3,
// ui/lib/config-follow.js): a save heard on the events stream is read in, and a write of the page's own is never taken
// for someone else's — nor is someone else's swallowed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { followConfig } from "../src/ui/lib/config-follow.js";

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };

/** A page: the server's version, and what the follower read. */
function page() {
  const io = {
    server: 1,
    /** @type {number[]} */
    reloads: [],
    /** @type {(() => Promise<number | null>) | null} */
    reloadAs: null,
  };
  const follow = followConfig({
    reload: async () => {
      if (io.reloadAs) return io.reloadAs();
      io.reloads.push(io.server);
      return io.server;
    },
  });
  follow.loaded(1);
  return { io, follow };
}

test("a newer configuration is read as it is heard, and its version named; one the page holds is not read again", async () => {
  const { io, follow } = page();
  io.server = 3;
  follow.heard(3);
  await settle();
  assert.deepEqual(io.reloads, [3]);
  assert.equal(follow.base(), 3);
  follow.heard(3);
  await settle();
  assert.deepEqual(io.reloads, [3]);
});

test("a write of the page's own is its version; one heard while it is on its way waits for its answer", async () => {
  const { io, follow } = page();
  await follow.own(async () => {
    io.server = 2;
    follow.heard(2); // the stream can say the save before the save's own answer arrives
    await settle();
    assert.deepEqual(io.reloads, [], "not taken for someone else's while the page's write is on its way");
    follow.adopt(2);
  });
  await settle();
  assert.deepEqual([io.reloads, follow.base()], [[], 2]);
});

test("a write's version counts only when it follows straight on: a change between is read", async () => {
  const { io, follow } = page();
  await follow.own(async () => { io.server = 3; follow.heard(2); follow.heard(3); follow.adopt(3); });
  await settle();
  assert.deepEqual([io.reloads, follow.base()], [[3], 3]);
});

test("a read that fails (Filament restarting) stops there: no loop, the next version heard asks again", async () => {
  const { io, follow } = page();
  let tries = 0;
  io.reloadAs = async () => { tries++; throw new Error("ECONNREFUSED"); };
  follow.heard(2);
  await settle();
  assert.deepEqual([tries, follow.base()], [1, 1]);
  io.reloadAs = null;
  io.server = 3;
  follow.heard(3);
  await settle();
  assert.equal(follow.base(), 3);
});
