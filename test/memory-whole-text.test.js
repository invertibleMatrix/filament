// @ts-check
// A memory's text is stored whole: what remember, correct, a learning run and an engine row adopted keep is the text as
// written, trimmed at its ends, its lines kept, never squashed or cut where it is stored. Remember and correct refuse a
// text longer than a memory holds (`MEMORY_CHARS`) in words that give the limit and the length sent, so the model can say
// it shorter; a learning run counts such an item refused, in its record, and files nothing of it; the tools' text fields
// say how long a memory may be.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, adminCall } from "./fixtures/memory-world.mjs";
import { MEMORY_CHARS, isLengthRefusal } from "../src/services/memory/brain.js";
import { FINDINGS_PROMPT, LEARN_PROMPT } from "../src/services/memory/learn.js";
import { PROCEDURE_CHARS, isProcedureRefusal } from "../src/services/memory/procedures.js";
import { executeMemoryTool, memoryToolDefs } from "../src/app/memory-tools.js";

/**
 * A text of exactly `n` characters, its sentence said again until it is that long: no code, no secret. Each test's
 * texts are sentences of their own words, so none is taken for another's near duplicate.
 * @param {number} n @param {string} sentence
 */
const prose = (n, sentence) => {
  const unit = `${sentence} `;
  return `${unit.repeat(Math.ceil(n / unit.length) + 1).slice(0, n - 1)}.`;
};
/** What a text of `n` characters is told past the limit. @param {number} n */
const tooLongWords = (n) => `memory: a memory holds 2,000 characters at most, and this text is ${n.toLocaleString("en-US")}: say it shorter, or split it into memories of their own`;
/** The standing and retired items whose words begin so. @param {any} w @param {string} start */
const filedAs = (w, start) => w.svc.archive.items.list({ limit: 500 }).filter((/** @type {any} */ it) => it.text.startsWith(start));

// (fails before: yes — remember cut every text past 500 characters where it stored it and answered stored: true at any
// length, and the tool's text field said no limit)
test("remember keeps a text of MEMORY_CHARS whole and refuses a longer one in words that give the limit and its length, by the tool, the console and the brain alike; the write tools' text fields say how long", () =>
  world({}, async (w) => {
    const { sit } = await w.session("a").send("hello");
    const projectId = sit.project.id;
    const model = w.svc.scope({ role: "model", project: projectId });
    assert.equal(MEMORY_CHARS, 2000);
    const fits = prose(MEMORY_CHARS, "The staging host restarts after each release, and its logs rotate every night.");
    const kept = JSON.parse(await executeMemoryTool(model, "filament_memory_remember", { text: `  ${fits}\n` }));
    assert.equal(kept.stored, true, JSON.stringify(kept));
    assert.equal(w.svc.archive.items.get(Number(String(kept.id).slice(1))).text, fits, "whole, trimmed at its ends");
    const long = prose(MEMORY_CHARS + 345, "The search index is rebuilt from scratch whenever its schema version changes.");
    assert.deepEqual(JSON.parse(await executeMemoryTool(model, "filament_memory_remember", { text: long })), { error: tooLongWords(MEMORY_CHARS + 345) });
    await assert.rejects(w.svc.brain.remember(long, { kind: "rule", projectId, by: "person" }), (/** @type {any} */ e) => isLengthRefusal(e.message) && e.message === tooLongWords(MEMORY_CHARS + 345));
    assert.deepEqual(await adminCall(w.svc, "POST", "/memory/remember", { text: long }), { status: 400, body: { error: tooLongWords(MEMORY_CHARS + 345) } }, "the caller's to fix, not the server's failure");
    assert.deepEqual(filedAs(w, "The search index"), [], "nothing of it is stored");
    for (const name of ["filament_memory_remember", "filament_memory_correct"]) {
      const def = /** @type {any} */ (memoryToolDefs("anthropic").find((/** @type {any} */ t) => t.name === name));
      const field = String(def?.input_schema.properties.text.description ?? "");
      assert.match(field, /2,000 characters at most/, name);
      assert.match(field, /a longer text is refused/i, name);
      assert.doesNotMatch(JSON.stringify(def), /—|--/, `${name}: no em dash or double hyphen in a tool's words`);
    }
  }));

// (fails before: yes — every write squashed a memory's text onto one line)
test("a memory's lines are kept: remember and correct store a text of several lines as written, trimmed at its ends alone", () =>
  world({}, async (w) => {
    const { sit } = await w.session("a").send("hello");
    const projectId = sit.project.id;
    const first = "The release checklist:\n- the changelog\n- the version bump\n\n  and the tag, pushed last.";
    const r = await w.svc.brain.remember(`\n ${first} \n\n`, { kind: "fact", projectId, by: "person" });
    assert.equal(w.svc.archive.items.get(r.itemId).text, first);
    const now = "The release checklist:\n- the changelog\n- the version bump\n- the tag, pushed last";
    const c = await w.svc.brain.correct(r.id, { text: `${now}\n`, by: "person", reason: "the tag is a step of its own" });
    assert.equal(c.ok, true, JSON.stringify(c));
    assert.equal(w.svc.archive.items.get(Number(String(c.id).slice(1))).text, now);
  }));

// (fails before: yes — correct cut every kind to 500 characters, a procedure's last steps with it, at any length, and
// filed any words as a procedure)
test("correct keeps a procedure past 500 characters whole, as remember keeps one; past what a memory holds, or in words that read as no procedure, it refuses and the procedure stands", () =>
  world({}, async (w) => {
    const { sit } = await w.session("a").send("hello");
    const projectId = sit.project.id;
    const way = (/** @type {string} */ verb) => `How to cut a release: ${Array.from({ length: 10 }, (_, i) => `${i + 1}. ${verb} \`npm run release:${i + 1}\` and wait until it reports every check green`).join(" ")}`;
    const before = way("run");
    const r = await w.svc.brain.remember(before, { kind: "procedure", projectId, by: "person" });
    assert.equal(w.svc.archive.items.get(r.itemId).text, before);
    const after = way("start");
    assert.ok(after.length > 500 && after.length <= PROCEDURE_CHARS, String(after.length));
    const c = await w.svc.brain.correct(r.id, { text: after, by: "person", reason: "the scripts start now" });
    assert.equal(c.ok, true, JSON.stringify(c));
    const now = w.svc.archive.items.get(Number(String(c.id).slice(1)));
    assert.deepEqual([now.kind, now.text], ["procedure", after], "all ten steps");
    const model = w.svc.scope({ role: "model", project: projectId });
    const long = prose(MEMORY_CHARS + 1, "The release job runs every step in order on the build machine.");
    const refused = JSON.parse(await executeMemoryTool(model, "filament_memory_correct", { id: c.id, text: long, reason: "the job runs the steps" }));
    assert.deepEqual(refused, { ok: false, error: tooLongWords(MEMORY_CHARS + 1) });
    const words = await w.svc.brain.correct(c.id, { text: "Releases are cut by the CI job now.", by: "person", reason: "moved to CI" });
    assert.equal(words.ok, false);
    assert.ok(isProcedureRefusal(String(words.error)), String(words.error));
    assert.deepEqual([w.svc.archive.items.get(now.id).status, filedAs(w, "The release job"), filedAs(w, "Releases are cut")], ["confirmed", [], []], "the procedure stands, and nothing of either is filed");
  }));

// (fails before: yes — the learner filed an item cut to 500 characters and an open thread cut to 300, and counted none
// refused: an item of any length was filed, cut)
test("a learning run files an item or an open thread past 500 characters whole and refuses one longer than a memory holds, counted in its record and its operation: a session's run and a sub-agent's report alike", () => {
  const fact = prose(1500, "The staging host restarts after each release, and its logs rotate every night.");
  const thread = prose(700, "The flaky upload test still needs a retry around its network call in tests/upload.");
  const found = prose(1200, "The api server listens on port 8080, as config/server.json sets for development.");
  /** @type {any[]} */
  const ops = [];
  const answers = {
    session: {
      title: "Staging notes",
      state: { summary: "Looked at the staging host.", done: [], open: [thread, prose(MEMORY_CHARS + 50, "The search index is rebuilt from scratch whenever its schema version changes.")], next: [] },
      turns: [],
      items: [
        { kind: "fact", text: fact, importance: 0.7, turn: 1 },
        { kind: "fact", text: prose(MEMORY_CHARS + 1, "The release notes are drafted in CHANGES.md before every tag."), importance: 0.9, turn: 1 },
      ],
    },
    findings: {
      items: [
        { kind: "fact", text: prose(MEMORY_CHARS + 10, "The worker pool holds eight threads unless WORKERS overrides it."), importance: 0.9 },
        { kind: "fact", text: found, importance: 0.7 },
      ],
    },
  };
  const callModel = async (/** @type {any} */ a) => JSON.stringify(a.system === FINDINGS_PROMPT ? answers.findings : a.system === LEARN_PROMPT ? answers.session : {});
  return world({ models: { summarizer: "cheap" }, callModel }, async (w) => {
    w.svc.onLearnerOp = (/** @type {string} */ title, /** @type {any} */ o) => ops.push({ title, ...o });
    const { prep } = await w.session("s").send("look at the staging host");
    const out = await w.svc.learner.learnChain(prep.chain, { reason: "manual", force: true });
    await w.settle();
    assert.equal(out.long, 2, JSON.stringify(out));
    assert.deepEqual([filedAs(w, "The staging host").map((/** @type {any} */ it) => it.text), filedAs(w, "The flaky upload test").map((/** @type {any} */ it) => [it.kind, it.text])], [[fact], [["thread", thread]]], "whole");
    assert.deepEqual([...filedAs(w, "The release notes"), ...filedAs(w, "The search index")], [], "nothing of the two too long");
    assert.equal(w.svc.learner.recent[0].long, 2, "its Activity row says so");
    assert.equal(ops.find((o) => o.sub === "done" && /^learned from session/.test(o.title))?.detail.long, 2, "and its operation");
    w.svc.observe({ type: "subagent.report", chain: prep.chain, turn: prep.turn, id: "sa_0000abcd", agentType: "explore", model: "m", task: "Find where the api server listens.", report: "The api server listens on 8080.", calls: [] });
    await w.svc.observations.settled();
    await w.svc.learner.settled();
    await w.settle();
    assert.deepEqual(filedAs(w, "The api server").map((/** @type {any} */ it) => [it.origin, it.text]), [["subagent", found]]);
    assert.deepEqual(filedAs(w, "The worker pool"), []);
    assert.equal(w.svc.learner.recent[0].long, 1);
    assert.equal(ops.findLast((o) => o.sub === "done")?.detail.long, 1);
  });
});

// (fails before: yes — an adopted row's claim was cut to 500 characters and its lines run together, so it no longer read
// as its row)
test("an engine row adopted as a claim keeps its words whole, however long: there is no writer to say it shorter, and its claim reads as its row", () => {
  const content = `${prose(1400, "The imported note says the mirror syncs every hour.")}\n\n${prose(1400, "Its second part lists the hosts the mirror serves.")}`;
  return world({ engineRows: [{ id: "long1", content: `${content}\n`, source: "fact", importance: 0.5, scope: "global" }] }, async (w) => {
    const [it] = w.svc.archive.items.byMemoryId("long1");
    assert.equal(it?.origin, "import");
    assert.equal(it.text, content);
  });
});
