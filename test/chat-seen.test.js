// @ts-check
// A chat's unread mark as its work ends is Filament's own (app/chats-finished.js): with no window open, or one that does
// not show it; never where the person has it in sight, stopped it, or is asked something there. What brings the chat into
// sight anywhere clears it everywhere.
// (fails before: yes — the page and the desktop app wrote the mark, each from what it saw itself: with neither open none
// came, and a phone's Inbox stayed empty)
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { readEvents, removeDirs, scaledMs, until } from "./helpers/wait.js";
import { createFinishedMarks, endedWell } from "../src/app/chats-finished.js";
import { createEventBus } from "../src/services/events.js";
import { SessionWriters } from "../src/services/session-writers.js";

/** Chats whose turns a test begins and ends, and the marks they take. */
function chats() {
  const events = createEventBus();
  /** @type {Record<string, { unread: boolean, stays: boolean, thread: boolean, led: boolean } | null>} */
  const rows = {};
  const w = {
    events,
    rows,
    /** @type {[string, any][]} */
    marks: [],
    busy: new Set(),
    seen: new Set(),
    leaving: false,
    at: 1_000_000,
    /** @type {string[]} */
    quiet: [],
  };
  const row = (/** @type {string} */ c, /** @type {any} */ o = {}) => void (rows[c] = { unread: false, stays: false, thread: false, led: false, ...o });
  const marks = createFinishedMarks({
    events: /** @type {any} */ (events),
    chat: (c) => rows[c] || null,
    busy: (c) => w.busy.has(c),
    seenNow: (c) => w.seen.has(c),
    leaving: () => w.leaving,
    mark: (c, display) => {
      w.marks.push([c, display]);
      Object.assign(/** @type {any} */ (rows[c]), { unread: display.unread, stays: display.unreadStays });
      events.publish("settings", { type: "settings", chainId: c });
    },
    quiet: () => w.quiet,
    now: () => w.at,
    leftMs: scaledMs(80),
    quietMs: scaledMs(120),
  });
  let n = 0;
  const run = (/** @type {string} */ c, /** @type {string} */ status, id = `r${n}`, kind = "agent-turn") => events.publish("runs", { type: "run-moved", id, kind, chain: c, status, events: 1 });
  /** A turn of the chat's, from its start to its end: the loop's own, or a coding agent's (`kind`). */
  const turn = (/** @type {string} */ c, status = "done", kind = "agent-turn") => {
    n++;
    run(c, "running", undefined, kind);
    w.busy.add(c);
    events.publish("turns", { type: "turn", chainId: c, holder: { client: "harness" } });
    run(c, status, undefined, kind);
    w.busy.delete(c);
    events.publish("turns", { type: "turn", chainId: c, holder: null });
  };
  const stretch = (/** @type {string} */ c, /** @type {number | null} */ since) => events.publish("compactions", { type: "stretch", chainId: c, since });
  /** The chat's mark as someone else writes it. */
  const byHand = (/** @type {string} */ c, /** @type {boolean} */ unread, stays = unread) => {
    Object.assign(/** @type {any} */ (rows[c]), { unread, stays });
    events.publish("settings", { type: "settings", chainId: c });
  };
  /** What was marked, once all that waits has settled. */
  const settled = async (ms = 40) => {
    await new Promise((r) => setTimeout(r, scaledMs(ms)));
    return w.marks.splice(0);
  };
  return { ...w, w, marks, row, run, turn, stretch, byHand, settled };
}

/** A mark as Filament writes it. @param {string} id @returns {[string, any]} */
const mark = (id) => [id, { unread: true, unreadStays: false }];
/** @param {string} id @returns {[string, any]} */
const gone = (id) => [id, { unread: false, unreadStays: false }];

describe("which ends are marked", () => {
  // (fails before: yes — a coding agent's turn was read as a second look's, by a flag that says its agent can weigh a
  // message aside: no chat of Claude Code's or Codex's was ever marked)
  test("one that ended well or failed, the loop's or a coding agent's; not one stopped, one that asks, a sub-agent's, nor a chat no list marks", async () => {
    const c = chats();
    for (const id of ["ok", "coder", "failed", "budget", "stopped", "asks", "kept"]) c.row(id);
    c.turn("ok");
    c.turn("coder", "done", "coding-agent");
    c.turn("failed", "error");
    c.turn("budget", "budget-stopped");
    c.turn("stopped", "stopped");
    c.turn("asks", "paused");
    c.turn("another machine's");
    c.turn("kept", "done", "subagent");
    assert.deepEqual((await c.settled()).sort(), [mark("budget"), mark("coder"), mark("failed"), mark("ok")]);
    c.marks.stop();
  });

  // (fails before: yes — a stretch was listened for where none is told: a chat was marked while its command still ran)
  test("while its work goes on it is not finished: a stretch, a turn taken up again after a restart; a queued message's turn takes the mark back", async () => {
    const c = chats();
    for (const id of ["long", "queued", "cut", "lost"]) c.row(id);
    c.stretch("long", 5);
    c.turn("long");
    c.turn("queued");
    c.run("queued", "running", "next");
    // Left open by the start before: closed at this one's, and one is taken up again.
    c.run("cut", "aborted", "old1");
    c.run("lost", "aborted", "old2");
    assert.deepEqual(await c.settled(), [mark("queued"), gone("queued")]);
    c.run("cut", "running", "again");
    c.stretch("long", null);
    assert.deepEqual(await c.settled(120), [mark("long"), mark("lost")]);
    c.run("queued", "done", "next");
    assert.deepEqual(await c.settled(), [mark("queued")]);
    c.marks.stop();
  });

  // (fails before: yes — each chat at work as Filament restarted took a mark, and went on a moment later)
  test("a turn Filament's own stop cuts is marked by the next start, unless it goes on there", async () => {
    const c = chats();
    for (const id of ["cut", "well"]) c.row(id);
    c.w.leaving = true;
    c.turn("cut", "error");
    c.turn("well");
    assert.deepEqual(await c.settled(), [mark("well")]);
    c.marks.stop();
    const next = chats();
    for (const id of ["cut", "on"]) next.row(id);
    next.marks.cutOff(["cut", "on"]);
    next.run("on", "running", "resumed");
    assert.deepEqual([await next.settled(), await next.settled(80)], [[], [mark("cut")]]);
    next.marks.stop();
  });

  test("in sight it is seen; brought into sight, its mark goes, never one put by hand; left alone since, it is marked after all", async () => {
    const c = chats();
    for (const id of ["shown", "hidden", "hand", "left"]) c.row(id);
    c.w.seen.add("shown").add("left");
    c.turn("shown");
    c.turn("hidden");
    c.turn("left");
    assert.deepEqual(await c.settled(), [mark("hidden")]);
    c.marks.cameToSight("hidden");
    c.byHand("hand", true);
    c.marks.cameToSight("hand");
    assert.deepEqual(await c.settled(), [gone("hidden")]);
    // Marked by hand over Filament's own: a window that shows it later leaves that mark, as does its next end.
    c.turn("hidden");
    c.byHand("hidden", true);
    c.marks.cameToSight("hidden");
    c.w.at += 60_000;
    c.turn("hidden");
    c.marks.cameToSight("hidden");
    assert.deepEqual(await c.settled(), [mark("hidden")]);
    // The window that showed them was last touched before one's end, and after the other's.
    c.turn("shown");
    await c.settled();
    c.w.at += 1000;
    c.w.seen.clear();
    c.marks.leftAlone("shown", 500);
    c.marks.leftAlone("left", 200_000);
    assert.deepEqual(await c.settled(), [mark("left")]);
    c.marks.stop();
  });

  // (fails before: yes — the mark an earlier start had set was read as the person's own, and stood on a chat in sight)
  test("a mark an earlier start set goes as the chat comes into sight, as one of this start's does", async () => {
    const c = chats();
    c.row("a", { unread: true });
    c.marks.cameToSight("a");
    assert.deepEqual(await c.settled(), [gone("a")]);
    c.marks.stop();
  });

  // (fails before: yes — the first of two windows left alone dropped the end, and the second marked nothing)
  test("two windows on one chat: it is marked once both were left alone before its end, never where either was touched since", async () => {
    const c = chats();
    for (const id of ["neither", "one"]) c.row(id);
    for (const id of ["neither", "one"]) c.w.seen.add(id);
    c.turn("neither");
    c.turn("one");
    c.w.at += 60_000;
    // The first of them left alone: the other shows both still.
    c.marks.leftAlone("neither", 180_000);
    c.marks.leftAlone("one", 180_000);
    assert.deepEqual(await c.settled(), []);
    c.w.at += 180_000;
    c.w.seen.clear();
    c.marks.leftAlone("neither", 300_000);
    c.marks.leftAlone("one", 180_000);
    assert.deepEqual(await c.settled(), [mark("neither")]);
    c.marks.stop();
  });

  // (fails before: yes — a window whose stream came back said the chat was in sight, nobody there: what had ended in it
  // since they left was taken for seen, and nobody was told of it)
  test("a window back with nobody at it yet: what ended since they were last there stays to be seen, whoever marked it", async () => {
    const c = chats();
    for (const id of ["in sight", "marked"]) c.row(id);
    c.w.seen.add("in sight");
    c.turn("in sight");
    c.turn("marked");
    assert.deepEqual(await c.settled(), [mark("marked")]);
    c.w.at += 30_000;
    c.w.seen.add("marked");
    for (const id of ["in sight", "marked"]) c.marks.cameToSight(id, 60_000);
    assert.deepEqual(await c.settled(), [gone("marked")], "in sight, it wears no mark");
    c.w.at += 90_000;
    c.w.seen.clear();
    for (const id of ["in sight", "marked"]) c.marks.leftAlone(id, 150_000);
    assert.deepEqual(await c.settled(), [mark("in sight"), mark("marked")]);
    // One the person was at since, which they then left or shut: seen, whatever another window left alone says later.
    c.marks.cameToSight("marked", 0);
    c.w.seen.add("marked");
    c.w.at += 1000;
    c.turn("marked");
    c.w.at += 1000;
    c.marks.leftAlone("marked", 0);
    c.w.seen.clear();
    c.marks.leftAlone("marked", 200_000);
    assert.deepEqual(await c.settled(), [gone("marked")]);
    c.marks.stop();
  });

  test("a thread's mark goes as it works again or is seen, whichever start set it; the person's own does not", async () => {
    const c = chats();
    const failed = { thread: true, led: true, unread: true };
    for (const id of ["again", "looked"]) c.row(id, failed);
    c.row("hand", { ...failed, stays: true });
    c.turn("again");
    c.marks.cameToSight("looked");
    c.marks.cameToSight("hand");
    c.turn("hand", "error");
    c.marks.cameToSight("hand");
    assert.deepEqual(await c.settled(), [gone("again"), mark("again"), gone("looked")]);
    c.marks.stop();
  });

  // (fails before: yes — a phone's network that dropped was read as its person leaving, last there as it was last heard)
  test("a window gone with no word: what ended since it was last heard is marked, and what ended before waits for its own word", async () => {
    const c = chats();
    for (const id of ["since", "before"]) {
      c.row(id);
      c.w.seen.add(id);
    }
    c.turn("before");
    c.w.at += 30_000;
    c.turn("since");
    c.w.at += 5000;
    c.w.seen.clear();
    for (const id of ["since", "before"]) c.marks.wentQuiet(id, 10_000);
    assert.deepEqual(await c.settled(), [mark("since")]);
    c.marks.leftAlone("before", 60_000);
    assert.deepEqual(await c.settled(), [mark("before")]);
    c.marks.stop();
  });

  test("a stretch that ends after its last reply was seen says nothing new", async () => {
    const c = chats();
    for (const id of ["a", "left"]) {
      c.row(id);
      c.stretch(id, 5);
    }
    c.w.seen.add("left");
    c.turn("a");
    c.turn("left");
    c.marks.cameToSight("a");
    c.w.seen.clear();
    c.marks.leftAlone("left", 0);
    c.stretch("a", null);
    c.stretch("left", null);
    assert.deepEqual(await c.settled(), []);
    c.marks.stop();
  });

  test("a thread that ended well is seen by itself a quiet minute after; one that failed, works again, was marked by hand or stands under no lead is not", async () => {
    const c = chats();
    const thread = { thread: true, led: true };
    for (const id of ["well", "bad", "hand", "busy", "alone"]) c.row(id, id === "alone" ? { thread: true } : thread);
    c.row("left", { ...thread, unread: true });
    c.w.quiet = ["left"];
    c.turn("well");
    c.turn("bad", "error");
    c.turn("busy");
    c.turn("alone");
    assert.deepEqual(await c.settled(), [mark("well"), mark("bad"), mark("busy"), mark("alone")]);
    c.byHand("hand", true);
    c.turn("hand");
    c.w.at += 60_000;
    c.run("busy", "running", "more");
    assert.deepEqual((await c.settled(200)).sort(), [gone("busy"), gone("left"), gone("well")]);
    // The failed one goes on: what its mark stood for is past, and this end is one like any.
    c.turn("bad");
    assert.deepEqual(await c.settled(), [gone("bad"), mark("bad")]);
    assert.deepEqual(await c.settled(200), [gone("bad")]);
    c.marks.stop();
  });
});

test("a chat is in sight where an open window shows it, its window in sight and touched lately", () => {
  const w = new SessionWriters();
  /** @type {any[]} */
  const said = [];
  w.onSeen = (c, ms) => said.push(ms ? [c, ms] : c);
  w.onAway = (c, ms) => said.push([c, ms]);
  w.onLost = (c, ms) => said.push(["lost", c, ms]);
  const shut = w.connect("A");
  w.open("A", "c1");
  assert.deepEqual([w.seenNow("c1"), w.seenNow("c2"), said.splice(0)], [true, false, ["c1"]]);
  w.open("A", "c1", { peek: true });
  assert.deepEqual(said, [], "said once");
  w.open("B", "c2");
  assert.deepEqual([w.seenNow("c2"), said], [false, []], "a window whose stream is not open counts for nothing");
  w.open("A", "c1", { peek: true, hidden: true });
  assert.deepEqual([w.seenNow("c1"), w.writerOf("c1"), said.splice(0)], [false, "A", [["c1", 0]]], "out of sight it writes the chat still");
  // (fails before: yes — a write made as the person acted in a tab put the chat in sight there, hidden or not)
  assert.deepEqual([w.refusal("c1", "A", { take: "c1" }), w.refusal("c2", "A", { take: "c2" }), w.writerOf("c2"), w.seenNow("c1"), w.seenNow("c2")], [null, null, "A", false, false], "a write there takes the writing, never the sight");
  w.open("A", "c1", { peek: true, awayMs: 4 });
  w.open("A", "c1", { peek: true, hidden: true, awayMs: 9 });
  assert.deepEqual(said.splice(0), [["c1", 4], ["c1", 9]], "how long ago the person was at it, as it comes and as it goes");
  w.open("A", "c1", { peek: true });
  w.open("A", "c2", { peek: true, awayMs: 2, leftMs: 7 });
  assert.deepEqual(said.splice(0), ["c1", ["c1", 7], ["c2", 2]], "one chat for another: how long ago it left the first");
  w.open("A", "c2");
  w.open("A", null);
  assert.equal(w.seenNow("c2"), false, "another page shown");
  w.open("A", "c1");
  said.splice(0);
  shut();
  assert.deepEqual([w.seenNow("c1"), said], [false, []], "its stream gone: by the person or not, it does not say");
  w.open("C", "c3");
  const cut = w.connect("C");
  assert.deepEqual([w.seenNow("c3"), said.splice(0)], [true, [["c3", Infinity]]], "in sight as its stream opens, the person there or not");
  cut(9000);
  cut(9000);
  assert.deepEqual([w.seenNow("c3"), said], [false, [["lost", "c3", 9000]]], "nothing was heard from it for a while before it went");
});

describe("against a running Filament", () => {
  /** @type {any} */ let up;
  /** @type {any} */ let t;
  /** Lets the model answer what it holds. */
  let answer = () => {};
  const answered = new Promise((r) => void (answer = () => r(undefined)));
  before(async () => {
    up = await fakeUpstream(async (call) => {
      const said = JSON.stringify((call.body?.messages || []).at(-1) || "");
      if (said.includes("slowly")) await answered;
      if (said.includes("break")) return { status: 400, json: { type: "error", error: { type: "invalid_request_error", message: "no such thing" } } };
      return anthropicReply(`Said: ${said.length}`, { model: "m-1" });
    });
    t = await startApp({
      memory: true,
      configure: (/** @type {any} */ cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "m-1", upstream: "m", upstreamModel: "{model}", enabled: true }];
      },
    });
  });
  after(async () => {
    answer();
    await t?.stop();
    await up?.close();
  });
  const make = async () => (await (await t.api("/api/sessions", { method: "POST", body: { cwd: t.dataDir, model: "m-1" } })).json()).id;
  const say = async (/** @type {string} */ id, /** @type {string} */ content, headers = {}) => (await t.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content, stream: false }, headers })).text();
  const unread = async (/** @type {string} */ id) => (await (await t.api(`/api/memory/sessions?ids=${id}`)).json()).sessions[0].unread;
  const marked = (/** @type {string} */ id, on = true) => until(async () => (await unread(id)) === on, on ? "its mark" : "its mark gone");
  /** Long enough for a mark to have come. */
  const settled = () => new Promise((r) => setTimeout(r, scaledMs(1600)));
  const shows = (/** @type {string} */ tab, /** @type {string | null} */ chainId, /** @type {any} */ o = {}) => t.api("/api/tabs/open", { method: "PUT", body: { chainId, ...o }, headers: { "x-filament-tab": tab } });

  test("with no window open a chat that finished is marked, and one that failed; the feed tells a phone both, with their last words", async () => {
    const [well, bad] = [await make(), await make()];
    await say(well, "hello");
    await say(bad, "break it");
    await marked(well);
    await marked(bad);
    const ends = async () => (await (await t.api("/api/feed")).json()).rows.filter((/** @type {any} */ r) => r.id.startsWith("end:"));
    const rows = await until(async () => {
      const got = await ends();
      return got.length === 2 && got;
    }, "both ends");
    assert.match(rows.find((/** @type {any} */ r) => r.chain === well).text, /^Said: /);
    assert.equal(rows.find((/** @type {any} */ r) => r.chain === bad).failed, true);
    // What the next start goes by, for a thread left marked: the failed one, whose first call was refused, stays so.
    assert.deepEqual([well, bad].map((id) => endedWell(t.app.memory.archive.getTurns(id, { last: 1 })[0])), [true, false]);
  });

  test("a window that shows it, hidden and back: marked only while nobody sees it", async () => {
    const id = await make();
    const feed = readEvents(await t.api("/api/events?tab=W"));
    await until(() => feed.events.some((e) => e.data?.type === "hello"), "the window's stream");
    try {
      await shows("W", id);
      await say(id, "one");
      await settled();
      assert.equal(await unread(id), false, "in sight as it ended");
      await shows("W", id, { peek: true, hidden: true });
      await say(id, "two", { "x-filament-tab": "W", "x-filament-take": id });
      await marked(id);
      await shows("W", id, { peek: true });
      await marked(id, false);
      // Nobody has touched the window since before its last turn ended.
      await say(id, "three");
      await settled();
      assert.equal(await unread(id), false);
      await shows("W", id, { peek: true, hidden: true, awayMs: 10 * 60_000 });
      await marked(id);
      // Another chat opened there, whose transcript took a while: what ended meanwhile was not seen.
      await shows("W", id, { peek: true });
      await marked(id, false);
      await say(id, "four");
      await settled();
      await shows("W", await make(), { leftMs: 60_000 });
      await marked(id);
      // Put by hand on the chat in sight, it stays there.
      await shows("W", id, { peek: true });
      await marked(id, false);
      await t.api(`/api/sessions/${id}/settings`, { method: "PATCH", body: { patch: { display: { unread: true, unreadStays: true } } } });
      await shows("W", id, { peek: true, hidden: true });
      await shows("W", id, { peek: true });
      await settled();
      assert.equal(await unread(id), true);
    } finally {
      await feed.stop();
    }
  });

  test("a phone counts as a window by its socket alone; in the background, or gone, it sees nothing", async () => {
    const id = await make();
    const ws = new WebSocket(`${t.url.replace(/^http/, "ws")}/api/runs/socket`);
    /** @type {any[]} */
    const got = [];
    ws.onmessage = (e) => got.push(JSON.parse(String(e.data)));
    await new Promise((resolve, reject) => Object.assign(ws, { onopen: resolve, onerror: reject }));
    ws.send(JSON.stringify({ op: "tab", key: "t", tab: "phone" }));
    await until(() => got.some((m) => m.key === "t" && m.tab === true), "counted");
    assert.equal((await (await shows("phone", id)).json()).you, true, "it writes the chat, as a page does");
    await say(id, "one");
    await settled();
    assert.equal(await unread(id), false);
    await shows("phone", id, { peek: true, hidden: true });
    await say(id, "two");
    await marked(id);
    await shows("phone", id, { peek: true });
    await marked(id, false);
    ws.close();
    await until(async () => (await (await shows("other", id, { peek: true })).json()).writer === null, "its socket gone");
    await say(id, "three");
    await marked(id);
  });

  // (fails before: yes — each browser kept which failures it had shown: one seen on the page still needed you on a phone,
  // in the desktop's watch and in the next browser; and Now said "failed" alone, reading the words where no list has them)
  test("a failed agent of yours needs you, in its failure's own words, until its thread is opened anywhere; asked again and failed again, it is new", async () => {
    const id = await make();
    const S = `/api/sessions/${id}/subagents`;
    const launched = await t.api(S, { method: "POST", body: { prompt: "break it", description: "Check", model: "m-1", deliver: false } });
    const sa = (await launched.json()).subagent.id;
    const its = async () => (await (await t.api(S)).json()).subagents.find((/** @type {any} */ r) => r.id === sa);
    const failed = (/** @type {number} */ tries) => until(async () => { const r = await its(); return r.status === "failed" && r.exchanges.length === tries && r; }, "it failed");
    /** The feed's row of it under Needs you. */
    const needs = async () => (await (await t.api("/api/feed")).json()).rows.find((/** @type {any} */ r) => r.id.startsWith("now:") && r.thread === sa && r.group === "needs");
    assert.equal((await failed(1)).exchanges[0].seen, undefined);
    assert.equal((await until(needs, "it needs you")).fact, "failed: no such thing");
    assert.equal((await t.api(`${S}/${sa}/seen`, { method: "POST", body: {} })).status, 200);
    assert.equal((await its()).exchanges[0].seen, true);
    await until(async () => !(await needs()), "it needs you no more");
    assert.equal((await t.api(`${S}/${sa}/follow-up`, { method: "POST", body: { prompt: "", again: true } })).status, 200);
    assert.deepEqual((await failed(2)).exchanges.map((/** @type {any} */ x) => !!x.seen), [true, false]);
    await until(needs, "its second failure needs you");
    assert.equal((await t.api(`${S}/sa_00000000/seen`, { method: "POST", body: {} })).status, 404);
  });

  test("a chat handed to another machine while it worked, or archived, takes no mark here", async () => {
    const [moved, archived] = [await make(), await make()];
    const turns = [say(moved, "slowly"), say(archived, "slowly")];
    for (const id of [moved, archived]) await until(() => t.app.runs.runningIn(id).length > 0, "its turn");
    t.app.chatOwners.hold({ transfer: "0123456789abcdef0123456789abcdef", chats: [moved], to: { id: "m1", name: "Mac" } });
    assert.equal((await t.api(`/api/sessions/${archived}/settings`, { method: "PATCH", body: { patch: { display: { archived: true } } } })).status, 200);
    answer();
    await Promise.all(turns);
    await settled();
    for (const id of [moved, archived]) assert.equal(!!t.app.memory.archive.metaOf(id, ["unread"]).unread, false);
  });
});

describe("a chat whose work outlasts its turn, or a stop", () => {
  const said = (/** @type {any} */ body) => JSON.stringify(body?.messages || []);
  const calls = (/** @type {string} */ name, /** @type {any} */ input) => anthropicReply("", { model: "m-1", stop: "tool_use", blocks: [{ type: "tool_use", id: "c1", name, input }] });
  /** Lets the turn that goes on after the stop answer. */
  let goOn = () => {};
  const wentOn = new Promise((r) => void (goOn = () => r(undefined)));

  // (fails before: yes — with no window open the chat was marked as its turn ended, the build still at work; and as
  // Filament stopped, which its next start went on from)
  test("one whose command runs on is marked as the turn its end wakes is over; one a stop cut, only as it is done at the next start", async () => {
    const root = mkdtempSync(join(tmpdir(), "filament-seen-"));
    const up = await fakeUpstream(async (call) => {
      if (call.kind !== "anthropic" || !call.body?.tools?.length) return undefined;
      const all = said(call.body);
      const answered = all.includes('"tool_result"');
      if (all.includes("build it")) return answered ? anthropicReply("Done.", { model: "m-1" }) : calls("bash_background", { command: 'node -e "setTimeout(()=>process.exit(0),4000)"', grace: 0.1 });
      if (!all.includes("Filament restarted")) return calls("bash", { command: `node -e "require('fs').writeFileSync('started.txt','1');setTimeout(()=>{},60000)"` });
      await wentOn;
      return anthropicReply("Went on.", { model: "m-1" });
    });
    const configure = (/** @type {any} */ cfg) => {
      cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
      cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
      cfg.agentLoop = { ...cfg.agentLoop, enabled: true, permissions: "auto", roots: [root], readerModel: "" };
    };
    /** @type {any} */
    let t = await startApp({ memory: true, keep: true, configure });
    const dataDir = t.dataDir;
    const make = async () => (await (await t.api("/api/sessions", { method: "POST", body: { cwd: root, model: "m-1", preset: "plain" } })).json()).id;
    const say = async (/** @type {string} */ id, /** @type {string} */ content) => (await t.api(`/api/sessions/${id}/turns`, { method: "POST", body: { content, stream: false } })).text().catch(() => "");
    const unread = async (/** @type {string} */ id) => (await (await t.api(`/api/memory/sessions?ids=${id}`)).json()).sessions[0].unread;
    const runsOf = async (/** @type {string} */ id) => (await (await t.api("/api/runs?limit=50")).json()).runs.filter((/** @type {any} */ r) => r.meta?.chain === id && r.kind === "agent-turn");
    try {
      const built = await make();
      await say(built, "build it");
      assert.equal((await runsOf(built)).length, 1, "its turn is over");
      await new Promise((r) => setTimeout(r, scaledMs(1000)));
      assert.equal(await unread(built), false, "its build runs on");
      await until(() => unread(built), "its mark, the build over", { timeoutMs: 30_000 });
      assert.deepEqual((await runsOf(built)).map((/** @type {any} */ r) => r.status), ["done", "done"], "the turn the build's end woke is over too");

      const cut = await make();
      const turn = say(cut, "wait for it").catch(() => "");
      await until(() => existsSync(join(root, "started.txt")), "its command", { timeoutMs: 30_000 });
      await t.stop({ drainMs: 300 });
      await turn;
      t = await startApp({ memory: true, keep: true, dataDir, configure });
      await t.app.resumedAtStart;
      await until(async () => (await runsOf(cut)).some((/** @type {any} */ r) => r.status === "running"), "it goes on");
      assert.equal(await unread(cut), false, "a stop is no end of its work");
      goOn();
      await until(() => unread(cut), "its mark, its work done", { timeoutMs: 20_000 });
    } finally {
      goOn();
      await t.stop().catch(() => {});
      await up.close();
      await removeDirs(dataDir, root);
    }
  });
});
