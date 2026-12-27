// @ts-check
// The loop's whole first request after a compaction, part by part: its tools, its standing prompt and memory's part,
// the summary and the block that came back after it, the turns after the cut, and the new message, each once — and
// nothing of a turn before the window's start. A coding agent's fresh seed is pinned beside the agent's own compaction
// (agent-own-compaction.test.js).
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { callsOn, plain, reply, signed, text, use, wireChat } from "./helpers/loop-wire.js";
import { startApp } from "./helpers/app.js";
import { answer, providerCount } from "./helpers/response-rounds.js";
import { removeDirs } from "./helpers/wait.js";
import { applyTasks } from "../src/core/task-graph.js";
import { COMPACTION_SYSTEM, SUMMARY_ACK, summaryLead } from "../src/app/sessions/compaction.js";
import { FORK_SUMMARY_INSTRUCTION } from "../src/app/sessions/compactor.js";

/** How many times `part` is in `whole`. @param {string} whole @param {string} part */
const times = (whole, part) => whole.split(part).length - 1;
/** The summary, long enough for its floor (a share of the turns it stands for). */
const SUMMARY = `SUMMARY-OF-TURNS-ONE-AND-TWO. ${"The earlier turns read two files and answered at length. ".repeat(40).trim()}`;
/** Turn 2's answer: long, so the fit covers turn 2 whatever the loop's own part weighs, and said only before the cut. */
const AT_LENGTH = "said at length. ";

for (const [method, interruption] of /** @type {const} */ ([["summary", ""], ["fold", ""], ["summary", "refused"], ["summary", "cut off"]]))
test(`Responses keeps one active history across two ${method} compactions and a restart${interruption ? " with a " + interruption + " first request" : ""}`, async t => {
  const root = mkdtempSync(join(tmpdir(), "filament-pins-"));
  const rounds = /** @type {any[]} */ ([]);
  const writers = /** @type {any[]} */ ([]);
  let turn = 0, step = 0;
  const original = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (!String(url).startsWith("https://api.openai.com/")) {
      assert.match(String(url), /^http:\/\/127\.0\.0\.1:|^data:/);
      return original(url, init);
    }
    const body = JSON.parse(init.body);
    if (String(url).endsWith("/input_tokens")) return Response.json({ input_tokens: providerCount(body, 1) });
    if (JSON.stringify(body.input).includes(COMPACTION_SYSTEM) || JSON.stringify(body.input?.at(-1)).includes(FORK_SUMMARY_INSTRUCTION.split(".")[0])) {
      writers.push(body);
      return Response.json(answer(body, { density: 1, text: `<summary>checkpoint-${turn} ${"Recorded the selected palette. ".repeat(30)}</summary>` }).json);
    }
    if (!body.tools?.length) return Response.json(answer(body, { density: 1, text: "Palette" }).json);
    rounds.push(body);
    if (interruption === "refused" && JSON.stringify(body.input.at(-1)).includes("refuse-this-attempt"))
      return Response.json({ error: { type: "invalid_request_error", message: "Could not continue" } }, { status: 400 });
    if (turn <= 2 && step++ === 0) return Response.json(callsOn(body, [
      use("read" + turn, "read", { path: "palette.txt" }),
      use("plan" + turn, "plan", { items: [{ text: "palette-plan-" + turn, status: "doing" }] }),
      use("skill" + turn, "skill", { name: "filament-skill" }),
    ]).json);
    return Response.json(answer(body, { density: 1, text: "answer-" + turn }).json);
  });
  const model = "gpt-6.3-astra";
  const start = (dataDir = /** @type {string | undefined} */ (undefined)) => startApp({
    dataDir, keep: true, memory: true,
    configure(cfg) {
      cfg.upstreams = [{ id: "oa", name: "oa", type: "openai", baseUrl: "https://api.openai.com", apiKey: "stub", enabled: true, wireApi: "responses", pricing: { [model]: { contextTokens: 258000, maxOutputTokens: 4096 } } }];
      cfg.routes = [{ match: model, upstream: "oa", upstreamModel: model, enabled: true }];
      cfg.agentLoop = { enabled: true, permissions: "edit", roots: [root], readerModel: "" };
      cfg.memory.autopilot = { enabled: true, mode: "conservative", briefingTokens: 1200, turnTokens: 300, minScore: 0.2, tools: true };
    },
  });
  let app = await start();
  try {
    const { id } = await (await app.post("/api/sessions", { cwd: root, model: "agent/" + model, preset: "plain", settings: { context: { compaction: { method, writer: "session", instantTokens: 0 } } } })).json();
    const graph = applyTasks(null, { action: "add", goal: "Palette", tasks: [{ id: "paint", name: "palette-graph" }] }, { at: 1 });
    assert.ok(graph.ok);
    assert.ok(app.app.memory.archive);
    app.app.memory.archive.mergeMeta(id, { graph: graph.graph });
    const at = "/api/sessions/" + id;
    const send = async () => {
      step = 0;
      const before = rounds.length;
      const r = await app.post(at + "/turns", { content: "palette-request-" + ++turn, stream: false });
      assert.equal(r.status, 200, (await r.text()).slice(0, 300));
      return rounds[before];
    };
    const file = join(root, "palette.txt");
    writeFileSync(file, "palette-on-disk-1\n" + "shade ".repeat(1800));
    const first = await send();
    for (const pass of [1, 2]) {
      const r = await app.post(at + "/compact", { method });
      assert.equal(r.status, 200, (await r.text()).slice(0, 400));
      assert.equal(writers.length, method === "summary" ? pass : 0);
      if (pass === 2) {
        if (interruption === "cut off") {
          assert.ok(app.app.memory.archive);
          app.app.memory.archive.beginTurn(id, { requestId: "cut", model, upstream: "oa", client: "harness", window: "harness", running: true, userMessage: { role: "user", content: "interrupted-at-start" } });
        }
        await app.stop();
        app = await start(app.dataDir);
      }
      writeFileSync(file, "palette-on-disk-" + (pass + 1) + "\n" + "shade ".repeat(1800));
      if (interruption === "refused" && pass === 2) {
        const rejected = await app.post(at + "/turns", { content: "refuse-this-attempt", stream: false });
        await rejected.text();
        assert.ok(JSON.stringify(rounds.at(-1).input.at(-1)).includes("refuse-this-attempt"));
        assert.ok(JSON.stringify(rounds.at(-1).input).includes("palette-on-disk-3"));
      }
      const next = await send();
      assert.equal(JSON.stringify(next.tools) === JSON.stringify(first.tools), true);
      assert.equal(next.input[0].role, "developer");
      assert.deepEqual(next.input[0], first.input[0]);
      const all = JSON.stringify(next.input);
      assert.ok(app.app.memory.archive);
      const cuts = app.app.memory.archive.getCompactions(id);
      assert.equal(cuts.length, pass);
      assert.equal(cuts.at(-1).to_turn, pass);
      assert.equal(cuts.at(-1).method, method);
      for (const part of ["You are a coding agent run by Filament", "filament-memory kind=\\\"briefing", "palette-request-" + turn])
        assert.equal(times(all, part), 1, part);
      if (method === "summary") {
        const head = next.input[1].content[0].text;
        for (const part of ["checkpoint-" + pass, "Filament brought these back", "<plan>", "<tasks>", "<skills>"])
          assert.equal(times(all, part), 1, part);
        // The next user message can also carry a diff. Check the file as restored at the cut.
        assert.equal(times(all, "palette-on-disk-" + (pass + 1)), 1, "the change since the cut");
        for (const part of ['<file path="palette.txt">', "palette-on-disk-" + pass, "<plan>\n- [doing] palette-plan-" + pass, "filament-skill (turn " + pass + ")"])
          assert.equal(times(head, part), 1, part);
        for (let i = 1; i <= pass; i++) assert.equal(times(all, "palette-request-" + i), 0);
        if (pass === 2) {
          assert.doesNotMatch(head, /checkpoint-1|palette-on-disk-1/);
          assert.equal(times(JSON.stringify(writers[1]), "checkpoint-1"), 1);
          assert.doesNotMatch(JSON.stringify(writers[1].input), /palette-request-1/);
        }
      } else {
        for (let i = 1; i <= pass; i++) assert.equal(times(all, "palette-request-" + i), 1);
        assert.doesNotMatch(all, /checkpoint-/);
        // One fold stands, with what comes back after it once: the pad, never a file's text.
        for (const part of ["Filament compacted turn", "Filament brought these back", "<tasks>"]) assert.equal(times(all, part), 1, part);
        assert.doesNotMatch(all, /<file path=/);
        assert.equal(times(all, "⚙ read "), pass);
        assert.doesNotMatch(all, /shade shade shade/);
      }
      assert.equal(next.input.filter(i => i.type === "function_call_output").length, 0);
    }
    const before = rounds.at(-1);
    const warm = await send();
    assert.deepEqual(warm.input.slice(0, before.input.length), before.input);
    if (method === "summary") assert.equal(times(JSON.stringify(warm.input), "palette-on-disk-3"), 1);
    assert.deepEqual(warm.tools, before.tools);
  } finally {
    await app.stop();
    await removeDirs(app.dataDir, root);
  }
});

// (fails before: no — a pin of what the request holds now: each part named, so a duplicate or a turn from before the
// start fails here whichever reader brings it)
test("the loop's first request after a compaction: its tools, prompt and memory's part, the summary with its block, the turns after the cut and the new message, each once, and nothing from before the start", () => {
  let summarizing = false;
  return wireChat({
    strict: true,
    untooled: () => (summarizing ? reply([text(`<summary>\n${SUMMARY}\n</summary>`)]) : null),
    answer: (body) => {
      const done = body.messages.at(-1).content?.find?.((/** @type {any} */ b) => b.type === "tool_result");
      const asked = JSON.stringify(body.messages.at(-1).content).match(/ask-(\w+)/)?.[1];
      if (!done) return signed(body, use(`call-${asked}`, "read", { path: `${asked}.txt` }));
      const w = done.tool_use_id.slice("call-".length);
      return signed(body, text(`answer-${w}${w === "two" ? ` ${AT_LENGTH.repeat(16_000)}` : ""}`));
    },
  }, async (chat) => {
    for (const w of ["one", "two", "three", "four"]) writeFileSync(join(chat.root, `${w}.txt`), `content-of-${w}`);
    for (const w of ["one", "two", "three"]) await chat.send(`ask-${w}: read ${w}.txt`);
    summarizing = true;
    const fit = await chat.app.api(chat.api + "/autofit", { method: "POST", body: { margin: 0.3 } });
    const fitted = await fit.json();
    summarizing = false;
    assert.equal(fit.status, 200, JSON.stringify(fitted));
    assert.deepEqual(chat.archive.getCompactions(chat.id).map((/** @type {any} */ c) => [c.from_turn, c.to_turn, c.method]), [[1, 2, "summary"]], JSON.stringify(fitted));
    const at = chat.rounds.length;
    await chat.send("ask-four: read four.txt");
    const body = chat.rounds[at];
    const whole = JSON.stringify(body);

    // The loop's own part: each tool once, the standing prompt, and memory's briefing at the head of the conversation
    // (changed in the open: it closed the system prompt).
    const names = body.tools.map((/** @type {any} */ t) => t.name);
    assert.ok(names.includes("read") && names.includes("filament_recall"), names.join(", "));
    assert.equal(new Set(names).size, names.length, `each tool once: ${names.join(", ")}`);
    const [standing, ...rest] = body.system;
    assert.deepEqual(rest, [], "the system is the standing prompt");
    assert.match(standing.text, /^You are a coding agent run by Filament/);
    assert.equal(times(whole, JSON.stringify(standing.text.slice(0, 400)).slice(1, -1)), 1, "the standing prompt once");
    assert.equal(times(whole, "<filament-memory kind=\\\"briefing\\\">"), 1, "memory's part once");

    // The history: the summary and its block, the acknowledgment, turn 3 whole, the new message.
    const roles = body.messages.map((/** @type {any} */ m) => m.role);
    assert.deepEqual(roles, ["user", "assistant", "user", "assistant", "user", "assistant", "user"], roles.join(", "));
    const [lead, block, memory, ...more] = body.messages[0].content;
    assert.deepEqual(more, []);
    assert.match(memory.text, /^<filament-memory kind="briefing">/);
    assert.equal(lead.text, summaryLead(1, 2, SUMMARY));
    assert.match(block.text, /^\[Filament brought these back after the summary: the files the work used most recently, as they are on disk now\. Any of turns 1–2 comes back/);
    assert.deepEqual([...block.text.matchAll(/<file path="([^"]+)">/g)].map((m) => m[1]), ["two.txt", "one.txt"], block.text);
    assert.deepEqual(plain(body.messages[1]).content, [text(SUMMARY_ACK)]);
    assert.match(JSON.stringify(body.messages.at(-1).content), /ask-four/);
    for (const part of [SUMMARY, "Filament brought these back", "content-of-one", "content-of-two", "ask-three", "content-of-three", "answer-three", "ask-four"])
      assert.equal(times(whole, part), 1, `${part} once`);
    assert.equal(times(whole, "call-three"), 2, "turn 3's call and its result");
    // Nothing of the turns the summary stands for: their words, their calls, their answers.
    for (const part of ["ask-one", "ask-two", "call-one", "call-two", "answer-one", "answer-two", AT_LENGTH]) assert.equal(times(whole, part), 0, `${part} is under the summary`);
  });
});
