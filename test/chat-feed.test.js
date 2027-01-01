// @ts-check
// One feed of this machine's chats (services/chat-feed.js), as a phone keeps its lists by it: every row once, then the
// rows that moved, live or after a gap, and never a row that is not there. The rows are those this machine's own page and
// another machine's app draw: the same events, the same Now.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startApp } from "./helpers/app.js";
import { scaledMs, until } from "./helpers/wait.js";
import { createWatch } from "../desktop/lib/watch.js";
import { createEventBus } from "../src/services/events.js";
import { createChatFeed, rowsKept } from "../src/services/chat-feed.js";
import { createFeedReads } from "../src/app/feed-reads.js";
import { FEED_RULES } from "../src/ui/harness/lib/feed-rows.js";
import { nowRows } from "../src/ui/harness/lib/now.js";
import { readDesk } from "../src/ui/harness/lib/desk.js";

/** A reader's rows after an answer, as a phone keeps them. @param {Map<string, any>} kept @param {any} answer */
const take = (kept, { whole, rows, gone }) => {
  if (whole) kept.clear();
  for (const id of gone) kept.delete(id);
  for (const r of rows) kept.set(r.id, r);
  return kept;
};
/** @param {Iterable<any>} rows @param {string} kind */
const ofKind = (rows, kind) => [...rows].filter((r) => r.id.startsWith(kind));

describe("the rows by their versions", () => {
  const row = (/** @type {string} */ id, /** @type {number} */ x) => ({ id, x });

  test("a reader is told what moved since its version, and what went; the same rows said again move nothing", () => {
    const kept = rowsKept("b");
    assert.equal(kept.put({ chats: [row("a", 1), row("b", 1)], now: [row("n", 1)] }), true);
    const first = kept.since(null);
    assert.deepEqual([first.whole, first.rows.map((r) => r.id), first.gone], [true, ["a", "b", "n"], []]);
    assert.equal(kept.put({ chats: [row("a", 1), row("b", 1)] }), false);
    assert.equal(kept.version(), first.version);
    assert.equal(kept.put({ chats: [row("a", 2)] }), true, "one moved and one went; the other kind, not said, stays");
    assert.deepEqual(kept.since(first.version), { version: "b.2", whole: false, rows: [row("a", 2)], gone: ["b"] });
    kept.put({ chats: [row("a", 2), row("b", 3)] });
    assert.deepEqual(kept.since(first.version), { version: "b.3", whole: false, rows: [row("a", 2), row("b", 3)], gone: [] }, "one that came back is no longer gone");
    assert.deepEqual(kept.since("b.3"), { version: "b.3", whole: false, rows: [], gone: [] });
  });

  test("a version of another start, one never said, one from before the goings kept, or none at all is answered whole", () => {
    const kept = rowsKept("b");
    kept.put({ chats: Array.from({ length: 2100 }, (_, i) => row(`c${i}`, i)) });
    kept.put({ chats: [row("c0", 0)] });
    kept.put({ chats: [row("c0", 1)] });
    for (const odd of ["a.1", "b.9", "b.-1", "b", "", undefined, {}, "b.1"]) assert.equal(kept.since(odd).whole, true, String(odd));
    assert.deepEqual(kept.since("b.2"), { version: "b.3", whole: false, rows: [row("c0", 1)], gone: [] });
  });
});

describe("when it looks", () => {
  /** A feed over one row, its looks counted. @param {Partial<Parameters<typeof createChatFeed>[0]>} [o] */
  const small = (o = {}) => {
    const events = createEventBus();
    /** @type {{ events: typeof events, n: number, looks: string[][], fails: boolean }} */
    const w = { events, n: 0, looks: [], fails: false };
    const feed = createChatFeed({
      events, gapMs: 60, hears: (p) => p.keys || [],
      look: async (moved) => {
        w.looks.push([...moved]);
        if (w.fails) throw new Error("no archive");
        return { x: [{ id: "x", n: w.n }] };
      },
      ...o,
    });
    return { ...w, w, feed };
  };

  test("nothing is read while nobody listens: what moved is looked at once, at the next ask", async () => {
    const { w, feed, events } = small();
    for (let i = 0; i < 50; i++) events.publish("t", { keys: [`k${i % 2}`] });
    assert.equal(w.looks.length, 0);
    const first = await feed.since();
    assert.deepEqual([first.whole, w.looks], [true, [["all", "k0", "k1"]]]);
    await feed.since(first.version);
    assert.equal(w.looks.length, 1, "nothing moved: nothing read");
    events.publish("t", { keys: ["k1"] });
    w.n = 1;
    assert.deepEqual(await feed.since(first.version), { version: first.version.replace(/1$/, "2"), whole: false, rows: [{ id: "x", n: 1 }], gone: [] });
    feed.stop();
  });

  test("a listener hears the first move at once and a burst after it once; the last stop ends the looks", async () => {
    const { w, feed, events } = small({ gapMs: scaledMs(150) });
    let heard = 0;
    const leave = feed.listen(() => void heard++);
    await until(() => heard === 1, "the first look");
    await new Promise((r) => setTimeout(r, scaledMs(170)));
    const at = Date.now();
    w.n++;
    events.publish("t", { keys: ["k"] });
    await until(() => heard === 2, "the move");
    assert.ok(Date.now() - at < scaledMs(120), "after a quiet while the first move waits for nothing");
    const looks = w.looks.length;
    for (let i = 0; i < 40; i++) {
      w.n++;
      events.publish("t", { keys: ["k"] });
      await new Promise((r) => setImmediate(r));
    }
    await until(() => heard === 3, "the burst");
    assert.equal(w.looks.length, looks + 1, "forty moves, one look");
    assert.equal(feed.at("").rows[0].n, w.n, "with the last of them in it");
    leave();
    events.publish("t", { keys: ["k"] });
    await new Promise((r) => setTimeout(r, scaledMs(200)));
    assert.equal(w.looks.length, looks + 1);
    feed.stop();
  });

  test("two who ask while a look goes on are both told what moved meanwhile; what is noted for nobody stays small", async () => {
    /** @type {(() => void)[]} */
    const lands = [];
    let n = 0;
    /** @type {string[][]} */
    const looks = [];
    const { feed, events } = small({ look: async (moved) => {
      looks.push([...moved]);
      const x = n;
      await new Promise((r) => void lands.push(() => r(undefined)));
      return { x: [{ id: "x", n: x }] };
    } });
    const first = feed.since();
    n = 1;
    events.publish("t", { keys: ["k"] });
    const [a, b] = [feed.since(), feed.since()];
    await until(() => lands.length === 1, "the first look");
    lands[0]();
    await until(() => lands.length === 2, "the second look");
    lands[1]();
    assert.deepEqual([(await first).rows[0].n, (await a).rows[0].n, (await b).rows[0].n], [0, 1, 1]);
    for (let i = 0; i < 2000; i++) events.publish("t", { keys: [`k${i}`] });
    const next = feed.since();
    lands.at(-1)?.();
    await until(() => lands.length === 3, "the third look");
    lands[2]();
    await next;
    assert.ok(looks[2].includes("all") && looks[2].length <= 500, `${looks[2].length} noted`);
    feed.stop();
  });

  test("a look that fails is said to the one who asks, keeps what moved, and the next ask reads it", async () => {
    const { w, feed } = small();
    w.fails = true;
    await assert.rejects(feed.since(), /no archive/);
    w.fails = false;
    assert.deepEqual([(await feed.since()).rows, w.looks.at(-1)], [[{ id: "x", n: 0 }], ["all"]]);
    feed.stop();
  });
});

const T = Date.now();
const MIN = 60_000;
/** @param {string} id @param {number} minutes @param {Record<string, any>} [o] */
const chat = (id, minutes, o = {}) => ({ id, title: `Chat ${id}`, kind: "interactive", project: "game", projectName: "game", cwd: "/w/game", lastAt: T - minutes * MIN, turns: 3, pinned: false, unread: false, ranOn: { model: "claude-opus-5-5" }, ...o });
/** @param {string} id @param {string} chain @param {string} status @param {number} minutes @param {Record<string, any>} [o] */
const turn = (id, chain, status, minutes, o = {}) => ({ id, kind: "agent-turn", status, startedAt: T - (minutes + 1) * MIN, endedAt: status === "running" ? null : T - minutes * MIN, events: 1, meta: { chain, model: "claude-opus-5-5" }, ...o });

/** A machine whose chats, runs, events and agents are what a test says, read by the feed in process and by the desktop's watch as the admin API answers them. */
function machine() {
  /** @type {{ chats: any[], runs: any[], events: Record<string, any[]>, agents: Record<string, any[]>, projects: any[], work: any, asks: Record<string, any[]>, cards: Record<string, any[]>, last: Record<string, any>, slow: Promise<void>, reads: number, lists: number, between: (() => void) | null, asked: string[], placed: [string, boolean][], known: boolean }} */
  const m = {
    chats: [],
    runs: [],
    events: {},
    agents: {},
    projects: [{ id: "game", name: "game", cwd: "/w/game" }],
    work: { holders: [], compacting: [], commands: [], comeBacks: [], idleWakes: [], wakesAgain: [], stretches: [], flows: [], appRuns: [] },
    asks: {},
    cards: {},
    last: {},
    // What git and the machine's load wait for.
    slow: Promise.resolve(),
    reads: 0,
    lists: 0,
    // Between two pages of the list; the chats whose asks were read; the folders git was asked, and whether as they are now.
    between: null,
    asked: [],
    placed: [],
    // Whether git has read the projects' remotes within the first wait.
    known: true,
  };
  const listed = (/** @type {any} */ o) => {
    m.reads++;
    if (o.offset) m.between?.();
    return o.ids ? m.chats.filter((c) => o.ids.includes(c.id)) : m.chats.slice(o.offset || 0, (o.offset || 0) + o.limit);
  };
  const bus = createEventBus();
  const reads = createFeedReads({
    memory: { archive: { pausedChats: () => [] } },
    runs: /** @type {any} */ ({
      listRuns: () => (m.lists++, [...m.runs]),
      getRun: () => null,
      events: (/** @type {string} */ id, /** @type {any} */ o) => ({ events: (m.events[id] || []).filter((e) => e.n > o.since && o.types.includes(e.type)).slice(0, o.limit) }),
    }),
    sessions: { besideFacts: (/** @type {string} */ id) => ({ busy: false, last: m.last[id] || null }) },
    subagents: { list: (/** @type {string} */ id) => m.agents[id] || [], atWork: () => Object.keys(m.agents) },
    listed: /** @type {any} */ ({ sessions: (/** @type {string} */ _q, /** @type {any} */ o) => structuredClone(listed(o)), projects: () => [...m.projects], projectsWithRemotes: async (/** @type {any[]} */ rows, wait = 0) => rows.map((p) => (m.known || wait === Infinity ? { ...p, remoteKey: "github.com/o/game" } : p)) }),
    atWork: () => m.work,
    asksIn: (chain) => (m.asked.push(chain), m.asks[chain] || []),
    cardsIn: (chain) => m.cards[chain] || [],
    cardChats: () => Object.keys(m.cards),
    place: (folder, _apart, now) => (m.placed.push([folder, now]), m.slow).then(() => ({ ok: true, place: folder, branch: "topic", main: "main", head: "abc", base: "main", cwd: folder })),
    load: () => m.slow.then(() => ({ at: T, cpu: { count: 8, busyPercent: 12.34 }, memory: { availableBytes: 7_999_999_999, totalBytes: 16_000_000_000, pressure: null }, disks: null })),
    rules: FEED_RULES,
    now: () => T,
  });
  const feed = createChatFeed({ events: bus, ...reads, gapMs: 5 });
  /** The same machine's admin API. @param {string} path */
  const call = async (path) => {
    const u = new URL(`http://x${path}`);
    const [, area, id] = u.pathname.split("/");
    const q = u.searchParams;
    if (u.pathname === "/memory/sessions") return { sessions: structuredClone(listed({ ids: q.get("ids")?.split(",") ?? null, offset: Number(q.get("offset")) || 0, limit: Number(q.get("limit")) })) };
    if (u.pathname === "/memory/projects") return { projects: m.projects };
    if (u.pathname === "/runs") return { runs: structuredClone(m.runs) };
    if (u.pathname === "/sessions/holders") return structuredClone(m.work);
    if (area === "runs") return { events: (m.events[id] || []).filter((e) => e.n > Number(q.get("since"))) };
    if (area === "sessions") return { subagents: structuredClone(m.agents[id] || []) };
    return {};
  };
  return { m, bus, feed, reads, call };
}

/** The feed once what is read behind its first look has landed: the branches, the remotes, the load. @param {ReturnType<typeof createChatFeed>} feed */
async function settled(feed) {
  let last = await feed.since();
  await until(async () => {
    const was = last.version;
    last = await feed.since();
    return ofKind(last.rows, "load").length > 0 && ofKind(last.rows, "chat:").every((c) => c.runsOn || (c.branch && c.remoteKey)) && last.version === was;
  }, "the slow reads");
  return last;
}

const RECORDED = [
  { type: "round-start", round: 1 },
  { type: "tool-start", round: 1, id: "t1", name: "bash", card: { kind: "bash", command: "node render.mjs" } },
  { type: "text", text: "moves no row" },
  { type: "tool-end", id: "t1" },
  { type: "round-start", round: 2 },
  { type: "tool-start", round: 2, id: "t2", name: "read", card: { kind: "read", path: "src/a.js" } },
  { type: "tool-start", round: 2, id: "t3", name: "read", card: { kind: "read", path: "src/b.js" } },
  { type: "tool-end", id: "t2" },
  { type: "ask", id: "q1", kind: "question", question: "Which pipeline?", ts: T - MIN / 2 },
  { type: "ask-end", id: "q1" },
  { type: "turn-state", to: "waiting", why: "model" },
].map((e, i) => ({ n: i + 1, ...e }));

test("a look finds what waits in every chat: a card in one where nothing runs, and an ask that one just told of", async () => {
  const { m, bus, feed } = machine();
  m.chats = [chat("quiet", 1), chat("told", 2)];
  m.cards.quiet = [{ id: "side.quiet.7", at: 7, side: { at: 7, tasks: [] } }];
  m.asks.told = [{ id: "r1", kind: "question", from: "chat", tool: "ask", question: "Which?", options: [], words: true, at: T }];
  feed.listen(() => {});
  bus.publish("turns", { type: "ask", chainId: "told", id: "r1", open: true });
  const { rows } = await feed.since();
  assert.deepEqual([...ofKind(rows, "ask:"), ...ofKind(rows, "card:")].map((r) => r.id), ["ask:r1", "card:side.quiet.7"]);
  feed.stop();
});

test("the same recorded events give the same Now: this machine's page's rules, the desktop's watch and the feed, step by step", async () => {
  const { m, bus, feed, call } = machine();
  m.chats = [chat("goes", 1), chat("asks", 2), chat("failed", 3, { unread: true }), chat("done", 4, { unread: true }), chat("rest", 5)];
  const agent = { id: "sa_1", runId: "s1", origin: "agent", status: "running", card: { tag: "builder", name: "Builder" }, description: "bakes the probes", startedAt: T - 2 * MIN, exchanges: [{ description: "bakes the probes", startedAt: T - 2 * MIN }] };
  m.agents.goes = [agent];
  m.runs = [turn("r1", "goes", "running", 0, { events: 0 }), turn("r2", "asks", "paused", 2), { id: "s1", kind: "subagent", status: "running", startedAt: T - 2 * MIN, endedAt: null, events: 1, meta: { chain: "goes" } }, turn("r3", "failed", "error", 3, { summary: { error: "out of memory" } }), turn("r4", "done", "done", 4)];
  m.events.r1 = [];
  m.events.r2 = [{ n: 1, type: "ask", kind: "question", id: "a1", question: "Which render pipeline?", ts: T - MIN }];
  const watch = createWatch({ call, now: () => T, desk: false });
  /** @type {Map<string, any>} */
  const kept = new Map();
  let version = "";
  for (let i = 0; i <= RECORDED.length; i++) {
    if (i) {
      m.events.r1.push(RECORDED[i - 1]);
      m.runs[0].events = i;
      bus.publish("runs", { type: "run-moved", id: "r1", kind: "agent-turn", chain: "goes", status: "running", events: i });
    }
    const answer = await feed.since(version);
    assert.equal(answer.whole, i === 0);
    version = answer.version;
    take(kept, answer);
    const look = /** @type {any} */ (await watch.look());
    for (const group of ["needs", "works", "done"]) {
      const rows = ofKind(kept.values(), "now:").filter((r) => r.group === group).sort((a, b) => b.at - a.at).map(({ id: _, ...r }) => r);
      assert.deepEqual(rows, JSON.parse(JSON.stringify(look.rows[group])), `${group} after ${i} events`);
    }
  }
  assert.match(JSON.stringify([...kept.values()]), /Which render pipeline\?/);
  feed.stop();
});

// (fails before: yes — the owner's of 2027-01-01: three threads whose agents waited for their commands read finished in
// the MacBook's bar, and at work on the iPhone)
test("what works beside the runs is in Now as the page has it, in the desktop's watch too: a holder, commands, a stretch, a compaction, a flow, a button", async () => {
  const { m, bus, feed, call } = machine();
  m.chats = [chat("held", 1), chat("cmds", 2), chat("room", 3), chat("flows", 4), chat("copy", 5), chat("waits", 6, { unread: true })];
  m.runs = [turn("r1", "waits", "done", 6)];
  m.work = {
    holders: [{ chainId: "held", client: "harness", since: T - MIN }, { chainId: "not listed", since: T }],
    commands: [{ chainId: "cmds", commands: [{ id: "c1", command: "npm test", startedAt: T - MIN }] }, { chainId: "waits", commands: [{ id: "c2", command: "node town.mjs", startedAt: T - 7 * MIN }] }],
    stretches: [{ chainId: "held", since: T - 9 * MIN, waits: null }, { chainId: "waits", since: T - 30 * MIN, waits: { commands: 1, agents: 0, tasks: 0, results: 0, checks: 0, threads: 0 } }],
    compacting: [{ chainId: "room", progress: { door: "compact", since: T - MIN } }, { chainId: "copy", progress: { door: "copy", since: T - MIN } }],
    flows: [{ chainId: "flows", id: "f1", state: "running", line: "Flow · step 1 of 3", asks: false, at: T - MIN }],
    comeBacks: [], idleWakes: [], wakesAgain: [],
    appRuns: [{ project: "game", projectName: "game", name: "shop", title: "Shop", label: "Build", by: null, startedAt: T - MIN }],
  };
  const by = new Map(m.chats.map((c) => [c.id, { title: c.title, project: "game", when: c.lastAt, unread: !!c.unread, ranOn: c.ranOn, where: null, apart: null }]));
  const page = nowRows({
    runs: m.runs, folds: new Map(), threads: new Map(), chats: (c) => by.get(c) || null, unread: new Set(["waits"]), now: T,
    holders: new Map([["held", m.work.holders[0]]]), commands: new Map(m.work.commands.map((c) => [c.chainId, c.commands])), stretches: new Map(m.work.stretches.map(({ chainId, ...s }) => [chainId, s])),
    compacting: new Map([["room", { at: T - MIN }]]), flows: new Map([["flows", m.work.flows]]), apps: m.work.appRuns,
  });
  const rows = (/** @type {any} */ a) => ofKind(a.rows, "now:").map(({ id: _, ...r }) => r);
  const first = await feed.since();
  assert.deepEqual(rows(first), JSON.parse(JSON.stringify([...page.needs, ...page.works, ...page.done])));
  assert.deepEqual(rows(first).map((r) => r.chain).sort(), ["", "cmds", "flows", "held", "room", "waits"]);
  assert.match(rows(first).find((r) => r.chain === "waits").fact, /^waiting for 1 command/);
  const { rows: there } = /** @type {any} */ (await createWatch({ call, now: () => T }).look());
  assert.deepEqual(JSON.parse(JSON.stringify([...there.needs, ...there.works, ...there.done])), rows(first));
  const { version } = await settled(feed);
  // A compaction's many words of its own progress are one move at its start and one at its end.
  m.work = { ...m.work, compacting: [] };
  bus.publish("compactions", { type: "compaction-progress", chainId: "room", progress: { door: "compact" } });
  assert.deepEqual((await feed.since(version)).gone, ["now:chat:room"]);
  const at = feed.version();
  for (let i = 0; i < 5; i++) bus.publish("compactions", { type: "compaction-progress", chainId: "room", progress: { percent: i } });
  assert.equal((await feed.since(at)).version, at);
  feed.stop();
});

test("a chat pinned, named, archived, asked and finished moves its rows and no other's; its last words come with it", async () => {
  const { m, bus, feed } = machine();
  m.chats = Array.from({ length: 30 }, (_, i) => chat(`c${i}`, i + 1));
  let land = () => {};
  m.slow = new Promise((r) => void (land = r));
  const { version, rows } = await feed.since();
  assert.deepEqual([ofKind(rows, "chat:").length, ofKind(rows, "project:").length, ofKind(rows, "spaces").length], [30, 1, 1]);
  assert.deepEqual(ofKind(rows, "load"), [], "no row waits for git or for the load");
  land();
  const whole = await settled(feed);
  const [game] = ofKind(whole.rows, "project:");
  assert.deepEqual([game.remoteKey, ofKind(whole.rows, "chat:")[0].remoteKey], ["github.com/o/game", "github.com/o/game"]);
  assert.deepEqual(ofKind(whole.rows, "load")[0].cpu, { count: 8, busyPercent: 12 });
  assert.notEqual(whole.version, version);
  let at = whole.version;
  /** What moved since the last ask, by id. */
  const moved = async () => {
    const a = await feed.since(at);
    at = a.version;
    return { ids: a.rows.map((r) => r.id).sort(), gone: a.gone, rows: a.rows };
  };
  const reads = m.reads;
  m.chats[3].pinned = true;
  bus.publish("settings", { type: "settings", chainId: "c3", hash: "x" });
  const pinned = await moved();
  assert.deepEqual([pinned.ids, pinned.rows[0].pinned], [["chat:c3"], true]);
  assert.equal(m.reads, reads + 1, "its row alone is read again, never the list");
  m.asks.c4 = [{ id: "r9.q1", kind: "question", from: "coding-agent", runId: "r9", tool: "ask", question: "Which one?", options: [{ id: "a", label: "A" }], words: true, at: T, form: { kind: "question", big: "x".repeat(20_000) } }];
  m.agents.c4 = [];
  bus.publish("turns", { type: "ask", chainId: "c4", id: "r9.q1", open: true });
  const asked = await moved();
  assert.deepEqual([asked.ids, asked.rows[0].chain, asked.rows[0].ask.formApart, asked.rows[0].ask.form], [["ask:r9.q1"], "c4", true, undefined], "a form past what a list carries is read with the chat");
  // Its chat's next model or mode is part of what an ask says.
  m.asks.c4 = [{ ...m.asks.c4[0], readOnly: true }];
  bus.publish("settings", { type: "settings", chainId: "c4", hash: "x" });
  assert.deepEqual((await moved()).rows.map((r) => [r.id, r.ask.readOnly]), [["ask:r9.q1", true]]);
  m.asks.c4 = [];
  bus.publish("turns", { type: "ask", chainId: "c4", id: "r9.q1", open: false });
  assert.deepEqual((await moved()).gone, ["ask:r9.q1"]);
  // A permission's card, and a diff past what a list carries.
  const wide = { changes: [{ file: "a.txt", patch: "x".repeat(20_000) }] };
  m.asks.c4 = [{ id: "r9", kind: "permission", from: "chat", tool: "write", question: "Write a.txt?", options: [], words: true, at: T, judged: { offer: { tool: "write", shape: ".txt" } } }, { id: "s1.1", kind: "permission", from: "s1", tool: "write", question: "Write a.txt?", options: [], words: true, at: T, judged: wide }];
  bus.publish("turns", { type: "ask", chainId: "c4", id: "r9", open: true });
  assert.deepEqual((await moved()).rows.map((r) => [r.id, r.ask.judged, r.ask.formApart]), [["ask:r9", { offer: { tool: "write", shape: ".txt" } }, undefined], ["ask:s1.1", undefined, true]]);
  m.asks.c4 = [];
  // Sub-agents held for a yes, and tasks offered side by side: a card's row, gone once it is answered.
  m.cards.c4 = [{ id: "hl_1", at: T, held: { id: "hl_1", until: T + MIN } }];
  bus.publish("subagents", { type: "held", chainId: "c4", hold: {} });
  const held = await moved();
  assert.deepEqual([held.rows, held.gone.sort()], [[{ id: "card:hl_1", chain: "c4", card: { at: T, held: { id: "hl_1", until: T + MIN } } }], ["ask:r9", "ask:s1.1"]]);
  m.cards.c4 = [{ id: "side.c4.7", at: 7, side: { at: 7, tasks: [] } }];
  bus.publish("graph", { type: "graph", chainId: "c4", graph: { offer: { at: 7 } } });
  const offered = await moved();
  assert.deepEqual([offered.ids, offered.gone], [["card:side.c4.7"], ["card:hl_1"]]);
  const looked = m.asked.length;
  bus.publish("graph", { type: "graph", chainId: "c4", graph: { offer: { at: 7 }, rev: 2 } });
  bus.publish("graph", { type: "graph", chainId: "c1", graph: {} });
  assert.deepEqual([(await moved()).ids, m.asked.length], [[], looked], "a graph that moves otherwise reads nothing");
  m.cards.c4 = [];
  bus.publish("graph", { type: "graph", chainId: "c4", graph: {} });
  assert.deepEqual((await moved()).gone, ["card:side.c4.7"]);
  Object.assign(m.chats[5], { unread: true, turns: 4 });
  m.last.c5 = { n: 4, text: `All green.\n${"y".repeat(1000)}`, endedAt: T, failed: false, stopped: false };
  bus.publish("turns", { type: "turn", chainId: "c5", holder: null });
  const ended = await moved();
  assert.deepEqual(ended.ids, ["chat:c5", "end:c5", "now:chat:c5"]);
  const end = ofKind(ended.rows, "end:")[0];
  assert.deepEqual([end.turn, end.text.length <= 400, end.text.startsWith("All green."), "failed" in end], [4, true, true, false]);
  m.chats.splice(3, 1);
  bus.publish("settings", { type: "settings", chainId: "c3", archived: true });
  assert.deepEqual((await moved()).gone, ["chat:c3"]);
  // A chat in a new folder brings its project; one whose record cannot be read leaves out its own words alone.
  m.projects.push({ id: "site", name: "site", cwd: "/w/site" });
  m.chats.unshift(chat("new", 0, { project: "site", projectName: "site", cwd: "/w/site", unread: true }));
  Object.defineProperty(m.last, "new", { get: () => { throw new Error("its record is torn"); } });
  bus.publish("turns", { type: "sessions-moved", chainIds: ["new"] });
  const fresh = await moved();
  assert.deepEqual(fresh.ids.filter((id) => !id.startsWith("load")), ["chat:new", "now:chat:new", "project:site"]);
  await until(async () => (await feed.since()).rows.find((r) => r.id === "chat:new")?.remoteKey && (await feed.since()).rows.find((r) => r.id === "chat:new")?.branch, "its branch and its remote");
  await moved();
  const lists = m.lists;
  for (let i = 0; i < 9; i++) bus.publish("runs", { type: "run-moved", id: "s9", kind: "subagent", chain: "c4", status: "running", events: i });
  bus.publish("subagents", { type: "subagent-progress", chainId: "c4", id: "sa_1", progress: { round: 4 } });
  assert.deepEqual(await moved(), { ids: [], gone: [], rows: [] });
  for (let i = 0; i < 9; i++) bus.publish("runs", { type: "run-moved", id: "s9", kind: "subagent", chain: "c4", status: "running", events: 9 + i });
  assert.deepEqual([await moved(), m.lists], [{ ids: [], gone: [], rows: [] }, lists + 1], "a sub-agent's run lists the runs as it begins, and nothing for all it says after");
  feed.stop();
});

test("what moves another row than its own is told too: an archived lead's threads, a question let go, a Space's button, a late ask", async () => {
  const { m, bus, feed } = machine();
  m.known = false;
  m.chats = [chat("lead", 1), chat("thread", 2, { threadOf: "lead" }), chat("asks", 3), chat("other", 4)];
  m.runs = [turn("r1", "asks", "running", 0, { events: 1 })];
  m.events.r1 = [{ n: 1, type: "round-start", round: 1 }];
  let { version, rows } = await settled(feed);
  assert.equal(ofKind(rows, "project:")[0].remoteKey, "github.com/o/game", "a remote git was slow to read is said once it has it");
  const moved = async () => {
    const a = await feed.since(version);
    version = a.version;
    return a;
  };
  m.chats.shift();
  Object.assign(m.chats[0], { threadUnder: null, threadOfName: "Chat lead" });
  bus.publish("settings", { type: "settings", chainId: "lead", archived: true });
  const archived = await moved();
  assert.deepEqual([archived.gone, archived.rows.map((r) => [r.id, r.threadOfName])], [["chat:lead"], [["chat:thread", "Chat lead"]]]);
  m.chats.unshift(chat("lead", 1));
  m.chats[1] = chat("thread", 2, { threadOf: "lead" });
  bus.publish("settings", { type: "settings", chainId: "lead", archived: false });
  assert.deepEqual((await moved()).rows.map((r) => [r.id, r.threadOfName]).sort(), [["chat:lead", undefined], ["chat:thread", undefined]]);
  // A turn that asks and ends at once waits as its question says, though its earlier steps were read already.
  m.events.r1.push({ n: 2, type: "ask", kind: "question", id: "a1", question: "Which render pipeline?", ts: T });
  Object.assign(m.runs[0], { status: "paused", endedAt: T, events: 2 });
  m.asks.asks = [{ id: "r1", kind: "question", from: "chat", runId: "r1", tool: "ask", question: "Which render pipeline?", options: [], words: true, at: T }];
  bus.publish("runs", { type: "run-moved", id: "r1", kind: "agent-turn", chain: "asks", status: "paused", events: 2 });
  bus.publish("turns", { type: "turn", chainId: "asks", holder: null });
  m.asked = [];
  const asked = await moved();
  assert.match(asked.rows.find((r) => r.id === "now:chat:asks")?.fact, /Which render pipeline\?/);
  assert.deepEqual([m.asked, asked.rows.some((r) => r.id === "ask:r1")], [["asks"], true], "its asks alone are read");
  m.runs = [];
  m.asks = {};
  bus.publish("compactions", { type: "question-over", chainId: "asks", why: "lapsed" });
  assert.deepEqual((await moved()).gone.sort(), ["ask:r1", "now:chat:asks"]);
  m.work = { ...m.work, appRuns: [{ project: "game", projectName: "game", name: "shop", title: "Shop", label: "Build", by: null, startedAt: T }] };
  bus.publish("space", { type: "space", project: "game", dashboard: "shop" });
  assert.deepEqual((await moved()).rows.map((r) => r.id).sort(), ["now:app:shop", "spaces"]);
  feed.stop();
});

test("a chat archived while the list is read leaves out no other; a folder read again by its age is read as it is now", async () => {
  const { m, reads } = machine();
  m.chats = Array.from({ length: 450 }, (_, i) => chat(`c${i}`, i + 1));
  const poke = () => {};
  const all = await reads.look(new Set(["all"]), poke);
  assert.equal(all.chats.length, 450);
  await until(() => m.placed.length > 0, "the first branches");
  m.between = () => {
    m.between = null;
    m.chats.shift();
  };
  const again = await reads.look(new Set(["chats"]), poke);
  assert.ok(again.chats.some((c) => c.chain === "c200"), "the one that moved up a row between the pages");
  const left = await reads.look(new Set(["chat:c0"]), poke);
  assert.deepEqual([left.chats.length, left.chats.some((c) => c.chain === "c0")], [449, false], "its own event takes the archived one away");
  assert.ok(m.placed.every(([, now]) => !now), "never read: as git last read it");
  await until(async () => {
    m.placed = [];
    await reads.look(new Set(["places"]), poke);
    return m.placed.some(([, now]) => now);
  }, "read anew");
});

test("the phone reads a machine's rows by the page's own reader of another machine", async () => {
  const { m, feed } = machine();
  m.chats = [chat("a", 1, { unread: true }), chat("b", 2, { pinned: true, threadOf: "a" }), chat("far", 3, { there: { state: "works", chat: "z1", machine: { id: "ab12cd34", name: "Mac" } } })];
  const { rows } = await feed.since();
  const in_ = (/** @type {string} */ group) => ofKind(rows, "now:").filter((r) => r.group === group);
  const pc = readDesk({ here: { id: "phone", name: "Phone" }, machines: [{ id: "pc", name: "PC", status: "online", flags: ["feed"], rows: { needs: in_("needs"), works: in_("works"), done: in_("done") }, recent: ofKind(rows, "chat:") }] })?.machines[0];
  assert.deepEqual(pc?.rows.done.map((r) => [r.key, r.title, r.there.chain]), [["m:pc/chat:a", "Chat a", "a"]]);
  assert.deepEqual(pc?.recent.map((c) => [c.key, c.pinned, c.threadOf]), [["m:pc/chat:a", false, null], ["m:pc/chat:b", true, "m:pc/chat:a"], ["m:pc/chat:far", false, null]]);
  assert.equal(pc?.recent[2].runsOn?.state, "works", "a thread that runs on another machine says where, in its own row alone");
  feed.stop();
});

/** A call of another machine's page: what its proxy names. */
const FAR = { "x-forwarded-for": "100.64.0.9" };
/** @param {number} port @param {string} path @param {{ method?: string, body?: any, headers?: Record<string, string> }} [o] @returns {Promise<{ status: number, headers: any, json: any }>} */
const ask = (port, path, { method = "GET", body, headers = {} } = {}) =>
  new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path, method, headers: { host: `127.0.0.1:${port}`, "content-type": "application/json", ...headers } }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve({ status: res.statusCode || 0, headers: res.headers, json: JSON.parse(text || "null") }));
    });
    req.on("error", reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
/** A device paired here and claimed from another machine: its headers. @param {number} port @param {"full" | "view"} scope */
const paired = async (port, scope) => {
  const { json } = await ask(port, "/api/remote/pair", { method: "POST", body: { scope } });
  const claimed = await ask(port, "/api/remote/claim", { method: "POST", body: { code: json.code, name: `a ${scope} device` }, headers: { ...FAR, origin: `http://127.0.0.1:${port}` } });
  assert.equal(claimed.status, 200);
  return { ...FAR, cookie: String(claimed.headers["set-cookie"]?.[0] || "").split(";")[0] };
};
/** The feed on a socket, as a phone holds it: its rows after each answer. @param {string} base @param {string} [since] */
async function phone(base, since) {
  const ws = new WebSocket(`${base.replace(/^http/, "ws")}/api/runs/socket`);
  /** @type {{ got: any[], rows: Map<string, any>, version: string, close: () => void, send: (msg: any) => void }} */
  const p = { got: [], rows: new Map(), version: "", close: () => ws.close(), send: (msg) => ws.send(JSON.stringify(msg)) };
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data));
    p.got.push(m);
    if (!m.feed) return;
    take(p.rows, m.feed);
    p.version = m.feed.version;
  };
  await new Promise((resolve, reject) => Object.assign(ws, { onopen: resolve, onerror: reject }));
  p.send({ op: "feed", key: "f", since });
  await until(() => p.version, "the first answer");
  return p;
}

describe("against the app", () => {
  /** @type {any} */ let t;
  /** @type {string[]} */ const ids = [];
  before(async () => {
    t = await startApp({ memory: true });
    for (let i = 0; i < 3; i++) ids.push((await (await t.api("/api/sessions", { method: "POST", body: { cwd: t.dataDir, model: "m-1" } })).json()).id);
  });
  after(async () => {
    await t?.stop();
  });

  test("a phone follows it on its socket: a turn, its end, a pin, a delete; and from the version it left at after a gap", async () => {
    const p = await phone(t.url);
    assert.deepEqual(ofKind(p.rows.values(), "chat:").map((c) => c.chain).sort(), [...ids].sort());
    assert.equal(p.got[0].feed.whole, true);
    t.app.runs.startRun({ id: "feed_r1", kind: "agent-turn", title: "t", meta: { chain: ids[0], model: "m-1" } });
    await until(() => p.rows.get(`now:chat:${ids[0]}`)?.group === "works", "the turn");
    t.app.events.publish("run:feed_r1", { type: "round-start", round: 1 });
    t.app.events.publish("run:feed_r1", { type: "tool-start", round: 1, id: "t1", name: "bash", card: { kind: "bash", command: "npm test" } });
    await until(() => /step 1/.test(p.rows.get(`now:chat:${ids[0]}`)?.fact), "what it does");
    const left = p.version;
    p.close();
    // Away: its turn ends, another chat is pinned, a third deleted.
    t.app.runs.endRun("feed_r1", { status: "done" });
    assert.equal((await t.api(`/api/sessions/${ids[1]}/settings`, { method: "PATCH", body: { patch: { display: { pinned: true } } } })).status, 200);
    assert.equal((await t.api(`/api/memory/sessions/${ids[2]}/delete`, { method: "POST", body: {} })).status, 200);
    assert.equal((await t.api(`/api/memory/sessions/${ids[2]}/delete`, { method: "POST", body: {} })).status, 404, "asked again, it is gone");
    const back = await phone(t.url, left);
    try {
      const first = back.got[0].feed;
      assert.equal(first.whole, false);
      assert.deepEqual(first.gone, [`chat:${ids[2]}`]);
      assert.equal(first.rows.find((/** @type {any} */ r) => r.id === `now:chat:${ids[0]}`)?.group, "done", "its turn's end, seen by nobody yet");
      assert.equal(first.rows.find((/** @type {any} */ r) => r.id === `chat:${ids[1]}`)?.pinned, true);
      assert.ok(first.rows.length < 5, `only what moved: ${first.rows.map((/** @type {any} */ r) => r.id)}`);
      const now = await (await t.api("/api/feed")).json();
      assert.deepEqual([...take(new Map(p.rows), first).keys()].filter((id) => id !== "load").sort(), now.rows.map((/** @type {any} */ r) => r.id).filter((/** @type {string} */ id) => id !== "load").sort(), "the rows it kept and what it was told are every row there is");
      // A stop lets the feed go; a version of no start here is answered whole.
      back.send({ op: "stop", key: "f" });
      back.send({ op: "feed", key: "g", since: "0badc0de.7" });
      await until(() => back.got.some((m) => m.key === "g"), "the second follow");
      assert.equal(back.got.find((m) => m.key === "g").feed.whole, true);
    } finally {
      back.close();
    }
  });

  test("every device of the person's reads it, a view-only one too; another machine's agents do not", async () => {
    const port = new URL(t.url).port;
    for (const scope of /** @type {const} */ (["full", "view"])) {
      const r = await ask(Number(port), "/api/feed", { headers: await paired(Number(port), scope) });
      assert.deepEqual([r.status, r.json.whole], [200, true], scope);
    }
    assert.equal((await ask(Number(port), "/api/feed", { headers: { ...FAR, cookie: "filament_device=nobody" } })).status, 403, "a stranger");
    const { VIEW_ROUTES, AGENT_ROUTES } = await import("../src/http/admin/remote.js");
    assert.ok(VIEW_ROUTES.includes("/feed"));
    assert.doesNotMatch(JSON.stringify(AGENT_ROUTES), /\/feed/);
  });
});

test("two thousand chats and fourteen turns at work cost a server a small part of one core, and a phone little to be told", async () => {
  const t = await startApp({ memory: true });
  try {
    const archive = /** @type {any} */ (t.app.memory.archive);
    for (let i = 0; i < 2000; i++) {
      const c = archive.chainForKey(`k${i}`, { cwd: `/w/p${i % 20}`, client: "harness", model: "m-1", kind: "interactive" });
      archive.setTitle?.(c.id, `Chat number ${i}`);
    }
    const chains = archive.listChains({ limit: 14 }).map((/** @type {any} */ c) => c.id);
    chains.forEach((/** @type {string} */ chain, /** @type {number} */ i) => t.app.runs.startRun({ id: `busy${i}`, kind: "agent-turn", title: "t", meta: { chain, model: "m-1" } }));
    const p = await phone(t.url);
    await until(() => p.rows.has("load") && ofKind(p.rows.values(), "now:").length === 14, "every row");
    assert.equal(ofKind(p.rows.values(), "chat:").length, 500, "the newest, as another machine's app lists them");
    const told = p.got.length;
    // Fourteen turns, each a round and a call five times a second for four seconds, as busy agents are.
    const cpu = process.cpuUsage();
    const at = Date.now();
    for (let round = 1; Date.now() - at < 4000; round++) {
      for (let i = 0; i < 14; i++) {
        t.app.events.publish(`run:busy${i}`, { type: "round-start", round });
        t.app.events.publish(`run:busy${i}`, { type: "tool-start", round, id: `t${round}`, name: "bash", card: { kind: "bash", command: `node step-${round}.mjs` } });
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    const { user, system } = process.cpuUsage(cpu);
    const share = (user + system) / 1000 / (Date.now() - at);
    const frames = p.got.slice(told);
    const bytes = frames.reduce((n, m) => n + JSON.stringify(m).length, 0);
    assert.ok(share < 0.2, `the whole server took ${Math.round(share * 100)}% of a core`);
    assert.ok(frames.length <= 10, `${frames.length} frames in four seconds`);
    assert.ok(bytes / frames.length < 14 * 1000, `${Math.round(bytes / frames.length)} characters a frame`);
    p.close();
  } finally {
    await t.stop();
  }
});
