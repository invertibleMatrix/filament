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
import { NO_PLACES, phoneLists, phoneNow, projectKey } from "../src/ui/harness/lib/phone-bar.js";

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
  const now = phoneNow(desk, { hidden, open: true, earlier: false, opened: null, places: NO_PLACES, now: Date.now() });
  const chats = new Map(desk.machines.flatMap((m) => m.recent.map((x) => [x.key, x])));
  /** @param {number} deep @param {import("../src/ui/rules/family.js").Chat | undefined} chat */
  const said = (deep, chat) => [deep, chat?.title, chat?.away?.standing === "held" ? { to: chat.away.to.id } : chat?.runsOn?.machine.id || chat?.machine.id];
  const { pinned, projects } = phoneLists(desk, new Map(), { hidden, inNow: now.shown, marks: now.marks, byMachine: c.byMachine });
  /** @param {string} g @param {readonly { behind?: boolean }[]} threads */
  const finished = (g, threads) => (threads.some((t) => t.behind) ? [[g, 1, `${threads.filter((t) => t.behind).length} finished`]] : []);
  /** @param {import("../src/ui/rules/lists.js").Row<any>[]} rows @param {number} [deep] @returns {any[]} */
  const flat = (rows, deep = 0) => rows.flatMap((r) => [said(deep, r.chat), ...flat(r.threads, deep + 1), ...flat(r.finished, deep + 1)]);
  const list = c.byMachine
    ? byMachines(MACHINES.flatMap((m) => [`@ ${m.name}`, ...projects.filter((p) => p.machines[0].id === m.id).flatMap((p) => [`# ${p.name}`, ...flat(p.rows)])]))
    : projects.flatMap((p) => [`# ${p.name}`, ...flat(p.rows)]);
  return {
    now: /** @type {const} */ (["needs", "works", "done"]).flatMap((g) => now.rows[g].flatMap((r) => [[g, ...said(0, chats.get(r.chain))], ...(r.threads || []).filter((t) => !t.behind).map((t) => [g, ...said(t.stepIn || 0, chats.get(t.chain))]), ...finished(g, r.threads || [])])),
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

/** A phone's two machines and what it keeps between two looks at them. @param {(at: number) => any} told  each machine's rows and chats, as readDesk reads them */
function looks(told) {
  let places = NO_PLACES;
  return (/** @type {number} */ now, /** @type {Partial<Parameters<typeof phoneNow>[1]>} */ o = {}) => {
    const desk = readDesk({ here: {}, machines: told(now) });
    assert.ok(desk);
    const said = phoneNow(desk, { open: true, earlier: false, opened: null, places, now, ...o });
    places = said.places;
    const { projects } = phoneLists(desk, new Map(), { inNow: said.shown, marks: said.marks });
    return { now: /** @type {const} */ (["needs", "works", "done"]).flatMap((g) => said.rows[g].map((r) => `${g} ${r.thread || r.there.chain}: ${r.fact}`)), home: projects.flatMap((p) => p.rows.map((r) => r.chat.there.chain)), earlier: said.earlier, again: said.again, needs: said.needs };
  };
}
const AT = Date.now();
const chatThere = (/** @type {string} */ chain, /** @type {number} */ ago, /** @type {any} */ o = {}) => ({ chain, title: chain, project: "app", projectId: "app", when: AT - ago * 60_000, kind: "interactive", ...o });
const rowThere = (/** @type {string} */ chain, /** @type {string} */ fact, /** @type {any} */ o = {}) => ({ chain, thread: null, title: chain, project: "app", fact, at: AT, ...o });

test("on a phone a chat whose agent alone has a row in Now stands in its project all the same", () => {
  const look = looks(() => [{ id: "pc", name: "PC", status: "online", rows: { needs: [rowThere("apps", "asks", { thread: "t1" })] }, recent: [chatThere("apps", 8), chatThere("docs", 9)] }]);
  assert.deepEqual(look(AT), { now: ["needs t1: asks"], home: ["apps", "docs"], earlier: 0, again: null, needs: 1 });
});

test("on a phone a flow that asks is a row beside its chat's own, and marks its chat under its project", () => {
  const told = readDesk({ here: {}, machines: [{ id: "pc", name: "PC", status: "online", rows: { needs: [rowThere("apps", "Review the plan", { key: "flow:f1" })], works: [rowThere("apps", "step 3", { key: "chat:apps" })] }, recent: [chatThere("apps", 0)] }] });
  assert.ok(told);
  const now = (/** @type {boolean} */ open) => phoneNow(told, { open, earlier: false, opened: null, places: NO_PLACES, now: AT });
  const { rows, marks } = now(true);
  assert.deepEqual([rows.needs, rows.works].map(([r]) => [r.key, r.chain, r.fact]), [["m:pc/flow:f1", "m:pc/chat:apps", "Review the plan"], ["m:pc/chat:apps", "m:pc/chat:apps", "step 3"]]);
  assert.deepEqual([...marks], [["m:pc/chat:apps", "needs"]]);
});

test("on a phone each row of Now is told by itself too: a lead's threads, a folded Now's, and those of a machine left out", () => {
  const told = readDesk({ here: {}, machines: [
    { id: "pc", name: "PC", status: "online", rows: { needs: [rowThere("child", "asks")], works: [rowThere("lead", "step 3")], done: [rowThere("docs", "finished")] }, recent: [chatThere("lead", 0), chatThere("child", 1, { threadOf: "lead" }), chatThere("docs", 2)] },
    { id: "mac", name: "Mac", status: "online", rows: { needs: [rowThere("apps", "failed", { tone: "error" })] }, recent: [chatThere("apps", 3)] },
  ] });
  assert.ok(told);
  const { rows, needs, apart } = phoneNow(told, { open: false, earlier: false, opened: null, places: NO_PLACES, now: AT, hidden: new Set(["mac"]) });
  assert.deepEqual([rows, needs], [{ needs: [], works: [], done: [] }, 1]);
  assert.deepEqual([apart.needs, apart.works, apart.done].map((g) => g.map((r) => [r.key, r.ofWords]).sort()), [[["m:mac/chat:apps", ""], ["m:pc/chat:child", "Thread of lead"]], [["m:pc/chat:lead", ""]], [["m:pc/chat:docs", ""]]]);
});

test("on a phone a folded Now draws no agent's row, and counts it all the same", () => {
  const look = looks(() => [{ id: "pc", name: "PC", status: "online", rows: { needs: [rowThere("apps", "asks", { thread: "t1" })] }, recent: [chatThere("apps", 8)] }]);
  assert.deepEqual(look(AT, { open: false }), { now: [], home: ["apps"], earlier: 0, again: null, needs: 1 });
});

test("on a phone a chat stays a quiet minute in Now after its row went, then goes home, but for the one last opened", () => {
  let works = [rowThere("a", "step 3"), rowThere("b", "step 4")];
  const look = looks(() => [{ id: "pc", name: "PC", status: "online", rows: { works }, recent: [chatThere("a", 0), chatThere("b", 1), chatThere("c", 2)] }]);
  assert.deepEqual(look(AT), { now: ["works a: step 3", "works b: step 4"], home: ["c"], earlier: 0, again: null, needs: 0 });
  works = [];
  assert.deepEqual(look(AT + 1000), { now: ["done a: finished", "done b: finished"], home: ["c"], earlier: 0, again: AT + 61_000, needs: 0 });
  assert.deepEqual(look(AT + 61_000, { opened: "m:pc/chat:b" }), { now: ["done b: finished"], home: ["a", "c"], earlier: 0, again: null, needs: 0 });
  assert.deepEqual(look(AT + 62_000, { opened: "m:pc/chat:a" }).home, ["a", "b", "c"]);
});

test("on a phone Done holds its newest three until Earlier is pressed, and a folded Now holds none", () => {
  const ended = ["a", "b", "c", "d", "e"];
  const look = looks(() => [{ id: "pc", name: "PC", status: "online", rows: { needs: [rowThere("q", "asks you")], done: ended.map((c, i) => rowThere(c, "finished", { at: AT - i })) }, recent: [chatThere("q", 0), ...ended.map((c, i) => chatThere(c, i + 1, { unread: true }))] }]);
  assert.deepEqual(look(AT), { now: ["needs q: asks you", ...["a", "b", "c"].map((c) => `done ${c}: finished`)], home: ["d", "e"], earlier: 2, again: null, needs: 1 });
  assert.deepEqual([look(AT, { earlier: true }).home, look(AT, { earlier: true }).earlier], [[], 0]);
  assert.deepEqual(look(AT, { open: false }), { now: [], home: ["q", ...ended], earlier: 0, again: null, needs: 1 });
});

test("a phone lists the projects that have no chat among those told, one repository's on every machine once", () => {
  const desk = readDesk({ here: {}, machines: ["pc", "mac"].map((id) => ({ id, name: id, status: "online", recent: id === "pc" ? [chatThere("a", 60, { remoteKey: "github.com/o/app" })] : [] })) });
  assert.ok(desk);
  const said = (/** @type {string} */ project, /** @type {number} */ ago, /** @type {any} */ o = {}) => ({ project, name: project, seen: AT - ago * 60_000, remoteKey: null, ...o });
  const projects = new Map([
    ["pc", [said("app", 1, { remoteKey: "github.com/o/app" }), said("game", 30, { remoteKey: "github.com/o/game" }), said("old", 5, { archived: true }), said("none", 1)]],
    ["mac", [said("app", 1, { remoteKey: "github.com/o/app" }), said("game", 20, { remoteKey: "github.com/o/game" }), said("away", 90, { outside: true })]],
  ]);
  const lists = (/** @type {any} */ o = {}) => phoneLists(desk, projects, { inNow: new Set(), marks: new Map(), ...o }).projects.map((p) => [p.name, p.at, p.rows.length]);
  assert.deepEqual(lists(), [["game", AT - 20 * 60_000, 0], ["app", AT - 60 * 60_000, 1], ["No Project", AT - 90 * 60_000, 0]]);
  assert.deepEqual(lists({ hidden: new Set(["mac"]) }).map(([name]) => name), ["game", "app"]);
  assert.deepEqual(lists({ byMachine: true }).map(([name]) => name), ["app", "game", "game", "app", "No Project"]);
});

test("on a phone the chats outside any project stand under No Project, and those of a Space of one's own under no project", () => {
  const key = "github.com/o/site";
  const told = (/** @type {any} */ rows = {}) => readDesk({ here: {}, machines: [
    { id: "pc", name: "pc", status: "online", rows, recent: [chatThere("a", 1, { project: "Everything", projectId: "ev" }), chatThere("b", 2, { project: "Site", projectId: "site", remoteKey: key }), chatThere("p", 3, { project: "Site", projectId: "site", remoteKey: key, pinned: true })] },
    { id: "mac", name: "mac", status: "online", recent: [chatThere("c", 4, { project: "site", projectId: "site", remoteKey: key })] },
  ] });
  const said = (/** @type {any} */ o) => ({ name: o.project, seen: AT - 60_000, remoteKey: null, ...o });
  const projects = new Map([["pc", [said({ project: "ev", name: "Everything", outside: true }), said({ project: "site", remoteKey: key })]], ["mac", []]]);
  const lists = (/** @type {any} */ o = {}, /** @type {any} */ rows = {}) => {
    const desk = told(rows);
    assert.ok(desk);
    const { pinned, projects: listed } = phoneLists(desk, projects, { inNow: new Set(), marks: new Map(), spaces: new Set([projectKey("pc", "site")]), ...o });
    return [pinned.map((r) => r.chat.there.chain), ...listed.map((p) => [p.name, ...p.rows.map((r) => r.chat.there.chain)])];
  };
  assert.deepEqual(lists(), [["p"], ["No Project", "a"], ["Site", "c"]]);
  assert.deepEqual(lists({ spaces: new Set() }), [["p"], ["No Project", "a"], ["Site", "b", "c"]]);
  // Its chat in Now lifts no project either.
  assert.deepEqual(lists({ hidden: new Set(["mac"]), inNow: new Set(["m:pc/chat:b"]) }), [["p"], ["No Project", "a"]]);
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

test("on a phone, sorted by when each began, a project stands by its newest chat, one at work or a thread too", () => {
  const desk = readDesk({ here: {}, machines: [{ id: "pc", name: "PC", status: "online", recent: [
    chatThere("old", 1), chatThere("young", 60, { projectId: "web", project: "web" }), chatThere("lead", 90), chatThere("its", 95, { threadOf: "lead" }),
  ] }] });
  assert.ok(desk);
  const began = new Map([["old", 1], ["young", 5], ["lead", 2], ["its", 3]]);
  const at = (/** @type {any} */ c) => began.get(c.there.chain) || 0;
  const said = (/** @type {string[]} */ ...inNow) => phoneLists(desk, new Map([["pc", [{ project: "app", name: "app", seen: AT, remoteKey: null }]]]), { inNow: new Set(inNow.map((c) => `m:pc/chat:${c}`)), marks: new Map(), at }).projects.map((p) => [p.key, p.at, ...p.rows.map((r) => r.chat.there.chain)]);
  assert.deepEqual(said(), [["m:pc/project:web", 5, "young"], ["m:pc/project:app", 3, "lead", "old"]]);
  assert.deepEqual(said("young"), [["m:pc/project:web", 5], ["m:pc/project:app", 3, "lead", "old"]]);
  assert.deepEqual(said("old", "lead", "its"), [["m:pc/project:web", 5, "young"], ["m:pc/project:app", 3]]);
});

test("on a phone all chats in one list keep a thread under its lead, whichever project it works in", () => {
  const desk = readDesk({ here: {}, machines: [{ id: "pc", name: "PC", status: "online", recent: [chatThere("web", 1, { projectId: "web" }), chatThere("lead", 9), chatThere("its", 5, { projectId: "web", threadOf: "lead", unread: true })] }] });
  assert.ok(desk);
  const { rows, projects } = phoneLists(desk, new Map(), { inNow: new Set(), marks: new Map(), inOne: true });
  assert.deepEqual([projects, rows.map((r) => [r.chat.there.chain, ...r.threads.map((t) => t.chat.there.chain)])], [[], [["web"], ["lead", "its"]]]);
});
