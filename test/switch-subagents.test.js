// @ts-check
// Agents a turn starts after it took another model run on it (the owner's of 12-05: "i should be able to switch models
// and efforts in a running turn"): the loop hands its sub-agent door, its team's calls and its graph what it runs on
// now (turn.js `runsNow`), read at each launch, where they took the model and thinking it began on. One running already
// keeps its own. Through the app: a sub-agent the agent launches after the switch runs on the new model, and so does a
// worker a team's lead launches. The graph's runner: a task started while the turn runs on another model starts on it.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createGraphRunner } from "../src/app/agent/graph-runner.js";
import { PROMPT } from "../src/app/agent/prompt.js";
import { startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";

const CHILD = "You are a sub-agent run by Filament";

// (fails before: yes — the graph's runner started every task on the model the turn began on)
test("the graph's runner: a task started while the turn runs on another model starts on it, its thinking with it; a turn that never moves starts its tasks on its own", () => {
  /** @type {Map<string, any>} */
  const chains = new Map([["c1", { id: "c1", meta: {} }], ["c2", { id: "c2", meta: {} }]]);
  /** @type {any[]} */
  const launches = [];
  const registry = {
    launch: (/** @type {any} */ spec) => (launches.push(spec), { ok: true, id: `sa-${launches.length}`, done: new Promise(() => {}) }),
    resumeTask: () => ({ ok: false, error: "no" }),
    slots: () => 4,
    tell: () => {},
    stop: () => ({ ok: true }),
    resumable: () => null,
    checkProblem: () => null,
    guard: () => {},
  };
  const archive = {
    /** @param {string} id @param {readonly string[]} keys */
    metaOf: (id, keys) => {
      const c = chains.get(id);
      return c ? Object.fromEntries(keys.filter((k) => c.meta?.[k] !== undefined).map((k) => [k, c.meta[k]])) : null;
    },
    mergeMeta: (/** @type {string} */ id, /** @type {any} */ patch) => {
      const c = chains.get(id);
      c.meta = structuredClone({ ...c.meta, ...patch });
      return c.meta;
    },
    openGraphs: () => [],
  };
  let t = 1000;
  const runner = createGraphRunner({ archive, registry: /** @type {any} */ (registry), events: { publish: () => {} }, crew: () => "agent", log: () => {}, now: () => t++ });
  /** @param {string} id */
  const task = (id) => ({ id, name: `Map ${id}`, by: "explorer", goal: `Know ${id}`, steps: [`Read ${id}`], acceptance: `${id} is known` });
  /** @type {{ model: string, thinking: any }} */
  let now = { model: "m-old", thinking: { type: "enabled", budget_tokens: 2048 } };
  assert.ok(runner.apply("c1", { action: "add", goal: "Ship", tasks: [task("t1")] }, { crew: "agent" }).ok);
  runner.attach("c1", { runId: "turn-1", cwd: "/p", mode: null, model: "m-old", thinking: { type: "enabled", budget_tokens: 2048 }, runsNow: () => now, team: null });
  now = { model: "m-new", thinking: null };
  assert.ok(runner.apply("c1", { action: "add", tasks: [task("t2")] }, { crew: "agent" }).ok);
  assert.deepEqual(launches.map((s) => [s.task?.id, s.parentModel, s.thinking]), [["t1", "m-old", { type: "enabled", budget_tokens: 2048 }], ["t2", "m-new", null]]);
  // (fails before: no — a guard: one that hands no `runsNow` (a coding agent's lead) starts on what it began on)
  assert.ok(runner.apply("c2", { action: "add", goal: "Ship", tasks: [task("t1")] }, { crew: "agent" }).ok);
  runner.attach("c2", { runId: "turn-2", cwd: "/p", mode: null, model: "m-own", thinking: null, team: null });
  assert.deepEqual(launches.slice(2).map((s) => [s.task?.id, s.parentModel]), [["t1", "m-own"]]);
});

describe("through the app: a sub-agent the agent launches after it took another model", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  let root = "";
  /** @type {(call: any) => any} */
  let brain = () => undefined;
  before(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "filament-switch-subagents-")));
    writeFileSync(join(root, "small.txt"), "a small file\n");
    up = await fakeUpstream(async (call) => brain(call));
    shim = await startApp({
      memory: true,
      configure: (cfg) => {
        cfg.upstreams = [
          { id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true, pricing: { "brain-model": { input: 1, output: 1, contextTokens: 200000 } } },
          { id: "n", name: "n", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true, pricing: { "other-model": { input: 1, output: 1, contextTokens: 200000 } } },
        ];
        cfg.routes = [
          { match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true },
          { match: "other-*", upstream: "n", upstreamModel: "{model}", enabled: true },
        ];
        cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "edit", roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
    rmSync(root, { recursive: true, force: true });
  });

  /** A request's newest message's text, its tool results' among it. @param {any} body */
  const lastOf = (body) => JSON.stringify(body?.messages?.at(-1)?.content ?? "");
  const done = (/** @type {string} */ model, /** @type {string} */ text) => anthropicReply(text, { model, usage: { input_tokens: 30, output_tokens: 7 } });
  const calls = (/** @type {string} */ model, /** @type {any[]} */ blocks) => anthropicReply("", { model, stop: "tool_use", blocks, usage: { input_tokens: 30, output_tokens: 7 } });

  // (fails before: yes — the sub-agent door launched on the model the turn began on: its rounds went to brain-model)
  test("it runs on the new model; the round that launched it went there too", async () => {
    const made = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "agent/brain-model", preset: "plain" } });
    assert.equal(made.status, 200, await made.clone().text());
    const at = `/api/sessions/${encodeURIComponent(String((await made.json()).id))}`;
    let main = 0;
    brain = async (call) => {
      if (call.kind !== "anthropic") return undefined;
      const b = call.body;
      if (!(b.tools || []).length) return done(b.model, "A title");
      if (JSON.stringify(b.system ?? "").includes(CHILD)) return done(b.model, "SUB REPORT");
      main++;
      if (main === 1) {
        const set = await shim.api(`${at}/settings`, { method: "PATCH", body: { patch: { model: { name: "other-model" } } } });
        assert.equal(set.status, 200, await set.clone().text());
        const pending = (await (await shim.api(`${at}/switch`)).json()).switch?.pending;
        const answer = await shim.api(`${at}/switch`, { method: "POST", body: { when: "step", id: pending?.id } });
        assert.equal(answer.status, 200, await answer.clone().text());
        return calls(b.model, [{ type: "tool_use", id: "r1", name: "read", input: { path: "small.txt" } }]);
      }
      if (!lastOf(b).includes("SUB REPORT")) return calls(b.model, [{ type: "tool_use", id: "ag-1", name: "agent", input: { run_in_background: false, description: "Look", prompt: "Say what small.txt holds.", subagent_type: "reviewer" } }]);
      return done(b.model, "MAIN DONE");
    };
    up.reset();
    const r = await shim.api(`${at}/turns`, { method: "POST", body: { content: "read small.txt, then have a sub-agent look", stream: false } });
    assert.equal(r.status, 200, await r.clone().text());
    assert.match(await r.text(), /MAIN DONE/);
    const rounds = up.received.filter((c) => c.kind === "anthropic" && (c.body.tools || []).length);
    const of = (/** @type {boolean} */ child) => rounds.filter((c) => JSON.stringify(c.body.system ?? "").includes(CHILD) === child).map((c) => c.body.model);
    assert.deepEqual(of(false), ["brain-model", "other-model", "other-model"], "the main agent's rounds: the switch taken at the second");
    assert.deepEqual(of(true), ["other-model"], "the sub-agent launched after it runs on the new model");
  });

  // (fails before: yes — the turn's graph started its tasks on the model the turn began on)
  test("a task its graph starts after it runs on the new model", async () => {
    const made = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "agent/brain-model", preset: "plain" } });
    assert.equal(made.status, 200, await made.clone().text());
    const at = `/api/sessions/${encodeURIComponent(String((await made.json()).id))}`;
    let main = 0;
    let added = false;
    brain = async (call) => {
      if (call.kind !== "anthropic") return undefined;
      const b = call.body;
      if (!(b.tools || []).length) return done(b.model, "A title");
      if (JSON.stringify(b.system ?? "").includes(CHILD)) return done(b.model, "TASK REPORT");
      main++;
      if (main === 1) {
        const set = await shim.api(`${at}/settings`, { method: "PATCH", body: { patch: { model: { name: "other-model" } } } });
        assert.equal(set.status, 200, await set.clone().text());
        const pending = (await (await shim.api(`${at}/switch`)).json()).switch?.pending;
        const answer = await shim.api(`${at}/switch`, { method: "POST", body: { when: "step", id: pending?.id } });
        assert.equal(answer.status, 200, await answer.clone().text());
        return calls(b.model, [{ type: "tool_use", id: "r1", name: "read", input: { path: "small.txt" } }]);
      }
      if (!added) {
        added = true;
        return calls(b.model, [{ type: "tool_use", id: "tk-1", name: "tasks", input: { action: "add", goal: "Know small.txt", tasks: [{ id: "t1", name: "Read it", by: "explorer", goal: "Know what small.txt holds", steps: ["Read small.txt"], acceptance: "its words are said" }] } }]);
      }
      return done(b.model, "MAIN DONE");
    };
    up.reset();
    const r = await shim.api(`${at}/turns`, { method: "POST", body: { content: "read small.txt, then plan a look at it", stream: false } });
    assert.equal(r.status, 200, await r.clone().text());
    await r.text();
    const task = up.received.filter((c) => c.kind === "anthropic" && (c.body.tools || []).length && JSON.stringify(c.body.system ?? "").includes(CHILD)).map((c) => c.body.model);
    assert.ok(task.length > 0 && task.every((m) => m === "other-model"), `the task's sub-agent runs on the new model: ${task}`);
  });
});

describe("through the app: a worker a team's lead launches after it took another model", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  let repo = "";
  /** @type {(call: any) => any} */
  let brain = () => undefined;
  before(async () => {
    repo = realpathSync(mkdtempSync(join(tmpdir(), "filament-switch-workers-")));
    const git = (/** @type {string[]} */ ...args) => execFileSync("git", args, { cwd: repo, env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
    git("init", "-q");
    git("config", "core.autocrlf", "false");
    writeFileSync(join(repo, "a.txt"), "one\n");
    git("add", "-A");
    git("commit", "-qm", "init");
    up = await fakeUpstream(async (call) => brain(call));
    shim = await startApp({
      memory: true,
      configure: (cfg) => {
        cfg.upstreams = [
          { id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true, pricing: { "m-1": { input: 1, output: 1, contextTokens: 200000 } } },
          { id: "n", name: "n", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true, pricing: { "n-1": { input: 1, output: 1, contextTokens: 200000 } } },
        ];
        cfg.routes = [
          { match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true },
          { match: "n-*", upstream: "n", upstreamModel: "{model}", enabled: true },
        ];
        cfg.agentLoop = { enabled: true, permissions: "edit", roots: [repo], readerModel: "" };
        cfg.memory.autopilot = { enabled: false };
      },
    });
  });
  after(async () => {
    await shim?.stop();
    await up?.close();
    rmSync(repo, { recursive: true, force: true });
  });

  // (fails before: yes — the team's calls launched each worker on the model the lead's turn began on)
  test("it runs on the new model", async () => {
    const made = await shim.api("/api/sessions", { method: "POST", body: { cwd: repo, model: "m-1", preset: "plain" } });
    assert.equal(made.status, 200, await made.clone().text());
    const at = `/api/sessions/${encodeURIComponent(String((await made.json()).id))}`;
    const led = await shim.api(`${at}/settings`, { method: "PATCH", body: { patch: { engine: { mode: "team", team: "builders" } } } });
    assert.equal(led.status, 200, await led.clone().text());
    let lead = 0;
    brain = async (call) => {
      if (call.kind !== "anthropic") return undefined;
      const b = call.body;
      const system = JSON.stringify(b.system ?? "");
      const now = JSON.stringify(b.messages ?? []);
      const say = (/** @type {string} */ text) => anthropicReply(text, { model: b.model, usage: { input_tokens: 5, output_tokens: 3 } });
      const use = (/** @type {string} */ id, /** @type {string} */ name, /** @type {any} */ input) => anthropicReply("", { model: b.model, stop: "tool_use", blocks: [{ type: "tool_use", id, name, input }], usage: { input_tokens: 5, output_tokens: 3 } });
      if (system.includes(String(PROMPT.workerRole))) return say("BUILT: a.txt reads one.");
      if (!system.includes(String(PROMPT.leadRole))) return say("A title");
      lead++;
      if (lead === 1) {
        const set = await shim.api(`${at}/settings`, { method: "PATCH", body: { patch: { model: { name: "n-1" } } } });
        assert.equal(set.status, 200, await set.clone().text());
        const pending = (await (await shim.api(`${at}/switch`)).json()).switch?.pending;
        const answer = await shim.api(`${at}/switch`, { method: "POST", body: { when: "step", id: pending?.id } });
        assert.equal(answer.status, 200, await answer.clone().text());
        return use("toolu_read", "read", { path: "a.txt" });
      }
      if (/\[Filament: your builder sa_[0-9a-f]{8}/.test(now)) return say("LEAD SAW THE BUILDER");
      if (/Launched builder sa_/.test(now)) return use("toolu_wait", "wait", { seconds: 60 });
      return use("toolu_build", "agent", { role: "builder", description: "Read a", goal: "know what a.txt holds", steps: ["Read a.txt"], acceptance: "a.txt is read" });
    };
    up.reset();
    const r = await shim.api(`${at}/turns`, { method: "POST", body: { content: "TURN: build it", stream: false } });
    assert.equal(r.status, 200, await r.clone().text());
    assert.match(await r.text(), /LEAD SAW THE BUILDER/);
    const rounds = up.received.filter((c) => c.kind === "anthropic" && (c.body.tools || []).length);
    const of = (/** @type {string} */ role) => rounds.filter((c) => JSON.stringify(c.body.system ?? "").includes(role)).map((c) => c.body.model);
    assert.deepEqual([...new Set(of(String(PROMPT.leadRole)))], ["m-1", "n-1"], "the lead's rounds: the switch taken at its second");
    assert.ok(of(String(PROMPT.workerRole)).length > 0 && of(String(PROMPT.workerRole)).every((m) => m === "n-1"), `the builder it launched after runs on the new model: ${of(String(PROMPT.workerRole))}`);
  });
});
