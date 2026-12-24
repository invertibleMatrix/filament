// @ts-check
// What Filament is at, for whoever runs its machine: the one answer (src/core/running-state.js) and what it is read from
// (src/app/work-now.js). The website's calls that ask it are embed-door.test.js's.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createWorkNow } from "../src/app/work-now.js";
import { leftAtStop, runningState, stateWords } from "../src/core/running-state.js";
import { createEventBus } from "../src/services/events.js";

describe("the answer (core/running-state.js)", () => {
  /** @type {import("../src/core/running-state.js").Hold} */
  const turn = { kind: "turn", chat: "a", since: 50 };
  /** @type {import("../src/core/running-state.js").Hold} */
  const command = { kind: "command", chat: "a", since: 20 };
  /** @type {import("../src/core/running-state.js").Wait} */
  const question = { kind: "question", chat: "b", since: 70 };

  test("running while anything works, since the oldest of it; waiting where only the person is waited for; else idle, since the last work ended", () => {
    const at = (/** @type {any} */ o) => runningState({ holds: [], waits: [], timers: [], lastWork: 90, ...o });
    assert.deepEqual([at({ holds: [turn, command], waits: [question] }).state, at({ holds: [turn, command] }).since], ["running", 20]);
    assert.deepEqual([at({ holds: [{ ...command, since: null }] }).since], [null], "nobody says since when");
    assert.deepEqual([at({ waits: [question] }).state, at({ waits: [question] }).since], ["waiting", 90]);
    assert.deepEqual(at({}), { state: "idle", since: 90, holds: [], waits: [], next: null });
    const later = { kind: /** @type {const} */ ("come-back"), chat: "a", at: 300 };
    assert.deepEqual(at({ timers: [later, { kind: "idle-check", chat: "b", at: 200 }] }).next, { kind: "idle-check", chat: "b", at: 200 }, "the timer due first");
  });

  test("a stop's caller lets go of background commands and of questions, each on its own word; the words count what is left", () => {
    const now = { holds: [turn, command, command], waits: [question] };
    assert.equal(stateWords(leftAtStop(now, {})), "1 turn, 2 background commands at work; 1 question waits for the person");
    assert.equal(stateWords(leftAtStop(now, { commands: true })), "1 turn at work; 1 question waits for the person");
    assert.equal(stateWords(leftAtStop({ holds: [command], waits: [question, question] }, { commands: true })), "2 questions wait for the person");
    assert.deepEqual(leftAtStop({ holds: [command], waits: [question] }, { commands: true, waiting: true }), { holds: [], waits: [] });
  });
});

/**
 * The gatherer over a Filament where nothing works but what `o` says.
 * @param {Record<string, any>} o
 */
const gathered = (o = {}) => {
  const events = createEventBus();
  let clock = 1000;
  const work = createWorkNow({
    memory: { learner: { holding: o.reading || [] }, archive: { chainIdForKey: (/** @type {string} */ k) => `chat-${k}`, pausedChats: () => Object.keys(o.paused || {}), chainHead: (/** @type {string} */ id) => ({ native: true, key: id }), metaOf: (/** @type {string} */ id) => ({ paused: o.paused[id] }) } },
    usage: { live: () => o.live || [], byId: new Map() },
    runs: /** @type {any} */ ({ runningIn: (/** @type {string} */ c) => (o.runs || []).filter((/** @type {any} */ r) => r.chat === c), waitingAsks: (/** @type {string} */ id) => o.asks?.[id] || [], besideAsks: (/** @type {string} */ id) => (o.asks?.[id] ? (o.beside === undefined ? [] : o.beside) : null) }),
    sessionTurns: { holders: () => o.holders || [], holder: () => null },
    sessions: { compactionsNow: () => o.compactions || [], idleWakesNow: () => o.idleWakes || [], cardWaitsNow: () => o.cards || [], notByItself: (/** @type {string} */ id) => (o.archived?.includes(id) ? "archived" : null) },
    subagents: { atWork: () => Object.keys(o.subs || {}), list: (/** @type {string} */ c) => o.subs[c] },
    agentTasks: new Map(Object.entries(o.tasks || {})),
    commands: () => o.commands || [],
    others: () => o.others || 0,
    flows: { live: () => o.flows || [] },
    graphs: { atWork: () => o.graphs || [] },
    routines: () => ({ beginning: () => o.beginning || 0, nextAt: () => o.routineAt ?? null }),
    starts: () => o.starts || [],
    jobs: () => o.jobs || [],
    signIns: () => o.signIns || 0,
    apps: { running: () => o.apps || [] },
    comeBacks: () => new Map(Object.entries(o.comeBacks || {})),
    wakesAgain: () => new Map(Object.entries(o.wakes || {})),
    events,
    now: () => clock,
  });
  return { work, events, at: (/** @type {number} */ t) => void (clock = t) };
};
const kinds = (/** @type {readonly { kind: string, chat: string | null }[]} */ list) => list.map((x) => `${x.kind} ${x.chat}`);

describe("what it is read from (app/work-now.js)", () => {
  test("a chat memory reads, where a stop waits for it", () => {
    const { work } = gathered({ reading: ["a"] });
    assert.deepEqual([kinds(work.look().holds), stateWords(work.look())], [["learning a"], "1 memory reading at work"]);
  });

  test("a turn, its calls counted with it; a request of no turn's; a compaction; an app's button", () => {
    const { work } = gathered({
      holders: [{ key: "a", since: 400, requestId: "r1" }],
      runs: [{ id: "r1", chat: "chat-a", kind: "agent-turn" }],
      live: [{ id: "r1", elapsedMs: 600 }, { id: "r2", agentOf: "r1", elapsedMs: 10 }, { id: "out", elapsedMs: 250 }],
      compactions: [{ chainId: "c", progress: { since: 650 } }],
      apps: [{ startedAt: 700 }],
    });
    const now = work.look();
    assert.deepEqual(kinds(now.holds), ["turn chat-a", "request null", "compaction c", "app null"]);
    assert.deepEqual([now.state, now.holds[1].since, now.holds[2].since, now.since], ["running", 750, 650, 400]);
  });

  test("a turn that only waits for the person holds nothing back, but what it left at work does", () => {
    const asking = {
      holders: [{ key: "a", since: 400, requestId: "r1" }],
      runs: [{ id: "r1", chat: "chat-a", kind: "coding-agent" }],
      live: [{ id: "r1", elapsedMs: 600 }],
      asks: { r1: [{ kind: "question", ts: 500, form: { kind: "question" } }] },
    };
    const waits = gathered(asking).work.look();
    assert.deepEqual([waits.state, waits.holds, waits.waits], ["waiting", [], [{ kind: "question", chat: "chat-a", since: 500 }]]);
    const card = gathered({ ...asking, asks: { r1: [{ kind: "permission", ts: 500, form: { kind: "permission" } }] } }).work.look();
    assert.deepEqual(card.waits, [{ kind: "permission", chat: "chat-a", since: 500 }]);
    const beside = gathered({ ...asking, live: [...asking.live, { id: "r2", agentOf: "r1", elapsedMs: 100 }], tasks: { "chat-a": [{ kind: "local_agent", since: 450 }] } }).work.look();
    assert.deepEqual([beside.state, kinds(beside.holds)], ["running", ["request null", "agent-task chat-a"]]);
  });

  test("a turn whose question stands while it works on, or beside other calls of its, is at work and waits", () => {
    const asking = {
      holders: [{ key: "a", since: 400, requestId: "r1" }],
      runs: [{ id: "r1", chat: "chat-a", kind: "agent-turn" }],
      live: [{ id: "r1", elapsedMs: 600 }],
      asks: { r1: [{ kind: "question", ts: 500, form: { kind: "question" } }] },
    };
    const on = gathered({ ...asking, beside: null }).work.look();
    assert.deepEqual([on.state, on.holds, kinds(on.waits)], ["running", [{ kind: "turn", chat: "chat-a", since: 400 }], ["question chat-a"]]);
    const calls = gathered({ ...asking, beside: [{ at: 450 }] }).work.look();
    assert.deepEqual([calls.state, calls.holds], ["running", [{ kind: "turn", chat: "chat-a", since: 450 }]], "a turn's own build is no background command a caller may let go of");
  });

  test("a turn about to begin, a routine's run being made, a graph's commands, Filament's own jobs; and a sign-in's page, which waits", () => {
    const now = gathered({ starts: [{ chat: "a", since: 900 }], beginning: 1, graphs: [{ kind: "start", chat: "b" }, { kind: "job", chat: "c" }], jobs: [{ chat: "d", since: 800 }], signIns: 1 }).work.look();
    assert.deepEqual(kinds(now.holds), ["start a", "start null", "start b", "job c", "job d"]);
    assert.deepEqual(kinds(now.waits), ["sign-in null"]);
  });

  test("a turn on its way in counts once: not twice as its wake and its send, nor beside the turn that holds the chat", () => {
    const starts = [{ chat: null, since: null }, { chat: "b", since: 900 }, { chat: "b", since: null }, { chat: "chat-a", since: 100 }];
    const now = gathered({ holders: [{ key: "a", since: 400, requestId: "r1" }], starts }).work.look();
    assert.deepEqual(kinds(now.holds), ["turn chat-a", "start null", "start b"]);
  });

  test("sub-agents, coding agents' tasks, background commands anyone's, and workflows, each at work or asking", () => {
    const { work } = gathered({
      live: [{ id: "s1", source: "subagent", elapsedMs: 5 }],
      subs: { a: [{ status: "running", startedAt: 100 }, { status: "done" }, { status: "running", progress: { asking: { kind: "permission" } } }] },
      tasks: { b: [{ kind: "local_bash", since: 200 }, { kind: "local_workflow", since: 300 }, { kind: "plan", since: 1 }] },
      commands: [{ chainId: "c", commands: [{ startedAt: 150 }] }],
      others: 1,
      flows: [{ chainId: "d", asks: false, at: 600 }, { chainId: "e", asks: true, at: 700 }],
    });
    const now = work.look();
    assert.deepEqual(kinds(now.holds), ["sub-agent a", "command b", "agent-task b", "command c", "command null", "workflow d"]);
    assert.deepEqual(kinds(now.waits), ["permission a", "review e"]);
  });

  test("a question a turn paused on waits, past its time no more; what comes by itself is the timer due first", () => {
    const now = gathered({
      paused: { a: { kind: "ask", requestId: "r1", at: 10 }, b: { kind: "permission", requestId: "r2", at: 20, expires: Date.now() + 60_000 }, c: { kind: "ask", requestId: "r3", at: 5, expires: 6 } },
      comeBacks: { a: { at: 5000 } },
      idleWakes: [{ chainId: "b", idleWake: { at: 4000 } }],
      wakes: { c: 3000 },
    }).work.look();
    assert.deepEqual([now.state, kinds(now.waits)], ["waiting", ["question a", "permission b"]]);
    assert.deepEqual(now.next, { kind: "try-again", chat: "c", at: 3000 });
    const paused = { a: { kind: "ask", requestId: "r1", at: 10 } };
    assert.equal(gathered({ paused, archived: ["a"] }).work.look().state, "idle", "nobody is asked in an archived chat");
    assert.deepEqual(gathered({ routineAt: 2500, cards: [{ chat: "b", at: 2600 }] }).work.look().next, { kind: "routine", chat: null, at: 2500 });
    assert.deepEqual(gathered({ cards: [{ chat: "b", at: 2600 }] }).work.look().next, { kind: "card", chat: "b", at: 2600 });
  });

  test("idle since the last work's end, heard from its events; a window that reads a chat is no work", () => {
    const { work, events, at } = gathered();
    work.start();
    at(2000);
    events.publish("run:r1", { type: "run-end" });
    at(3000);
    events.publish("turns", { type: "there" });
    assert.equal(work.look().since, 2000);
    events.publish("turns", { type: "commands", chainId: "a" });
    assert.equal(work.look().since, 3000);
    at(3500);
    events.publish("record", { type: "finish" });
    assert.equal(work.look().since, 3500);
    work.stop();
    at(4000);
    events.publish("run:r1", { type: "run-end" });
    assert.equal(work.look().since, 3500);
  });

  test("…and work it saw at a look ended after it, whether or not an event says so", () => {
    const o = { jobs: [{ chat: null, since: 900 }] };
    const { work, at } = gathered(o);
    at(5000);
    assert.equal(work.look().since, 900);
    o.jobs = [];
    at(6000);
    assert.deepEqual([work.look().state, work.look().since], ["idle", 5000]);
  });
});
