// @ts-check
// Now, in the left bar (now-list.js, lib/now.js `withThreads`): a lead chat and the chats its agent started as threads
// are one group (the owner's design of 11-30, "Left bar, limits and threads", screen 8): the lead's row first, its
// threads one step in under it, a thread's own threads a second step in and never deeper, each thread's agents at work
// under that thread; the group stands under the highest of them (Needs you > Working > Done), a thread that needs you has
// its line orange, each chat stands in one place, and Now's count and its folded head count the group once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fakeH, fakeDrawIn, textOf } from "./helpers/fake-dom.js";
import { createNow } from "../src/ui/harness/now-list.js";
import { nowKey, nowRows, stayRow, thereFact, withThreads } from "../src/ui/harness/lib/now.js";
import { harnessCss } from "./helpers/page-source.js";

const mk = /** @type {any} */ (fakeH);
/** Every node under `el` that carries the class, in order. @param {any} el @param {string} c @returns {any[]} */
const every = (el, c) => {
  /** @type {any[]} */
  const out = [];
  /** @param {any} n */
  const walk = (n) => {
    for (const k of n?.kids || []) {
      if (!k || typeof k !== "object") continue;
      if (String(k.attrs?.class || "").split(/\s+/).includes(c)) out.push(k);
      walk(k);
    }
  };
  walk(el);
  return out;
};
/** The first node under `el` that carries the class. @param {any} el @param {string} c */
const one = (el, c) => every(el, c)[0];

/**
 * Now over a fake Filament: the lead "Ship remote access v2", nothing of its own at work, its threads "Owner gate on
 * every path" (at work, with an agent of its own) and "Pairing sheet UI" (asking to run a build), and another chat at work.
 * `stretches` and `commands`: as the server says them (lib/now.js `Stretch`, the holders read's commands).
 * @param {{ held?: () => number, stretches?: () => ReadonlyMap<string, any>, commands?: () => ReadonlyMap<string, any[]> }} [o]
 */
async function leadNow(o = {}) {
  const t = Date.now();
  /** @param {string} id @param {string} chain @param {string} status @param {number} ago @param {string} model */
  const turn = (id, chain, status, ago, model) => ({ id, kind: "agent-turn", status, startedAt: t - ago, endedAt: status === "running" || status === "paused" ? null : t - 1000, events: 1, meta: { chain, model } });
  const builder = { id: "sa_1", origin: "agent", status: "running", card: { tag: "builder", name: "Builder" }, description: "writes the gate tests", exchanges: [{ description: "writes the gate tests", startedAt: t - 120_000, endedAt: null }], startedAt: t - 120_000, progress: {}, model: "gpt-5.5-mini" };
  /** @param {string} p */
  const call = async (p) => (p.includes("/runs/r2/")
    ? { events: [{ n: 1, type: "ask", kind: "permission", id: "a1", question: "npm run build:desktop", ts: t - 60_000 }] }
    : p.startsWith("/sessions/th1/subagents") ? { subagents: [builder] } : { events: [] });
  /** @type {Record<string, any>} */
  const chats = {
    lead: { title: "Ship remote access v2", project: "llmshim", when: t - 600_000, unread: false, threads: ["th1", "th2"] },
    th1: { title: "Owner gate on every path", project: "llmshim", when: t, unread: false, threadOf: "lead", threads: [] },
    th2: { title: "Pairing sheet UI", project: "llmshim", when: t, unread: false, threadOf: "lead", threads: [] },
    other: { title: "Fix SSE reconnect on sleep", project: "llmshim", when: t, unread: false },
  };
  const state = { unread: /** @type {Set<string>} */ (new Set()), counts: /** @type {[number, number][]} */ ([]), opened: /** @type {[string, string | null][]} */ ([]) };
  const now = createNow({
    h: mk, drawIn: fakeDrawIn, call: /** @type {any} */ (call), chats: (c) => chats[c] || null, unread: () => state.unread, holders: () => new Map(),
    onOpen: (r) => void state.opened.push([r.chain, r.thread]), onSeen: () => {}, onCount: (n, w) => void state.counts.push([n, w]), current: () => null,
    place: true, held: o.held || (() => 0), onMoved: () => {}, ...(o.stretches ? { stretches: o.stretches } : {}), ...(o.commands ? { commands: o.commands } : {}),
  });
  const runs = [turn("r3", "other", "running", 30_000, "claude-sonnet-5-5"), turn("r2", "th2", "paused", 60_000, "gemini-3.5-pro"), { id: "s1", kind: "subagent", status: "running", startedAt: t - 120_000, endedAt: null, events: 1, meta: { chain: "th1" } }, turn("r1", "th1", "running", 240_000, "gpt-5.5")];
  await now.update(/** @type {any} */ (runs));
  return { now, state, runs, t };
}

// (fails before: yes — each thread was a row of its own: "Pairing sheet UI" under Needs you, "Owner gate on every path"
// under Working, and the lead nowhere, its threads apart from it)
test("a lead with two threads, one working and one asking, is one group under Needs you, the asking thread's line orange", async () => {
  const { now, state } = await leadNow();
  assert.deepEqual(every(now.el, "now-group").map((g) => textOf(g)), ["Needs you", "Working"]);
  const rows = every(now.el, "now-row");
  assert.deepEqual(rows.map((r) => [r.attrs["data-chain"], String(r.attrs.class).split(" ")[1]]), [["lead", "is-needs"], ["other", "is-works"]], "the lead's row stands under Needs you; no thread is a row of its own");
  // The lead has nothing going of its own: a row made for it, its line counting its threads.
  assert.deepEqual(textOf(rows[0]).split("|").slice(0, 3), ["Ship remote access v2", "llmshim", "2 threads"]);
  const lines = every(now.el, "now-thread");
  assert.deepEqual(lines.map((l) => [l.attrs["data-chain"], textOf(one(l, "now-under-name"))]), [["th2", "Pairing sheet UI"], ["th1", "Owner gate on every path"]], "the one that needs you first, then the one at work");
  // The asking thread: its badge, and its words in the asks tone where the age stands.
  assert.deepEqual([one(lines[0], "mk").attrs["data-b"], one(lines[0], "now-fact").attrs.class, textOf(one(lines[0], "now-fact"))], ["needs", "now-fact asks", "waits for your yes: npm run build:desktop"]);
  // The working thread: its mark turning, its age; its agent at work one step further in, under it.
  assert.deepEqual([one(lines[1], "mk").attrs.class.split(" ").includes("run"), one(lines[1], "mk").attrs["data-b"] ?? null, one(lines[1], "now-fact") ?? null, textOf(one(lines[1], "now-age"))], [true, null, null, "4m"]);
  const subs = every(now.el, "is-sub");
  assert.deepEqual(subs.map((s) => textOf(one(s, "now-under-name"))), ["Builder · writes the gate tests"]);
  const crew = one(now.el, "now-threads");
  assert.deepEqual(crew.kids.map((/** @type {any} */ k) => k.attrs["data-key"]), ["chat:th2", "chat:th1", "line:thread:sa_1"], "its agent right under its thread");
  // Each chat stands in one place: here, the threads with their lead.
  assert.deepEqual(["lead", "th1", "th2", "other"].map((c) => now.stands(c)), [true, true, true, true]);
  lines[0].dispatch("click");
  assert.deepEqual(state.opened, [["th2", null]], "a thread's line opens its chat");
});

// (fails before: yes — the lead's stretch said no threads, so its line read "2 threads" alone, or "2 threads · working",
// its age the made row's, not its stretch's; the owner's design of 11-30, screens 6 and 7: "3 threads · waits on 2")
test("a lead resting on its threads says how many it waits on after its count, and nothing more of them; what else it waits for after that; its age from its stretch's start", async () => {
  const since = Date.now() - 31 * 60_000;
  /** @type {Map<string, any>} */
  const stretches = new Map([["lead", { since, waits: { commands: 0, agents: 0, tasks: 0, results: 0, checks: 0, threads: 2 } }]]);
  /** @type {Map<string, any[]>} */
  const commands = new Map();
  const { now } = await leadNow({ stretches: () => stretches, commands: () => commands });
  const lead = () => every(now.el, "now-row").find((r) => r.attrs["data-chain"] === "lead");
  assert.deepEqual(textOf(lead()).split("|").slice(0, 4), ["Ship remote access v2", "llmshim", "2 threads · waits on 2", "31m"]);
  assert.deepEqual(every(now.el, "now-thread").map((l) => l.attrs["data-chain"]), ["th2", "th1"], "its threads under it, as ever");
  stretches.set("lead", { since, waits: { commands: 1, agents: 0, tasks: 0, results: 0, checks: 0, threads: 1 } });
  commands.set("lead", [{ id: "bg_1", command: "npm test", cwd: "C:\\work", startedAt: since, agent: null, line: "", logPath: null }]);
  now.refresh();
  assert.equal(textOf(lead()).split("|")[2], "2 threads · waits on 1 · waiting for 1 command: npm test");
  stretches.delete("lead");
  commands.clear();
  now.refresh();
  assert.equal(textOf(lead()).split("|")[2], "2 threads", "its stretch over: its count alone");
});

// (fails before: yes — the lead stood in its project while its threads stood in Now, each as a row of its own in its
// quiet minute)
test("quiet, the group stays its minute as one, under Done, then goes home as one", async () => {
  const { now, runs } = await leadNow();
  const real = Date.now;
  try {
    const t = real();
    const ended = runs.map((r) => (r.id === "r1" || r.id === "r2" ? { ...r, status: "done", endedAt: t - 1000 } : r)).filter((r) => r.id !== "r3" && r.id !== "s1");
    await now.update(/** @type {any} */ (ended));
    assert.deepEqual(every(now.el, "now-group").map((g) => textOf(g)), ["Done|Clear"]);
    assert.deepEqual(every(now.el, "now-row").map((r) => [r.attrs["data-chain"], String(r.attrs.class).includes("is-stay")]).sort(), [["lead", true], ["other", true]], "one row the group, the lead's, seen");
    // Its threads with it, finished and seen: behind its finished line, which opens them.
    assert.deepEqual([every(now.el, "now-thread").length, textOf(one(now.el, "now-done"))], [0, "2 finished"]);
    one(now.el, "now-done").dispatch("click");
    assert.deepEqual(every(now.el, "now-thread").map((l) => [l.attrs["data-chain"], one(l, "mk").attrs["data-b"]]).sort(), [["th1", "done"], ["th2", "done"]], "its threads with it");
    Date.now = () => t + 30_000;
    now.refresh();
    assert.deepEqual(["lead", "th1", "th2"].map((c) => now.stands(c)), [true, true, true], "within its quiet minute, none goes");
    Date.now = () => t + 61_000;
    now.refresh();
    assert.deepEqual(["lead", "th1", "th2"].map((c) => now.stands(c)), [false, false, false], "its minute over, all go home at once");
    assert.equal(every(now.el, "now-thread").length, 0);
  } finally {
    Date.now = real;
  }
});

/** The ten threads finished in `crowdNow`, newest first. */
const FINISHED = ["f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10"];

/**
 * Now over a fake Filament whose lead "Ship remote access v2" started thirteen threads: "w1" and "w2" at work, "a1"
 * asking to run a build, and ten finished (`FINISHED`), seen but those `unread` holds.
 * @param {{ unread?: Set<string>, finished?: { open: (lead: string) => boolean, fold: (lead: string) => void } }} [o]
 */
async function crowdNow(o = {}) {
  const t = Date.now();
  /** @param {string} id @param {string} chain @param {string} status @param {number} ago */
  const turn = (id, chain, status, ago) => ({ id, kind: "agent-turn", status, startedAt: t - ago, endedAt: status === "running" || status === "paused" ? null : t - ago + 1000, events: 1, meta: { chain, model: "gpt-5.5" } });
  /** @param {string} p */
  const call = async (p) => (p.includes("/runs/ra/") ? { events: [{ n: 1, type: "ask", kind: "permission", id: "q1", question: "npm run build:desktop", ts: t - 60_000 }] } : { events: [] });
  /** @type {Record<string, any>} */
  const chats = { lead: { title: "Ship remote access v2", project: "llmshim", when: t - 900_000, unread: false, threads: ["w1", "w2", "a1", ...FINISHED] } };
  for (const c of ["w1", "w2", "a1", ...FINISHED]) chats[c] = { title: `Thread ${c}`, project: "llmshim", when: t, unread: false, threadOf: "lead", threads: [] };
  const unread = o.unread || new Set();
  const now = createNow({
    h: mk, drawIn: fakeDrawIn, call: /** @type {any} */ (call), chats: (c) => chats[c] || null, unread: () => unread, holders: () => new Map(),
    onOpen: () => {}, onSeen: () => {}, place: true, held: () => 0, onMoved: () => {}, ...(o.finished ? { finished: o.finished } : {}),
  });
  const runs = [turn("ra", "a1", "paused", 60_000), turn("rw1", "w1", "running", 120_000), turn("rw2", "w2", "running", 180_000), ...FINISHED.map((c, i) => turn(`r${c}`, c, "done", 300_000 + i * 60_000))];
  await now.update(/** @type {any} */ (runs));
  return { now, unread };
}
/** A group's lines under its lead's row, each by its key, its finished line's too. @param {any} now */
const linesOf = (now) => one(now.el, "now-threads").kids.map((/** @type {any} */ k) => k.attrs["data-key"]);
const SHUT = ["chat:a1", "chat:w1", "chat:w2", "finished:lead"];
const WHOLE = [...SHUT, ...FINISHED.map((c) => `chat:${c}`)];

// (fails before: yes — a lead's group drew every thread its agent started, a line each, its ten finished and seen among
// them; the owner's of 12-02: in a long session the bar bloated)
test("a lead's group draws its threads at work and asking, then one line for the ten finished and seen, which opens them in place and folds them again", async () => {
  const { now } = await crowdNow();
  assert.deepEqual(every(now.el, "now-group").map((g) => textOf(g)), ["Needs you"]);
  assert.deepEqual(linesOf(now), SHUT, "three lines, then the finished line");
  const line = () => one(now.el, "now-done");
  assert.deepEqual([textOf(line()), line().attrs["aria-expanded"], every(now.el, "now-thread").length], ["10 finished", "false", 3]);
  assert.equal(textOf(one(now.el, "now-row")).split("|")[2], "13 threads", "the lead's line counts every thread");
  // A press opens them in place, under the line; a second press folds them.
  line().dispatch("click");
  assert.deepEqual([linesOf(now), line().attrs["aria-expanded"], every(now.el, "now-thread").length], [WHOLE, "true", 13]);
  assert.deepEqual(every(now.el, "now-thread").slice(3).map((l) => one(l, "mk").attrs["data-b"]), FINISHED.map(() => "done"), "each finished, its badge");
  line().dispatch("click");
  assert.deepEqual(linesOf(now), SHUT);
  // Its own control the same, never the line's press as well; Enter too.
  const chevron = () => one(line(), "now-done-fold");
  chevron().dispatch("click");
  assert.deepEqual([linesOf(now), chevron().attrs["aria-expanded"]], [WHOLE, "true"]);
  chevron().dispatch("click");
  assert.deepEqual(linesOf(now), SHUT);
  line().dispatch("keydown", { key: "Enter" });
  assert.deepEqual(linesOf(now), WHOLE);
});

// (fails before: yes — every thread of a lead's group was a line of its own, seen or not)
test("a thread finished but not seen stands as a line in its lead's group until it is seen, then goes behind the finished line", async () => {
  const { now, unread } = await crowdNow({ unread: new Set(["f3"]) });
  assert.deepEqual([linesOf(now), textOf(one(now.el, "now-done"))], [["chat:a1", "chat:w1", "chat:w2", "chat:f3", "finished:lead"], "9 finished"]);
  unread.delete("f3");
  now.refresh();
  assert.deepEqual([linesOf(now), textOf(one(now.el, "now-done"))], [SHUT, "10 finished"], "seen: behind the line");
});

// (fails before: yes — Now had no finished line, nor any word from the left bar of one)
test("a lead's finished line stands open or folded as its host keeps it, and a press is its host's to keep", async () => {
  const open = new Set(["lead"]);
  /** @type {string[]} */
  const folds = [];
  const { now } = await crowdNow({ finished: { open: (lead) => open.has(lead), fold: (lead) => void folds.push(lead) } });
  assert.deepEqual(linesOf(now), WHOLE, "open as the left bar keeps it");
  one(now.el, "now-done").dispatch("click");
  assert.deepEqual([folds, linesOf(now)], [["lead"], WHOLE], "the press goes to its host, which draws Now again");
  open.delete("lead");
  now.refresh();
  assert.deepEqual(linesOf(now), SHUT, "folded by its host");
});

// (fails before: yes — no thread was a line of its lead's, and Now's head and the rail counted a row a chat: two threads
// asking were 2)
test("Now's count, its folded head and the rail count a lead's group once", async () => {
  const { now, state, runs } = await leadNow();
  const t = Date.now();
  const both = [...runs.filter((r) => r.id !== "r1"), { id: "r1", kind: "agent-turn", status: "paused", startedAt: t - 240_000, endedAt: null, events: 1, meta: { chain: "th1", model: "gpt-5.5" } }];
  await now.update(/** @type {any} */ (both));
  const head = () => one(now.el, "now-head");
  assert.deepEqual(every(now.el, "now-thread").map((l) => one(l, "mk").attrs["data-b"]), ["needs", "needs"], "both threads ask");
  assert.equal(textOf(one(head(), "now-count")), "1", "one group needs you");
  assert.deepEqual(state.counts.at(-1), [1, 1], "the rail: one group needs you, one chat works");
  head().attrs.onclick();
  assert.deepEqual([textOf(head()), head().attrs["aria-expanded"], ["lead", "th1", "th2"].map((c) => now.stands(c))], ["Now|1", "false", [false, false, false]], "folded, it counts the group once, and every chat stays home");
});

const T = Date.now();
/**
 * The chats `withThreads` reads, each titled "Chat <chain>": `of` the chat it stands under, `threads` those that stand
 * under it, `startedBy` and `ofWords` as the left bar says them (sidebar.js `chatFacts`).
 * @param {Record<string, { of?: string, threads?: string[], startedBy?: string, ofWords?: string }>} spec
 * @returns {(chain: string) => any}
 */
const chatsOf = (spec) => {
  /** @type {Record<string, any>} */
  const by = {};
  for (const [c, s] of Object.entries(spec)) by[c] = { title: `Chat ${c}`, project: "llmshim", when: T - 3_600_000, unread: false, ...(s.of ? { threadOf: s.of } : {}), ...(s.startedBy ? { startedBy: s.startedBy } : {}), ...(s.ofWords ? { ofWords: s.ofWords } : {}), threads: s.threads || [] };
  return (c) => by[c] || null;
};
/** A chat's own row of Now, as `nowRows` makes it: asking you, or at work. @param {string} chain @param {"needs" | "works"} group @param {number} ago */
const nowRow = (chain, group, ago) => ({ key: `chat:${chain}`, chain, thread: null, group, title: `Chat ${chain}`, project: "llmshim", fact: group === "needs" ? "asks: go on?" : "working", tone: group === "needs" ? "asks" : "", icon: "messageSquare", tile: group === "needs" ? "needs" : "model", model: "", at: T - ago, under: [], team: "", step: "" });
/**
 * Now's groups with each lead's threads in its row, every chat with nothing of its own a row made for it, as the left
 * bar's Now makes them. @param {(chain: string) => any} chats @param {any[]} rows
 */
const groupedOf = (chats, rows) => withThreads(/** @type {any} */ ({ needs: rows.filter((r) => r.group === "needs"), works: rows.filter((r) => r.group === "works"), done: rows.filter((r) => r.group === "done") }), { chats, made: (c) => stayRow(c, 0, { runs: [], chats }) });
/** A lead's threads as drawn: each chat, its step, its byline, and whether it stands behind the finished line. @param {any} lead */
const drawnOf = (lead) => lead.threads.map((/** @type {any} */ t) => [t.chain, t.stepIn, t.ofWords || "", !!t.behind]);

// (fails before: yes — the group's threads were one list, newest first: the thread's own thread stood above it at the
// same step, "t3" first, and none said whose it was)
test("a thread's own thread follows it a second step in, one further down stays at that step saying whose it is, and the lead counts them all", () => {
  const chats = chatsOf({ L: { threads: ["t1", "s"] }, t1: { of: "L", threads: ["t2"] }, t2: { of: "t1", threads: ["t3"] }, t3: { of: "t2" }, s: { of: "L" } });
  const g = groupedOf(chats, [nowRow("t3", "works", 100_000), nowRow("t2", "works", 200_000), nowRow("t1", "works", 300_000), nowRow("s", "works", 400_000)]);
  assert.deepEqual(g.works.map((r) => r.chain), ["L"], "one group, under Working");
  assert.deepEqual(drawnOf(g.works[0]), [["t1", 1, "", false], ["t2", 2, "", false], ["t3", 2, "Thread of Chat t2", false], ["s", 1, "", false]]);
  assert.equal(g.works[0].fact, "4 threads working", "the lead's line counts every thread, the second step's too");
  // One that stands under another chat than the one that started it (that one archived) says so at the first step too,
  // in the left bar's words.
  const apart = chatsOf({ L: { threads: ["x"] }, x: { of: "L", startedBy: "gone", ofWords: "Thread of Old plan" } });
  assert.deepEqual(drawnOf(groupedOf(apart, [nowRow("x", "works", 1_000)]).works[0]), [["x", 1, "Thread of Old plan", false]]);
});

// (fails before: yes — "a1" stood first at the first step beside its own parent, and "a" last, under "b", as the oldest
// at work)
test("siblings stand needs-you, then working, newest first, each by itself and its own: a parent whose thread needs you rises with it", () => {
  const chats = chatsOf({ L: { threads: ["a", "b", "c"] }, a: { of: "L", threads: ["a1"] }, a1: { of: "a" }, b: { of: "L" }, c: { of: "L" } });
  const g = groupedOf(chats, [nowRow("a", "works", 500_000), nowRow("a1", "needs", 400_000), nowRow("b", "works", 50_000), nowRow("c", "needs", 450_000)]);
  assert.deepEqual([g.needs.map((r) => r.chain), g.works], [["L"], []], "the group stands under Needs you");
  assert.deepEqual(drawnOf(g.needs[0]).map(([c, step]) => [c, step]), [["a", 1], ["a1", 2], ["c", 1], ["b", 1]], "a's own asks, newer than c: a and its own first; b, at work, last");
});

// (fails before: yes — "p" finished and seen went behind the finished line while its own "k" worked on, which stood
// alone at the first step)
test("a parent finished and seen stays a line while a thread of its own has not; its own finished and seen go behind the line, saying whose", () => {
  const chats = chatsOf({ L: { threads: ["p", "s"] }, p: { of: "L", threads: ["k", "q"] }, k: { of: "p" }, q: { of: "p" }, s: { of: "L" } });
  const g = groupedOf(chats, [nowRow("k", "works", 100_000)]);
  assert.deepEqual(drawnOf(g.works[0]), [["p", 1, "", false], ["k", 2, "", false], ["q", 1, "Thread of Chat p", true], ["s", 1, "", true]]);
  // All of them finished and seen, the lead's own row standing a while: the parent goes behind the line with its own, a
  // second step in under it there.
  const quiet = groupedOf(chats, [stayRow("L", T - 1_000, { runs: [], chats })]);
  assert.deepEqual(drawnOf(quiet.done[0]), [["p", 1, "", true], ["k", 2, "", true], ["q", 2, "", true], ["s", 1, "", true]]);
});

// (fails before: yes — the remote threads plan's rt3a: a thread on another machine runs no turn here, so its lead's
// group never said it worked or asked there)
test("a thread on another machine stands as its state there says: at work, its lead's group under Working; asking there, under Needs you; at rest, a line naming its machine", () => {
  const facts = chatsOf({ L: { threads: ["r", "h"] }, r: { of: "L" }, h: { of: "L" } });
  const mac = { machine: { name: "Mac" } };
  /** Now's groups with r and h on the Mac in these states, as the left bar hands them (sidebar.js `standInsNow`). @param {Record<string, string>} states */
  const groups = (states) => {
    /** @param {string} c */
    const chats = (c) => (facts(c) && states[c] ? { ...facts(c), there: { ...mac, state: states[c] } } : facts(c));
    const there = new Map(Object.entries(states).filter(([, s]) => s === "works" || s === "asks").map(([c, s]) => [c, { ...mac, state: s }]));
    return withThreads(nowRows({ runs: [], folds: new Map(), threads: new Map(), chats, unread: new Set(), holders: new Map(), now: T, there }), { chats, made: (c) => stayRow(c, 0, { runs: [], chats }) });
  };
  /** @param {any} lead */
  const lines = (lead) => lead.threads.map((/** @type {any} */ t) => [t.chain, t.group, t.fact, t.tone]);
  const works = groups({ r: "works", h: "rests" });
  assert.deepEqual([works.needs, works.works.map((g) => g.chain)], [[], ["L"]]);
  assert.deepEqual(lines(works.works[0]), [["r", "works", "working on Mac", ""], ["h", "done", "finished on Mac", ""]]);
  const asks = groups({ r: "works", h: "asks" });
  assert.deepEqual(asks.needs.map((g) => g.chain), ["L"], "a question of it waits there: the group under Needs you");
  assert.deepEqual(lines(asks.needs[0]), [["h", "needs", "asks you on Mac", "asks"], ["r", "works", "working on Mac", ""]]);
  assert.deepEqual(groups({ h: "away" }), { needs: [], works: [], done: [] }, "its machine away: nothing says it moves now");
  assert.equal(stayRow("h", 0, { runs: [], chats: (c) => (c === "h" ? { ...facts(c), there: { ...mac, state: "away" } } : facts(c)) }).fact, "Mac does not answer now");
  // (fails before: yes — rt5's second read: a thread archived there read "finished on Mac")
  assert.deepEqual(["ended", "archived"].map((s) => thereFact({ ...mac, state: s })), ["out of reach on Mac", "archived on Mac"]);
});

// (fails before: yes — a row's signature held no thread's step nor its byline, so a thread moved a step out or in drew
// nothing again)
test("a row's signature moves with a thread's step and its byline", () => {
  const chats = chatsOf({ L: { threads: ["t1"] }, t1: { of: "L" } });
  const lead = groupedOf(chats, [nowRow("t1", "works", 1_000)]).works[0];
  const t = /** @type {any} */ (lead.threads)[0];
  const keyWith = (/** @type {any} */ x) => nowKey({ needs: [], works: [{ ...lead, threads: [x] }], done: [] });
  assert.notEqual(keyWith({ ...t, stepIn: 2 }), keyWith(t), "its step");
  assert.notEqual(keyWith({ ...t, ofWords: "Thread of Chat x" }), keyWith(t), "its byline");
});

/**
 * Now over a fake Filament: the lead "Pairing", nothing of its own at work; its thread "Pairing sheet UI" at work, that
 * one's own "Pairing: icon set" at work with an agent of its own, and that one's "Icon export" asking to run a build.
 * @param {{ current?: string }} [o]
 */
async function nestedNow(o = {}) {
  const t = Date.now();
  /** @param {string} id @param {string} chain @param {string} status @param {number} ago */
  const turn = (id, chain, status, ago) => ({ id, kind: "agent-turn", status, startedAt: t - ago, endedAt: status === "running" || status === "paused" ? null : t - 1000, events: 1, meta: { chain, model: "gpt-5.5" } });
  const builder = { id: "sa_2", origin: "agent", status: "running", card: { tag: "builder", name: "Builder" }, description: "draws the icons", exchanges: [{ description: "draws the icons", startedAt: t - 60_000, endedAt: null }], startedAt: t - 60_000, progress: {}, model: "gpt-5.5-mini" };
  /** @param {string} p */
  const call = async (p) => (p.includes("/runs/r3/")
    ? { events: [{ n: 1, type: "ask", kind: "permission", id: "a1", question: "npm run icons", ts: t - 30_000 }] }
    : p.startsWith("/sessions/th2/subagents") ? { subagents: [builder] } : { events: [] });
  /** @type {Record<string, any>} */
  const chats = {
    lead: { title: "Pairing", project: "llmshim", when: t - 600_000, unread: false, threads: ["th1"] },
    th1: { title: "Pairing sheet UI", project: "llmshim", when: t, unread: false, threadOf: "lead", threads: ["th2"] },
    th2: { title: "Pairing: icon set", project: "llmshim", when: t, unread: false, threadOf: "th1", threads: ["th3"] },
    th3: { title: "Icon export", project: "llmshim", when: t, unread: false, threadOf: "th2", threads: [] },
  };
  /** @type {[string, string | null][]} */
  const opened = [];
  const now = createNow({
    h: mk, drawIn: fakeDrawIn, call: /** @type {any} */ (call), chats: (c) => chats[c] || null, unread: () => new Set(), holders: () => new Map(),
    onOpen: (r) => void opened.push([r.chain, r.thread]), onSeen: () => {}, current: () => o.current || null, place: true, held: () => 0, onMoved: () => {},
  });
  const runs = [turn("r3", "th3", "paused", 30_000), { id: "s2", kind: "subagent", status: "running", startedAt: t - 60_000, endedAt: null, events: 1, meta: { chain: "th2" } }, turn("r2", "th2", "running", 120_000), turn("r1", "th1", "running", 600_000)];
  await now.update(/** @type {any} */ (runs));
  return { now, opened };
}

// (fails before: yes — the three threads were lines side by side at the first step, "Icon export" and "Pairing: icon
// set" above "Pairing sheet UI", and no second step was drawn)
test("drawn, a thread's own threads stand in a second step's group right after it and its agents, theirs at that step saying whose; marked and pressed as any line", async () => {
  const { now, opened } = await nestedNow({ current: "th2" });
  assert.deepEqual(every(now.el, "now-row").map((r) => r.attrs["data-chain"]), ["lead"], "one row, the lead's: its threads are lines in its group");
  const crew = one(now.el, "now-threads");
  assert.deepEqual(crew.kids.map((/** @type {any} */ k) => k.attrs["data-key"]), ["chat:th1", "threads:chat:th1"], "the first step: its thread, then that one's own in a group of their own");
  const step2 = crew.kids[1];
  assert.equal(step2.attrs.class, "now-threads is-step2");
  assert.deepEqual(step2.kids.map((/** @type {any} */ k) => [k.attrs["data-key"], String(k.attrs.class)]), [
    ["chat:th2", "now-under now-thread is-current"],
    ["line:thread:sa_2", "now-under is-sub"],
    ["chat:th3", "now-under now-thread has-of"],
  ], "its thread, its agent under it a step further, then the one further down at the same step");
  // The chat open at the second step is marked as at the first, for the eye and for a reader.
  assert.equal(step2.kids[0].attrs["aria-current"], "page");
  // Further down than it is drawn: whose thread it is, in the project tree's words, on its line and in its hover.
  assert.deepEqual([textOf(one(step2.kids[2], "now-of")), step2.kids[2].attrs.title], ["Thread of Pairing: icon set", "Icon export · Thread of Pairing: icon set · waits for your yes: npm run icons"]);
  assert.equal(one(step2.kids[0], "now-of"), undefined, "a thread's own thread at the second step says nothing more");
  // Reached by the keyboard and pressed as any line: it opens its chat.
  assert.deepEqual([step2.kids[2].attrs.tabindex, step2.kids[2].attrs.role], ["0", "button"]);
  step2.kids[2].dispatch("keydown", { key: "Enter" });
  assert.deepEqual(opened, [["th3", null]]);
  assert.deepEqual(["lead", "th1", "th2", "th3"].map((c) => now.stands(c)), [true, true, true, true], "each stands here, with its lead");
});

// (fails before: yes — the screens' pass of 12-02: under "2 finished" a thread's "Thread of Pairing sheet UI" took its 40 %
// whole and cut the thread's own name to "Pairing: ic…"; the name took what was left, as `flex: 1` from nothing)
test("a line's 'Thread of …' is cut before its name is, down to its mark", () => {
  const css = harnessCss();
  assert.match(css, /\.now-under > \.now-of \{ flex: 1 1 0; max-width: 40%; min-width: 11px; overflow: hidden; margin-right: auto; \}/, "what follows it, its age or what it asks, keeps the line's end");
  assert.match(css, /\.now-under\.has-of > \.now-under-name \{ flex: 0 1 auto; \}/, "the name keeps its own width first");
  assert.match(readFileSync("src/ui/harness/now-list.js", "utf8"), /\$\{t\.ofWords \? " has-of" : ""\}/, "the line that carries it says so");
});
