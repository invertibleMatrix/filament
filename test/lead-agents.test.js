// @ts-check
// What the agents of a thread on another machine run on (the owner's of 2027-01-01): as the chat at the head of its
// threads has them, where that machine runs the same model at the same provider; where it does not, as that machine sets
// them, and its launch and its page say so. The setup's shape and how it is read here (app/lead-agents.js), then two real
// Filaments (helpers/two-machines.js): `here` sends it with the start and again as it moves.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startTwoMachines } from "./helpers/two-machines.js";
import { anthropicReply, fakeUpstream } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";
import { createMachines } from "../src/services/machines/index.js";
import { agentsHere, agentsSent, agentsSentProblem, missedFor } from "../src/app/lead-agents.js";
import { leadLists } from "../src/app/lead-lists.js";

/** The provider of a model named `<provider>/<model>`. @param {string} model */
const providerOf = (model) => model.split("/")[0];
const CARDS = [
  { tag: "reviewer", name: "Reviewer", shipped: true, models: ["codex/sol", "kimi/k3"], efforts: { "codex/sol": "high" } },
  { tag: "builder", name: "Builder", shipped: true, models: [] },
  { tag: "neon", name: "Neon", shipped: false, models: ["gemini/pro"] },
  { tag: "boss", name: "Boss", shipped: false, meta: true, models: ["codex/sol"] },
];
const up = /** @type {Record<string, string>} */ ({ mid: "root", leaf: "mid" });
/** What a thread `starter` starts is sent. @param {string} starter @param {Record<string, any>} [own] @param {Record<string, any>} [sent] @param {any} [list] */
const sentFrom = (starter, own = {}, sent = {}, list = [{ model: "" }]) =>
  agentsSent(starter, { leadOf: (id) => up[id] || null, ownOf: (id) => own[id], sentTo: (id) => sent[id] ?? null, cards: () => CARDS, list: () => list, provider: providerOf });
/** What runs here: each of `models`, by its own name. @param {...string} models @returns {Parameters<typeof agentsHere>[1]} */
const runs = (...models) => (row) => (models.includes(row.model) ? { model: row.model } : { why: `no ${row.provider} here` });

describe("what a lead's machine sends of its agents", () => {
  test("the lists of the chat and of those above it, each agent's own card, the list for every other, each row with its provider", () => {
    const sent = sentFrom("leaf", { root: { pool: [{ model: "glm/5" }], byCard: { reviewer: [{ model: "glm/5" }], builder: [{ model: "", effort: "low" }] } }, mid: { byCard: { reviewer: [{ model: "codex/sol", effort: "xhigh" }] } } });
    assert.deepEqual(sent, {
      byCard: { builder: [{ model: "", effort: "low" }], reviewer: [{ model: "codex/sol", effort: "xhigh", provider: "codex" }] },
      pool: [{ model: "glm/5", provider: "glm" }],
      cards: {
        builder: { rows: [] },
        neon: { rows: [{ model: "gemini/pro", provider: "gemini" }], own: true },
        reviewer: { rows: [{ model: "codex/sol", effort: "high", provider: "codex" }, { model: "kimi/k3", provider: "kimi" }] },
      },
      list: [{ model: "" }],
    });
    assert.equal(agentsSentProblem(sent), null);
    assert.equal(agentsSentProblem(JSON.parse(JSON.stringify(sent))), null, "as it arrives");
  });

  test("a chat that was itself sent a setup hands that one on as it came, under its own lists", () => {
    const first = sentFrom("root", { root: { byCard: { reviewer: [{ model: "codex/sol" }] } } });
    const next = sentFrom("leaf", { mid: { byCard: { neon: [{ model: "kimi/k3" }] } } }, { root: { ...first, list: [{ model: "glm/5", provider: "glm" }] } });
    assert.deepEqual(next.byCard, { neon: [{ model: "kimi/k3", provider: "kimi" }], reviewer: [{ model: "codex/sol", provider: "codex" }] });
    assert.deepEqual([next.cards, next.list], [first.cards, [{ model: "glm/5", provider: "glm" }]]);
    const over = sentFrom("leaf", { mid: { pool: [{ model: "kimi/k3" }] } }, { root: first });
    assert.deepEqual([over.byCard, over.pool], [{}, [{ model: "kimi/k3", provider: "kimi" }]], "a nearer list for all of them stands over it");
  });

  test("anything else is refused in words", () => {
    const ok = sentFrom("root");
    for (const [v, words] of /** @type {const} */ ([
      [null, /^agents is what the lead's agents run on/],
      [{ ...ok, hooks: [] }, /; hooks is more than that$/],
      [{ ...ok, byCard: { Reviewer: [{ model: "a" }] } }, /"Reviewer" is no agent's tag$/],
      [{ ...ok, pool: [{ model: "a", command: "rm" }] }, /^agents\.pool \[0\] holds "command"/],
      [{ ...ok, pool: [{ model: "a", provider: 7 }] }, /^agents\.pool: a row's provider/],
      [{ ...ok, list: [] }, /^agents\.list needs one row/],
      [{ ...ok, cards: { reviewer: [] } }, /^agents\.cards\.reviewer is \{ rows, own\? \}$/],
      [{ ...ok, cards: { reviewer: { rows: [{ model: 1 }] } } }, /^agents\.cards\.reviewer \[0\]\.model/],
    ]))
      assert.match(String(agentsSentProblem(v)), words, JSON.stringify(v)?.slice(0, 90));
  });
});

describe("how the thread's machine takes it", () => {
  const sent = sentFrom("root", { root: { byCard: { reviewer: [{ model: "codex/sol" }], docs: [{ model: "kimi/k3" }] } } }, {}, [{ model: "glm/5" }]);

  test("a row counts where its model runs at its provider; a list left with none counts for nothing, and is named", () => {
    const here = agentsHere(sent, runs("kimi/k3"));
    assert.deepEqual(here.byCard, { docs: [{ model: "kimi/k3" }] });
    assert.deepEqual(here.cards, { builder: { rows: [] }, reviewer: { rows: [{ model: "kimi/k3" }] } }, "its card's second model runs");
    assert.deepEqual(here.missed, { byCard: { reviewer: [{ model: "codex/sol", why: "no codex here" }] }, pool: null, cards: { neon: [{ model: "gemini/pro", why: "no gemini here" }] }, list: [{ model: "glm/5", why: "no glm here" }] });
    const two = agentsHere({ byCard: {}, pool: [{ model: "codex/sol", provider: "Codex" }, { model: "codex-work/sol", provider: "Codex", effort: "low" }], cards: {}, list: null }, () => ({ model: "codex/sol" }));
    assert.deepEqual(two.pool, [{ model: "codex/sol" }], "two accounts there, one here: one row");
  });

  test("the thread's own lists and those of the chats above it here come first; then what was sent", () => {
    const at = (/** @type {Record<string, any>} */ own, id = "mid") => leadLists(id, { leadOf: (x) => up[x] || null, ownOf: (c) => own[c], sentTo: (c) => (c === "root" ? { agents: agentsHere(sent, runs("kimi/k3", "glm/5")), chat: "far1" } : null) });
    assert.deepEqual(at({}, "root")?.byCard, { docs: { rows: [{ model: "kimi/k3" }], chat: "far1" } }, "the thread itself, which has no lead here");
    assert.deepEqual(at({ root: { byCard: { docs: [{ model: "x" }] } } })?.byCard, { docs: { rows: [{ model: "x" }], chat: "root" } }, "its own thread: the thread's rows before the sent ones");
    assert.deepEqual(at({})?.sent?.list, [{ model: "glm/5" }]);
    const own = at({ mid: { pool: [{ model: "x" }] } });
    assert.deepEqual([own?.byCard, own?.pool, own?.sent?.list, own?.sent?.missed.byCard], [{}, null, null, {}], "a list of its own for all of them stands over every list sent");
    assert.ok(own?.sent?.cards.reviewer, "each agent's own models stay the lead's");
  });

  test("an agent passed for its lead's rows is told which, where its model came from further down", () => {
    const { missed } = agentsHere(sent, runs("kimi/k3"));
    const of = (/** @type {string} */ tag, /** @type {string} */ from, own = false) => missedFor(missed, tag, { from, own })?.map((m) => m.model) ?? null;
    assert.deepEqual([of("reviewer", "card"), of("reviewer", "list"), of("reviewer", "lead-pool"), of("reviewer", "chat-card")], [["codex/sol"], ["codex/sol"], ["codex/sol"], null]);
    assert.deepEqual([of("neon", "card", true), of("neon", "lead-pool"), of("docs", "lead-card"), of("builder", "list"), of("builder", "card")], [["gemini/pro"], null, null, ["glm/5"], null]);
  });
});

describe("a thread's agents across two machines", () => {
  const base = mkdtempSync(join(tmpdir(), "filament-lead-agents-"));
  const mine = join(base, "mine"), theirs = join(base, "theirs");
  /** @type {any} */ let ai;
  /** @type {Awaited<ReturnType<typeof startTwoMachines>>} */ let two;
  /** The lead's machine's agents' device there. */
  let device = "";
  const S = (/** @type {string} */ id) => `/api/sessions/${encodeURIComponent(id)}`;
  /** @param {any} on @param {string} path @param {any} [o] */
  const ask = async (on, path, o) => {
    const r = await on.api(path, o);
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  before(async () => {
    for (const d of [mine, theirs]) mkdirSync(d, { recursive: true });
    ai = await fakeUpstream(async () => anthropicReply("HELLO", { model: "m-1" }));
    /** Each provider by its name, with its models. @param {any} cfg @param {Record<string, string[]>} by */
    const serve = (cfg, by) => {
      cfg.upstreams = Object.entries(by).map(([id, models]) => ({ id, name: id, type: "anthropic", baseUrl: ai.url, apiKey: "s", enabled: true, models }));
      cfg.routes = Object.keys(by).map((id) => ({ match: `${id}/*`, upstream: id, upstreamModel: "{1}", enabled: true }));
      cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "edit", roots: [] };
    };
    two = await startTwoMachines({
      here: { memory: true, configure: (cfg) => serve(cfg, { alpha: ["m-1", "m-2", "m-3"], solo: ["sol"] }) },
      // The same provider with fewer models, and another that serves one named alike.
      there: { memory: true, configure: (cfg) => { serve(cfg, { alpha: ["m-1", "m-2"], other: ["sol", "m-9"] }); cfg.subagents = { ...cfg.subagents, pool: [{ model: "other/m-9" }] }; } },
    });
    const minted = await (await two.ask("/api/remote/agent-device", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json();
    createMachines({ dataDir: two.here.dataDir }).keep({ url: two.remote.url, fingerprint: two.remote.fingerprint, machine: two.remote.machine, device: minted.device, token: minted.token });
    device = `/api/remote/devices/${encodeURIComponent(minted.device.id)}`;
    await ask(two.there, device, { method: "PATCH", body: { grants: { agents: true } } });
  });
  after(async () => {
    await two?.stop();
    await ai?.close();
    await removeDirs(base);
  });

  // (fails before: yes — the owner's of 2027-01-01: nothing of the lead's agents crossed, and each ran as that machine's
  // own card and list had it, unsaid)
  test("run as the lead has them where that model runs there at that provider; the rest as that machine sets them, said at the launch and on its page; a change here reaches it; its own threads take it too", async () => {
    const lead = String((await ask(two.here, "/api/sessions", { method: "POST", body: { cwd: mine, model: "alpha/m-1", title: "The plan", preset: "plain" } })).id);
    const set = (/** @type {any} */ subagents) => ask(two.here, `${S(lead)}/settings`, { method: "PATCH", body: { patch: { subagents } } });
    // A folder of a project there: a thread may work in it.
    await ask(two.there, "/api/sessions", { method: "POST", body: { cwd: theirs, model: "alpha/m-1", preset: "plain" } });
    await set({ byCard: { builder: [{ model: "alpha/m-2", effort: "high" }], reviewer: [{ model: "solo/sol" }] } });
    const started = await ask(two.here, `${S(lead)}/threads`, { method: "POST", body: { brief: "Say hello.", title: "Far", machine: two.remote.machine.name, folder: theirs, yes: true } });
    const there = /** @type {any} */ (two.there.app);
    const far = String(started.started.machine.chat);
    const on = (/** @type {string} */ id, /** @type {string} */ tag) => there.subagents.selfModel(id, tag);
    assert.equal(on(far, "builder").model, "alpha/m-2", "the lead's model for it runs there");
    assert.equal(on(far, "reviewer").model, "alpha/m-1", "solo is on the lead's machine alone: the lead's list for every other, the thread's own model, never another provider's `sol`, nor that machine's list");

    // What its launch says, and its page.
    const run = await there.subagents.launch({ chainId: far, origin: "agent", worker: "reviewer", prompt: "Look at it.", description: "look" });
    assert.ok(run.ok, JSON.stringify(run));
    assert.match(there.subagents.launchWords(run.id).chose, /The lead chat's machine runs Reviewer on solo\/sol, which cannot run on this machine \(not for your agents here\), so it runs on alpha\/m-1 here\./);
    const doc = await ask(two.there, `${S(far)}/settings`);
    assert.deepEqual(doc.leadLists.byCard, { builder: { rows: [{ model: "alpha/m-2", effort: "high" }], chat: lead } });
    // Why is told to the person's own machines, and to one under Full control: another's learns no provider kept here.
    assert.deepEqual(doc.leadLists.sent.missed.byCard, { reviewer: [{ model: "solo/sol", why: "not for your agents here" }] });
    await ask(two.there, device, { method: "PATCH", body: { grants: { full: true } } });
    assert.equal((await ask(two.there, `${S(far)}/settings`)).leadLists.sent.missed.byCard.reviewer[0].why, "solo is not set up here");
    assert.match(doc.leadLists.names[lead], /^The plan on /);

    // Changed on the lead: there a moment later, no letter needed; a model that provider does not have there is passed.
    await set({ byCard: { builder: [{ model: "alpha/m-3" }], reviewer: [{ model: "alpha/m-2" }] } });
    await until(() => on(far, "reviewer").model === "alpha/m-2", "the change reaching it", { timeoutMs: 10_000 });
    assert.equal(on(far, "builder").model, "alpha/m-1", "alpha there has no m-3");

    // A thread of the thread's, there, takes the same; the thread's own rows come first for both.
    const child = String(there.sessions.create({ cwd: theirs, model: "alpha/m-1", thread: far }).id);
    assert.equal(on(child, "reviewer").model, "alpha/m-2");
    await ask(two.there, `${S(far)}/settings`, { method: "PATCH", body: { patch: { subagents: { byCard: { reviewer: [{ model: "other/m-9" }] } } } } });
    assert.deepEqual([on(far, "reviewer").model, on(child, "reviewer").model], ["other/m-9", "other/m-9"]);
  });

  test("nobody but the lead's machine says what a thread's agents run on", async () => {
    const r = await two.there.api(`${S("nope")}/lead-agents`, { method: "POST", body: { agents: {} } });
    assert.equal(r.status, 403, await r.clone().text());
  });
});
