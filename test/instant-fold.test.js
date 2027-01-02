// @ts-check
// The instant fold of a chat (app/sessions/instant-fold.js; the owner's of 12-27): the last summary, the newest turns'
// words up to so many tokens counted back from the chat's end, and a line for each older turn since that summary.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { FOLD_BACK_TURNS, FOLD_LINES_TOKENS, foldedStart, instantFold, isShortHead, longInARow, outgrown, standsShort, summaryWindow, writtenHead } from "../src/app/sessions/instant-fold.js";
import { compactionHead } from "../src/app/sessions/compaction.js";
import { rulesKept, withoutRules } from "../src/core/kept-rules.js";
import { estimateTokens } from "../src/core/tokens.js";

const text = (/** @type {string} */ s) => [{ type: "text", text: s }];
/** A finished turn: a question, a read, an answer of about `size` tokens. @param {number} n @param {number} [size] @param {any[]} [work] */
const turn = (n, size = 200, work) => ({
  n, turnId: n, finished: true, meta: {},
  user: { role: "user", content: text(`ask ${n}`) },
  work: work ?? [
    { role: "assistant", content: [{ type: "tool_use", id: `t${n}`, name: "read", input: { path: `f${n}.txt` } }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: `t${n}`, content: `what f${n} holds `.repeat(400) }] },
  ],
  final: { role: "assistant", content: text(`answer ${n}: ${"the work went on. ".repeat(Math.round(size / 4))}`) },
});
const turns = (/** @type {number} */ count, size = 200) => Array.from({ length: count }, (_, i) => turn(i + 1, size));
const summary = (/** @type {number} */ to, /** @type {any} */ more = {}) => ({ id: 1, method: "summary", kind: "plain", from_turn: 1, to_turn: to, text: `THE SUMMARY of ${to}`, attached: null, detail: null, ...more });
/** @param {any} o @returns {import("../src/app/sessions/instant-fold.js").InstantFold} */
const fold = (o) => {
  const f = instantFold({ compactions: [], budget: 20_000, ...o });
  assert.ok(f);
  return f;
};

describe("an agent's summaries that run too long, one after the other", () => {
  const long = "what was found out and kept. ".repeat(4_000), short = "a summary to size";
  const own = (/** @type {number} */ count, /** @type {any} */ more = {}) => summary(10, { method: "own", detail: { upstream: "cl", session: "s1", during: 11, ...(count ? { long: count } : {}), ...more } });
  const o = { upstream: "cl", session: "s1", asked: true };

  test("counted on while its session goes on, from one it was asked a size for; one to size starts the count again", () => {
    assert.ok(estimateTokens(long) > 20_000);
    assert.equal(longInARow({ ...o, rows: [], summaries: [long] }), 1);
    assert.equal(longInARow({ ...o, rows: [own(1)], summaries: [long] }), 2);
    assert.equal(longInARow({ ...o, rows: [own(1)], summaries: [long, long] }), 3, "two in one turn");
    assert.equal(longInARow({ ...o, rows: [own(2)], summaries: [short] }), 0);
    assert.equal(longInARow({ ...o, rows: [own(2)], summaries: [long, short, long] }), 1);
    assert.equal(longInARow({ ...o, rows: [own(2)], session: "s2", summaries: [long] }), 1, "a fresh session's first");
    assert.equal(longInARow({ ...o, rows: [own(0)], summaries: [long], asked: false }), 0, "an agent never told of a size");
    assert.equal(longInARow({ ...o, rows: [own(1)], summaries: [long], asked: false }), 2, "one asked for between turns");
    assert.equal(longInARow({ ...o, rows: [own(2), own(0, { pointer: true })], summaries: [long] }), 3, "one that handed no summary over says nothing");
    assert.deepEqual([own(0), own(2), own(3), summary(3, { detail: { long: 3 } }), null].map(outgrown), [false, false, true, false, false]);
  });

  test("the fold over one keeps a part of it: its short sections whole, its long ones cut; any other stays as it was written", () => {
    const text = `The session goes on.\n\n1. Request: build the parser\n2. Key concepts: ${long}\n3. Files: ${long}\n4. Next step: run the tests`;
    const f = fold({ turns: turns(14), compactions: [{ ...own(3), text }] });
    for (const part of ["1. Request: build the parser", "2. Key concepts: what", "3. Files: what", "4. Next step: run the tests", "answer 14:"]) assert.ok(f.text.includes(part), part);
    assert.equal(f.text.split("a part of this summary is left out").length, 3);
    assert.ok(estimateTokens(f.text) < 32_000, String(estimateTokens(f.text)));
    assert.equal(f.whole, false, "the next summary of Filament's reads the turns, not this");
    assert.ok(fold({ turns: turns(14), compactions: [{ ...own(2), text }] }).text.includes(text));
    // Beside a hand-over, which says none of that summary's own rules, the fold does, whatever was cut around them.
    const ruled = { ...own(3), text: `1. Request: build it\n2. Key concepts: ${long}\n<new_rules>\n- "keep the footer"\n</new_rules>\n${long}` };
    assert.match(foldedStart(turns(14), [ruled], 20_000)?.fold.text || "", /<new_rules>\n- "keep the footer"\n<\/new_rules>/);
    assert.ok(!foldedStart(turns(14), [ruled], 20_000, () => "ALL THE RULES")?.fold.text.includes("keep the footer"), "said by the block, once");
  });
});

describe("what an instant fold holds", () => {
  test("the newest turns whole, their calls a line each with no result; a line for each older one; the summary before them", () => {
    const f = fold({ turns: turns(12), compactions: [summary(2)], budget: 1_000 });
    assert.deepEqual([f.fromTurn, f.toTurn, f.turns, f.whole], [1, 12, 10, false]);
    assert.ok(f.kept.from > 3 && f.kept.to === 12, JSON.stringify(f.kept));
    assert.deepEqual(f.lines, { from: 3, to: f.kept.from - 1 });
    assert.ok(f.text.startsWith("[The summary an earlier compaction wrote of turns 1–2]\nTHE SUMMARY of 2\n\n[The older turns, a line each"), f.text.slice(0, 300));
    assert.match(f.text, /\n- Turn 3: ask 3 → answer 3: the work went on\./);
    assert.match(f.text, /\n## Turn 12\nUser: ask 12\nAssistant: ⚙ read f12\.txt → 1 line · [\d.]+ KB\nanswer 12: /);
    assert.ok(!f.text.includes("what f12 holds") && !f.text.includes("Filament folded this turn"), "no result, and what a fold is said once");
    assert.ok(f.text.indexOf("## Turn 11") < f.text.indexOf("## Turn 12"), "oldest first");
  });

  test("its size is bounded whatever the chat holds: the summary, the newest turns up to the budget, the older ones' lines", () => {
    for (const [count, size, budget] of [[400, 50, 20_000], [30, 9_000, 20_000], [3, 90_000, 20_000], [1, 200_000, 5_000], [60, 700, 0], [60, 700, 300]]) {
      const f = fold({ turns: turns(count, size), budget });
      const weighs = estimateTokens(f.text);
      assert.ok(weighs <= budget + FOLD_LINES_TOKENS + 150, `${count} turns of ${size}, budget ${budget}: ${weighs}`);
      assert.ok(f.tokens <= budget + FOLD_LINES_TOKENS + 20, String(f.tokens));
    }
  });

  test("the budget is used: a turn too big for the room left goes with its middle left out, and the newest always is there", () => {
    const f = fold({ turns: [...turns(3), turn(4, 30_000)], budget: 5_000 });
    assert.deepEqual([f.kept, f.whole], [{ from: 4, to: 4 }, false]);
    assert.match(f.text, /## Turn 4\nUser: ask 4\n[^]*\n\[Filament: a part of this turn is left out here, to keep the fold small\.\]\n[^]*the work went on\. ?$/);
    assert.ok(estimateTokens(f.text) > 4_500, "the room is used");
    const two = fold({ turns: [turn(1, 30_000), turn(2, 1_000)], budget: 5_000 });
    assert.deepEqual([two.kept, two.lines, two.whole], [{ from: 1, to: 2 }, null, false]);
    const line = fold({ turns: [turn(1, 30_000), turn(2, 4_300)], budget: 5_000 });
    assert.deepEqual([line.kept, line.lines], [{ from: 2, to: 2 }, { from: 1, to: 1 }], "too little room for a part of it: a line");
  });

  test("with room left it goes back past the last summary, never into more than half of what it frees, nor further than it looks", () => {
    const all = turns(60, 100);
    const f = fold({ turns: all, compactions: [summary(58)] });
    assert.ok(f.whole, "each turn since the summary is there");
    assert.deepEqual(f.kept, { from: 59 - FOLD_BACK_TURNS, to: 60 });
    assert.match(f.text, /\[The newest turns, as they were said, each tool call in a line without its result\. Turns 19–58 are in the summary above too\.\]\n## Turn 19\n/);
    assert.equal(f.lines, null);
    const own = fold({ turns: all.slice(58), compactions: [summary(58)] }).tokens;
    const near = fold({ turns: all, compactions: [summary(58)], held: own + 700 });
    assert.ok(near.tokens <= own + 350 && near.kept.from < 59, `${near.tokens} of ${own}`);
    assert.deepEqual(fold({ turns: all, compactions: [summary(58)], held: own }).kept, { from: 59, to: 60 }, "nothing freed: nothing brought back");
  });

  test("the older turns past what the lines may take are named, not listed", () => {
    const f = fold({ turns: turns(300, 50), budget: 500 });
    assert.match(f.text, /\n- Turns 1–\d+: not listed here\.\n- Turn \d+: ask \d+ → /);
    assert.equal(f.unlisted?.from, 1);
    assert.deepEqual(f.lines, { from: Number(f.unlisted?.to) + 1, to: f.kept.from - 1 });
    assert.equal(fold({ turns: turns(12), budget: 1_000 }).unlisted, null);
  });

  // (fails before: yes — the review of 12-27: a fold made over a fold weighed the turns since the first alone, so each
  // held less of what came before the summary)
  test("a fold made over a fold goes as far back as the one before it", () => {
    const all = turns(60, 100), before = { id: 2, method: "fold", from_turn: 1, to_turn: 60, attached: null, detail: { whole: true } };
    const first = fold({ turns: all, compactions: [summary(58)] });
    let last = first;
    for (let n = 61; n < 71; n++) {
      last = fold({ turns: [...all, ...turns(n, 100).slice(60)], compactions: [summary(58), { ...before, to_turn: n - 1, text: last.text }], held: 700 });
      assert.ok(last.tokens >= first.tokens * 0.95 && last.tokens <= 20_000, `turn ${n}: ${last.tokens} of ${first.tokens}`);
    }
  });

  // (fails before: yes — the review of 12-27: two folds in a row, or one over a pointer, and the summary read less than
  // every turn since the summary before them)
  test("what the next summary reads: past a fold, every turn since the summary it stands on, whatever stood between", () => {
    const all = turns(35), f = (/** @type {number} */ to, detail = {}) => ({ id: to, method: "fold", from_turn: 1, to_turn: to, text: "A FOLD", detail });
    const pointer = { id: 20, method: "own", from_turn: 1, to_turn: 20, text: "[the line]", detail: { pointer: true, by: "Codex" } };
    /** @param {any[]} compactions @param {boolean} [again] */
    const read = (compactions, again) => {
      const w = summaryWindow(all, compactions, again);
      return [w.head?.text ?? null, w.inWindow[0]?.n ?? null, w.inWindow.length, w.refolds, w.short];
    };
    assert.deepEqual(read([summary(10)]), ["THE SUMMARY of 10", 11, 25, false, false]);
    assert.deepEqual(read([summary(10), f(34)]), ["THE SUMMARY of 10", 11, 25, false, true]);
    assert.deepEqual(read([summary(10), f(30), f(34)]), ["THE SUMMARY of 10", 11, 25, false, true]);
    assert.deepEqual(read([summary(10), pointer, f(34)]), ["A FOLD", 21, 15, false, true], "never past a pointer, however long the chat behind it: the fold over it is what the summary has of that");
    assert.deepEqual(read([f(34, { whole: true })]), [null, 1, 35, false, false], "one that holds each turn's words");
    assert.deepEqual(read([summary(10), f(30), f(35)], true), ["THE SUMMARY of 10", 11, 25, true, true]);
    assert.deepEqual(read([summary(10), f(35)]), ["A FOLD", null, 0, false, false], "nothing since the fold, and none asked");
    assert.deepEqual(read([summary(10), f(34), summary(34, { id: 40 })]), ["THE SUMMARY of 34", 35, 1, false, false]);
  });

  // (fails before: yes — the second review of 12-27: the summary an agent wrote on a fold stood for every turn before it,
  // so what the fold had left out, a rule of the person's among it, was read by nothing again)
  test("the summary an agent wrote on a fold that left words out is read past, once: the one it writes after that stands", () => {
    const all = turns(35), F = { id: 30, method: "fold", from_turn: 1, to_turn: 30, text: "A FOLD", detail: {} };
    const own = (/** @type {number} */ id, detail = {}) => ({ id, method: "own", from_turn: 1, to_turn: id, text: `OWN ${id}`, detail: { upstream: "cl", session: "s1", ...detail } });
    assert.equal(standsShort(F, null, "cl", "s2"), true, "on the fold itself");
    assert.equal(standsShort({ ...F, detail: { whole: true } }, null, "cl", "s2"), false, "one that held every word");
    const began = { upstream: "cl", session: "s1" };
    assert.deepEqual([standsShort(summary(10), began, "cl", "s1"), standsShort(summary(10), began, "cl", "s3"), standsShort(summary(10), began, "cx", "s1"), standsShort(summary(10), began, "cl", null)], [true, false, false, false], "in the session that began from one alone");
    assert.deepEqual([standsShort(own(32, { short: true }), began, "cl", "s1"), standsShort(own(32, { short: true }), null, "cl", "s1")], [false, false], "one row of a session's");
    const w = summaryWindow(all, [summary(10), F, own(32, { short: true })]);
    assert.deepEqual([w.head?.text, w.inWindow[0].n, w.short], ["THE SUMMARY of 10", 11, true]);
    const next = summaryWindow(all, [summary(10), F, own(32, { short: true }), own(34)]);
    assert.deepEqual([next.head?.text, next.inWindow[0].n, next.short], ["OWN 34", 35, false]);
    const f = fold({ turns: all, compactions: [summary(10), F, own(32, { short: true })] });
    assert.ok(f.text.includes("OWN 32") && !f.whole && isShortHead({ method: "fold", text: f.text, detail: { whole: f.whole } }), "a fold stands on it, as the newest word on the chat, and says it is not whole");
  });

  // (fails before: yes — as above: its line went with the first fold, and nothing said where the context before was)
  test("past a fold over a session taken in from elsewhere: that session's line over the summary before it", () => {
    const taken = { id: null, method: "own", kind: "taken", from_turn: 1, to_turn: 30, text: "A FOLD", attached: null, detail: { pointer: true, takenIn: true, by: "Codex", during: 11, short: true } };
    const F = { id: 30, method: "fold", from_turn: 1, to_turn: 30, text: "A FOLD", detail: {} };
    const w = summaryWindow(turns(35), [summary(10), F, taken]);
    assert.deepEqual([w.head?.detail?.takenIn, w.head?.text.includes("THE SUMMARY of 10"), w.head?.to_turn, w.inWindow[0].n], [true, true, 10, 11]);
  });

  // (fails before: yes — the review of 12-27: a session that began Folded with no hand-over read the block of turn 20 as
  // it stood then, and one over a session taken in lost the rules of the summary before it)
  test("the head a fresh session starts from: what stands now after it, or the block of the copy's head beside a hand-over", () => {
    const old = summary(2, { attached: "THE BLOCK OF TURN 2" });
    /** @type {any[]} */
    const asked = [];
    const now = foldedStart(turns(5), [old], 20_000, (toTurn, base) => (asked.push([toTurn, base]), "WHAT STANDS NOW"));
    assert.deepEqual([now?.row.attached, asked], ["WHAT STANDS NOW", [[5, old]]]);
    assert.equal(foldedStart(turns(5), [old], 20_000)?.row.attached, "THE BLOCK OF TURN 2");
    const ruled = summary(2, { text: 'THE SUMMARY\n\n<new_rules>\n- "keep the footer"\n</new_rules>', attached: "THE BLOCK OF TURN 2" });
    const taken = { ...ruled, id: null, method: "own", kind: "taken", detail: { pointer: true, takenIn: true, by: "Codex", during: 3 } };
    assert.ok(foldedStart(turns(5), [ruled, taken], 20_000)?.fold.text.includes("keep the footer"), "the block says none of that summary's own");
    assert.ok(!foldedStart(turns(5), [ruled], 20_000, () => "ALL THE RULES")?.fold.text.includes("keep the footer"), "said by the block, once");
  });

  test("none where no turn finished since the summary the chat stands on", () => {
    assert.equal(instantFold({ turns: turns(3), compactions: [summary(3)], budget: 20_000 }), null);
    assert.equal(instantFold({ turns: [], compactions: [], budget: 20_000 }), null);
  });

  test("Filament's own words in a turn's work go short or not at all; a person's or an agent's stay", () => {
    const said = [
      "[Filament brought these back after the summary: the task graph as it stood.]\n\n<tasks>\nTHE PAD\n</tasks>",
      `[Filament: background command bg_1 ended.]\n${"output ".repeat(2_000)}`,
      "and mind the footer too",
    ];
    const work = [{ role: "assistant", content: [{ type: "tool_use", id: "a", name: "read", input: { path: "a.txt" } }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "a", content: "ok" }, ...said.map((s) => ({ type: "text", text: s }))] }];
    const f = fold({ turns: [turn(1, 20, work)] });
    assert.ok(!f.text.includes("THE PAD"));
    assert.ok(f.text.includes("Note: [Filament: background command bg_1 ended.]") && estimateTokens(f.text) < 400, f.text);
    assert.ok(f.text.includes("\nNote: and mind the footer too\n"));
  });
});

describe("a fold after a fold", () => {
  test("it stands on the last summary written, never on an earlier fold: ten in a row are no bigger than one", () => {
    /** @type {any[]} */
    const rows = [summary(2)];
    const all = turns(4);
    const sizes = [];
    for (let i = 0; i < 10; i++) {
      for (let k = 0; k < 12; k++) all.push(turn(all.length + 1, 400));
      const f = fold({ turns: all, compactions: rows, budget: 6_000 });
      assert.equal(f.text.split("THE SUMMARY of 2").length, 2, "the summary once");
      assert.equal(f.text.split("[The newest turns").length, 2, "and no fold in a fold");
      rows.push({ id: rows.length + 1, method: "fold", kind: "plain", from_turn: f.fromTurn, to_turn: f.toTurn, text: f.text, attached: null, detail: null });
      assert.equal(compactionHead(rows)?.id, rows.length, "the chat stands on it");
      assert.equal(writtenHead(rows)?.id, 1);
      sizes.push(estimateTokens(f.text));
    }
    assert.ok(Math.max(...sizes) <= 6_000 + FOLD_LINES_TOKENS + 200, sizes.join(", "));
    assert.equal(instantFold({ turns: all, compactions: rows, budget: 6_000 })?.turns, all.length - 2, "every turn since the summary counts again");
  });

  test("a coding agent's own compaction that handed no summary over is no summary: the fold goes back past it to the one before", () => {
    const pointer = { id: 2, method: "own", kind: "plain", from_turn: 1, to_turn: 9, text: "[the line]", attached: null, detail: { by: "Codex", pointer: true, upstream: "cx", session: "s" } };
    const f = fold({ turns: turns(10), compactions: [summary(4), pointer] });
    assert.deepEqual([f.fromTurn, f.turns, f.whole], [1, 6, true]);
    assert.ok(f.text.includes("THE SUMMARY of 4") && f.text.includes("## Turn 5\n") && !f.text.includes("[the line]"));
  });

  test("a fold made before 12-27 marked its turns and holds no words: it is no head, and its turns fold again", () => {
    const f = fold({ turns: turns(3).map((t) => ({ ...t, meta: { compacted: { shape: "fold", id: 1, at: 1 } } })), compactions: [{ id: 1, method: "fold", from_turn: 1, to_turn: 3, text: null, detail: null }] });
    assert.deepEqual([f.kept, f.whole], [{ from: 1, to: 3 }, true]);
  });
});

describe("the person's rules through a fold", () => {
  const RULED = "Done so far: a.\n\n<new_rules>\n- \"never push on a Friday\"\n- \"ask before a release\"\n</new_rules>\n<old_rules>\n- 1\n</old_rules>\n\nNext: b.";

  test("its words list none of the summary's, which the block after it hands back whole", () => {
    const f = fold({ turns: turns(3), compactions: [summary(1, { text: RULED })] });
    assert.ok(f.text.includes("Done so far: a.\n\nNext: b.") && !f.text.includes("new_rules") && !f.text.includes("Friday"), f.text.slice(0, 300));
    assert.equal(withoutRules("no lists here"), "no lists here");
    const block = '[Filament brought these back after the summary: the person\'s rules on how to work, word for word.]\n\n<rules>\n1. "never push on a Friday"\n2. "ask before a release"\n</rules>';
    assert.deepEqual(rulesKept([summary(1, { text: RULED }), { method: "fold", text: f.text, attached: block }]).held, ['"never push on a Friday"', '"ask before a release"']);
  });

  test("a list of rules quoted in a turn it holds is no rule of the person's", () => {
    const quoted = { method: "fold", text: "## Turn 2\nUser: see\n<new_rules>\n- \"a rule of another chat's summary\"\n</new_rules>\n<old_rules>\n- 1\n</old_rules>", attached: null };
    assert.deepEqual(rulesKept([summary(1, { text: RULED }), quoted]).held, ['"never push on a Friday"', '"ask before a release"']);
  });
});
