// @ts-check
// An orchestrator's own terms for its workers (services/agent-cards.js `CardWorkers`): `oneWriter`, one sub-agent that
// changes files at a time with no card asking, the next started by itself once the one before it is done; and `only`,
// those its card names and nobody else — no Builder or Reviewer it does not name, none the person's words name, no
// follow-up of another's, no thread. The person's own launches keep to neither, and the chat's own Parallelize tasks
// switch decides over the first.
// (fails before: yes — an orchestrator's workers started side by side or each on a card, and Builder and Reviewer were
// always its to launch)
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { removeDirs, until } from "./helpers/wait.js";
import { startApp } from "./helpers/app.js";
import { createLaunchTurn } from "../src/app/agent-launch.js";
import { createSubagentRegistry } from "../src/app/agent/subagents.js";
import { launchKinds, launchesNow, workerFor } from "../src/app/agent/tools.js";
import { cardWriters, onlyWorkers } from "../src/core/meta-words.js";
import { createAgentCardStore } from "../src/services/agent-cards.js";
import { cardState } from "../src/ui/harness/conversation/agent-card.js";
import { waitLine } from "../src/ui/harness/lib/agent-words.js";
import { sideRow, tileWords } from "../src/ui/harness/lib/side.js";

const LEAD = { tag: "lead", name: "Lead", goodFor: "leads the work", thinks: "You lead.", meta: true, may: "edit" };
const MAKER = { tag: "maker", name: "Maker", goodFor: "makes it", thinks: "You make it.", may: "edit" };

/**
 * A chat led by an orchestrator on these worker terms: each sub-agent runs until `end` is called with its id. `cwd` and
 * `workspace`: its folder, and where its sub-agents edit; `limit`: how many run at once on their model; `threads`: what
 * was kept of its sub-agents before a restart.
 * @param {any} workers @param {{ parallelize?: boolean | null, cwd?: string, workspace?: string, limit?: number | null, threads?: Map<string, any> }} [o]
 */
function led(workers, { parallelize = null, cwd = tmpdir(), workspace = "folder", limit = null, threads = new Map() } = {}) {
  const store = createAgentCardStore({ dataDir: null });
  store.create(MAKER);
  store.create({ ...LEAD, workers });
  /** `gone`: why its model leads nowhere now. */
  const chat = { parallelize, gone: /** @type {string | null} */ (null) };
  let n = 0;
  /** @type {Map<string, () => void>} */
  const working = new Map();
  /** What each run was sent, and where it works. @type {{ id: string, text: string, cwd: string }[]} */
  const sent = [];
  /** @type {ReturnType<typeof createSubagentRegistry>} */
  const registry = createSubagentRegistry({
    config: () => ({ agentLoop: { subagents: { slots: limit ? [{ upstream: "u", model: "m-sub", n: limit }] : [] } } }),
    log: () => {},
    events: { publish: () => {} },
    runs: null,
    context: {
      card: (tag) => store.find(tag),
      cards: () => store.list(),
      settings: () => ({ subagents: { pool: [{ model: "m-sub" }], parallelize: chat.parallelize, workspace }, loop: { permissions: "edit" }, model: { meta: "lead" } }),
      modelFacts: (name) => ({ problem: chat.gone, limit: null, at: { upstream: "u", model: name } }),
      modelGone: () => chat.gone,
      session: () => ({ cwd, model: "coder-1", projectId: "p1" }),
      view: async () => ({ text: "", turns: 0 }),
      brief: async () => null,
      changes: async (_chain, source) => ({ source: /** @type {any} */ (source), text: "+the new line", files: 1, shown: 1, turn: null, note: null }),
      modelProblem: () => null,
      agentOf: () => null,
      mark: (_chain, m) => ({ ...m, afterTurn: 1 }),
      holdsWriters: () => false,
      saveThread: (_chain, thread) => void threads.set(thread.id, structuredClone(thread)),
      loadThreads: () => [...threads.values()].map((t) => structuredClone(t)),
    },
    call: async ({ body, headers = {} }) => {
      const id = headers["x-filament-subagent"];
      const runId = `run-${++n}`;
      sent.push({ id, text: JSON.stringify(body.messages), cwd: registry.hostOf(id)?.workdir || cwd });
      registry.attach(id, runId);
      await new Promise((resolve) => working.set(id, () => resolve(null)));
      working.delete(id);
      registry.finish(id, { status: "done", error: null, report: "Done.", convo: [...body.messages, { role: "assistant", content: [{ type: "text", text: "Done." }] }], rounds: 1, toolCalls: 0, tokensIn: 100, tokensOut: 10, spentUsd: 0.01, roundIds: [runId] });
      return { ok: true, status: 200, json: { content: [{ type: "text", text: "Done." }], usage: { input_tokens: 10, output_tokens: 5 } }, id: runId, upstream: "m", retryAfter: null, shouldRetry: null };
    },
  });
  const door = registry.openTurn({ chainId: "c1", runId: "turn-1", cwd, mode: null, model: "coder-1", thinking: null, fork: null, emit: () => {}, round: () => 1 });
  const turn = createLaunchTurn({ registry, door, chainId: "c1", emit: () => {}, note: () => {}, mailbox: () => null, signal: new AbortController().signal, stopSignal: new AbortController().signal, callOf: async () => null });
  let calls = 0;
  const call = (/** @type {any} */ input) => door.subagents.run({ id: `toolu_${++calls}`, input: { run_in_background: true, description: "Work", prompt: "Do it.", ...input }, emit: () => {}, signal: null });
  const at = (/** @type {string} */ id) => /** @type {any} */ (registry.list("c1").find((/** @type {any} */ s) => s.id === id));
  return {
    registry, door, call, turn, chat, store, sent, threads,
    /** Launch one and say its id. @param {any} [input] */
    launch: async (input = {}) => {
      const r = await call(input);
      return { id: String(/sa_[0-9a-f]{8}/.exec(r.text)?.[0]), text: r.text };
    },
    /** What it does: "works", "waits" or how it ended. @param {string} id */
    state: (id) => (at(id).status !== "running" ? at(id).status : at(id).waiting ? "waits" : "works"),
    at,
    end: async (/** @type {string} */ id) => {
      await until(() => working.has(id), "the sub-agent to be at work");
      working.get(id)?.();
      await until(() => at(id).status !== "running", "the sub-agent to end");
    },
  };
}

describe("one writer at a time", () => {
  test("the next waits for the one before it, said to its agent, and starts by itself; one that only reads never waits", async () => {
    const s = led({ oneWriter: true });
    const a = await s.launch({ description: "Build the level" });
    const b = await s.launch({ description: "Add sound" });
    const c = await s.launch({ description: "Add a menu" });
    const read = await s.launch({ subagent_type: "reviewer", description: "Read it" });
    assert.deepEqual([a, b, c, read].map((x) => s.state(x.id)), ["works", "waits", "waits", "works"]);
    assert.doesNotMatch(a.text, /waits for/);
    assert.ok(b.text.includes(`It waits for sub-agent ${a.id} ("Build the level") to finish, since one edits files at a time in this chat, and starts by itself then.`), b.text);
    assert.deepEqual(s.registry.held("c1"), [], "no card");
    await s.end(a.id);
    assert.deepEqual([b, c].map((x) => s.state(x.id)), ["works", "waits"], "first come, first");
    // Said where the page shows it, in the person's words: its row, its Watch all tile and its card in the chat.
    const waits = "Waits for “Add sound” to finish: one edits files at a time";
    const row = s.at(c.id);
    assert.deepEqual([waitLine(row), sideRow(row, Date.now()).fact, tileWords(row, Date.now()).words, cardState({ exchange: 0 }, null, { row, known: true, now: Date.now() }).live], [waits, waits, waits, waits]);
    assert.equal(waitLine(s.at(b.id)), "");
    await s.end(b.id);
    await s.end(c.id);
    await s.end(read.id);
    s.door.close();
  });

  test("a call that would wait for its report goes to the background while its sub-agent waits its turn", async () => {
    const s = led({ oneWriter: true });
    const a = await s.launch();
    const b = await s.launch({ run_in_background: false });
    assert.match(b.text, /^Launched sub-agent .* in the background\./);
    assert.deepEqual([s.at(b.id).background, s.state(b.id)], [true, "waits"]);
    await s.end(a.id);
    await s.end(b.id);
    s.door.close();
  });

  test("a follow-up of one done waits for the one at work; stopped while it waits, it never starts and the next goes", async () => {
    const s = led({ oneWriter: true });
    const a = await s.launch();
    await s.end(a.id);
    const b = await s.launch();
    const again = await s.launch({ agent_id: a.id, prompt: "One more thing" });
    const c = await s.launch();
    assert.deepEqual([again.id, s.state(a.id), s.state(b.id), s.state(c.id)], [a.id, "waits", "works", "waits"]);
    assert.ok(s.registry.stop(a.id).ok);
    await until(() => s.at(a.id).status === "aborted", "the waiting one to stop");
    await s.end(b.id);
    assert.equal(s.state(c.id), "works");
    await s.end(c.id);
    s.door.close();
  });

  test("the person's own launch waits for nobody; the chat's own switch set while one waits starts it", async () => {
    const s = led({ oneWriter: true });
    const a = await s.launch();
    const mine = s.registry.launch({ origin: "owner", chainId: "c1", prompt: "Fix it", worker: "builder" });
    if (!mine.ok) assert.fail(mine.error);
    assert.equal(s.state(mine.id), "works");
    const b = await s.launch();
    assert.equal(s.state(b.id), "waits");
    // (fails before: yes — switched to a card each, those that waited all started at once)
    s.chat.parallelize = false;
    s.registry.pumpSlots();
    assert.equal(s.state(b.id), "waits", "a card each: one that waits keeps its turn");
    s.chat.parallelize = true;
    s.registry.pumpSlots();
    await until(() => s.state(b.id) === "works", "the waiting one to start");
    for (const id of [a.id, mine.id, b.id]) await s.end(id);
    s.door.close();
  });
});

describe("one that waits its turn", () => {
  /** @type {string[]} */
  const made = [];
  after(() => removeDirs(...made));
  const repo = () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-one-writer-repo-"));
    made.push(dir);
    const git = (/** @type {string[]} */ ...args) => execFileSync("git", args, { cwd: dir, windowsHide: true, stdio: "ignore" });
    git("init", "-q");
    writeFileSync(join(dir, "a.txt"), "one\n");
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init");
    return dir;
  };

  // (fails before: yes — its copy is made as it starts, so one stopped before then was asked again in the chat's folder)
  test("stopped before it started and asked again, it works in its own copy, its task said whole; after a restart too", async () => {
    const cwd = repo();
    const s = led({ oneWriter: true }, { cwd, workspace: "worktree" });
    const a = await s.launch();
    await until(() => s.sent.length === 1, "the first to start");
    const waits = [await s.launch({ prompt: "Add the sound" }), await s.launch({ prompt: "Add the menu" })];
    for (const w of waits) {
      assert.ok(s.registry.stop(w.id).ok);
      await until(() => s.at(w.id).status === "aborted", "it to stop");
    }
    await s.end(a.id);
    assert.ok(s.registry.followUp(waits[0].id, { chainId: "c1", prompt: "", again: true }).ok);
    await until(() => s.sent.length === 2, "it to start");
    assert.notEqual(s.sent[1].cwd, cwd);
    assert.ok(s.sent[1].cwd.includes(waits[0].id), s.sent[1].cwd);
    assert.ok(s.sent[1].text.includes("Add the sound") && s.sent[1].text.includes("own git worktree"), s.sent[1].text);
    await s.end(waits[0].id);
    s.door.close();

    const after = led({ oneWriter: true }, { cwd, workspace: "worktree", threads: s.threads });
    assert.ok(after.registry.followUp(waits[1].id, { chainId: "c1", prompt: "", again: true }).ok);
    await until(() => after.sent.length === 1, "it to start after the restart");
    assert.ok(after.sent[0].cwd.includes(waits[1].id), after.sent[0].cwd);
    assert.ok(after.sent[0].text.includes("Add the menu"), after.sent[0].text);
    await after.end(waits[1].id);
    after.door.close();
  });

  // (fails before: yes — its model busy with the one at work, it was refused where it only had to wait)
  test("it waits for its model's room too, where the one ahead of it holds that; one that would not wait is refused", async () => {
    const s = led({ oneWriter: true }, { limit: 1 });
    const a = await s.launch({ description: "Build the level" });
    const b = await s.launch({ description: "Add sound" });
    assert.deepEqual([s.state(a.id), s.state(b.id)], ["works", "waits"]);
    await assert.rejects(s.call({ subagent_type: "reviewer" }), /Wait for one to (?:finish|report)/);
    await s.end(a.id);
    await until(() => s.state(b.id) === "works", "the next to start");
    const again = await s.launch({ agent_id: a.id, prompt: "One more thing" });
    assert.deepEqual([again.id, s.state(a.id)], [a.id, "waits"]);
    await s.end(b.id);
    await s.end(a.id);
    s.door.close();
  });
});

describe("what else holds one that waits", () => {
  // (fails before: yes — every sub-agent that edits kept a turn it never took: a graph's writer that waited on its
  // model alone waited on for each other writer of the chat)
  test("where its writers never ran one at a time, one that waits for its model starts as soon as that has room", async () => {
    const s = led({}, { limit: 2 });
    const a = await s.launch();
    const b = await s.launch();
    const task = s.registry.launch({ origin: "agent", waits: true, chainId: "c1", prompt: "Build it", worker: "builder", background: true, task: { id: "t1", review: false } });
    if (!task.ok) assert.fail(task.error);
    assert.deepEqual([a.id, b.id, task.id].map(s.state), ["works", "works", "waits"]);
    await s.end(a.id);
    assert.deepEqual([b.id, task.id].map(s.state), ["works", "works"]);
    await s.end(b.id);
    await s.end(task.id);
    s.door.close();
  });

  // (fails before: yes — it waited on for a model no wait brings back, its agent told nothing)
  test("one whose model leads nowhere meanwhile ends with why; the one at work goes on", async () => {
    const s = led({ oneWriter: true });
    const a = await s.launch();
    const b = await s.launch();
    s.chat.gone = "its provider is switched off";
    await s.end(a.id);
    await until(() => s.at(b.id).status === "failed", "the one that waited to end");
    assert.match(JSON.stringify(s.at(b.id)), /its provider is switched off/);
    s.door.close();
  });

  // (fails before: yes — its first message was made again without the patch the follow-up named)
  test("stopped before it started, then followed up with a patch: its first message, then the patch, then the words", async () => {
    const s = led({ oneWriter: true });
    const a = await s.launch();
    const b = await s.launch({ prompt: "Add the sound" });
    assert.ok(s.registry.stop(b.id).ok);
    await until(() => s.at(b.id).status === "aborted", "it to stop");
    await s.end(a.id);
    await s.launch({ agent_id: b.id, prompt: "Mind it", changes: "uncommitted" });
    await until(() => s.sent.length === 2, "it to start");
    const { text } = s.sent[1];
    const at = ["Add the sound", "+the new line", "Mind it"].map((w) => text.indexOf(w));
    assert.ok(at[0] >= 0 && at[0] < at[1] && at[1] < at[2], text);
    await s.end(b.id);
    s.door.close();
  });
});

describe("its own workers and nobody else", () => {
  // (fails before: yes — a task sent back to a worker its list no longer held went on, and so did words to one at work)
  test("a graph task's worker the list no longer holds takes no more of its work; what it was given goes on, and the person's word does", async () => {
    const s = led({ ask: ["builder", "maker"], only: true });
    const r = s.registry.launch({ origin: "agent", chainId: "c1", prompt: "Build it", worker: "builder", background: true, task: { id: "t1", review: false } });
    if (!r.ok) assert.fail(r.error);
    assert.equal(s.registry.offList(r.id), null);
    s.store.update("lead", { workers: { ask: ["maker"], only: true } });
    assert.match(String(s.registry.offList(r.id)), /`builder` is not one you may launch.*nobody else/, "no letter to it");
    await assert.rejects(s.call({ agent_id: r.id, prompt: "And this" }), /nobody else/, "no words to it as it works");
    await s.end(r.id);
    assert.match(String(s.registry.resumable(r.id, "c1")), /nobody else/);
    assert.equal(s.registry.resumable(r.id, "c1", { person: true }), null);
    const back = { chainId: "c1", prompt: "Again", requestId: null };
    const refused = s.registry.resumeTask(r.id, { ...back, sentBack: true });
    assert.match(refused.ok ? "" : refused.error, /can't go on with its task: .*nobody else/);
    assert.ok(s.registry.resumeTask(r.id, back).ok, "its own change's fix");
    await s.end(r.id);
    s.door.close();
  });

  // (fails before: yes — the person's Builder was read from the orchestrator's list, and a task they started from the
  // Plan page was the agent's)
  test("the person's Builder is theirs, by its word or from the Plan page, and waits for no writer of the agent's", async () => {
    const s = led({ ask: ["maker"], only: true, oneWriter: true });
    const a = await s.launch({ saved_agent: "maker" });
    assert.equal(s.registry.inPlaceOf("c1", "builder"), "builder");
    const plan = { chainId: "c1", prompt: "Build it", worker: "builder", background: true, task: { id: "t1", review: false } };
    const refused = s.registry.launch({ origin: "agent", ...plan });
    assert.match(refused.ok ? "" : refused.error, /nobody else/);
    const mine = [s.registry.launch({ origin: "owner", chainId: "c1", prompt: "Fix it", worker: "builder" }), s.registry.launch({ origin: "agent", byPerson: true, ...plan })];
    for (const m of mine) {
      if (!m.ok) assert.fail(m.error);
      assert.deepEqual([s.at(m.id).card.tag, s.state(m.id)], ["builder", "works"]);
      await s.end(m.id);
    }
    // Their start of its task gave the agent no say over it: sent back by the agent it is refused, by them it goes on.
    const id = mine[1].ok ? mine[1].id : "";
    const again = { chainId: "c1", prompt: "Again", requestId: null, waits: true };
    const back = s.registry.resumeTask(id, { ...again, sentBack: true });
    assert.match(back.ok ? "" : back.error, /nobody else/);
    assert.ok(s.registry.resumeTask(id, { ...again, person: true }).ok);
    assert.deepEqual([a.id, id].map(s.state), ["works", "works"], "and waits for no writer of the agent's");
    await s.end(id);
    await s.end(a.id);
    s.door.close();
  });

  test("launch only those its card names: no Builder by default, no Reviewer, none the person's words name; and it is told so", async () => {
    const s = led({ ask: ["maker"], only: true });
    s.registry.heard("c1", "ask @product, then the reviewer");
    const refusal = /the card this chat runs as names `maker` \(Maker\), and nobody else/;
    await assert.rejects(s.call({}), (/** @type {any} */ e) => refusal.test(e.message) && /name whom to launch/.test(e.message));
    for (const input of [{ subagent_type: "builder" }, { subagent_type: "reviewer" }, { saved_agent: "reviewer" }, { saved_agent: "product" }, { subagent_type: "product" }])
      await assert.rejects(s.call(input), refusal, JSON.stringify(input));
    assert.deepEqual(s.registry.list("c1"), []);
    const words = launchesNow({ asks: s.registry.asks("c1"), only: s.registry.onlyIn("c1") }, "your tools");
    assert.ok(!/Builder|Reviewer|builder|reviewer/.test(words) && words.includes("maker") && words.includes("Nobody else"), words);
    const made = await s.launch({ saved_agent: "maker" });
    assert.equal(s.state(made.id), "works");
    await s.end(made.id);
    s.door.close();
  });

  test("a sub-agent the person started is not its to follow up; the person's own launches and follow-ups keep to no list", async () => {
    const s = led({ ask: ["maker"], only: true });
    const mine = s.registry.launch({ origin: "owner", chainId: "c1", prompt: "Look", worker: "reviewer" });
    if (!mine.ok) assert.fail(mine.error);
    await s.end(mine.id);
    await assert.rejects(s.call({ agent_id: mine.id, prompt: "And now fix it" }), /nobody else/);
    const again = s.registry.followUp(mine.id, { chainId: "c1", prompt: "Look again" });
    assert.ok(again.ok, JSON.stringify(again));
    await s.end(mine.id);
    s.door.close();
  });

  test("a list that names Builder, or a copy of it, gives it its place; an empty one launches nobody", async () => {
    /** @type {import("../src/app/agent/tools.js").Askable} */
    const builder = { tag: "builder", name: "Builder", goodFor: "", may: "edit", from: null };
    /** @type {import("../src/app/agent/tools.js").Askable} */
    const copy = { tag: "mine", name: "My Builder", goodFor: "", may: "edit", from: "builder" };
    assert.deepEqual([workerFor([builder], "", true), workerFor([copy], "builder", true), workerFor([], "", true), workerFor([builder], "reviewer", true)], ["builder", "mine", null, null]);
    assert.deepEqual(launchKinds([], [], true), { own: [], named: [] });
    assert.deepEqual(launchKinds([], [], false).own.map((o) => o.tag), ["builder", "reviewer"]);
    const s = led({ ask: [], only: true });
    await assert.rejects(s.call({ saved_agent: "maker" }), /names no worker, so do the work yourself/);
    assert.match(launchesNow({ asks: [], only: true }, "your tools"), /launches nobody in this chat/);
    s.door.close();
  });

  test("the card's terms: only needs a list, both are kept only where on, and one at a time wins over side by side", () => {
    const store = createAgentCardStore({ dataDir: null });
    store.create(MAKER);
    assert.throws(() => store.create({ ...LEAD, workers: { only: true } }), /workers\.only needs workers\.ask/);
    const card = store.create({ ...LEAD, workers: { ask: ["maker"], only: true, oneWriter: true, parallelize: true } });
    assert.deepEqual([cardWriters(card), onlyWorkers(card)], ["one", ["maker"]]);
    const off = store.update("lead", { workers: { only: false, oneWriter: false } });
    assert.deepEqual([off.workers && "only" in off.workers, off.workers && "oneWriter" in off.workers, cardWriters(off), onlyWorkers(off)], [false, false, true, null]);
  });
});

describe("on the server", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  const dir = mkdtempSync(join(tmpdir(), "filament-one-writer-"));
  before(async () => {
    shim = await startApp({ memory: true, overrides: { holdWriters: true } });
    for (const body of [MAKER, { ...LEAD, workers: { ask: ["maker"], only: true, oneWriter: true } }]) {
      const r = await shim.api("/api/agents", { method: "POST", body });
      assert.equal(r.status, 200, await r.clone().text());
    }
  });
  after(async () => {
    await shim?.stop();
    await removeDirs(dir);
  });

  test("its writers wait on no card and no graph is told to run side by side; the chat's own switch decides over it", () => {
    const app = /** @type {any} */ (shim.app);
    const chat = app.sessions.create({ cwd: dir, model: "agent/m", preset: "plain", settings: { model: { meta: "lead" } } }).id;
    const now = () => [app.parallelFor(chat), app.holdsWriters(chat)];
    assert.deepEqual(now(), ["one", false]);
    app.sessions.patchSettings(chat, { patch: { subagents: { parallelize: false } } });
    assert.deepEqual(now(), [false, true]);
    app.sessions.patchSettings(chat, { patch: { subagents: { parallelize: true } } });
    assert.deepEqual(now(), [true, false]);
  });

  test("its agent starts no thread; the person starts one beside it still", async () => {
    const app = /** @type {any} */ (shim.app);
    const chat = app.sessions.create({ cwd: dir, model: "agent/m", preset: "plain", settings: { model: { meta: "lead" } } }).id;
    const refused = await shim.api(`/api/sessions/${chat}/threads`, { method: "POST", body: { brief: "Go and look", title: "Look" } });
    const said = await refused.text();
    assert.equal(refused.status, 403, said);
    assert.match(said, /Lead launches the workers its card names and nobody else/);
  });
});
