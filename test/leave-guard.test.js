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

// (fails before: yes — the review of 12-10: each Edit on a skill's page left its holder behind once the page went)
test("a holder whose page has gone is let go with it", async () => {
  const page = { isConnected: true };
  let asked = 0;
  const release = holdLeave({ holds: () => true, ask: async () => (asked++, false), page });
  try {
    assert.equal(leaveHeld(), true);
    page.isConnected = false;
    assert.equal(leaveHeld(), false);
    page.isConnected = true;
    assert.equal(leaveHeld(), false, "gone for good: the page that comes back is another's");
    assert.equal(await mayLeave(), true);
    assert.equal(asked, 0);
  } finally {
    release();
  }
});

// (fails before: yes — the review of 12-10: the page's address was put over the entry Back went to, rewriting it, and
// Discard pushed the route as a new entry; a link kept left two entries of the page)
test("held, a route is undone the way it came and taken again the same way: Back and Forward step back, a new entry is stepped back from, a replaced one is put back", async () => {
  let holds = true;
  /** @type {((go: boolean) => void)[]} */
  const asked = [];
  const release = holdLeave({ holds: () => holds, ask: () => new Promise((answer) => asked.push((go) => { if (go) holds = false; answer(go); })) });
  /** @type {string[]} */
  const did = [];
  /** @param {any} how */
  const io = (how) => ({ how: () => how, step: (/** @type {number} */ n) => void did.push(`step ${n}`), go: (/** @type {string} */ h) => void did.push(`go ${h}`), swap: (/** @type {string} */ u) => void did.push(`swap ${u}`), replace: (/** @type {string} */ u) => void did.push(`replace ${u}`) });
  const LIST = "http://127.0.0.1:20300/#/library/skills";
  try {
    // Back, two entries: stepped forward again; the hashchange that brings the page back is the guard's own, heard once.
    assert.equal(routeMayApply({ oldURL: PAGE, newURL: LIST }, io({ type: "traverse", steps: -2, url: LIST })), false);
    assert.deepEqual(did, ["step 2"]);
    assert.equal(routeMayApply({ oldURL: LIST, newURL: PAGE }, io(null)), false, "the page is shown already");
    assert.equal(asked.length, 1, "asked once");
    asked[0](false);
    await flush();
    assert.deepEqual(did, ["step 2"], "Keep editing: the history as it was");
    // A link: stepped back from, pushed again once let go.
    did.length = 0;
    routeMayApply({ oldURL: PAGE, newURL: "http://127.0.0.1:20300/#/task/c1" }, io({ type: "push", steps: 0, url: "" }));
    routeMayApply({ oldURL: "http://127.0.0.1:20300/#/task/c1", newURL: PAGE }, io(null));
    await flush();
    asked[1](false);
    await flush();
    assert.deepEqual(did, ["step -1"]);
    // Replaced: the page's address put back; let go, replaced again.
    did.length = 0;
    routeMayApply({ oldURL: PAGE, newURL: "http://127.0.0.1:20300/#/task/c2" }, io({ type: "replace", steps: 0, url: "" }));
    await flush();
    asked[2](false);
    await flush();
    assert.deepEqual(did, [`replace ${PAGE}`]);
    // Forward, let go: stepped back, then forward again once the holder lets go.
    did.length = 0;
    routeMayApply({ oldURL: PAGE, newURL: LIST }, io({ type: "traverse", steps: 1, url: LIST }));
    routeMayApply({ oldURL: LIST, newURL: PAGE }, io(null));
    await flush();
    asked[3](true);
    await flush();
    assert.deepEqual(did, ["step -1", "step 1"]);
    assert.equal(routeMayApply({ oldURL: PAGE, newURL: LIST }, io(null)), true, "let go: the route applies");
    // A link, let go: pushed again.
    holds = true;
    did.length = 0;
    routeMayApply({ oldURL: PAGE, newURL: "http://127.0.0.1:20300/#/task/c1" }, io({ type: "push", steps: 0, url: "" }));
    routeMayApply({ oldURL: "http://127.0.0.1:20300/#/task/c1", newURL: PAGE }, io(null));
    await flush();
    asked[4](true);
    await flush();
    assert.deepEqual(did, ["step -1", "go #/task/c1"]);
    // Replaced, let go: replaced again.
    holds = true;
    did.length = 0;
    routeMayApply({ oldURL: PAGE, newURL: "http://127.0.0.1:20300/#/task/c2" }, io({ type: "replace", steps: 0, url: "" }));
    await flush();
    asked[5](true);
    await flush();
    assert.deepEqual(did, [`replace ${PAGE}`, "swap http://127.0.0.1:20300/#/task/c2"]);
  } finally {
    release();
  }
});
