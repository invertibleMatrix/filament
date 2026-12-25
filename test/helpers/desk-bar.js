// @ts-check
// The real left bar (sidebar.js) of a machine over a made-up Filament, told of the other machines as the desktop app
// tells it: each one heard through the app's own watch (desktop/lib/watch.js); and what a bar lists, in words.
import { afterEach, beforeEach } from "node:test";
import { stubDocument } from "./dom-stub.js";
import { until } from "./wait.js";
import { createWatch } from "../../desktop/lib/watch.js";

/** Every element under `el`, in order. @param {any} el @returns {any[]} */
export const every = (el) => [el, ...[...(el.children || [])].flatMap(every)];
/** Every element under `el` that wears the class, in order. @param {any} el @param {string} cls @returns {any[]} */
export const all = (el, cls) => every(el).filter((x) => x.classList?.contains(cls));
/** @param {any} el @param {string} cls */
export const wordsOf = (el, cls) => String(all(el, cls)[0]?.textContent || "");
/** What a row says of its machine, on its title's line, and of its way there or here, under it. @param {any} el */
export const machineSaid = (el) => [all(el, "row-on")[0]?.getAttribute("aria-label"), wordsOf(el, "row-from")].filter(Boolean).join(" · ");
/** A maker's mark's badge, or that it turns. @param {any} el */
export const markOf = (el) => {
  const mark = all(all(el, "row-lead")[0] || el, "mk")[0];
  return mark ? mark.getAttribute("data-b") || (mark.classList.contains("run") ? "run" : "") : "";
};

export const T = Date.now();
export const MIN = 60_000;
/** @typedef {{ sessions: any[], projects: any[], runs: any[], places?: Record<string, any> }} Filament  `places`: its folders' branches, as `/git/where` reads them */
/** @typedef {{ id: string, name: string, color?: string, icon?: string }} Machine */

/** @param {string} id @param {string} title @param {number} minutes @param {Record<string, any>} [o] */
export const chat = (id, title, minutes, o = {}) => ({ id, title, kind: "interactive", when: new Date(T - minutes * MIN).toISOString(), lastAt: T - minutes * MIN, pinned: false, unread: false, ranOn: { model: "claude-opus-5-5" }, ...o });
/** @param {string} id @param {string} chain @param {string} status @param {number} minutes */
export const turn = (id, chain, status, minutes) => ({ id, kind: "agent-turn", status, startedAt: T - (minutes + 1) * MIN, endedAt: status === "running" ? null : T - minutes * MIN, events: 1, meta: { chain, model: "claude-opus-5-5" } });

/** A machine's Filament, as its admin API answers. @param {Filament} f @returns {(path: string) => any} */
export const api = (f) => (path) => {
  const u = new URL(`http://x${path}`);
  if (u.pathname === "/memory/sessions") return { sessions: (u.searchParams.get("kind") || "").includes("interactive") && !Number(u.searchParams.get("offset")) ? structuredClone(f.sessions).filter((s) => !!s.archived === (u.searchParams.get("archived") === "only")) : [] };
  if (u.pathname === "/memory/projects") return { projects: structuredClone(f.projects) };
  if (u.pathname === "/git/where") return { places: Object.fromEntries(u.searchParams.getAll("cwd").map((cwd) => [cwd, f.places?.[cwd] || null])) };
  if (u.pathname === "/runs") return { runs: structuredClone(f.runs) };
  return { sessions: [], projects: [], runs: [], places: {}, events: [], subagents: [] };
};

/**
 * The desk as the app tells it to the page of `here`, from what its watch reads of each other machine now.
 * @param {Machine} here @param {[Machine, Filament | null, string?][]} others  null: its list came to nothing yet
 */
export async function deskOf(here, others) {
  const list = await Promise.all(others.map(async ([m, f, status = "online"]) => {
    const watch = f ? createWatch({ call: async (path) => api(f)(path), desk: true }) : null;
    let look = await watch?.look();
    // Its folders' branches come beside a look, for the next one to say.
    if (f?.places) {
      await new Promise((r) => setImmediate(r));
      look = await watch?.look();
    }
    return { color: "teal", icon: "laptop", ...m, status, refused: false, rows: look?.rows || { needs: [], works: [], done: [] }, recent: look?.recent || [], flags: [] };
  }));
  return JSON.parse(JSON.stringify({ here: { color: "blue", icon: "monitor", ...here, id: "local", machine: here.id }, machines: list }));
}

const g = /** @type {any} */ (globalThis);
/** Puts back what the bar shown stands on; each test's end does it. @type {(() => void) | null} */
let restore = null;
/** Closes the page: what it had begun to read is drawn first, so nothing of it draws after. */
export async function closeBar() {
  if (!restore) return;
  await new Promise((r) => setImmediate(r));
  restore?.();
}
beforeEach(async () => {
  const { state } = await import("../../src/ui/harness/state.js");
  state.config = /** @type {any} */ (null);
});
afterEach(closeBar);

/**
 * The real bar of a machine over its Filament, told of the others: what it lists.
 * @param {Filament} f @param {any} desk @param {{ by?: "workspace" | "machine" | "grouped", foldNow?: boolean, more?: Record<string, any> }} [o]  `more`: what else its page gives it
 */
export async function bar(f, desk, { by = "workspace", foldNow = false, more = {} } = {}) {
  const doc = stubDocument();
  // A page that just loaded: nothing of the bar shown before it.
  const { state } = await import("../../src/ui/harness/state.js");
  Object.assign(state, { sessions: [], projects: [], runs: [], unreadChains: new Set(), runningChains: new Set(), pausedChains: new Set(), erroredChains: new Set(), stoppedChains: new Set() });
  const had = { EventSource: g.EventSource, fetch: g.fetch, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener, localStorage: g.localStorage, filamentMachines: g.filamentMachines, HTMLElement: g.HTMLElement, setTimeout: g.setTimeout, setInterval: g.setInterval };
  /** What the page waits for, which a page closed waits for no more (Now's quiet minute). @type {any[]} */
  const timers = [];
  for (const k of /** @type {const} */ (["setTimeout", "setInterval"])) g[k] = (/** @type {any[]} */ ...a) => {
    const t = had[k](...a);
    timers.push(t);
    return t;
  };
  restore = () => {
    Object.assign(g, had);
    for (const t of timers) clearTimeout(t);
    if (!had.filamentMachines) delete g.filamentMachines;
    doc.restore?.();
    restore = null;
  };
  const d = /** @type {any} */ (document);
  d.visibilityState = "visible";
  d.addEventListener = () => {};
  d.removeEventListener = () => {};
  g.HTMLElement = document.createElement("div").constructor;
  g.EventSource = class { addEventListener() {} close() {} };
  g.addEventListener = () => {};
  g.removeEventListener = () => {};
  g.localStorage = { getItem: (/** @type {string} */ k) => (k === "harness.organize" ? by : k === "harness.sidebar.nowOpen" && foldNow ? "0" : null), setItem() {}, removeItem() {} };
  g.fetch = async (/** @type {string} */ url) => ({ ok: true, status: 200, json: async () => api(f)(String(url).replace(/^.*?\/api/, "")) });
  /** @type {(d: any) => void} */
  let tell = () => {};
  g.filamentMachines = { onDesk: (/** @type {(d: any) => void} */ fn) => void (tell = fn) };
  const { createSidebar } = await import("../../src/ui/harness/sidebar.js");
  const host = document.createElement("div");
  /** What was opened: a chat here, or an address on another machine. @type {string[]} */
  const opened = [];
  /** The chats pressed whose machine did not answer. @type {string[]} */
  const silent = [];
  const sb = createSidebar(/** @type {any} */ (host), {
    onSilent: (/** @type {string} */ id) => void silent.push(id),
    onNew() {}, onSettings() {}, onHide() {}, onSelectChat() {}, onChanged() {}, onAtWork() {},
    onOpen: (/** @type {any} */ s) => void opened.push(s.id), openThere: (/** @type {any} */ m, /** @type {string} */ route) => void opened.push(`${m.id} ${route}`),
    ...more,
  });
  await sb.load();
  await sb.loadRuns();
  tell(desk);
  await until(() => all(host, "sess-row").length > 0, "a chat listed");
  // Every lead's threads opened, then its finished line.
  for (let el; (el = all(host, "row-fold").find((x) => x.getAttribute("aria-expanded") === "false")); ) el.click();
  /** A chat's row pressed, by its name. @param {RegExp} name */
  const press = (name) => {
    opened.length = 0;
    all(host, "sess-row").find((r) => name.test(wordsOf(r, "sess-title"))).click();
    return opened.join();
  };
  /** A chat's row of Now pressed, by its name. @param {RegExp} name */
  const pressNow = (name) => {
    opened.length = 0;
    all(host, "now-row").find((r) => name.test(wordsOf(r, "now-title"))).click();
    return opened.join();
  };
  /** The rows marked as the chat shown, by their names. */
  const marks = () => [...all(host, "now-row").map((r) => [r, "now-title"]), ...all(host, "now-thread").map((r) => [r, "now-under-name"]), ...all(host, "sess-row").map((r) => [r, "sess-title"])].filter(([r]) => r.classList.contains("current") || r.classList.contains("is-current")).map(([r, title]) => wordsOf(r, title));
  return { host, sb, tell, press, pressNow, opened, silent, marks, shown: () => shown(host).filter((r) => !/finished$/.test(String(r[0]))) };
}

/** What a bar lists, in words: Now's rows, then under each head its rows, a thread with "> " before it. @param {any} host */
export function shown(host) {
  /** @type {any[]} */
  const out = [];
  for (const el of every(host)) {
    const is = (/** @type {string} */ c) => el.classList?.contains(c);
    if (is("now-row")) out.push(["Now", wordsOf(el, "now-title"), wordsOf(el, "now-fact")]);
    else if (is("now-thread")) out.push(["Now", `> ${wordsOf(el, "now-under-name")}`]);
    else if (is("pinned-head")) out.push("# Pinned");
    else if (is("desk-machine")) out.push(`# ${el.textContent}`);
    else if (is("sess-group")) out.push(`# ${wordsOf(el, "proj")} ${wordsOf(el, "proj-count")}`);
    else if (is("sess-row")) out.push([`${is("is-thread") ? "> " : ""}${wordsOf(el, "sess-title")}`, machineSaid(el), wordsOf(el, "sess-age"), markOf(el)]);
  }
  return out;
}
