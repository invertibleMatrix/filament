// @ts-check
// The parity program's ratchet (src/core/parity/ratchet.js): a run of the conformance harness is held to the recorded
// baseline (test/fixtures/parity-baseline.json), so parity only moves up. An item an agent met there and does not now
// fails it, as does a score below the baseline's; what a run meets past it is an improvement, for --record to keep.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CONTRACT } from "../src/core/parity/contract.js";
import { AGENTS } from "../src/core/parity/harness.js";
import { baselineOf, ratchet, scoreOfRun } from "../src/core/parity/ratchet.js";

/** @typedef {import("../src/core/parity/ratchet.js").Verdict} Verdict */
/** @typedef {import("../src/core/parity/ratchet.js").Run} Run */

const BASELINE = fileURLToPath(new URL("fixtures/parity-baseline.json", import.meta.url));
const [ONE, TWO, THREE] = CONTRACT.map((i) => i.id);

/** One agent's whole run: every item met but those named. @param {Record<string, Verdict["result"]>} [except] */
function whole(except = {}) {
  /** @type {Record<string, Verdict>} */
  const verdicts = {};
  for (const i of CONTRACT) verdicts[i.id] = { result: except[i.id] || "met", why: except[i.id] ? "as the test has it" : "" };
  return verdicts;
}

/** The baseline a run of one agent records. @param {Record<string, Verdict>} verdicts */
const baselineFrom = (verdicts) => baselineOf({ claude: verdicts }, "2026-11-26");

test("a whole run scores; a run of some items alone does not", () => {
  assert.equal(scoreOfRun(whole())?.total, 100);
  assert.ok((scoreOfRun(whole({ [ONE]: "not met" }))?.total ?? 100) < 100);
  assert.equal(scoreOfRun({ [ONE]: { result: "met", why: "" } }), null);
  assert.throws(() => baselineOf({ claude: { [ONE]: { result: "met", why: "" } } }, "2026-11-26"), /judged only some/);
});

test("the baseline keeps the contract's items, and each agent's score and the items it met", () => {
  const b = baselineFrom(whole({ [ONE]: "not met", [TWO]: "na" }));
  assert.deepEqual(b.items, CONTRACT.map((i) => i.id));
  assert.equal(b.agents.claude.score, scoreOfRun(whole({ [ONE]: "not met", [TWO]: "na" }))?.total);
  assert.ok(!b.agents.claude.met.includes(ONE) && !b.agents.claude.met.includes(TWO) && b.agents.claude.met.includes(THREE));
});

test("an item met at the baseline and broken now fails the ratchet; restored, it passes", () => {
  const baseline = baselineFrom(whole({ [ONE]: "not met" }));
  const broken = ratchet(baseline, { claude: whole({ [ONE]: "not met", [TWO]: "not met" }) });
  assert.ok(broken.regressions.some((r) => r.startsWith(`claude ${TWO}: met at the baseline, not met now`)), broken.regressions.join("\n"));
  assert.ok(broken.regressions.some((r) => /^claude: scores [\d.]+, below its baseline's/.test(r)), "the score fell too");
  const restored = ratchet(baseline, { claude: whole({ [ONE]: "not met" }) });
  assert.deepEqual(restored, { regressions: [], improvements: [], notes: [] });
});

test("an item met at the baseline that does not apply now is a regression too", () => {
  const held = ratchet(baselineFrom(whole()), { claude: whole({ [TWO]: "na" }) });
  assert.ok(held.regressions.some((r) => r.startsWith(`claude ${TWO}: met at the baseline, na now`)), held.regressions.join("\n"));
});

test("an item that came not to apply where the score falls by it fails the score alone", () => {
  // Not met where it did not apply: no item the baseline met is lost, but the agent's score is lower.
  const held = ratchet(baselineFrom(whole({ [ONE]: "na" })), { claude: whole({ [ONE]: "not met" }) });
  assert.deepEqual(held.regressions.length, 1);
  assert.match(held.regressions[0], /^claude: scores [\d.]+, below its baseline's 100$/);
});

test("what a run meets past the baseline is an improvement, not a failure", () => {
  const held = ratchet(baselineFrom(whole({ [ONE]: "not met" })), { claude: whole() });
  assert.deepEqual(held.regressions, []);
  assert.deepEqual(held.improvements, [`claude ${ONE}: met now`]);
});

test("a run of some items alone is held to the items it judged, and to no score", () => {
  const baseline = baselineFrom(whole({ [ONE]: "not met" }));
  assert.deepEqual(ratchet(baseline, { claude: { [THREE]: { result: "met", why: "" } } }).regressions, []);
  const lost = ratchet(baseline, { claude: { [THREE]: { result: "not met", why: "gone" } } });
  assert.deepEqual(lost.regressions, [`claude ${THREE}: met at the baseline, not met now — gone`]);
});

test("an item new to the contract fails nothing: the score is held again once the baseline is recorded again", () => {
  const baseline = baselineFrom(whole());
  // The baseline as it was before the contract's first item was added: the run does not meet that item.
  const before = { ...baseline, items: baseline.items.slice(1), agents: { claude: { score: 100, met: baseline.agents.claude.met.slice(1) } } };
  const held = ratchet(before, { claude: whole({ [ONE]: "not met" }) });
  assert.deepEqual(held.regressions, []);
  assert.ok(held.notes.some((n) => n.includes(`+${ONE}`) && n.includes("scores are not held")), held.notes.join("\n"));
});

test("an agent with no baseline, and an item gone from the contract, are noted", () => {
  const baseline = baselineFrom(whole());
  const gone = { ...baseline, items: [...baseline.items, "ZZ-99"], agents: { claude: { ...baseline.agents.claude, met: [...baseline.agents.claude.met, "ZZ-99"] } } };
  const held = ratchet(gone, { claude: whole(), codex: whole() });
  assert.deepEqual(held.regressions, []);
  assert.ok(held.notes.includes("codex: no baseline yet"));
  assert.ok(held.notes.includes("claude: ZZ-99 was met at the baseline and is no item of the contract now"));
  assert.ok(held.notes.some((n) => n.includes("−ZZ-99")));
});

test("the recorded baseline is one of the contract's agents and items", { skip: !existsSync(BASELINE) && "no baseline recorded yet" }, () => {
  /** @type {import("../src/core/parity/ratchet.js").Baseline} */
  const b = JSON.parse(readFileSync(BASELINE, "utf8"));
  assert.match(b.recorded, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Set(b.items).size, b.items.length, "its items are unique");
  const agents = new Set(AGENTS.map((a) => a.id));
  for (const [agent, held] of Object.entries(b.agents)) {
    assert.ok(agents.has(agent), `${agent} is an agent the harness runs`);
    assert.ok(held.score >= 0 && held.score <= 100, `${agent}'s score`);
    for (const id of held.met) assert.ok(b.items.includes(id), `${agent}'s ${id} is one of the baseline's items`);
  }
  // An item taken out of the contract goes out of the baseline in the same commit, by hand or recorded again.
  const known = new Set(CONTRACT.map((i) => i.id));
  assert.deepEqual(b.items.filter((id) => !known.has(id)), [], "every item of the baseline is the contract's");
});
