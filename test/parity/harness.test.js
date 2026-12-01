// @ts-check
// The conformance harness (the parity program, c3): every agent Filament runs goes through the same scripted steps on
// the stage (stage.js), and every item of the core contract is judged from what reached it (src/core/parity/
// harness.js). Each part of the harness (<part>.js beside it) gives its steps and the probes of the items they bring
// about. It runs minutes, so it stands outside `npm test`'s files: `npm run parity` (scripts/parity.mjs) runs it, scores
// it and holds it to the baseline. PARITY_RESULTS names the file the results are written to; PARITY_PARTS and
// PARITY_AGENTS (comma lists) run some parts or agents alone. Each agent's start and each step goes to stderr as a
// `parity:` line, the run's progress.
import "../helpers/clean-env.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { CONTRACT } from "../../src/core/parity/contract.js";
import { AGENTS, PARTS, judge, judgeAll, unknownNames } from "../../src/core/parity/harness.js";
import { traitsOf } from "./records.js";
import { openStage, runStep } from "./stage.js";

/** @typedef {import("../../src/core/parity/harness.js").Observation} Observation */
/** @typedef {import("../../src/core/parity/harness.js").Probe} Probe */
/** @typedef {import("../../src/core/parity/harness.js").Result} Result */
/** @typedef {import("./stage.js").Stage} Stage */
/** @typedef {{ STEPS: Record<string, import("./stage.js").Step>, probes: (stage: Stage) => Record<string, Probe> }} Part */

const list = (/** @type {string | undefined} */ v) => (v || "").split(",").map((s) => s.trim()).filter(Boolean);
const onlyParts = list(process.env.PARITY_PARTS);
const onlyAgents = list(process.env.PARITY_AGENTS);
const whole = !onlyParts.length && !onlyAgents.length;

/** @type {Stage} */
let stage;
before(async () => {
  // A name of no agent or part would run nothing of it, and judge nothing: refused before the stage opens.
  const unknown = unknownNames({ agents: process.env.PARITY_AGENTS, parts: process.env.PARITY_PARTS }, "PARITY_AGENTS", "PARITY_PARTS");
  if (unknown) throw new Error(unknown);
  stage = await openStage();
});
after(async () => {
  await stage?.stop();
});

test("every agent through every step; every item judged", { timeout: 1_800_000 }, async () => {
  /** @type {[string, Part][]} */
  const parts = await Promise.all(PARTS.filter((p) => !onlyParts.length || onlyParts.includes(p)).map(async (p) => /** @type {[string, Part]} */ ([p, await import(`./${p}.js`)])));
  /** @type {Record<string, import("./stage.js").Step>} */
  const steps = {};
  /** @type {Record<string, Probe>} */
  const probes = {};
  for (const [name, part] of parts) {
    for (const [s, step] of Object.entries(part.STEPS)) {
      if (s in steps) throw new Error(`the step ${s} of ${name} is another part's too`);
      steps[s] = step;
    }
    Object.assign(probes, part.probes(stage));
  }
  for (const [id, p] of Object.entries(probes)) if (!(p.step in steps)) throw new Error(`${id}'s probe names no step of the harness: ${p.step}`);
  const agents = AGENTS.filter((a) => !onlyAgents.length || onlyAgents.includes(a.id));
  /** @type {Record<string, Observation[]>} */
  const all = {};
  /** A step that threw on an agent: a fault of the harness, said beside every item it brings about. @type {Record<string, Record<string, string>>} */
  const failed = {};
  const names = Object.keys(steps);
  for (const [n, agent] of agents.entries()) {
    const id = /** @type {import("./stage.js").AgentId} */ (agent.id);
    all[id] = [];
    failed[id] = {};
    process.stderr.write(`parity: ${agent.name} (${n + 1} of ${agents.length}), ${names.length} steps\n`);
    for (const [k, [name, step]] of Object.entries(steps).entries()) {
      process.stderr.write(`parity: ${id} step ${k + 1}/${names.length} ${name}\n`);
      // What it left at work is stopped before the next step starts (`runStep`): a fault stays the step's own.
      const r = await runStep(stage, step, id);
      all[id].push(...r.seen);
      if (r.fault) failed[id][name] = r.fault;
      if (r.stopped.length) process.stderr.write(`parity: ${id} step ${name} left ${r.stopped.join(", ")} at work: stopped${r.stuck.length ? `, ${r.stuck.join(", ")} never ended` : ""}\n`);
    }
  }
  /** @type {Record<string, Record<string, Result>>} */
  const results = {};
  // A run of some agents alone judges no item whose probe holds the agent to one it did not run.
  const judgeable = (/** @type {string} */ id) => (probes[id].needs || []).every((a) => a in all);
  for (const agent of agents) {
    const record = agent.traits ? traitsOf(agent.traits) : null;
    const ctx = { agent: agent.id, record, all };
    /** @type {Record<string, Result>} */
    const judged = whole ? judgeAll(probes, all[agent.id], ctx) : Object.fromEntries(CONTRACT.filter((i) => i.id in probes && judgeable(i.id)).map((i) => [i.id, judge(i, probes[i.id], all[agent.id], ctx)]));
    for (const [id, r] of Object.entries(judged)) {
      const step = probes[id].step;
      const fault = failed[agent.id][step];
      // The agent a test holds this one to faulted in that step: what it was held to is not there, met or not.
      const theirs = (probes[id].needs || []).filter((a) => a !== agent.id && failed[a]?.[step]);
      if (theirs.length) judged[id] = { result: "not met", why: `the step ${step} failed on ${theirs.join(", ")}, which it is held to: ${failed[theirs[0]][step].split("\n")[0]}` };
      else if (fault && r.result !== "met") judged[id] = { result: "not met", why: `the step ${step} failed: ${fault.split("\n")[0]}` };
    }
    results[agent.id] = judged;
  }
  const ids = CONTRACT.map((i) => i.id).filter((id) => id in probes && (whole || judgeable(id)));
  const mark = (/** @type {string} */ r) => (r === "met" ? "✓" : r === "na" ? "–" : "✗");
  console.log(`\n${"item".padEnd(7)}${agents.map((a) => a.id.slice(0, 11).padEnd(12)).join("")}`);
  for (const id of ids) console.log(`${id.padEnd(7)}${agents.map((a) => mark(results[a.id][id].result).padEnd(12)).join("")}`);
  for (const id of ids) for (const a of agents) if (results[a.id][id].result !== "met") console.log(`  ${id} ${a.id}: ${results[a.id][id].why}`);
  if (process.env.PARITY_RESULTS) writeFileSync(process.env.PARITY_RESULTS, JSON.stringify(results, null, 2));
  const faults = Object.entries(failed).flatMap(([a, f]) => Object.entries(f).map(([s, e]) => `${a}, step ${s}: ${e}`));
  assert.deepEqual(faults, [], "every step runs through on every agent");
  assert.ok(ids.length > 0);
});
