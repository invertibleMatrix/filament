// @ts-check
// The usage file holds up to KEEP_DAYS days and is saved every 1.5 s while traffic flows. Its I/O was already off the
// event loop; its text was not: every save stringified every day of the year (~6.7 MB at the ceiling), though a save
// changes only the days its records fell on. Each day's text is kept until a record changes the day, and the file is
// the same bytes a whole stringify gives.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DailyUsage, localDay } from "../src/services/daily-usage.js";
import { cacheSaved } from "../src/app/usage-breakdown.js";
import { removeTreeSync } from "../src/files/remove-tree.js";

/** @type {string[]} */
const made = [];
after(() => {
  for (const d of made) removeTreeSync(d);
});
const folder = () => {
  const d = mkdtempSync(join(tmpdir(), "daily-inc-"));
  made.push(d);
  return d;
};
const DAY = 86_400_000;
/** A finished request on a day so many back from now. @param {number} back @param {string} [model] */
const rec = (back, model = "m1") => ({ ts: Date.now() - back * DAY, status: "ok", upstream: "u", model, tokens: { input: 100, output: 20, cacheRead: 5 }, cost: 0.01, totalMs: 900, ttftMs: 100 });

test("what each connection cost since a day: the days before it left out, a free one not named", () => {
  const d = new DailyUsage({ dataDir: folder() });
  for (const r of [rec(0), rec(1), rec(40), { ...rec(0), upstream: "free", cost: 0 }, { ...rec(0), upstream: "v", cost: 0.5 }]) d.add(r);
  const sums = d.spentSince(localDay(new Date(Date.now() - 2 * DAY)));
  assert.deepEqual([...sums].map(([id, cost]) => [id, Number(cost.toFixed(4))]).sort(), [["u", 0.02], ["v", 0.5]]);
});

/** The file as written, and what one stringify of the whole gives for it. @param {DailyUsage} d */
const onDisk = (d) => {
  const text = readFileSync(join(String(d.dataDir), "daily-usage.json"), "utf8");
  const j = JSON.parse(text);
  return { text, whole: JSON.stringify({ version: j.version, savedAt: j.savedAt, days: d.days }) };
};

/** How many day objects `fn` stringified, and how many times the whole of them. @param {DailyUsage} d @param {() => Promise<unknown> | null} fn */
const dayTexts = async (d, fn) => {
  const was = JSON.stringify;
  let n = 0;
  let whole = 0;
  JSON.stringify = /** @type {any} */ ((/** @type {any[]} */ ...a) => {
    if (a[0] && Object.values(d.days).includes(a[0])) n++;
    if (a[0]?.days === d.days) whole++;
    return was.apply(JSON, /** @type {any} */ (a));
  });
  try {
    await fn();
  } finally {
    JSON.stringify = was;
  }
  return { n, whole };
};

// (fails before: yes — a save stringified all of the year's days within one stringify of the whole file)
test("a save stringifies only the days its records changed, and the file is what one stringify of the whole gives", async () => {
  const dir = folder();
  const d = new DailyUsage({ dataDir: dir, log: () => {} });
  for (let back = 0; back < 60; back++) d.add(rec(back));
  const first = await dayTexts(d, () => d.flush());
  assert.deepEqual(first, { n: 60, whole: 0 }, "the first save: every day once, the whole never");
  assert.equal(onDisk(d).text, onDisk(d).whole);
  d.add(rec(0, "m2"));
  d.add(rec(0));
  d.add(rec(10));
  const next = await dayTexts(d, () => d.flush());
  assert.deepEqual(next, { n: 2, whole: 0 }, "today and the day ten back");
  const { text, whole } = onDisk(d);
  assert.equal(text, whole);
  // Read back as before.
  const again = new DailyUsage({ dataDir: dir });
  assert.deepEqual(again.list(), d.list());
  // A store read from its file keeps nothing stale: its first save writes the days it read, and what it adds.
  again.add(rec(1));
  await again.flush();
  assert.equal(onDisk(again).text, onDisk(again).whole);
  assert.equal(again.list().find((x) => x.day === d.list()[1].day)?.requests, 2);
});

test("days past the ceiling leave the file and their kept text with them", async () => {
  const dir = folder();
  const d = new DailyUsage({ dataDir: dir, log: () => {} });
  for (let back = 0; back < 405; back++) d.add(rec(back));
  await d.flush();
  assert.equal(Object.keys(d.days).length, 400);
  assert.equal(onDisk(d).text, onDisk(d).whole);
  d.add(rec(0));
  await d.flush();
  const { text, whole } = onDisk(d);
  assert.equal(text, whole);
  assert.equal(Object.keys(JSON.parse(text).days).length, 400);
});

test("daily savings use write lifetimes when present and preserve earlier rows through reload", async () => {
  const dataDir = folder();
  const d = new DailyUsage({ dataDir });
  const model = "sample";
  const old = { ...rec(2, model), tokens: { cacheWrite: 1000 } };
  d.add(old);
  await d.flush();
  const again = new DailyUsage({ dataDir });
  assert.ok(!("writeSplits" in Object.values(again.days)[0]));
  again.add({ ...old, tokens: { cacheWrite: 1000, cacheWrite1h: 1000 } });
  again.add({ ...rec(1, model), tokens: { cacheWrite: 3000, cacheWrite30m: 1000, cacheWrite12h: 2000 } });
  again.add({ ...rec(0, model), tokens: { cacheWrite: 1000, cacheWrite12h: 1000 } });
  await again.flush();
  const after = new DailyUsage({ dataDir });
  const { rows } = after.aggregate();
  assert.equal(rows.length, 1);
  const [r] = rows;
  assert.deepEqual([r.cacheWrite, r.cacheWrite1h, r.cacheWrite30m, r.cacheWrite12h, r.totalTokens], [6000, 1000, 1000, 3000, 6000]);
  const price = () => ({ pricing: { [model]: { input: 2, output: 8, cacheRead: 0.2, cacheWrite: 3, cacheWrite12h: 7 } } });
  // Six thousand at the input rate would cost $0.012. Actual writes at 3, 4 and 7 cost $0.031.
  assert.equal(cacheSaved(rows, price).usd, -0.019);
  assert.equal(after.list().some(day => "writeSplits" in day), false);
});
