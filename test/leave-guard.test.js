// @ts-check
// A page's unsaved work holds a new route back (lib/leave-guard.js, app.js's hashchange): the address is put back to the
// page still shown, the page asks in its own words, and the route is taken again once it lets its work go.
// (fails before: yes — the owner's of 12-10: a route away from a skill's page threw away its SKILL.md being written)
import { test } from "node:test";
import assert from "node:assert/strict";
import { holdLeave, leaveHeld, leaving, mayLeave, routeMayApply } from "../src/ui/harness/lib/leave-guard.js";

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

// (fails before: yes — the review of 12-10: a chat opened from the left bar over the Library switched the chat first, and
// Keep editing put the address alone back)
test("an act that goes from the page: done at once where nothing is held; held, done only once the holder lets go", async () => {
  /** @type {string[]} */
  const done = [];
  assert.equal(await leaving(() => done.push("free")), true);
  assert.deepEqual(done, ["free"]);
  let holds = true;
  /** @type {((go: boolean) => void)[]} */
  const asked = [];
  const release = holdLeave({ holds: () => holds, ask: () => new Promise((answer) => asked.push((go) => { if (go) holds = false; answer(go); })) });
  try {
    const kept = leaving(() => done.push("kept"));
    await flush();
    assert.deepEqual([asked.length, done], [1, ["free"]], "asked before anything is done");
    asked[0](false);
    assert.equal(await kept, false);
    assert.deepEqual(done, ["free"], "Keep editing: nothing done");
    const went = leaving(() => done.push("went"));
    await flush();
    asked[1](true);
    assert.equal(await went, true);
    assert.deepEqual(done, ["free", "went"]);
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
