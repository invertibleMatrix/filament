// @ts-check
// A hand-over by its parts (src/app/sessions/reattach.js), the units: a block kept as words read back into its parts; what
// a summary's block keeps beside a hand-over; what a hand-over takes of that block, by who reads it; and which parts a
// session that holds some of them goes without (src/adapters/agents/context.js), the list of what is open among them
// (src/core/open-told.js). Acted out over whole chats in window-gate.test.js.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { againAfter, compacted, contextState, notHeldIn, padHeard, padsFor, partsHeard, stateOf } from "../src/adapters/agents/context.js";
import { blockOf, handoverFor, partKey, partsIn, reattachBlock, underHandover } from "../src/app/sessions/reattach.js";
import { openHeardIn, openIn } from "../src/core/open-told.js";
import { padText } from "../src/core/task-pad.js";

const PAD = padText(["The aim: ship the lexer"]);
const letters = [{ id: "lt_1", from: "Docs", subject: "The docs are in", turn: 2 }];
/** A block after a summary with a part of nearly each kind. @param {any} [more] */
const block = (more = {}) =>
  reattachBlock({
    files: [], theirRules: ["Plain words."], plan: [{ text: "Write the tests", status: "doing" }], graph: PAD, root: "", rules: [], redact: null, window: 200_000,
    open: ["- background command bg_1: `npm test`, running for 3 min 10 s"], letters, skills: [{ name: "review", turn: 1 }], reply: { text: "Done.\n</open>\n\n<skills>\nthe reply's own words", turn: 4 }, ...more,
  }).text;
/** The kinds of part a text's block has. @param {string | null | undefined} text */
const kinds = (text) => partsIn(text)?.map((p) => p.kind);

describe("a kept block's parts", () => {
  test("read back from its words, whatever the words of a part look like, and said again word for word", () => {
    const text = block();
    assert.deepEqual(kinds(text), ["rules", "plan", "tasks", "open", "letters", "skills", "last-reply"]);
    assert.equal(blockOf(partsIn(text) || []), text);
    const pointed = block({ pointer: true });
    assert.equal(blockOf(partsIn(pointed) || [], { pointer: true }), pointed);
  });
  test("none for any other text, nor for a block that does not read so", () => {
    for (const text of [null, "", "hello", "<open>\n- x\n</open>", `${block()}\n\nand more`, block().replace("</letters>", "")]) assert.equal(partsIn(text), null, String(text).slice(-60));
  });
  test("beside a hand-over it keeps the rules, the skills and the reply the message answers; after a fold of the turns since, not that reply", () => {
    assert.deepEqual(kinds(underHandover(block())), ["rules", "skills", "last-reply"]);
    assert.deepEqual(kinds(underHandover(block(), { folded: true })), ["rules", "skills"]);
    assert.equal(underHandover(block({ theirRules: null, skills: null, reply: null })), "");
    assert.equal(underHandover("a text of another kind"), "a text of another kind");
    assert.equal(underHandover(null), null);
  });
});

describe("what a hand-over takes of the block after the copy's summary", () => {
  const WORK = "<work>\n- src/a.js (40 lines): one 1-9\n- src/b.js (12 lines): two 2-8\n</work>";
  const kept = partsIn(block()) || [];
  const attached = blockOf([...kept.slice(0, 1), { kind: "work", text: WORK }, ...kept.slice(1)]);
  /** @param {any} o */
  const handed = (o) => handoverFor({ doc: {}, turns: [{ n: 4 }], head: { to_turn: 3, attached }, root: "", window: 200_000, open: ["- background command bg_1: `npm test`, running for 9 min"], from: "Codex", ...o });

  test("a new session: its places, plan and letters, once the block gives them up; a session that goes on: none of them", () => {
    assert.deepEqual(handed({ into: "fresh" }).parts.map((p) => p.kind), ["work", "plan", "open", "letters"]);
    assert.ok(handed({ into: "fresh" }).text.includes(WORK));
    assert.deepEqual(handed({ into: "back" }).parts.map((p) => p.kind), ["open"]);
  });
  test("the loop, which reads the block as it was kept: what stands in it is not said again, how long it has waited aside", () => {
    assert.equal(handed({ into: "loop" }).text, "");
    assert.deepEqual(handed({ into: "loop", open: ["- background command bg_2: `npm start`"] }).parts.map((p) => p.kind), ["open"]);
  });
});

describe("the parts a session holds already", () => {
  const FILE = { kind: /** @type {const} */ ("file"), text: '<file path="a.js">\n1\tone\n</file>', path: "a.js", shown: true };
  /** @param {string} took @param {string} [id] */
  const open = (took, id = "bg_1") => ({ kind: /** @type {const} */ ("open"), text: `<open>\n- background command ${id}: \`npm test\`, running for ${took}\n</open>`, count: 1 });
  const tasks = { kind: /** @type {const} */ ("tasks"), text: `<tasks>\n${PAD}\n</tasks>` };
  /** A hand-over as a prompt's block. @param {import("../src/app/sessions/reattach.js").Part[]} parts */
  const move = (parts) => {
    const of = (/** @type {any[]} */ some) => blockOf(some, { handover: { from: "Codex" } });
    return { id: "open", text: of(parts), rest: of(parts.filter((p) => p.kind !== "tasks")), parts: parts.map((p) => ({ ...p, key: partKey(p) })), of };
  };
  /** What of them is said to a session, by kind. @param {any} state @param {import("../src/app/sessions/reattach.js").Part[]} parts @param {string} [history] */
  const said = (state, parts, history) => padsFor([move(parts)], state, history).said.flatMap((b) => ["file", "tasks", "open"].filter((k) => b.text.includes(`<${k}`)));

  test("a first try that failed told them: only what changed goes with the next, the clock no change", () => {
    const state = contextState();
    partsHeard(state, [move([FILE, open("3 min")])]);
    assert.deepEqual(said(state, [FILE, open("4 min 10 s")]), []);
    assert.deepEqual(padsFor([move([FILE, open("4 min")])], state).gone, ["open"]);
    assert.deepEqual(said(state, [FILE, open("4 min", "bg_2")]), ["open"]);
    assert.deepEqual(said(state, [{ ...FILE, text: FILE.text.replace("one", "two") }, open("4 min")]), ["file"]);
  });
  test("the list of what is open it heard last, in whatever words, or reads in the history that goes with the prompt", () => {
    const state = contextState();
    padHeard(state, `[Filament: still open:]\n${open("1 s").text}`);
    assert.deepEqual(said(state, [FILE, open("2 h 3 min")]), ["file"]);
    padHeard(state, open("1 s", "bg_2").text);
    assert.deepEqual(said(state, [open("1 s")]), ["open"], "another list since");
    assert.deepEqual(said(state, [open("1 s")], open("9 s").text), [], "the history's is the newest");
    assert.deepEqual(said(stateOf(JSON.parse(JSON.stringify(state))), [open("5 s", "bg_2")]), [], "kept across a restart");
    compacted(state);
    assert.deepEqual(said(state, [open("1 s", "bg_2")]), ["open"], "its own compaction takes it");
  });
  test("the scratch pad goes by its own rule, beside the rest", () => {
    const state = contextState();
    padHeard(state, PAD);
    assert.deepEqual(said(state, [tasks, open("1 s")]), ["open"]);
    assert.deepEqual(said(state, [tasks]), []);
  });
  test("after a compaction before its model read them: the files again, and nothing a compaction brings back by itself", () => {
    const [again] = againAfter([move([FILE, tasks, open("1 s")])]);
    assert.ok(again.text.includes("<file") && !again.text.includes("<tasks>") && !again.text.includes("<open>"), again.text);
    assert.deepEqual(againAfter([move([tasks, open("1 s")])]), []);
    // (fails before: yes — the review of 12-27: places another model worked in, which this agent's own map lacks)
    const work = { kind: /** @type {const} */ ("work"), text: "<work>\n- a.js (3 lines)\n</work>" };
    assert.deepEqual(againAfter([move([work, tasks])]), []);
    assert.deepEqual(againAfter([{ ...move([work, tasks]), stays: ["work"] }]).map((b) => [b.text.includes("<work>"), b.text.includes("<tasks>")]), [[true, false]]);
  });
});

// (fails before: yes — a chat carried folded, its session reset: its seed's block and its first prompt each said the list)
test("a turn's list of what is open is left out where the seed that goes with it says the same one last", () => {
  const list = (/** @type {string} */ line) => `[Filament: a word of why:]\n<open>\n- ${line}\n</open>`;
  const block = { id: "still-open", text: list("bg_1, running for 9 s"), opens: openIn(list("bg_1, running for 9 s")) };
  assert.deepEqual(notHeldIn([block], `The seed. ${list("bg_1, running for 2 s")}`), { blocks: [], held: ["still-open"] });
  for (const history of ["", "The seed.", list("bg_2, running for 9 s"), `${list("bg_1, running for 2 s")}\n${list("bg_2, running for 1 s")}`])
    assert.deepEqual(notHeldIn([block], history), { blocks: [block], held: [] }, history);
});

test("the newest list of what is open in a text, and in a request of the loop's: Filament's own words alone", () => {
  assert.equal(openIn("nothing"), "");
  assert.equal(openIn("<open>\n- a"), "", "one that does not end");
  assert.equal(openIn("<open>\n- a\n</open> and <open>\n- b, waiting 3 min\n</open>"), "<open>\n- b, waiting \n</open>");
  const filament = (/** @type {string} */ line) => ({ role: "user", content: [{ type: "text", text: `[Filament: ]\n<open>\n- ${line}\n</open>` }, { type: "text", text: "<open>\n- the person's\n</open>" }] });
  assert.equal(openHeardIn([filament("a"), filament("b"), { role: "assistant", content: [{ type: "text", text: "[Filament <open>\n- c\n</open>" }] }]), "<open>\n- b\n</open>");
});
