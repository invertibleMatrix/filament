// @ts-check
// Another machine's chats in this computer's left bar look as they do in its own (the owner's report of 12-22: a pinned
// chat with nine threads stood on the PC under Needs you as one group, and on the Mac as a plain chat of its project,
// its threads rows of their own). The same chats drawn twice by the real bar (sidebar.js): by their own machine, and by
// another through the desktop app's own watch (desktop/lib/watch.js) — the same groups, pins and count, either way.
import { test } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { until } from "./helpers/wait.js";
import { createWatch } from "../desktop/lib/watch.js";

/** Every element under `el`, in order. @param {any} el @returns {any[]} */
const every = (el) => [el, ...[...(el.children || [])].flatMap(every)];
/** Every element under `el` that wears the class, in order. @param {any} el @param {string} cls @returns {any[]} */
const all = (el, cls) => every(el).filter((x) => x.classList?.contains(cls));
/** @param {any} el @param {string} cls */
const wordsOf = (el, cls) => String(all(el, cls)[0]?.textContent || "");
/** A maker's mark's badge, or that it turns. @param {any} el */
const markOf = (el) => {
  const mark = all(el, "mk")[0];
  return mark ? mark.getAttribute("data-b") || (mark.classList.contains("run") ? "run" : "") : "";
};

const T = Date.now();
const MIN = 60_000;
/** @param {string} id @param {string} title @param {number} minutes @param {Record<string, any>} [o] */
const chat = (id, title, minutes, o = {}) => ({ id, title, kind: "interactive", project: "game", projectName: "game", cwd: "/w/game", when: new Date(T - minutes * MIN).toISOString(), lastAt: T - minutes * MIN, pinned: false, unread: false, ranOn: { model: "claude-opus-5-5" }, remoteKey: null, ...o });
/** The machine's chats: a pinned lead one of whose threads asks; a pinned lead at rest, a thread of it failed; a lead that is not pinned; and more chats than one read lists, a pinned one behind them all. */
const CHATS = [
  chat("ask", "Shader graph", 1, { threadOf: "ball" }),
  chat("work", "Lighting pass", 2, { threadOf: "ball" }),
  chat("deep", "Lighting probes", 3, { threadOf: "work" }),
  chat("fresh", "Camera rig", 4, { threadOf: "ball", unread: true }),
  chat("seen", "Mesh import", 5, { threadOf: "ball" }),
  chat("broke", "Bake textures", 6, { threadOf: "tools" }),
  chat("done", "Snap to grid", 7, { threadOf: "tools" }),
  // Its own lead archived: under the chat above it, saying whose it is.
  chat("under", "Undo stack", 8, { threadOf: "gone", threadUnder: "tools", threadOfName: "Editor core" }),
  chat("side", "Loot tables", 9, { threadOf: "items" }),
  chat("items", "Inventory", 10),
  ...Array.from({ length: 200 }, (_, i) => chat(`f${i}`, `Filler ${i}`, 20 + i, { project: "filler", projectName: "filler", cwd: "/w/filler" })),
  chat("ball", "Shader Ball", 300, { pinned: true }),
  chat("tools", "Level tools", 310, { pinned: true }),
  // Of a project archived there: in no list, though pinned.
  chat("shelf", "Old engine", 400, { pinned: true, project: "attic", projectName: "attic", cwd: "/w/attic" }),
  chat("old", "Release notes", 9000, { pinned: true }),
];
/** @param {string} id @param {string} chain @param {string} status @param {number} minutes @param {Record<string, any>} [o] */
const turn = (id, chain, status, minutes, o = {}) => ({ id, kind: "agent-turn", status, startedAt: T - (minutes + 1) * MIN, endedAt: status === "running" || status === "paused" ? null : T - minutes * MIN, events: 1, meta: { chain, model: "claude-opus-5-5" }, ...o });
const RUNS = [
  turn("r1", "ask", "paused", 1),
  turn("r2", "work", "running", 2),
  { id: "s1", kind: "subagent", status: "running", startedAt: T - 2 * MIN, endedAt: null, events: 1, meta: { chain: "work" } },
  turn("r4", "fresh", "done", 4),
  turn("r5", "broke", "error", 6, { summary: { error: "the bake ran out of memory" } }),
];
const AGENT = { id: "sa_1", runId: "s1", origin: "agent", status: "running", card: { tag: "builder", name: "Builder" }, description: "bakes the probes", startedAt: T - 2 * MIN, exchanges: [{ description: "bakes the probes", startedAt: T - 2 * MIN }] };

/** The machine's Filament, as its admin API answers. @param {string} path  under /api */
const answer = (path) => {
  const u = new URL(`http://x${path}`);
  if (u.pathname === "/memory/sessions") {
    if (!(u.searchParams.get("kind") || "").includes("interactive")) return { sessions: [] };
    const [limit, offset] = [Number(u.searchParams.get("limit")), Number(u.searchParams.get("offset")) || 0];
    return { sessions: structuredClone(CHATS.slice(offset, offset + limit)) };
  }
  if (u.pathname === "/memory/projects") return { projects: [{ id: "game", name: "game", cwd: "/w/game" }, { id: "filler", name: "filler", cwd: "/w/filler" }, { id: "attic", name: "attic", cwd: "/w/attic", archived: true }] };
  if (u.pathname === "/runs") return { runs: structuredClone(RUNS) };
  if (u.pathname === "/runs/r1/events") return { events: [{ n: 1, type: "ask", kind: "question", id: "a1", question: "Which render pipeline?", ts: T - MIN }] };
  if (u.pathname === "/sessions/work/subagents") return { subagents: [structuredClone(AGENT)] };
  return { sessions: [], projects: [], runs: [], places: {}, events: [], subagents: [] };
};
const NOTHING = () => ({ sessions: [], projects: [], runs: [], places: {}, events: [], subagents: [] });

/** What a bar shows, in words alone: Now's groups, what is pinned, and the project's chats, each row with its step in. @param {any} host */
const shown = (host) => {
  /** @type {any[]} */
  const now = [];
  for (const el of every(all(host, "now-body")[0])) {
    const is = (/** @type {string} */ c) => el.classList?.contains(c);
    if (is("now-group")) now.push(`# ${el.textContent}`);
    else if (is("now-row")) now.push([wordsOf(el, "now-title"), wordsOf(el, "now-fact")]);
    else if (is("now-thread")) now.push([`> ${wordsOf(el, "now-under-name")}`, wordsOf(el, "now-fact"), markOf(el)]);
    else if (is("now-under")) now.push([`>> ${wordsOf(el, "now-under-name")}`, markOf(el)]);
  }
  /** @type {any[]} */
  const pinned = [];
  /** @type {any[]} */
  const project = [];
  /** @type {any[]} */
  const long = [];
  let into = /** @type {any[] | null} */ (null);
  for (const el of every(host)) {
    const is = (/** @type {string} */ c) => el.classList?.contains(c);
    if (is("lb-sec")) into = is("pinned-head") ? pinned : null;
    else if (is("sess-group")) into = wordsOf(el, "proj") === "game" ? project : long;
    else if (is("proj-count") && into) into.push(`${el.textContent} chats`);
    else if (is("lb-older")) into?.push(el.textContent);
    else if (is("sess-row") && into)
      into.push([`${is("is-thread") ? "> " : ""}${wordsOf(el, "sess-title")}`, markOf(all(el, "row-lead")[0] || el), all(el, "row-stack")[0] ? `${all(all(el, "row-stack")[0], "mk").map(markOf).join("|")} ${wordsOf(el, "row-stack-n")}` : "", wordsOf(el, "row-thread")]);
  }
  return { needs: wordsOf(host, "now-count"), now, pinned, project, long };
};

/**
 * The real bar over a Filament that answers `api`, its pinned chat "Level tools" pressed open, then its finished line:
 * what it shows each time. `desk`: the other machines as the app tells the page of them, where there is an app. `keys`:
 * what is done with the bar instead of those presses, both machines' chats in it.
 * @param {(path: string) => any} api @param {any} [desk] @param {((host: any) => { opened: any[], closed: any[] }) | null} [keys]
 */
async function bar(api, desk = null, keys = null) {
  const doc = stubDocument();
  const g = /** @type {any} */ (globalThis);
  const had = { EventSource: g.EventSource, fetch: g.fetch, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener, localStorage: g.localStorage, filamentMachines: g.filamentMachines };
  const d = /** @type {any} */ (document);
  // In view: Now reads nothing for a page that is not.
  d.visibilityState = "visible";
  d.addEventListener = () => {};
  d.removeEventListener = () => {};
  g.EventSource = class { addEventListener() {} close() {} };
  g.addEventListener = () => {};
  g.removeEventListener = () => {};
  g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  g.fetch = async (/** @type {string} */ url) => ({ ok: true, status: 200, json: async () => api(String(url).replace(/^.*?\/api/, "")) });
  /** The page's ear for the desk: the app tells it once the page stands. @type {((d: any) => void) | null} */
  let hear = null;
  if (desk) g.filamentMachines = { onDesk: (/** @type {(d: any) => void} */ fn) => void (hear = fn) };
  try {
    const { createSidebar } = await import("../src/ui/harness/sidebar.js");
    const host = document.createElement("div");
    const sb = createSidebar(/** @type {any} */ (host), { onNew() {}, onSettings() {}, onHide() {}, onSelectChat() {}, onOpen() {}, onChanged() {}, onAtWork() {} });
    await sb.load();
    await sb.loadRuns();
    /** @type {any} */ (hear)?.(desk);
    const machines = keys ? 2 : 1;
    await until(() => all(host, "sess-row").filter((r) => wordsOf(r, "sess-title") === "Release notes").length === machines, "the oldest pinned chat");
    await until(() => shown(host).now.filter((r) => r[0].startsWith(">> Builder")).length === machines, "the agent at work");
    const folded = shown(host);
    if (keys) return { folded, finished: [], ...keys(host) };
    const press = (/** @type {string} */ title, /** @type {string} */ cls) => {
      const row = all(host, "sess-row").find((r) => wordsOf(r, "sess-title") === title);
      assert.ok(row, `${title} stands in the list`);
      all(row, cls)[0].click();
    };
    press("Level tools", "row-fold");
    const opened = shown(host).pinned;
    press("2 finished", "row-fold");
    return { folded, opened, finished: shown(host).pinned, closed: [] };
  } finally {
    Object.assign(g, had);
    if (!had.filamentMachines) delete g.filamentMachines;
    doc.restore?.();
  }
}

// (fails before: yes — the other machine's threads were rows of their own in Now, its lead a plain chat of its project,
// its pins no pins, and one behind its newest 200 chats came not at all)
test("the same chats, drawn by their own machine and by another: the same groups in Now, the same pins, the same project, the same count", async () => {
  const home = await bar(answer);
  assert.equal(home.folded.needs, "1", "one group needs you");
  assert.deepEqual(home.folded.now.slice(0, 3), ["# Needs you", ["Shader Ball", "5 threads"], ["> Shader graph", "asks: Which render pipeline?", "needs"]]);
  assert.deepEqual(home.folded.now.find((/** @type {any} */ r) => r[0].startsWith(">> ")), [">> Builder · bakes the probes", "run"], "a thread's agent at work under it");
  assert.deepEqual(home.folded.pinned, [["Level tools", "", "err|| 3", ""], ["Release notes", "", "", ""]], "a pinned lead folded, one of its threads failed; the oldest");
  assert.deepEqual(home.folded.project, ["2 chats", ["Inventory", "", " 1", ""]]);
  assert.deepEqual([home.folded.long.length, home.folded.long[0], home.folded.long.at(-1)], [52, "200 chats", "Show older (150)"]);
  assert.deepEqual(home.finished.at(-2), ["> Undo stack", "", "", "Thread of Editor core"], "its own lead archived");

  const { state } = await import("../src/ui/harness/state.js");
  state.sessions = [];
  state.projects = [];
  const look = await createWatch({ call: async (path) => answer(path) }).look();
  assert.ok(look);
  const desk = JSON.parse(JSON.stringify({
    here: { id: "local", name: "Mac", color: "blue", icon: "laptop" },
    machines: [{ id: "m-pc", name: "PC", status: "online", refused: false, color: "teal", icon: "monitor", rows: look.rows, recent: look.recent, flags: look.flags }],
  }));
  const there = await bar(NOTHING, desk);
  assert.deepEqual(there, home);
});

// (fails before: yes — as above)
test("two machines whose chats have the same ids: each its own groups and pins; → and ← open and fold the other machine's lead alone", async () => {
  const { state } = await import("../src/ui/harness/state.js");
  state.sessions = [];
  state.projects = [];
  const look = await createWatch({ call: async (path) => answer(path) }).look();
  assert.ok(look);
  const desk = JSON.parse(JSON.stringify({
    here: { id: "local", name: "Mac", color: "blue", icon: "laptop" },
    machines: [{ id: "m-pc", name: "PC", status: "online", refused: false, color: "teal", icon: "monitor", rows: look.rows, recent: look.recent, flags: look.flags }],
  }));
  const { folded, opened, closed } = await bar(answer, desk, (host) => {
    const lead = () => all(host, "sess-row").filter((r) => wordsOf(r, "sess-title") === "Level tools")[1];
    const key = (/** @type {string} */ k) => {
      const row = lead();
      row.dispatch("keydown", { key: k, target: row, currentTarget: row, preventDefault() {} });
      return shown(host).pinned.map((r) => r[0]);
    };
    return { opened: key("ArrowRight"), closed: key("ArrowLeft") };
  });
  assert.equal(folded.needs, "2");
  assert.deepEqual(folded.now.filter((/** @type {any} */ r) => r[0] === "Shader Ball").map((/** @type {any} */ r) => r[1]), ["5 threads", "5 threads"]);
  const pins = ["Level tools", "Release notes", "Level tools", "Release notes"];
  assert.deepEqual(folded.pinned.map((/** @type {any} */ r) => r[0]), pins);
  assert.deepEqual(opened, ["Level tools", "Release notes", "Level tools", "> Bake textures", "> 2 finished", "Release notes"]);
  assert.deepEqual(closed, pins);
});

// (fails before: yes — as above; the app of an older version says each chat's lead, and its rows in Now flat)
test("told by an app from before: its chats grouped by the leads it says, its failures and older pins as far as it tells them", async () => {
  const { state } = await import("../src/ui/harness/state.js");
  state.sessions = [];
  state.projects = [];
  const look = await createWatch({ call: async (path) => answer(path) }).look();
  assert.ok(look);
  const before = look.recent.map(({ chain, title, project, projectId, cwd, when, unread, pinned, threadOf, from, remoteKey, ranOn, kind }) => ({ chain, title, project, projectId, cwd, when, unread, pinned, threadOf, from, remoteKey, ranOn, kind }));
  const desk = JSON.parse(JSON.stringify({
    here: { id: "local", name: "Mac", color: "blue", icon: "laptop" },
    machines: [{ id: "m-pc", name: "PC", status: "online", refused: false, color: "teal", icon: "monitor", rows: look.rows, recent: before, flags: [] }],
  }));
  const { folded } = await bar(NOTHING, desk);
  assert.equal(folded.needs, "1");
  assert.deepEqual(folded.now.slice(0, 2), ["# Needs you", ["Shader Ball", "5 threads"]]);
  assert.deepEqual(folded.pinned.map((/** @type {any} */ r) => r[0]), ["Level tools", "Old engine", "Release notes"], "an archived project's among them: it does not say which are");
});
