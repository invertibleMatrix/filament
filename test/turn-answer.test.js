// @ts-check
// A report an agent ended its turn on never leaves the page because Filament sent the agent back (the owner's of
// 2027-01-02: "while it was stopping i saw it's turn end message but when it stopped it's end turn vanished"). A turn of
// 290 rounds ended on its report; Filament's line on four tasks left running sent it back, it paused them and ended on
// two lines. The archive keeps the last message alone as the answer, the page reads the work before it from its start,
// 300 messages at a time, and the report was message 571 of 578: nothing drew it. The end of the work the answer begins
// in now comes with the last message, and every reader of a turn's answer reads both.
// (fails before: yes — the report on no part of the page until the whole work was read, and a lead's read without it)
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stubDocument } from "./helpers/dom-stub.js";
import { startApp } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";
import { ANSWER_REACH, answerStart, answerText, keepsRecord } from "../src/core/turn-answer.js";
import { cardOf, workSteps } from "../src/core/tool-vocab.js";
import { idleAtEndLine } from "../src/core/task-graph.js";
import * as labels from "../src/ui/harness/lib/labels.js";
import { takeWork, transcriptTurns, withReadWork } from "../src/ui/harness/conversation/history.js";

const user = (/** @type {string} */ text) => ({ role: "user", content: [{ type: "text", text }] });
const use = (/** @type {string} */ id, /** @type {string} */ name, /** @type {any} */ input = {}) => ({ type: "tool_use", id, name, input });
const result = (/** @type {string} */ id) => ({ role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] });
const says = (/** @type {any[]} */ ...content) => ({ role: "assistant", content });
const text = (/** @type {string} */ t) => ({ type: "text", text: t });
const pause = (/** @type {string} */ id) => use(`p-${id}`, "mcp__filament__tasks", { action: "pause", id, checkpoint: "half" });

const REPORT = "ShaderBall is at rest: all six threads have stopped.";
const LAST = says(text("The four tasks are paused."));
const NUDGE = idleAtEndLine([{ id: "air", name: "The light in the air" }]);
/** `rounds` rounds that each said words and ran a command, then the report, Filament's line and the tasks paused. */
const long = (/** @type {number} */ rounds) => [
  ...Array.from({ length: rounds }, (_, i) => [says(text(`Step ${i + 1}.`), use(`c${i + 1}`, "Bash", { command: "ls" })), result(`c${i + 1}`)]).flat(),
  says(text(REPORT)), user(NUDGE), says(pause("air"), pause("scenes")), { role: "user", content: [...result("p-air").content, ...result("p-scenes").content] },
];
const startOf = (/** @type {any[]} */ work) => answerStart(work.length, (i) => work[i], "anthropic");

describe("where a turn's answer begins", () => {
  test("at the report before Filament's word and the record kept after it, reading no further than the work before it", () => {
    const work = long(200);
    /** @type {number[]} */
    const read = [];
    assert.equal(answerStart(work.length, (i) => (read.push(i), work[i]), "anthropic"), 400);
    assert.deepEqual(read, [403, 402, 401, 400, 399, 398], "the last stretch and the round before it alone are opened");
    assert.equal(answerText(work, LAST), `${REPORT}\n\nThe four tasks are paused.`);
    assert.equal(answerText(work, LAST.content), `${REPORT}\n\nThe four tasks are paused.`, "a run's own blocks too");
  });
  test("never past work it did, nor past words of the person's or another agent's", () => {
    const did = [says(text(REPORT)), user(NUDGE), says(use("c", "Bash", { command: "ls" })), result("c")];
    assert.equal(startOf(did), did.length);
    for (const words of ["go on please", "Message from the developer, relayed by Filament:\nstop"]) assert.equal(startOf([says(text(REPORT)), user(words)]), 2, words);
    assert.equal(startOf([]), 0);
    assert.equal(answerText([], LAST), "The four tasks are paused.");
    const far = [says(text(REPORT)), ...Array.from({ length: ANSWER_REACH }, () => user(NUDGE))];
    assert.equal(startOf(far), far.length, "no further back than its reach");
  });
  test("what keeps the record is told as the page tells it", () => {
    const calls = [
      ...["add", "start", "pause", "done", "change", "drop", "close", "show", "keep", "read", "find", "note", "merge", "made up"].map((action) => ["tasks", { action, id: "t1", ids: ["t1"], tasks: [{ id: "t1" }] }]),
      ["TodoWrite", { todos: [] }], ["checklist", { items: [] }], ["Bash", { command: "ls" }], ["Read", { file_path: "a" }],
      ...["remember", "correct", "confirm", "close", "forget", "search", "load"].map((x) => [`mcp__filament__filament_memory_${x}`, { id: "i1" }]),
    ];
    for (const [name, input] of calls) {
      const call = { name: String(name), card: cardOf(String(name), input) };
      assert.equal(keepsRecord(call), labels.keepsRecord(call), `${name} ${JSON.stringify(input)}`);
    }
  });
});

const T0 = 1_800_000_000_000;
/** The same turn as its run's log says it: a round a step, the report's, the pauses', the last line's. @param {number} rounds @param {boolean} [woke] */
const events = (rounds, woke = false) => {
  const run = (/** @type {number} */ round, /** @type {string} */ id, /** @type {string} */ name, /** @type {any} */ card) => [
    { type: "tool-start", round, name, args: "", id, card }, { type: "tool-end", round, name, ok: true, ms: 5, id, card, chars: 2, preview: "ok" }];
  const shell = cardOf("Bash", { command: "ls" }), paused = cardOf("tasks", { action: "pause", id: "air" });
  return [
    { type: "run-start", kind: "coding-agent", meta: { agent: "Claude Code" }, ts: T0 },
    ...Array.from({ length: rounds }, (_, i) => [{ type: "round-start", round: i + 1, blocksBefore: 2 * i }, { type: "round-thinking", round: i + 1, thinking: "hm" }, { type: "round-text", round: i + 1, text: `Step ${i + 1}.` }, ...run(i + 1, `c${i + 1}`, "Bash", shell)]).flat(),
    { type: "round-start", round: rounds + 1, blocksBefore: 2 * rounds },
    ...(woke ? [{ type: "turn-state", from: "acting", to: "planning", why: "Filament's words as its turn would end", woke: true, ts: T0 + 5 }] : []),
    { type: "round-text", round: rounds + 1, text: REPORT },
    { type: "round-start", round: rounds + 2, blocksBefore: 2 * rounds + 1 }, ...run(rounds + 2, "p-air", "tasks", paused), ...run(rounds + 2, "p-scenes", "tasks", paused),
    { type: "round-start", round: rounds + 3, blocksBefore: 2 * rounds + 1 }, { type: "round-text", round: rounds + 3, text: LAST.content[0].text },
    { type: "run-end", status: "done", ts: T0 + 9 },
  ];
};

describe("the page, before the turn's work is read", () => {
  /** @type {ReturnType<typeof stubDocument>} */
  let dom;
  /** @type {typeof import("../src/ui/harness/conversation/timeline.js").createTimeline} */
  let createTimeline;
  before(async () => {
    dom = stubDocument();
    const g = /** @type {any} */ (globalThis);
    g.requestAnimationFrame ||= () => 0;
    g.cancelAnimationFrame ||= () => {};
    for (const k of ["IntersectionObserver", "ResizeObserver"]) g[k] ||= class { observe() {} unobserve() {} disconnect() {} };
    g.getComputedStyle ||= () => ({});
    g.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
    g.sessionStorage ||= g.localStorage;
    Object.assign(g.window, { setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, getSelection: () => ({ toString: () => "", removeAllRanges() {}, rangeCount: 0 }) });
    dom.document.addEventListener ||= () => {};
    dom.document.removeEventListener ||= () => {};
    ({ createTimeline } = await import("../src/ui/harness/conversation/timeline.js"));
  });
  after(() => dom.restore());

  const ROUNDS = 200;
  /** The turn as the server hands it once it ended: its last message, and the end of the work its answer begins in. */
  const reading = (work = long(ROUNDS)) => ({ turns: [{ n: 1, turnId: 7, startedAt: T0, endedAt: T0 + 9, requestIds: ["r"], run: true, user: user("stop"), final: LAST, workCount: work.length, tally: { legs: 1, calls: 1 }, ends: workSteps(work.slice(startOf(work)), "anthropic") }] });
  const walk = (/** @type {any} */ n) => [n, ...[...(n.children || [])].flatMap(walk)];
  /** The turn drawn, and which part of it holds each text: "answer", "fold" or "apart". @param {any} turn @param {any[] | null} log */
  const drawn = (turn, log) => {
    turn.segments = [];
    turn.aligned = log && labels.alignEvents(/** @type {any} */ (log));
    turn.steers = [];
    const host = document.createElement("div");
    const tl = createTimeline(host, /** @type {any} */ ({ onPauseChange() {} }));
    tl.render(/** @type {any} */ ({ turns: [turn], live: null }));
    if (log) tl.placeCards(turn, turn.aligned);
    const el = /** @type {any} */ (host.querySelectorAll(".assistant-turn")).at(-1);
    const final = [...el.children].find((n) => n.classList?.contains("a-final"));
    const folds = el.querySelectorAll("details.work-fold");
    return (/** @type {string} */ said) => {
      const at = turn.segments.findIndex((/** @type {any} */ s) => s.block?.text === said);
      const node = turn.segments[at]?.el;
      return !node ? "not on the page" : walk(final).includes(node) ? "answer" : folds.some((/** @type {any} */ f) => walk(f).includes(node)) ? "fold" : walk(el).includes(node) ? "apart" : "not on the page";
    };
  };

  for (const [name, log] of /** @type {[string, any[] | null][]} */ ([["its run's log read", events(ROUNDS)], ["its log kept no more", null]]))
    test(`the report stands in the answer from the first draw to the last stretch: ${name}`, () => {
      const work = long(ROUNDS);
      const [turn] = transcriptTurns(reading());
      const stretches = [null, { from: 0, total: work.length, next: 300, work: workSteps(work.slice(0, 300), "anthropic") }, { from: 300, total: work.length, next: null, work: workSteps(work.slice(300), "anthropic") }];
      for (const s of stretches) {
        if (s) assert.equal(takeWork(turn, s), true);
        const at = drawn(turn, log);
        assert.deepEqual([at(REPORT), at(LAST.content[0].text)], ["answer", "answer"], `next ${turn.held.next}`);
        assert.equal(turn.blocks.filter((/** @type {any} */ b) => b.text === REPORT).length, 1, "once");
        if (s) assert.ok(turn.segments.findIndex((/** @type {any} */ x) => x.block?.text === "Step 1.") < turn.segments.findIndex((/** @type {any} */ x) => x.block?.text === REPORT), "in the order said");
      }
      assert.equal(turn.blocks.length, ROUNDS + 2);
      assert.ok(turn.blocks.every((/** @type {any} */ b) => b.rear === undefined), "nothing is missing: the rounds count from the start");
      assert.deepEqual(turn.held.parts.filter((/** @type {any} */ p) => p.tools).flatMap((/** @type {any} */ p) => p.tools).length, ROUNDS + 2, "each call once");
    });

  test("sent back by its Stop hook, the report stands outside the work, whatever it did after", () => {
    const [turn] = transcriptTurns(reading());
    assert.equal(drawn(turn, events(ROUNDS, true))(REPORT), "apart");
  });

  // (the review's find: its thinking counted as words, and the report's place was a round too early)
  test("a model's thinking beside the pauses moves no words", () => {
    const work = long(ROUNDS);
    work[2 * ROUNDS + 2].content.unshift({ type: "thinking", thinking: "Pause them." });
    const [turn] = transcriptTurns(reading(work));
    const at = drawn(turn, events(ROUNDS));
    assert.deepEqual([at(REPORT), at(LAST.content[0].text)], ["answer", "answer"]);
  });

  // (the review's find: the words read last stood outside the work as the reply its agent had been sent back from)
  test("a reply it was sent back from, its words not read yet, stands for no other words", () => {
    const log = events(ROUNDS);
    log.splice(log.findIndex((e) => e.round === 180 && e.type === "round-text"), 0, { type: "turn-state", from: "acting", to: "planning", why: "Filament's words as its turn would end", woke: true, ts: T0 + 5 });
    const work = long(ROUNDS);
    for (const ends of [reading().turns[0].ends, []]) {
      const [turn] = transcriptTurns({ turns: [{ ...reading().turns[0], ends }] });
      takeWork(turn, { from: 0, total: work.length, next: 300, work: workSteps(work.slice(0, 300), "anthropic") });
      drawn(turn, log);
      assert.equal(labels.wokeReplies(turn.segments, turn.aligned.byRound).size, 0);
      takeWork(turn, { from: 300, total: work.length, next: null, work: workSteps(work.slice(300), "anthropic") });
      drawn(turn, log);
      assert.deepEqual([...labels.wokeReplies(turn.segments, turn.aligned.byRound).keys()].map((/** @type {any} */ s) => s.block.text), ["Step 180."]);
    }
  });

  test("a fresh reading keeps the work read and the end of it", () => {
    const work = long(ROUNDS);
    const [was] = transcriptTurns(reading());
    takeWork(was, { from: 0, total: work.length, next: 300, work: workSteps(work.slice(0, 300), "anthropic") });
    const [now] = withReadWork(transcriptTurns(reading()), [was]);
    takeWork(now, { from: 300, total: work.length, next: null, work: workSteps(work.slice(300), "anthropic") });
    assert.equal(now.blocks.filter((/** @type {any} */ b) => b.text === REPORT).length, 1);
    assert.equal(now.blocks.length, ROUNDS + 2);
  });
});

describe("from the server", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  const root = mkdtempSync(join(tmpdir(), "filament-turn-answer-"));
  before(async () => {
    shim = await startApp({ configure: (cfg) => { cfg.agentLoop = { enabled: true, roots: [root] }; } });
  });
  after(async () => {
    await shim.stop();
    await removeDirs(root);
  });

  test("the transcript, each stretch of work and a lead's read hold the report", async () => {
    const made = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, preset: "plain" } });
    const id = String((await made.json()).id);
    const { memory, sessions } = /** @type {any} */ (shim.app);
    const work = long(160); // 324 messages: the answer's end would be cut from the first stretch by 24 of them
    const { turnId } = memory.archive.beginTurn(id, { requestId: "r1", model: "m", upstream: "u", userMessage: user("stop"), meta: { format: "anthropic" } });
    memory.archive.addWork(turnId, work);
    memory.archive.finishTurn(turnId, { finalMessage: LAST, requestId: "r1" });
    const at = `/api/sessions/${encodeURIComponent(id)}`;
    const [t] = (await (await shim.api(`${at}/transcript?work=held`)).json()).turns;
    assert.equal(t.ends[0].content[0].text, REPORT);
    assert.deepEqual(t.ends[1].tools.map((/** @type {any} */ c) => c.card.title), ["Pause a task", "Pause a task"]);
    assert.equal(t.final.content[0].text, LAST.content[0].text, "its last message as it was");
    const stretch = await (await shim.api(`${at}/turns/1/work?from=0`)).json();
    assert.deepEqual([stretch.next, stretch.work.length], [null, 162], "no stretch ends inside the answer");
    const both = `${REPORT}\n\n${LAST.content[0].text}`;
    assert.equal(sessions.besideFacts(id).last.text, both);
    assert.equal(sessions.turnRead(id, 1).reply, both);
  });
});
