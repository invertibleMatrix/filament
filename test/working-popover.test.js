// @ts-check
// What the Working popover says (the owner's of 12-26: "my Working popover view under the composer, see what can be
// improved in here"): what goes on now first, the plan around where it stands and as the Plan page counts it, each
// agent by its task with what it does now.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";

/** @type {any} */
let doc;
/** @type {typeof import("../src/ui/harness/conversation/working.js")} */
let w;
before(async () => {
  doc = stubDocument();
  w = await import("../src/ui/harness/conversation/working.js");
});
after(() => doc.restore());

const NOW = 1_800_000_000_000;
const MIN = 60_000;
const turn = { phase: "running", startedAt: NOW - 252_000, round: 12, error: "", doing: "running npm test", state: "acting", asks: "" };
/** @param {any} [o] */
const agent = (o = {}) => ({ id: "s1", status: "running", origin: "agent", background: true, model: "claude-code-work/opus-xhigh", description: "Map the parser", card: { tag: "reviewer", name: "Reviewer" }, startedAt: NOW - 90_000, exchanges: [{ description: "Map the parser", startedAt: NOW - 90_000, status: "running" }], progress: { round: 3, tool: { name: "Read", args: "a.js" } }, ...o });

test("how long, in whole seconds, then minutes with their seconds, then minutes alone", () => {
  assert.deepEqual([0, 48_900, 84_000, 9 * MIN + 59_000, 10 * MIN, 65 * MIN].map(w.elapsed), ["0s", "48s", "1m 24s", "9m 59s", "10m", "1h 05m"]);
  assert.equal(w.elapsed(-5000), "0s", "a clock a little ahead is no time at all");
});

// (fails before: yes — the popover said nothing of the turn itself but when it reached its agent)
test("now: the running call, since the turn began, with its step and its agent", () => {
  assert.deepEqual(w.nowWords({ turn, coder: { name: "Claude Code", sentAt: NOW - 4 * MIN } }, NOW), { title: "Running npm test", since: turn.startedAt, facts: "Step 12 · Claude Code got the message 4m ago", tone: "", still: false });
  assert.equal(w.nowWords({ turn: { ...turn, doing: "", state: "observing" } }, NOW)?.title, "Reading results");
  assert.equal(w.nowWords({ turn: { ...turn, doing: "", state: null } }, NOW)?.title, "Thinking");
  const asks = w.nowWords({ turn: { ...turn, phase: "asks", asks: "Waiting for your answer" } }, NOW);
  assert.deepEqual([asks?.title, asks?.tone, asks?.still], ["Waiting for your answer", "warn", true]);
  const room = w.nowWords({ turn, compacting: { since: NOW - 5000, percent: 62.4 } }, NOW);
  assert.deepEqual([room?.title, room?.facts, room?.since], ["Making room in the context window", "62% there", NOW - 5000]);
  const failed = w.nowWords({ turn: { ...turn, phase: "failed", error: "529 overloaded" } }, NOW);
  assert.deepEqual([failed?.tone, failed?.facts], ["error", "529 overloaded"]);
});

test("now, between turns: said only while something goes on without one", () => {
  const ended = { ...turn, phase: "ended" };
  assert.equal(w.nowWords({ turn: ended }, NOW), null);
  assert.equal(w.nowWords({ turn: ended, subagents: [agent()] }, NOW)?.title, "The turn is over; what it started goes on");
  assert.equal(w.nowWords({ turn: ended, subagents: [agent({ status: "done" })] }, NOW), null);
});

// (fails before: yes — four "Revie…"s beside a raw model id, no time and nothing of what each did)
test("an agent by its task, since when, and who it is with what it does now; a wait says itself", () => {
  const r = w.agentRow(agent());
  assert.deepEqual([r.name, r.since, r.does, r.tone], ["Map the parser", NOW - 90_000, "Reviewer · Opus Xhigh · Read a.js", "running"]);
  assert.match(r.title, /claude-code-work\/opus-xhigh[^]*Step 3/, "the model's whole id on hover");
  assert.equal(w.agentRow(agent({ progress: { round: 1, words: "First.\nLooking at the lexer" } })).does, "Reviewer · Opus Xhigh · Looking at the lexer");
  assert.equal(w.agentRow(agent({ waiting: { since: NOW, words: "a free slot" } })).does, "Reviewer · Opus Xhigh · waits its turn");
  const again = w.agentRow(agent({ exchanges: [{ description: "Map the parser", startedAt: NOW - 9 * MIN, endedAt: NOW - 8 * MIN }, { description: "And the lexer", startedAt: NOW - 1000 }] }));
  assert.deepEqual([again.name, again.since], ["And the lexer", NOW - 1000], "a follow-up's own task and time");
  const asking = agent({ progress: { asking: { question: "May I run it?" } } });
  assert.equal(w.agentRow(asking).tone, "warn");
  assert.deepEqual(w.askingRows([agent({ id: "s2" }), asking]).map((x) => [x.id, x.asks]), [["s1", "May I run it?"]]);
});

const plan = (/** @type {string} */ marks) => [...marks].map((c, i) => ({ text: `Item ${i + 1}`, status: c === "x" ? "done" : c === ">" ? "doing" : "pending" }));
const around = (/** @type {any} */ m) => {
  const p = w.planAround(m, { atWork: true });
  return p && [`${p.done} of ${p.all}`, p.items.map((x) => `${{ done: "x", doing: ">", next: "-" }[x.state]}${x.text}${x.step ? ` (${x.step})` : ""}`), p.more];
};

// (fails before: yes — the first six items, whatever was in progress, and no word of the rest)
test("a checklist around where it stands: the one done before it, the one in progress, the next two, and how many more", () => {
  assert.deepEqual(around({ plan: plan("xxxxxxxx>-----") }), ["8 of 14", ["xItem 8", ">Item 9", "-Item 10", "-Item 11"], 3]);
  assert.deepEqual(around({ plan: plan("xx>-x-") }), ["3 of 6", ["xItem 2", ">Item 3", "-Item 4", "-Item 6"], 0], "worked out of its order, it still reads downward");
  assert.deepEqual(around({ plan: plan("x---") }), ["1 of 4", ["xItem 1", "-Item 2", "-Item 3", "-Item 4"], 0], "nothing in progress: what comes next says where it stands");
  assert.deepEqual(around({ plan: plan("xx") }), ["2 of 2", ["xItem 2"], 0]);
  assert.equal(around({ plan: [] }), null);
});

// (fails before: yes — the popover counted the checklist, 1/3, beside the Plan tab's 2/4 of the graph it stood in)
test("the task graph where the Plan page shows it, counted as its tab counts it, a task's checklist its step", () => {
  const graph = {
    closed: null, stepsOf: "pop", stepsListed: true, counts: { total: 6, done: 2, dropped: 1 },
    tasks: [
      { id: "a", name: "First", state: "done", endedAt: NOW - 50 }, { id: "b", name: "Second", state: "done", endedAt: NOW - 90 }, { id: "gone", name: "Dropped", state: "dropped" },
      { id: "step", name: "A step of others", state: "running", subtasks: ["pop"] },
      { id: "pop", name: "The popover", state: "running", startedAt: NOW - MIN, list: [{ text: "Read", status: "done" }, { text: "Draw", status: "doing" }, { text: "Test", status: "pending" }] },
      { id: "late", name: "A release", state: "waiting", ready: false }, { id: "bar", name: "The bar", state: "waiting", ready: true },
    ],
  };
  const m = { graph, plan: plan("x>-"), planned: /** @type {const} */ ("plan") };
  assert.deepEqual(around(m), ["2 of 5", ["xFirst", ">The popover (2 of 3: Draw)", "-The bar", "-A release"], 0]);
  assert.deepEqual(w.planAround(m, { atWork: true })?.items.map((x) => x.id), ["a", "pop", "bar", "late"], "each opens on the plan");
  // A checklist of its own beside an older graph is the plan, as on the page.
  assert.equal(around({ graph: { ...graph, stepsListed: false }, plan: plan("x>-"), planned: "plan" })?.[0], "1 of 3");
  assert.equal(around({ graph: { ...graph, closed: { at: NOW } }, plan: [], planned: "graph" }), null, "a closed graph has nothing to say here");
});

test("a terminal of the chat's folder or inside it, whatever its slashes and case", async () => {
  const { inFolder } = await import("../src/ui/harness/lib/commands.js");
  assert.deepEqual(["C:\\Work\\app", "c:/work/app/web/", "C:/work/app-2", "D:/work/app", ""].map((f) => inFolder(f, "c:/work/app")), [true, true, false, false, false]);
});
