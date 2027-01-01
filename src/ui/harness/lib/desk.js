// @ts-check
// The desk (the remote desk of 11-22): this computer's left bar lists every other machine's chats beside its own. The
// desktop app watches each machine kept beside this one (desktop/lib/watch.js) and tells this computer's page alone
// what it found (harness-preload.cjs `filamentMachines.onDesk`): each machine's Now — what needs you, what works, what
// finished unread — and its newest chats. Every string in it is that machine's, of any version: this file reads it into
// rows the bar draws, each field checked or dropped, each row keyed by its machine (`m:<id>/…`), and its chat's id kept
// apart (`there`), so nothing of this computer's found by a chat's id is ever given one. A chat's project stands with
// another machine's, or this computer's, by its repository's remote alone where that names a host (`mergeKey`): a
// remote that is a folder says nothing across machines. Nothing here asks a machine anything.

import { ICONS } from "./icons.js";
import { NO_KIN, awayOf, chatKey, idOf, machineIdOf, mergeKey, momentOf, ofNone } from "../../rules/family.js";
import { standing } from "../../rules/lists.js";
import { nowTree } from "../../rules/now.js";
import { threadOfWords } from "./labels.js";
import { onKey } from "./makers.js";
import { stayRow } from "./now.js";

/** The colours a machine wears (desktop/lib/machines.js MACHINE_COLORS). */
export const MACHINE_COLORS = Object.freeze(["blue", "orange", "green", "purple", "teal", "pink", "indigo", "yellow"]);
/** Its icons (desktop/lib/machines.js MACHINE_ICONS): one this page does not draw is a desktop's. */
export const MACHINE_ICONS = Object.freeze(["monitor", "laptop", "server", "cloud", "house", "terminal"]);
/** A machine's states as the app says them (machines.js MachineStatus): `disconnected` is kept off in this window. */
const STATUSES = ["online", "reconnecting", "offline", "disconnected"];
/** The most rows of a group, and chats, read from one machine: what a list shows and more, its older pinned chats and their threads among them. */
const ROWS_MOST = 50;
const RECENT_MOST = 800;
/** The most projects of a machine, and apps of one Space. */
const PROJECTS_MOST = 300;
const APPS_MOST = 30;
/** The most machines read: more than anyone keeps. */
const MACHINES_MOST = 32;
/** The longest words kept: a title, a fact, a name. */
const WORDS_MOST = 300;
const NAME_MOST = 80;

/**
 * A machine as the desk names it on its rows: its id, its name, how it looks, and whether it answers now.
 * @typedef {{ id: string, name: string, color: string, icon: string, status: "online" | "reconnecting" | "offline" | "disconnected", refused: boolean }} DeskMachine
 */
/**
 * Where a row's chat is on its machine: its own id there, and the thread of it a row opens. @typedef {{ chain: string, thread: string | null }} There
 */
/**
 * A row of Now from another machine: Now's row (lib/now.js `NowRow`), its `key` and `chain` that machine's
 * (`m:<id>/…`) — never a chat of this computer's —, its machine, and its chat there (`there`). Its agents at work are
 * lines under it, and a lead and its threads one group (`deskLed`), as this computer's own.
 * @typedef {import("./now.js").NowRow & { machine: DeskMachine, there: There }} DeskRow
 */
/**
 * Where a chat is now that its machine holds a copy of (services/chat-owner.js): on its way to `to` (`held`), or that
 * machine's since `at` (`given`). @typedef {{ standing: "held" | "given", to: { id: string, name: string }, at: number }} DeskAway
 */
/**
 * A chat of another machine's, as the desk lists it: its title, its project's name and its id there, its folder, its
 * newest moment, its marks, whose agents started it, its repository's remote's key and the key it stands with others by
 * (`mergeKey`); keyed by its machine as a row is (`id`, its key again, by which rules/threads.js nests a list's chats).
 * `threadOf`, `threadUnder`, `threadOfName`: a thread's lead by its key, the chat it stands under while that one is
 * archived, and its lead's name then. `aside`: a team's on a chat's side — its machine's own bar draws it under that
 * chat, so the desk's projects list it not at all; `shelved`: its project is archived there, so they list it neither.
 * `ranOn`: what its newest turn ran on, whose maker's mark leads its row (lib/makers.js). `last`: how that turn ended,
 * where it failed or was stopped. `fresh`: no turn of it ran yet. `away`: the machine that has the chat, where this one holds a copy of it.
 * `archived`: it is one of its archived, which its Archived view's read alone tells (`readDeskChats`).
 * `where`, `apart`, `branch`: where it works there and what that place holds not on main yet, as its own bar says them, and
 * its folder's branch. `runsOn`: a thread of a chat there that runs on another machine, of which that machine keeps this row beside its lead
 * (a stand-in); `leadThere`: the machine and its chat that started this one as a thread (rules/family.js `kinOf` joins the two).
 * @typedef {{ id: string, key: string, chain: string, title: string, project: string, projectId: string, cwd: string, when: number,
 *   unread: boolean, pinned: boolean, fresh: boolean, from: string, fromDepth: number | null, remoteKey: string | null, merge: string | null, aside: boolean, shelved: boolean, archived: boolean,
 *   threadOf: string | null, threadUnder: string | null, threadOfName: string, last: { fact: string, failed: boolean, at: number } | null,
 *   ranOn: import("./makers.js").RanOn | null, away: DeskAway | null, where: Said | null, apart: Said | null, branch: string, runsOn: RunsOn | null, leadThere: LeadThere | null, machine: DeskMachine, there: There }} DeskChat
 * @typedef {{ text: string, title: string }} Said  words, and what their hover says
 * @typedef {{ machine: { id: string, name: string }, chat: string, state: string }} RunsOn
 * @typedef {{ machine: string, chat: string }} LeadThere
 */
/**
 * A project of another machine's: its id, name and folder there, whether it is archived or a Space of the person's own,
 * its Space's rows as its own bar says them (null: none), and whether a deleted one waits to be brought back.
 * @typedef {{ open: number, apps: import("./space-dashboards.js").AppSaid[], routines: { failed: boolean } | null, watchers: { failed: boolean } | null }} DeskSpace
 * @typedef {{ id: string, name: string, cwd: string, archived: boolean, own: boolean, space: DeskSpace | null, back: boolean }} DeskProject
 */
/**
 * @typedef {{ needs: DeskRow[], works: DeskRow[], done: DeskRow[] }} DeskGroups
 * @typedef {DeskMachine & { flags: string[], rows: DeskGroups, recent: DeskChat[], projects: DeskProject[] }} DeskMachineSaid
 * @typedef {DeskGroups & { chats: (key: string) => import("./now.js").ChatFacts | null, made: (id: string) => DeskRow | null, led: (id: string) => { threadOf?: string, startedBy?: string, ofWords?: string, threads: string[] } | null }} DeskNow  their Now and what it is grouped by (`deskLed`)
 * @typedef {{ here: { id: string, machine: string, name: string, color: string, icon: string }, machines: DeskMachineSaid[] }} Desk
 *   `here.machine`: this computer's id as the other machines know it, that a chat of theirs names in its `away`; "" from
 *   an app that tells none
 * @typedef {import("../../rules/family.js").Moved<DeskChat>} DeskMoved
 * @typedef {import("../../rules/family.js").Kin<DeskChat>} DeskKin
 */

/** Words as kept: a string, its control characters gone, `most` characters at most. @param {unknown} v @param {number} [most] */
const words = (v, most = WORDS_MOST) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, most) : "");
/** One of `allowed`, else `or`. @template {string} T @param {unknown} v @param {readonly T[]} allowed @param {T} or @returns {T} */
const oneOf = (v, allowed, or) => (allowed.includes(/** @type {any} */ (v)) ? /** @type {T} */ (v) : or);
/**
 * What a chat's newest turn ran on, as kept (lib/makers.js `RanOn`): each part a name's words, those that say nothing
 * dropped; null where none is left. @param {unknown} v @returns {import("./makers.js").RanOn | null}
 */
const ranOnOf = (v) => {
  const o = v && typeof v === "object" ? /** @type {Record<string, unknown>} */ (v) : {};
  const on = Object.fromEntries(["model", "agentModel", "agent", "upstream"].map((k) => [k, words(o[k], NAME_MOST)]).filter(([, w]) => w));
  return Object.keys(on).length ? on : null;
};

/** Where a row's chat opens in its machine's page: its chat, a sub-agent's row with it beside the chat (watch.js `chatRoute`). @param {There} t */
export const deskRoute = (t) => `#/task/${encodeURIComponent(t.chain)}${t.thread ? `/agent/${encodeURIComponent(t.thread)}` : ""}`;

/** @param {any} m @returns {DeskMachine | null} */
function machineOf(m) {
  const id = idOf(m?.id);
  if (!id) return null;
  return {
    id,
    name: words(m.name, NAME_MOST) || "Another machine",
    color: oneOf(m.color, MACHINE_COLORS, "blue"),
    icon: oneOf(m.icon, MACHINE_ICONS, "monitor"),
    status: oneOf(m.status, /** @type {DeskMachine["status"][]} */ (STATUSES), "reconnecting"),
    refused: m.refused === true,
  };
}

/** An agent's key here. @param {DeskMachine} m @param {string} thread */
const agentKey = (m, thread) => `m:${m.id}/thread:${thread}`;
/** A flow's that asks you, as Now keys it (lib/now.js), beside its chat's own row; "" for any other row. @param {unknown} key */
const flowIn = (key) => (typeof key === "string" && key.startsWith("flow:") ? idOf(key.slice(5)) : "");

/** Words with their hover's, read; null for none. @param {any} w @returns {Said | null} */
const saidOf = (w) => (words(w?.text) ? { text: words(w.text), title: words(w.title) } : null);

/** The agents at work for a row's chat, as lines under it (lib/now.js `NowLine`): each one's words and marks checked. @param {any} list @param {DeskMachine} m */
const linesOf = (list, m) =>
  (Array.isArray(list) ? list.slice(0, ROWS_MOST) : []).flatMap((u) => {
    const thread = idOf(u?.thread);
    if (!thread) return [];
    // One whose model its machine does not know says so by an empty one, and wears the mark that says it.
    const ranOn = u.ranOn && typeof u.ranOn === "object" ? ranOnOf(u.ranOn) || {} : null;
    return [{ key: agentKey(m, thread), thread, name: words(u.name) || "an agent", at: momentOf(u.at), ...(u.yours === true ? { yours: true } : {}), ...(ranOn ? { ranOn } : {}) }];
  });

/**
 * A row of that machine's Now, as this page draws it: its words and marks checked, its tile's glyph one this page has,
 * keyed by its machine; null where it names no chat (a Space's button running there opens nothing here).
 * @param {any} r @param {DeskMachine} m @param {"needs" | "works" | "done"} group @returns {DeskRow | null}
 */
function rowOf(r, m, group) {
  const chain = idOf(r?.chain);
  if (!chain || r.space) return null;
  const thread = idOf(r.thread) || null;
  const flow = flowIn(r.key);
  /** @type {DeskRow} */
  const row = {
    key: thread ? agentKey(m, thread) : flow ? `m:${m.id}/flow:${flow}` : chatKey(m.id, chain),
    chain: chatKey(m.id, chain),
    thread,
    group,
    title: words(r.title) || "untitled",
    project: words(r.project, NAME_MOST),
    fact: words(r.fact),
    tone: oneOf(r.tone, /** @type {const} */ (["asks", "error", ""]), ""),
    icon: typeof r.icon === "string" && Object.prototype.hasOwnProperty.call(ICONS, r.icon) ? r.icon : "messageSquare",
    tile: oneOf(r.tile, /** @type {const} */ (["needs", "model", "agent", "done"]), group === "needs" ? "needs" : group === "done" ? "done" : "agent"),
    model: words(r.model, NAME_MOST),
    at: momentOf(r.at),
    under: linesOf(r.under, m),
    where: saidOf(r.where),
    apart: saidOf(r.apart),
    ...(typeof r.agent === "string" && r.agent ? { agent: words(r.agent) } : {}),
    ...(typeof r.from === "string" && r.from ? { from: words(r.from, NAME_MOST) } : {}),
    ...(momentOf(r.due?.at) ? { due: { at: momentOf(r.due.at), note: words(r.due.note) } } : {}),
    ...(Number.isInteger(r.waitsOn?.threads) && r.waitsOn.threads > 0 ? { waitsOn: { threads: r.waitsOn.threads, fact: words(r.waitsOn.fact) } } : {}),
    ranOn: ranOnOf(r.ranOn),
    machine: m,
    there: { chain, thread },
  };
  return row;
}

/** Where a chat is now, read (rules/family.js `awayOf`), with that machine's name. @param {any} a @returns {DeskAway | null} */
const awayNamed = (a) => {
  const at = awayOf(a);
  return at && { ...at, to: { id: at.to.id, name: words(a.to.name, NAME_MOST) || "another machine" } };
};

/** Where a thread runs, read; null for a chat its machine runs itself. @param {any} r @returns {RunsOn | null} */
function runsOnOf(r) {
  const [id, chat] = [machineIdOf(r?.machine?.id), idOf(r?.chat)];
  return id && chat ? { machine: { id, name: words(r.machine.name, NAME_MOST) || "another machine" }, chat, state: words(r.state, NAME_MOST) } : null;
}
/** The chat on another machine that started one, read; its machine "" where none was said. @param {any} l @returns {LeadThere | null} */
const leadThereOf = (l) => (idOf(l?.chat) ? { machine: machineIdOf(l.machine), chat: idOf(l.chat) } : null);

/** @param {any} c @param {DeskMachine} m @returns {DeskChat | null} */
function chatOf(c, m) {
  const chain = idOf(c?.chain);
  if (!chain) return null;
  const remoteKey = typeof c.remoteKey === "string" && c.remoteKey ? words(c.remoteKey) : null;
  const key = chatKey(m.id, chain);
  const [threadOf, threadUnder] = [idOf(c.threadOf), idOf(c.threadUnder)];
  const last = c.last && typeof c.last === "object" ? words(c.last.fact) : "";
  return {
    id: key,
    key,
    chain: key,
    title: words(c.title) || "untitled",
    project: words(c.project, NAME_MOST),
    projectId: words(c.projectId, NAME_MOST),
    cwd: words(c.cwd),
    when: momentOf(c.when),
    unread: c.unread === true,
    pinned: c.pinned === true,
    fresh: c.fresh === true,
    from: words(c.from, NAME_MOST),
    fromDepth: Number.isInteger(c.fromDepth) ? c.fromDepth : null,
    remoteKey,
    merge: mergeKey(remoteKey),
    aside: c.kind === "team",
    shelved: c.shelved === true,
    archived: c.archived === true,
    threadOf: threadOf ? chatKey(m.id, threadOf) : null,
    threadUnder: threadUnder ? chatKey(m.id, threadUnder) : null,
    threadOfName: words(c.threadOfName),
    last: last ? { fact: last, failed: c.last.failed === true, at: momentOf(c.last.at) } : null,
    ranOn: ranOnOf(c.ranOn),
    away: awayNamed(c.away),
    where: saidOf(c.where),
    apart: saidOf(c.apart),
    branch: words(c.branch, NAME_MOST),
    runsOn: runsOnOf(c.runsOn),
    leadThere: leadThereOf(c.leadThere),
    machine: m,
    there: { chain, thread: null },
  };
}

/** @param {any} p @returns {DeskProject | null} */
function projectOf(p) {
  const id = idOf(p?.id);
  if (!id) return null;
  const s = p.space && typeof p.space === "object" ? p.space : null;
  const fails = (/** @type {any} */ x) => (x && typeof x === "object" ? { failed: x.failed === true } : null);
  const app = (/** @type {any} */ a) =>
    words(a?.key) ? [{ key: words(a.key), label: words(a.label), tip: words(a.tip), draft: a.draft === true, paused: a.paused === true, fault: a.fault === true, held: a.held === true, app: a.app === true }] : [];
  return {
    id,
    name: words(p.name),
    cwd: words(p.cwd),
    archived: p.archived === true,
    own: p.own === true,
    space: s && { open: Math.max(0, Math.trunc(Number(s.open)) || 0), apps: (Array.isArray(s.apps) ? s.apps.slice(0, APPS_MOST) : []).flatMap(app), routines: fails(s.routines), watchers: fails(s.watchers) },
    back: p.back === true,
  };
}

/**
 * A machine's chats as one of its lists answered them (the desk's `search` and `archived`, desktop/lib/desk.js:
 * chat-rows.js `deskChats`'s shape), read as its rows are: each field checked or dropped, `most` at most.
 * @param {unknown} list @param {DeskMachine} m @param {number} [most] @returns {DeskChat[]}
 */
export const readDeskChats = (list, m, most = ROWS_MOST) =>
  (Array.isArray(list) ? list.slice(0, most) : []).map((c) => chatOf(c, m)).filter(/** @returns {c is DeskChat} */ (c) => !!c);

/**
 * The desk as the app told it, read: This computer's name and look, and each other machine with its rows and chats —
 * none for one this window is refused by. Null for what is no desk.
 * @param {unknown} raw @returns {Desk | null}
 */
export function readDesk(raw) {
  const d = /** @type {any} */ (raw);
  if (!d || typeof d !== "object" || !Array.isArray(d.machines)) return null;
  const here = { id: idOf(d.here?.id), machine: machineIdOf(d.here?.machine), name: words(d.here?.name, NAME_MOST) || "This computer", color: oneOf(d.here?.color, MACHINE_COLORS, "blue"), icon: oneOf(d.here?.icon, MACHINE_ICONS, "monitor") };
  /** @type {DeskMachineSaid[]} */
  const machines = [];
  for (const x of d.machines.slice(0, MACHINES_MOST)) {
    const m = machineOf(x);
    if (!m || m.id === here.id || machines.some((y) => y.id === m.id)) continue;
    /** @param {"needs" | "works" | "done"} g */
    const group = (g) => (m.refused || !Array.isArray(x.rows?.[g]) ? [] : x.rows[g].slice(0, ROWS_MOST).map((/** @type {any} */ r) => rowOf(r, m, g)).filter(/** @returns {r is DeskRow} */ (r) => !!r));
    machines.push({
      ...m,
      flags: Array.isArray(x.flags) ? x.flags.filter((/** @type {unknown} */ f) => typeof f === "string" && /^[a-z][a-z0-9-]{0,39}$/.test(f)).slice(0, 32) : [],
      rows: { needs: group("needs"), works: group("works"), done: group("done") },
      recent: m.refused || !Array.isArray(x.recent) ? [] : x.recent.slice(0, RECENT_MOST).map((/** @type {any} */ c) => chatOf(c, m)).filter(/** @returns {c is DeskChat} */ (c) => !!c),
      projects: m.refused || !Array.isArray(x.projects) ? [] : x.projects.slice(0, PROJECTS_MOST).map(projectOf).filter(/** @returns {p is DeskProject} */ (/** @type {DeskProject | null} */ p) => !!p),
    });
  }
  return { here, machines };
}

/**
 * Which of a machine left out's chats still stand, by its id and the chat's (the left bar's: a Run on chat whose changes
 * wait to come back here, sidebar.js `keptThere`). @typedef {(machine: string, chain: string) => boolean} DeskKept
 */
/**
 * Which of another machine's chats stand here as a thread of a chat here, by that machine's id and the chat's (the left
 * bar's: a thread on another machine's stand-in, under its lead with its state there — the remote threads plan's rt3a):
 * the desk lists none of them again, but where a question of it waits there. @typedef {DeskKept} DeskStandIns
 */

/**
 * Their Now (`deskGroups`), and what the bar's Now groups it by with this computer's own (lib/now.js `withThreads`):
 * what each chat of theirs is (`chats`: by the leads its list says, with its threads, this computer's among them), a row
 * made for one that has none (`made`), how its newest turn ended its fact; and, for this computer's chats, the chat one
 * stands under (`up`) and its threads (`threads`), theirs among them. A thread there that a stand-in here shows (`kin`)
 * is that stand-in's row, as it stands there; a stand-in there of a chat that has its row brings none. A chat that does
 * not stand here (`standing`) and has no row brings none. `seen`: whether a chat, by its key, was opened or cleared here
 * while its machine's list still says it unread.
 * @param {DeskGroups} g @param {Desk | null} desk @param {ReadonlySet<string>} [hidden] @param {DeskKept} [kept] @param {DeskStandIns} [standIns]
 * @param {{ seen?: (key: string) => boolean, own?: ReadonlyMap<string, any>, kin?: DeskKin }} [o]  `own`: this computer's chats by their ids
 * @returns {DeskNow}
 */
export function deskLed(g, desk, hidden = new Set(), kept = ofNone, standIns = ofNone, { seen = () => false, own = new Map(), kin = NO_KIN } = {}) {
  const stands = standing(hidden, kept, standIns);
  const rowed = new Set([...g.needs, ...g.works, ...g.done].map((r) => r.chain));
  /** @type {Map<string, DeskChat>} */
  const held = new Map();
  for (const m of desk?.machines || []) for (const c of m.recent) if (!c.aside && (rowed.has(c.key) || stands(m, c))) held.set(c.key, c);
  const tree = nowTree({ held, own, kin });
  /** A chat as a byline names it: its row's own name, or its chat's there. @param {string} id */
  const named = (id) => kin.twins.get(id) || held.get(id) || own.get(id);
  /** What a chat under another says of it. @param {string} id */
  const led = (id) => {
    const at = tree.under(id);
    const by = tree.by(id);
    if (!at || !by) return {};
    const startedBy = String(by.threadOf);
    const lead = named(startedBy);
    return { threadOf: at, startedBy, ofWords: threadOfWords(by, lead ? [{ id: startedBy, title: lead.title, preview: lead.preview }] : []) };
  };
  /** @param {string} key @returns {import("./now.js").ChatFacts | null} */
  const chats = (key) => {
    const c = held.get(key);
    if (!c) return null;
    return { title: c.title, project: c.project, when: c.when, unread: c.unread, ranOn: c.ranOn, where: c.where, apart: c.apart, threads: tree.threads(key), ...led(key), ...(c.runsOn ? { there: /** @type {any} */ (c.runsOn) } : {}) };
  };
  /** @param {string} id @returns {DeskRow | null} */
  const made = (id) => {
    const c = held.get(id) || kin.twins.get(id);
    if (!c) return null;
    return {
      ...stayRow(c.key, c.last?.at || 0, { runs: [], chats: (key) => chats(key) || { title: c.title, project: c.project, when: c.when, unread: c.unread, ranOn: c.ranOn } }),
      key: c.key === id ? id : `chat:${id}`,
      chain: id,
      // Finished since you looked, though its machine's Done told more rows than are read: never behind a finished line.
      ...(c.unread && !seen(c.key) ? { stay: false } : {}),
      ...(c.last ? { fact: c.last.fact } : {}),
      ...(c.last?.failed ? { tone: /** @type {const} */ ("error"), icon: "circleAlert" } : {}),
      machine: c.machine,
      there: c.there,
    };
  };
  /** @param {DeskRow[]} rows */
  const drawn = (rows) => rows.flatMap((r) => {
    const id = kin.rows.get(r.chain);
    if (!id) return [r];
    return kin.twins.has(id) ? [{ ...r, chain: id, ...(r.key === r.chain ? { key: `chat:${id}` } : {}) }] : [];
  });
  return { needs: drawn(g.needs), works: drawn(g.works), done: drawn(g.done), chats, made, led: (id) => (tree.has(id) ? { ...led(id), threads: tree.threads(id) } : null) };
}

/**
 * Each machine's name as a row says it, by its id: without its owner's ("Sam's MacBook Pro" is "MacBook Pro"), but where
 * two would then be named alike. @param {readonly { id: string, name: string }[]} machines @returns {Map<string, string>}
 */
export function shortNames(machines) {
  const short = (/** @type {string} */ n) => /^\S.{0,38}?['’]s\s+(\S.*)$/.exec(n)?.[1] || n;
  return new Map(machines.map((m) => {
    const s = short(m.name);
    return [m.id, machines.some((x) => x !== m && short(x.name) === s) ? m.name : s];
  }));
}

/** Every row of Now a list of groups draws: each group's own, and its threads'. @param {readonly DeskRow[]} rows @returns {DeskRow[]} */
export const deskRowsIn = (rows) => rows.flatMap((r) => [r, .../** @type {DeskRow[]} */ (r.threads || [])]);

/**
 * Whether a machine stands in the left bar: listed, or left out with a chat `kept` keeps among its rows or its chats.
 * @param {DeskMachineSaid} m @param {ReadonlySet<string>} hidden @param {DeskKept} [kept]
 */
export const deskShows = (m, hidden, kept = ofNone) =>
  !hidden.has(m.id) || [...m.recent, ...m.rows.needs, ...m.rows.works, ...m.rows.done].some((c) => kept(m.id, c.there.chain));

/** Why a machine does nothing for this window now; "" where it does. @param {Pick<DeskMachine, "name" | "status"> & { refused?: boolean }} m */
export function offWords(m) {
  if (m.status === "online") return m.refused ? `${m.name} does not let this window in: pair it again` : "";
  if (m.status === "disconnected") return `${m.name} is disconnected in this window`;
  return `${m.name} is ${m.status === "offline" ? "offline" : "reconnecting"}`;
}
/** Whether a machine's rows stand as it last answered — it does not answer now —, and its words for it. @param {DeskMachine} m */
export const awayWords = (m) => (m.status === "online" ? "" : `${offWords(m)}: its chats as they last stood`);

/** What a chat's row is drawn from, in a word. @param {DeskChat} c */
const rowKey = (c) => [c.key, c.title, c.project, c.projectId, c.when, c.unread, c.pinned, c.merge, c.aside, c.shelved, c.archived, c.from, c.threadOf, c.threadUnder, c.threadOfName, !!c.last?.failed, onKey(c.ranOn), c.where?.text, c.apart?.text, c.branch, c.runsOn && [c.runsOn.machine.id, c.runsOn.machine.name, c.runsOn.chat, c.runsOn.state], c.away && [c.away.standing, c.away.to.id, c.away.at]];

/**
 * What this computer's rows wear of chats another machine has (`movedChats` `live`, `kinOf` `twins`) and stand under of
 * them, in a word, "" for none: drawn again where it moved, whatever the list is grouped by. @param {DeskMoved} moved
 * @param {DeskKin} kin @param {ReadonlySet<string>} inNow @param {ReadonlyMap<string, string>} marks
 */
export const wornKey = (moved, kin, inNow, marks) =>
  moved.live.size || kin !== NO_KIN ? JSON.stringify([[...kin.rows], [...kin.leads].map(([id, l]) => [id, l.threadOf, l.threadUnder, l.threadOfName]), ...[...moved.live.values(), ...kin.twins.values()].map((c) => [rowKey(c), c.machine.name, c.machine.color, c.machine.icon, c.machine.status, inNow.has(c.key), marks.get(c.key)])]) : "";

/**
 * What the projects' list draws of the desk, in a word: each machine as it looks and stands, and its chats as their
 * rows say them, its projects and their Spaces — the list is drawn again when it moved, not at each word another
 * machine's agent says (the review of s1b: every tick drew the bar whole), and which stand in Now and which of theirs wait or work (`marks`). A machine
 * left out (`hidden`) counts only with the chats `kept` keeps, so its moves draw nothing; a chat a stand-in here shows
 * (`standIns`) counts in none, nor once its stand-in comes.
 * @param {Desk | null} desk @param {ReadonlySet<string>} inNow @param {ReadonlyMap<string, string>} marks
 * @param {ReadonlySet<string>} [hidden] @param {DeskKept} [kept] @param {DeskStandIns} [standIns]
 */
export function deskListKey(desk, inNow, marks, hidden = new Set(), kept = ofNone, standIns = ofNone) {
  const stands = standing(hidden, kept, standIns);
  return JSON.stringify([
    (desk?.machines || [])
      .filter((m) => deskShows(m, hidden, kept))
      .map((m) => [m.id, m.name, m.color, m.icon, m.status, m.recent.filter((c) => stands(m, c)).map(rowKey), m.projects]),
    [...inNow].sort(),
    [...marks].sort(),
  ]);
}
