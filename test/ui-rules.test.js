// @ts-check
// The rules every bar lists a person's chats by (src/ui/rules/), the desktop's and the phone apps': one fixture of
// families over three machines — moved, pinned, left out, at work — gives the same rows in the real left bar of each
// machine and in the list of a phone, which is no machine of theirs. And the folder stands by itself, so a phone app
// takes it as it is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { all, bar, closeBar, deskOf, wordsOf } from "./helpers/desk-bar.js";
import { recordsOf } from "./helpers/bar-families.js";
import { readDesk } from "../src/ui/harness/lib/desk.js";
import { ofNone } from "../src/ui/rules/family.js";
import { listed } from "../src/ui/rules/lists.js";
import { deskGroups, deskMarks, listedNow } from "../src/ui/rules/now.js";

/** @type {{ machines: { id: string, name: string }[], cases: import("./helpers/bar-families.js").FamilyCase[] }} */
const { machines: MACHINES, cases } = JSON.parse(readFileSync(new URL("./fixtures/bar-families.json", import.meta.url), "utf8"));
const nameOf = (/** @type {string} */ id) => MACHINES.find((m) => m.id === id)?.name;
/** @typedef {import("./helpers/bar-families.js").FamilyCase} FamilyCase */
/** @typedef {{ now: any[], rows: any[] }} Lists  as the fixture says them */

/** A lead's finished line in Now, its threads behind it. */
const FINISHED = /^\d+ finished$/;

/** By machine, each bar lists its own first: the machines in the fixture's order. @param {any[]} rows */
function byMachines(rows) {
  /** @type {any[][]} */
  const parts = [];
  for (const r of rows) if (parts.length && !(typeof r === "string" && r.startsWith("@"))) parts[parts.length - 1].push(r); else parts.push([r]);
  const at = (/** @type {any[]} */ p) => MACHINES.findIndex((m) => p[0] === `@ ${m.name}`);
  return parts.filter((p) => p.length > 1).sort((a, b) => at(a) - at(b)).flat();
}

/** What the real bar of a machine lists. @param {FamilyCase} c @param {{ id: string, name: string }} here @returns {Promise<Lists>} */
async function atMachine(c, here) {
  const { state } = await import("../src/ui/harness/state.js");
  state.config = /** @type {any} */ ({ ui: { desk: { hidden: c.hidden || [] } } });
  const others = MACHINES.filter((m) => m !== here);
  const { host } = await bar(recordsOf(c.chats, here.id), await deskOf(here, others.map((m) => [m, recordsOf(c.chats, m.id)])), { by: c.byMachine ? "machine" : "workspace" });
  /** @type {Lists} */
  const out = { now: [], rows: [] };
  let group = "";
  const walk = (/** @type {any} */ el, /** @type {number} */ deep) => {
    const is = (/** @type {string} */ cls) => el.classList?.contains(cls);
    if (is("now-group")) group = /^Needs/.test(el.textContent) ? "needs" : /^Work/.test(el.textContent) ? "works" : "done";
    else if (is("pinned-head")) out.rows.push("# Pinned");
    else if (is("desk-machine")) out.rows.push(`@ ${el.textContent}`);
    else if (is("sess-group")) out.rows.push(`# ${wordsOf(el, "proj")}`);
    const title = is("now-row") ? "now-title" : is("now-under") ? "now-under-name" : is("sess-row") && !is("row-done") ? "sess-title" : "";
    if (title) {
      const words = wordsOf(el, title);
      const said = all(el, "row-on")[0]?.getAttribute("aria-label") || `on ${here.name}`;
      const to = MACHINES.find((m) => said === `going to ${m.id}` || said === `going to ${m.name}`)?.id;
      const row = [deep, words, to ? { to } : MACHINES.find((m) => said.startsWith(`on ${m.name}`))?.id];
      if (title === "sess-title") out.rows.push(row);
      else out.now.push([group, ...(FINISHED.test(words) ? [deep, words] : row)]);
      return;
    }
    for (const kid of el.children || []) walk(kid, deep + (is("row-threads") || is("now-threads") ? 1 : 0));
  };
  walk(host, 0);
  await closeBar();
  return c.byMachine ? { ...out, rows: byMachines(out.rows) } : out;
}

/** What a phone lists, which is none of the machines and hears each alike. @param {FamilyCase} c @returns {Promise<Lists>} */
async function atPhone(c) {
  const desk = readDesk(await deskOf({ id: "", name: "Phone" }, MACHINES.map((m) => [m, recordsOf(c.chats, m.id)])));
  assert.ok(desk);
  const hidden = new Set(c.hidden || []);
  const theirs = deskGroups(desk, hidden);
  /** @typedef {{ key: string, chain: string, thread: string | null, group: "needs" | "works" | "done", at: number, seen?: boolean }} PhoneRow */
  const now = listedNow(desk, /** @type {import("../src/ui/rules/now.js").Now<PhoneRow>} */ (theirs), {
    hidden,
    made: (chat) => ({ key: chat.key, chain: chat.key, thread: null, group: "done", at: chat.last?.at || chat.when, seen: !chat.unread && !chat.last?.failed }),
    settled: (r) => r.group === "done" && !!r.seen,
  });
  const chats = new Map(desk.machines.flatMap((m) => m.recent.map((x) => [x.key, x])));
  /** @param {number} deep @param {import("../src/ui/rules/family.js").Chat | undefined} chat */
  const said = (deep, chat) => [deep, chat?.title, chat?.away?.standing === "held" ? { to: chat.away.to.id } : chat?.runsOn?.machine.id || chat?.machine.id];
  const { pinned, projects } = listed(desk, { hidden, inNow: now.shown, marks: deskMarks(theirs), byMachine: c.byMachine });
  /** @param {string} g @param {{ behind: boolean }[]} threads */
  const finished = (g, threads) => (threads.some((t) => t.behind) ? [[g, 1, `${threads.filter((t) => t.behind).length} finished`]] : []);
  /** @param {import("../src/ui/rules/lists.js").Row<any>[]} rows @param {number} [deep] @returns {any[]} */
  const flat = (rows, deep = 0) => rows.flatMap((r) => [said(deep, r.chat), ...flat(r.threads, deep + 1), ...flat(r.finished, deep + 1)]);
  const list = c.byMachine
    ? byMachines(MACHINES.flatMap((m) => [`@ ${m.name}`, ...projects.filter((p) => p.machines[0].id === m.id).flatMap((p) => [`# ${p.name}`, ...flat(p.rows)])]))
    : projects.flatMap((p) => [`# ${p.name}`, ...flat(p.rows)]);
  return {
    now: /** @type {const} */ (["needs", "works", "done"]).flatMap((g) => now[g].flatMap((e) => [[g, ...said(0, chats.get(e.row.chain))], ...e.threads.filter((t) => !t.behind).map((t) => [g, ...said(t.step, chats.get(t.row.chain))]), ...finished(g, e.threads)])),
    rows: [...(pinned.length ? ["# Pinned", ...flat(pinned)] : []), ...list],
  };
}

for (const c of cases) {
  test(`${c.name}: the same rows in each machine's bar and on a phone`, async () => {
    const wanted = { now: c.now || [], rows: c.rows };
    assert.deepEqual(await atPhone(c), wanted, "on a phone");
    for (const m of MACHINES) if (!c.hidden?.includes(m.id)) assert.deepEqual(await atMachine(c, m), wanted, `on ${nameOf(m.id)}`);
  });
}

test("a chat whose agent alone has a row in Now stands in its project all the same", async () => {
  const family = [{ id: "apps", on: "pc", title: "Mobile apps", minutes: 8 }, { id: "docs", on: "mac", title: "Docs site", minutes: 9 }];
  const desk = readDesk(await deskOf({ id: "", name: "Phone" }, MACHINES.map((m) => [m, recordsOf(family, m.id)])));
  assert.ok(desk);
  const row = { key: "m:pc/thread:t1", chain: "m:pc/chat:apps", thread: "t1", group: /** @type {const} */ ("needs"), at: 1 };
  const now = listedNow(desk, { needs: [row], works: [], done: [] }, { made: () => row, settled: () => false });
  assert.deepEqual([now.needs.map((e) => e.row.key), [...now.shown]], [["m:pc/thread:t1"], []]);
  assert.deepEqual(listed(desk, { inNow: now.shown }).projects.flatMap((p) => p.rows.map((r) => r.chat.title)), ["Mobile apps", "Docs site"]);
});

test("the rules stand by themselves: they import only each other, and ask no page, no clock, no store and no machine", () => {
  const dir = new URL("../src/ui/rules/", import.meta.url);
  const files = readdirSync(dir);
  assert.ok(files.length > 0);
  for (const f of files) {
    const code = readFileSync(new URL(f, dir), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const [, from] of code.matchAll(/\bfrom\s+"([^"]+)"/g)) assert.match(from, /^\.\/[a-z-]+\.js$/, `${f} imports ${from}`);
    assert.doesNotMatch(code, /\b(?:document|window|globalThis|localStorage|fetch|process|setTimeout|setInterval|Date\.now|new Date|import\()/, `${f} asks for more than it is given`);
  }
});
