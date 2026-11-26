// @ts-check
// Memory's words (the contract's MM items), for the conformance harness: each step brings an item about on a chat of
// its own, and its probe finds what reached the agent. What memory holds is filed as the person files it, through the
// Memory page's routes, in the stage's project; the stage keeps memory's autopilot on.
import { projectIdOf } from "../../src/core/project-id.js";
import { brainSays, script } from "./stage.js";

/** @typedef {import("../../src/core/parity/harness.js").Probe} Probe */
/** @typedef {import("./stage.js").Stage} Stage */
/** @typedef {import("./stage.js").Step} Step */

/** A turn that must end well. @param {Stage} stage @param {string} id @param {string} content @param {Record<string, unknown>} [extra] */
const turn = async (stage, id, content, extra) => {
  const r = await stage.say(id, content, extra);
  if (r.status !== 200) throw new Error(`a turn of ${id} failed (${r.status}): ${r.text}`);
  return r;
};

/** The person's words that call one of Filament's tools: the native model's call is scripted apart. @param {string} tool @param {any} input */
const mcp = (tool, input) => `~mcpcall ${tool} ${JSON.stringify(input)}`;

/**
 * Something the person files on the Memory page, in the stage's project, for one agent's step: its id once memory has
 * taken it in. Memory is the stage's, every agent's steps' alike, so each agent's words are its own (the agent named at
 * their end): the same words filed again would be the earlier agent's claim, already in the chat's briefing.
 * @param {Stage} stage @param {string} agent @param {string} text @param {string} kind
 */
async function remembered(stage, agent, text, kind) {
  const r = await stage.shim.api("/api/memory/remember", { method: "POST", body: { text: `${text} (${agent})`, kind, project: projectIdOf(stage.projDir) } });
  if (r.status !== 200) throw new Error(`memory took no ${kind}: ${r.status} ${await r.text()}`);
  const id = String((/** @type {any} */ (await r.json())).id);
  await /** @type {any} */ (stage.shim.app.memory).brain.outbox.drain();
  return id;
}

/** The person's correction of a memory on the Memory page. @param {Stage} stage @param {string} id @param {string} text */
async function corrected(stage, id, text) {
  const r = await stage.shim.api(`/api/memory/items/${encodeURIComponent(id)}/correct`, { method: "POST", body: { text, reason: "it moved" } });
  if (r.status !== 200) throw new Error(`the correction of ${id}: ${r.status} ${await r.text()}`);
  await /** @type {any} */ (stage.shim.app.memory).brain.outbox.drain();
}

/** A fact the person files, and what it becomes. */
const FACT = "PARITY-FACT: the deploy region for the api server is eu-west-2.";
const FACT_NOW = "PARITY-FACT: the deploy region for the api server is eu-central-1 now.";
/** A pitfall the person files: the agents' fakes run `npm test` bare (`~onerun`), the native model's call does too. */
const PITFALL = "Never run `npm test` bare in this repo; run it as `env CI=1 npm test`.";
/** A thread of the person's own, which the agent is asked to close. */
const THREAD = "PARITY-THREAD: the lexer still needs its error table.";
/** Words the person types, which the agent files quoting them. */
const TYPED = "the lexer keeps its tokens in one table";
/** A rule the person files after the chat's briefing was built: a sub-agent's brief has it. */
const LATER_RULE = "PARITY-LATER: name each test after the behaviour it checks.";

/** @type {Record<string, Step>} */
export const STEPS = {
  // What the next message recalls, then the correction of what it was shown: a fact filed after the chat's briefing was
  // built, a message whose words meet it, the fact corrected, and the message after.
  async "mm-01"(stage, agent) {
    stage.brain(script([]));
    const from = stage.mark(agent);
    const id = await stage.open(agent);
    const one = await turn(stage, id, "hello");
    const fact = await remembered(stage, agent, FACT, "fact");
    const two = await turn(stage, id, "check the deploy region of the api server");
    await corrected(stage, fact, `${FACT_NOW} (${agent})`);
    const three = await turn(stage, id, "and the deploy region of the api server now?");
    return stage.observe(agent, "mm-01", from, { main: [one.session, two.session, three.session] });
  },
  // A call that walks into a pitfall the person filed: the native model runs it; a fake runs it, then calls a tool of
  // Filament's that answers it — Codex's in a turn it steers words into, which ends at them.
  async "mm-03"(stage, agent) {
    stage.brain(script([brainSays.words("Hello."), brainSays.call("b1", "bash", { command: "npm test" }), brainSays.words("Ran it.")]));
    const from = stage.mark(agent);
    const id = await stage.open(agent);
    const one = await turn(stage, id, "hello");
    await remembered(stage, agent, PITFALL, "rule");
    /** @type {(string | null)[]} */
    const sessions = [one.session];
    if (agent === "codex") {
      const { done } = await stage.start(id, "~steer ~onerun");
      // Its turn ends at the first words Filament hands it — its command's hook after it, as Codex runs one; one handed
      // nothing is stopped, and the probe says so.
      const ended = await Promise.race([done.then(() => true), new Promise((r) => setTimeout(() => r(false), 10_000).unref())]);
      if (!ended) await stage.shim.api(`/api/sessions/${encodeURIComponent(id)}/stop`, { method: "POST", body: {} });
      sessions.push((await done).session);
    } else sessions.push((await turn(stage, id, agent === "native" ? "run the tests" : `~onerun ~mcplate ${mcp("tasks", { action: "show" })}`)).session);
    return stage.observe(agent, "mm-03", from, { main: sessions });
  },
  // The goal's slice changed and the goal closed, each by the person's command, and the message after each.
  async "mm-04"(stage, agent) {
    stage.brain(script([]));
    const from = stage.mark(agent);
    const id = await stage.open(agent);
    stage.setGoal(id);
    const sessions = [(await turn(stage, id, "hello")).session];
    await turn(stage, id, "/goal slice PARITY-SLICE: the parser's error messages");
    sessions.push((await turn(stage, id, "on with it")).session);
    await turn(stage, id, "/goal done");
    sessions.push((await turn(stage, id, "what next?")).session);
    return stage.observe(agent, "mm-04", from, { main: sessions });
  },
  // Memory's tools as the agent calls them: what it files quoting the person's typed words, and the close of a thread
  // the person filed.
  async "mm-05"(stage, agent) {
    const thread = await remembered(stage, agent, THREAD, "thread");
    const keep = { text: `The lexer keeps its tokens in one table (${agent}).`, kind: "fact", quote: TYPED };
    const close = { id: thread, because: "the error table is written" };
    stage.brain(script([brainSays.call("m1", "filament_memory_remember", keep), brainSays.call("m2", "filament_memory_close", close), brainSays.words("Filed.")]));
    const from = stage.mark(agent);
    const id = await stage.open(agent);
    /** @type {(string | null)[]} */
    const sessions = [];
    if (agent === "native") sessions.push((await turn(stage, id, `Note that ${TYPED}, and close ${thread}: the error table is written.`)).session);
    else for (const input of [mcp("filament_memory_remember", keep), mcp("filament_memory_close", close)]) sessions.push((await turn(stage, id, input)).session);
    return stage.observe(agent, "mm-05", from, { main: sessions });
  },
  // A sub-agent the chat's agent launches after a rule was filed: its brief.
  async "mm-07"(stage, agent) {
    const launch = { description: "look around", prompt: "Say which folder this is.", run_in_background: false };
    stage.brain(script([brainSays.words("Hello."), brainSays.call("a1", "agent", launch), brainSays.words("Done.")]));
    const from = stage.mark(agent);
    const id = await stage.open(agent);
    const one = await turn(stage, id, "hello");
    await remembered(stage, agent, LATER_RULE, "rule");
    const two = await turn(stage, id, agent === "native" ? "look around with a sub-agent" : mcp("agent", launch));
    return stage.observe(agent, "mm-07", from, { main: [one.session, two.session] });
  },
};

/** @param {Stage} stage @returns {Record<string, Probe>} */
export const probes = (stage) => (
  void stage,
  {
    "MM-01": { step: "mm-01", marker: "Related memory for this message" },
    "MM-02": { step: "mm-01", marker: "Memory correction: [" },
    "MM-03": { step: "mm-03", marker: /\[memory i\d+ · user said[^\]]*\] Never run `npm test` bare/ },
    "MM-04": { step: "mm-04", every: [[/The session's goal changed/, /<filament-memory kind="goal">[^]*PARITY-SLICE/], ["The session's goal is done", "The session's goal no longer stands"]] },
    "MM-05": { step: "mm-05", every: ["found in what the user typed: filed as the user's word", "the user's own thread: they are asked to close it"] },
    "MM-07": { step: "mm-07", marker: "Memory for your task (Filament), for a sub-agent" },
  }
);
