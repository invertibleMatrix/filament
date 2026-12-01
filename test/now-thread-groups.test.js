// @ts-check
// Now, in the left bar (now-list.js, lib/now.js `withThreads`): a lead chat and the chats its agent started as threads
// are one group (the owner's design of 11-30, "Left bar, limits and threads", screen 8): the lead's row first, its
// threads one step in under it, each thread's agents at work under that thread; the group stands under the highest of
// them (Needs you > Working > Done), a thread that needs you has its line orange, each chat stands in one place, and Now's
// count and its folded head count the group once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeH, fakeDrawIn, textOf } from "./helpers/fake-dom.js";
import { createNow } from "../src/ui/harness/now-list.js";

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
 * @param {{ held?: () => number }} [o]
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
    place: true, held: o.held || (() => 0), onMoved: () => {},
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
