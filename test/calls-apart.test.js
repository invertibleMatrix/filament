// @ts-check
// An ended turn's read leaves its sub-agents' own calls out (services/runs.js `calls: "apart"`; the owner's of 11-17:
// one turn's 29,521 calls were 54 of its log's 64 MB): each row counts them as its run did, and the agent's thread reads
// them from its own run. The oracle is the whole read, aligned, its calls then let go of (labels.js `leaveCallsApart`),
// as a turn the page followed to its end lets go of them — a call with pictures, or with no end, stays all the same, and
// the run's end marks what it marked.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRunLog, RUN_DISK } from "../src/services/runs.js";
import { createEventBus } from "../src/services/events.js";
import { runRoutes } from "../src/http/admin/runs.js";
import { createRouter } from "../src/http/router.js";
import { alignEvents, leaveCallsApart } from "../src/ui/harness/lib/labels.js";
import { roundRows } from "../src/ui/harness/conversation/tools/render.js";
import { askedState } from "../src/ui/harness/conversation/agent-card.js";
import { removeDirs } from "./helpers/wait.js";
import { stubDocument } from "./helpers/dom-stub.js";

/** @type {string[]} */
const made = [];
after(() => removeDirs(...made.reverse()));

/** A run log in a folder of its own, writing through `disk` where one is given. @param {any} [knobs] @param {any} [disk] */
const logOf = (knobs = {}, disk = undefined) => {
  const data = mkdtempSync(join(tmpdir(), "filament-calls-apart-"));
  made.push(data);
  const bus = createEventBus();
  const config = () => ({ observability: { runEvents: { persist: true, retentionDays: 3650, maxPerRun: 20000, keepRuns: 50, ...knobs } } });
  return { data, bus, config, runs: createRunLog({ events: bus, dataDir: data, config, disk }) };
};
/**
 * A run of `events`, ended as `end` says (none: still running): → once its file holds them.
 * @param {any} log @param {string} id @param {any[]} events @param {string | null} [end]
 */
const record = async (log, id, events, end = "done") => {
  log.runs.startRun({ id, kind: "agent-turn", meta: {} });
  for (const e of events) log.bus.publish(`run:${id}`, e);
  if (end) log.runs.endRun(id, { status: end });
  await log.runs.settled();
};
/**
 * Every page of a read, `limit` at a time, as the page reads them; each page but the last full.
 * @param {any} runs @param {string} id @param {any} opts @param {number} limit
 */
const readAll = (runs, id, opts, limit) => {
  /** @type {any[]} */
  const out = [];
  for (let since = 0; ;) {
    const page = runs.events(id, { since, limit, ...opts });
    out.push(...page.events);
    const last = Number(page.events.at(-1)?.n) || 0;
    if (page.events.length < limit || last <= since) return out;
    since = last;
  }
};
/** What an alignment holds of each round's calls and their sub-agents', each sub's count among it. @param {any} aligned */
const callsOf = (aligned) => [...aligned.byRound].map(([r, c]) => [r, [...c.tools]]);
/** The ended run read apart, aligned. @param {any} runs @param {string} id @param {number} limit */
const readApart = (runs, id, limit) => alignEvents(readAll(runs, id, { calls: "apart" }, limit));
/** The ended run read whole and aligned, its calls then let go of. @param {any} runs @param {string} id */
const wholeLetGo = (runs, id) => {
  const aligned = alignEvents(readAll(runs, id, {}, 5000));
  leaveCallsApart(aligned);
  return aligned;
};

/** A sub-agent's call's start and end. @param {string} parent @param {string} id @param {any} [end] @param {number} [round] */
const call = (parent, id, end = {}, round = 1) => [
  { type: "subagent-tool-start", round, parent, id, name: "read", args: `read ${id}`, card: { kind: "read", title: "Read", subject: `${id}.js` } },
  { type: "subagent-tool-end", round, parent, id, name: "read", ok: true, ms: 4, chars: 9, preview: `the words of ${id}`, ...end },
];
const started = (/** @type {string} */ parent, /** @type {string} */ id, round = 1) => call(parent, id, {}, round)[0];
/** Every way a sub-agent's calls come: two cards interleaved, a failure, a language server's errors, a call with pictures,
 *  one with no end, an end with no start, errors of an id never started, a background sub-agent left running whose
 *  call the run's end leaves unfollowed, a team's workers under one call, a held launch's other round, a card whose
 *  start the log lacks. */
const EVENTS = [
  { type: "round-start", round: 1, blocksBefore: 0 },
  { type: "tool-start", round: 1, id: "a1", name: "agent", args: { brief: "map the parser" } },
  { type: "subagent-start", round: 1, parent: "a1", agentId: "sa_1", exchange: 0, description: "map the parser", agent: "scout" },
  { type: "tool-start", round: 1, id: "a2", name: "agent", args: { brief: "watch the build" } },
  { type: "subagent-start", round: 1, parent: "a2", agentId: "sa_2", exchange: 0, description: "watch the build", agent: "scout", background: true },
  ...call("a1", "c1"),
  ...call("a2", "d1"),
  ...call("a1", "c2", { ok: false, preview: "no such file" }),
  { type: "subagent-tool-errors", round: 1, parent: "a1", id: "c1", lsp: { file: "c1.js", errors: 2 } },
  ...call("a1", "c3", { images: [{ ref: "pic-c3", mediaType: "image/png" }] }),
  started("a1", "c4"),
  { type: "subagent-tool-errors", round: 1, parent: "a1", id: "zz", lsp: { file: "zz.js", errors: 1 } },
  call("a1", "e9")[1],
  { type: "tool-end", round: 1, id: "a2", name: "agent", ok: true, ms: 10, chars: 5, preview: "launched" },
  started("a2", "d2"),
  { type: "subagent-end", round: 1, parent: "a1", agentId: "sa_1", ok: true, status: "done", ms: 900, rounds: 3, report: "mapped" },
  { type: "tool-end", round: 1, id: "a1", name: "agent", ok: true, ms: 900, chars: 6, preview: "mapped" },
  { type: "round-start", round: 2, blocksBefore: 0 },
  { type: "tool-start", round: 2, id: "t1", name: "agent", args: { brief: "a team" } },
  { type: "subagent-start", round: 2, parent: "t1", agentId: "w_1", exchange: 0, description: "worker one", agent: "scout", team: "k", role: "worker" },
  { type: "subagent-start", round: 2, parent: "t1", agentId: "w_2", exchange: 0, description: "worker two", agent: "scout", team: "k", role: "worker" },
  ...call("t1", "f1", {}, 2),
  ...call("t1", "f2", {}, 2),
  ...call("a1", "h1", {}, 5),
  { type: "round-start", round: 3, blocksBefore: 0 },
  { type: "tool-start", round: 3, id: "x1", name: "agent", args: { brief: "no start of its own" } },
  ...call("x1", "y1", {}, 3),
  { type: "tool-end", round: 2, id: "t1", name: "agent", ok: true, ms: 9, chars: 2, preview: "ok" },
  { type: "tool-end", round: 3, id: "x1", name: "agent", ok: true, ms: 9, chars: 2, preview: "ok" },
];

// (fails before: yes — `calls` was not read: every call came, every time)
test("the apart read is the whole read with its finished calls let go of, each row's count kept — every page full but the last", async () => {
  const log = logOf();
  await record(log, "run-a", EVENTS);
  for (const limit of [3, 7, 5000]) assert.deepEqual(callsOf(readApart(log.runs, "run-a", limit)), callsOf(wholeLetGo(log.runs, "run-a")), `pages of ${limit}`);
  const apart = readAll(log.runs, "run-a", { calls: "apart" }, 5000);
  const sent = apart.filter((e) => String(e.type).startsWith("subagent-tool")).map((e) => `${e.type.slice(14)} ${e.parent}/${e.id}`);
  assert.deepEqual(sent, ["start a1/c3", "end a1/c3", "start a1/c4", "start a2/d2", "start a1/h1", "end a1/h1", "start x1/y1", "end x1/y1"], "a picture's, no end's, another round's and a startless card's come whole");
  assert.deepEqual(
    apart.filter((e) => e.type === "subagent-start").map((e) => [e.agentId, e.callsApart]),
    [["sa_1", 5], ["sa_2", 2], ["w_1", 2], ["w_2", undefined]],
    "each card's count on its first start: the distinct ids its starts and ends name",
  );
  const whole = alignEvents(readAll(log.runs, "run-a", {}, 5000));
  const a2 = whole.byRound.get(1).tools.get("a2").sub;
  assert.deepEqual([a2.tools.get("d2").state, whole.byRound.get(1).tools.get("a1").sub.tools.get("c4").state], ["unfollowed", "cut"], "the oracle marks what the run's end marked");
  log.runs.close();
});

test("a paused end, then a done end, with a call unended at each, and calls after the end: the same as today's", async () => {
  const log = logOf();
  await record(log, "run-p", [...EVENTS.slice(0, 6), started("a1", "p1"), { type: "run-end", status: "paused" }, ...call("a1", "p2"), started("a1", "p3")]);
  log.bus.publish("run:run-p", call("a1", "late")[0]);
  log.bus.publish("run:run-p", call("a1", "late")[1]);
  await log.runs.settled();
  assert.deepEqual(callsOf(readApart(log.runs, "run-p", 4)), callsOf(wholeLetGo(log.runs, "run-p")));
  log.runs.close();
});

test("read whole: a run still running, a run with a line too large among its calls; a run kept in memory alone, or read from its file after a restart, apart", async () => {
  const log = logOf();
  await record(log, "run-live", EVENTS, null);
  assert.ok(readAll(log.runs, "run-live", { calls: "apart" }, 5000).every((e) => e.callsApart === undefined), "running: whole");
  const big = [...EVENTS.slice(0, 6), ...call("a1", "huge", { preview: "x".repeat(300 * 1024) }), ...call("a1", "c1")];
  await record(log, "run-big", big);
  const read = readAll(log.runs, "run-big", { calls: "apart" }, 5000);
  assert.deepEqual([read.length, read.some((e) => e.callsApart !== undefined)], [readAll(log.runs, "run-big", {}, 5000).length, false], "an envelope among its calls: whole");
  await log.runs.close();
  // After a restart the run is its file alone.
  const again = createRunLog({ events: createEventBus(), dataDir: log.data, config: log.config });
  const fresh = logOf();
  await record(fresh, "run-a", EVENTS);
  await fresh.runs.close();
  const reopened = createRunLog({ events: createEventBus(), dataDir: fresh.data, config: fresh.config });
  assert.ok(readAll(reopened, "run-a", { calls: "apart" }, 5000).some((e) => e.callsApart === 5), "its file alone: apart");
  assert.deepEqual(callsOf(readApart(reopened, "run-a", 6)), callsOf(wholeLetGo(reopened, "run-a")));
  reopened.close();
  again.close();
  // A file whose run never ended — its process gone —, read after a restart: whole.
  const cut = logOf();
  await record(cut, "run-open", EVENTS, null);
  await cut.runs.close();
  const after = createRunLog({ events: createEventBus(), dataDir: cut.data, config: cut.config });
  assert.ok(readAll(after, "run-open", { calls: "apart" }, 5000).every((e) => e.callsApart === undefined), "a file not over: whole");
  after.close();
  // A run its ring holds, in memory alone: whole, running or ended — and one whose ring let go of its first events.
  const mem = logOf({ persist: false, maxPerRun: 100 });
  await record(mem, "run-going", EVENTS, null);
  await record(mem, "run-m", EVENTS);
  const filler = (/** @type {number} */ n, /** @type {number} */ from) => Array.from({ length: n }, (_, i) => ({ type: "notice", round: 1, text: `filler ${from + i}` }));
  // Its launch and calls among what the ring still holds, its first events let go of.
  await record(mem, "run-holed", [...filler(100, 0), ...EVENTS.slice(0, 3), ...call("a1", "c1"), ...call("a1", "c2"), ...filler(10, 100), { type: "tool-end", round: 1, id: "a1", name: "agent", ok: true, ms: 9, chars: 2, preview: "ok" }]);
  assert.ok(mem.runs.events("run-holed", { since: 0 })?.events.some((e) => e.type === "subagent-start"), "the ring holds its launch");
  for (const id of ["run-going", "run-m", "run-holed"]) {
    const apart = mem.runs.events(id, { since: 0, calls: "apart" });
    assert.deepEqual(apart, mem.runs.events(id, { since: 0 }), `${id}: whole`);
  }
  assert.ok(mem.runs.events("run-holed", { since: 0 })?.gap, "its ring let go of its first events");
  mem.runs.close();
  // A run with no sub-agent, and one whose every call comes whole (pictures, no end): nothing to leave apart, whole.
  const none = logOf();
  await record(none, "run-none", [EVENTS[0], { type: "tool-start", round: 1, id: "r1", name: "read" }, { type: "tool-end", round: 1, id: "r1", name: "read", ok: true }]);
  await record(none, "run-kept", [...EVENTS.slice(0, 3), ...call("a1", "c3", { images: [{ ref: "pic", mediaType: "image/png" }] }), started("a1", "c4")]);
  for (const id of ["run-none", "run-kept"]) assert.deepEqual(none.runs.events(id, { since: 0, calls: "apart" }), none.runs.events(id, { since: 0 }), `${id}: whole`);
  none.runs.close();
  // A run whose file missed an event (its write failed) keeps its ring after its end: whole.
  let refuse = false;
  const missed = logOf({}, { ...RUN_DISK, write: (/** @type {any[]} */ ...a) => (refuse ? Promise.reject(new Error("the disk refused it")) : /** @type {any} */ (RUN_DISK.write)(...a)) });
  missed.runs.startRun({ id: "run-missed", kind: "agent-turn", meta: {} });
  for (const e of EVENTS.slice(0, 10)) missed.bus.publish("run:run-missed", e);
  await missed.runs.settled();
  refuse = true;
  missed.bus.publish("run:run-missed", { type: "notice", round: 1, text: "unwritable" });
  await missed.runs.settled();
  refuse = false;
  for (const e of EVENTS.slice(10)) missed.bus.publish("run:run-missed", e);
  missed.runs.endRun("run-missed", { status: "done" });
  await missed.runs.settled();
  assert.ok(!readFileSync(join(missed.data, "runs", "run-missed.jsonl"), "utf8").includes("unwritable"), "the file missed it");
  assert.deepEqual(missed.runs.events("run-missed", { since: 0, calls: "apart" }), missed.runs.events("run-missed", { since: 0 }), "its file missed an event: whole");
  missed.runs.close();
  // A file that starts past its run's first event, read after a restart: whole.
  const trim = logOf();
  await record(trim, "run-trim", EVENTS);
  await trim.runs.close();
  const file = join(trim.data, "runs", "run-trim.jsonl");
  writeFileSync(file, readFileSync(file, "utf8").split("\n").slice(2).join("\n"));
  const trimmed = createRunLog({ events: createEventBus(), dataDir: trim.data, config: trim.config });
  assert.ok(trimmed.events("run-trim", { since: 0 })?.gap, "its file starts past its first event");
  assert.deepEqual(trimmed.events("run-trim", { since: 0, calls: "apart" }), trimmed.events("run-trim", { since: 0 }), "whole");
  trimmed.close();
});

test("a run on file heard after its end: its facts read again as the file grows — a call started after the end comes whole, and apart once it ends", async () => {
  const log = logOf();
  await record(log, "run-g", EVENTS);
  const countOf = () => readAll(log.runs, "run-g", { calls: "apart" }, 5000).find((e) => e.agentId === "sa_1")?.callsApart;
  const sent = (/** @type {string} */ id) => readAll(log.runs, "run-g", { calls: "apart" }, 5000).filter((e) => e.id === id).map((e) => e.type);
  assert.equal(countOf(), 5);
  const [start, end] = call("a1", "late");
  log.bus.publish("run:run-g", start);
  await log.runs.settled();
  assert.deepEqual([countOf(), sent("late")], [6, ["subagent-tool-start"]], "started: whole, counted");
  log.bus.publish("run:run-g", end);
  await log.runs.settled();
  assert.deepEqual([countOf(), sent("late")], [6, []], "ended: apart");
  assert.deepEqual(callsOf(readApart(log.runs, "run-g", 5000)), callsOf(wholeLetGo(log.runs, "run-g")));
  log.runs.close();
});

test("the route: calls=apart as events() answers it; whole without it", async () => {
  const log = logOf();
  await record(log, "run-r", EVENTS);
  const call_ = createRouter(runRoutes(/** @type {any} */ ({ runs: log.runs, sseClients: new Set() })));
  /** @param {string} query */
  const ask = async (query) => {
    const path = "/runs/run-r/events";
    const m = call_("GET", path);
    assert.ok(m);
    let body = "";
    const res = { headersSent: false, writableEnded: false, setHeader() {}, getHeader() {}, writeHead() {}, write: (/** @type {string} */ c) => void (body += c), end: (/** @type {string} */ c = "") => void (body += c), on() {} };
    await m.handler(/** @type {any} */ ({ req: { headers: {}, method: "GET", socket: { remoteAddress: "127.0.0.1" }, on() {} }, res, url: new URL(`http://127.0.0.1${path}?${query}`), path, method: "GET", params: m.params }), /** @type {any} */ ({}));
    return JSON.parse(body).events;
  };
  assert.deepEqual(await ask("since=0&calls=apart"), log.runs.events("run-r", { since: 0, calls: "apart" })?.events);
  assert.deepEqual((await ask("since=0")).length, log.runs.events("run-r", { since: 0 })?.events.length, "no calls: whole");
  log.runs.close();
});

test("an agent the main agent asked, left running, its calls apart: its line says it made them", () => {
  const running = (/** @type {any} */ apart) => askedState(/** @type {any} */ ({ order: [], tools: new Map(), apart }), { running: true, listed: false, row: null }).live;
  assert.equal(running({ calls: 3 }), "Thinking…");
  assert.equal(running({ calls: 0 }), "Starting…");
  assert.equal(running(undefined), "Starting…");
});

// ── The page ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const g = /** @type {any} */ (globalThis);
/** @type {ReturnType<typeof stubDocument>} */
let dom;
/** @type {typeof import("../src/ui/harness/conversation/timeline.js").createTimeline} */
let createTimeline;
before(async () => {
  dom = stubDocument();
  Object.assign(g.window, {
    setInterval: (/** @type {any} */ fn, /** @type {number} */ ms) => { const t = setInterval(fn, ms); t.unref?.(); return t; },
    clearInterval,
    setTimeout: (/** @type {any} */ fn, /** @type {number} */ ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; },
    clearTimeout,
  });
  ({ createTimeline } = await import("../src/ui/harness/conversation/timeline.js"));
});
after(() => dom.restore());
const pageLog = logOf();
await record(pageLog, "run-page", EVENTS);
/** What a timeline asks of the page beyond the stub's document. */
const pageGlobals = () => {
  g.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  g.getComputedStyle ||= () => ({});
  g.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
  g.sessionStorage ||= g.localStorage;
  Object.assign(g.window, { getSelection: () => ({ toString: () => "", removeAllRanges() {}, rangeCount: 0 }) });
  const d = /** @type {any} */ (document);
  d.addEventListener ||= () => {};
  d.removeEventListener ||= () => {};
};
/** A timeline of its own. */
const timelineOf = () => {
  pageGlobals();
  const root = /** @type {any} */ (document.createElement("div"));
  document.body.append(root);
  return { root, tl: createTimeline(root, /** @type {any} */ ({})) };
};
/** A settled turn of the run. */
const turnOf = () => /** @type {any} */ ({ n: 1, status: "done", past: false, runId: "run-page", blocks: [{ type: "text", text: "Done." }], steers: [], segments: [], boundaries: [], boundariesAfter: [], startedAt: Date.UTC(2026, 11, 2), foldLeftOpen: true });

test("a sub-agent's row counts the calls its turn's read left out, and draws none", () => {
  const rows = roundRows(readApart(pageLog.runs, "run-page", 5000).byRound.get(1), { runId: "run-page" });
  const said = rows.map((/** @type {any} */ r) => String(r.querySelector(".tool-secondary")?.textContent));
  assert.deepEqual([said[0].split(" · ")[0], said[1].split(" · ")[0]], ["5 tool uses", "2 tool uses"]);
  assert.doesNotMatch(rows.map((r) => r.textContent).join("\n"), /c1\.js|the words of/);
});

// (fails before: yes — a followed turn's alignment held every call of every sub-agent for as long as the page kept the chat)
test("a turn the page followed to its end holds what a read of its run gives", () => {
  const { tl } = timelineOf();
  const turn = turnOf();
  const chat = { chainId: "c-followed", turns: [turn], live: null };
  tl.render(/** @type {any} */ (chat));
  const events = readAll(pageLog.runs, "run-page", {}, 5000);
  tl.applyEvents(turn, events);
  assert.equal(tl.letGoOfRun(chat, turn, events), true);
  assert.equal(turn.alignCache.list, null, "its log let go of");
  assert.deepEqual(callsOf(turn.aligned), callsOf(readApart(pageLog.runs, "run-page", 5000)));
});

test("the page reads an ended turn's calls apart, while Find is open too", async () => {
  const { tl } = timelineOf();
  const realFetch = g.fetch;
  /** @type {(string | null)[]} */
  const asked = [];
  g.fetch = async (/** @type {string} */ url) => {
    const q = new URL(String(url), "http://x").searchParams;
    asked.push(q.get("calls"));
    return new Response(JSON.stringify(pageLog.runs.events("run-page", { since: Number(q.get("since")) || 0, calls: "apart", graphs: "last" })), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    await tl.loadRun(turnOf());
    void tl.readWork();
    const turn = turnOf();
    await tl.loadRun(turn);
    assert.deepEqual(asked, ["apart", "apart"]);
    assert.equal(turn.aligned.byRound.get(1).tools.get("a1").sub.apart.calls, 5);
  } finally {
    tl.foldWork();
    g.fetch = realFetch;
  }
});
