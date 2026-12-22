// @ts-check
// Filament's own line on a check, or on a worker it started, stands in the turn's work at the round it came in, live and
// read again; one that came once the turn was over stands after it.
// (fails before: yes — a long turn's "Check passed" lines piled up under its newest step, whatever came after them)
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { placeBoundary, transcriptTurns } from "../src/ui/harness/conversation/history.js";
import { createTimeline } from "../src/ui/harness/conversation/timeline.js";
import { alignEvents, recordsOnly } from "../src/ui/harness/lib/labels.js";

/** @type {(() => void)[]} */
let undo = [];
before(() => {
  const dom = stubDocument();
  const g = /** @type {any} */ (globalThis);
  const added = ["requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver", "ResizeObserver", "getComputedStyle", "localStorage", "sessionStorage"].filter((k) => !(k in g));
  g.requestAnimationFrame ||= () => 0;
  g.cancelAnimationFrame ||= () => {};
  g.IntersectionObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  g.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  g.getComputedStyle ||= () => ({});
  g.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
  g.sessionStorage ||= g.localStorage;
  Object.assign(g.window, { setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, getSelection: () => ({ toString: () => "", removeAllRanges() {}, rangeCount: 0 }) });
  const d = /** @type {any} */ (document);
  d.addEventListener ||= () => {};
  d.removeEventListener ||= () => {};
  undo = [() => { for (const k of added) delete g[k]; }, () => dom.restore()];
});
after(() => { for (const f of undo) f(); });

/** A round of a run's log at `ts`, with one command. @param {number} r @param {number} ts */
const round = (r, ts) => [
  { type: "round-start", round: r, blocksBefore: 0, ts },
  { type: "tool-start", round: r, id: `c${r}`, name: "bash", args: { command: `cmd-${r}` }, ts: ts + 50 },
  { type: "tool-end", round: r, id: `c${r}`, name: "bash", ok: true, ts: ts + 900 },
];
/** @param {string} id @param {number} at @param {any} [o] */
const check = (id, at, o = {}) => ({ type: "subagent", event: "check", agentId: `check_${id}`, exchange: 0, at, afterTurn: 1, status: "passed", description: `check ${id}`, ms: 2_000, words: "ok", ...o });
/** The turn's calls and lines, in the order drawn; a group of calls opens on its first, said once. @param {any} el */
const order = (el) => el.querySelectorAll(".tool-row, .sub-note").map((/** @type {any} */ x) => /cmd-\d+|check \w+|Builder/.exec(x.textContent)?.[0] ?? x.textContent).filter((/** @type {string} */ x, /** @type {number} */ i, /** @type {string[]} */ all) => x !== all[i - 1]);
const section = (/** @type {any} */ host, n = 1) => host.querySelector(`section.turn[data-turn='${n}']`);
const page = () => {
  const host = /** @type {any} */ (document.createElement("div"));
  document.body.append(host);
  return { host, tl: /** @type {any} */ (createTimeline(host, /** @type {any} */ ({}))) };
};

describe("a check's line", () => {
  test("stays at the step it came in while the turn works on, each once", () => {
    const { host, tl } = page();
    const turn = { n: 1, status: "streaming", past: false, runId: "run-1", blocks: [], steers: [], segments: [], boundaries: [], boundariesAfter: [], startedAt: 500 };
    const chat = { chainId: "c1", turns: [turn], live: null };
    tl.render(chat);
    const events = [{ type: "run-start", ts: 600 }, ...round(1, 1000)];
    tl.applyEvents(turn, events);
    /** @param {any} b */
    const heard = (b) => {
      const home = placeBoundary(chat.turns, b);
      assert.equal(home, turn);
      tl.threadCardsMoved(home);
    };
    heard(check("a", 1500));
    assert.deepEqual(order(section(host)), ["cmd-1", "check a"]);
    for (const [r, ts] of [[2, 2000], [3, 3000]]) {
      events.push(...round(r, ts));
      tl.applyEvents(turn, events);
    }
    heard(check("b", 3500));
    heard({ type: "subagent", event: "worker", agentId: "sa_1", exchange: 0, at: 3600, afterTurn: 1, description: "Builder started on Codex · gpt", model: "gpt" });
    heard(check("early", 700));
    events.push(...round(4, 4000));
    tl.applyEvents(turn, events);
    assert.deepEqual(order(section(host)), ["cmd-1", "check a", "check early", "cmd-2", "cmd-3", "check b", "Builder", "cmd-4"]);
    assert.equal(section(host).lastElementChild.querySelector(".sub-note"), null, "none under the turn");
    assert.equal(placeBoundary(chat.turns, check("a", 1500)), null, "heard twice: placed once");
  });

  test("read again it stands where it came, one after the turn's end under the turn, and the next message moves neither", () => {
    const { host, tl } = page();
    /** @param {number} n @param {number} startedAt @param {number} endedAt */
    const said = (n, startedAt, endedAt) => ({ n, turnId: `t-${n}`, requestIds: [`req-${n}`], run: true, startedAt, endedAt, user: { role: "user", content: [{ type: "text", text: `Turn ${n}.` }] }, final: { role: "assistant", content: [{ type: "text", text: "Done." }] } });
    const turns = transcriptTurns({ turns: [said(1, 500, 5000), said(2, 9000, 9500)], boundaries: [check("in", 1500), check("late", 7000)] });
    tl.render({ chainId: "c1", turns, live: null });
    assert.deepEqual(order(section(host)), ["check in", "check late"], "its run not read yet: after the turn, never lost");
    tl.applyEvents(turns[0], [{ type: "run-start", ts: 600 }, ...round(1, 1000), ...round(2, 2000), { type: "run-end", ts: 5000 }]);
    const work = section(host).querySelector("details.work-fold");
    work.open = true;
    work.dispatch("toggle");
    assert.deepEqual(order(section(host)), ["cmd-1", "check in", "cmd-2", "check late"]);
    assert.deepEqual(order(section(host).lastElementChild), ["check late"]);
    assert.deepEqual(order(section(host, 2)), []);
  });

  test("a round that only kept the plan's record stays one with a check's line on it, so the answer before it is no work", () => {
    const cell = alignEvents([
      { type: "round-start", round: 1, blocksBefore: 1 },
      { type: "tool-start", round: 1, id: "t", name: "mcp__filament__filament_memory_remember", args: {}, ts: 1000 },
      { type: "tool-end", round: 1, id: "t", ok: true, ts: 1100 },
    ]).byRound.get(1);
    assert.ok(recordsOnly(cell));
    assert.ok(recordsOnly({ ...cell, marks: [check("a", 1200)] }));
    assert.ok(!recordsOnly({ ...cell, marks: [{ event: "arrival", agentId: "sa_1" }] }));
  });
});
