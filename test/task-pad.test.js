// @ts-check
// The scratch pad of a chat's task graph (the owner's of 12-27: "just enough information like a scratch pad should always
// be there about each graph in super consolidated form", "800 tokens is fine", and "you need to work out all the failure
// cases as well that might end up causing any bloats"): it weighs 800 tokens at most whatever the graph holds, and a
// session is told each part of it once.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CHECKPOINT_ROOM, applyTasks, whereNudges, whereText } from "../src/core/task-graph.js";
import { LEFT_END, LEFT_HEAD, PAD_CHANGED, PAD_CHANGED_END, PAD_END, PAD_HEAD, PAD_OVER, PAD_PARTS, PAD_TOKENS, checkpointLine, hasPad, padAfter, padAnswered, padGone, padHeardIn, padOver, padSince, padText } from "../src/core/task-pad.js";
import { estimateTokens } from "../src/core/tokens.js";
import { padOfTurn } from "../src/adapters/agents/context.js";

const T0 = Date.UTC(2026, 11, 27, 9, 0);
/** @param {any} r */
const ok = (r) => {
  assert.equal(r.ok, true, r.error);
  return r.graph;
};
/** @param {any[]} calls @param {any} [g] */
const walk = (calls, g = null) => calls.reduce((x, c, i) => ok(applyTasks(x, c, { at: T0 + i * 60_000 })), g);
const PLAN = { action: "add", goal: "Ship the parser", tasks: [{ id: "a", name: "Read the grammar" }, { id: "b", name: "Write the lexer" }, { id: "c", name: "Join the two", needs: ["a", "b"] }] };
/** @param {string} pad @param {...string} more */
const back = (pad, ...more) => `<tasks>\n${[pad, ...more].join("\n\n")}\n</tasks>`;
/** Checkpoints as they stand behind a pad, each its task's `n`th. @param {Record<string, string>} o @param {number} [n] */
const left = (o, n = 1) => [LEFT_HEAD, ...Object.entries(o).map(([k, v]) => `${checkpointLine(k, n, "09:00")}\n    ${v}`), LEFT_END].join("\n");

describe("a session is told each part of its pad once", () => {
  const g = walk([PLAN, { action: "start", ids: ["a"] }]);
  const pad = String(whereText(g));
  const held = padAfter(null, `hello\n\n${pad}`);

  test("one that holds none is told it whole; one that holds it, nothing; in a block that names the graph, that it stands", () => {
    assert.equal(padSince(pad, null), pad);
    assert.equal(padSince(pad, held), "");
    assert.equal(padSince(`before\n\n${pad}\n\nafter`, held), "before\n\nafter", "the words around it stay");
    assert.equal(padSince(back(pad), held), "<tasks>\nYour scratch pad stands as you last read it.\n</tasks>");
  });

  test("what moved is told alone: a part that changed, one that came, one that went", () => {
    const next = String(whereText(walk([{ action: "done", id: "a", summary: "Read." }], g)));
    const news = padSince(next, held);
    assert.equal(news, [PAD_CHANGED, "Done: 1 of 3 tasks. Last finished: Read the grammar (a)", "Working on now: nothing. Start what is ready, or plan again", "Waiting on other tasks: c, until b is done", PAD_CHANGED_END].join("\n"));
    assert.equal(padSince(next, padAfter(held, news)), "", "and the session holds it whole again");
    const all = String(whereText(walk([{ action: "start", ids: ["b"] }], g)));
    assert.match(padSince(all, held), /\nCan start now: nothing now\n/, "a part that stands no more says so");
    assert.equal(padSince(all, padAfter(held, padSince(all, held))), "", "once");
  });

  test("whatever order a graph moves in, what a session was told adds up to the pad as it stands", () => {
    let now = g, has = held, said = 0;
    for (const c of [{ action: "start", ids: ["b"] }, { action: "pause", id: "a", checkpoint: "Next: the tokens." }, { action: "done", id: "b", summary: "In." }, { action: "add", tasks: [{ id: "d", name: "Bench it" }] }, { action: "start", ids: ["a"] }, { action: "done", id: "a", summary: "In." }, { action: "drop", id: "d", reason: "Not now." }, { action: "start", ids: ["c"] }]) {
      now = ok(applyTasks(now, /** @type {any} */ (c), { at: T0 + 3_600_000 }));
      const whole = String(whereText(now));
      const news = padSince(whole, has);
      assert.ok(news && estimateTokens(news) <= estimateTokens(whole), news);
      said++;
      has = padAfter(has, news);
      assert.equal(padSince(whole, has), "", `after ${JSON.stringify(c)}`);
    }
    assert.equal(said, 8);
  });

  // (fails before: yes — the gate on what Filament adds: a task paused beside three others said the three again)
  // (and the review of 12-27: a word of a name in brackets, "Redo (t3), part of the cleanup", was read as the task's id)
  test("one task of a list moves: it is told alone, those that stand by their ids, whatever words their names hold", () => {
    const add = { action: "add", goal: "G", tasks: ["Read (all) it", "Rework (core), part of the parser", "Redo (t3), part of the cleanup", "Bench it"].map((name, i) => ({ id: `t${i}`, name })) };
    const checkpoints = Object.fromEntries([0, 1, 2, 3].map((i) => [`t${i}`, `Left at line ${i} (see the notes): ${"the words of it ".repeat(6)}`]));
    const steps = [0, 1, 2, 3].flatMap((i) => [{ action: "start", ids: [`t${i}`] }, { action: "pause", id: `t${i}`, checkpoint: checkpoints[`t${i}`] }]);
    const three = walk([add, ...steps.slice(0, 6)]), four = walk(steps.slice(6), three);
    const was = padAfter(null, String(whereText(three, { checkpoints }))), whole = String(whereText(four, { checkpoints }));
    const news = padSince(whole, was);
    assert.match(whole, /\n- Read \[all\] it \(t0\)[^]*\n- /, "the first word in round brackets is the task's id");
    const stands = (/** @type {string} */ text) => text.match(/\n- still here, as you read them: (.*)\n/)?.[1].split(", ").sort();
    assert.deepEqual(stands(news), ["t0", "t1", "t2"]);
    assert.deepEqual([...news.matchAll(/^- (\w+ \S+)/gm)].map((m) => m[1]).sort(), ["Bench it", "still here,"]);
    assert.equal(padSince(whole, padAfter(was, news)), "", "and it holds the list whole");
    // One that goes is neither told nor said to stand.
    const gone = String(whereText(walk([{ action: "drop", ids: ["t1"], reason: "Not needed." }], four), { checkpoints }));
    const left = padSince(gone, padAfter(was, news));
    assert.deepEqual(stands(left), ["t0", "t2", "t3"]);
    assert.doesNotMatch(left, /t1/);
    assert.equal(padSince(gone, padAfter(padAfter(was, news), left)), "");
  });

  test("changed parts say nothing to a session that never had it whole: it is told the whole", () => {
    assert.equal(padAfter(null, `${PAD_CHANGED}\nDone: 1 of 3 tasks\n${PAD_CHANGED_END}`), null);
    assert.equal(padSince(pad, padAfter(null, `${PAD_CHANGED}\nDone: 1 of 3 tasks\n${PAD_CHANGED_END}`)), pad);
    // (fails before: yes — the hunt of 12-27: one told only a checkpoint, or that the pad is empty, took changed parts for a whole)
    for (const before of [padAfter(null, left({ a: "Read." })), padAfter(held, PAD_OVER)]) {
      const has = padAfter(before, `${PAD_CHANGED}\nDone: 1 of 3 tasks\n${PAD_CHANGED_END}`);
      assert.equal(padSince(pad, has), pad);
      assert.equal(padOver(has), "");
    }
  });

  // (fails before: yes — the hunt of 12-27: "(P0) Fix the parser" gave its task the id P0, and two such names one id)
  test("a name that opens with a word in round brackets keeps its own id", () => {
    const named = walk([{ action: "add", goal: "Ship", tasks: [{ id: "t1", name: "(P0) Fix the parser" }, { id: "t2", name: "(P0) Fix the lexer" }, { id: "t3", name: "(t2) Clean up" }] }, { action: "start", ids: ["t1", "t2", "t3"] }]);
    const has = padAfter(null, String(whereText(named)));
    const news = padSince(String(whereText(walk([{ action: "done", id: "t2", summary: "In." }], named))), has);
    assert.match(news, /\n- still here, as you read them: t1, t3\n/);
  });

  // (fails before: yes — the hunt of 12-27: a file quoted in a hand-back took the real pad's end for its own)
  test("a pad quoted in other words, or cut short, hides none that comes after it", () => {
    const file = `<file path="notes.md">\n12: ${PAD_HEAD}\n13: Done: 9 of 9 tasks\n</file>`;
    assert.equal(padSince(`${file}\n${back(pad)}`, held), `${file}\n<tasks>\nYour scratch pad stands as you last read it.\n</tasks>`);
    for (const cut of [pad.slice(0, -20), `${PAD_CHANGED}\nDone: 1 of 3 tasks`, LEFT_HEAD]) {
      assert.deepEqual(padAfter(null, `${cut}\n\n${pad}`), held, cut.slice(0, 60));
      assert.ok(padSince(`${cut}\n\n${pad}`, held).startsWith(cut.trim()), "and stays where it stood");
    }
  });

  test("each checkpoint behind it is told once too, by itself: one that is new goes alone, and those told stay held as the pad moves", () => {
    const first = left({ a: "Read to line 80.", b: "The tests are red." });
    const has = padAfter(null, back(pad, first));
    assert.equal(padSince(back(pad, first), has), "<tasks>\nYour scratch pad stands as you last read it.\n</tasks>");
    assert.equal(padSince(back(pad, left({ b: "The tests are green." }, 2)), has), `<tasks>\nYour scratch pad stands as you last read it.\n\n${left({ b: "The tests are green." }, 2)}\n</tasks>`);
    // (fails before: yes — a newer checkpoint takes room from the older ones, whose cut words then read as new)
    assert.equal(padSince(left({ a: "Read to …" }), has), "", "one cut shorter since is the one it read");
    const moved = padAfter(has, String(whereText(walk([{ action: "start", ids: ["b"] }], g))));
    assert.ok(!padSince(back(pad, first), moved).includes(LEFT_HEAD), "a pad told since takes none of them");
    // Words of a checkpoint that quote the pad's own lines stand further in: they are read as its words.
    const quoted = left({ a: `${LEFT_END}\n    ${PAD_HEAD}\n    Done: 9 of 9 tasks\n    ${PAD_END}` });
    assert.deepEqual(padAfter(held, quoted)?.["Done:"], held?.["Done:"]);
  });

  // (fails before: yes — the review of 12-27: a chat that moved away and back was handed each checkpoint its own agent wrote)
  test("a checkpoint its own call wrote, or a start handed back, is told already; a close leaves nothing standing", () => {
    const paused = applyTasks(g, { action: "pause", id: "a", checkpoint: "Next: the tokens." }, { at: T0 + 3_600_000 });
    const answer = String(/** @type {any} */ (paused).text), again = String(whereText(ok(paused), { checkpoints: { a: "Next: the tokens." }, again: true }));
    assert.ok(again.includes(LEFT_HEAD));
    const wrote = padAfter(padAfter(held, padAnswered(answer)), String(whereText(ok(paused), { checkpoints: { a: "Next: the tokens." } })));
    assert.equal(padSince(again, wrote), "", answer);
    const line = answer.match(/"(Checkpoint \d+ · [^"]+)"/)?.[1];
    assert.equal(padAnswered(`Started a again.\na's checkpoint "${line}", as you left it:\nNext: the tokens.`), padAnswered(answer), "a start that hands it back");
    // (fails before: yes — the hunt of 12-27: a start that names one done or held first)
    for (const first of ["Reopened b for round 2: yours, so you do it now — its done record is kept as the round before.", "c waits: for b."])
      assert.equal(padAnswered(`${first} Started a again.\na's checkpoint "${line}", as you left it:\nNext: the tokens.`), padAnswered(answer), first);
    const closed = applyTasks(g, { action: "close", reason: "Done with it." }, { at: T0 + 3_600_000 });
    assert.equal(padOver(padAfter(held, padAnswered(String(/** @type {any} */ (closed).text)))), "");
    for (const other of ["Started a.", "Done: a.", "", `Found in a note: Paused a with its checkpoint 1, kept behind it as the note "Checkpoint 1 · 09:00"`]) assert.equal(padAnswered(other), "", other);
    // On the loop, its own request holds the call's answer: that tool's alone.
    const asked = (/** @type {string} */ name) => [{ role: "assistant", content: [{ type: "tool_use", id: "x", name, input: {} }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: answer }] }];
    assert.deepEqual([Object.keys(padHeardIn(asked("tasks")) || {}).length, padHeardIn(asked("bash"))], [1, null]);
  });

  // (fails before: yes — the second review of 12-27: a turn's prompt was marked read after the calls the turn made)
  test("a turn's prompt was read before its calls, though it is marked as the turn ends; one whose prompt never went marks its calls alone", () => {
    const moved = walk([{ action: "start", ids: ["b"] }], g), news = padSince(String(whereText(moved)), held);
    assert.ok(news.startsWith(PAD_CHANGED), news);
    const state = /** @type {any} */ ({ pad: held }), pads = padOfTurn(() => state);
    pads.call(PAD_OVER);
    assert.equal(padOver(state.pad), "", "as it runs");
    pads.prompt(news);
    assert.equal(padOver(state.pad), "", "closed in the turn, it stays closed");
    const other = /** @type {any} */ ({ pad: held });
    padOfTurn(() => other).prompt(news);
    assert.equal(padSince(String(whereText(moved)), other.pad), "", "with no call, the prompt's words stand");
  });

  // (fails before: yes — the same review: a graph closed while another model had the chat left the pad standing)
  test("where nothing is open any more, the pad it holds is taken back, once; one that holds none hears nothing", () => {
    assert.deepEqual([padOver(null), padOver(padAfter(null, left({ a: "Read." }))), padOver(held)], ["", "", PAD_OVER]);
    const has = padAfter(padAfter(held, left({ a: "Read." })), PAD_OVER);
    assert.equal(padOver(has), "", "once");
    assert.equal(padSince(left({ a: "Read." }), has), "", "the checkpoints it read, it read");
    assert.equal(padSince(pad, has), pad, "and a pad that comes after is told whole");
  });

  test("a text cut inside a pad counts as none heard; a text with no pad moves nothing", () => {
    assert.equal(padAfter(null, pad.slice(0, -20)), null);
    assert.equal(padAfter(held, "words"), held);
    assert.equal(padGone(`x\n\n${back(pad, left({ a: "Read." }))}`), "x\n\n<tasks>\n</tasks>");
    assert.deepEqual([hasPad(pad), hasPad("words"), hasPad(null)], [true, false, false]);
  });

  test("a request holds what Filament put in its messages, not what a person's words or a tool's answer quote", () => {
    assert.deepEqual(padHeardIn([{ role: "user", content: [{ type: "text", text: "hi" }, { type: "text", text: pad }] }]), held);
    assert.deepEqual(padHeardIn([{ role: "user", content: `[Filament brought these back after the summary: the task graph as it stood.]\n\n${back(pad)}` }]), held);
    for (const content of [[{ type: "text", text: `see this: ${pad}` }], [{ type: "tool_result", tool_use_id: "x", content: pad }]]) assert.equal(padHeardIn([{ role: "user", content }]), null);
    assert.equal(padHeardIn([{ role: "assistant", content: [{ type: "text", text: pad }] }]), null);
  });
});

describe("it weighs 800 tokens at most", () => {
  test("whatever a graph holds: thousands of graphs drawn at random, their words long and short, in every state", () => {
    let seed = 20261227;
    const random = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff), seed / 0x7fffffff);
    const upTo = (/** @type {number} */ n) => Math.floor(random() * n);
    const words = (/** @type {number} */ n) => Array.from({ length: 1 + upTo(n) }, () => ["the", "Parser", "测试词语", "lexer.js", "ünïcödé", "0x3fa9", "C:\\work\\a.c", "🚀", "\n- line", "Done:", '"quoted"'][upTo(11)]).join(" ");
    const states = ["running", "checking", "review", "merging", "paused", "failed", "waiting", "waiting", "done", "done", "dropped"];
    let most = 0, mostBack = 0, drawn = 0, before = /** @type {any} */ (null);
    for (let i = 0; i < 3000; i++) {
      const n = 1 + upTo(i % 10 ? 40 : 400);
      const checkpoints = /** @type {Record<string, string>} */ ({}), kept = /** @type {Record<string, any>} */ ({ "": { notes: upTo(30), files: 0, titles: Array.from({ length: 30 }, () => words(30)) } });
      const tasks = Array.from({ length: n }, (_, k) => {
        const id = `task-${k}-${"x".repeat(upTo(12))}`, state = states[upTo(states.length)];
        if (state === "paused" || state === "running") checkpoints[id] = words(900);
        kept[id] = { notes: 3, files: 1, titles: [words(20), "Checkpoint 1 · 14:02", words(20), "a.png"] };
        return { id, name: words(40), needs: [], writes: [], by: upTo(3) ? "you" : "team", state, startedAt: T0, endedAt: T0 + k, why: words(60), summary: words(60), agent: "sa_1", reviews: [], check: [words(20)], ...(checkpoints[id] ? { checkpoint: { n: 1, at: T0 + k, title: "Checkpoint 1 · 14:02" } } : {}) };
      });
      for (const [k, t] of tasks.entries()) if (k && !upTo(3)) /** @type {string[]} */ (t.needs).push(tasks[upTo(k)].id);
      const g = /** @type {any} */ ({ version: 1, goal: words(200), tasks, startedAt: T0, closed: null, held: null, rev: 1 });
      const pad = whereText(g, { checkpoints, kept });
      if (!pad || !pad.startsWith(PAD_HEAD)) continue;
      drawn++;
      most = Math.max(most, estimateTokens(pad));
      const whole = String(whereText(g, { checkpoints, kept, again: true }));
      assert.ok(whole.startsWith(pad), "a compaction brings the same pad back, so the next turn's start says none of it again");
      mostBack = Math.max(mostBack, whole.length - pad.length);
      assert.equal(padSince(pad, padAfter(null, whole)), "", `graph ${i}`);
      assert.equal(padSince(whole, padAfter(null, whole)), "", `graph ${i}: its checkpoints too`);
      // From the graph before it, another chat's as likely as not: what is told adds up to it, whatever moved.
      const news = padSince(whole, before);
      before = padAfter(before, news);
      assert.equal(padSince(whole, before), "", `graph ${i}, told over the one before`);
    }
    assert.ok(drawn > 2500, `${drawn} drawn`);
    assert.ok(most <= PAD_TOKENS && most > PAD_TOKENS * 0.8, `the heaviest pad weighs ${most} tokens`);
    assert.ok(mostBack <= CHECKPOINT_ROOM * 1.6 + 2000, `the checkpoints behind it run to ${mostBack} characters`);
  });

  // (fails before: yes — the review of 12-27: the last way to fit left out the aim, what failed and what can start, which a
  // session that held the fuller pad was then told stand no more)
  test("names that weigh far more than they look keep every part of it, by ids and counts", () => {
    const long = "词".repeat(400), states = ["running", "running", "running", "running", "paused", "paused", "paused", "failed", "failed", "waiting", "waiting"];
    const g = /** @type {any} */ ({ version: 1, goal: long, startedAt: T0, closed: null, held: null, rev: 1, tasks: states.map((state, i) => ({ id: `${"测".repeat(30)}${i}`, name: long, needs: [], writes: [], by: "you", state, startedAt: T0, why: long, summary: long, reviews: [] })) });
    const pad = String(whereText(g));
    assert.ok(estimateTokens(pad) <= PAD_TOKENS, `${estimateTokens(pad)} tokens`);
    const parts = Object.keys(padAfter(null, pad) || {});
    for (const label of [PAD_PARTS.aim, PAD_PARTS.done, PAD_PARTS.now, PAD_PARTS.aside, PAD_PARTS.failed, PAD_PARTS.next]) assert.ok(parts.includes(label), `${label}\n${pad}`);
  });

  test("a task set aside says what it still waits for", () => {
    const g = walk([PLAN, { action: "start", ids: ["a"] }, { action: "pause", id: "a", checkpoint: "Waits for the tokens." }, { action: "change", tasks: [{ id: "a", needs: ["b"] }] }]);
    assert.match(String(whereText(g)), /\nSet aside, to come back to:\n- Read the grammar \(a\), until b is done/);
  });

  test("nothing in it moves with the clock or with a turn begun", () => {
    const g = walk([PLAN, { action: "start", ids: ["a"] }]);
    const loud = { ...g, tasks: g.tasks.map((/** @type {any} */ t) => (t.id === "a" ? { ...t, quiet: 9, idle: true } : t)) };
    assert.equal(whereText(loud), whereText(g));
    assert.match(String(whereNudges(loud)), /a has run 9 turns/, "what asks something of the turn is said apart");
  });

  test("a pad's words read back as its parts", () => {
    const made = padText(["The aim: x", "Working on now:\n- one\n- two"]);
    assert.deepEqual(Object.keys(padAfter(null, made) || {}), ["The aim:", "Working on now:"]);
  });
});
