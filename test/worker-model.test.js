// @ts-check
// GitHub issue #4: with a team chosen to run a chat, the Start said its workers "run on" the chat's model, where their
// seats named models of their own. Where a team's worker takes its model is one order (core/worker-model.js): its
// lead's pick at its launch, else its seat's, else its crew's list — the Brief's pick, this chat's rows for the team's
// workers, the team's own models —, else this chat's rows for its card, else its card's models, else this chat's list,
// whose row that names none is its lead's. The server says it seat by seat before the first send (`seatsOf`, the
// draft-start answer's `who.seats`); here each of those words is held to what a lead's launch that names no model
// runs the worker on, on the same team and settings.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workerModel } from "../src/core/worker-model.js";
import { configuredWords } from "../src/ui/harness/lib/team.js";
import { tileWords } from "../src/ui/harness/lib/side.js";
import { prettyModel } from "../src/ui/harness/lib/families.js";
import { BRIEF, leadOf, teamStore, watched } from "./helpers/team.js";
import { startApp } from "./helpers/app.js";

// (fails before: yes — there was no such order of its own: the lead's lines read it inline, and nothing said whose a
// worker's model was)
test("workerModel: its seat's, else its crew's list, else this chat's rows for its card, else its card's, else this chat's list", () => {
  const all = { seat: "m-seat", crew: true, chatCard: ["m-cc", "m-cc2"], card: ["m-card"] };
  assert.deepEqual(workerModel(all), { from: "seat", models: ["m-seat"] });
  assert.deepEqual(workerModel({ ...all, seat: null }), { from: "crew", models: [] }, "the crew's list: its seats are its caller's");
  assert.deepEqual(workerModel({ ...all, seat: "", crew: false }), { from: "chat-card", models: ["m-cc", "m-cc2"] });
  assert.deepEqual(workerModel({ card: ["m-card"], chatCard: [] }), { from: "card", models: ["m-card"] });
  assert.deepEqual(workerModel({}), { from: "list", models: [] });
});

/** The team the issue names: a lead, a seat with a model of its own, one with none, and a card that names a model. */
const SEATS = [{ tag: "reviewer", name: "Scout" }, { tag: "builder", model: "m-seat" }, { tag: "sec" }];

describe("seatsOf: what each worker runs on where its lead names none, held to its launch", () => {
  /**
   * What the server says of each worker, and what a lead's launch that names no model runs each on, in one chat.
   * @param {{ models?: string[], sub?: Record<string, unknown>, engine?: Record<string, unknown> | null }} [o]
   */
  const both = async ({ models = [], sub = {}, engine = null } = {}) => {
    const store = teamStore();
    store.cards.create({ tag: "sec", name: "Sec", goodFor: "Breaks in", models: ["m-card"] });
    const team = /** @type {any} */ (store.create({ name: "Crew", lead: "product", members: SEATS, models }));
    const w = watched({ card: (tag) => store.cards.find(tag), sub, engine });
    const said = await w.registry.seatsOf(team, { chainId: "c1", leadModel: "m-lead" });
    const l = leadOf(w.registry, w.dir);
    /** @type {Record<string, string>} */
    const ran = {};
    for (const m of team.members) {
      const r = await l.tools.agent({ ...l.call({ ...BRIEF, role: m.tag, description: `Work as ${m.tag}` }), team });
      assert.equal(r.ok, true, r.text);
      ran[m.tag] = String(w.registry.get(String(r.agentId))?.model);
    }
    return { crew: said.crew, said: Object.fromEntries(said.members.map((s) => [s.tag, [s.model, s.from]])), ran };
  };

  // (fails before: yes — no `seatsOf`: the Start had nothing to say a worker's model with)
  test("its seat's; with none, its card's; with neither, this chat's list — its row that names none, the lead's model", async () => {
    const r = await both();
    assert.deepEqual(r.said, { scout: ["m-lead", "lead"], builder: ["m-seat", "seat"], sec: ["m-card", "card"] });
    assert.deepEqual(r.ran, { scout: "m-lead", builder: "m-seat", sec: "m-card" }, "as its launch runs each");
    assert.equal(r.crew, null);
    const named = await both({ sub: { pool: [{ model: "m-side" }] } });
    assert.deepEqual([named.said.scout, named.ran.scout], [["m-side", "list"], "m-side"], "a row of the chat's list that names its model");
    const own = await both({ sub: { byCard: { reviewer: [{ model: "m-cc" }] } } });
    assert.deepEqual([own.said.scout, own.ran.scout], [["m-cc", "chat-card"], "m-cc"], "this chat's rows for its card");
  });

  // (fails before: yes — no `seatsOf`)
  test("the team's default: every seat that names none, before its card's — its seat's still first; this chat's rows for its workers and the Brief's pick before the default", async () => {
    const team = await both({ models: ["m-crew"] });
    assert.deepEqual(team.said, { scout: ["m-crew", "team"], builder: ["m-seat", "seat"], sec: ["m-crew", "team"] });
    assert.deepEqual(team.ran, { scout: "m-crew", builder: "m-seat", sec: "m-crew" });
    assert.equal(team.crew, "team");
    const chat = await both({ models: ["m-crew"], sub: { byTeam: { crew: { workers: [{ model: "m-chat" }] } } } });
    assert.deepEqual([chat.crew, chat.said.scout, chat.ran.scout, chat.said.builder], ["chat", ["m-chat", "chat"], "m-chat", ["m-seat", "seat"]]);
    const brief = await both({ models: ["m-crew"], engine: { teamWorkers: "m-picked" } });
    assert.deepEqual([brief.crew, brief.said.sec, brief.ran.sec, brief.ran.builder], ["brief", ["m-picked", "brief"], "m-picked", "m-seat"]);
  });

  // (fails before: yes — no `seatsOf`; a worker's page row had no word of the model its seat names)
  test("a worker the lead names another model for runs on that one, and its row keeps its seat's", async () => {
    const store = teamStore();
    const team = /** @type {any} */ (store.create({ name: "Crew", lead: "product", members: SEATS.slice(0, 2) }));
    const w = watched();
    const l = leadOf(w.registry, w.dir);
    const r = await l.tools.agent({ ...l.call({ ...BRIEF, model: "m-named" }), team });
    assert.equal(r.ok, true, r.text);
    const row = /** @type {any} */ (w.registry.get(String(r.agentId)));
    assert.deepEqual([row.model, row.team.model], ["m-named", "m-seat"]);
    const plain = await l.tools.agent({ ...l.call({ ...BRIEF, role: "scout", description: "Map it" }), team });
    assert.equal(/** @type {any} */ (w.registry.get(String(plain.agentId))).team.model, undefined, "a seat that names none: nothing");
  });

  // (fails before: yes — no `seatsOf`)
  test("a draft's settings, where no chat holds them yet: its list, its rows for the team's workers", async () => {
    const store = teamStore();
    const team = /** @type {any} */ (store.create({ name: "Crew", lead: "product", members: SEATS.slice(0, 2) }));
    const w = watched();
    const at = (/** @type {any} */ doc) => w.registry.seatsOf(team, { doc: { model: { name: "m-chat" }, ...doc }, leadModel: "m-chat" });
    assert.deepEqual((await at({ subagents: { pool: [{ model: "m-draft" }] } })).members, [{ tag: "scout", model: "m-draft", from: "list" }, { tag: "builder", model: "m-seat", from: "seat" }]);
    assert.deepEqual((await at({ subagents: { pool: [{ model: "" }] } })).members[0], { tag: "scout", model: "m-chat", from: "lead" }, "the chat's model");
    const rows = await at({ subagents: { byTeam: { crew: { workers: [{ model: "" }] } } } });
    assert.deepEqual([rows.crew, rows.members[0]], ["chat", { tag: "scout", model: "m-chat", from: "chat" }]);
  });
});

// (fails before: yes — a worker at work said the model it ran on alone, never the one its seat names)
test("a worker at work whose seat names another model than the one it runs on says that one in its model's hover", () => {
  const worker = { id: "s1", status: "running", model: "m-named", team: { key: "crew", role: "builder", model: "agent/m-seat" }, exchanges: [], startedAt: 0, card: { tag: "builder", name: "Builder" } };
  assert.equal(configuredWords(worker), `configured ${prettyModel("agent/m-seat")}`);
  assert.equal(configuredWords({ ...worker, model: "M-SEAT" }), "", "the same model: nothing");
  assert.equal(configuredWords({ ...worker, team: { key: "crew", role: "builder" } }), "", "a seat that names none: nothing");
  assert.equal(configuredWords({ ...worker, team: null }), "", "no team's worker");
  // The Agents tab's tile: its model, and that one in its hover.
  const tile = tileWords(/** @type {any} */ (worker), 1000);
  assert.deepEqual([tile.model, tile.modelTip], [prettyModel("m-named"), `m-named · configured ${prettyModel("agent/m-seat")}`]);
  assert.equal(tileWords(/** @type {any} */ ({ ...worker, model: "m-seat" }), 1000).modelTip, undefined);
});

describe("the Start's answer: who.seats for the team chosen to run the chat", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  const root = mkdtempSync(join(tmpdir(), "filament-seats-"));
  before(async () => {
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: "http://127.0.0.1:9", apiKey: "s", enabled: true, models: ["m-1", "m-2", "m-3"] }];
        cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.agentLoop = { ...cfg.agentLoop, enabled: true, roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    await shim?.stop();
    rmSync(root, { recursive: true, force: true });
  });

  // (fails before: yes — the answer said who leads and its members, never what each runs on)
  test("its lead on the chat's model, each worker with its model and whose; none while the agent itself runs it", async () => {
    const made = await shim.api("/api/teams", { method: "POST", body: { name: "Crew", lead: "product", members: [{ tag: "reviewer", name: "Scout" }, { tag: "builder", model: "m-2" }], models: ["m-3"] } });
    assert.equal(made.status, 200, await made.clone().text());
    const draft = async (/** @type {any} */ settings) => (await (await shim.api("/api/sessions/draft-start", { method: "POST", body: { cwd: root, model: "m-1", settings } })).json()).who;
    const led = await draft({ engine: { mode: "team", team: "crew" } });
    assert.deepEqual(led.seats, { lead: { model: "m-1" }, crew: "team", members: [{ tag: "scout", model: "m-3", from: "team" }, { tag: "builder", model: "m-2", from: "seat" }] });
    assert.equal((await draft(null)).seats, undefined);
  });
});
