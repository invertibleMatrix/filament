// @ts-check
// A turn's answer never folds away as work because the agent kept its own record after it (the owner's of 12-04: "end
// turn responses should not get folded and be presented in root of the transcript"). An agent in Filament writes its
// report, then ticks its plan, closes its task graph or notes a memory, and says a last line: the last line was the
// answer, and the report folded under "Worked for …" with the work. Now the words right before the last text, with only
// thinking and such record-keeping between them, stand with it under the fold; anything that did work ends them.
// (fails before: yes — the report folded with the work, and the fold took the record-keeping calls as work)
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import * as labels from "../src/ui/harness/lib/labels.js";
import { cardOf } from "../src/core/tool-vocab.js";
import { chipActions } from "../src/ui/harness/conversation/tools/layout.js";

const T0 = 1_800_000_000_000;
/** A call's start and end, as a run says them. @param {number} round @param {string} id @param {string} name @param {any} card */
const call = (round, id, name, card) => [
  { type: "tool-start", round, name, args: card.subject, id, card },
  { type: "tool-end", round, name, ok: true, ms: 5, id, card, chars: 2, preview: "ok" },
];
const TODO = { kind: "todo", title: "Plan", subject: "7 items" };
const TASKS = { kind: "tasks", title: "Close the task graph", subject: "Shipped." };
const MEMORY = { kind: "other", title: "Remember", subject: "a rule" };
const SHELL = { kind: "shell", title: "Run", subject: "npm test" };

describe("what keeps the turn's own record", () => {
  test("its plan, its task graph, a memory noted; never a command, a read or a memory looked up", () => {
    const { keepsRecord } = labels;
    assert.equal(keepsRecord({ name: "checklist", card: TODO }), true);
    assert.equal(keepsRecord({ name: "TodoWrite", card: { kind: "todo" } }), true, "a coding agent's own todo list too");
    assert.equal(keepsRecord({ name: "tasks", card: TASKS }), true);
    for (const name of ["filament_memory_remember", "mcp__filament__filament_memory_correct", "filament_memory_confirm", "filament_memory_close", "filament_memory_forget"])
      assert.equal(keepsRecord({ name, card: MEMORY }), true, name);
    for (const name of ["filament_memory_search", "filament_memory_load", "filament_recall"]) assert.equal(keepsRecord({ name, card: MEMORY }), false, `${name} reads`);
    assert.equal(keepsRecord({ name: "Bash", card: SHELL }), false);
    assert.equal(keepsRecord({ name: "Read", card: { kind: "read" } }), false);
    assert.equal(keepsRecord(null), false);
  });

  // The task graph's cards as core draws them (core/tool-vocab.js): the page tells its actions by their titles.
  test("the task graph's record moved, by its card's words: never a start, a note to a task's agent or a merge", () => {
    const { keepsRecord } = labels;
    const graph = (/** @type {any} */ input) => keepsRecord({ name: "tasks", card: cardOf("tasks", input) });
    const one = { id: "t1", name: "Fix it" };
    for (const input of [
      { action: "add", tasks: [one] }, { action: "add", tasks: [one, { id: "t2", name: "Ship" }] }, { action: "pause", id: "t1", checkpoint: "half" },
      { action: "done", id: "t1", summary: "Fixed." }, { action: "change", tasks: [one] }, { action: "change", tasks: [one, one] }, { action: "drop", ids: ["t1"] },
      { action: "drop", ids: ["t1", "t2"] }, { action: "close", reason: "Shipped." }, { action: "show" }, { action: "keep", title: "Plan", text: "…" },
      { action: "read", title: "Plan" }, { action: "find", words: "cache" },
    ])
      assert.equal(graph(input), true, input.action);
    for (const input of [{ action: "start", ids: ["t1"] }, { action: "start", ids: ["t1", "t2"] }, { action: "note", id: "t1", note: "also the docs" }, { action: "merge", id: "t1" }, { action: "something else" }])
      assert.equal(graph(input), false, input.action);
  });

  // Every coding agent's way to note a memory, carded as core cards it: by the tool's own name, by its MCP name, or
  // through Filament's mcp tool, whose call cards as the tool it reaches.
  test("a memory noted however the agent called it; never one looked up, nor another server's tool of that name", () => {
    const { keepsRecord } = labels;
    const kept = (/** @type {string} */ name, /** @type {any} */ input) => keepsRecord({ name, card: cardOf(name, input) });
    const door = (/** @type {string} */ tool, /** @type {any} */ args) => kept("mcp", { action: "call", server: "filament", tool, args });
    assert.equal(kept("filament_memory_remember", { text: "a rule" }), true, "the loop's own name");
    assert.equal(kept("mcp__filament__filament_memory_correct", { id: "i1", text: "now this" }), true, "a coding agent's MCP name");
    assert.equal(door("filament_memory_remember", { text: "a rule" }), true, "through the mcp tool");
    assert.equal(kept("mcp", { action: "call", tool: "mcp__filament__filament_memory_close", args: { id: "i1", because: "done" } }), true, "through the mcp tool, by its whole name");
    assert.equal(door("checklist", { items: [{ text: "Ship", status: "done" }] }), true, "a plan ticked through the mcp tool");
    assert.equal(door("filament_memory_search", { query: "cache" }), false, "a memory looked up");
    assert.equal(kept("mcp__other__filament_memory_remember", { text: "a rule" }), false, "another server's tool");
  });

  test("a round only kept it when every call did and it drew nothing else", () => {
    const { recordsOnly } = labels;
    const cell = (/** @type {any[]} */ tools, /** @type {any} */ more = {}) => ({ order: tools.map((_, i) => `t${i}`), tools: new Map(tools.map((t, i) => [`t${i}`, t])), ...more });
    const tick = { name: "checklist", card: TODO };
    const note = { name: "filament_memory_remember", card: MEMORY };
    assert.equal(recordsOnly(cell([tick, note])), true);
    assert.equal(recordsOnly(cell([tick, { name: "Bash", card: SHELL }])), false, "a command among them is work");
    assert.equal(recordsOnly(cell([])), false, "a round that called nothing");
    assert.equal(recordsOnly(null), false);
    for (const [what, more] of /** @type {[string, any][]} */ ([
      ["a snapshot: it wrote", { snapshots: [{}] }],
      ["a hook of the person's", { hooks: [{}] }],
      ["a sub-agent's report", { reports: [{}] }],
      ["a sub-agent's mark", { marks: [{}] }],
      ["an envelope", { envelopes: [{}] }],
      ["a compaction", { compactions: [{}] }],
      ["a message of the person's read", { steers: [{ read: true }] }],
      ["tasks vetoed", { vetoed: 2 }],
    ]))
      assert.equal(recordsOnly(cell([tick], more)), false, what);
    assert.equal(recordsOnly(cell([tick], { steers: [{ read: false }] })), true, "a message still waiting is not read");
  });
});

describe("the answer's words before its last text", () => {
  const text = (/** @type {string} */ t) => ({ kind: "block", block: { type: "text", text: t } });
  const think = () => ({ kind: "block", block: { type: "thinking", text: "" } });
  const work = { kind: "cards" };
  const records = { kind: "cards", records: true };
  const interim = text("Running the tests.");
  const report = text("Here is the report.");
  const last = text("Done.");

  test("stand with it across thinking and record-keeping, settled and live; the work before them folds", () => {
    const t1 = think();
    const t2 = think();
    for (const live of [false, true]) {
      const split = labels.foldSplit([interim, work, t1, report, records, t2, records, last], { live });
      assert.equal(split.lastText, last, live ? "live" : "settled");
      assert.deepEqual(split.earlier, [report], live ? "live" : "settled");
      assert.deepEqual(split.fold, [interim, work, t1, records, t2, records], "the record-keeping folds with the work; the report does not");
    }
  });

  test("anything that did work between them ends them: the words before it fold, as before", () => {
    assert.deepEqual(labels.foldSplit([interim, work, report, work, last]).earlier, []);
    assert.deepEqual(labels.foldSplit([interim, work, report, records, work, last]).earlier, [], "record-keeping, then work");
    assert.deepEqual(labels.foldSplit([work, report, { kind: "compacted" }, last]).earlier, [], "a compaction's line");
    assert.deepEqual(labels.foldSplit([work, interim, records, report, records, last]).earlier, [interim, report], "every word back to the work, in order");
    // A round between them that drew no box here (an ask, standing apart) or after which the agent was woken: the
    // block after it is parted from the words before it.
    assert.deepEqual(labels.foldSplit([work, report, { ...think(), parted: true }, last]).earlier, []);
    assert.deepEqual(labels.foldSplit([work, report, { ...last, parted: true }]).earlier, []);
    const reportParted = { ...report, parted: true };
    assert.deepEqual(labels.foldSplit([work, interim, reportParted, records, last]).earlier, [reportParted], "the words after it still stand");
  });

  test("words alone, with no work, still stand above as they did; a turn with no last text has none", () => {
    assert.deepEqual(labels.foldSplit([report, records, last]).earlier, [report], "record-keeping is a fold of its own, so the words are the answer's");
    assert.deepEqual(labels.foldSplit([report, last]).lead, [report], "no work at all: the words stand above, as before");
    assert.deepEqual(labels.foldSplit([report, last]).earlier, []);
    assert.deepEqual(labels.foldSplit([work, records]).earlier, []);
  });
});

describe("the timeline", () => {
  /** @type {any} */
  let dom;
  /** @type {any} */
  let tl;
  /** @type {any} */
  let host;
  const g = /** @type {any} */ (globalThis);
  const ADDED = ["requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver", "ResizeObserver", "getComputedStyle", "localStorage", "sessionStorage"].filter((k) => !(k in g));
  before(async () => {
    dom = stubDocument();
    g.requestAnimationFrame ||= () => 0;
    g.cancelAnimationFrame ||= () => {};
    g.IntersectionObserver ||= class { observe() {} unobserve() {} disconnect() {} };
    g.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
    g.getComputedStyle ||= () => ({});
    g.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
    g.sessionStorage ||= g.localStorage;
    Object.assign(g.window, { setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, getSelection: () => ({ toString: () => "", removeAllRanges() {}, rangeCount: 0 }) });
    const d = /** @type {any} */ (dom.document);
    d.addEventListener ||= () => {};
    d.removeEventListener ||= () => {};
    const { createTimeline } = await import("../src/ui/harness/conversation/timeline.js");
    host = document.createElement("div");
    tl = createTimeline(host, /** @type {any} */ ({ onPauseChange() {} }));
  });
  after(() => {
    for (const k of ADDED) delete g[k];
    dom.restore();
  });

  const TEXTS = ["Running the tests.", "Here is the report.", "Done: the graph is closed."];
  /**
   * The owner's turn of 12-04 in small: round 1 ran the tests; round 2 wrote the report; rounds 3 and 4 ticked the plan,
   * noted a memory and closed the graph (or, `worked`, ran one more command); round 5 said its last line.
   * @param {boolean} worked
   */
  const events = (worked) => [
    { type: "run-start", kind: "coding-agent", meta: { agent: "Claude Code" }, ts: T0 },
    { type: "round-start", round: 1, blocksBefore: 0, ts: T0 + 1_000 },
    { type: "round-text", round: 1, text: TEXTS[0] },
    ...call(1, "t1", "Bash", SHELL),
    { type: "round-start", round: 2, blocksBefore: 1, ts: T0 + 60_000 },
    { type: "round-text", round: 2, text: TEXTS[1] },
    { type: "round-start", round: 3, blocksBefore: 2, ts: T0 + 61_000 },
    ...call(3, "t3", "checklist", TODO),
    ...call(3, "t4", "filament_memory_remember", MEMORY),
    { type: "round-start", round: 4, blocksBefore: 2, ts: T0 + 62_000 },
    ...(worked ? call(4, "t5", "Bash", SHELL) : call(4, "t5", "tasks", TASKS)),
    { type: "round-start", round: 5, blocksBefore: 2, ts: T0 + 63_000 },
    { type: "round-text", round: 5, text: TEXTS[2] },
  ];

  /** The turn drawn as it ran, then settled as the app keeps it. @param {any[]} evs @param {string} runId @param {string[]} [texts] */
  const settle = async (evs, runId, texts = TEXTS) => {
    const turn = /** @type {any} */ ({ n: 1, status: "streaming", past: false, blocks: [], steers: [], segments: [], runId, startedAt: T0 });
    turn.aligned = labels.alignEvents(evs);
    turn.steers = [...turn.aligned.steers.values()];
    const blocks = texts.map((text) => ({ type: "text", text }));
    const live = /** @type {any} */ ({ turn, reply: { blocks, tailClosed: false }, blockHandles: [] });
    const chat = /** @type {any} */ ({ turns: [turn], live });
    live.chat = chat;
    tl.render(chat);
    tl.startLive(live);
    tl.drawBlocks(live);
    await tl.finish(live, "done");
    turn.endedAt = T0 + 64_000;
    turn.blocks = blocks;
    chat.live = null;
    tl.render(chat);
    const turnEl = host.querySelector(".transcript").querySelectorAll(".assistant-turn").at(-1);
    /** Every node under `n`. @param {any} n @returns {any[]} */
    const walk = (n) => [n, ...[...(n.children || [])].flatMap(walk)];
    const elOf = (/** @type {string} */ t) => turn.segments.find((/** @type {any} */ x) => x.block?.text === t)?.el;
    const final = [...turnEl.children].find((n) => n.classList?.contains("a-final"));
    const folds = turnEl.querySelectorAll("details.work-fold");
    return {
      /**
       * Where a text stands: "answer" (under the fold), "fold", "apart" (in the turn, outside both: a reply the agent was
       * woken after) or "nowhere".
       * @param {string} t
       */
      where: (t) => {
        const el = elOf(t);
        if (walk(final).includes(el)) return "answer";
        if (folds.some((/** @type {any} */ f) => walk(f).includes(el))) return "fold";
        return walk(turnEl).includes(el) ? "apart" : "nowhere";
      },
      /** The answer's texts, in the order they stand. */
      order: () => walk(final).map((n) => texts.find((t) => elOf(t) === n)).filter(Boolean),
      /** The box of cards drawn apart, if any. */
      apart: () => walk(turnEl).find((n) => n.classList?.contains("apart-cards")),
      /** Every node of the turn, in the order they stand. */
      nodes: () => walk(turnEl),
      elOf,
      folds,
    };
  };

  test("settled, the report stands under the fold with the last line, the record-keeping folded with the work", async () => {
    const t = await settle(events(false), "r-kept");
    assert.deepEqual(TEXTS.map(t.where), ["fold", "answer", "answer"]);
    assert.deepEqual(t.order(), [TEXTS[1], TEXTS[2]], "the report, then the last line, as said");
    assert.equal(t.folds.length, 1, "one fold, holding the work and the record-keeping");
    assert.equal(t.folds[0].querySelector(".work-label").textContent, "Worked for 1m 4s · 4 tool calls");
  });

  // (fails before: no — a guard: only record-keeping lifts the report out; a command after it keeps today's fold)
  test("work after the report folds it with the work, as before", async () => {
    const t = await settle(events(true), "r-worked");
    assert.deepEqual(TEXTS.map(t.where), ["fold", "fold", "answer"]);
  });

  // (fails before: no — a guard: the reply the agent ended its turn on, before Filament woke it, stands apart as
  // wokeReplies places it; the record-keeping after the wake never pulls it into the answer)
  test("a reply the agent was woken after stands apart, never in the answer after it", async () => {
    const texts = ["Running the tests.", "Committed; the review runs.", "Done: the plan is ticked."];
    const t = await settle([
      { type: "run-start", kind: "coding-agent", meta: { agent: "Claude Code" }, ts: T0 },
      { type: "round-start", round: 1, blocksBefore: 0, ts: T0 + 1_000 },
      { type: "round-text", round: 1, text: texts[0] },
      ...call(1, "t1", "Bash", SHELL),
      { type: "round-start", round: 2, blocksBefore: 1, ts: T0 + 60_000 },
      { type: "round-text", round: 2, text: texts[1] },
      { type: "turn-state", from: "planning", to: "waiting", why: "waiting for its sub-agent to report", ts: T0 + 61_000 },
      { type: "turn-state", from: "waiting", to: "planning", why: "Filament's words to the agent", woke: true, ts: T0 + 62_000 },
      { type: "round-start", round: 3, blocksBefore: 2, ts: T0 + 62_500 },
      ...call(3, "t3", "checklist", TODO),
      { type: "round-start", round: 4, blocksBefore: 2, ts: T0 + 63_000 },
      { type: "round-text", round: 4, text: texts[2] },
    ], "r-woke", texts);
    assert.deepEqual(texts.map(t.where), ["fold", "apart", "answer"]);
    assert.deepEqual(t.order(), [texts[2]]);
  });

  // (fails before: no — a guard: words said before a round that only launched an agent that drew fold as they did, so its
  // row, drawn apart over the answer, never stands above words said before it)
  test("words before a round that only launched an agent that drew fold as before; its row stands between them and the answer; one that drew nothing folds with them", async () => {
    const texts = ["Running the tests.", "Here is the report.", "PM says fail it: done."];
    const question = "Should a fifth launch queue or fail?";
    const asking = [
      { type: "run-start", kind: "coding-agent", meta: { agent: "Claude Code" }, ts: T0 },
      { type: "round-start", round: 1, blocksBefore: 0, ts: T0 + 1_000 },
      { type: "round-text", round: 1, text: texts[0] },
      ...call(1, "t1", "Bash", SHELL),
      { type: "round-start", round: 2, blocksBefore: 1, ts: T0 + 60_000 },
      { type: "round-text", round: 2, text: texts[1] },
      { type: "round-start", round: 3, blocksBefore: 2, ts: T0 + 61_000 },
      { type: "tool-start", round: 3, id: "a1", name: "agent", args: question, card: { kind: "subagent", title: "agent", subject: question } },
      { type: "subagent-start", round: 3, parent: "a1", agentId: "sa_1", exchange: 0, description: question, agent: "pm", model: "zai/glm-5.3", prompt: question, card: { tag: "pm", name: "PM" }, asked: true },
      { type: "subagent-end", round: 3, parent: "a1", agentId: "sa_1", status: "done", ok: true, ms: 21_000, rounds: 2, toolCalls: 1, report: "Fail it.", model: "zai/glm-5.3" },
      { type: "tool-end", round: 3, id: "a1", ok: true, ms: 21_000 },
      { type: "round-start", round: 4, blocksBefore: 2, ts: T0 + 63_000 },
      { type: "round-text", round: 4, text: texts[2] },
    ];
    const plain = await settle(asking, "r-asked", texts);
    assert.deepEqual(texts.map(plain.where), ["fold", "fold", "answer"]);
    assert.equal(plain.apart(), undefined, "a saved agent that answered in words is a row of the work");
    chipActions.drewOf = () => ({ chain: "c1", drew: [{ id: "v1", title: "queue_map", bytes: 4, turn: 1 }] });
    try {
      const t = await settle(asking, "r-drew", texts);
      assert.deepEqual(texts.map(t.where), ["fold", "fold", "answer"]);
      const nodes = t.nodes();
      assert.ok(t.apart(), "the one that drew is drawn apart");
      assert.ok(nodes.indexOf(t.apart()) < nodes.indexOf(t.elOf(texts[2])), "over the answer");
    } finally {
      chipActions.drewOf = null;
    }
  });
});
