// @ts-check
// A page's unsaved work holds a new route back (lib/leave-guard.js, app.js's hashchange): the address is put back to the
// page still shown, the page asks in its own words, and the route is taken again once it lets its work go.
// (fails before: yes — the owner's of 12-10: a route away from a skill's page threw away its SKILL.md being written)
import { test } from "node:test";
import assert from "node:assert/strict";
import { holdLeave, leaveHeld, mayLeave, routeMayApply } from "../src/ui/harness/lib/leave-guard.js";

const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
const PAGE = "http://127.0.0.1:20300/#/library/skills/game-rules";

test("nothing held: the route applies at once, the address left as it is", () => {
  /** @type {string[]} */
  const put = [];
  assert.equal(routeMayApply({ oldURL: PAGE, newURL: "http://127.0.0.1:20300/#/chat/c1" }, { replace: (u) => put.push(u), go: () => assert.fail("no route taken again") }), true);
  assert.deepEqual(put, []);
});

test("held: the address goes back to the page, the holder asks; kept, nothing more; let go, the route is taken again", async () => {
  let holds = true;
  /** @type {((go: boolean) => void)[]} */
  const asked = [];
  const release = holdLeave({ holds: () => holds, ask: () => new Promise((done) => asked.push((go) => { if (go) holds = false; done(go); })) });
  try {
    /** @type {string[]} */
    const put = [];
    /** @type {string[]} */
    const went = [];
    const io = { replace: (/** @type {string} */ u) => void put.push(u), go: (/** @type {string} */ h) => void went.push(h) };
    assert.equal(routeMayApply({ oldURL: PAGE, newURL: "http://127.0.0.1:20300/#/chat/c1" }, io), false);
    assert.deepEqual(put, [PAGE], "the page's address, while it asks");
    await flush();
    asked[0](false);
    await flush();
    assert.deepEqual(went, [], "kept: the page stays");
    assert.equal(leaveHeld(), true);
    // Asked again, let go: the route asked is taken; an address with no hash is the home route's.
    routeMayApply({ oldURL: PAGE, newURL: "http://127.0.0.1:20300/" }, io);
    await flush();
    asked[1](true);
    await flush();
    assert.deepEqual(went, ["#"]);
    assert.equal(leaveHeld(), false);
    assert.equal(await mayLeave(), true, "nothing held asks nothing");
    assert.equal(asked.length, 2);
  } finally {
    release();
  }
});

test("a holder let go holds nothing, whatever it says", () => {
  const release = holdLeave({ holds: () => true, ask: async () => false });
  assert.equal(leaveHeld(), true);
  release();
  assert.equal(leaveHeld(), false);
});
