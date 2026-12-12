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

// MT-15 used to release the worker at the prompt. A late command then found no worker left to wait for.
test("MT-15 holds the worker until Antigravity's command has been answered", async () => {
  let working = false;
  let pending = false;
  let ended = false;
  let endedAtReport = false;
  // Delay the command until the step looks for its outcome. A premature report must also let the turn finish.
  const propose = () => {
    if (pending) stage.gate(AGENT, "agyrun");
    pending = false;
  };
  const r = await runStep({
    ...stage,
    brain: (reply) => stage.brain(async (call) => {
      working = true;
      const result = await reply(call);
      endedAtReport = ended;
      propose();
      return result;
    }),
    async steer(id, body) {
      await until(() => working, "the worker at its model");
      pending = true;
      return stage.steer(id, { ...body, text: body.text + " ~tick" });
    },
    async events(id) {
      propose();
      const events = await stage.events(id);
      ended ||= events.some((e) => e.type === "tool-end" && e.id === "call_agyrun1");
      return events;
    },
  }, STEPS["mt-15"], AGENT);
  assert.equal(r.fault, null);
  assert.ok(endedAtReport, "the sleep must be decided while the worker still runs");
  const item = CONTRACT.find((i) => i.id === "MT-15");
  assert.ok(item);
  const verdict = judge(item, probes(stage)[item.id], r.seen, { agent: AGENT, record: traitsOf("antigravity-acp"), all: { [AGENT]: r.seen }, item });
  assert.equal(verdict.result, "met", verdict.why);
});

// The generic fake reported 1.0, so Filament used Grok Build's older limits while TL-23 played the newest clock.
test("Grok Build opens with the tool limits of the probe the stage plays", async () => {
  const chat = await stage.open("grok-build");
  assert.equal((await stage.say(chat, "hello")).status, 200);
  const { profiles } = await (await stage.shim.api("/api/acp/profiles")).json();
  const record = traitsOf("grok-build");
  assert.ok(record);
  assert.equal(profiles.grok.toolLimits.probedOn, record.version);
});

// The generic MCP gate let the last call end before the note arrived, so Grok Build had no next step to take it.
for (const [step, id] of /** @type {const} */ ([["mt-11", "MT-11"], ["mt-18", "MT-18"], ["mt-22", "MT-22"]])) {
  test(`Grok Build hears ${id} in the prompt that carries its turn on`, async () => {
    const agent = "grok-build";
    const r = await runStep(stage, STEPS[step], agent);
    assert.equal(r.fault, null);
    const item = CONTRACT.find((i) => i.id === id);
    assert.ok(item);
    const carried = r.seen.filter((o) => o.boundary === "carry-on" && o.session === "main");
    assert.equal(carried.length, 1);
    const verdict = judge(item, probes(stage)[id], carried, { agent, record: traitsOf(agent), all: { [agent]: r.seen }, item });
    assert.equal(verdict.result, "met", verdict.why);
  });
}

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
