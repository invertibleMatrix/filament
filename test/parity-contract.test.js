// @ts-check
// The core contract (src/core/parity/contract.js): each item names words in the code that produce it today, every row
// of the hand score of 11-25 is an item or folded into the items' rules, and the score is computed as the owner's
// rubric says (areas by weight, critical items double, what does not apply left out).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AREAS, CHANNELS, CONTRACT, FOLDED, scoreOf } from "../src/core/parity/contract.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
/** The plan's tasks an item may name as closing it (the task graph of 11-26, and s6's of 11-27: the tool gateway). */
const PLAN = new Set(["k1", "k2", "k3", "k4", "k5", "k6", "k7", "k8", "k11", "k13", "k14", "k15", "k16", "n1", "n2", "n3", "n4", "n5", "n6", "n7", "p19", "g-shape", "g-door", "g-results", "g-time", "g-agy", "g-codex", "g-claude", "g-others", "g-native"]);
/** Every row of the hand score of 11-25 (the notes behind a3 and a4), not counting those it marked as not applying. */
const HAND = [
  ...[1, 2, 3, 4, 5, 6, 7, 9, 10, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23].map((n) => `SS${n}`),
  ...Array.from({ length: 11 }, (_, i) => `TL${i + 1}`),
  ...Array.from({ length: 17 }, (_, i) => `MT${i + 1}`),
  ...Array.from({ length: 13 }, (_, i) => `TS${i + 1}`),
  ...Array.from({ length: 6 }, (_, i) => `TE${i + 1}`),
  ...Array.from({ length: 10 }, (_, i) => `WK${i + 1}`),
  ...Array.from({ length: 5 }, (_, i) => `CP${i + 1}`),
  ...Array.from({ length: 14 }, (_, i) => `F${i + 1}`),
  ...Array.from({ length: 8 }, (_, i) => `MM${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `SP${i + 1}`),
  "X1",
  "X2",
];

test("each item has a unique id of its area's letters, a known area, channels and framing", () => {
  const ids = CONTRACT.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length, "ids are unique");
  const areas = new Set(AREAS.map((a) => a.id));
  for (const item of CONTRACT) {
    assert.match(item.id, /^[A-Z]{2}-\d{2}$/, item.id);
    assert.ok(areas.has(item.area), `${item.id}: area ${item.area}`);
    assert.ok(item.what && item.when, `${item.id}: says what and when`);
    assert.ok(item.channels.length, `${item.id}: has channels`);
    for (const c of item.channels) assert.ok(c in CHANNELS, `${item.id}: channel ${c}`);
    assert.ok(["filament", "person", "none"].includes(item.framing), `${item.id}: framing`);
    // Filament's words never ride a channel the agent frames as the person's.
    if (item.framing === "filament") assert.ok(!item.channels.includes("queued-prompt"), `${item.id}: Filament's words on a queued prompt`);
  }
});

test("the areas' weights sum to 100", () => {
  assert.equal(AREAS.reduce((n, a) => n + a.weight, 0), 100);
  for (const a of AREAS) assert.ok(CONTRACT.some((i) => i.area === a.id), `${a.id} has items`);
});

test("each item names words in the code that produce it today, or the plan's task that makes them", () => {
  const wrong = [];
  for (const item of CONTRACT) {
    if (!item.source.length) {
      assert.ok(item.by?.length, `${item.id}: nothing produces it, and no task makes it`);
      continue;
    }
    for (const s of item.source) {
      const path = `${ROOT}${s.file}`;
      if (!existsSync(path)) wrong.push(`${item.id}: no file ${s.file}`);
      else if (!readFileSync(path, "utf8").includes(s.words)) wrong.push(`${item.id}: "${s.words}" is not in ${s.file}`);
    }
  }
  assert.deepEqual(wrong, []);
  for (const item of CONTRACT) for (const t of item.by || []) assert.ok(PLAN.has(t), `${item.id}: task ${t} is not the plan's`);
});

/** Rows of the hand score whose feature is gone (12-26): no item asks for them any more. */
const GONE = Object.freeze(["TE2", "SP2"]);

test("every row of the hand score is an item, folded into the items' rules, or a feature's that is gone", () => {
  const covered = new Set([...CONTRACT.flatMap((i) => i.was || []), ...Object.keys(FOLDED), ...GONE]);
  assert.deepEqual(HAND.filter((r) => !covered.has(r)), []);
  for (const r of covered) assert.ok(HAND.includes(r), `${r} is no row of the hand score`);
});

test("the score: every item met is 100; an area's critical item counts double; what does not apply is left out", () => {
  /** @param {(id: string) => "met" | "unmet" | "na"} f */
  const all = (f) => Object.fromEntries(CONTRACT.map((i) => [i.id, f(i.id)]));
  assert.equal(scoreOf(all(() => "met")).total, 100);
  assert.equal(scoreOf(all(() => "unmet")).total, 0);

  // Memory (5 points): one plain item unmet of its items; MM-01 is plain.
  const memory = CONTRACT.filter((i) => i.area === "memory");
  const max = memory.reduce((n, i) => n + (i.critical ? 2 : 1), 0);
  const one = scoreOf(all((id) => (id === "MM-01" ? "unmet" : "met")));
  assert.equal(one.total, Math.round((100 - (5 * 1) / max) * 10) / 10);
  assert.deepEqual(one.unmet, ["MM-01"]);

  // A critical item weighs twice a plain one in its area.
  const start = CONTRACT.filter((i) => i.area === "start");
  const startMax = start.reduce((n, i) => n + (i.critical ? 2 : 1), 0);
  const crit = scoreOf(all((id) => (id === "SS-10" ? "unmet" : "met")));
  assert.equal(crit.total, Math.round((100 - (25 * 2) / startMax) * 10) / 10);

  // Not applying: left out of its area, so the rest of the area still counts whole.
  assert.equal(scoreOf(all((id) => (id === "MM-07" ? "na" : "met"))).total, 100);
  // A whole area not applying: the other areas share the 100.
  assert.equal(scoreOf(all((id) => (id.startsWith("MM-") ? "na" : "met"))).total, 100);
});

test("the score refuses results that leave an item out or name one that is not there", () => {
  const all = Object.fromEntries(CONTRACT.map((i) => [i.id, /** @type {"met"} */ ("met")]));
  const { ["SS-01"]: _, ...short } = all;
  assert.throws(() => scoreOf(short), /no result for SS-01/);
  assert.throws(() => scoreOf({ ...all, "ZZ-99": "met" }), /no contract item ZZ-99/);
});
