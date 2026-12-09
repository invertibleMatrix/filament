// @ts-check
// Filament's words at a call on its own loop (checkpoint.js "action": what is still open, the envelopes still sealed,
// memory's reminder, the unplanned and drift lines) are a block of their own after the round's results, in the message
// that carries them, never inside a result (the harness article audit of 12-10): what a tool returned is data the prompt
// says never to take orders from, and a model reads words of the harness's there as a possible injection. Each is said
// as it was, at the same call and once, and what holds the round's results — a Force stop's, the work a switch of
// engine weighs — holds them after the results it holds. Scripted turns, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { runAgentTurn, UNPLANNED_LINE } from "../src/app/agent/loop.js";
import { toolSetFor } from "../src/app/agent/tools.js";
import { until } from "./helpers/wait.js";

const FORCE_CUT = "Stopped: the developer force-stopped the turn while this call ran; its result was not kept.";
const MEMORY = "[memory i7 · user said] npm test here needs CLAUDECODE cleared first.";
const OPEN = "[Filament: what is still open: sa_1's change waits for you to apply it.]";
const use = (/** @type {string} */ id, /** @type {string} */ name, /** @type {any} */ input) => ({ type: "tool_use", id, name, input });
const reply = (/** @type {any[]} */ content) => ({ ok: true, status: 200, json: { content, stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn", usage: { input_tokens: 10, output_tokens: 5 } }, id: null });

/** @param {Partial<import("../src/app/agent/loop.js").LoopArgs>} over */
const args = (over) =>
  /** @type {import("../src/app/agent/loop.js").LoopArgs} */ ({
    model: "m",
    messages: [{ role: "user", content: "go" }],
    system: "s",
    tools: toolSetFor({ delegateRead: false, graph: true }),
    modeNow: () => "auto",
    root: tmpdir(),
    readerModel: "",
    maxTokens: 100,
    call: async () => reply([{ type: "text", text: "Done." }]),
    costOf: () => 0,
    runHand: async (/** @type {string} */ name) => `${name} ran`,
    delegateRead: null,
    mailbox: { read: () => [] },
    permissions: null,
    graph: { apply: () => ({ ok: true, text: "Kept.", view: null, changed: false }), open: () => null, hasOpen: () => false },
    tree: null,
    onEvent: () => {},
    previewChars: 0,
    sink: { text() {}, thinking() {}, signThinking() {}, endBlock() {}, count: () => 0 },
    signal: null,
    resume: null,
    ...over,
  });

/** Memory's reminder on each read of src/a.js, as the service hands the loop one. @param {string} name @param {any} input */
const reminders = (name, input) => (name === "read" && input.path === "src/a.js" ? [{ id: "i7", kind: "pitfall", line: MEMORY }] : []);

// (fails before: yes — each rode inside its call's result, after what the tool returned)
test("Filament's words at a call follow the round's results in a block of their own, each said once, in their order", async () => {
  const rounds = [
    [use("r1", "read", { path: "src/a.js" }), use("w1", "write", { path: "a.txt", content: "x" })],
    [use("w2", "write", { path: "b.txt", content: "x" })],
  ];
  let n = 0;
  let heard = 0;
  let waits = 1;
  const out = await runAgentTurn(args({
    call: async () => reply(rounds[n++] || [{ type: "text", text: "Done." }]),
    reminders,
    // What is still open, said on the first call it can ride and then heard: none after it.
    openWaited: () => (waits-- > 0 ? { text: OPEN, sealedText: "", heard: () => void heard++, listed: true, why: "a sub-agent's change waited long" } : null),
  }));
  assert.equal(out.status, "done", JSON.stringify(out.notes));
  const answers = out.work.filter((/** @type {any} */ m) => m.role === "user" && Array.isArray(m.content));
  assert.deepEqual(answers.map((/** @type {any} */ m) => m.content.map((/** @type {any} */ b) => b.type)), [["tool_result", "tool_result", "text"], ["tool_result", "text"]], "the results first, Filament's words after them");
  const results = answers.flatMap((/** @type {any} */ m) => m.content.filter((/** @type {any} */ b) => b.type === "tool_result").map((/** @type {any} */ b) => [b.tool_use_id, b.content]));
  assert.deepEqual(results, [["r1", "read ran"], ["w1", "write ran"], ["w2", "write ran"]], "each result is the tool's alone");
  assert.equal(answers[0].content[2].text, `${OPEN}\n\n${MEMORY}`, "still open ahead of memory, as checkpoint.js orders them, at the call they came at");
  assert.equal(answers[1].content[1].text, UNPLANNED_LINE, "the turn's second file: its line after its round's results");
  assert.equal(heard, 1, "what is still open was said once");
  assert.ok(out.notes.includes("agent: memory reminded read's result of i7 (a pitfall the call walked into)"), out.notes.join("\n"));
});

// Each call's words follow the results in its calls' order, as its results go back in it, whichever call ended first:
// a pitfall's line names no call, and where it stood shows which.
// (fails before: yes — they followed the results in the order the calls ended)
test("the words at calls that ran side by side follow the results in the calls' order, not the order they ended", async () => {
  const B = "[memory i8 · user said] src/b.js is generated: edit its template.";
  let n = 0;
  const out = await runAgentTurn(args({
    call: async () => reply(n++ ? [{ type: "text", text: "Done." }] : [use("r1", "read", { path: "src/a.js" }), use("r2", "read", { path: "src/b.js" })]),
    // The first read ends last.
    runHand: async (/** @type {string} */ name, /** @type {any} */ input) => (input?.path === "src/a.js" ? new Promise((done) => setTimeout(() => done(`${name} ran`), 40)) : `${name} ran`),
    reminders: (name, input) => (name !== "read" ? [] : input.path === "src/a.js" ? [{ id: "i7", kind: "pitfall", line: MEMORY }] : [{ id: "i8", kind: "pitfall", line: B }]),
  }));
  assert.equal(out.status, "done", JSON.stringify(out.notes));
  const answer = out.work.find((/** @type {any} */ m) => m.role === "user" && Array.isArray(m.content));
  assert.deepEqual(answer.content.map((/** @type {any} */ b) => [b.type, b.tool_use_id ?? b.text]), [["tool_result", "r1"], ["tool_result", "r2"], ["text", MEMORY], ["text", B]]);
});

// (fails before: yes — a Force stop and a switch of engine kept the results the round held, and Filament's words with
// them only because they rode inside one)
test("a Force stop, and the work a switch of engine weighs, keep Filament's words after the results the round held", async () => {
  const stop = new AbortController();
  const force = new AbortController();
  /** @type {any[]} */
  const events = [];
  /** @type {(() => any[]) | null} */
  let workSoFar = null;
  const out = runAgentTurn(args({
    call: async () => reply([use("r1", "read", { path: "src/a.js" }), use("c2", "bash", { command: "npm test" })]),
    // The command never ends: the round holds the read's result, and the Force stop cuts the command.
    runHand: async (/** @type {string} */ name) => (name === "bash" ? new Promise(() => {}) : `${name} ran`),
    reminders,
    mailbox: /** @type {any} */ ({ read: () => [], next: () => new Promise(() => {}), stopSignal: stop.signal, forceSignal: force.signal }),
    expose: (/** @type {any} */ _convo, /** @type {any} */ _round, /** @type {any} */ _weigh, /** @type {() => any[]} */ work) => void (workSoFar = work),
    onEvent: (e) => events.push(e),
  }));
  await until(() => events.some((e) => e.type === "tool-start" && e.id === "c2"), "the command to start, the read answered");
  const weighed = /** @type {any} */ (workSoFar)?.().at(-1);
  assert.deepEqual(weighed?.content.map((/** @type {any} */ b) => [b.type, b.tool_use_id ?? b.text]), [["tool_result", "r1"], ["tool_result", "c2"], ["text", MEMORY]], "a switch weighs the read's words after the results");
  stop.abort();
  force.abort();
  const ended = await out;
  assert.deepEqual([ended.status, ended.forced], ["stopped", true]);
  const last = ended.work.at(-1);
  assert.deepEqual(last.content.map((/** @type {any} */ b) => [b.type, b.type === "text" ? b.text : String(b.content)]), [["tool_result", "read ran"], ["tool_result", FORCE_CUT], ["text", MEMORY]]);
});
