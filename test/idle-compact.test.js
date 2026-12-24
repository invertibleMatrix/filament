// @ts-check
// Idle compaction (Settings › Experimental, off by default): a chat left alone is compacted once, five minutes before
// its hour-long cache ends, from that cache. The timer alone (sessions/idle-compact.js), then through the app for a
// coding agent's session and for Filament's own agent. A sub-agent is compacted at rest by its card's word alone.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAKE_ACP_AGENT, startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";
import { removeDirs, until } from "./helpers/wait.js";
import { NODE } from "./helpers/runtime.js";
import { createIdleCompactor, IDLE_COMPACT_LEAD_MS, IDLE_COMPACT_MIN_TOKENS } from "../src/app/sessions/idle-compact.js";
import { compactionWords } from "../src/ui/harness/lib/labels.js";

const MIN = 60_000;
const realNow = Date.now;
let shift = 0;
// Before the app starts: what it tells the time by moves with it.
Date.now = () => realNow() + shift;
after(() => {
  Date.now = realNow;
});

/** A clock whose timers go off when the test moves it on. */
function heldClock() {
  /** @type {Map<number, { at: number, fn: () => void }>} */
  const timers = new Map();
  let id = 0;
  return {
    timers,
    now: () => Date.now(),
    setTimeout: (/** @type {() => void} */ fn, /** @type {number} */ ms) => (timers.set(++id, { at: Date.now() + ms, fn }), id),
    clearTimeout: (/** @type {unknown} */ t) => void timers.delete(Number(t)),
    /** @param {number} ms */
    async move(ms) {
      shift += ms;
      for (const [k, t] of [...timers]) if (t.at <= Date.now() && timers.delete(k)) t.fn();
      await new Promise((r) => setImmediate(r));
    },
  };
}

describe("the timer", () => {
  /** @param {(chat: string) => { leftMs: number } | null} weigh */
  const rig = (weigh) => {
    const clock = heldClock();
    /** @type {string[]} */
    const made = [];
    return { clock, made, idle: createIdleCompactor({ weigh, compact: async (chat) => void made.push(chat), clock }) };
  };

  test("a resting chat is compacted once, five minutes before its cache ends, and again only after another turn", async () => {
    let until = 0;
    const r = rig(() => ({ leftMs: until - Date.now() }));
    const rest = () => ((until = Date.now() + 60 * MIN), r.idle.ended("c"));
    rest();
    await r.clock.move(54 * MIN);
    assert.deepEqual(r.made, []);
    await r.clock.move(1 * MIN);
    assert.deepEqual(r.made, ["c"]);
    await r.clock.move(120 * MIN);
    assert.deepEqual([r.made, r.idle.pending()], [["c"], 0], "one for each idle spell");
    rest();
    await r.clock.move(55 * MIN);
    assert.deepEqual(r.made, ["c", "c"]);
  });

  test("a cache read since is waited for; one gone or not worth it is left", async () => {
    const r = rig(() => ({ leftMs: 40 * MIN }));
    r.idle.ended("c");
    await r.clock.move(55 * MIN);
    assert.deepEqual([r.made, r.idle.pending()], [[], 1], "set again for the cache as it stands");
    for (const none of [() => null, () => ({ leftMs: 0 }), () => ({ leftMs: 30_000 })]) {
      const n = rig(none);
      n.idle.ended("c");
      await n.clock.move(55 * MIN);
      assert.deepEqual([n.made, n.idle.pending()], [[], 0]);
    }
  });

  test("its time follows the cache where that is known; a failure is logged and never tried again", async () => {
    const clock = heldClock();
    /** @type {string[]} */
    const said = [];
    const idle = createIdleCompactor({ weigh: () => ({ leftMs: IDLE_COMPACT_LEAD_MS }), compact: async () => { throw new Error("the provider is down"); }, clock, log: (_, m) => said.push(m) });
    idle.ended("c", 30 * MIN);
    await clock.move(25 * MIN);
    assert.match(said.at(-1) || "", /wrote nothing \(the provider is down\)/);
    assert.equal(idle.pending(), 0);
    idle.ended("c");
    idle.dispose();
    assert.equal(clock.timers.size, 0);
  });

  // (fails before: yes — a machine put to sleep after half an hour never came to it)
  test("asked to stop, the chats worth it are compacted at once, each once; the others keep their time", async () => {
    /** @type {Record<string, { leftMs: number } | null>} */
    const left = { a: { leftMs: 30 * MIN }, b: null, c: { leftMs: 30_000 } };
    const r = rig((chat) => left[chat]);
    for (const c of ["a", "b", "c"]) r.idle.ended(c);
    assert.deepEqual([r.idle.now(), r.made, r.idle.pending()], [1, ["a"], 2]);
    assert.deepEqual([r.idle.now(), r.made], [1, ["a"]], "asked again meanwhile: still at it, and not twice");
    await new Promise((ok) => setImmediate(ok));
    assert.equal(r.idle.now(), 0, "and Filament may stop");
    const said = [];
    const down = createIdleCompactor({ weigh: () => ({ leftMs: 30 * MIN }), compact: async () => { throw new Error("the provider is down"); }, clock: heldClock(), log: (_, m) => said.push(m) });
    down.ended("c");
    assert.equal(down.now(), 1);
    await new Promise((ok) => setImmediate(ok));
    assert.match(said.at(-1) || "", /wrote nothing \(the provider is down\)/);
    assert.equal(down.now(), 0, "one that failed holds no stop back");
    const torn = createIdleCompactor({ weigh: () => { throw new Error("no such chat"); }, compact: async () => {}, clock: heldClock(), log: (_, m) => said.push(m) });
    torn.ended("c");
    assert.deepEqual([torn.now(), torn.pending()], [0, 0], "nor one that can't be weighed");
  });

  test("its row says when it was made", () => {
    const row = { fromTurn: 1, toTurn: 4, method: "summary", detail: { trigger: "idle" } };
    assert.equal(compactionWords(row), "before the idle chat's cache ended, turns 1–4 compacted into one summary");
  });
});

describe("through the app", () => {
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  let root = "";
  /** What the provider says it cached, and how it answers a summary. */
  let cached = /** @type {any} */ ({ ephemeral_1h_input_tokens: 120_000 });
  let summary = "THE CHAT, IN SHORT. ".repeat(20);
  /** What the main agent asks of its `agent` tool in its next turn. */
  let worker = /** @type {any} */ (null);
  let launches = 0;
  /** @param {any} body */
  const forWorker = (body) => JSON.stringify(body?.system ?? "").includes("You are a sub-agent run by Filament");
  const clock = heldClock();
  const calls = () => (existsSync(join(root, "calls.jsonl")) ? readFileSync(join(root, "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-idle-compact-"));
    const cwd = join(root, "project");
    mkdirSync(cwd);
    up = await fakeUpstream((call) => {
      const asked = JSON.stringify(call.body?.messages?.at(-1) ?? "");
      const text = /summar/i.test(asked) ? summary : "done";
      if (!forWorker(call.body) && worker && !asked.includes("tool_result"))
        return anthropicReply("", { model: call.body?.model, stop: "tool_use", blocks: [{ type: "tool_use", id: `toolu_${++launches}`, name: "agent", input: worker }], usage: { input_tokens: 10, output_tokens: 5 } });
      return anthropicReply(text, { model: call.body?.model, usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 120_000, cache_creation: cached } });
    });
    shim = await startApp({
      overrides: { wakeClock: clock },
      configure: (cfg) => {
        const env = { FAKE_ACP_CALLS: join(root, "calls.jsonl"), FAKE_ACP_COMPACTS: "1", FAKE_ACP_SESSION_CAPS: "resume,close" };
        cfg.upstreams = [
          { id: "ag", name: "ag", type: "acp", acp: { command: NODE, args: [FAKE_ACP_AGENT], env, cwdDefault: cwd, permissions: "allow-all", hints: false } },
          { id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true },
        ];
        cfg.routes = [
          { match: "ag/*", upstream: "ag", upstreamModel: "{1}", enabled: true },
          { match: "claude-*", upstream: "m", upstreamModel: "{model}", enabled: true },
        ];
        cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    await shim?.stop();
    await up?.close();
    await removeDirs(root);
  });
  /** @param {boolean} on */
  const turnOn = async (on) => assert.equal((await shim.api("/api/config/fields", { method: "PATCH", body: { set: { "experimental.idleCompaction": on } } })).status, 200);
  /** @param {string} model @param {any} [settings] */
  const open = async (model, settings) => String((await (await shim.api("/api/sessions", { method: "POST", body: { cwd: join(root, "project"), model, ...(settings ? { settings } : {}) } })).json()).id);
  /** @param {string} id @param {string} content @param {any} [more] */
  const send = async (id, content, more = {}) => {
    const r = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: false, ...more } });
    assert.equal(r.status, 200, await r.clone().text());
    await r.text();
  };
  const archive = () => /** @type {any} */ (shim.app.memory.archive);
  /** @param {string} id */
  const made = (id) => archive().getCompactions(id).map((/** @type {any} */ c) => [c.method, c.detail?.trigger]);
  /** An agent's chat holding `held` tokens, its last request's cache an hour's. @param {number} held @param {number} [ttlMs] */
  const agentChat = async (held, ttlMs = 60 * MIN) => {
    const id = await open("ag/fake-a");
    await send(id, "one");
    await send(id, `two ~holds ${held}`);
    archive().mergeMeta(id, { spend: { last: { upstream: "ag", model: "fake-a", at: Date.now(), cacheWrite: held, ttlMs } } });
    return id;
  };

  // (fails before: yes — nothing compacted a chat while it rested)
  test("a coding agent's chat compacts its own session once, and says why on its row", async () => {
    await turnOn(true);
    const id = await agentChat(IDLE_COMPACT_MIN_TOKENS + 50_000);
    await clock.move(55 * MIN);
    await until(() => made(id).length === 1, "the idle compaction");
    assert.deepEqual(made(id)[0]?.[1], "idle");
    assert.ok(["own", "summary"].includes(made(id)[0][0]), JSON.stringify(made(id)));
    await clock.move(120 * MIN);
    assert.equal(made(id).length, 1, "once for each idle spell");
  });

  test("left as it is: the switch off, little held, a five-minute cache", async () => {
    await turnOn(false);
    const off = await agentChat(IDLE_COMPACT_MIN_TOKENS + 50_000);
    await clock.move(55 * MIN);
    await turnOn(true);
    const small = await agentChat(IDLE_COMPACT_MIN_TOKENS - 1);
    const short = await agentChat(IDLE_COMPACT_MIN_TOKENS + 50_000, 5 * MIN);
    const before = calls().length;
    await clock.move(55 * MIN);
    assert.deepEqual([made(off), made(small), made(short)], [[], [], []]);
    assert.equal(calls().length, before, "no agent was asked anything");
  });

  /** A chat of Filament's own agent, two turns long. */
  const ownChat = async () => {
    const id = await open("claude-sonnet-5-6", { model: { cacheTtl: "1h" } });
    await send(id, `one ${"words ".repeat(400)}`);
    await send(id, `two ${"words ".repeat(400)}`);
    return id;
  };

  test("Filament's own agent writes the summary from its warm cache", async () => {
    const id = await ownChat();
    const sent = up.received.length;
    await clock.move(55 * MIN);
    await until(() => made(id).length === 1, "the idle compaction");
    assert.deepEqual(made(id), [["summary", "idle"]]);
    const [ask] = up.received.slice(sent);
    assert.equal(up.received.length, sent + 1, "one call");
    assert.match(JSON.stringify(ask.body.messages), /one words/, "a fork of the chat's own request");
    assert.ok(ask.body.messages.length >= 4, "its turns as they were sent");
  });

  // (fails before: yes — the whole chat was sent again, uncached, for a summary nobody asked for)
  test("a summary its warm cache did not give is asked no other way", async () => {
    const id = await ownChat();
    const sent = up.received.length;
    summary = "";
    try {
      await clock.move(55 * MIN);
      await until(() => up.received.length > sent, "the fork");
      await new Promise((r) => setTimeout(r, 300));
    } finally {
      summary = "THE CHAT, IN SHORT. ".repeat(20);
    }
    assert.equal(up.received.length, sent + 1, "one call");
    assert.deepEqual(made(id), []);
  });

  // (fails before: yes — a 30-minute cache was compacted after 25 minutes, another machine's sub-agent as a chat)
  test("left as it is: a cache of half an hour, and a sub-agent another machine sent", async () => {
    cached = { ttl_30m_tokens: 120_000 };
    const short = await ownChat().finally(() => (cached = { ephemeral_1h_input_tokens: 120_000 }));
    const worker = await ownChat();
    archive().mergeMeta(worker, { agentWorker: true });
    const sent = up.received.length;
    for (let i = 0; i < 6; i++) await clock.move(10 * MIN);
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual([made(short), made(worker), up.received.length], [[], [], sent]);
  });

  // (fails before: yes — it stopped, and the next message paid for the whole chat again)
  test("a website's stop has the chat that rests compacted first, and stops when asked again", async () => {
    const id = await ownChat();
    const first = await shim.api("/api/shutdown", { method: "POST", body: { unlessAtWork: true } });
    assert.equal(first.status, 409);
    assert.match((await first.json()).note, /^not stopped: an idle chat is compacted first/);
    await until(() => made(id).length === 1, "the idle compaction");
    assert.deepEqual(made(id), [["summary", "idle"]]);
    assert.equal(shim.app.sessions.compactIdleNow(), 0, "nothing holds the next stop back");
  });

  // (fails before: yes — the command's end set the timer again, past the cache's end)
  /** A sub-agent of a Filament chat after its first task, its card saying `card`. @param {any} card */
  const restingWorker = async (card) => {
    await turnOn(false);
    const put = await shim.api("/api/agents/reviewer", { method: "PUT", body: card });
    assert.equal(put.status, 200, await put.clone().text());
    const id = await open("claude-sonnet-5-6");
    worker = { subagent_type: "reviewer", description: "Map the folder", prompt: `Map the folder. ${"words ".repeat(400)}`, run_in_background: false };
    await send(id, "map it").finally(() => (worker = null));
    const { subagents } = await (await shim.api(`/api/sessions/${encodeURIComponent(id)}/subagents`)).json();
    return { id, agent: String(subagents[0].id) };
  };
  /** Its next task; → the messages it was sent with. @param {{ id: string, agent: string }} at */
  const again = async ({ id, agent }) => {
    const mark = up.received.length;
    worker = { agent_id: agent, prompt: "Now the tests.", run_in_background: false };
    await send(id, "and the tests", { sendAsIs: true }).finally(() => (worker = null));
    return JSON.stringify(up.received.slice(mark).find((r) => forWorker(r.body))?.body.messages);
  };
  const REST = { cache: "1h", idleCompact: true };

  // (fails before: yes — a sub-agent asked again after an hour wrote its whole conversation to a cold cache)
  test("a sub-agent whose card asks for it is compacted once while it rests, and goes on from the summary", async () => {
    const at = await restingWorker(REST);
    const sent = up.received.length;
    await clock.move(55 * MIN);
    await until(() => up.received.length > sent, "the fork");
    const ask = up.received[sent].body;
    assert.ok(forWorker(ask) && /Map the folder/.test(JSON.stringify(ask.messages)), "a fork of the sub-agent's own request");
    await new Promise((r) => setTimeout(r, 100));
    await clock.move(120 * MIN);
    assert.equal(up.received.length, sent + 1, "once, and nothing of the chat itself");
    const said = await again(at);
    assert.match(said, /THE CHAT, IN SHORT/);
    assert.match(said, /Now the tests/);
    assert.doesNotMatch(said, /words words/);
  });

  test("a sub-agent rests as it is: no word on its card, a five-minute cache, or a summary its model did not write", async () => {
    await clock.move(120 * MIN);
    for (const card of [{ cache: "1h", idleCompact: false }, { cache: "5m", idleCompact: true }]) {
      if (card.cache === "5m") cached = { ephemeral_5m_input_tokens: 120_000 };
      const at = await restingWorker(card).finally(() => (cached = { ephemeral_1h_input_tokens: 120_000 }));
      const sent = up.received.length;
      await clock.move(55 * MIN);
      await new Promise((r) => setTimeout(r, 200));
      assert.equal(up.received.length, sent, JSON.stringify(card));
      assert.match(await again(at), /words words/);
    }
    const at = await restingWorker(REST);
    const sent = up.received.length;
    summary = "";
    try {
      await clock.move(55 * MIN);
      await until(() => up.received.length > sent, "the fork");
      await new Promise((r) => setTimeout(r, 200));
    } finally {
      summary = "THE CHAT, IN SHORT. ".repeat(20);
    }
    assert.match(await again(at), /words words/);
  });

  test("a website's stop has a resting sub-agent compacted first", async () => {
    const at = await restingWorker(REST);
    const first = await shim.api("/api/shutdown", { method: "POST", body: { unlessAtWork: true } });
    assert.equal(first.status, 409);
    await until(() => shim.app.sessions.compactIdleNow() === 0, "its summary");
    assert.match(await again(at), /THE CHAT, IN SHORT/);
  });

  test("a command Filament answers itself, sent while the chat rests, moves nothing", async () => {
    await turnOn(true);
    const id = await agentChat(IDLE_COMPACT_MIN_TOKENS + 50_000);
    await clock.move(30 * MIN);
    await send(id, "/help");
    await clock.move(25 * MIN);
    await until(() => made(id).length === 1, "the idle compaction");
    assert.equal(made(id)[0][1], "idle");
  });
});
