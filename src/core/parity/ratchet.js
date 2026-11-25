// @ts-check
// The parity program's ratchet (c4): what each agent met when the baseline was recorded, it meets still. A run of the
// conformance harness (test/parity/harness.test.js) is held to the recorded baseline item by item — an item met then
// and not now is a regression, whatever else improved —, and each agent's score may not fall below its recorded one.
// A run of some parts or agents alone is held to the items it judged. What a run meets that the baseline did not is an
// improvement, for the baseline to be recorded again (scripts/parity.mjs --record): parity only moves up.
import { CONTRACT, scoreOf } from "./contract.js";

/**
 * One item's verdict for one agent, as the harness judges it.
 * @typedef {{ result: "met" | "not met" | "na", why: string, channel?: string }} Verdict
 * @typedef {Record<string, Record<string, Verdict>>} Run What a run judged: each agent's verdict on each item it judged.
 */

/**
 * What the baseline holds: the contract's items it was scored over, and each agent's score and the items it met.
 * @typedef {{ score: number, met: string[] }} AgentBaseline
 * @typedef {{ recorded: string, items: string[], agents: Record<string, AgentBaseline> }} Baseline
 */

/** A verdict as the score reads it. @param {Verdict} v @returns {"met" | "unmet" | "na"} */
const scored = (v) => (v.result === "met" ? "met" : v.result === "na" ? "na" : "unmet");

/**
 * An agent's score from a run that judged every item of the contract; null for a run that judged some alone.
 * @param {Record<string, Verdict>} verdicts
 */
export function scoreOfRun(verdicts) {
  if (!CONTRACT.every((i) => i.id in verdicts)) return null;
  return scoreOf(Object.fromEntries(CONTRACT.map((i) => [i.id, scored(verdicts[i.id])])));
}

/**
 * The baseline a run records: each agent's score and the items it met. Only a run that judged every item records one.
 * @param {Run} run @param {string} recorded The day it was recorded.
 * @returns {Baseline}
 */
export function baselineOf(run, recorded) {
  /** @type {Record<string, AgentBaseline>} */
  const agents = {};
  for (const [agent, verdicts] of Object.entries(run)) {
    const score = scoreOfRun(verdicts);
    if (!score) throw new Error(`parity: ${agent}'s run judged only some of the contract's items, so it records no baseline`);
    agents[agent] = { score: score.total, met: CONTRACT.filter((i) => verdicts[i.id].result === "met").map((i) => i.id) };
  }
  return { recorded, items: CONTRACT.map((i) => i.id), agents };
}

/**
 * A run held to the baseline. `regressions`: each item an agent met at the baseline and does not now (with the run's
 * reason), and each score below its baseline; any of them fails the ratchet. A score is held only while the contract
 * holds the items the baseline was scored over: an item added or taken away moves every score, so the items alone are
 * held until the baseline is recorded again. `improvements`: each item met now that the baseline did not hold, for it
 * to be recorded again. `notes`: what the comparison left aside — the contract's items changed since, an agent the
 * baseline has none of, an item the contract no longer holds.
 * @param {Baseline} baseline @param {Run} run
 * @returns {{ regressions: string[], improvements: string[], notes: string[] }}
 */
export function ratchet(baseline, run) {
  /** @type {string[]} */
  const regressions = [];
  /** @type {string[]} */
  const improvements = [];
  /** @type {string[]} */
  const notes = [];
  const known = new Set(CONTRACT.map((i) => i.id));
  const was = new Set(baseline.items);
  const added = CONTRACT.filter((i) => !was.has(i.id)).map((i) => i.id);
  const gone = baseline.items.filter((id) => !known.has(id));
  const sameItems = !added.length && !gone.length;
  if (!sameItems) notes.push(`the contract's items changed since the baseline (${[...added.map((id) => `+${id}`), ...gone.map((id) => `−${id}`)].join(" ")}): scores are not held until it is recorded again`);
  for (const [agent, verdicts] of Object.entries(run)) {
    const held = baseline.agents[agent];
    if (!held) {
      notes.push(`${agent}: no baseline yet`);
      continue;
    }
    const met = new Set(held.met);
    for (const id of held.met) {
      if (!known.has(id)) notes.push(`${agent}: ${id} was met at the baseline and is no item of the contract now`);
      else if (id in verdicts && verdicts[id].result !== "met") regressions.push(`${agent} ${id}: met at the baseline, ${verdicts[id].result} now — ${verdicts[id].why}`);
    }
    for (const [id, v] of Object.entries(verdicts)) if (v.result === "met" && !met.has(id)) improvements.push(`${agent} ${id}: met now`);
    const score = sameItems ? scoreOfRun(verdicts) : null;
    if (score && score.total < held.score) regressions.push(`${agent}: scores ${score.total}, below its baseline's ${held.score}`);
  }
  return { regressions, improvements, notes };
}
