// @ts-check
// Orchestrator (meta-model) runtime: cache-safe standing persona delivery on both Filament's native loop (via
// turn-said.js / checkpoint meta block, never in the system prompt) and ACP coding agents (via ROLE_BLOCK +
// roleGone, keeping the live session intact), backing model/effort resolution and mid-turn switching, read-only
// enforcement + running-worker guard, toolsOff, workers.parallelize default, workers.ask, and 6-step live
// worker-model precedence.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAKE_ACP_AGENT, copyFakeAcp, startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";
import { META_BLOCK, META_GONE_TEXT, META_GONE_WORDS, metaContextText, metaHeardIn, metaPatchProblem, metaToSay } from "../src/core/meta-words.js";
import { workerModel } from "../src/core/worker-model.js";
import { SHIPPED_CARDS } from "../src/services/agent-cards.js";
import { asksLess, resolveSettings, withMetaBacking } from "../src/services/session-settings.js";

const toolUse = (/** @type {string} */ id, /** @type {string} */ name, /** @type {any} */ input) => ({ type: "tool_use", id, name, input });
const reply = (/** @type {any[]} */ blocks, stop = "end_turn") => anthropicReply("", { model: "brain-a", stop, blocks, usage: { input_tokens: 30, output_tokens: 7 } });
const said = (/** @type {string} */ t) => reply([{ type: "text", text: t }]);
const textOf = (/** @type {any[]} */ blocks) => (blocks || []).filter((b) => b?.type === "text").map((b) => b.text).join("");
const msgTexts = (/** @type {any} */ msg) => (Array.isArray(msg?.content) ? msg.content.filter((/** @type {any} */ b) => b?.type === "text").map((/** @type {any} */ b) => String(b.text)) : [String(msg?.content ?? "")]);
const lines = (/** @type {string} */ file) => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

const isSubCall = (/** @type {any} */ call) => !(call.body?.tools || []).some((/** @type {any} */ t) => t.name === "agent");

/** @param {string} root @param {string} name */
const programNamed = (root, name) => {
  const dir = join(root, name);
  mkdirSync(dir);
  if (process.platform === "win32") {
    copyFakeAcp(dir);
    writeFileSync(join(dir, `${name}.cmd`), `@"%~dp0\\node.exe" "%dp0%\\fake-acp-agent.mjs" %*\r\n`);
    return join(dir, `${name}.cmd`);
  }
  writeFileSync(join(dir, name), `#!/bin/sh\nexec "${process.execPath}" "${FAKE_ACP_AGENT}" "$@"\n`);
  chmodSync(join(dir, name), 0o755);
  return join(dir, name);
};

describe("core/meta-words and 6-step worker-model precedence", () => {
  test("metaContextText formats static orchestrator instructions with no em dashes or double hyphens", () => {
    const orch = metaContextText(SHIPPED_CARDS.orchestrator);
    assert.ok(orch.startsWith(`<filament-context kind="${META_BLOCK}">\n`), orch);
    assert.ok(orch.endsWith("\n</filament-context>"), orch);
    assert.ok(orch.includes("You are running as the Orchestrator orchestrator"), orch);
    assert.ok(orch.includes("Parallel workers are enabled for this orchestrator"), orch);
    assert.equal(orch.includes("—"), false, "no em dashes in coding-agent instructions");
    assert.equal(orch.includes("--"), false, "no double hyphens in coding-agent instructions");

    const hunter = metaContextText(SHIPPED_CARDS.bughunter);
    assert.ok(hunter.includes("This orchestrator only reads"), hunter);
    assert.equal(hunter.includes("Parallel workers are enabled"), false, "read-only orchestrator omits parallel-editing note");
    assert.equal(hunter.includes("—"), false, "Bug Hunter instructions contain zero em dashes");
    assert.equal(hunter.includes("--"), false, "Bug Hunter instructions contain zero double hyphens");
    assert.equal(metaContextText(SHIPPED_CARDS.builder), "", "worker card produces no orchestrator block");
    assert.equal(metaContextText(null), "");

    const custom = metaContextText({
      meta: true,
      name: "Strict Orch",
      goodFor: "Checks tools",
      may: "edit",
      toolsOff: ["web", "browser"],
      workers: { ask: ["auditor"], parallelize: false },
      thinks: "Stay focused.",
    });
    assert.ok(custom.includes("Disabled tool groups for this orchestrator: web, browser."), custom);
    assert.ok(custom.includes("Saved worker agents this orchestrator may ask on its own via saved_agent on the agent tool: auditor."), custom);
    assert.equal(custom.includes("—"), false, "custom orchestrator block contains zero em dashes");
  });

  test("withMetaBacking resolves backing model with stickyModel stability, inherits card effort on session-pinned model, and updates sources and hash", () => {
    const card = {
      meta: true,
      tag: "arch",
      name: "Arch",
      models: ["brain-1", "brain-2"],
      efforts: { "brain-1": "high", "brain-2": "low" },
    };
    const agentCards = { find: (/** @type {string} */ t) => (t === "arch" ? card : null) };
    const base = resolveSettings({ global: { model: { name: "brain-g", effort: "medium" } }, session: { model: { meta: "arch" } } });

    // Healthy primary selected, source marked "orchestrator", hash updated
    const r1 = withMetaBacking(base, { agentCards, modelProblem: () => null });
    assert.equal(r1.effective.model.name, "brain-1");
    assert.equal(r1.effective.model.effort, "high");
    assert.equal(r1.sources["model.name"], "orchestrator");
    assert.equal(r1.sources["model.effort"], "orchestrator");
    assert.notEqual(r1.hash, base.hash);

    // Primary unhealthy -> falls back to brain-2 with its effort
    const r2 = withMetaBacking(base, { agentCards, modelProblem: (m) => (m === "brain-1" ? "cooldown" : null) });
    assert.equal(r2.effective.model.name, "brain-2");
    assert.equal(r2.effective.model.effort, "low");

    // Sticky model while a turn runs keeps brain-1 despite transient health problem
    const rSticky = withMetaBacking(base, { agentCards, modelProblem: (m) => (m === "brain-1" ? "cooldown" : null), stickyModel: "brain-1" });
    assert.equal(rSticky.effective.model.name, "brain-1");
    assert.equal(rSticky.effective.model.effort, "high");

    // Explicit session model.name listed in card.efforts still inherits card.efforts[model] when model.effort is not pinned on session
    const pinnedModel = resolveSettings({ global: { model: { effort: "medium" } }, session: { model: { meta: "arch", name: "brain-2" } } });
    const r3 = withMetaBacking(pinnedModel, { agentCards });
    assert.equal(r3.effective.model.name, "brain-2");
    assert.equal(r3.effective.model.effort, "low");
    assert.equal(r3.sources["model.name"], "session");
    assert.equal(r3.sources["model.effort"], "orchestrator");
    assert.notEqual(r3.hash, pinnedModel.hash);
  });

  test("asksLess guards both setting and unsetting model.meta, and metaPatchProblem validates cards and running writers", () => {
    assert.equal(asksLess({ patch: { model: { meta: "orchestrator" } } }), true);
    assert.equal(asksLess({ unset: ["model.meta"] }), true, "unsetting model.meta may lift read-only orchestrator hold");
    assert.equal(asksLess({ patch: { model: { meta: null } } }), true, "clearing model.meta to null requires press");

    const cards = new Map([
      ["bughunter", { tag: "bughunter", name: "Bug Hunter", meta: true, may: "read" }],
      ["builder", { tag: "builder", name: "Builder", meta: false, may: "edit" }],
    ]);
    assert.equal(metaPatchProblem({ findCard: (t) => cards.get(t), patch: { "model.meta": "missing" } })?.status, 400);
    assert.equal(metaPatchProblem({ findCard: (t) => cards.get(t), patch: { "model.meta": "builder" } })?.status, 400);
    const conflict = metaPatchProblem({
      findCard: (t) => cards.get(t),
      runningWriters: () => [{ id: "sa_1", name: "Builder", tag: "builder" }],
      patch: { "model.meta": "bughunter" },
    });
    assert.equal(conflict?.status, 409);
    assert.equal(conflict?.runningWriters?.length, 1);
  });

  test("metaHeardIn + metaToSay emit on entry, stay silent when unchanged, emit on switch/exit, and re-emit after compaction", () => {
    const orch = metaContextText(SHIPPED_CARDS.orchestrator);
    const hunter = metaContextText(SHIPPED_CARDS.bughunter);
    assert.equal(metaToSay(orch, metaHeardIn([])), orch, "Turn 1 entry emits active block");
    const afterT1 = [{ role: "user", content: [{ type: "text", text: "hi" }, { type: "text", text: orch }] }];
    assert.equal(metaHeardIn(afterT1), orch);
    assert.equal(metaToSay(orch, metaHeardIn(afterT1)), "", "Turn 2 same orchestrator emits nothing (cache-safe)");
    assert.equal(metaToSay(hunter, metaHeardIn(afterT1)), hunter, "switching orchestrator emits new block");
    assert.equal(metaToSay("", metaHeardIn(afterT1)), META_GONE_TEXT, "exiting orchestrator emits cleared block");
    const afterExit = [...afterT1, { role: "user", content: [{ type: "text", text: "plain" }, { type: "text", text: META_GONE_TEXT }] }];
    assert.equal(metaHeardIn(afterExit), "gone");
    assert.equal(metaToSay("", metaHeardIn(afterExit)), "", "plain turn after exit emits nothing");
    const afterCompact = [{ role: "user", content: [{ type: "text", text: "Summary of earlier turns..." }] }];
    assert.equal(metaHeardIn(afterCompact), null, "compaction summary clears prior orchestrator block");
    assert.equal(metaToSay(orch, metaHeardIn(afterCompact)), orch, "post-compaction automatically re-emits active orchestrator");
  });

  test("workerModel follows 6-step precedence: chatCard > chatPool > metaCard > metaWorkers > card > list", () => {
    assert.deepEqual(workerModel({ chatCard: ["m-cc"], chatPool: ["m-cp"], metaCard: ["m-mc"], metaWorkers: ["m-mw"], card: ["m-c"] }), { from: "chat-card", models: ["m-cc"] });
    assert.deepEqual(workerModel({ chatPool: ["m-cp"], metaCard: ["m-mc"], metaWorkers: ["m-mw"], card: ["m-c"] }), { from: "chat-pool", models: ["m-cp"] });
    assert.deepEqual(workerModel({ metaCard: ["m-mc"], metaWorkers: ["m-mw"], card: ["m-c"] }), { from: "meta-card", models: ["m-mc"] });
    assert.deepEqual(workerModel({ metaWorkers: ["m-mw"], card: ["m-c"] }), { from: "meta-workers", models: ["m-mw"] });
    assert.deepEqual(workerModel({ card: ["m-c"] }), { from: "card", models: ["m-c"] });
    assert.deepEqual(workerModel({}), { from: "list", models: [] });
  });
});

describe("Orchestrator runtime end-to-end on Filament's native loop", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  let root = "";
  /** @type {(call: any) => any} */
  let brain = () => said("ok");
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-orch-loop-"));
    writeFileSync(join(root, "note.txt"), "hello\n");
    up = await fakeUpstream(async (call) => brain(call));
    shim = await startApp({
      memory: true,
      keep: true,
      overrides: { holdWriters: true },
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.memory.autopilot = { enabled: false };
        cfg.memory.capture = { turns: true, learn: false };
        cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
    await removeDirs(shim.dataDir, root);
  });

  /** @param {any} body */
  const createSession = (body) => shim.api("/api/sessions", { method: "POST", body: { cwd: root, preset: "plain", ...body } });
  /** @param {string} id @param {any} patch @param {string[]} [unset] */
  const patchSession = (id, patch, unset = []) => shim.api(`/api/sessions/${encodeURIComponent(id)}/settings`, { method: "PATCH", body: { patch, ...(unset.length ? { unset } : {}) } });
  /** @param {string} id @param {string} content */
  const runTurn = async (id, content) => {
    const r = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: false } });
    assert.equal(r.status, 200, await r.clone().text());
    const json = await r.json();
    return { text: textOf(json.content), rec: await shim.record(r.headers.get("x-filament-request-id")) };
  };

  test("validation rejects unknown or worker cards as model.meta on create and patch, and resolves pinned backing model", async () => {
    const bad1 = await createSession({ settings: { model: { meta: "no-such-orch" } } });
    assert.equal(bad1.status, 400);
    assert.match((await bad1.json()).error, /unknown orchestrator/i);

    const bad2 = await createSession({ settings: { model: { meta: "builder" } } });
    assert.equal(bad2.status, 400);
    assert.match((await bad2.json()).error, /worker agent, not an orchestrator/i);

    // Custom orchestrator with a pinned backing model + effort
    const mk = await shim.api("/api/agents", {
      method: "POST",
      body: {
        meta: true,
        tag: "architect",
        name: "Architect",
        goodFor: "Designs architecture",
        thinks: "Design carefully.",
        may: "edit",
        models: ["brain-arch"],
        efforts: { "brain-arch": "high" },
        toolsOff: ["web"],
        workers: {
          models: ["brain-wdef"],
          efforts: { "brain-wdef": "low" },
          byCard: { builder: [{ model: "brain-wcard", effort: "high" }], reviewer: [{ model: "", effort: "low" }] },
          ask: ["product"],
          parallelize: true,
        },
      },
    });
    assert.equal(mk.status, 200, await mk.clone().text());

    // Create chat with model.meta only (no explicit session model.name): resolves pinned backing model + effort
    const made = await createSession({ settings: { model: { meta: "architect" } } });
    assert.equal(made.status, 200, await made.clone().text());
    const created = await made.json();
    assert.equal(created.model, "brain-arch");

    // Explicit mid-chat backing switch wins while preserving model.meta
    const sw = await patchSession(created.id, { model: { name: "brain-b" } });
    assert.equal(sw.status, 200, await sw.clone().text());
    const s = await (await shim.api(`/api/sessions/${encodeURIComponent(created.id)}/settings`)).json();
    assert.equal(s.effective.model.meta, "architect");
    assert.equal(s.effective.model.name, "brain-b");
  });

  test("cache-safe persona lifecycle on native loop: Turn 1 injects once, Turn 2 silent, switch to Bug Hunter enforces read-only + clamps sub-agents, exit sends cleared block", async () => {
    const made = await createSession({ model: "agent/brain-a", settings: { model: { meta: "orchestrator" }, loop: { permissions: "auto" } } });
    assert.equal(made.status, 200, await made.clone().text());
    const { id } = await made.json();

    up.reset();
    brain = () => said("Plan ready.");
    await runTurn(id, "Turn 1");
    assert.equal(up.received.length, 1);
    // Turn 1 of an Orchestrator chat gets parallel-enabled wording in system prompt (no contradiction with orchestrator block)
    const sys1 = JSON.stringify(up.received[0].body.system);
    assert.equal(sys1.includes(`<filament-context kind="${META_BLOCK}">`), false, "orchestrator instructions never enter system prompt");
    assert.equal(sys1.includes("Parallelize tasks is off:"), false, "Turn 1 of Orchestrator chat omits Parallelize tasks is off block");
    const t1Texts = msgTexts(up.received[0].body.messages.at(-1));
    assert.ok(t1Texts.some((t) => t.startsWith(`<filament-context kind="${META_BLOCK}">`) && t.includes("Orchestrator orchestrator")), t1Texts.join("\n---\n"));

    // Turn 2: same orchestrator -> identical system prompt, no repeated orchestrator block
    await runTurn(id, "Turn 2");
    assert.equal(up.received.length, 2);
    assert.equal(JSON.stringify(up.received[1].body.system), sys1, "system prompt byte-identical across turns");
    const t2Texts = msgTexts(up.received[1].body.messages.at(-1));
    assert.equal(t2Texts.some((t) => t.includes(`<filament-context kind="${META_BLOCK}">`)), false, "Turn 2 does not re-emit unchanged orchestrator block");

    // Switch to Bug Hunter (read-only orchestrator): system prompt still byte-identical; writes refused; Builder sub-agent clamped to read-only (no worktree, no writer hold)
    const p1 = await patchSession(id, { model: { meta: "bughunter" } });
    assert.equal(p1.status, 200, await p1.clone().text());
    let bhStep = 0;
    let subStep = 0;
    /** @type {any[]} */
    const subCalls = [];
    /** @type {string[]} */
    const subToolResults = [];
    /** @type {any[]} */
    let bhResults = [];
    brain = (call) => {
      if (isSubCall(call)) {
        subCalls.push(call);
        subStep++;
        if (subStep === 1) return reply([toolUse("sw1", "write", { path: "sub-blocked.txt", content: "nope" })], "tool_use");
        const last = call.body.messages.at(-1);
        for (const b of Array.isArray(last?.content) ? last.content : []) {
          if (b?.type === "tool_result") subToolResults.push(String(b.content));
        }
        return said("Read-only inspection complete.");
      }
      bhStep++;
      if (bhStep === 1) {
        return reply([
          toolUse("w1", "write", { path: "blocked.txt", content: "nope" }),
          toolUse("s1", "agent", { subagent_type: "builder", description: "inspect note", prompt: "Read note.txt" }),
          toolUse("c1", "agent", { subagent_type: "builder", description: "fix note", prompt: "Fix note.txt", check: ["npm test"] }),
        ], "tool_use");
      }
      bhResults = call.body.messages.flatMap((/** @type {any} */ m) => (Array.isArray(m?.content) ? m.content : [])).filter((/** @type {any} */ b) => b?.type === "tool_result");
      return said("Findings reported.");
    };
    const beforeBh = up.received.length;
    const bhRes = await runTurn(id, "Hunt bugs");
    assert.ok(bhRes.text.includes("Findings reported."), bhRes.text);
    const bhCall1 = up.received[beforeBh];
    assert.equal(JSON.stringify(bhCall1.body.system), sys1, "switching orchestrator keeps native system prompt byte-identical");
    const bhTexts = msgTexts(bhCall1.body.messages.at(-1));
    assert.ok(bhTexts.some((t) => t.includes("Bug Hunter orchestrator") && t.includes("only reads")), bhTexts.join("\n---\n"));
    assert.equal(existsSync(join(root, "blocked.txt")), false, "Bug Hunter refused write tool despite chat permissions: auto");
    assert.equal(existsSync(join(root, "sub-blocked.txt")), false, "Builder sub-agent launched by Bug Hunter refused write too");
    assert.ok(subCalls.length >= 2, "sub-agent launched immediately without parallel-writers confirmation card");
    assert.ok(subToolResults.some((r) => /read-only/i.test(r)), `expected read-only refusal for sub-agent write, got: ${subToolResults.join("; ")}`);
    // (fails before: no — the turn's mode is read-only here already; the review of p8 had the launch read the orchestrator
    // too, `readOnlyNow`, for a turn whose mode is not) A check is refused for a worker held to reading: it keeps nothing
    // for the check to prove.
    const checked = bhResults.find((/** @type {any} */ b) => b.tool_use_id === "c1");
    assert.match(String(checked?.content), /check is for a sub-agent that edits files in its own worktree, and builder changes nothing/, JSON.stringify(bhResults));

    // Exit orchestrator -> system prompt still identical, cleared block emitted once, then silent
    const p2 = await patchSession(id, {}, ["model.meta"]);
    assert.equal(p2.status, 200, await p2.clone().text());
    brain = () => said("Plain reply.");
    const beforeExit = up.received.length;
    await runTurn(id, "Back to plain");
    const exitCall = up.received[beforeExit];
    assert.equal(JSON.stringify(exitCall.body.system), sys1, "exiting orchestrator keeps system prompt byte-identical");
    assert.ok(msgTexts(exitCall.body.messages.at(-1)).includes(META_GONE_TEXT), "cleared block sent on exit turn");

    await runTurn(id, "Plain turn 2");
    const plain2 = up.received[beforeExit + 1];
    assert.equal(msgTexts(plain2.body.messages.at(-1)).some((t) => t.includes(META_BLOCK)), false, "no orchestrator block after exit");
  });

  test("orchestrator toolsOff stays cache-safe via call-time refusal, workers.parallelize defaults on, /set model.meta validates & enforces 409, and mid-turn switches work after persona switch", async () => {
    const made = await createSession({ model: "agent/brain-a", settings: { model: { meta: "architect" }, loop: { permissions: "auto" }, plugins: { web: { search: true, fetch: true } } } });
    assert.equal(made.status, 200, await made.clone().text());
    const { id } = await made.json();

    // First verify toolsOff: ["web"] keeps tools byte-identical (cache-safe) while refusing calls to web_search at call time
    /** @type {string[]} */
    const refusedTools = [];
    let webStep = 0;
    up.reset();
    brain = (call) => {
      webStep++;
      if (webStep === 1) return reply([toolUse("ws1", "web_search", { query: "filament" })], "tool_use");
      const last = call.body.messages.at(-1);
      for (const b of Array.isArray(last?.content) ? last.content : []) {
        if (b?.type === "tool_result") refusedTools.push(String(b.content));
      }
      return said("Carried on without web.");
    };
    await runTurn(id, "Try web search");
    const toolsOnArch = JSON.stringify((up.received[0].body.tools || []).map((/** @type {any} */ t) => t.name));
    assert.ok(toolsOnArch.includes('"web_search"'), "toolsOff keeps tool array invariant for prompt cache");
    assert.ok(refusedTools.some((t) => /Architect goes without this tool/i.test(t)), `expected call-time refusal, got: ${refusedTools.join("; ")}`);

    // Also verify /set model.meta validates unknown/worker cards cleanly
    const badSet = await runTurn(id, "/set model.meta builder");
    assert.match(badSet.text, /worker agent, not an orchestrator/i);

    // Now verify workers.parallelize: true lets a writing builder start without a hold card, 409 blocks read-only switch,
    // and mid-turn persona + subsequent backing model switches both behave cleanly.
    const gate = { release: () => {} };
    const subStarted = new Promise((r) => {
      let mainCalls = 0;
      brain = async (call) => {
        if (isSubCall(call)) {
          r(call);
          await new Promise((res) => { gate.release = () => res(undefined); });
          return said("Sub finished.");
        }
        mainCalls++;
        if (mainCalls === 1) {
          return reply([toolUse("b1", "agent", { subagent_type: "builder", description: "do work", prompt: "Work in background", run_in_background: true })], "tool_use");
        }
        return said("Main done.");
      };
    });
    up.reset();
    const turnPromise = runTurn(id, "Launch a background builder");
    const subCall = /** @type {any} */ (await subStarted);
    // Architect's workers.byCard.builder pinned builder to brain-wcard!
    assert.equal(subCall.body.model, "brain-wcard", "builder used architect workers.byCard model");

    // While the writing builder is running, switching to read-only bughunter is refused with 409!
    const blocked = await patchSession(id, { model: { meta: "bughunter" } });
    assert.equal(blocked.status, 409, await blocked.clone().text());
    const errBody = await blocked.json();
    assert.match(errBody.error, /cannot switch to read-only orchestrator Bug Hunter while writing worker/i);

    // Mid-turn persona switch with unchanged backing model produces no spurious mid-turn switch card
    const metaSw = await patchSession(id, { model: { meta: "orchestrator" } });
    assert.equal(metaSw.status, 200, await metaSw.clone().text());
    const sw1 = (await (await shim.api(`/api/sessions/${encodeURIComponent(id)}/switch`)).json()).switch;
    assert.equal(sw1?.pending ?? null, null, "pure mid-turn persona switch with unchanged backing produces no switch card");

    // A subsequent mid-turn backing model switch AFTER the persona switch STILL works!
    const backSw = await patchSession(id, { model: { name: "agent/brain-b" } });
    assert.equal(backSw.status, 200, await backSw.clone().text());
    const sw2 = (await (await shim.api(`/api/sessions/${encodeURIComponent(id)}/switch`)).json()).switch;
    assert.ok(sw2?.pending && sw2.pending.kind === "model", `expected mid-turn backing model switch after persona switch, got ${JSON.stringify(sw2)}`);

    // Release sub-agent and let turn finish
    gate.release();
    const done = await turnPromise;
    assert.ok(done.text.includes("Main done."), done.text);

    // Now that no writing workers run, switching to read-only bughunter succeeds, AND read-only Bug Hunter refuses
    // apply_changes / mark_applied / follow-up on the earlier writing builder!
    const okBh = await patchSession(id, { model: { meta: "bughunter" } });
    assert.equal(okBh.status, 200, await okBh.clone().text());
    const subsRes = await (await shim.api(`/api/sessions/${encodeURIComponent(id)}/subagents`)).json();
    const builderId = subsRes.subagents?.[0]?.id;
    assert.ok(builderId, "earlier builder sub-agent recorded");
    /** @type {string[]} */
    const roRefusals = [];
    let roStep = 0;
    brain = (call) => {
      roStep++;
      if (roStep === 1) {
        return reply([
          toolUse("ap1", "agent", { agent_id: builderId, apply_changes: true, description: "try apply" }),
          toolUse("mk1", "agent", { agent_id: builderId, mark_applied: true, description: "try mark" }),
          toolUse("fu1", "agent", { agent_id: builderId, prompt: "edit more", description: "try follow up" }),
        ], "tool_use");
      }
      const last = call.body.messages.at(-1);
      for (const b of Array.isArray(last?.content) ? last.content : []) {
        if (b?.type === "tool_result") roRefusals.push(String(b.content));
      }
      return said("Read-only holds.");
    };
    await runTurn(id, "Try touching earlier builder");
    assert.equal(roRefusals.length, 3, roRefusals.join(" | "));
    assert.match(roRefusals[0], /read-only/i);
    assert.match(roRefusals[1], /read-only/i);
    assert.match(roRefusals[2], /read-only/i);
  });

  test("live 6-step worker-model precedence and workers.ask: meta.byCard (including live backing ''), meta.workers, chat session pool override, chat byCard override", async () => {
    // Create a custom read-only worker (`auditor`) with its own card model so we verify meta.workers beats card.models
    // and workers.ask allows asking it without touching chat-level subagents.ask.
    const mkAuditor = await shim.api("/api/agents", {
      method: "POST",
      body: { tag: "auditor", name: "Auditor", goodFor: "Audits code", thinks: "Read and report.", may: "read", models: ["brain-cardown"] },
    });
    assert.equal(mkAuditor.status, 200, await mkAuditor.clone().text());
    const mk = await shim.api("/api/agents", {
      method: "POST",
      body: {
        meta: true,
        tag: "prec-orch",
        name: "Prec Orch",
        goodFor: "Tests precedence",
        thinks: "Delegate.",
        may: "edit",
        models: ["brain-main1"],
        workers: {
          models: ["brain-mdef"],
          efforts: {},
          byCard: {
            builder: [{ model: "brain-mcard" }],
            reviewer: [{ model: "" }],
          },
          ask: ["auditor"],
          parallelize: true,
        },
      },
    });
    assert.equal(mk.status, 200, await mk.clone().text());

    const made = await createSession({ settings: { model: { meta: "prec-orch" }, loop: { permissions: "auto" } } });
    assert.equal(made.status, 200, await made.clone().text());
    const { id } = await made.json();

    /** @type {string[]} */
    const subModels = [];
    /** @type {string[]} */
    const toolResults = [];
    /** @param {any} input */
    const runOneLaunch = async (input) => {
      subModels.length = 0;
      toolResults.length = 0;
      let mainStep = 0;
      brain = (call) => {
        if (isSubCall(call)) {
          subModels.push(String(call.body.model));
          return said("Sub done.");
        }
        mainStep++;
        if (mainStep === 1) return reply([toolUse("l1", "agent", input)], "tool_use");
        const last = call.body.messages.at(-1);
        for (const b of Array.isArray(last?.content) ? last.content : []) {
          if (b?.type === "tool_result") toolResults.push(`${b.is_error ? "ERR:" : ""}${String(b.content)}`);
        }
        return said("Done.");
      };
      await runTurn(id, `Launch ${JSON.stringify(input)}`);
      assert.ok(subModels.length > 0, `launch ${JSON.stringify(input)} produced no sub-agent call; tool results: ${toolResults.join(" | ")}`);
      return subModels[0];
    };

    // 1. meta.workers.byCard concrete model (builder -> brain-mcard)
    assert.equal(await runOneLaunch({ subagent_type: "builder", description: "b", prompt: "go" }), "brain-mcard");
    // 2. meta.workers.byCard "" (Same as backing model -> brain-main1)
    assert.equal(await runOneLaunch({ subagent_type: "reviewer", description: "r", prompt: "go" }), "brain-main1");
    // 3. Switch backing model mid-chat -> reviewer ("") follows live backing model brain-main2!
    await patchSession(id, { model: { name: "agent/brain-main2" } });
    assert.equal(await runOneLaunch({ subagent_type: "reviewer", description: "r2", prompt: "go" }), "brain-main2");
    // 4. meta.workers.models beats card.models (auditor is in workers.ask via saved_agent, card has brain-cardown, orchestrator default has brain-mdef)
    assert.equal(await runOneLaunch({ saved_agent: "auditor", description: "a", prompt: "go" }), "brain-mdef");
    // 5. Chat-level all-workers override (`subagents.pool` at session layer) beats meta.workers.byCard and meta.workers.models!
    await patchSession(id, { subagents: { pool: [{ model: "brain-chatpool" }] } });
    assert.equal(await runOneLaunch({ subagent_type: "builder", description: "b2", prompt: "go" }), "brain-chatpool");
    assert.equal(await runOneLaunch({ saved_agent: "auditor", description: "a2", prompt: "go" }), "brain-chatpool");
    // 6. Chat-level per-card override (`subagents.byCard`) beats chat-level `subagents.pool`!
    await patchSession(id, { subagents: { byCard: { builder: [{ model: "brain-chatcard" }] } } });
    assert.equal(await runOneLaunch({ subagent_type: "builder", description: "b3", prompt: "go" }), "brain-chatcard");
    assert.equal(await runOneLaunch({ saved_agent: "auditor", description: "a3", prompt: "go" }), "brain-chatpool");
  });
});

describe("Orchestrator runtime end-to-end on ACP coding agent", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  let root = "";
  let projDir = "";
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-orch-acp-"));
    projDir = join(root, "project");
    mkdirSync(projDir);
    const command = programNamed(root, "claude-agent-acp");
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [{
          id: "cc",
          name: "cc",
          type: "acp",
          acp: {
            command,
            args: [],
            modelSelection: "session",
            env: {
              FAKE_ACP_LOG: join(root, "cc-prompts.jsonl"),
              FAKE_ACP_CALLS: join(root, "cc-calls.jsonl"),
              FAKE_ACP_CLAUDE: "1",
              FAKE_ACP_CLAUDE_VERSION: "0.114.0",
              FAKE_ACP_SESSION_CAPS: "resume,close",
              FAKE_ACP_CONFIG: "1",
            },
            cwdDefault: projDir,
            permissions: "allow-all",
            hints: false,
          },
        }];
        cfg.routes = [{ match: "cc/*", upstream: "cc", upstreamModel: "{1}", enabled: true }];
        cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await removeDirs(root);
  });

  const sent = () => lines(join(root, "cc-prompts.jsonl"));
  const calls = () => lines(join(root, "cc-calls.jsonl"));
  /** @param {string} id @param {string} content */
  const turn = async (id, content) => {
    const r = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: false } });
    assert.equal(r.status, 200, await r.clone().text());
    return await r.json();
  };

  test("ROLE_BLOCK delivers orchestrator on Turn 1, stays silent on Turn 2, updates on switch, sends META_GONE_WORDS on exit — all in one live ACP session", async () => {
    // Create a second editing orchestrator so we test both an in-session switch (no mode change -> prompt update)
    // and a read-only switch (Bug Hunter -> session stays on sid with updated systemPrompt or prompt update).
    const mk = await shim.api("/api/agents", {
      method: "POST",
      body: { meta: true, tag: "alt-lead", name: "Alt Lead", goodFor: "Alternative lead", thinks: "Lead differently.", may: "edit", models: [], workers: { models: [], efforts: {}, byCard: {}, ask: null, parallelize: false } },
    });
    assert.equal(mk.status, 200, await mk.clone().text());

    const made = await shim.api("/api/sessions", { method: "POST", body: { cwd: projDir, model: "cc/sonnet", preset: "plain", settings: { model: { meta: "orchestrator" } } } });
    assert.equal(made.status, 200, await made.clone().text());
    const { id } = await made.json();

    // Turn 1: Orchestrator standing block arrives via systemPrompt channel on session/new
    await turn(id, "Hello Turn 1");
    const p1 = sent();
    const opened = calls().find((c) => c.method === "session/new");
    assert.equal(p1.length, 1);
    const sid = p1[0].sessionId;
    const t1Context = `${opened?.system || ""}\n${p1[0].prompt}`;
    assert.ok(t1Context.includes(`<filament-context kind="${META_BLOCK}">`) && t1Context.includes("Orchestrator orchestrator"), t1Context);

    // Turn 2: same orchestrator -> same ACP session, no duplicate orchestrator block
    await turn(id, "Hello Turn 2");
    const p2 = sent();
    assert.equal(p2.length, 2);
    assert.equal(p2[1].sessionId, sid, "same ACP session kept alive");
    assert.equal(p2[1].prompt.includes(`<filament-context kind="${META_BLOCK}">`), false, "standing orchestrator block not repeated");

    // Turn 3: switch to another editing orchestrator (alt-lead) -> same ACP session, no reopen, prompt carries updated ROLE_BLOCK
    const sw1 = await shim.api(`/api/sessions/${encodeURIComponent(id)}/settings`, { method: "PATCH", body: { patch: { model: { meta: "alt-lead" } } } });
    assert.equal(sw1.status, 200, await sw1.clone().text());
    const callsBeforeSw1 = calls().length;
    await turn(id, "Alt Turn 3");
    const p3 = sent();
    assert.equal(p3.length, 3);
    assert.equal(p3[2].sessionId, sid, "ACP session stays alive across orchestrator switch");
    assert.equal(calls().length, callsBeforeSw1, "no session reopen on same-mode orchestrator switch");
    assert.ok(p3[2].prompt.includes("Alt Lead orchestrator") && p3[2].prompt.includes("Lead differently."), p3[2].prompt);

    // Turn 4: exit orchestrator -> same ACP session, META_GONE_WORDS arrives in prompt
    const ex = await shim.api(`/api/sessions/${encodeURIComponent(id)}/settings`, { method: "PATCH", body: { unset: ["model.meta"] } });
    assert.equal(ex.status, 200, await ex.clone().text());
    await turn(id, "Plain Turn 4");
    const p4 = sent();
    assert.equal(p4.length, 4);
    assert.equal(p4[3].sessionId, sid, "ACP session stays alive when exiting orchestrator");
    assert.ok(p4[3].prompt.includes(META_GONE_WORDS), p4[3].prompt);

    // Turn 5: switch to read-only Bug Hunter -> same sessionId, Bug Hunter context arrives (via session/resume systemPrompt or prompt update)
    const swBh = await shim.api(`/api/sessions/${encodeURIComponent(id)}/settings`, { method: "PATCH", body: { patch: { model: { meta: "bughunter" } } } });
    assert.equal(swBh.status, 200, await swBh.clone().text());
    const callsBeforeBh = calls().length;
    await turn(id, "Hunt Turn 5");
    const p5 = sent();
    assert.equal(p5.length, 5);
    assert.equal(p5[4].sessionId, sid, "ACP sessionId preserved on read-only orchestrator switch");
    const bhNewCalls = calls().slice(callsBeforeBh);
    const bhContext = `${bhNewCalls.map((c) => c.system || "").join("\n")}\n${p5[4].prompt}`;
    assert.ok(bhContext.includes("Bug Hunter orchestrator") && bhContext.includes("only reads"), bhContext);
  });

  // (fails before: yes — the review of 12-07: the hook before a call refused every mcp__ tool but Filament's and the
  // servers the agent's own config routed through the door, so a server Claude Code loads itself, or a coding agent's
  // built-in one, was refused as the chat's)
  test("an orchestrator that goes without MCP refuses the chat's servers before a call, never the agent's own", async () => {
    const mk = await shim.api("/api/agents", { method: "POST", body: { meta: true, tag: "quiet-acp", name: "Quiet", goodFor: "leads with no MCP", thinks: "Lead.", may: "edit", toolsOff: ["mcp"] } });
    assert.equal(mk.status, 200, await mk.clone().text());
    const files = { name: "files", command: process.execPath, args: [join(import.meta.dirname, "fixtures", "mcp-server.mjs")] };
    const made = await shim.api("/api/sessions", { method: "POST", body: { cwd: projDir, model: "cc/sonnet", preset: "plain", settings: { model: { meta: "quiet-acp" }, plugins: { mcp: [files] } } } });
    assert.equal(made.status, 200, await made.clone().text());
    const { id } = await made.json();
    const before = calls().filter((c) => c.method === "hook").length;
    await turn(id, "~hooked mcp__ide__getDiagnostics");
    await turn(id, "~hooked mcp__files__echo");
    const pre = calls().filter((c) => c.method === "hook").slice(before).filter((h) => h.event === "PreToolUse");
    assert.equal(pre.length, 2, JSON.stringify(pre));
    assert.ok(!/Not run: Quiet/.test(String(pre[0].answer)), `the agent's own server's call runs: ${pre[0].answer}`);
    assert.match(String(pre[1].answer), /Not run: Quiet goes without this tool; the developer switched it off on its card\. Carry on without it\./, "the chat's server's call is refused in its words");
    // (fails before: yes — the review of 12-07: a chat server named as the agent's upstream took the agent's own tools,
    // which Filament names by its upstream, for its own; the door refuses that server's calls itself)
    const twin = await shim.api("/api/sessions", { method: "POST", body: { cwd: projDir, model: "cc/sonnet", preset: "plain", settings: { model: { meta: "quiet-acp" }, plugins: { mcp: [{ ...files, name: "cc" }] } } } });
    assert.equal(twin.status, 200, await twin.clone().text());
    const at = calls().filter((c) => c.method === "hook").length;
    await turn((await twin.json()).id, "~hooked mcp__cc__Read");
    const own = calls().filter((c) => c.method === "hook").slice(at).find((h) => h.event === "PreToolUse");
    assert.ok(own && !/Not run: Quiet/.test(String(own.answer)), `the agent's own tool runs: ${own?.answer}`);
  });
});
