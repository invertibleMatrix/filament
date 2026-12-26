// @ts-check
// A range typed in words on Settings › Usage stats (the owner's of 12-26), read against the server's clock: Saturday,
// December 26, 2026, 15:42 throughout.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checked, fieldOf, momentIn, readSpan, wordOfField, zoneWords } from "../src/ui/harness/lib/span.js";
import { weeklyStarts } from "../src/ui/harness/settings/usage-span.js";

const NOW = "2026-12-26T15:42";
/** What words are read as: its two ends, or what is wrong with them. @param {string} words */
const read = (words) => {
  const s = readSpan(words, NOW);
  return "error" in s ? s.error : `${s.from} > ${s.to || "now"}`;
};
/** @param {Record<string, string>} table */
const all = (table) => assert.deepEqual(Object.fromEntries(Object.keys(table).map((k) => [k, read(k)])), table);

test("the server and the page read the same words the same way: the page's copy is core's", () => {
  /** The file past its own opening words. @param {string} file */
  const code = (file) => readFileSync(new URL(file, import.meta.url), "utf8").replace(/\r/g, "").replace(/^(\/\/.*\n)+/, "");
  assert.equal(code("../src/ui/harness/lib/span.js"), code("../src/core/span.js"));
});

test("a beginning that runs on to now", () => {
  all({
    "since tuesday 14:30": "2026-12-22T14:30 > now",
    "since last tuesday at 2:30 p.m.": "2026-12-22T14:30 > now",
    "tuesday 2:30pm": "2026-12-22T14:30 > now",
    "since yesterday": "2026-12-25 > now",
    "since thursday noon": "2026-12-24T12:00 > now",
    "since dec 22": "2026-12-22 > now",
    "from the 22nd of dec at midnight": "2026-12-22T00:00 > now",
    "since 1 december, 2025": "2025-12-01 > now",
    "14:30": "2026-12-26T14:30 > now",
    "since 9am": "2026-12-26T09:00 > now",
    today: "2026-12-26 > now",
    "this week": "2026-12-21 > now",
    "this month": "2026-12-01 > now",
  });
});

test("a time or a day still to come today is its last one", () => {
  all({ "16:30": "2026-12-25T16:30 > now", "saturday 16:00": "2026-12-19T16:00 > now", "since saturday": "2026-12-26 > now", "since dec 28": "2025-12-28 > now" });
});

test("the last so long, to the minute", () => {
  all({
    "last 5 hours": "2026-12-26T10:42 > now",
    "5h": "2026-12-26T10:42 > now",
    "past 90 min": "2026-12-26T14:12 > now",
    "last hour": "2026-12-26T14:42 > now",
    "in the last 3 days": "2026-12-23T15:42 > now",
    "past week": "2026-12-19T15:42 > now",
    "2 hours ago": "2026-12-26T13:42 > now",
  });
});

test("one day whole, and from one moment to another", () => {
  all({
    yesterday: "2026-12-25 > 2026-12-25",
    "dec 22": "2026-12-22 > 2026-12-22",
    wednesday: "2026-12-23 > 2026-12-23",
    "3 days ago": "2026-12-23 > 2026-12-23",
    "last week": "2026-12-14 > 2026-12-20",
    "last month": "2026-11-01 > 2026-11-30",
    "dec 20 to dec 22": "2026-12-20 > 2026-12-22",
    "dec 20 – dec 22": "2026-12-20 > 2026-12-22",
    "22 dec 14:30 until 24 dec": "2026-12-22T14:30 > 2026-12-24",
    "2026-12-20 to 2026-12-22T09:15": "2026-12-20 > 2026-12-22T09:15",
    "tuesday 14:00 to 16:00": "2026-12-22T14:00 > 2026-12-22T16:00",
    "tuesday 22:00 to 02:00": "2026-12-22T22:00 > 2026-12-23T02:00",
    "between monday and wednesday": "2026-12-21 > 2026-12-23",
    "friday to monday": "2026-12-25 > 2026-12-28",
    "from 10:00 to now": "2026-12-26T10:00 > now",
  });
});

test("what is no range says why, and nothing is guessed at", () => {
  all({
    "": "",
    banana: "“banana” is no day or time I can read.",
    "since tuesday-ish": "“-ish” is no day or time I can read.",
    "since feb 30": "There is no 30 Feb in the calendar.",
    "2026-13-01": "There is no 2026-13-01 in the calendar.",
    "25:00": "25:00 is no time of day.",
    "13pm": "13pm is no time of day.",
    "5/6": "5/6 could be two days. Write it as 2026-12-26, or with the month's name.",
    "dec 27 2026": "That is still to come.",
    "dec 24 to dec 22": "It ends before it begins.",
    "mon to tue to wed": "Say one beginning and one end.",
    "0 hours": "Nothing began less than a minute ago.",
  });
});

// (fails before: yes — the review of the ranges, 12-26: each was read as another span, or refused)
test("a day said at the end alone is the beginning's too, and an end without its year is the first after it began", () => {
  all({
    "14:00 to 16:00 tuesday": "2026-12-22T14:00 > 2026-12-22T16:00",
    "9am to 5pm yesterday": "2026-12-25T09:00 > 2026-12-25T17:00",
    "22:00 to 02:00 tuesday": "2026-12-21T22:00 > 2026-12-22T02:00",
    "dec 1 to dec 31": "2026-12-01 > 2026-12-31",
    "dec 20 2025 to dec 22": "2025-12-20 > 2025-12-22",
    "nov 1 to jan 5": "2026-11-01 > 2027-01-05",
    "dec 20 to dec 10": "It ends before it begins.",
    "since dec 22 1430": "“1430” is no day or time I can read.",
  });
});

test("an hour is an hour on the night the clock is put back or on; a day is the calendar's", () => {
  const of = (/** @type {string} */ words, /** @type {string} */ now) => /** @type {any} */ (readSpan(words, now, "America/New_York")).from;
  assert.equal(of("last 5 hours", "2026-11-01T03:00"), "2026-10-31T23:00");
  assert.equal(of("last hour", "2026-03-08T03:10"), "2026-03-08T01:10");
  assert.equal(of("2 hours ago", "2026-03-08T04:30"), "2026-03-08T01:30");
  assert.equal(of("last 2 days", "2026-11-02T09:00"), "2026-10-31T09:00");
});

test("the two fields and the words say the same span; midnight is the day itself", () => {
  assert.deepEqual([fieldOf("2026-12-22"), fieldOf("2026-12-22T14:30"), fieldOf("2026-12-22", true), fieldOf(null)], ["2026-12-22T00:00", "2026-12-22T14:30", "2026-12-23T00:00", ""]);
  assert.deepEqual([wordOfField("2026-12-22T00:00"), wordOfField("2026-12-22T14:30"), wordOfField("2026-12-23T00:00", true)], ["2026-12-22", "2026-12-22T14:30", "2026-12-22"]);
  assert.deepEqual(checked({ from: "2026-12-22", to: "2026-12-22T00:00" }, NOW), { error: "It ends before it begins." });
});

test("an instant by the clock of the computer Filament runs on, whose zone is said", () => {
  assert.equal(momentIn(Date.parse("2026-12-26T19:30:00Z"), "Asia/Karachi"), "2026-12-27T00:30");
  assert.deepEqual([zoneWords("Asia/Karachi"), zoneWords("America/New_York"), zoneWords("UTC")], ["Karachi time", "New York time", "UTC"]);
});

test("an account's week began where its weekly limit last reset; a window that says no end has none", () => {
  const now = Date.parse("2026-12-26T10:00:00Z");
  const week = (/** @type {any} */ o) => ({ account: { windows: [{ kind: "session", windowMins: 300, resetsAt: now }, { kind: "weekly", windowMins: 10_080, ...o }] } });
  assert.deepEqual(weeklyStarts([
    { name: "Claude Code", ...week({ resetsAt: Date.parse("2026-12-29T09:00:00Z") }) },
    { name: "Codex", ...week({ resetsAt: Date.parse("2026-12-26T09:00:00Z") }) },
    { name: "Idle since", ...week({ resetsAt: Date.parse("2026-12-05T09:00:00Z") }) },
    { name: "Grok", ...week({ resetsAt: null }) },
    { name: "Opus alone", ...week({ resetsAt: now, models: ["opus"] }) },
    { name: "None", account: null },
  ], now), [{ name: "Codex", at: Date.parse("2026-12-26T09:00:00Z") }, { name: "Idle since", at: Date.parse("2026-12-26T09:00:00Z") }, { name: "Claude Code", at: Date.parse("2026-12-22T09:00:00Z") }]);
});
