// @ts-check
// A span of usage cut at any minute, or of one account or model (the owner's of 12-26: "filter by custom date and time so
// that i can track my usage from a certain time and data"): each call kept in a line of its own beside the days' sums
// (services/usage-calls.js), a cut day counted anew from them (services/usage-span.js), the calls from before read once
// from the request log, and a day whose calls' times are not known counted whole and named, never guessed at.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { removeDirs } from "./helpers/wait.js";
import { UsageStore } from "../src/services/records.js";
import { localDay } from "../src/services/daily-usage.js";
import { CALLS_DIR, UsageCalls, recordOf, rowOf } from "../src/services/usage-calls.js";
import { momentAt, momentOf, readsSpan } from "../src/services/usage-span.js";
import { usageBreakdown, usageTools } from "../src/app/usage-breakdown.js";
import { csvName, spanAsked } from "../src/http/admin/usage-query.js";

const HOUR = 3_600_000;
/** Noon `back` days ago, and `h` hours from it. @param {number} back @param {number} [h] */
const noon = (back, h = 0) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, 12).getTime() + h * HOUR;
};
let n = 0;
/** A finished call, as the store books one. @param {number} at @param {any} [o] */
const callAt = (at, o = {}) => ({
  id: `c${++n}`,
  ts: new Date(at).toISOString(),
  status: "ok",
  upstream: "work",
  upstreamModel: "opus",
  model: "claude-code/opus",
  tokens: { input: 10, output: 5, cacheRead: 100, cacheWrite: 20, cacheWrite1h: 20, thinking: 2, cacheSeen: true },
  cost: 0,
  listCost: 0.25,
  cacheSaved: 0.5,
  billing: "plan",
  ttftMs: 100,
  totalMs: 2100,
  ua: "OpenCode/2",
  ...o,
});
/** @param {string} [dataDir] */
const storeOf = (dataDir) => new UsageStore({ dataDir: dataDir || ".", options: { logFile: dataDir ? "requests.jsonl" : "", broadcast: false } });
/** A call booked as `finish` books it, at a time of its own. @param {UsageStore} u @param {any} rec */
const book = (u, rec) => {
  u.dailyStore.add(rec);
  u.memDailyStore.add(rec);
  u.calls.add(rec, rec.memoryFor ? undefined : u.dailyStore.whoOf?.(rec));
};
const folder = () => mkdtempSync(join(tmpdir(), "filament-span-"));
/** The figures two answers must share. @param {any} t */
const figures = (t) => {
  const { from, to, days, rows, hours, ...sums } = t;
  const rounded = Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v]));
  return { ...rounded, hours, rows: rows.map((/** @type {any} */ r) => `${r.upstream}|${r.model}|${r.requests}|${r.cacheRead}|${r.cacheWrite1h || 0}|${(r.cache?.saved || 0).toFixed(4)}`).sort() };
};

describe("a call's line", () => {
  test("holds what the days' sums read of a record, and nothing the call said", () => {
    const rec = callAt(noon(0), { inboundBody: { messages: ["secret words"] }, acp: { sessionId: "s" }, estimatedTokens: true, memory: { project: "p1" } });
    const row = rowOf(rec, { client: "OpenCode", project: "p1" });
    assert.ok(!JSON.stringify(row).includes("secret") && !JSON.stringify(row).includes("sessionId"));
    const back = recordOf(row);
    assert.deepEqual(
      { ...back, tokens: { ...back.tokens } },
      {
        id: rec.id, ts: Date.parse(rec.ts), status: "ok", upstream: "work", upstreamModel: "opus", model: "claude-code/opus",
        tokens: { input: 10, output: 5, cacheRead: 100, cacheWrite: 20, thinking: 2, cacheWrite30m: 0, cacheWrite1h: 20, cacheSeen: true },
        cost: 0, listCost: 0.25, cacheSaved: 0.5, billing: "plan", ttftMs: 100, totalMs: 2100, acp: true, estimatedTokens: true, who: { client: "OpenCode", project: "p1" },
      },
    );
  });

  test("a price nothing named stays unknown, and what is not ok says so", () => {
    const back = recordOf(rowOf(callAt(noon(0), { status: "aborted", cost: null, listCost: null, cacheSaved: null, billing: "metered", tokens: { input: 0, output: 0 } })));
    assert.deepEqual([back.status, back.cost, back.listCost, back.cacheSaved, back.billing, back.tokens], ["aborted", undefined, undefined, undefined, "metered", {}]);
  });
});

describe("a span cut at a minute", () => {
  test("counts the calls that began in it, and the days it holds whole by their own sums", async () => {
    const u = storeOf();
    for (const at of [noon(2, -3), noon(2, -1), noon(2, 1), noon(1, 0), noon(1, 5), noon(0, -11)]) book(u, callAt(at));
    // Two days' lines are kept where no file is: the third day back is whole here, and the span begins at one minute of yesterday.
    const cut = await u.over("calls", { from: momentOf(noon(1, 0) + 60_000) });
    assert.deepEqual([cut.whole, cut.store.aggregate(cut.span).requests], [[], 2]);
    const at = await u.over("calls", { from: momentOf(noon(1, 0)), to: momentOf(noon(1, 5)) });
    assert.equal(at.store.aggregate(at.span).requests, 1, "the first minute is in it, the last is not");
    const all = await u.over("calls", { from: localDay(new Date(noon(2))), to: localDay() });
    assert.equal(all.store, u.dailyStore, "days alone are the kept days' own");
  });

  test("any span, account and model comes to what its calls come to, one by one", async () => {
    const dir = folder();
    try {
      const u = storeOf(dir);
      let seed = 7;
      const rnd = (/** @type {number} */ k) => (seed = (seed * 48271) % 2147483647) % k;
      const calls = Array.from({ length: 400 }, () =>
        callAt(noon(4) + rnd(4 * 24 * 60) * 60_000, {
          upstream: ["work", "home", "codex"][rnd(3)], upstreamModel: ["opus", "haiku"][rnd(2)], ua: ["OpenCode/2", "Cursor/1"][rnd(2)], memory: { project: ["p1", "p2"][rnd(2)] },
          status: ["ok", "ok", "ok", "error", "aborted"][rnd(5)], cost: rnd(2) ? 0.5 : null, billing: rnd(2) ? "plan" : "metered",
        }));
      for (const c of calls) book(u, c);
      await u.flush();
      const again = storeOf(dir);
      for (let i = 0; i < 60; i++) {
        const a = noon(5) + rnd(6 * 24 * 60) * 60_000;
        const b = a + 60_000 + rnd(4 * 24 * 60) * 60_000;
        const q = { from: rnd(5) ? momentOf(a) : null, to: rnd(5) ? momentOf(b) : null, account: rnd(3) ? [] : ["home", "codex"], model: rnd(3) ? [] : ["opus"] };
        const got = await again.over("calls", q);
        const want = storeOf();
        for (const c of calls) {
          const t = Date.parse(c.ts);
          if ((q.from && t < a) || (q.to && t >= b) || (q.account.length && !q.account.includes(c.upstream)) || (q.model.length && !q.model.includes(c.upstreamModel))) continue;
          want.dailyStore.add(c);
        }
        assert.deepEqual(figures(got.store.aggregate(got.span)), figures(want.dailyStore.aggregate()), JSON.stringify(q));
        assert.deepEqual(got.store.who(got.span).clients.map((/** @type {any} */ c) => [c.name, c.requests]).sort(), want.dailyStore.who().clients.map((c) => [c.name, c.requests]).sort());
        assert.deepEqual([got.whole, got.unsplit], [[], null]);
      }
    } finally {
      await removeDirs(dir);
    }
  });

  test("a short span's figures by the hour or finer, on this computer's clock, up to now", async () => {
    const u = storeOf();
    for (const at of [noon(0, 0), noon(0, 0.5), noon(0, 1.2)]) book(u, callAt(at));
    const now = noon(0, 2);
    const day = (await u.over("calls", { from: localDay() }, { slots: true, now })).time;
    assert.equal(day?.step, 60);
    assert.equal(day?.slots.length, 14, "midnight to two in the afternoon");
    assert.deepEqual(day?.slots.filter((s) => s.requests).map((s) => [s.at.slice(11), s.requests, s.totalTokens, s.listCost, s.planListCost]), [["12:00", 2, 270, 0.5, 0.5], ["13:00", 1, 135, 0.25, 0.25]]);
    const near = (await u.over("calls", { from: momentOf(noon(0, 0.4)), to: momentOf(noon(0, 1.5)) }, { slots: true, now })).time;
    assert.deepEqual([near?.step, near?.slots[0].at.slice(11), near?.slots.reduce((sum, s) => sum + s.requests, 0)], [5, "12:20", 2]);
    assert.equal((await u.over("calls", { from: localDay(new Date(noon(6))) }, { slots: true, now })).time, null, "a week is drawn by the day");
  });
});

describe("calls whose times are not kept", () => {
  test("a day cut in hours whose lines fall short counts whole and is named; one cut past them is exact", async () => {
    const dir = folder();
    try {
      const u = storeOf(dir);
      // As a build that kept no lines counted the morning, and this one the afternoon.
      u.dailyStore.add(callAt(noon(1, -3)));
      u.dailyStore.add(callAt(noon(1, -2)));
      book(u, callAt(noon(1, 2)));
      const day = localDay(new Date(noon(1)));
      const early = await u.over("calls", { from: momentOf(noon(1, -2.5)) });
      assert.deepEqual([early.whole, early.store.aggregate(early.span).requests], [[day], 3]);
      const late = await u.over("calls", { from: momentOf(noon(1, 1)) });
      assert.deepEqual([late.whole, late.store.aggregate(late.span).requests], [[], 1]);
      // One account of it: its sums are kept, its hours and askers are not.
      const mine = await u.over("calls", { account: ["work"] });
      assert.deepEqual([mine.unsplit, mine.store.aggregate(mine.span).requests, mine.store.who(mine.span).requests], [{ days: 1, requests: 3, last: day }, 3, 0]);
      const none = await u.over("calls", { account: ["codex"] });
      assert.deepEqual([none.unsplit, none.store.aggregate(none.span).requests], [null, 0]);
      await u.flush();
    } finally {
      await removeDirs(dir);
    }
  });

  test("the request log gives them, once, with who asked for each; what the log no longer holds stays unknown", async () => {
    const dir = folder();
    try {
      const u = storeOf(dir);
      const turn = callAt(noon(1, 0.9), { agent: { rounds: 1 }, api: "session" });
      const own = callAt(noon(1, 1), { agentOf: turn.id, ua: "node", memory: { project: "p1" } });
      const other = callAt(noon(1, 3));
      const learn = callAt(noon(1, 2), { memoryFor: { purpose: "learn" } });
      const gone = callAt(noon(3, 0));
      for (const c of [gone, own, turn, other, learn]) (c === turn ? undefined : (u.dailyStore.add(c), u.memDailyStore.add(c)));
      // A call ends before its turn does: its line comes first, in the older file here.
      writeFileSync(join(dir, "requests.jsonl.1"), [own, learn].map((c) => `${JSON.stringify(c)}\n`).join(""));
      writeFileSync(join(dir, "requests.jsonl"), `${JSON.stringify(turn)}\n{"torn`);
      appendFileSync(join(dir, "requests.jsonl"), `\n${JSON.stringify(other)}\n`);
      const cut = await u.over("calls", { from: momentOf(noon(1, 0)), to: momentOf(noon(1, 2.5)) });
      assert.deepEqual([cut.whole, cut.store.aggregate(cut.span).requests], [[], 1], "a turn's own record is no call");
      assert.deepEqual(cut.store.who(cut.span).clients.map((/** @type {any} */ c) => c.name), ["Filament harness"], "by the turn its line comes after");
      assert.deepEqual(cut.store.who(cut.span).projects.map((/** @type {any} */ p) => p.id), ["p1"]);
      const mem = await u.over("memory", { from: momentOf(noon(1, 1.5)), to: momentOf(noon(1, 2.5)) });
      assert.deepEqual(mem.store.aggregate(mem.span).rows.map((/** @type {any} */ r) => [r.purpose, r.requests]), [["learn", 1]]);
      const before = await u.over("calls", { from: momentOf(noon(3, -0.5)) });
      assert.deepEqual([before.whole, before.store.aggregate(before.span).requests], [[localDay(new Date(noon(3)))], 3]);
      assert.ok(existsSync(join(dir, CALLS_DIR, "filled.json")) && !u.calls.mayFill(noon(1)), "read once");
      // Nothing is said twice after a restart.
      const again = storeOf(dir);
      assert.equal(again.calls.rowsOf(localDay(new Date(noon(1)))).length, 3);
      assert.equal(again.calls.mayFill(noon(1)), false);
    } finally {
      await removeDirs(dir);
    }
  });
});

describe("the calls' files", () => {
  test("a line a call, by the day it began; one torn by a crash is passed over, and what waits to be written is read too", async () => {
    const dir = folder();
    try {
      const calls = new UsageCalls({ dataDir: dir });
      const day = localDay(new Date(noon(1)));
      calls.add(callAt(noon(1, 1)));
      await calls.flush();
      calls.add(callAt(noon(1, 0)));
      appendFileSync(join(dir, CALLS_DIR, `${day}.jsonl`), '{"i":"torn');
      assert.deepEqual(calls.rowsOf(day).map((r) => r.t), [noon(1, 0), noon(1, 1)], "the oldest first");
      calls.add(callAt(noon(1, 2), { status: "pending" }));
      await calls.flush();
      assert.deepEqual(readdirSync(join(dir, CALLS_DIR)), [`${day}.jsonl`]);
      assert.equal(new UsageCalls({ dataDir: dir }).rowsOf(day).length >= 1, true);
    } finally {
      await removeDirs(dir);
    }
  });

  test("a line torn by a crash costs only itself: the next begins on its own", async () => {
    const dir = folder();
    try {
      const day = localDay(new Date(noon(1)));
      const first = new UsageCalls({ dataDir: dir });
      first.add(callAt(noon(1)));
      await first.flush();
      appendFileSync(join(dir, CALLS_DIR, `${day}.jsonl`), '{"i":"torn');
      const next = new UsageCalls({ dataDir: dir });
      next.add(callAt(noon(1, 1)));
      await next.flush();
      assert.equal(new UsageCalls({ dataDir: dir }).rowsOf(day).length, 2);
      assert.match(readFileSync(join(dir, CALLS_DIR, `${day}.jsonl`), "utf8"), /"torn\n\{"i"/);
    } finally {
      await removeDirs(dir);
    }
  });
});

// (fails before: yes — the review of the ranges, 12-26: the lines of an append that failed were gone, and nothing read
// the log for them again)
describe("lines that did not reach their file", () => {
  test("held for the next append where one fails", async () => {
    const dir = folder();
    try {
      const day = localDay(new Date(noon(1)));
      const file = join(dir, CALLS_DIR, `${day}.jsonl`);
      /** @type {string[]} */
      const said = [];
      const calls = new UsageCalls({ dataDir: dir, log: (_level, msg) => void said.push(msg) });
      mkdirSync(file, { recursive: true });
      calls.add(callAt(noon(1)));
      await calls.flush();
      assert.match(said.join(), /could not write usage-calls\//);
      calls.add(callAt(noon(1, 1)));
      assert.equal(calls.rowsOf(day).length, 2);
      rmdirSync(file);
      await calls.flush();
      assert.equal(new UsageCalls({ dataDir: dir }).rowsOf(day).length, 2);
    } finally {
      await removeDirs(dir);
    }
  });

  test("read from the log again for a day that was not over when it was last read, and no sooner than hours on", async () => {
    const dir = folder();
    try {
      const u = storeOf(dir);
      const lost = callAt(noon(1));
      u.dailyStore.add(lost);
      writeFileSync(join(dir, "requests.jsonl"), `${JSON.stringify(lost)}\n`);
      const filled = (/** @type {number} */ at) => {
        mkdirSync(join(dir, CALLS_DIR), { recursive: true });
        writeFileSync(join(dir, CALLS_DIR, "filled.json"), JSON.stringify({ at: new Date(at).toISOString(), days: 0 }));
      };
      const asked = { from: momentOf(noon(1, -0.5)), to: momentOf(noon(1, 0.5)) };
      const whole = async (/** @type {number} */ at) => {
        filled(at);
        const again = storeOf(dir);
        again.dailyStore.add(lost);
        return (await again.over("calls", asked)).whole.length;
      };
      assert.equal(await whole(noon(0, -1)), 1, "the day was over: the log gave what it had");
      assert.equal(await whole(Date.now() - HOUR), 1, "an hour ago is too soon to look again");
      assert.equal(await whole(noon(1, -6)), 0, "read again, and found");
      await u.flush();
    } finally {
      await removeDirs(dir);
    }
  });

  test("the lines on disk are read while the log is off, and none is written", async () => {
    const dir = folder();
    try {
      const day = localDay(new Date(noon(0)));
      const on = new UsageCalls({ dataDir: dir });
      on.add(callAt(noon(0)));
      await on.flush();
      const off = new UsageCalls({ dataDir: dir, persist: false });
      off.add(callAt(noon(0, 1)));
      assert.equal(off.rowsOf(day).length, 2);
      await off.flush();
      assert.equal(new UsageCalls({ dataDir: dir }).rowsOf(day).length, 1);
    } finally {
      await removeDirs(dir);
    }
  });
});

describe("one account over more days than its calls are read for", () => {
  // (fails before: yes — the day a span began in was counted whole there, its calls' times on disk all the same)
  test("the day it begins in is still cut at its minute", async () => {
    const dir = folder();
    try {
      const u = storeOf(dir);
      for (let back = 0; back <= 70; back++) for (const h of [-1, 1]) book(u, callAt(noon(back, h)));
      await u.flush();
      const got = await u.over("calls", { from: momentOf(noon(70)), account: ["work"] });
      assert.deepEqual([got.whole, got.store.aggregate(got.span).requests, got.unsplit?.days], [[], 141, 8]);
    } finally {
      await removeDirs(dir);
    }
  });
});

describe("what a span is asked by", () => {
  test("a day or a minute of one, by the calendar; nothing else", () => {
    assert.deepEqual(["2026-12-26", "2026-12-26T14:30", "2026-12-26T24:00", "2026-02-30", "2026-12-26 14:30", "yesterday", ""].map((v) => momentAt(v) != null), [true, true, false, false, false, false, false]);
    assert.equal(momentOf(/** @type {number} */ (momentAt("2026-12-26T14:30"))), "2026-12-26T14:30");
    assert.equal(readsSpan({ from: null, to: "2026-12-26T14:30" }), true);
    assert.equal(readsSpan({ from: "x", to: null }), false);
    assert.deepEqual(spanAsked(new URLSearchParams("from=2026-12-26&account=a&account=b&model=")), { from: "2026-12-26", to: null, account: ["a", "b"], model: [], error: "" });
    const now = /** @type {number} */ (momentAt("2026-12-26T15:42"));
    assert.deepEqual(spanAsked(new URLSearchParams({ range: "since tuesday 14:30" }), now), { from: "2026-12-22T14:30", to: null, account: [], model: [], error: "" });
    assert.equal(spanAsked(new URLSearchParams({ range: "bananas" }), now).error, "“bananas” is no day or time I can read.");
    assert.match(spanAsked(new URLSearchParams("from=yesterday"), now).error, /^from\/to must look like/);
    assert.equal(csvName("filament-usage", { from: "2026-12-26T14:30", to: null }), 'attachment; filename="filament-usage-2026-12-26-1430.csv"');
  });

  test("the breakdown of a filter: what can be chosen stays whole, and an agent on a key is no plan", async () => {
    const u = storeOf();
    book(u, callAt(noon(0), { billing: "metered", cost: 0.25 }));
    book(u, callAt(noon(0), { upstream: "codex", upstreamModel: "astra" }));
    const cfg = { upstreams: [{ id: "work", name: "Claude Code (agent via ACP)", type: "acp", acp: { command: "claude-agent-acp" } }, { id: "codex", name: "Codex", type: "acp", acp: { command: "codex-acp" } }] };
    const b = await usageBreakdown({ usage: u, config: { get: () => cfg } }, { days: 1, account: ["work"] });
    assert.deepEqual([b.total.requests, b.every, b.accounts.work.billing, Object.keys(b.accounts).sort()], [1, { accounts: ["work", "codex"], models: ["opus", "astra"] }, "metered", ["codex", "work"]]);
    assert.match(b.now, /^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
    assert.ok(b.zone);
  });
});

describe("the tools of a span", () => {
  test("each call by its own time, whenever its run began; a run whose events are gone is said", async () => {
    const at = noon(0);
    /** @type {Record<string, any>} */
    const logs = {
      long: { events: [{ n: 1, type: "tool-start", name: "Read", ts: at - HOUR }, { n: 2, type: "tool-start", name: "bash", ts: at + 1 }, { n: 3, type: "tool-start", name: "read", ts: at + 2 }], gap: null },
      gone: null,
    };
    const runs = {
      listRuns: () => [{ id: "long", startedAt: at - 2 * HOUR, endedAt: null }, { id: "gone", startedAt: at, endedAt: at + 5 }, { id: "old", startedAt: at - 9 * HOUR, endedAt: at - 8 * HOUR }],
      events: (/** @type {string} */ id, /** @type {any} */ o) => (assert.deepEqual([o.types, o.bodies], [["tool-start"], false]), logs[id]),
    };
    assert.deepEqual(await usageTools({ runs }, { from: momentOf(at), to: null }), { tools: [{ name: "bash", n: 1 }, { name: "read", n: 1 }], runs: 2, read: 2, lost: 1 });
  });
});
