// @ts-check
// What a thread's agents run on until it sets its own (the owner's of 12-27): the lists of the chats above it, read at
// each launch, the nearest that holds one, the thread's own always first; the settings answer says whose each is.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { chatsAbove, leadLists } from "../src/app/lead-lists.js";
import { workerModel } from "../src/core/worker-model.js";

const A = [{ model: "brain-a", effort: "high" }];
const B = [{ model: "brain-b" }];
const C = [{ model: "brain-c" }];

describe("the lists of the chats above a thread", () => {
  const up = /** @type {Record<string, string>} */ ({ mid: "root", leaf: "mid", loop1: "loop2", loop2: "loop1" });
  const leadOf = (/** @type {string} */ id) => up[id] || null;
  /** @param {string} id @param {Record<string, any>} own */
  const of = (id, own) => leadLists(id, { leadOf, ownOf: (c) => own[c] });

  test("the nearest chat above that holds one, agent by agent; a list for all stands over what is further up; a loop ends", () => {
    assert.deepEqual(chatsAbove("leaf", leadOf), ["mid", "root"]);
    assert.deepEqual(chatsAbove("loop1", leadOf), ["loop2"]);
    assert.equal(of("root", { root: { pool: A } }), null, "a chat that is no thread takes none");
    assert.equal(of("leaf", {}), null);
    const own = { root: { pool: A, byCard: { reviewer: B, builder: B } }, mid: { byCard: { reviewer: C } } };
    assert.deepEqual(of("leaf", own), { byCard: { reviewer: { rows: C, chat: "mid" }, builder: { rows: B, chat: "root" } }, pool: { rows: A, chat: "root" } });
    assert.deepEqual(of("leaf", { ...own, mid: { pool: C } }), { byCard: {}, pool: { rows: C, chat: "mid" } }, "the nearer list for all of them stands over the root's rows");
    assert.equal(of("leaf", { ...own, leaf: { pool: B } }), null, "the thread's own list for all of them stands over everything above");
  });

  test("a launch takes the chat's own first, then the lead's, then the orchestrator's and the card's", () => {
    const all = { chatCard: ["1"], chatPool: ["2"], leadCard: ["3"], leadPool: ["4"], metaCard: ["5"], metaWorkers: ["6"], card: ["7"] };
    /** @type {string[]} */
    const order = [];
    for (const key of Object.keys(all)) {
      order.push(workerModel(all).from);
      delete (/** @type {any} */ (all)[key]);
    }
    assert.deepEqual(order, ["chat-card", "chat-pool", "lead-card", "lead-pool", "meta-card", "meta-workers", "card"]);
  });
});

describe("a thread's agents in the running app", () => {
  /** @type {any} */ let up;
  /** @type {any} */ let shim;
  before(async () => {
    up = await fakeUpstream(async () => anthropicReply("ok", { model: "brain-main" }));
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.agentLoop = { ...cfg.agentLoop, enabled: true };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
  });

  // (fails before: yes — the owner's of 12-27: ShaderBall's list named Opus for every agent, and its threads' reviewers
  // ran on the threads' own model)
  test("run on the root chat's list until the thread sets one, a thread's thread too; a change above holds at the next launch, and the thread's own document never moves", async () => {
    const { sessions, memory, subagents } = shim.app;
    const make = () => String(sessions.create({ cwd: process.cwd(), model: "brain-main" }).id);
    const root = make(), thread = make(), deep = make();
    memory.archive.link(thread, root, "thread");
    memory.archive.link(deep, thread, "thread");
    const set = async (/** @type {string} */ id, /** @type {any} */ change) => {
      const r = await shim.api(`/api/sessions/${id}/settings`, { method: "PATCH", body: JSON.stringify(change) });
      assert.equal(r.status, 200, await r.clone().text());
      return r.json();
    };
    const read = async (/** @type {string} */ id) => (await shim.api(`/api/sessions/${id}/settings`)).json();
    const runsOn = (/** @type {string} */ id, tag = "reviewer") => subagents.selfModel(id, tag)?.model;
    const before = (await read(thread)).hash;
    assert.deepEqual([runsOn(thread), runsOn(deep)], ["brain-main", "brain-main"]);

    await set(root, { patch: { subagents: { pool: A } } });
    assert.deepEqual([runsOn(root), runsOn(thread), runsOn(deep), runsOn(deep, "builder")], ["brain-a", "brain-a", "brain-a", "brain-a"]);
    await set(root, { patch: { subagents: { byCard: { reviewer: B } } } });
    assert.deepEqual([runsOn(thread), runsOn(thread, "builder"), runsOn(deep)], ["brain-b", "brain-a", "brain-b"]);
    const seen = await read(deep);
    assert.deepEqual(seen.leadLists.above, [thread, root]);
    assert.deepEqual([seen.leadLists.byCard, seen.leadLists.pool], [{ reviewer: { rows: B, chat: root } }, { rows: A, chat: root }]);
    assert.equal(typeof seen.leadLists.names[root], "string");
    assert.equal((await read(root)).leadLists, undefined, "the chat at the head takes none");
    assert.equal((await read(thread)).hash, before, "nothing of the thread's own settings moved");

    // Its own for one agent: that one alone; its own for all: everything of its own, its threads' too.
    const wrote = await set(thread, { patch: { subagents: { byCard: { reviewer: C } } } });
    assert.ok(wrote.leadLists?.pool, "a write's answer says them as a read does");
    assert.deepEqual([runsOn(thread), runsOn(thread, "builder"), runsOn(deep)], ["brain-c", "brain-a", "brain-c"]);
    await set(thread, { patch: { subagents: { pool: C } }, unset: ["subagents.byCard"] });
    assert.deepEqual([runsOn(thread), runsOn(thread, "builder"), runsOn(deep, "builder"), runsOn(root, "builder")], ["brain-c", "brain-c", "brain-c", "brain-a"]);
    // Taken back, the root's holds again; a thread detached runs on its own.
    await set(thread, { unset: ["subagents.pool"] });
    assert.deepEqual([runsOn(thread), runsOn(thread, "builder")], ["brain-b", "brain-a"]);
    memory.archive.unlink(thread, root, "thread");
    assert.deepEqual([runsOn(thread), runsOn(deep)], ["brain-main", "brain-main"]);
  });
});
