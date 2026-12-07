// @ts-check
// The Plan's hunt from a graph node runs a Reviewer, and its box, its card, its button, its words and its model chip say
// so (moved from the BugHunters tests as Teams went, the plan's p8).
// (fails before: yes — the hunt runs a Reviewer, and its box, its card and its chip said a Hunter, a card that no longer ships)
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyTasks, graphView } from "../src/core/task-graph.js";
import * as taskGraph from "../src/ui/harness/views/task-graph.js";
import { drawGraph, huntBusyWords, huntWhat } from "../src/ui/harness/views/task-graph.js";
import { renderPlan, chooseTask } from "../src/ui/harness/views/plan.js";
import { fakeH, textOf, fakeDrawIn } from "./helpers/fake-dom.js";
import { all } from "./helpers/agents-page.js";

const T0 = 1_000_000;
const NOW = T0 + 320_700;
/** A graph whose t1 is done and t2 runs. */
function graphNow() {
  /** @type {any} */
  let g = null;
  for (const [input, at] of /** @type {[any, number][]} */ ([
    [{ action: "add", goal: "Ship the parser", tasks: [{ id: "t1", name: "Lexer", needs: [], writes: ["src/lex.js"] }, { id: "t2", name: "Parser", needs: ["t1"], writes: ["src/parse.js"] }] }, T0],
    [{ action: "start", id: "t1" }, T0 + 60_000],
    [{ action: "done", id: "t1", summary: "Lexer with 40 tests", evidence: "npm test: 40 passed" }, T0 + 180_000],
    [{ action: "start", id: "t2" }, T0 + 200_700],
  ])) {
    const r = /** @type {any} */ (applyTasks(g, input, /** @type {any} */ ({ at })));
    assert.ok(r.ok, r.error);
    g = r.graph;
  }
  return /** @type {any} */ (graphView(g));
}
/** @param {any} n @param {string} cls */
const byClass = (n, cls) => all(n, (x) => String(x.attrs?.class || "").split(/\s+/).includes(cls));

describe("the Plan's hunt names what runs", () => {
  test("its launch is a Reviewer's; its box, its card, its button and its words say a Reviewer", () => {
    assert.match(readFileSync("src/ui/harness/app.js", "utf8"), /subagentRoutes\(String\(chat\.chainId\)\)\.spawn\(\{ prompt: brief\.prompt, description: brief\.description, as: "reviewer", deliver: true, hunts: String\(t\.id\)/, "a Reviewer is launched");
    const fired = [{ agent: "sa_1", name: "Reviewer", model: "glm-5.3", at: NOW - 120_000, ended: "finished" }, { agent: "sa_2", name: "Reviewer", model: "glm-5.3", at: NOW - 30_000, running: true }];
    const hunt = { picker: fakeH("button", { class: "model-chip" }), busy: () => false, started: (/** @type {string} */ id) => (id === "t1" ? fired : []), onHunt: () => {}, onMenu: () => {} };
    const el = drawGraph(graphNow(), { h: fakeH, now: NOW, chosen: "t1", hunt }).el;
    const box = all(el, (x) => x.attrs?.["data-id"] === "t1")[0];
    assert.match(box.attrs.title, /\n2 Reviewers sent to hunt bugs in t1, 1 still running(\n|$)/);
    assert.match(box.attrs["aria-label"], /; 2 Reviewers sent to hunt bugs in t1, 1 still running$/);
    // Its hunt box (the redesign of 11-05): a strip a Reviewer, in the words of what runs.
    assert.deepEqual(byClass(el, "tg-hunt-strip-t").map(textOf).map((s) => s.replace(/ · [^·]+ · just now$/, " · …")), ["Reviewer's hunt · report sent to the agent", "Reviewer hunting · …"]);
    const card = byClass(el, "tg-hunt")[0];
    assert.equal(textOf(byClass(card, "tg-hunt-busy")[0]), "A Reviewer is still hunting bugs in what t1 did — Hunt again starts another beside it.");
    assert.match(textOf(byClass(card, "tg-card-quiet")[0]), /^A Reviewer reads what t1 did and reports the bugs it can show, each with its file and line; it changes nothing\. Its findings go to /);
    assert.match(huntWhat("t1", "you"), /^A Reviewer reads what t1 did/);
    assert.equal(all(card, (x) => x.tag === "button" && x.attrs?.class === "tg-act is-primary")[0].attrs.title, "Start a Reviewer hunting bugs in what t1 did");
    assert.equal(taskGraph.huntGoTitle?.("t3"), "Start a Reviewer hunting bugs in what t3 did");
    assert.equal(huntBusyWords("t1", [fired[1], { ...fired[1], agent: "sa_3" }]), "2 Reviewers are still hunting bugs in what t1 did — Hunt again starts another beside them.");
    assert.equal(textOf(byClass(card, "tg-hunt-line")[0]).startsWith("Reviewer on"), true);
  });

  test("its model chip says the Reviewer's", async () => {
    /** @type {any[]} */
    const chips = [];
    const modelSelect = /** @type {any} */ ((/** @type {any} */ given) => {
      const chip = { el: fakeH("button", { class: "model-chip" }), given, setModels() {}, setFamilies() {}, setAccounts() {}, set() {} };
      chips.push(chip);
      return chip;
    });
    const chat = { id: "plan", chainId: "chain-plan", title: "Hunt", turns: [], live: null, view: { settings: {} } };
    chooseTask(chat, "t1");
    const v = renderPlan(fakeH("div"), { chat, hunt: { start: async () => null, models: () => [], hunters: () => [] }, openAgent: () => {} }, { h: fakeH, drawIn: fakeDrawIn, api: async () => ({ inForce: { graph: graphNow(), goal: null } }), now: () => NOW, modelSelect });
    await new Promise((r) => setImmediate(r));
    v.paint();
    const chip = chips[0];
    assert.ok(chip, "the card's chip");
    assert.deepEqual([chip.given.blank, chip.given.defaultDesc, chip.el.attrs["aria-label"]], ["The Reviewer's model", "This chat's rows for the Reviewer, else its own models, else this chat's list, else the main agent's model", "The hunting Reviewer runs on"]);
  });
});
