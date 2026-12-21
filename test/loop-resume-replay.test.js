// @ts-check
import assert from "node:assert/strict";
import { test } from "node:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { EARLIER_FORK_INSTRUCTION, FORK_SUMMARY_INSTRUCTION, roundsForkInstruction } from "../src/app/sessions/compactor.js";
import { KEEP_ROUNDS } from "../src/services/session-settings.js";
import { invalidAt, plain, reply, signed, text, ticks, use, wireChat } from "./helpers/loop-wire.js";

const ask = () => use("q", "ask", { question: "Which example should I check?" });
const answer = "The first example, please.";
const memory = "Synthetic memory for the answer.";

// Compare the entire request up to the newly generated reply. Cache hints move as messages are appended.
function unchanged(chat, before, after) {
  const check = ticks(chat).at(-1).promptChecks.at(-1);
  assert.deepEqual(check.changes.map(c => c.at), []);
  assert.equal(after.messages.length, before.messages.length + 2);
  assert.deepEqual(after.messages.slice(0, -2).map(plain), before.messages.map(plain));
  assert.equal(invalidAt(after), -1);
}

// (fails before: yes — the answer's memory vanished at messages.2.content.1)
for (const restart of [false, true]) test("a summary made while a question waited keeps the answer's own memory" + (restart ? " across restart" : ""), async () => {
  await wireChat({
    answer: (body, n) => signed(body, n === 1 ? ask() : n === 2 ? use("read") : text()),
  }, async chat => {
    await chat.send("Check an example.");
    assert.equal(chat.archive.getChain(chat.id).meta.paused?.kind, "ask");
    chat.archive.addCompaction(chat.id, {
      fromTurn: 1, toTurn: 1, summaryText: "Previous work", kind: "autofit", method: "summary", window: "harness",
    });
    if (restart) await chat.restart();
    assert.ok(chat.app.app.memory.brain);
    chat.app.app.memory.brain.buildTurnBlock = async () => ({ text: memory, count: 0, ids: [], tokens: 6 });
    const before = await chat.send(answer);
    const opening = plain(before.messages[2]).content;
    assert.equal(opening[0].text, answer);
    assert.ok(opening[1].text.includes(memory));
    if (restart) await chat.restart();
    const after = await chat.send("Continue.");
    unchanged(chat, before, after);
    assert.deepEqual(plain(after.messages[2]).content, opening);
  });
});

test("four round compactions during a long resumed turn keep the memory and signed prefix across restart", async () => {
  const manual = roundsForkInstruction(1, "manual").split(".")[0];
  let app, runId, step = 0, folds = 0;
  await wireChat({
    settings: { context: { compaction: { method: "summary", writer: "session", instantTokens: 0 } } },
    answer(body) {
      if (JSON.stringify(body.messages.at(-1)).includes(manual)) return signed(body, text(`<summary>Through step ${step}.</summary>`));
      step++;
      if (step === 1) return signed(body, ask());
      if ([6, 12, 18, 24].includes(step)) assert.ok(app.runs.steer(runId, { kind: "compact", text: "", from: "harness" }).ok);
      return signed(body, step <= 40 ? use("read" + step) : text());
    },
  }, async chat => {
    app = chat.app.app;
    const stop = app.events.subscribe("*", (e, { topic }) => {
      if (!topic.startsWith("run:")) return;
      runId = topic.slice(4);
      if (e.type === "compaction" && e.toRound) folds++;
    });
    try {
      await chat.send("Check an example.");
      chat.archive.addCompaction(chat.id, {
        fromTurn: 1, toTurn: 1, summaryText: "Previous work", kind: "autofit", method: "summary", window: "harness",
      });
      assert.ok(app.memory.brain);
      app.memory.brain.buildTurnBlock = async () => ({ text: memory, count: 0, ids: [], tokens: 6 });
      const before = await chat.send(answer);
      assert.equal(folds, 4);
      const sent = JSON.stringify(before.messages);
      assert.equal(sent.split("Through step ").length, 2);
      assert.ok(sent.includes("Through step 24."));
      const kept = before.messages.flatMap(m => plain(m).content.flatMap(b => b.type === "tool_use" ? [b.id] : b.type === "tool_result" ? [b.tool_use_id] : []));
      const first = 25 - KEEP_ROUNDS;
      const ids = Array.from({ length: 41 - first }, (_, i) => "read" + (first + i));
      assert.deepEqual(kept, ids.flatMap(id => [id, id]));
      assert.ok(plain(before.messages[2]).content[1].text.includes(memory));
      // The three rounds retained across the cut lost their old signatures. Later replies still have theirs.
      assert.deepEqual(before.messages.filter(m => m.content[0]?.type === "thinking").map(m => m.content.at(-1).id), ids.slice(KEEP_ROUNDS));
      await chat.restart();
      const after = await chat.send("Continue.");
      const check = ticks(chat).at(-1).promptChecks[0];
      assert.ok(check.previous);
      assert.equal(check.changed, 0);
      assert.deepEqual(after.tools, before.tools);
      assert.deepEqual(after.system, before.system);
      unchanged(chat, before, after);
    } finally {
      stop();
    }
  });
});

// (fails before: yes — keeping the opening only on the first accepted request misses a later change of shape)
test("a joined answer gets its own memory when earlier turns give way during the resumed turn", async () => {
  const summary = () => text("<summary>Previous work.</summary>");
  let step = 0;
  await wireChat({
    settings: { context: { compaction: { method: "summary", instantTokens: 0, writer: "session", mode: "auto", thresholdPercent: 50 } } },
    configure: cfg => { cfg.upstreams[0].pricing["brain-model"].contextTokens = 81_000; },
    answer(body) {
      const last = plain(body.messages.at(-1)).content;
      if (last.some(b => [EARLIER_FORK_INSTRUCTION, FORK_SUMMARY_INSTRUCTION].includes(b.text))) return reply([summary()]);
      step++;
      return signed(body, step === 1 ? ask() : step === 2 ? use("read") : text());
    },
    untooled: () => reply([summary()]),
  }, async chat => {
    writeFileSync(join(chat.root, "a.txt"), "a file with something else\n".repeat(2300));
    await chat.send("Check an example. " + "lorem ipsum dolor sit amet consectetur ".repeat(1200));
    assert.ok(chat.app.app.memory.brain);
    chat.app.app.memory.brain.buildTurnBlock = async () => ({ text: memory, count: 0, ids: [], tokens: 6 });
    const before = await chat.send(answer);
    assert.equal(plain(chat.rounds[1].messages.at(-1)).content[0].type, "tool_result");
    assert.equal(chat.archive.getCompactions(chat.id).at(-1)?.method, "summary");
    const opening = plain(before.messages[2]).content;
    assert.equal(opening[0].text, answer);
    assert.ok(opening[1].text.includes(memory));
    unchanged(chat, before, await chat.send("Continue."));
  });
});

// (fails before: yes — the folded question and its answer came back as two extra messages)
for (const method of ["summary", "fold"]) test("compacting the question during the resumed turn preserves the joined trajectory on the next request with " + method, async () => {
  const manual = roundsForkInstruction(1, "manual").split(".")[0];
  const summary = () => text("<summary>Checked the example files and recorded the decision.</summary>");
  let app, runId, step = 0, folded = false;
  await wireChat({
    settings: { context: { compaction: { method } } },
    answer(body) {
      if (JSON.stringify(body.messages.at(-1)).includes(manual)) return signed(body, summary());
      step++;
      if (step === 1) return signed(body, ask());
      if (step === 5) assert.ok(app.runs.steer(runId, { kind: "compact", text: "", from: "harness" }).ok);
      return signed(body, step <= 7 ? use("read" + step) : text());
    },
    untooled: () => reply([summary()]),
  }, async chat => {
    if (method === "fold") writeFileSync(join(chat.root, "a.txt"), "An example line.\n".repeat(400));
    app = chat.app.app;
    const stop = app.events.subscribe("*", (e, { topic }) => {
      if (!topic.startsWith("run:")) return;
      runId = topic.slice(4);
      if (e.type === "compaction" && e.toRound) folded = true;
    });
    try {
      await chat.send("Check an example.");
      const before = await chat.send(answer);
      assert.ok(folded);
      const row = chat.archive.turnBodies(chat.id).at(-1);
      assert.equal(row.meta.answers, "ask");
      assert.equal(row.meta.resumes, undefined, "the transcript cannot borrow an opening reply that was folded away");
      const after = await chat.send("Continue.");
      unchanged(chat, before, after);
    } finally {
      stop();
    }
  });
});
