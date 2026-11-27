// @ts-check
// A parity step that faults leaves nothing of it at work for the next step (t-parity-step-isolation): the stage stops
// the turns its chats still run before the next step starts (test/parity/stage.js `runStep`, `settle`). Seen 11-27: an
// Antigravity step that timed out left its `~agyrun ~tick` turn waiting at the agent's gate, the next step's tick went to
// it, and that step and the ones after it timed out. The harness's own run (test/parity/harness.test.js) takes minutes;
// this holds one step of it, on one agent, either side of a step that faults on purpose.
import "./helpers/clean-env.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { CONTRACT } from "../src/core/parity/contract.js";
import { AGENTS, judge } from "../src/core/parity/harness.js";
import { traitsOf } from "./parity/records.js";
import { STEPS, probes } from "./parity/midturn.js";
import { openStage, runStep } from "./parity/stage.js";
import { until } from "./helpers/wait.js";

/** @type {import("./parity/stage.js").Stage} */
let stage;
before(async () => {
  stage = await openStage();
});
after(async () => {
  await stage?.stop();
});

const AGENT = /** @type {const} */ ("antigravity");

/** MT-18 as the harness judges it on Antigravity: its step run as the harness runs each. */
const mt18 = async () => {
  const r = await runStep(stage, STEPS["mt-18"], AGENT);
  const item = /** @type {import("../src/core/parity/contract.js").ContractItem} */ (CONTRACT.find((i) => i.id === "MT-18"));
  const traits = AGENTS.find((a) => a.id === AGENT)?.traits;
  const record = traits ? traitsOf(traits) : null;
  return { fault: r.fault, verdict: judge(item, probes(stage)["MT-18"], r.seen, { agent: AGENT, record, all: { [AGENT]: r.seen }, item }) };
};

// (fails before: yes — with the stage's settle off, the faulted step's turn still waited at the agent's gate as the next
// step began, for whichever turn polled the gate first to take that step's tick)
test("a step that faults with its turn at work leaves the next step's verdict as it was: the stage stops what it left", { timeout: 120_000 }, async () => {
  const clean = await mt18();
  assert.equal(clean.fault, null);
  assert.equal(clean.verdict.result, "met", clean.verdict.why);
  let chat = "";
  /** @type {import("./parity/stage.js").Step} */
  const faults = async (s, agent) => {
    const from = s.mark(agent);
    chat = await s.open(agent);
    // A turn whose next call waits at the agent's gate for a tick, as mt-19's does.
    await s.start(chat, "~agyrun ~tick rm -rf build");
    await until(() => s.observe(agent, "", from).some((o) => (o.text || "").includes("~agyrun ~tick")), "the prompt, at the agent");
    throw new Error("faulted on purpose");
  };
  const faulted = await runStep(stage, faults, AGENT);
  assert.match(String(faulted.fault), /faulted on purpose/);
  // Nothing of it at work as the next step starts: which turn a tick reaches would be a race.
  assert.equal((await (await stage.shim.api(`/api/sessions/${encodeURIComponent(chat)}/live-state`)).json()).live, null, "its turn, ended");
  assert.deepEqual([faulted.stopped, faulted.stuck], [[chat], []]);
  const after = await mt18();
  assert.equal(after.fault, null);
  assert.deepEqual(after.verdict, clean.verdict);
});
