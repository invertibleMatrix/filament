// @ts-check
// The order a turn's parts stand in, for the conversation and the phone's app alike (lib/turn-order.js): laid out here
// by the module alone, each part drawn as its name, as the phone draws it with no page. That the desktop's timeline
// stands in the same order is held by the tests that draw it (picture-in-place, steer-in-place, woke-reply,
// held-card-in-turn, thread-letters, check-line-in-place).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { alignEvents } from "../src/ui/harness/lib/labels.js";
import { afterRound, archivedSegments, boxCell, boxesOf, boxSegment, compactedSegment, heldRounds, laidOut, placeBoxes, receiptsIn, roundsToDraw, threadCardsOf, turnFiles, underWork, unplaced } from "../src/ui/harness/lib/turn-order.js";
import { pageFree } from "./helpers/page-free.js";

const T0 = Date.UTC(2026, 11, 29, 9, 0);
/** A block of the reply. @param {string} text @param {string} [type] */
const say = (text, type = "text") => ({ kind: "block", block: { type, text }, name: text });
/** A round of a run's log at `T0 + at`, after `before` of the reply's blocks, with a command. @param {number} r @param {number} before @param {number} [at] @param {any[]} [more] */
const round = (r, before, at = r * 1000, more = []) => [
  { type: "round-start", round: r, blocksBefore: before, ts: T0 + at },
  { type: "tool-start", round: r, id: `c${r}`, name: "bash", args: { command: `cmd ${r}` }, ts: T0 + at + 50 },
  { type: "tool-end", round: r, id: `c${r}`, name: "bash", ok: true, ts: T0 + at + 400 },
  ...more,
];

/**
 * A turn's segments placed with no page: each box by its calls, each other part by its name.
 * @param {any} turn @param {any[]} events @param {{ live?: boolean, answered?: (b: any) => boolean, hides?: (round: number) => boolean }} [o]
 */
function place(turn, events, { live = false, answered = () => true, hides = () => false } = {}) {
  const al = (turn.aligned = alignEvents(events));
  turn.segments = unplaced(turn.segments);
  const { byRound, here } = receiptsIn(turn, al);
  const drawn = roundsToDraw(byRound, live);
  const held = heldRounds(turn, al, answered);
  const threads = threadCardsOf(turn, al);
  placeBoxes(turn.segments, al.byRound, boxesOf(turn.segments, byRound, drawn, live, { held, threads }), (rounds) => {
    const { cell, own } = boxCell(rounds, byRound);
    const pics = rounds.flatMap((r) => [...al.byRound.get(r).visuals.map((/** @type {any} */ x) => ({ kind: "visual", round: r, name: `visual ${x.title}` })), ...al.byRound.get(r).artifacts.map((/** @type {any} */ x) => ({ kind: "artifact", round: r, name: `page ${x.title}` }))]);
    const shows = !rounds.every(hides);
    if (!shows && !pics.length && !own.length) return null;
    const box = { ...boxSegment(rounds, al.byRound, byRound), name: `[${[...cell.order, ...cell.marks.map((/** @type {any} */ m) => m.description)].join(" ")}]` };
    return [...(shows ? [box] : []), ...pics, ...own.map((k) => ({ ...compactedSegment(k, rounds.at(-1) || 0), name: "compacted" }))];
  });
  for (const b of turn.boundariesAfter || []) {
    const r = held.get(b.id);
    const at = r == null ? -1 : afterRound(turn.segments, r);
    if (at >= 0) turn.segments.splice(at, 0, { kind: "hold", round: r, name: `answered ${b.id}` });
  }
  for (const c of threads) turn.segments.splice(afterRound(turn.segments, c.round, true), 0, { kind: "thread", round: c.round, name: c.key });
  return { al, here };
}
const names = (/** @type {readonly any[]} */ segs) => segs.map((s) => s.name);

test("the order of a turn is page-free, as the phone needs it", () => {
  pageFree("turn-order.js");
});

describe("where a round's work stands among the words", () => {
  test("a box after its round's own words and before the next round's; rounds with nothing said between them share one", () => {
    const turn = { segments: [say("First."), say("Then."), say("Done.")] };
    place(turn, [...round(0, 0), ...round(1, 1), ...round(2, 2), ...round(3, 2), { type: "round-start", round: 4, blocksBefore: 2 }]);
    assert.deepEqual(names(turn.segments), ["First.", "[c0]", "Then.", "[c1 c2 c3]", "Done."]);
  });

  test("a box, then the pictures and pages its rounds made, then its agent's own compaction; the next box after them all", () => {
    const turn = { segments: [say("Drawing.")] };
    place(turn, [
      ...round(0, 0, 0, [{ type: "visual", round: 0, id: "v1", title: "flow", bytes: 3 }, { type: "artifact", round: 0, id: "a1", name: "board", v: 1, title: "board" }, { type: "compaction", round: 0, own: true, tokensBefore: 9, tokensAfter: 1, ms: 40, ts: T0 + 500 }]),
      ...round(1, 1), { type: "compaction", round: 1, own: true, ts: T0 + 1500 }, ...round(2, 1),
    ]);
    assert.deepEqual(names(turn.segments), ["Drawing.", "[c0]", "visual flow", "page board", "compacted", "[c1]", "compacted", "[c2]"]);
    const line = turn.segments.find((s) => s.kind === "compacted");
    assert.deepEqual([line?.at, line?.ms, line?.round], [T0 + 500, 40, 0], "when it ran, for the folds' times");
  });

  test("a round whose calls all stand apart leaves no empty box, and the words after it are not the words before it going on", () => {
    const turn = { segments: [say("One."), say("Two.")] };
    place(turn, [...round(0, 0), ...round(1, 1)], { hides: (r) => r === 0 });
    assert.deepEqual(names(turn.segments), ["One.", "Two.", "[c1]"]);
    assert.deepEqual(turn.segments.map((s) => !!s.parted), [false, true, false]);
  });

  test("placed again with more work, the turn's words keep their place and nothing is placed twice", () => {
    const turn = { segments: [say("One."), say("Two.")] };
    const first = [...round(0, 0), { type: "round-start", round: 1, blocksBefore: 1 }];
    place(turn, first, { live: true });
    assert.deepEqual(names(turn.segments), ["One.", "[c0]", "Two."]);
    place(turn, [...round(0, 0), ...round(1, 1)], { live: true });
    assert.deepEqual(names(turn.segments), ["One.", "[c0]", "Two.", "[c1]"]);
  });

  test("a round draws with a call, a snapshot, a note or a picture; one that said words alone draws no box", () => {
    const cell = { ...alignEvents([{ type: "round-start", round: 0, blocksBefore: 0 }]).byRound.get(0) };
    /** @param {any} o @param {boolean} [live] */
    const draws = (o, live = false) => roundsToDraw(new Map([[0, { ...cell, ...o }]]), live).length === 1;
    assert.equal(draws({}), false);
    for (const o of [{ order: ["c"] }, { snapshots: [{}] }, { plan: [{}] }, { detaches: [{}] }, { told: [{}] }, { vetoed: 1 }, { visuals: [{}] }, { artifacts: [{}] }, { steers: [{ read: true }] }]) assert.equal(draws(o), true, Object.keys(o)[0]);
    assert.equal(draws({ steers: [{ read: false }] }), false, "a message still waiting is no part of the work");
    assert.deepEqual([draws({ compacting: {} }, true), draws({ compacting: {} })], [true, false], "a compaction under way, while the turn runs");
  });

  test("whether a box only kept the turn's own record, and how many calls it holds", () => {
    const { byRound } = alignEvents([...round(0, 0), ...round(1, 0), { type: "round-start", round: 2, blocksBefore: 0 }, { type: "tool-start", round: 2, id: "p", name: "todo", card: { kind: "todo" } }, { type: "tool-end", round: 2, id: "p", name: "todo", ok: true }]);
    assert.deepEqual(boxSegment([0, 1], byRound), { kind: "cards", round: 0, last: 1, rounds: 2, calls: 2 });
    assert.equal(/** @type {any} */ (boxSegment([2], byRound)).records, true);
  });
});

describe("the turn's own cards, where each happened", () => {
  const events = [{ type: "run-start", ts: T0 }, ...round(0, 0, 1000), ...round(1, 0, 5000), { type: "round-start", round: 2, blocksBefore: 0, ts: T0 + 8000 }, { type: "run-end", ts: T0 + 9000, status: "done" }];
  const heldAt = (/** @type {string} */ id, /** @type {number} */ at) => ({ type: "held", id, at: T0 + at });
  const letter = (/** @type {string} */ id, /** @type {number} */ at) => ({ type: "letter", id, at: T0 + at });

  test("an answered card right after the round that asked; one still waiting, or asked before any call, not in the work", () => {
    const turn = { segments: [say("Done.")], boundariesAfter: [heldAt("a", 1500), heldAt("b", 6000), heldAt("early", 200)] };
    place(turn, events, { answered: (b) => b.id !== "b" });
    assert.deepEqual(names(turn.segments), ["[c0]", "answered a", "[c1]", "Done."]);
  });

  test("a thread's card after the round it came in, past an answered card; before the first call it heads the work; past the run's end it is not in it", () => {
    const turn = { segments: [say("Done.")], boundariesAfter: [heldAt("a", 1500), letter("l1", 1600), letter("l2", 1700), letter("first", 300), letter("late", 9500)] };
    place(turn, events);
    assert.deepEqual(names(turn.segments), ["letter:first", "[c0]", "answered a", "letter:l1", "letter:l2", "[c1]", "Done."]);
  });

  test("Filament's own lines join the notes of the round they came in, and say which they are", () => {
    const turn = { segments: [], boundariesAfter: [{ type: "subagent", event: "check", agentId: "k1", at: T0 + 1500, description: "checked" }, { type: "subagent", event: "check", agentId: "k2", at: T0 + 9500, description: "later" }] };
    const { here } = place(turn, events);
    assert.deepEqual([names(turn.segments), [...here]], [["[c0 checked]", "[c1]"], ["check:k1"]]);
  });
});

describe("the files a turn changed", () => {
  const { byRound } = alignEvents([{ type: "round-start", round: 0 }, { type: "tool-start", round: 0, id: "e", name: "edit", args: { path: "a.js" } }, { type: "tool-end", round: 0, id: "e", name: "edit", ok: true }]);
  const none = alignEvents([...round(0, 0), { type: "snapshot", round: 0 }]);
  test("one card once the turn has settled, none while it runs; a snapshot alone asks what changed", () => {
    assert.equal(turnFiles({ runId: "r" }, { byRound }, true), null);
    assert.deepEqual(turnFiles({ runId: "r" }, { byRound }, false), ["a.js"]);
    assert.deepEqual([turnFiles({ runId: "r" }, none, false), turnFiles({}, none, false), turnFiles({ runId: "r" }, alignEvents(round(0, 0)), false)], [[], null, null]);
  });
});

describe("a turn read from the archive", () => {
  const [one, two] = [say("One."), say("Two.")];
  /** @param {string[]} ids */
  const tools = (...ids) => ({ tools: ids.map((id) => ({ id })) });
  /** @param {any[]} parts @param {any} [o] */
  const read = (parts, o = {}) => archivedSegments([one, two], parts, {
    box: (p) => ({ kind: "cards", round: 0, name: `[${p.tools.map((/** @type {any} */ t) => t.id).join(" ")}]` }), visual: (x) => ({ kind: "visual", name: `visual ${x.id}` }), page: (x) => ({ kind: "artifact", name: `page ${x.call}` }), ...o });

  test("each box after the words that led to it, then what its calls drew and published", () => {
    const segs = read([tools("h"), { block: one.block }, tools("a", "b"), { block: two.block }, tools("c")], { drew: [{ id: "b" }], published: [{ call: "a" }, { call: "elsewhere" }] });
    assert.deepEqual(names(segs || []), ["[h]", "One.", "[a b]", "visual b", "page a", "Two.", "[c]"]);
  });
  test("a visual whose call is not read yet stands before the answer's words; nothing to add is null", () => {
    assert.deepEqual(names(read([], { drew: [{ id: "x" }] }) || []), ["One.", "visual x", "Two."]);
    assert.equal(read([{ block: one.block }]), null);
  });
});

describe("the turn laid out", () => {
  test("the work folds under the answer, on either side of a line where the agent compacted; while it runs it stands whole", () => {
    const turn = /** @type {any} */ ({ status: "done", segments: [say("Looking."), say("Done.")] });
    place(turn, [...round(0, 0), { type: "compaction", round: 0, own: true, ts: T0 + 600 }, ...round(1, 1), { type: "round-start", round: 2, blocksBefore: 1 }]);
    const s = laidOut(turn, { live: false });
    assert.deepEqual([names(s.parts.head), s.parts.after.map((p) => [p.line?.name, names(p.segs)]), /** @type {any} */ (s.lastText)?.name], [["Looking.", "[c0]"], [["compacted", ["[c1]"]]], "Done."]);
    const live = laidOut(turn, { live: true });
    assert.deepEqual([names(live.parts.head), live.parts.after], [["Looking.", "[c0]", "compacted", "[c1]"], []]);
    assert.deepEqual(laidOut(turn, { live: false, folds: false }).parts.after, [], "a turn drawn whole has no folds to split");
  });

  test("the note's copy is left out while the page says it, and its cards stand apart", () => {
    const [words, note, box] = [say("Two callers."), say("May I edit?"), { kind: "apart", name: "proposal" }];
    const turn = { status: "paused", paused: { question: "May I edit?" }, note: { kind: "permission", text: "May I edit?" }, segments: [{ kind: "cards", name: "[c0]" }, words, note, box] };
    const s = laidOut(turn, { live: false });
    assert.deepEqual([names(s.parts.head), /** @type {any} */ (s.lastText)?.name, names(s.apart), turn.segments.length], [["[c0]"], "Two callers.", ["proposal"], 4]);
  });

  test("under the work: the person's messages over the settled answer and under a running turn's newest work, the footer last", () => {
    assert.deepEqual(underWork(false), ["memory", "steers", "lead", "pictures", "apart", "earlier", "answer", "after", "notices", "orders", "waits", "tree", "shim", "unused", "offer", "closing", "foot"]);
    assert.deepEqual(underWork(true), ["memory", "lead", "pictures", "apart", "earlier", "answer", "after", "notices", "orders", "steers", "lost", "waits", "tree", "shim", "unused", "offer", "closing", "foot"]);
  });
});
