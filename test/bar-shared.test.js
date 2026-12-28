// @ts-check
// What the desktop's left bar shares with the phone's app beside src/ui/rules/: where the chats stand as Now moves
// (lib/now-place.js), a row's words and its machine (lib/bar-rows.js), the timeline's sections, a project's menu
// (lib/bar-menus.js) — and that none of it reaches the page, so the app takes it as it is.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DONE_SHOWN, QUIET_MS } from "../src/ui/harness/lib/now.js";
import { clearedPlaces, placedRows, settlePlaces, wantedIn } from "../src/ui/harness/lib/now-place.js";
import { awayLine, factThere, machineUnder, noneThereWords, runsOn, standsWords } from "../src/ui/harness/lib/bar-rows.js";
import { projectMenuItems } from "../src/ui/harness/lib/bar-menus.js";
import { byTimeSections } from "../src/ui/harness/lib/labels.js";
import { STACK_MARKS, foldedMarkOf, markOf, stackOf } from "../src/ui/rules/marks.js";

const LIB = new URL("../src/ui/harness/lib/", import.meta.url);

// (fails before: yes — now.js and desk.js reached the page's elements, its server and its feed through lib/side.js)
test("what the phone's app takes of the desktop reaches no element, no server call and no feed of the page", () => {
  const page = /\/ui\/(?:lib\/dom|harness\/lib\/(?:api|bus|page-shown|ui))\.js$/;
  for (const f of ["now.js", "now-place.js", "desk.js", "side-row.js", "card-look.js", "agent-words.js", "bar-rows.js", "bar-menus.js", "chat-menu.js", "labels.js", "makers.js", "move-on.js", "icons.js"]) {
    /** How each file was reached. @type {Map<string, string[]>} */
    const seen = new Map([[new URL(f, LIB).href, [f]]]);
    for (const [at, way] of seen) {
      assert.doesNotMatch(at, page, way.join(" > "));
      const code = readFileSync(new URL(at), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      for (const [, from] of code.matchAll(/^(?:import|export)\b[^;]*?\bfrom\s+"(\.[^"]+)"/gm)) {
        const to = new URL(from, at).href;
        if (!seen.has(to)) seen.set(to, [...way, from]);
      }
    }
    assert.ok(seen.size > 0, f);
  }
});

describe("where the chats stand as Now moves", () => {
  const T = 1_800_000_000_000;
  /** @param {string} chain @param {any} [more] @returns {any} */
  const row = (chain, more = {}) => ({ key: chain, chain, thread: null, group: "done", at: T, under: [], ...more });
  /** Chats by id: `lead` with the thread `t1`, the rest alone. @param {string} c */
  const chats = (c) => /** @type {any} */ ({ lead: { threads: ["t1"] }, t1: { threadOf: "lead" }, a: {}, b: {} })[c] || null;
  const facts = { chats, holds: () => true, gone: (/** @type {string} */ c) => !chats(c), opened: null, home: null, open: true, until: 0, now: T };
  const none = { placed: new Map(), withLead: new Map() };
  const settle = (/** @type {any} */ was, /** @type {string[]} */ wanted, /** @type {any} */ o = {}) => settlePlaces(was, { ...facts, wanted: new Set(wanted), ...o });

  test("those with a row of their own: what needs you, what works, Done's newest three, all of it once Earlier is pressed", () => {
    const done = ["d1", "d2", "d3", "d4"].map((c) => row(c));
    const g = { needs: [row("n", { group: "needs" }), row("x", { group: "needs", thread: "t9" })], works: [row("w", { group: "works" }), row("s", { group: "works", space: { project: "p", name: "Pulse" } })], done };
    assert.equal(DONE_SHOWN, 3);
    assert.deepEqual([...wantedIn(g, false)], ["n", "w", "d1", "d2", "d3"], "an agent's row and a Space's place no chat");
    assert.deepEqual([...wantedIn(g, true)], ["n", "w", "d1", "d2", "d3", "d4"]);
  });

  test("a lead brings its threads; its row gone, all of them stay a quiet minute, then go home", () => {
    const came = settle(none, ["lead"]);
    assert.deepEqual([[...came.placed], [...came.withLead], came.moved, came.again], [[["lead", 0]], [["t1", "lead"]], true, null]);
    const quiet = settle(came, []);
    assert.deepEqual([[...quiet.placed], quiet.moved, quiet.again], [[["lead", T]], false, T + QUIET_MS], "it stands still, and the next look is when its minute runs out");
    const went = settle(quiet, [], { now: T + QUIET_MS });
    assert.deepEqual([went.placed.size, went.withLead.size, went.moved], [0, 0, true]);
  });

  test("a chat placed before it was known as a thread stands by its lead; one that left the bar stands nowhere", () => {
    const s = settle({ placed: new Map([["t1", 0], ["lead", T - 5], ["gone", T - 5]]), withLead: new Map() }, ["lead"]);
    assert.deepEqual([[...s.placed], [...s.withLead]], [[["lead", 0]], [["t1", "lead"]]]);
  });

  test("while a finger is down or the pointer rests on the list, none comes or goes, and it looks again as that ends", () => {
    const s = settle({ placed: new Map([["a", T - QUIET_MS]]), withLead: new Map() }, ["b"], { until: T + 900 });
    assert.deepEqual([[...s.placed.keys()], s.moved, s.again], [["a"], false, T + 900]);
  });

  test("the chat open stays until it is left, and one sent home goes at once; folded, Now holds none", () => {
    const was = { placed: new Map([["a", T - QUIET_MS], ["b", T - 1]]), withLead: new Map() };
    assert.deepEqual([...settle(was, [], { opened: "a" }).placed.keys()], ["a", "b"]);
    assert.deepEqual([...settle(was, [], { opened: "a", home: "b" }).placed.keys()], ["a"]);
    assert.deepEqual([...settle(was, ["a"], { open: false }).placed.keys()], []);
  });

  test("it draws what stands here, and under Done those that stay with no row of their own, newest first", () => {
    const g = { needs: [row("a", { group: "needs" })], works: [], done: [row("elsewhere"), row("b", { at: T - 9 })] };
    const placed = new Map([["a", 0], ["b", 0], ["c", T - 3]]);
    const drawn = placedRows(g, { placed, here: (r) => placed.has(r.chain), stayOf: (c, since) => row(c, { at: since, stay: true }), chats: (c) => (placed.has(c) ? {} : null), made: (c) => row(c) });
    assert.deepEqual([drawn.needs, drawn.works, drawn.done].map((rows) => rows.map((r) => r.chain)), [["a"], [], ["c", "b"]]);
  });

  test("Done's Clear sends Done's chats and those that stay home at the next look, and no chat at work", () => {
    const cleared = clearedPlaces(new Map([["d", 0], ["stays", T], ["works", 0]]), [row("d"), row("not here")]);
    assert.deepEqual([...cleared], [["d", -Infinity], ["stays", -Infinity], ["works", 0]]);
  });
});

test("one badge a row, by how its chat stands; a folded lead says nothing of a thread that only finished", () => {
  assert.deepEqual(["needs", "works", "failed", "unread", ""].map((as) => markOf(/** @type {any} */ (as))), [
    { run: false, badge: "needs" }, { run: true, badge: null }, { run: false, badge: "err" }, { run: false, badge: "unr" }, { run: false, badge: null },
  ]);
  assert.deepEqual(["failed", "unread"].map((as) => foldedMarkOf(/** @type {any} */ (as)).badge), ["err", null]);
});

test("a folded project shows those that wait first, then those at work, three at most, and how many more", () => {
  const chats = ["works", "", "needs", "works", "unread", "works", "needs"].map((as, i) => ({ i, as }));
  const stack = stackOf(chats, (c) => c.as);
  assert.equal(STACK_MARKS, 3);
  assert.deepEqual([stack?.shown.map((c) => c.i), stack?.more, stack?.waits, stack?.works], [[2, 6, 0], 2, 2, 3]);
  assert.equal(stackOf([{ as: "unread" }, { as: "" }], (c) => c.as), null);
});

describe("a row's words and its machine", () => {
  const mac = { id: "mac", name: "Sam's MacBook", icon: "laptop", color: "blue", status: "online", refused: false };
  const box = { id: "box", name: "Workstation", icon: "server", color: "teal", status: "offline", refused: false };
  const here = { id: "pc", name: "Desk", icon: "monitor", color: "green", machine: "pc" };
  const names = new Map([["mac", "MacBook"]]);

  test("what it does: what it asks or the call it is in, else how it stands", () => {
    assert.deepEqual([standsWords("needs", "asks: Which file?"), standsWords("needs"), standsWords("works"), standsWords("failed", "unsaid"), standsWords("unread"), standsWords("")], ["asks: Which file?", "waits for you", "working", "failed", "finished · unread", "idle"]);
    const now = { needs: [{ key: "k", fact: "wants to run npm test" }], works: [] };
    assert.deepEqual([factThere({ key: "k" }, "needs", now), factThere({ key: "other" }, "works", now), factThere({ key: "k" }, "", now), factThere({ key: "k" }, "needs", null)], ["wants to run npm test", "working", "idle", "waits for you"]);
  });

  test("the machine it runs on, by its short name; off where it does not answer; none for this computer's own", () => {
    const desk = { here, machines: [mac, box] };
    const on = { id: "mac", name: "MacBook", icon: "laptop", color: "blue" };
    assert.deepEqual(runsOn({ machine: mac }, desk, names), on);
    assert.deepEqual(runsOn({ machine: mac, runsOn: { machine: { id: "box" }, state: "works" } }, desk, names), { id: "box", name: "Workstation", icon: "server", color: "teal", off: true });
    assert.equal(runsOn({}, desk, names), null);
    assert.deepEqual(runsOn({ away: { standing: "held", to: { id: "pc" } } }, desk, names), { id: "pc", name: "Desk", icon: "monitor", color: "green", going: true });
    assert.equal(runsOn({ machine: mac, runsOn: { machine: { id: "pc" }, state: "works" } }, desk, names), null);
    // A phone is no machine of theirs: each row names its own.
    assert.deepEqual(runsOn({ machine: mac }, { machines: [mac] }, names), on);
    assert.deepEqual(runsOn({ machine: mac, away: { standing: "given", to: { id: "gone", name: "Old laptop" } } }, { machines: [mac] }, names), { id: "gone", name: "Old laptop", icon: "monitor", color: "" });
  });

  test("under a chat on the same machine its icon alone", () => {
    const on = { id: "mac", name: "MacBook", icon: "laptop", color: "blue" };
    assert.deepEqual([machineUnder(on, on), machineUnder(on, { ...on, id: "box" }), machineUnder(on, null), machineUnder(null, on)], [{ ...on, quiet: true }, on, on, null]);
  });

  test("where one that left went, and why its word is old", () => {
    assert.equal(awayLine({ away: { standing: "held", to: { name: "MacBook" } } }), "going to MacBook");
    assert.equal(awayLine({ live: { machine: box } }), "on Workstation · offline");
  });

  test("why a machine's list is empty", () => {
    assert.deepEqual([noneThereWords({ chats: 0, gone: true, pinned: false }), noneThereWords({ chats: 2, gone: true, pinned: false }), noneThereWords({ chats: 2, gone: false, pinned: true }), noneThereWords({ chats: 2, gone: false, pinned: false })],
      ["No chats there yet", "Its chats moved to another machine", "Its chats stand in Now or under Pinned", "Its chats stand in Now"]);
  });
});

test("by time: the sections newest first, each in the list's order, an empty one left out", () => {
  const day = (/** @type {number} */ ago) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ago, 12).toISOString(); };
  const rows = [{ n: "old", when: "2001-02-03" }, { n: "b", when: day(0) }, { n: "none", when: null }, { n: "y", when: day(1) }, { n: "a", when: day(0) }];
  assert.deepEqual(byTimeSections(rows, (r) => r.when).map((s) => [s.name, s.rows.map((r) => r.n)]), [["Today", ["b", "a"]], ["Yesterday", ["y"]], ["Older", ["old", "none"]]]);
});

describe("a project's menu", () => {
  /** @type {any} */
  const acts = Object.fromEntries(["openSpace", "makeSpace", "bringBack", "places", "copyPath", "deleteSpace", "archive", "remove"].map((k) => [k, () => k]));
  const said = (/** @type {any} */ p, a = acts) => projectMenuItems(p, a).filter((i) => i?.label).map((i) => [i.label, i.onClick()]);

  test("with a Space it opens and deletes it; with none it opens the page, makes one, and brings a deleted one back", () => {
    const rest = [["Folders and worktrees…", "places"], ["Copy path", "copyPath"]];
    const end = [["Archive project", "archive"], ["Delete project", "remove"]];
    assert.deepEqual(said({ real: true, space: true, back: false }), [["Open its Space", "openSpace"], ...rest, ["Delete Space…", "deleteSpace"], ...end]);
    assert.deepEqual(said({ real: true, space: false, back: false }), [["Open its page", "openSpace"], ["Make a Space", "makeSpace"], ...rest, ...end]);
    assert.deepEqual(said({ real: true, space: false, back: true }), [["Open its page", "openSpace"], ["Make a Space", "makeSpace"], ["Bring back its Space", "bringBack"], ...rest, ...end]);
  });

  test("the chats of no project have their path alone; a side leaves out what it cannot do", () => {
    assert.deepEqual(said({ real: false, space: false, back: false }), [["Copy path", "copyPath"]]);
    assert.deepEqual(said({ real: true, space: true, back: false }, { archive: acts.archive, remove: acts.remove }), [["Archive project", "archive"], ["Delete project", "remove"]]);
  });
});
