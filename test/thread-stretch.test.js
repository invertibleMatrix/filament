// @ts-check
// A lead resting on its threads keeps its work stretch (sessions/stretch.js; the owner's design of 11-30, "Left bar,
// limits and threads", screens 6 and 7: "3 threads · waits on 2"): its stretch counts the threads it waits on as the
// line after its last turn does (sessions/service.js `threadsWaited`), weighed again as a thread's turn begins or ends,
// as a thread is detached and as the lead is archived; the last one's end ends it, and so does the person's Stop. The
// line and the stretch say the same count at each step. A thread resting between its turns while its own command runs
// is at work for its lead as well.
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import { briefBlock } from "../src/core/threads.js";
import { disposeBackgroundShells, runningShellsOf } from "../src/adapters/tools/hands.js";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { gate, until } from "./helpers/wait.js";
import { scratchDir } from "./helpers/scratch.js";

after(() => disposeBackgroundShells());

/** The tool results a request's messages carry, by their call's id. @param {any} body */
const answered = (body) =>
  new Set((body?.messages || []).flatMap((/** @type {any} */ m) => (Array.isArray(m.content) ? m.content : [])).filter((/** @type {any} */ b) => b?.type === "tool_result").map((/** @type {any} */ b) => b.tool_use_id));

describe("a lead resting on its threads, in a running Filament", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  // Removed as the process exits (helpers/scratch.js): a thread's turn may still hold it as Filament stops.
  const root = scratchDir("thread-stretch-");
  /** The threads' turns held at their model call, by a word of their brief, until the test lets each go. @type {Map<string, ReturnType<typeof gate>>} */
  const held = new Map();
  /** The command a thread's brief starts in the background, once, by a word of its brief: its call's id and its script. @type {Map<string, { id: string, js: string }>} */
  const commands = new Map();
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
      for (const [word, cmd] of commands) {
        if (!c.body?.tools?.length || !text.includes(word) || answered(c.body).has(cmd.id)) continue;
        const input = { command: `node -e "${cmd.js}"`, grace: 0.1 };
        return anthropicReply("", { model: "brain-model", stop: "tool_use", blocks: [{ type: "tool_use", id: cmd.id, name: "bash_background", input }] });
      }
      return anthropicReply("ON IT", { model: "brain-model" });
    });
    shim = await startApp({
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        // Commands run without asking: a thread's own command starts in the background as its turn asks.
        cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "auto", roots: [root], readerModel: "" };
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

  /** What the `turns` topic last said the chat waits on of its threads, sorted. @param {string} id */
  const lastSaid = (id) => [...(waitsSaid.filter(([c]) => c === id).at(-1)?.[1] || [])].sort();

  // (fails before: yes — threadsWaited counted a thread only while a turn of it ran or a question of it waited: the
  // thread whose turn ended with its command running dropped out of its lead's count, the line and the stretch saying 1)
  test("a thread whose turn ends while its own command runs is still at work for its lead: the count holds at 2 from the same start; the person's Stop of that command ends its wait, and the lead's stretch with its last thread", async () => {
    const { lead, threads: [a, b] } = linked("Relay pairing", 2);
    commands.set("HOLD-TS-F", { id: "ts-bg-f", js: "setTimeout(()=>{},60000)" });
    const doneA = atWork(a, lead, "HOLD-TS-F");
    const doneB = atWork(b, lead, "HOLD-TS-G");
    await until(async () => (await live(a.id)) && (await live(b.id)), "both threads at work");
    await ownTurn(lead.id);
    const s = await stretchOf(lead.id);
    assert.equal(s?.waits?.threads, 2, `its stretch waits on both: ${JSON.stringify(s)}`);

    go("HOLD-TS-F");
    assert.equal((await doneA).status, 200);
    await until(async () => !(await live(a.id)) && runningShellsOf(a.id).length === 1, "the thread's turn over, its command running");
    assert.equal((await stretchOf(a.id))?.waits?.commands, 1, "the thread's own stretch goes on with its command");
    const resting = await stretchOf(lead.id);
    assert.deepEqual([resting?.since, resting?.waits?.threads], [s?.since, 2], "the lead's stretch: the same, waiting on both");
    assert.deepEqual((await lineOf(lead.id)).sort(), [a.id, b.id].sort(), "the line says both");
    assert.deepEqual(lastSaid(lead.id), [a.id, b.id].sort(), "and said so as the thread's turn let go of its chat");

    go("HOLD-TS-G");
    assert.equal((await doneB).status, 200);
    await until(async () => (await stretchOf(lead.id))?.waits?.threads === 1, "its stretch waiting on the thread whose command runs");
    assert.equal((await stretchOf(lead.id))?.since, s?.since, "the same stretch, from its start");
    assert.deepEqual(await lineOf(lead.id), [a.id]);

    // The person's Stop of the thread's command wakes nobody: the thread's stretch ends with no turn of it, and the
    // lead hears it at once — the feed says its line and its stretch's end before any read weighs them.
    const [cmd] = runningShellsOf(a.id);
    const stop = await call(`${S(a.id)}/commands/${encodeURIComponent(cmd.id)}/stop`, {});
    assert.equal(stop.status, 200, stop.text);
    await until(() => (lastSaid(lead.id).length === 0 ? true : null), "the lead's line said empty as its thread's stretch ended");
    await until(() => (movesOf(lead.id).at(-1)?.[0] === null ? true : null), "the lead's stretch's end said");
    assert.deepEqual([await stretchOf(a.id), await stretchOf(lead.id), await lineOf(lead.id)], [null, null, []]);
  });

  // (fails before: yes — the lead's stretch ended as its thread's turn ended with the command running, and began anew
  // as the command's end woke the thread: Now's row lost the lead's age)
  test("a lone thread whose turn ends with its command running keeps its lead's stretch whole: from its start, through the turn the command's end wakes, to that turn's end", async () => {
    const { lead, threads: [a] } = linked("Quota bars", 1);
    commands.set("HOLD-TS-H", { id: "ts-bg-h", js: "setTimeout(()=>process.exit(0),4000)" });
    const doneA = atWork(a, lead, "HOLD-TS-H");
    await until(() => live(a.id), "the thread at work");
    await ownTurn(lead.id);
    const s = await stretchOf(lead.id);
    assert.equal(s?.waits?.threads, 1, "its stretch waits on its thread");
    const from = movesOf(lead.id).length;

    go("HOLD-TS-H");
    assert.equal((await doneA).status, 200);
    await until(async () => !(await live(a.id)), "the thread's turn over");
    assert.equal(runningShellsOf(a.id).length, 1, "its command runs on");
    const between = await stretchOf(lead.id);
    assert.deepEqual([between?.since, between?.waits?.threads], [s?.since, 1], "the thread at work through its command: the lead's stretch goes on");
    assert.deepEqual(await lineOf(lead.id), [a.id]);

    await until(async () => ((await call(`${S(a.id)}/transcript?work=0`)).json?.turns || []).length === 2 && !(await live(a.id)), "the turn the command's end woke, over", { timeoutMs: 20_000 });
    await until(async () => !(await stretchOf(lead.id)), "the lead's stretch over with it");
    const since = movesOf(lead.id).slice(from).map(([x]) => x);
    assert.deepEqual(since, [...since.slice(0, -1).map(() => s?.since), null], `one stretch from its start to its end: ${JSON.stringify(since)}`);
  });
});
