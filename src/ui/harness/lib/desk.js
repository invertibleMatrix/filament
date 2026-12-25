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
import { pinnedRows, threadOfWords, threadParent, threadsByLead } from "./labels.js";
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
 * (`mergeKey`); keyed by its machine as a row is (`id`, its key again, by which lib/labels.js nests a list's chats).
 * `threadOf`, `threadUnder`, `threadOfName`: a thread's lead by its key, the chat it stands under while that one is
 * archived, and its lead's name then. `aside`: a team's on a chat's side — its machine's own bar draws it under that
 * chat, so the desk's projects list it not at all; `shelved`: its project is archived there, so they list it neither.
 * `ranOn`: what its newest turn ran on, whose maker's mark leads its row (lib/makers.js). `last`: how that turn ended,
 * where it failed or was stopped. `fresh`: no turn of it ran yet. `away`: the machine that has the chat, where this one holds a copy of it.
 * `where`, `apart`, `branch`: where it works there and what that place holds not on main yet, as its own bar says them, and
 * its folder's branch. `runsOn`: a thread of a chat there that runs on another machine, of which that machine keeps this row beside its lead
 * (a stand-in); `leadThere`: the machine and its chat that started this one as a thread (`kinOf` joins the two).
 * @typedef {{ id: string, key: string, chain: string, title: string, project: string, projectId: string, cwd: string, when: number,
 *   unread: boolean, pinned: boolean, fresh: boolean, from: string, remoteKey: string | null, merge: string | null, aside: boolean, shelved: boolean,
 *   threadOf: string | null, threadUnder: string | null, threadOfName: string, last: { fact: string, failed: boolean, at: number } | null,
 *   ranOn: import("./makers.js").RanOn | null, away: DeskAway | null, where: Said | null, apart: Said | null, branch: string, runsOn: RunsOn | null, leadThere: LeadThere | null, machine: DeskMachine, there: There }} DeskChat
 * @typedef {{ text: string, title: string }} Said  words, and what their hover says
 * @typedef {{ machine: { id: string, name: string }, chat: string, state: string }} RunsOn
 * @typedef {{ machine: string, chat: string }} LeadThere
 */
/**
 * @typedef {{ needs: DeskRow[], works: DeskRow[], done: DeskRow[] }} DeskGroups
 * What a machine is overloaded in, since when (src/services/machine-overload.js).
 * @typedef {{ of: "memory" | "cpu" | "disk", since: number, freeBytes?: number, totalBytes?: number, drive?: string }} Spell
 * @typedef {DeskMachine & { flags: string[], rows: DeskGroups, recent: DeskChat[], overload: Spell[] }} DeskMachineSaid
 * @typedef {DeskGroups & { chats: (key: string) => import("./now.js").ChatFacts | null, made: (id: string) => DeskRow | null, led: (id: string) => { threadOf?: string, startedBy?: string, ofWords?: string, threads: string[] } | null }} DeskNow  their Now and what it is grouped by (`deskLed`)
 * @typedef {{ here: { id: string, machine: string, name: string, color: string, icon: string }, machines: DeskMachineSaid[] }} Desk
 *   `here.machine`: this computer's id as the other machines know it, that a chat of theirs names in its `away`; "" from
 *   an app that tells none
 */

/** Words as kept: a string, its control characters gone, `most` characters at most. @param {unknown} v @param {number} [most] */
const words = (v, most = WORDS_MOST) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, most) : "");
/**
 * An id as kept: what a machine's or a chat's id is made of, a letter or a digit first — one of dots alone would be a
 * step up a path it goes into —, else "". @param {unknown} v
 */
const idOf = (v) => (typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,99}$/.test(v) ? v : "");
/** A moment (ms) a Date holds, else 0: one past it threw where a row's age is written (the review of s1b). @param {unknown} v */
const moment = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 && Number(v) <= 8.64e15 ? Number(v) : 0);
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

/**
 * The key a chat's project stands with others' by: its repository's remote's key (inspect.js `remoteKey`) where it names
 * a host — `github.com/o/r`, `gitlab.example/o/r` —, else null. A key that is a folder (`/srv/git/app`, `C:/repos/app`,
 * `../app`, `~/app`) is that machine's own: the same words on another say nothing of one repository (the review of s1c).
 * @param {unknown} key @returns {string | null}
 */
export function mergeKey(key) {
  const k = typeof key === "string" ? key.trim().toLowerCase() : "";
  if (!k || k.length > 300 || /\s/.test(k) || /^[./~\\]/.test(k) || /^[a-z]:/.test(k)) return null;
  const slash = k.indexOf("/");
  return slash > 0 && slash < k.length - 1 ? k : null;
}

/** Where a row's chat opens in its machine's page: its chat, a thread's on its Sub Agents view (watch.js `chatRoute`). @param {There} t */
export const deskRoute = (t) => `#/task/${encodeURIComponent(t.chain)}${t.thread ? "/side" : ""}`;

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

/** A chat's key here: its machine's and its own there. @param {DeskMachine} m @param {string} chain */
const chatKey = (m, chain) => `m:${m.id}/chat:${chain}`;
/** An agent's key here. @param {DeskMachine} m @param {string} thread */
const agentKey = (m, thread) => `m:${m.id}/thread:${thread}`;

/** Words with their hover's, read; null for none. @param {any} w @returns {Said | null} */
const saidOf = (w) => (words(w?.text) ? { text: words(w.text), title: words(w.title) } : null);

/** The agents at work for a row's chat, as lines under it (lib/now.js `NowLine`): each one's words and marks checked. @param {any} list @param {DeskMachine} m */
const linesOf = (list, m) =>
  (Array.isArray(list) ? list.slice(0, ROWS_MOST) : []).flatMap((u) => {
    const thread = idOf(u?.thread);
    if (!thread) return [];
    // One whose model its machine does not know says so by an empty one, and wears the mark that says it.
    const ranOn = u.ranOn && typeof u.ranOn === "object" ? ranOnOf(u.ranOn) || {} : null;
    return [{ key: agentKey(m, thread), thread, name: words(u.name) || "an agent", at: moment(u.at), ...(u.yours === true ? { yours: true } : {}), ...(ranOn ? { ranOn } : {}) }];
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
  /** @type {DeskRow} */
  const row = {
    key: thread ? agentKey(m, thread) : chatKey(m, chain),
    chain: chatKey(m, chain),
    thread,
    group,
    title: words(r.title) || "untitled",
    project: words(r.project, NAME_MOST),
    fact: words(r.fact),
    tone: oneOf(r.tone, /** @type {const} */ (["asks", "error", ""]), ""),
    icon: typeof r.icon === "string" && Object.prototype.hasOwnProperty.call(ICONS, r.icon) ? r.icon : "messageSquare",
    tile: oneOf(r.tile, /** @type {const} */ (["needs", "model", "agent", "done"]), group === "needs" ? "needs" : group === "done" ? "done" : "agent"),
    model: words(r.model, NAME_MOST),
    at: moment(r.at),
    under: linesOf(r.under, m),
    where: saidOf(r.where),
    apart: saidOf(r.apart),
    ...(typeof r.agent === "string" && r.agent ? { agent: words(r.agent) } : {}),
    ...(typeof r.from === "string" && r.from ? { from: words(r.from, NAME_MOST) } : {}),
    ranOn: ranOnOf(r.ranOn),
    machine: m,
    there: { chain, thread },
  };
  return row;
}

/** A machine's id as every one of them writes it: in lower case. @param {unknown} v */
const machineIdOf = (v) => idOf(v).toLowerCase();
/** Where a chat is now, read; null for one its machine has, and for words this page does not know. @param {any} a @returns {DeskAway | null} */
function awayOf(a) {
  const id = machineIdOf(a?.to?.id);
  if (!id || (a.standing !== "held" && a.standing !== "given")) return null;
  return { standing: a.standing, to: { id, name: words(a.to.name, NAME_MOST) || "another machine" }, at: moment(a.at) };
}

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
  const key = chatKey(m, chain);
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
    when: moment(c.when),
    unread: c.unread === true,
    pinned: c.pinned === true,
    fresh: c.fresh === true,
    from: words(c.from, NAME_MOST),
    remoteKey,
    merge: mergeKey(remoteKey),
    aside: c.kind === "team",
    shelved: c.shelved === true,
    threadOf: threadOf ? chatKey(m, threadOf) : null,
    threadUnder: threadUnder ? chatKey(m, threadUnder) : null,
    threadOfName: words(c.threadOfName),
    last: last ? { fact: last, failed: c.last.failed === true, at: moment(c.last.at) } : null,
    ranOn: ranOnOf(c.ranOn),
    away: awayOf(c.away),
    where: saidOf(c.where),
    apart: saidOf(c.apart),
    branch: words(c.branch, NAME_MOST),
    runsOn: runsOnOf(c.runsOn),
    leadThere: leadThereOf(c.leadThere),
    machine: m,
    there: { chain, thread: null },
  };
}

/**
 * A machine's chats as one of its lists answered them (the desk's `search`, desktop/lib/desk.js: watch.js `deskChats`'s
 * shape), read as its rows are: each field checked or dropped, `ROWS_MOST` at most. @param {unknown} list @param {DeskMachine} m
 * @returns {DeskChat[]}
 */
export const readDeskChats = (list, m) =>
  (Array.isArray(list) ? list.slice(0, ROWS_MOST) : []).map((c) => chatOf(c, m)).filter(/** @returns {c is DeskChat} */ (c) => !!c);

/** What a machine says it is overloaded in, read: each of a kind known, once. @param {unknown} raw @returns {Spell[]} */
export function spellsOf(raw) {
  /** @type {Spell[]} */
  const out = [];
  for (const s of Array.isArray(raw) ? raw.slice(0, 3) : []) {
    if (!["memory", "cpu", "disk"].includes(s?.of) || !Number.isFinite(s.since) || out.some((x) => x.of === s.of)) continue;
    out.push({ of: s.of, since: s.since, ...(s.freeBytes >= 0 && s.totalBytes > 0 && s.freeBytes <= s.totalBytes ? { freeBytes: Number(s.freeBytes), totalBytes: Number(s.totalBytes) } : {}), ...(/^[A-Z]:$/.test(s.drive) ? { drive: s.drive } : {}) });
  }
  return out;
}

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
      overload: m.refused ? [] : spellsOf(x.overload),
      flags: Array.isArray(x.flags) ? x.flags.filter((/** @type {unknown} */ f) => typeof f === "string" && /^[a-z][a-z0-9-]{0,39}$/.test(f)).slice(0, 32) : [],
      rows: { needs: group("needs"), works: group("works"), done: group("done") },
      recent: m.refused || !Array.isArray(x.recent) ? [] : x.recent.slice(0, RECENT_MOST).map((/** @type {any} */ c) => chatOf(c, m)).filter(/** @returns {c is DeskChat} */ (c) => !!c),
    });
  }
  return { here, machines };
}

/**
 * Which of a machine left out's chats still stand, by its id and the chat's (the left bar's: a Run on chat whose changes
 * wait to come back here, sidebar.js `keptThere`). @typedef {(machine: string, chain: string) => boolean} DeskKept
 */
/** @type {DeskKept} */
const noneKept = () => false;
/**
 * Which of another machine's chats stand here as a thread of a chat here, by that machine's id and the chat's (the left
 * bar's: a thread on another machine's stand-in, under its lead with its state there — the remote threads plan's rt3a):
 * the desk lists none of them again, but where a question of it waits there. @typedef {DeskKept} DeskStandIns
 */

/**
 * Every other machine's Now as one, each group newest first — those `hidden` names left out, but for the chats `kept`
 * keeps; the chats a stand-in here shows (`standIns`) at work or done none: its stand-in says them under its lead. One
 * that waits on you there stays under Needs you, the one row that says so.
 * @param {Desk | null} desk @param {ReadonlySet<string>} [hidden] @param {DeskKept} [kept] @param {DeskStandIns} [standIns] @returns {DeskGroups}
 */
export function deskGroups(desk, hidden = new Set(), kept = noneKept, standIns = noneKept) {
  /** @param {DeskMachineSaid} m @param {"needs" | "works" | "done"} g */
  const rowsOf = (m, g) => (hidden.has(m.id) ? m.rows[g].filter((r) => kept(m.id, r.there.chain)) : m.rows[g]).filter((r) => g === "needs" || !standIns(m.id, r.there.chain));
  /** @param {"needs" | "works" | "done"} g */
  const all = (g) => (desk?.machines || []).flatMap((m) => rowsOf(m, g)).sort((a, b) => b.at - a.at);
  return { needs: all("needs"), works: all("works"), done: all("done") };
}

/**
 * Which of a machine's chats stand in the bar: every one of a machine listed, those `kept` keeps of one left out, and none
 * a stand-in here shows. @param {ReadonlySet<string>} hidden @param {DeskKept} kept @param {DeskStandIns} standIns
 */
const standing = (hidden, kept, standIns) => (/** @type {DeskMachine} */ m, /** @type {DeskChat} */ c) =>
  !standIns(m.id, c.there.chain) && (!hidden.has(m.id) || kept(m.id, c.there.chain));

/**
 * A chat that moved between machines, whose every machine keeps a copy of it, as one row (`movedChats`): `live`, by a
 * chat's id, the copy elsewhere that this computer's row of it wears; `worn`, whether a chat there is one of those;
 * `kin`, whether it is one or a thread under one, which stand here though their machine is left out; `gone`, whether it is an older copy another row stands for; `leads`, by an undrawn copy's key, the id of the row that
 * stands for it — this computer's chat's, else the live copy's key —, under which its threads stand.
 * @typedef {{ live: ReadonlyMap<string, DeskChat>, worn: DeskStandIns, kin: DeskStandIns, gone: DeskStandIns, leads: ReadonlyMap<string, string> }} DeskMoved
 */
/** Where no chat moved. @type {DeskMoved} */
export const NONE_MOVED = Object.freeze({ live: new Map(), worn: noneKept, kin: noneKept, gone: noneKept, leads: new Map() });
/**
 * How near a copy of a chat is to the chat itself, the first number first: the machine that has it says no `away`; one
 * it is on its way from has it still; of those it left, the last it left knows best.
 * @param {DeskAway | null} away @returns {[number, number]}
 */
const nearOf = (away) => (!away ? [2, 0] : [away.standing === "held" ? 1 : 0, away.at]);
/** @param {DeskAway | null} a @param {DeskAway | null} b */
const nearer = (a, b) => nearOf(a)[0] - nearOf(b)[0] || nearOf(a)[1] - nearOf(b)[1];

/**
 * The chats this computer and the others hold copies of, joined by the chat's id, which a move keeps: a chat has one row
 * wherever it runs. This computer's own row stands and wears the copy nearest the chat; with none here, that copy's row
 * stands alone. A copy goes undrawn only where another row is drawn for it: a machine whose list is late or left out
 * (`hidden`, but for the chats `kept` keeps) takes none away. Two machines that both say a chat is theirs keep a row each,
 * but for one that does not answer now: its word is old, and the other's, or this computer's own, is the chat.
 * @param {Desk | null} desk @param {readonly { id: string, away?: any }[]} own  this computer's chats, as its bar draws them
 * @param {ReadonlySet<string>} [hidden] @param {DeskKept} [kept] @returns {DeskMoved}
 */
export function movedChats(desk, own, hidden = new Set(), kept = noneKept) {
  const here = new Map(own.map((s) => [String(s.id), awayOf(s.away)]));
  /** @type {Set<string>} */
  const went = new Set([...here].filter(([, away]) => away).map(([id]) => id));
  const answers = (/** @type {DeskChat} */ c) => Number(c.machine.status === "online");
  for (const m of desk?.machines || []) for (const c of m.recent) if (!c.aside && (c.away || (!answers(c) && here.has(c.there.chain)))) went.add(c.there.chain);
  if (!went.size) return NONE_MOVED;
  /** @type {Map<string, DeskChat[]>} */
  const there = new Map();
  for (const m of desk?.machines || []) for (const c of m.recent) if (went.has(c.there.chain) && !c.aside) there.set(c.there.chain, [...(there.get(c.there.chain) || []), c]);
  /** Whether a copy is an older one than that a row stands for. @param {DeskChat} c @param {DeskChat} near */
  const older = (c, near) => c !== near && (nearer(c.away, near.away) < 0 || (nearer(c.away, near.away) === 0 && answers(c) < answers(near)));
  /** @type {Map<string, DeskChat>} */
  const live = new Map();
  /** @type {Set<string>} */
  const worn = new Set();
  /** @type {Set<string>} */
  const gone = new Set();
  /** @type {Map<string, string>} */
  const leads = new Map();
  for (const [chain, copies] of there) {
    const said = here.get(chain);
    // Given back to this computer, whose own list is not read again yet: it is here.
    const home = said && copies.some((c) => c.away?.standing === "given" && c.away.to.id === desk?.here.machine && copies.every((o) => nearer(c.away, o.away) >= 0) && nearer(c.away, said) > 0);
    const mine = home ? null : said;
    if (mine !== undefined) {
      const near = copies.filter((c) => nearer(c.away, mine) > 0).sort((a, b) => nearer(b.away, a.away) || answers(b) - answers(a) || Number(b.machine.id === mine?.to.id) - Number(a.machine.id === mine?.to.id))[0];
      if (near) {
        live.set(chain, near);
        worn.add(near.key);
      }
      for (const c of copies) if (near ? older(c, near) : nearer(c.away, mine) < 0 || (!answers(c) && nearer(c.away, mine) === 0)) gone.add(c.key);
      for (const c of copies) if (c === near || gone.has(c.key)) leads.set(c.key, chain);
      continue;
    }
    const best = copies.filter((c) => !hidden.has(c.machine.id) || kept(c.machine.id, chain)).sort((a, b) => nearer(b.away, a.away) || answers(b) - answers(a))[0];
    if (!best) continue;
    for (const c of copies) if (older(c, best)) {
      gone.add(c.key);
      leads.set(c.key, best.key);
    }
  }
  const kin = new Set(worn);
  for (const m of desk?.machines || []) {
    const threads = threadsByLead(new Map(m.recent.map((c) => [c.key, c])));
    const of = (/** @type {string} */ lead) => { for (const t of threads.get(lead) || []) if (!kin.has(t)) { kin.add(t); of(t); } };
    for (const c of m.recent) if (worn.has(c.key)) of(c.key);
  }
  /** @param {ReadonlySet<string>} keys @returns {DeskStandIns} */
  const among = (keys) => (machine, chain) => keys.has(`m:${machine}/chat:${chain}`);
  return { live, worn: among(worn), kin: among(kin), gone: among(gone), leads };
}

/**
 * What a thread stands under, as its lead's machine says it. @typedef {{ threadOf: string | null, threadUnder: string | null, threadOfName: string }} LedBy
 * A thread that runs on another machine than its lead has two records: its chat, on the machine it runs on, and a
 * stand-in its lead's machine keeps beside the lead. One row is drawn of the two, so a family of chats stands the same
 * on each machine (the owner's of 12-25). `rows`: by an undrawn record's id, the id of the row that stands for it;
 * `leads`: by a chat's id, what it stands under where its stand-in alone says it; `twins`: by a stand-in here, its chat
 * there, whose name, age and marks it wears. Ids are a chat's own here and a desk chat's key.
 * @typedef {{ rows: ReadonlyMap<string, string>, leads: ReadonlyMap<string, LedBy>, twins: ReadonlyMap<string, DeskChat> }} Kin
 */
/** Where no thread runs apart from its lead. @type {Kin} */
export const NO_KIN = Object.freeze({ rows: new Map(), leads: new Map(), twins: new Map() });

/** The key a chat on another machine has here, by that machine's id as a record here says it. @param {unknown} machine @param {unknown} chat */
export const thereKey = (machine, chat) => `m:${machineIdOf(machine)}/chat:${chat}`;

/**
 * The threads that run apart from their leads, joined (`Kin`). A stand-in here stands for its chat there. A stand-in
 * there stands aside for its chat, here or on a third machine, where that one is listed and says it was started from
 * there: a machine's word alone moves none of another's chats.
 * @param {Desk | null} desk @param {readonly any[]} own  this computer's chats, as its list says them
 * @param {(m: DeskMachine, c: DeskChat) => boolean} stands  whether a chat there stands in the bar at all @returns {Kin}
 */
export function kinOf(desk, own, stands) {
  if (!desk) return NO_KIN;
  const here = desk.here.machine;
  /** @type {Map<string, DeskChat>} */
  const there = new Map();
  for (const m of desk.machines) for (const c of m.recent) if (!c.aside && stands(m, c)) there.set(c.key, c);
  /** @type {Map<string, any>} */
  const mine = new Map(own.map((s) => [String(s.id), s]));
  /** @type {Map<string, string>} */
  const rows = new Map();
  /** @type {Map<string, LedBy>} */
  const leads = new Map();
  /** @type {Map<string, DeskChat>} */
  const twins = new Map();
  /** @param {any} r @returns {LedBy} */
  const ledBy = (r) => ({ threadOf: r.threadOf || null, threadUnder: r.threadUnder || null, threadOfName: r.threadOfName || "" });
  for (const [id, s] of mine) {
    if (!s.there?.chat) continue;
    const chat = String(s.there.chat);
    if (machineIdOf(s.there.machine?.id) === here) {
      // Its lead came to the machine the thread runs on.
      if (chat === id || !mine.has(chat)) continue;
      rows.set(id, chat);
      leads.set(chat, ledBy(s));
      continue;
    }
    const key = thereKey(s.there.machine?.id, chat);
    rows.set(key, id);
    const c = there.get(key);
    if (c) twins.set(id, c);
  }
  /** Whether a chat says itself that a machine's chat started it: 2 where it names that machine, 1 where, the lead moved since, that chat alone. @param {LeadThere | null} by @param {DeskChat} c */
  const says = (by, c) => (!by ? 0 : by.machine === c.machine.id ? 2 : chatKey(c.machine, by.chat) === c.threadOf ? 1 : 0);
  /** How well the stand-in a chat stands by is borne out: of two machines that keep one, that of the lead as it says it. @type {Map<string, number>} */
  const borne = new Map();
  /** A chat led as its stand-in there says. @param {string} id @param {DeskChat} c @param {number} how */
  const lead = (id, c, how) => {
    if (how <= (borne.get(id) || 0)) return;
    borne.set(id, how);
    leads.set(id, ledBy(c));
  };
  for (const c of there.values()) {
    if (!c.runsOn) continue;
    const { machine, chat } = c.runsOn;
    if (machine.id === here) {
      const f = mine.get(chat)?.fromAgents;
      const how = f?.lead ? says({ machine: machineIdOf(f.machineId), chat: String(f.lead.chat) }, c) : 0;
      if (!how) continue;
      rows.set(c.key, chat);
      lead(chat, c, how);
      continue;
    }
    const key = thereKey(machine.id, chat);
    const r = there.get(key);
    const how = r && r !== c ? says(r.leadThere, c) : 0;
    if (!how) continue;
    const at = rows.get(key) || key;
    rows.set(c.key, at);
    if (at === key) lead(key, c, how);
  }
  return rows.size ? { rows, leads, twins } : NO_KIN;
}

/**
 * Their Now (`deskGroups`), and what the bar's Now groups it by with this computer's own (lib/now.js `withThreads`):
 * what each chat of theirs is (`chats`: by the leads its list says, with its threads, this computer's among them), a row
 * made for one that has none (`made`), how its newest turn ended its fact; and, for this computer's chats, the chat one
 * stands under (`up`) and its threads (`threads`), theirs among them. A thread there that a stand-in here shows (`kin`)
 * is that stand-in's row, as it stands there; a stand-in there of a chat that has its row brings none. A chat that does
 * not stand here (`standing`) and has no row brings none. `seen`: whether a chat, by its key, was opened or cleared here
 * while its machine's list still says it unread.
 * @param {DeskGroups} g @param {Desk | null} desk @param {ReadonlySet<string>} [hidden] @param {DeskKept} [kept] @param {DeskStandIns} [standIns]
 * @param {{ seen?: (key: string) => boolean, own?: ReadonlyMap<string, any>, kin?: Kin }} [o]  `own`: this computer's chats by their ids
 * @returns {DeskNow}
 */
export function deskLed(g, desk, hidden = new Set(), kept = noneKept, standIns = noneKept, { seen = () => false, own = new Map(), kin = NO_KIN } = {}) {
  const stands = standing(hidden, kept, standIns);
  const rowed = new Set([...g.needs, ...g.works, ...g.done].map((r) => r.chain));
  /** @type {Map<string, DeskChat>} */
  const held = new Map();
  for (const m of desk?.machines || []) for (const c of m.recent) if (!c.aside && (rowed.has(c.key) || stands(m, c))) held.set(c.key, c);
  const row = (/** @type {string | null | undefined} */ id) => (id ? kin.rows.get(String(id)) || String(id) : null);
  /** Every chat with a row, here and there, by what it stands under. @type {Map<string, LedBy>} */
  const tree = new Map();
  for (const [id, r] of [...own, ...held]) {
    if (kin.rows.has(id)) continue;
    const by = kin.leads.get(id) || r;
    tree.set(id, { threadOf: row(by.threadOf), threadUnder: row(by.threadUnder), threadOfName: by.threadOfName || "" });
  }
  const threads = threadsByLead(tree);
  const up = (/** @type {string} */ id) => threadParent(tree.get(id), (x) => tree.has(x));
  /** A chat as a byline names it: its row's own name, or its chat's there. @param {string} id */
  const named = (id) => kin.twins.get(id) || held.get(id) || own.get(id);
  /** What a chat under another says of it. @param {string} id */
  const led = (id) => {
    const at = up(id);
    if (!at) return {};
    const by = /** @type {LedBy} */ (tree.get(id));
    const startedBy = String(by.threadOf);
    const lead = named(startedBy);
    return { threadOf: at, startedBy, ofWords: threadOfWords(by, lead ? [{ id: startedBy, title: lead.title, preview: lead.preview }] : []) };
  };
  /** @param {string} key @returns {import("./now.js").ChatFacts | null} */
  const chats = (key) => {
    const c = held.get(key);
    if (!c) return null;
    return { title: c.title, project: c.project, when: c.when, unread: c.unread, ranOn: c.ranOn, where: c.where, apart: c.apart, threads: threads.get(key) || [], ...led(key), ...(c.runsOn ? { there: /** @type {any} */ (c.runsOn) } : {}) };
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
    return kin.twins.has(id) ? [{ ...r, chain: id, ...(r.thread ? {} : { key: `chat:${id}` }) }] : [];
  });
  return { needs: drawn(g.needs), works: drawn(g.works), done: drawn(g.done), chats, made, led: (id) => (tree.has(id) ? { ...led(id), threads: threads.get(id) || [] } : null) };
}

/** Whether a chat's id is one of another machine's, as the desk keys it. @param {string} id */
export const isTheirs = (id) => id.startsWith("m:");

/**
 * Chats that follow another put in the list that holds it, one that follows one of these among them, until none finds
 * its own. @template {{ id: string }} T @param {{ chat: T, lead: string }[]} follow @param {Map<string, T[]>} at  the list each chat stands in, by its id
 * @returns {{ chat: T, lead: string }[]}  those whose lead stands in none
 */
export function followLeads(follow, at) {
  let left = follow;
  for (let was = -1; left.length && left.length !== was; ) {
    was = left.length;
    left = left.filter(({ chat, lead }) => {
      const list = at.get(lead);
      if (!list) return true;
      list.push(chat);
      at.set(String(chat.id), list);
      return false;
    });
  }
  return left;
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
export const deskShows = (m, hidden, kept = noneKept) =>
  !hidden.has(m.id) || [...m.recent, ...m.rows.needs, ...m.rows.works, ...m.rows.done].some((c) => kept(m.id, c.there.chain));

/** Why a machine does nothing for this window now; "" where it does. @param {DeskMachine} m */
export function offWords(m) {
  if (m.status === "online") return m.refused ? `${m.name} does not let this window in: pair it again` : "";
  if (m.status === "disconnected") return `${m.name} is disconnected in this window`;
  return `${m.name} is ${m.status === "offline" ? "offline" : "reconnecting"}`;
}
/** Whether a machine's rows stand as it last answered — it does not answer now —, and its words for it. @param {DeskMachine} m */
export const awayWords = (m) => (m.status === "online" ? "" : `${offWords(m)}: its chats as they last stood`);

/**
 * Every other machine's chats beside this computer's projects (`ownKeys`: each project's id here by its repository's
 * `mergeKey`): those of a repository a project here has, by that project's id; the rest each in a group of its own —
 * one repository's on every machine as one, else one machine's project — newest first. `hidden`'s machines left out,
 * but for the chats `kept` keeps; `merge` false keeps each machine's projects apart (the list grouped by machine);
 * `inNow`: the rows Now shows, by key, which stand there alone (one chat, one place) — one Now does not show (folded,
 * past Done's newest three) stands here (the review of s1b). A chat pinned on its machine stands in none of them but in
 * `pinned`, its threads with it, newest first, as its own bar has it (lib/labels.js `pinnedRows`). A thread stands with
 * its project's chats, which the bar draws under its lead; a project's group stands by its newest chat (`at`), and by
 * project while it has any, wherever they stand, as it does at home; a team's on a chat's side (`aside`) in none, nor a chat of a
 * project archived there (`shelved`) but one `kept` keeps, nor one a stand-in here shows (`standIns`).
 * `moved` (`movedChats`): a copy another row stands for in none, and its threads under that row (their `threadOf` its
 * id); by project, a chat a row here wears in none, and the threads that stand under a row here apart in `led`; by
 * machine, that chat in its machine's project by its id here — but with `pinned`, where it is among `pinnedHere`.
 * `kin` (`kinOf`): a thread under what its stand-in says; one of a thread a stand-in here shows, and one whose lead is
 * on a third machine, in `led`, under that row, by machine too.
 * @param {Desk | null} desk @param {ReadonlyMap<string, string>} ownKeys @param {ReadonlySet<string>} [hidden]
 * @param {{ merge?: boolean, inNow?: ReadonlySet<string>, kept?: DeskKept, standIns?: DeskStandIns, moved?: DeskMoved, pinnedHere?: ReadonlySet<string>, kin?: Kin }} [o]
 * @returns {{ pinned: DeskChat[], led: { lead: string, chat: DeskChat }[], joined: Map<string, DeskChat[]>, apart: { key: string, name: string, merge: string | null, machines: DeskMachine[], chats: DeskChat[], at: number }[] }}
 */
export function deskProjects(desk, ownKeys, hidden = new Set(), { merge = true, inNow = new Set(), kept = noneKept, standIns = noneKept, moved = NONE_MOVED, pinnedHere = new Set(), kin = NO_KIN } = {}) {
  /** @type {Map<string, DeskChat[]>} */
  const joined = new Map();
  /** @type {{ lead: string, chat: DeskChat }[]} */
  const led = [];
  /** @type {Map<string, { key: string, name: string, merge: string | null, machines: DeskMachine[], chats: DeskChat[], at: number }>} */
  const apart = new Map();
  /** The project here that has a chat's repository, by its id. @param {DeskChat} c */
  const ownOf = (c) => (merge && c.merge ? ownKeys.get(c.merge) : undefined);
  /** A chat's project's group here, where no project here has its repository. @param {DeskMachine} m @param {DeskChat} c */
  const groupOf = (m, c) => {
    const key = merge && c.merge ? `repo:${c.merge}` : `m:${m.id}/project:${c.projectId || c.project || "none"}`;
    const g = apart.get(key) || { key, name: c.project || "(no folder)", merge: c.merge, machines: [], chats: [], at: 0 };
    if (!g.machines.some((x) => x.id === m.id)) g.machines.push(m);
    g.at = Math.max(g.at, c.when);
    apart.set(key, g);
    return g;
  };
  /** The groups whose chats stand in Now or under Pinned, which stand all the same. @type {Set<string>} */
  const stay = new Set();
  /** Whether neither a chat nor one it is under is among these, by their keys. @param {DeskChat} c @param {readonly ReadonlyMap<string, unknown>[]} among */
  const clearOf = (c, ...among) => {
    const seen = new Set();
    for (let /** @type {DeskChat | undefined} */ at = c; at && !seen.has(at.key); at = byKey.get(String(at.threadOf))) {
      const { key } = at;
      if (among.some((x) => x.has(key))) return false;
      seen.add(key);
    }
    return true;
  };
  /** The chats there whose stand-in here is their row: each lifts the project it runs in, as on its own machine, and stands in none. */
  const twins = new Set(kin.twins.values());
  const byKey = new Map((desk?.machines || []).flatMap((m) => m.recent.map((c) => [c.key, c])));
  const stands = standing(hidden, kept, standIns);
  /** The row that stands for a chat's undrawn record or copy, else the chat's own. @param {string | null} key */
  const under = (key) => {
    const at = (key && kin.rows.get(key)) || key;
    return (at && moved.leads.get(at)) || at;
  };
  /** A chat as it stands here: under its lead's row, and by its id here where a row here wears it. @param {DeskChat} c @returns {DeskChat} */
  const placed = (c) => {
    if (!moved.leads.size && kin === NO_KIN) return c;
    const by = kin.leads.get(c.key) || c;
    return { ...c, threadOf: under(by.threadOf), threadUnder: under(by.threadUnder), threadOfName: by.threadOfName, ...(moved.live.get(c.there.chain) === c ? { id: c.there.chain, pinned: pinnedHere.has(c.there.chain) } : {}) };
  };
  const home = (desk?.machines || []).map((m) => ({
    m,
    chats: m.recent
      .filter((c) => !c.aside && (!c.shelved || kept(m.id, c.there.chain)) && (twins.has(c) || stands(m, c)) && !moved.gone(m.id, c.there.chain) && !(merge && moved.worn(m.id, c.there.chain)))
      .filter((c) => {
        // A thread of a chat that moved is used where that one's row is: it lifts no group it left.
        const g = ownOf(c) || !clearOf(c, moved.leads) ? null : groupOf(m, c);
        if (twins.has(c)) return false;
        if (!inNow.has(c.key)) return true;
        if (g && clearOf(c, kin.rows, kin.leads)) stay.add(g.key);
        return false;
      })
      .map(placed),
  }));
  const all = new Map(home.flatMap((x) => x.chats).map((c) => [c.id, c]));
  /** This computer's rows that stand for a chat there: those of threads there, and with them those of copies, by their ids. */
  const kinHere = new Set([...kin.rows.values()].filter((id) => !isTheirs(id)));
  const rowsHere = new Set([...kinHere, ...[...moved.leads.values()].filter((id) => !isTheirs(id))]);
  /** The row here a thread there stands under, over the threads between them; null for none. @param {DeskChat} c */
  const leadHere = (c) => {
    const holds = (/** @type {string} */ id) => rowsHere.has(id) || all.has(id);
    const seen = new Set([c.id]);
    let at = threadParent(c, holds);
    for (; at && !rowsHere.has(at) && !seen.has(at); at = threadParent(all.get(at), holds)) seen.add(at);
    return at && rowsHere.has(at) ? at : null;
  };
  const parentOf = (/** @type {DeskChat | undefined} */ c) => threadParent(c, (id) => rowsHere.has(id) || all.has(id));
  /** Whether a chat there, or one it is under, stands under a chat of a third machine's: its list is that one's. @param {DeskChat} c */
  const follows = (c) => {
    const seen = new Set();
    let led = false;
    /** @type {DeskChat | undefined} */
    let at = c;
    for (; at && !seen.has(at.id); at = all.get(String(parentOf(at)))) {
      led ||= kin.leads.has(at.key) && all.has(String(parentOf(at)));
      seen.add(at.id);
    }
    return led && !at;
  };
  const { pinned, apart: pins } = pinnedRows([...all.values()]);
  for (const { m, chats } of home) {
    for (const c of chats) {
      if (pins.has(c.id)) {
        if (!ownOf(c) && clearOf(c, kin.rows, kin.leads)) stay.add(groupOf(m, c).key);
        continue;
      }
      const lead = rowsHere.size ? leadHere(c) : null;
      if (lead && (merge || kinHere.has(lead))) {
        led.push({ lead, chat: c });
        continue;
      }
      if (lead && pinnedHere.has(lead)) {
        pinned.push(c);
        continue;
      }
      if ((!lead || !merge) && kin.leads.size && follows(c)) {
        led.push({ lead: String(parentOf(c)), chat: c });
        continue;
      }
      const own = ownOf(c);
      if (own) {
        joined.set(own, [...(joined.get(own) || []), c]);
        continue;
      }
      groupOf(m, c).chats.push(c);
    }
  }
  const newest = (/** @type {DeskChat} */ a, /** @type {DeskChat} */ b) => b.when - a.when;
  for (const list of joined.values()) list.sort(newest);
  const groups = [...apart.values()].filter((g) => g.chats.length || (merge && stay.has(g.key)));
  for (const g of groups) g.chats.sort(newest);
  groups.sort((a, b) => b.at - a.at);
  led.sort((a, b) => newest(a.chat, b.chat));
  return { pinned: pinned.sort(newest), led, joined, apart: groups };
}

/**
 * This computer's projects by the key another machine's chats stand with them by (`mergeKey` of each one's
 * `remoteKey`, as `GET /memory/projects?remotes=1` says it): a repository two projects here share — a checkout and its
 * worktree — takes the first's, the list's newest. @param {readonly any[]} projects @returns {Map<string, string>}
 */
export function ownKeysOf(projects) {
  /** @type {Map<string, string>} */
  const keys = new Map();
  for (const p of projects) {
    const k = mergeKey(p?.remoteKey);
    if (k && p?.id != null && !keys.has(k)) keys.set(k, String(p.id));
  }
  return keys;
}

/** What a chat's row is drawn from, in a word. @param {DeskChat} c */
const rowKey = (c) => [c.key, c.title, c.project, c.projectId, c.when, c.unread, c.pinned, c.merge, c.aside, c.shelved, c.from, c.threadOf, c.threadUnder, c.threadOfName, !!c.last?.failed, onKey(c.ranOn), c.where?.text, c.apart?.text, c.branch, c.runsOn && [c.runsOn.machine.id, c.runsOn.machine.name, c.runsOn.chat, c.runsOn.state], c.away && [c.away.standing, c.away.to.id, c.away.at]];

/**
 * What this computer's rows wear of chats another machine has (`movedChats` `live`, `kinOf` `twins`) and stand under of
 * them, in a word, "" for none: drawn again where it moved, whatever the list is grouped by. @param {DeskMoved} moved
 * @param {Kin} kin @param {ReadonlySet<string>} inNow @param {ReadonlyMap<string, string>} marks
 */
export const wornKey = (moved, kin, inNow, marks) =>
  moved.live.size || kin !== NO_KIN ? JSON.stringify([[...kin.rows], [...kin.leads].map(([id, l]) => [id, l.threadOf, l.threadUnder, l.threadOfName]), ...[...moved.live.values(), ...kin.twins.values()].map((c) => [rowKey(c), c.machine.name, c.machine.color, c.machine.icon, c.machine.status, inNow.has(c.key), marks.get(c.key)])]) : "";

/**
 * What the projects' list draws of the desk, in a word: each machine as it looks and stands, and its chats as their
 * rows say them — the list is drawn again when it moved, not at each word another machine's agent says (the review of
 * s1b: every tick drew the bar whole), and which stand in Now and which of theirs wait or work (`marks`). A machine
 * left out (`hidden`) counts only with the chats `kept` keeps, so its moves draw nothing; a chat a stand-in here shows
 * (`standIns`) counts in none, nor once its stand-in comes.
 * @param {Desk | null} desk @param {ReadonlySet<string>} inNow @param {ReadonlyMap<string, string>} marks
 * @param {ReadonlySet<string>} [hidden] @param {DeskKept} [kept] @param {DeskStandIns} [standIns]
 */
export function deskListKey(desk, inNow, marks, hidden = new Set(), kept = noneKept, standIns = noneKept) {
  const stands = standing(hidden, kept, standIns);
  return JSON.stringify([
    (desk?.machines || [])
      .filter((m) => deskShows(m, hidden, kept))
      .map((m) => [m.id, m.name, m.color, m.icon, m.status, m.recent.filter((c) => stands(m, c)).map(rowKey)]),
    [...inNow].sort(),
    [...marks].sort(),
  ]);
}

/**
 * Which of the other machines' chats wait on you or work, by key, from their Now: a row of theirs under the projects
 * wears the mark (Now folded, the review of s1b). @param {DeskGroups | null} g @returns {Map<string, "needs" | "works">}
 */
export function deskMarks(g) {
  /** @type {Map<string, "needs" | "works">} */
  const marks = new Map();
  for (const r of g?.works || []) marks.set(r.key, "works");
  for (const r of g?.needs || []) marks.set(r.key, "needs");
  return marks;
}
