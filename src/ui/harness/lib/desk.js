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
import { stayRow, withThreads } from "./now.js";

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
 * @typedef {{ id: string, key: string, chain: string, title: string, project: string, projectId: string, cwd: string, when: number,
 *   unread: boolean, pinned: boolean, fresh: boolean, from: string, remoteKey: string | null, merge: string | null, aside: boolean, shelved: boolean,
 *   threadOf: string | null, threadUnder: string | null, threadOfName: string, last: { fact: string, failed: boolean, at: number } | null,
 *   ranOn: import("./makers.js").RanOn | null, away: DeskAway | null, machine: DeskMachine, there: There }} DeskChat
 */
/**
 * @typedef {{ needs: DeskRow[], works: DeskRow[], done: DeskRow[] }} DeskGroups
 * What a machine is overloaded in, since when (src/services/machine-overload.js).
 * @typedef {{ of: "memory" | "cpu" | "disk", since: number, freeBytes?: number, totalBytes?: number, drive?: string }} Spell
 * @typedef {DeskMachine & { flags: string[], rows: DeskGroups, recent: DeskChat[], overload: Spell[] }} DeskMachineSaid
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
 * Their Now (`deskGroups`) with each lead and its threads one group, as this computer's own are (lib/now.js
 * `withThreads`): by the leads their chats' list says, a lead or a thread with no row of its own a row made for it, how
 * its newest turn ended its fact. A chat that does not stand here (`standing`) and has no row brings none. `seen`:
 * whether a chat, by its key, was opened or cleared here while its machine's list still says it unread.
 * @param {DeskGroups} g @param {Desk | null} desk @param {ReadonlySet<string>} [hidden] @param {DeskKept} [kept] @param {DeskStandIns} [standIns]
 * @param {(key: string) => boolean} [seen] @returns {DeskGroups}
 */
export function deskLed(g, desk, hidden = new Set(), kept = noneKept, standIns = noneKept, seen = () => false) {
  const stands = standing(hidden, kept, standIns);
  const rowed = new Set([...g.needs, ...g.works, ...g.done].map((r) => r.chain));
  /** @type {Map<string, DeskChat>} */
  const held = new Map();
  for (const m of desk?.machines || []) for (const c of m.recent) if (!c.aside && (rowed.has(c.key) || stands(m, c))) held.set(c.key, c);
  const threads = threadsByLead(held);
  /** @param {string} key @returns {import("./now.js").ChatFacts | null} */
  const chats = (key) => {
    const c = held.get(key);
    if (!c) return null;
    const up = threadParent(c, (id) => held.has(id));
    return {
      title: c.title, project: c.project, when: c.when, unread: c.unread, ranOn: c.ranOn, threads: threads.get(key) || [],
      ...(up ? { threadOf: up, startedBy: String(c.threadOf), ofWords: threadOfWords(c, held) } : {}),
    };
  };
  /** @param {string} key @returns {DeskRow} */
  const made = (key) => {
    const c = /** @type {DeskChat} */ (held.get(key));
    return {
      ...stayRow(key, c.last?.at || 0, { runs: [], chats }),
      key,
      // Finished since you looked, though its machine's Done told more rows than are read: never behind a finished line.
      ...(c.unread && !seen(key) ? { stay: false } : {}),
      ...(c.last ? { fact: c.last.fact } : {}),
      ...(c.last?.failed ? { tone: /** @type {const} */ ("error"), icon: "circleAlert" } : {}),
      machine: c.machine,
      there: c.there,
    };
  };
  return /** @type {DeskGroups} */ (withThreads(g, { chats, made }));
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
 * its project's chats, which the bar draws under its lead; a team's on a chat's side (`aside`) in none, nor a chat of a
 * project archived there (`shelved`) but one `kept` keeps, nor one a stand-in here shows (`standIns`).
 * `moved` (`movedChats`): a copy another row stands for in none, and its threads under that row (their `threadOf` its
 * id); by project, a chat a row here wears in none, and the threads that stand under a row here apart in `led`; by
 * machine, that chat in its machine's project by its id here — but with `pinned`, where it is among `pinnedHere`.
 * @param {Desk | null} desk @param {ReadonlyMap<string, string>} ownKeys @param {ReadonlySet<string>} [hidden]
 * @param {{ merge?: boolean, inNow?: ReadonlySet<string>, kept?: DeskKept, standIns?: DeskStandIns, moved?: DeskMoved, pinnedHere?: ReadonlySet<string> }} [o]
 * @returns {{ pinned: DeskChat[], led: { lead: string, chat: DeskChat }[], joined: Map<string, DeskChat[]>, apart: { key: string, name: string, merge: string | null, machines: DeskMachine[], chats: DeskChat[] }[] }}
 */
export function deskProjects(desk, ownKeys, hidden = new Set(), { merge = true, inNow = new Set(), kept = noneKept, standIns = noneKept, moved = NONE_MOVED, pinnedHere = new Set() } = {}) {
  /** @type {Map<string, DeskChat[]>} */
  const joined = new Map();
  /** @type {{ lead: string, chat: DeskChat }[]} */
  const led = [];
  /** @type {Map<string, { key: string, name: string, merge: string | null, machines: DeskMachine[], chats: DeskChat[] }>} */
  const apart = new Map();
  const stands = standing(hidden, kept, standIns);
  /** The row that stands for a chat's undrawn copy, else the chat's own. @param {string | null} key */
  const under = (key) => (key && moved.leads.get(key)) || key;
  /** A chat as it stands here: under its lead's row, and by its id here where a row here wears it. @param {DeskChat} c @returns {DeskChat} */
  const placed = (c) =>
    !moved.leads.size
      ? c
      : { ...c, threadOf: under(c.threadOf), threadUnder: under(c.threadUnder), ...(moved.live.get(c.there.chain) === c ? { id: c.there.chain, pinned: pinnedHere.has(c.there.chain) } : {}) };
  const home = (desk?.machines || []).map((m) => ({
    m,
    chats: m.recent
      .filter((c) => !c.aside && (!c.shelved || kept(m.id, c.there.chain)) && !inNow.has(c.key) && stands(m, c) && !moved.gone(m.id, c.there.chain) && !(merge && moved.worn(m.id, c.there.chain)))
      .map(placed),
  }));
  const all = new Map(home.flatMap((x) => x.chats).map((c) => [c.id, c]));
  /** This computer's rows that stand for a copy there, by their ids. */
  const rowsHere = new Set([...moved.leads.values()].filter((id) => !id.startsWith("m:")));
  /** The row here a thread there stands under, over the threads between them; null for none. @param {DeskChat} c */
  const leadHere = (c) => {
    const holds = (/** @type {string} */ id) => rowsHere.has(id) || all.has(id);
    const seen = new Set([c.id]);
    let at = threadParent(c, holds);
    for (; at && !rowsHere.has(at) && !seen.has(at); at = threadParent(all.get(at), holds)) seen.add(at);
    return at && rowsHere.has(at) ? at : null;
  };
  const { pinned, apart: pins } = pinnedRows([...all.values()]);
  for (const { m, chats } of home) {
    for (const c of chats) {
      if (pins.has(c.id)) continue;
      const lead = rowsHere.size ? leadHere(c) : null;
      if (lead && merge) {
        led.push({ lead, chat: c });
        continue;
      }
      if (lead && pinnedHere.has(lead)) {
        pinned.push(c);
        continue;
      }
      const own = merge && c.merge ? ownKeys.get(c.merge) : undefined;
      if (own) {
        joined.set(own, [...(joined.get(own) || []), c]);
        continue;
      }
      const key = merge && c.merge ? `repo:${c.merge}` : `m:${m.id}/project:${c.projectId || c.project || "none"}`;
      const g = apart.get(key) || { key, name: c.project || "(no folder)", merge: c.merge, machines: [], chats: [] };
      if (!g.machines.some((x) => x.id === m.id)) g.machines.push(m);
      g.chats.push(c);
      apart.set(key, g);
    }
  }
  const newest = (/** @type {DeskChat} */ a, /** @type {DeskChat} */ b) => b.when - a.when;
  for (const list of joined.values()) list.sort(newest);
  const groups = [...apart.values()];
  for (const g of groups) g.chats.sort(newest);
  groups.sort((a, b) => (b.chats[0]?.when || 0) - (a.chats[0]?.when || 0));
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
const rowKey = (c) => [c.key, c.title, c.project, c.projectId, c.when, c.unread, c.pinned, c.merge, c.aside, c.shelved, c.from, c.threadOf, c.threadUnder, c.threadOfName, !!c.last?.failed, onKey(c.ranOn), c.away && [c.away.standing, c.away.to.id, c.away.at]];

/**
 * What this computer's rows wear of chats another machine has (`movedChats` `live`), in a word, "" for none: drawn again
 * where it moved, whatever the list is grouped by. @param {DeskMoved} moved @param {ReadonlySet<string>} inNow @param {ReadonlyMap<string, string>} marks
 */
export const wornKey = (moved, inNow, marks) =>
  moved.live.size ? JSON.stringify([...moved.live.values()].map((c) => [rowKey(c), c.machine.name, c.machine.color, c.machine.icon, c.machine.status, inNow.has(c.key), marks.get(c.key)])) : "";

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
