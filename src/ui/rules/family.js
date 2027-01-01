// @ts-check
// Which records of a person's machines are one chat, and which chat a thread stands under: one set of rules for every bar
// that lists them (12-25), the desktop's (harness/lib/desk.js) and the phone apps' (mobile/), so a family of chats stands
// the same on each. A machine keeps a copy of a chat that moved on, and a stand-in for a thread it started on another;
// each chat has one row all the same. A chat of another machine's is known by its key, `m:<machine>/chat:<its id there>`;
// this computer's own by its id. A bar with no machine of its own, a phone's, has none of the second.
import { threadsByLead } from "./threads.js";

/** A machine, as these rules read it. @typedef {{ id: string, status: string }} Machine */
/** Where a chat is now that its machine holds a copy of: on its way to `to` (`held`), or that machine's since `at` (`given`). @typedef {{ standing: "held" | "given", to: { id: string }, at: number }} Away */
/** A thread's chat, on the machine it runs on, and how it stands there, as its stand-in says them. @typedef {{ machine: { id: string }, chat: string, state?: string }} RunsOn */
/** The machine and its chat that started a chat as a thread. @typedef {{ machine: string, chat: string }} LeadThere */
/** What a thread stands under, as a record of it says: its starter, the nearest above it while that one is archived, and that one's name then. @typedef {{ threadOf: string | null, threadUnder: string | null, threadOfName: string }} LedBy */
/**
 * A chat another machine tells of, as these rules read it (harness/lib/desk.js `DeskChat` says each field whole): `id`
 * its key again, by which a list's chats are nested (threads.js).
 * @typedef {LedBy & { id: string, key: string, title: string, when: number, unread: boolean, pinned: boolean, fresh: boolean, last: { failed: boolean } | null, aside: boolean, shelved: boolean, merge: string | null, project: string, projectId: string,
 *   away: Away | null, runsOn: RunsOn | null, leadThere: LeadThere | null, machine: Machine, there: { chain: string } }} Chat
 */
/** This computer and the others, with their chats. `here.machine`: its id as the others know it, "" for none. @template {Chat} [C=Chat] @typedef {{ here: { machine: string }, machines: readonly (Machine & { recent: readonly C[] })[] }} Desk */
/** Whether something holds of a machine's chat, by that machine's id and the chat's there. @typedef {(machine: string, chain: string) => boolean} Of */

/** Of no chat. @type {Of} */
export const ofNone = () => false;

/**
 * An id as kept: what a machine's or a chat's id is made of, a letter or a digit first — one of dots alone would be a
 * step up a path it goes into —, else "". @param {unknown} v
 */
export const idOf = (v) => (typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,99}$/.test(v) ? v : "");
/** A moment (ms) a Date holds, else 0: one past it threw where a row's age is written (the review of s1b). @param {unknown} v */
export const momentOf = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 && Number(v) <= 8.64e15 ? Number(v) : 0);
/** A machine's id as every one of them writes it: in lower case. @param {unknown} v */
export const machineIdOf = (v) => idOf(v).toLowerCase();
/** The key a machine's chat has everywhere else, by the machine's id. @param {string} machine @param {string} chain */
export const chatKey = (machine, chain) => `m:${machine}/chat:${chain}`;
/** The same, by that machine's id as a record says it. @param {unknown} machine @param {unknown} chat */
export const thereKey = (machine, chat) => chatKey(machineIdOf(machine), String(chat));
/** Whether a chat's id is one of another machine's: its key. @param {string} id */
export const isTheirs = (id) => id.startsWith("m:");

/** Where a chat is now, read of its record; null for one its machine has, and for words these rules do not know. @param {any} a @returns {Away | null} */
export function awayOf(a) {
  const id = machineIdOf(a?.to?.id);
  return id && (a.standing === "held" || a.standing === "given") ? { standing: a.standing, to: { id }, at: momentOf(a.at) } : null;
}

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

/**
 * A chat that moved between machines, whose every machine keeps a copy of it, as one row (`movedChats`): `live`, by a
 * chat's id, the copy elsewhere that this computer's row of it wears; `worn`, whether a chat there is one of those;
 * `kin`, whether it is one or a thread under one, which stand here though their machine is left out; `gone`, whether it is an older copy another row stands for; `leads`, by an undrawn copy's key, the id of the row that
 * stands for it — this computer's chat's, else the live copy's key —, under which its threads stand.
 * @template {Chat} [C=Chat]
 * @typedef {{ live: ReadonlyMap<string, C>, worn: Of, kin: Of, gone: Of, leads: ReadonlyMap<string, string> }} Moved
 */
/** Where no chat moved. @type {Moved<any>} */
export const NONE_MOVED = Object.freeze({ live: new Map(), worn: ofNone, kin: ofNone, gone: ofNone, leads: new Map() });
/**
 * How near a copy of a chat is to the chat itself, the first number first: the machine that has it says no `away`; one
 * it is on its way from has it still; of those it left, the last it left knows best.
 * @param {Away | null} away @returns {[number, number]}
 */
const nearOf = (away) => (!away ? [2, 0] : [away.standing === "held" ? 1 : 0, away.at]);
/** @param {Away | null} a @param {Away | null} b */
const nearer = (a, b) => nearOf(a)[0] - nearOf(b)[0] || nearOf(a)[1] - nearOf(b)[1];

/**
 * The chats this computer and the others hold copies of, joined by the chat's id, which a move keeps: a chat has one row
 * wherever it runs. This computer's own row stands and wears the copy nearest the chat; with none here, that copy's row
 * stands alone. A copy goes undrawn only where another row is drawn for it: a machine whose list is late or left out
 * (`hidden`, but for the chats `kept` keeps) takes none away. Two machines that both say a chat is theirs keep a row each,
 * but for one that does not answer now: its word is old, and the other's, or this computer's own, is the chat.
 * @template {Chat} C
 * @param {Desk<C> | null} desk @param {readonly { id: string, away?: any }[]} own  this computer's chats, as its bar draws them
 * @param {ReadonlySet<string>} [hidden] @param {Of} [kept] @returns {Moved<C>}
 */
export function movedChats(desk, own, hidden = new Set(), kept = ofNone) {
  const here = new Map(own.map((s) => [String(s.id), awayOf(s.away)]));
  /** @type {Set<string>} */
  const went = new Set([...here].filter(([, away]) => away).map(([id]) => id));
  const answers = (/** @type {C} */ c) => Number(c.machine.status === "online");
  for (const m of desk?.machines || []) for (const c of m.recent) if (!c.aside && (c.away || (!answers(c) && here.has(c.there.chain)))) went.add(c.there.chain);
  if (!went.size) return NONE_MOVED;
  /** @type {Map<string, C[]>} */
  const there = new Map();
  for (const m of desk?.machines || []) for (const c of m.recent) if (went.has(c.there.chain) && !c.aside) there.set(c.there.chain, [...(there.get(c.there.chain) || []), c]);
  /** Whether a copy is an older one than that a row stands for. @param {C} c @param {C} near */
  const older = (c, near) => c !== near && (nearer(c.away, near.away) < 0 || (nearer(c.away, near.away) === 0 && answers(c) < answers(near)));
  /** @type {Map<string, C>} */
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
  /** @param {ReadonlySet<string>} keys @returns {Of} */
  const among = (keys) => (machine, chain) => keys.has(chatKey(machine, chain));
  return { live, worn: among(worn), kin: among(kin), gone: among(gone), leads };
}

/**
 * A thread that runs on another machine than its lead has two records: its chat, on the machine it runs on, and a
 * stand-in its lead's machine keeps beside the lead. One row is drawn of the two, so a family of chats stands the same
 * on each machine (the owner's of 12-25). `rows`: by an undrawn record's id, the id of the row that stands for it;
 * `leads`: by a chat's id, what it stands under where its stand-in alone says it; `twins`: by a stand-in here, its chat
 * there, whose name, age and marks it wears. Ids are a chat's own here and a desk chat's key.
 * @template {Chat} [C=Chat]
 * @typedef {{ rows: ReadonlyMap<string, string>, leads: ReadonlyMap<string, LedBy>, twins: ReadonlyMap<string, C> }} Kin
 */
/** Where no thread runs apart from its lead. @type {Kin<any>} */
export const NO_KIN = Object.freeze({ rows: new Map(), leads: new Map(), twins: new Map() });

/**
 * Whether a chat says itself that a machine's chat started it: 2 where it names that machine, 1 where, the lead moved
 * since, that chat alone. @param {LeadThere | null | undefined} by @param {{ key: string, machine: { id: string }, threadOf?: string | null }} c  the record that machine keeps
 */
const says = (by, c) => (!by ? 0 : by.machine === c.machine.id ? 2 : chatKey(c.machine.id, by.chat) === c.threadOf ? 1 : 0);
/**
 * The record a thread's lead's machine keeps of it, among these chats; null where none of them is.
 * @template {{ key: string, machine: { id: string }, threadOf?: string | null, runsOn?: { machine: { id: string }, chat: string } | null }} C
 * @param {{ key: string, leadThere?: LeadThere | null }} chat @param {readonly C[]} among @returns {C | null}
 */
export const recordAmong = (chat, among) => among.find((c) => c.runsOn && c.key !== chat.key && chatKey(c.runsOn.machine.id, c.runsOn.chat) === chat.key && says(chat.leadThere, c)) || null;

/**
 * The threads that run apart from their leads, joined (`Kin`). A stand-in here stands for its chat there. A stand-in
 * there stands aside for its chat, here or on a third machine, where that one is listed and says it was started from
 * there: a machine's word alone moves none of another's chats.
 * @template {Chat} C
 * @param {Desk<C> | null} desk @param {readonly any[]} own  this computer's chats, as its list says them
 * @param {(m: Machine, c: C) => boolean} stands  whether a chat there stands in the bar at all @returns {Kin<C>}
 */
export function kinOf(desk, own, stands) {
  if (!desk) return NO_KIN;
  const here = desk.here.machine;
  /** @type {Map<string, C>} */
  const there = new Map();
  for (const m of desk.machines) for (const c of m.recent) if (!c.aside && stands(m, c)) there.set(c.key, c);
  /** @type {Map<string, any>} */
  const mine = new Map(own.map((s) => [String(s.id), s]));
  /** @type {Map<string, string>} */
  const rows = new Map();
  /** @type {Map<string, LedBy>} */
  const leads = new Map();
  /** @type {Map<string, C>} */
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
  /** How well the stand-in a chat stands by is borne out: of two machines that keep one, that of the lead as it says it. @type {Map<string, number>} */
  const borne = new Map();
  /** A chat led as its stand-in there says. @param {string} id @param {C} c @param {number} how */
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

/** The row that stands for a chat's record or copy that has none, else its own. @param {string | null | undefined} id @param {{ moved: Moved<any>, kin: Kin<any> }} joined */
export function rowFor(id, { moved, kin }) {
  const at = (id && kin.rows.get(id)) || id || null;
  return (at && moved.leads.get(at)) || at;
}
/** What a record says it stands under, by the rows that are drawn. @param {LedBy} by @param {{ moved: Moved<any>, kin: Kin<any> }} joined @returns {LedBy} */
export const ledByRow = (by, joined) => ({ threadOf: rowFor(by.threadOf, joined), threadUnder: rowFor(by.threadUnder, joined), threadOfName: by.threadOfName });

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
