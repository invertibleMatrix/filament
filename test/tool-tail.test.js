// @ts-check
// What a coding agent's turn owes the end of Filament's next tool answer to it (tool-tail.js; checkpoint.js
// "tool-answer"): Cursor's CLI takes words only once a step ended, so what comes mid-turn rides the chat's own agent's
// next answer from Filament's tools — never a sub-agent's, nor another chat's — said once it went, kept where none came;
// a sub-agent's own turn owes its own tail (`tailOf`), which only its calls' answers take.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAgentTools } from "../src/app/agent-tools.js";
import { createAgentTurns } from "../src/app/agent-inbox.js";
import { createAgentRun } from "../src/app/agent-run.js";
import { CUT_LINE, REST_LINE, createToolTails, cutWords, tailOf } from "../src/app/agent/tool-tail.js";

// (fails before: yes — the nudge map of 11-10, c-via: a reader whose words wait for a step's end heard nothing of what
// came mid-turn; the loop's own rides its next tool result)
test("owed words ride the end of the chat's own agent's next answer, once; a sub-agent's answer and another chat's carry none", async () => {
  const tails = createToolTails();
  const tools = createAgentTools({ memory: null, memoryToolsOn: () => false, graphs: () => /** @type {any} */ ({ apply: () => ({ ok: true, text: "Added t1." }) }), turns: createAgentTurns(), subagents: () => null, membersOf: () => null, tails });
  const at = { chain: "c1", turn: null, graph: true, report: false, cwd: "/w", upstream: "cli" };
  const add = { action: "add", goal: "Ship it", tasks: [{ id: "t1" }] };
  /** @type {string[]} */
  const marks = [];
  /** @param {string} m */
  const mark = (m) => () => void marks.push(m);
  tails.owe("c1", { text: "[Filament: plan your steps.]", said: mark("said"), dropped: mark("dropped") });
  assert.equal((await tools.call("tasks", add, { ...at, chain: "c2" })).text, "Added t1.", "another chat's");
  assert.equal((await tools.call("tasks", add, { ...at, by: { id: "h1", exchange: 0, name: "helper" } })).text, "Added t1.", "a sub-agent's");
  assert.deepEqual(marks, []);
  assert.equal((await tools.call("tasks", add, at)).text, "Added t1.\n\n[Filament: plan your steps.]");
  assert.deepEqual(marks, ["said"]);
  assert.equal((await tools.call("tasks", add, at)).text, "Added t1.", "said once");
  // What no answer carried by the turn's end is let go, its owner told.
  tails.owe("c1", { text: "[Filament: memory says.]", said: mark("said"), dropped: mark("dropped") });
  tails.drop("c1");
  assert.deepEqual(marks, ["said", "dropped"]);
  assert.equal(tails.owes("c1"), false);
});

// (fails before: yes — t-agy-host-tail: a sub-agent's turn owed no tail, and every call that named a sub-agent took none)
test("a sub-agent's own turn owes its own tail: only its calls' answers take it — never the chat's agent's, another sub-agent's, or a task's report that names none", async () => {
  const tails = createToolTails();
  const tools = createAgentTools({ memory: null, memoryToolsOn: () => false, graphs: () => /** @type {any} */ ({ apply: () => ({ ok: true, text: "Added t1." }) }), turns: createAgentTurns(), subagents: () => null, membersOf: () => null, tails });
  const at = { chain: "c1", turn: null, graph: true, report: false, cwd: "/w", upstream: "cli" };
  const add = { action: "add", goal: "Ship it", tasks: [{ id: "t1" }] };
  /** @param {string} id */
  const by = (id) => ({ by: { id, exchange: 1, name: id } });
  tails.owe(tailOf("c1", "sa_1"), { text: "[Filament: your background command bg_1 ended.]" });
  tails.owe("c1", { text: "[Filament: the chat's own.]" });
  assert.equal((await tools.call("tasks", add, { ...at, ...by("sa_2") })).text, "Added t1.", "another sub-agent's");
  assert.equal((await tools.call("tasks", add, { ...at, report: true })).text, "Added t1.", "a task's report that names no sub-agent");
  assert.equal((await tools.call("tasks", add, { ...at, asksLead: "w1" })).text, "Added t1.", "a worker's that names none");
  assert.equal((await tools.call("tasks", add, { ...at, ...by("sa_1") })).text, "Added t1.\n\n[Filament: your background command bg_1 ended.]", "its own");
  assert.equal((await tools.call("tasks", add, { ...at, ...by("sa_1") })).text, "Added t1.", "once");
  assert.equal((await tools.call("tasks", add, at)).text, "Added t1.\n\n[Filament: the chat's own.]", "the chat's agent's own, untouched by the sub-agent's call");
  assert.equal(tailOf("c1"), "c1", "the chat's agent's tail is the chat's");
});

// (fails before: yes — the review of bcc37fbb7, sa_ea3782cd: owed words were fixed as they were owed, so an unplanned
// line rode the answer to the very call that planned; and a call given up took them, its answer reaching nobody)
test("owed words judged as the answer goes: what came to nothing is dropped, never said; a call given up takes none", async () => {
  const tails = createToolTails();
  const tools = createAgentTools({ memory: null, memoryToolsOn: () => false, graphs: () => /** @type {any} */ ({ apply: () => ({ ok: true, text: "Added t1." }) }), turns: createAgentTurns(), subagents: () => null, membersOf: () => null, tails });
  const at = { chain: "c1", turn: null, graph: true, report: false, cwd: "/w", upstream: "cli" };
  const add = { action: "add", goal: "Ship it", tasks: [{ id: "t1" }] };
  /** @type {string[]} */
  const marks = [];
  /** @param {string} m */
  const mark = (m) => () => void marks.push(m);
  let planned = false;
  tails.owe("c1", { text: () => (planned ? "" : "[Filament: plan your steps.]"), said: mark("said"), dropped: mark("dropped") });
  const given = new AbortController();
  given.abort();
  assert.equal((await tools.call("tasks", add, { ...at, signal: given.signal })).text, "Added t1.", "a call given up");
  assert.deepEqual(marks, []);
  planned = true;
  assert.equal((await tools.call("tasks", add, at)).text, "Added t1.", "judged as it goes: planned since");
  assert.deepEqual(marks, ["dropped"]);
  assert.equal(tails.owes("c1"), false);
});

// (fails before: yes — the review of 11-11: the agent's own sub-agent — Cursor's task, Claude Code's Task — calls
// Filament over its agent's session, so its call stood where the agent's does, took the owed words, and the turn marked
// them said where the agent never heard them)
test("the agent's own sub-agent's call carries none: the run says whose call it came in, and the agent's own next one takes them", async () => {
  const tails = createToolTails();
  const tools = createAgentTools({ memory: null, memoryToolsOn: () => false, graphs: () => /** @type {any} */ ({ apply: () => ({ ok: true, text: "Added t1." }) }), turns: createAgentTurns(), subagents: () => null, membersOf: () => null, tails });
  const run = createAgentRun({ publish: () => {}, sink: { breakBlock: () => 0 } });
  const at = { chain: "c1", turn: null, graph: true, report: false, cwd: "/w", upstream: "cli", callIsOwn: (/** @type {string} */ name) => run.callIsOwn(name) };
  const add = { action: "add", goal: "Ship it", tasks: [{ id: "t1" }] };
  /** @type {string[]} */
  const marks = [];
  tails.owe("c1", { text: "[Filament: plan your steps.]", said: () => void marks.push("said"), dropped: () => void marks.push("dropped") });
  // The agent's sub-agent at work, as Cursor nests its calls under its task's.
  run.take({ type: "tool", id: "a1", toolName: "task", title: "Explore the repo", kind: "think", status: "pending", rawInput: { _toolName: "task", description: "Explore the repo", prompt: "Look" } });
  run.take({ type: "tool", id: "a1", status: "in_progress" });
  run.take({ type: "tool", id: "s1", toolName: "mcp__filament__tasks", title: "tasks", kind: "other", status: "pending", parentToolCallId: "a1", rawInput: add });
  assert.equal((await tools.call("tasks", add, at)).text, "Added t1.", "the sub-agent's");
  // Its call over MCP before its word of it: the run waits to see whose it is.
  const early = tools.call("tasks", add, at);
  await new Promise((r) => setImmediate(r));
  run.take({ type: "tool", id: "s2", toolName: "mcp__filament__tasks", title: "tasks", kind: "other", status: "pending", parentToolCallId: "a1", rawInput: add });
  assert.equal((await early).text, "Added t1.", "the sub-agent's, said after its call came");
  assert.deepEqual(marks, []);
  for (const id of ["s1", "s2"]) run.take({ type: "tool", id, status: "completed", parentToolCallId: "a1" });
  run.take({ type: "tool", id: "a1", status: "completed", content: [{ type: "content", content: { type: "text", text: "All good." } }] });
  run.take({ type: "tool", id: "m1", toolName: "mcp__filament__tasks", title: "tasks", kind: "other", status: "pending", rawInput: add });
  assert.equal((await tools.call("tasks", add, at)).text, "Added t1.\n\n[Filament: plan your steps.]", "the agent's own");
  assert.deepEqual(marks, ["said"]);
  await run.close({ status: "done" });
});

/** Numbered blocks of `n` lines each, `blocks` of them, with a character outside the BMP in each line. @param {number} blocks @param {number} n */
const blocksOf = (blocks, n) =>
  Array.from({ length: blocks }, (_, b) => Array.from({ length: n }, (_, l) => `B${b}-L${l} — a line of Filament's words 🧵 ${"w".repeat(40)}`).join("\n")).join("\n\n");
/** The words of cut pieces, the cut's own lines taken out. @param {string[]} pieces */
const wordsOf = (pieces) =>
  pieces
    .join("\n")
    .split("\n")
    .filter((l) => l.trim() && l !== CUT_LINE && l !== REST_LINE);

// (fails before: yes — t-hook-cap: Claude Code shows past 10,000 characters of a hook's words only their first 2 KB,
// and Codex past about 10,000 bytes only their head and tail, the rest in files a fenced chat may not read)
test("words cut to one answer's room: each piece fits, cut where a block ends, the rest under its line; every word once", () => {
  const text = blocksOf(12, 20);
  const size = (/** @type {string} */ s) => Buffer.byteLength(s, "utf8");
  assert.deepEqual(cutWords("short words", 9000), { now: "short words", rest: "" }, "words that fit go whole");
  assert.deepEqual(cutWords(text, null), { now: text, rest: "" }, "no room said: whole");
  /** @type {string[]} */
  const pieces = [];
  let left = text;
  while (left) {
    const { now, rest } = cutWords(left, 9000);
    assert.ok(size(now) <= 9000, `a piece of ${size(now)} bytes`);
    pieces.push(now);
    if (rest) {
      assert.ok(now.endsWith(`\n\n${CUT_LINE}`), "says the rest comes next");
      assert.ok(rest.startsWith(`${REST_LINE}\n\n`), "the rest says where it is from");
      // Cut where a block ends: the piece's last line is a block's last.
      assert.match(now.split("\n").at(-3) || "", /-L19 /);
    }
    left = rest;
  }
  assert.ok(pieces.length > 2, `${pieces.length} pieces`);
  assert.deepEqual(wordsOf(pieces), wordsOf([text]), "every line once, in order");
  // One long line with no block or line end in reach: cut where the room ends, never inside a character.
  const line = "🧵".repeat(5000);
  const { now, rest } = cutWords(line, 9000);
  assert.ok(size(now) <= 9000);
  assert.equal(now.replace(`\n\n${CUT_LINE}`, "") + rest.replace(`${REST_LINE}\n\n`, ""), line);
  assert.ok(!/�/.test(Buffer.from(now, "utf8").toString("utf8")));
});

test("the rest of words an answer carried part of goes ahead of what was owed already", () => {
  const tails = createToolTails();
  tails.owe("c1", { text: "later words" });
  tails.owe("c1", { text: "the rest" }, true);
  assert.equal(tails.take("c1"), "the rest\n\nlater words");
});
