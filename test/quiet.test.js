// @ts-check
// Keeping the person informed (core/quiet.js, n2; the parity contract's MT-23): a stretch of the agent's steps with no
// words to the person is said to it once each `steps` of them, three times in a stretch at most, as Claude Code says it
// to its own model; words to the person, or the person's own, begin a new stretch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { createQuiet, createSteps, QUIET_MARK, QUIET_MOST, quietWords } from "../src/core/quiet.js";
import { runAgentTurn } from "../src/app/agent/loop.js";
import { toolSetFor } from "../src/app/agent/tools.js";

test("the counter: said at the count, again after as many more, three times a stretch at most; words begin a new stretch", () => {
  const q = createQuiet(5);
  const steps = (/** @type {number} */ n, spoke = false) => Array.from({ length: n }, () => (q.reply(spoke), q.due()));
  assert.deepEqual(steps(4), ["", "", "", ""]);
  assert.deepEqual(steps(1), [quietWords(5)]);
  assert.deepEqual(steps(5).filter(Boolean), [quietWords(10)]);
  assert.deepEqual(steps(5).filter(Boolean), [quietWords(15)]);
  assert.equal(QUIET_MOST, 3);
  assert.deepEqual(steps(20).filter(Boolean), [], "three times a stretch at most");
  // Words to the person begin a new stretch.
  steps(1, true);
  assert.deepEqual(steps(5).filter(Boolean), [quietWords(5)]);
  // And so do the person's own.
  steps(3);
  q.heard();
  assert.deepEqual(steps(4), ["", "", "", ""]);
  assert.ok(quietWords(7).includes(QUIET_MARK));
  // (fails before: yes — the review of n2: a turn resumed after a permission's Allow counted from nothing again)
  // A turn that pauses goes on with its stretch: three steps before, two after.
  const before = createQuiet(5);
  for (let i = 0; i < 3; i++) before.reply(false);
  const after = createQuiet(5, before.state());
  after.reply(false);
  assert.equal(after.due(), "");
  after.reply(false);
  assert.equal(after.due(), quietWords(5));
  // (fails before: yes — the review of n2: the count said assumed every earlier line came at exactly `steps`)
  // The count said is the stretch's steps in all, however its lines fell.
  const late = createQuiet(5, { silent: 6, said: 0, steps: 6 });
  assert.equal(late.due(), quietWords(6));
  for (let i = 0; i < 5; i++) late.reply(false);
  assert.equal(late.due(), quietWords(11));
  // 0 steps: never said.
  const off = createQuiet(0);
  for (let i = 0; i < 20; i++) off.reply(false);
  assert.equal(off.due(), "");
});

// (fails before: yes — t-coder-quiet: a coding agent's steps were counted nowhere)
test("a coding agent's steps read off its updates: a call after one ended begins one, calls under way together are one, and its words make the next step one that spoke", () => {
  const q = createQuiet(2);
  const s = createSteps(q);
  /** A step of `n` calls that run together, then end. @param {number} n */
  const step = (n) => {
    const began = Array.from({ length: n }, () => s.call());
    for (let i = 0; i < n; i++) s.end();
    return began;
  };
  s.said();
  assert.deepEqual(step(1), [true], "the turn's first call begins a step: one that spoke");
  assert.equal(q.due(), "");
  assert.deepEqual(step(3), [true, false, false], "three calls under way together: one step");
  assert.equal(q.due(), "");
  step(1);
  assert.equal(q.due(), quietWords(2), "two silent steps");
  // Words said before the next call: that step spoke, a new stretch.
  s.said();
  step(1);
  step(1);
  assert.equal(q.due(), "");
  step(1);
  assert.equal(q.due(), quietWords(2));
});

// (fails before: yes — one Codex reply that ran 15 commands was said as 15 steps, three reminders in two seconds)
test("an agent that reports each reply as it ends: a reply's calls are one step however many run one after another", () => {
  const q = createQuiet(2);
  const s = createSteps(q, { reports: true });
  /** A reply whose program runs `n` calls one after another, then reports it. @param {number} n */
  const reply = (n) => {
    const began = Array.from({ length: n }, () => {
      const b = s.call();
      s.end();
      return b;
    });
    s.over();
    return began;
  };
  assert.deepEqual(reply(4), [true, false, false, false]);
  assert.equal(q.owes(), false);
  reply(3);
  assert.equal(q.line(), quietWords(2));
  assert.ok(q.owes());
  s.said();
  reply(5);
  assert.deepEqual(q.state(), { silent: 0, said: 0, steps: 0 }, "a reply that spoke begins a new stretch");
  // A provider that counts no tokens has no report: the next reply's words or thoughts end the one before.
  const r = createQuiet(5);
  const t = createSteps(r, { reports: true });
  for (let i = 0; i < 3; i++) {
    t.thought();
    for (let c = 0; c < 4; c++) (t.call(), t.end());
  }
  assert.equal(r.state().steps, 3);
});

// (fails before: yes — a Claude Code reply whose edits ran one after another was counted a step an edit)
test("an agent that names each reply: its calls are one step by that name, whether they run together or one after another", () => {
  const q = createQuiet(5);
  const s = createSteps(q);
  for (const [msg, n] of /** @type {const} */ ([["m1", 3], ["m2", 1], ["m3", 4]])) {
    for (let i = 0; i < n; i++) {
      assert.equal(s.call(msg), i === 0);
      s.end();
    }
  }
  assert.equal(q.state().steps, 3);
  assert.equal(s.call(), false, "a call whose reply is named elsewhere begins none");
  // The turn's first call is told ahead of its reply's name: one step.
  const f = createQuiet(5);
  const first = createSteps(f);
  first.call();
  first.call("m1");
  first.end();
  first.call("m1");
  assert.equal(f.state().steps, 1);
  s.said();
  s.call("m4");
  assert.equal(q.state().steps, 0);
});

// (fails before: yes — the review of t-coder-quiet, sa_70497b0b: a line said later than it fell due went after words to
// or from the person, said the steps as they stood when it fell due, and another fell due over it, counted twice)
test("a line said later than it falls due: owed until it went, its steps counted to then, and words to or from the person before then owe none", () => {
  const q = createQuiet(2);
  const s = createSteps(q);
  const step = () => {
    s.call();
    s.end();
  };
  step();
  step();
  assert.ok(q.owes());
  step();
  assert.equal(q.line(), quietWords(3), "its steps as they stand as it goes");
  assert.ok(q.owes(), "owed until it went: never another over it");
  q.told();
  assert.equal(q.owes(), false);
  assert.deepEqual(q.state(), { silent: 0, said: 1, steps: 3 });
  step();
  step();
  assert.ok(q.owes(), "the next two steps on from its going");
  q.heard();
  assert.equal(q.owes(), false, "the person's words: a new stretch");
  step();
  step();
  assert.ok(q.owes());
  s.said();
  assert.ok(s.spoke(), "the step under way spoke: a line owed goes no more");
  step();
  assert.equal(q.owes(), false, "its words: a new stretch at its next step");
});

const toolUse = (/** @type {string} */ id, /** @type {string} */ name, /** @type {any} */ input) => ({ type: "tool_use", id, name, input });
const reply = (/** @type {any[]} */ content) => ({ ok: true, status: 200, json: { content, usage: { input_tokens: 10, output_tokens: 5 } }, id: null });
const sink = { blocks: 0, text() {}, thinking() {}, signThinking() {}, endBlock() { this.blocks += 1; }, count() { return this.blocks; } };

/**
 * A turn whose model reads a file each step for `steps` steps, with words or without, then ends: the requests it sent.
 * `noteAt`: the person types a message while the model makes that step's reply.
 * @param {{ steps: number, words?: boolean, quietSteps?: number, noteAt?: number }} o
 */
const scripted = async ({ steps, words = false, quietSteps = 5, noteAt = 0 }) => {
  /** @type {any[]} */
  const bodies = [];
  /** The run's mailbox: what the person typed, read once. @type {any[]} */
  const mail = [];
  let n = 0;
  const out = await runAgentTurn(/** @type {import("../src/app/agent/loop.js").LoopArgs} */ ({
    model: "m",
    messages: [{ role: "user", content: "look around" }],
    system: "s",
    tools: toolSetFor({ delegateRead: false }),
    modeNow: () => "edit",
    quietSteps,
    root: tmpdir(),
    readerModel: "",
    maxTokens: 100,
    call: async ({ body }) => {
      bodies.push(structuredClone(body));
      n++;
      if (n === noteAt) mail.push({ kind: "note", text: "Keep going.", id: "m1" });
      return n <= steps ? reply([...(words ? [{ type: "text", text: `Reading part ${n}.` }] : []), toolUse(`r${n}`, "read", { path: "a.txt" })]) : reply([{ type: "text", text: "Done." }]);
    },
    costOf: () => 0,
    runHand: async (/** @type {string} */ name) => `${name} ran`,
    delegateRead: null,
    mailbox: {
      read: (/** @type {((m: any) => boolean) | undefined} */ pick) => {
        const taken = mail.filter((m) => !pick || pick(m));
        for (const m of taken) mail.splice(mail.indexOf(m), 1);
        return taken;
      },
    },
    permissions: null,
    tree: null,
    onEvent: () => {},
    previewChars: 0,
    sink,
    signal: null,
    resume: null,
  }));
  assert.equal(out.status, "done");
  /** How many times the stretch's words stand in a request's newest message. @param {any} body */
  const said = (body) => JSON.stringify(body.messages.at(-1)).split(QUIET_MARK).length - 1;
  return { bodies, said, notes: out.notes };
};

// (fails before: yes — n2: the native loop never told its model it had gone a stretch of steps without a word to the
// person; Claude Code tells its own)
test("a silent turn past the setting is asked once, on the step's results; a turn that speaks is asked nothing", async () => {
  const silent = await scripted({ steps: 7 });
  // The 5th step's results ride the 6th request.
  assert.deepEqual(silent.bodies.map(silent.said), [0, 0, 0, 0, 0, 1, 0, 0]);
  assert.ok(JSON.stringify(silent.bodies[5].messages.at(-1)).includes(quietWords(5)));
  assert.ok(silent.notes.some((x) => /stretch of steps with no words to the person/.test(x)), silent.notes.join("\n"));
  // Everything before the newest message is as the request before sent it (its cache marks aside): the provider's
  // cache holds.
  const bare = (/** @type {any} */ v) => JSON.parse(JSON.stringify(v, (k, x) => (k === "cache_control" ? undefined : x)));
  assert.deepEqual(bare(silent.bodies[6].messages.slice(0, silent.bodies[5].messages.length)), bare(silent.bodies[5].messages));
  const speaking = await scripted({ steps: 7, words: true });
  assert.deepEqual(speaking.bodies.map(speaking.said), [0, 0, 0, 0, 0, 0, 0, 0]);
  // Off: never.
  const off = await scripted({ steps: 7, quietSteps: 0 });
  assert.deepEqual(off.bodies.map(off.said), [0, 0, 0, 0, 0, 0, 0, 0]);
});

test("the person's message while the agent works begins a new stretch", async () => {
  // Typed during the 3rd step: heard at its boundary, so five more steps run before the line — on the 8th step's results.
  const noted = await scripted({ steps: 9, noteAt: 3 });
  assert.deepEqual(noted.bodies.map(noted.said), [0, 0, 0, 0, 0, 0, 0, 0, 1, 0]);
  assert.ok(JSON.stringify(noted.bodies[3].messages.at(-1)).includes("Keep going."), "the note reached the model");
});
