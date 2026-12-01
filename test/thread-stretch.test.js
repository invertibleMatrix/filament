// @ts-check
// A lead resting on its threads keeps its work stretch (sessions/stretch.js; the owner's design of 11-30, "Left bar,
// limits and threads", screens 6 and 7: "3 threads · waits on 2"): its stretch counts the threads it waits on as the
// line after its last turn does (sessions/service.js `threadsWaited`), weighed again as a thread's turn begins or ends,
// as a thread is detached and as the lead is archived; the last one's end ends it, and so does the person's Stop. The
// line and the stretch say the same count at each step.
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { briefBlock } from "../src/core/threads.js";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { gate, until } from "./helpers/wait.js";
import { scratchDir } from "./helpers/scratch.js";

describe("a lead resting on its threads, in a running Filament", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  // Removed as the process exits (helpers/scratch.js): a thread's turn may still hold it as Filament stops.
  const root = scratchDir("thread-stretch-");
  /** The threads' turns held at their model call, by a word of their brief, until the test lets each go. @type {Map<string, ReturnType<typeof gate>>} */
  const held = new Map();
  /** The feed's word on each chat's stretch: its start and what it waits for, or its end (null). @type {[string, number | null, any][]} */
  const heard = [];
  /** The `turns` topic's word on what each chat waits on of its threads. @type {[string, string[]][]} */
  const waitsSaid = [];
  /** @type {(() => void)[]} */
  const offs = [];
  const S = (/** @type {string} */ id) => `/api/sessions/${encodeURIComponent(id)}`;
  /** @param {string} path @param {any} [body] @param {string} [method] */
  const call = async (path, body, method = body === undefined ? "GET" : "POST") => {
    const r = await shim.api(path, { method, ...(body === undefined ? {} : { body }) });
    const text = await r.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: r.status, json, text };
  };
  /** A lead and its threads, as a chat's agent starts them. @param {string} title @param {number} n */
  const linked = (title, n) => {
    const sessions = /** @type {any} */ (shim.app).sessions;
    const lead = sessions.create({ cwd: root, model: "agent/brain-model", title, preset: "plain" });
    const threads = Array.from({ length: n }, (_, i) => sessions.create({ cwd: root, model: "agent/brain-model", title: `${title}: part ${i + 1}`, preset: "plain", thread: lead.id }));
    return { lead, threads };
  };
  /**
   * A thread's turn on its brief, its model call held until `go`. → its answer, once let go.
   * @param {{ id: string }} t @param {{ id: string }} lead @param {string} word
   */
  const atWork = (t, lead, word) => {
    held.set(word, gate());
    return call(`${S(t.id)}/turns`, { content: [briefBlock({ from: lead.id, title: "A part", brief: `Do your part. ${word}` })], thread: true, stream: false });
  };
  /** @param {string} word */
  const go = (word) => held.get(word)?.open();
  /** @param {string} id */
  const live = async (id) => !!(await call(`${S(id)}/transcript?work=0`)).json?.live;
  /** The line after the lead's last turn: the threads it waits on, as its transcript says them. @param {string} id @returns {Promise<string[]>} */
  const lineOf = async (id) => (await call(`${S(id)}/transcript?work=0`)).json?.waits || [];
  /** The lead's stretch as the holders read says it, or null. @param {string} id */
  const stretchOf = async (id) => ((await call("/api/sessions/holders")).json?.stretches || []).find((/** @type {any} */ x) => x.chainId === id) || null;
  /** The feed's words on a chat's stretch. @param {string} id */
  const movesOf = (id) => heard.filter(([c]) => c === id).map(([, since, waits]) => [since, waits?.threads ?? null]);
  /** A turn of the lead's own, to its end. @param {string} id */
  const ownTurn = async (id) => {
    const r = await call(`${S(id)}/turns`, { content: "Start.", stream: false });
    assert.equal(r.status, 200, r.text);
    await until(async () => !(await live(id)), "the lead's turn over");
  };

  before(async () => {
    up = await fakeUpstream(async (c) => {
      const text = JSON.stringify(c.body ?? "");
      for (const [word, g] of held) if (text.includes(word)) await g.promise;
      return anthropicReply("ON IT", { model: "brain-model" });
    });
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "edit", roots: [root], readerModel: "" };
      },
    });
    const events = /** @type {any} */ (shim.app).events;
    offs.push(events.subscribe("compactions", (/** @type {any} */ m) => void (m?.type === "stretch" && heard.push([String(m.chainId), m.since ?? null, m.waits ?? null]))));
    offs.push(events.subscribe("turns", (/** @type {any} */ m) => void (m?.type === "waits" && waitsSaid.push([String(m.chainId), m.waits]))));
  });
  after(async () => {
    for (const off of offs) off();
    for (const g of held.values()) g.open();
    await shim.stop();
    await up.close();
  });

  // (fails before: yes — the stretch counted no thread: the lead's turn ended its stretch though two threads worked, and
  // Now's row said "2 threads" while the line said it waited for both)
  test("its turn ended with two threads at work: its stretch goes on, waiting on 2; one's end moves it to 1, the last one's ends it — the line saying the same at each", async () => {
    const { lead, threads: [a, b] } = linked("Ship remote access v2", 2);
    const doneA = atWork(a, lead, "HOLD-TS-A");
    const doneB = atWork(b, lead, "HOLD-TS-B");
    await until(async () => (await live(a.id)) && (await live(b.id)), "both threads at work");
    await ownTurn(lead.id);
    const s = await stretchOf(lead.id);
    assert.equal(s?.waits?.threads, 2, `its stretch waits on both: ${JSON.stringify(s)}`);
    assert.deepEqual((await lineOf(lead.id)).sort(), [a.id, b.id].sort(), "the line says the same two");

    go("HOLD-TS-A");
    assert.equal((await doneA).status, 200);
    await until(async () => (await stretchOf(lead.id))?.waits?.threads === 1, "its stretch waiting on one");
    assert.equal((await stretchOf(lead.id))?.since, s?.since, "the same stretch, from its start");
    assert.deepEqual(await lineOf(lead.id), [b.id], "the line says the one");
    assert.deepEqual(movesOf(lead.id).at(-1), [s?.since, 1], "the feed said it as the thread's turn let go of its chat");
    assert.deepEqual(waitsSaid.filter(([c]) => c === lead.id).at(-1)?.[1], [b.id], "and the line's word with it");

    go("HOLD-TS-B");
    assert.equal((await doneB).status, 200);
    await until(async () => !(await stretchOf(lead.id)), "its stretch over with its last thread's end");
    assert.deepEqual([movesOf(lead.id).at(-1), await lineOf(lead.id)], [[null, null], []], "its end said; the line gone");
  });

  // (fails before: yes — the person's Stop left the stretch going on its threads, the row under Working while the line
  // said nothing)
  test("the person's Stop ends it, and the line goes with it: a thread's end after wakes nothing and begins nothing", async () => {
    const { lead, threads: [a] } = linked("Owner gate review", 1);
    const doneA = atWork(a, lead, "HOLD-TS-C");
    await until(() => live(a.id), "the thread at work");
    await ownTurn(lead.id);
    assert.equal((await stretchOf(lead.id))?.waits?.threads, 1, "its stretch waits on its thread");
    const stop = await call(`${S(lead.id)}/stop`, {});
    assert.equal(stop.status, 200, stop.text);
    await until(async () => !(await stretchOf(lead.id)), "its stretch over at the Stop");
    assert.deepEqual([movesOf(lead.id).at(-1), await lineOf(lead.id)], [[null, null], []], "its end said; the line says nothing");
    assert.deepEqual(waitsSaid.filter(([c]) => c === lead.id).at(-1)?.[1], [], "the line's word said at the Stop");
    const moves = movesOf(lead.id).length;
    go("HOLD-TS-C");
    assert.equal((await doneA).status, 200);
    await until(async () => !(await live(a.id)), "the thread's turn over");
    assert.equal(movesOf(lead.id).length, moves, "nothing begun again");
    assert.equal(await stretchOf(lead.id), null);
  });

  // (fails before: yes — a thread's turn that began while its lead rested with nothing going left the lead done, though
  // the line said it waited; and detaching or archiving said nothing)
  test("a thread's turn that begins while its lead rests begins its stretch; a thread detached is waited on no more, and the lead archived waits on none", async () => {
    const { lead, threads: [a, b] } = linked("Pairing sheet", 2);
    await ownTurn(lead.id);
    assert.equal(await stretchOf(lead.id), null, "nothing at work: its turn ended its stretch");
    const before = Date.now();
    const doneA = atWork(a, lead, "HOLD-TS-D");
    const doneB = atWork(b, lead, "HOLD-TS-E");
    await until(async () => (await stretchOf(lead.id))?.waits?.threads === 2, "its stretch begun as its threads' turns began");
    const s = await stretchOf(lead.id);
    assert.ok(Number(s?.since) >= before, "from when it began to wait");
    assert.equal((await lineOf(lead.id)).length, 2, "the line says the same");

    const detached = await call(`${S(b.id)}/detach`, {});
    assert.equal(detached.status, 200, detached.text);
    await until(async () => (await stretchOf(lead.id))?.waits?.threads === 1, "the detached thread waited on no more");
    assert.deepEqual(await lineOf(lead.id), [a.id]);

    const archived = await call(`${S(lead.id)}/settings`, { patch: { display: { archived: true } } }, "PATCH");
    assert.equal(archived.status, 200, archived.text);
    await until(async () => !(await stretchOf(lead.id)), "archived, it waits on none: its stretch over");
    assert.deepEqual(await lineOf(lead.id), []);
    go("HOLD-TS-D");
    go("HOLD-TS-E");
    assert.deepEqual([(await doneA).status, (await doneB).status], [200, 200]);
  });
});
