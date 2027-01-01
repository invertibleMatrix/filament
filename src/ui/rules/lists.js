// @ts-check
// Which list each chat of a person's machines stands in, and in what order: Pinned, a project's, or under another chat's
// row, joined by a repository's key where machines share one. One set of rules for every bar that lists them, the
// desktop's (harness/sidebar.js) and the phone apps' (mobile/). Which records are one chat is family.js's to say.
import { NO_KIN, NONE_MOVED, chatKey, followLeads, isTheirs, kinOf, ledByRow, mergeKey, movedChats, ofNone } from "./family.js";
import { pinnedRows, threadParent, threadsFinished, threadsNested } from "./threads.js";

/** @typedef {import("./family.js").Chat} Chat */
/** @typedef {import("./family.js").Machine} Machine */
/** @typedef {import("./family.js").Of} Of */
/** @template {Chat} C @typedef {import("./family.js").Desk<C>} Desk */
/** @template {Chat} C @typedef {import("./family.js").Moved<C>} Moved */
/** @template {Chat} C @typedef {import("./family.js").Kin<C>} Kin */
/** The machine a chat says it is on. @template {Chat} C @typedef {C["machine"]} On */
/** A project of the machines' with none here: its key, its name ("" for a chat in no folder), the machines that have it, each of its projects on them by its id there (a repository's checkouts on one machine are more than one), its chats, and when it was last worked in. @template {Chat} C @typedef {{ key: string, name: string, merge: string | null, machines: On<C>[], projects: { machine: On<C>, id: string }[], chats: C[], at: number }} Apart */
/** Where the machines' chats stand (`deskProjects`). @template {Chat} C @typedef {{ pinned: C[], led: { lead: string, chat: C }[], joined: Map<string, C[]>, apart: Apart<C>[] }} Placed */

/**
 * Which of a machine's chats stand in the bar: every one of a machine listed, those `kept` keeps of one left out, and none
 * a stand-in here shows. @param {ReadonlySet<string>} hidden @param {Of} kept @param {Of} standIns
 */
export const standing = (hidden, kept, standIns) => (/** @type {Machine} */ m, /** @type {Chat} */ c) =>
  !standIns(m.id, c.there.chain) && (!hidden.has(m.id) || kept(m.id, c.there.chain));

/**
 * Every other machine's chats beside this computer's projects (`ownKeys`: each project's id here by its repository's
 * `mergeKey`): those of a repository a project here has, by that project's id; the rest each in a group of its own —
 * one repository's on every machine as one, else one machine's project — newest first. `hidden`'s machines left out,
 * but for the chats `kept` keeps; `merge` false keeps each machine's projects apart (the list grouped by machine);
 * `inNow`: the rows Now shows, by key, which stand there alone (one chat, one place) — one Now does not show (folded,
 * past Done's newest three) stands here (the review of s1b). A chat pinned on its machine stands in none of them but in
 * `pinned`, its threads with it, newest first, as its own bar has it (threads.js `pinnedRows`). A thread stands with
 * its project's chats, which the bar draws under its lead; a project's group stands by its newest chat (`at`), and by
 * project while it has any, wherever they stand, as it does at home; a team's on a chat's side (`aside`) in none, nor a chat of a
 * project archived there (`shelved`) but one `kept` keeps, nor one a stand-in here shows (`standIns`).
 * `moved` (`movedChats`): a copy another row stands for in none, and its threads under that row (their `threadOf` its
 * id); by project, a chat a row here wears in none, and the threads that stand under a row here apart in `led`; by
 * machine, that chat in its machine's project by its id here — but with `pinned`, where it is among `pinnedHere`.
 * `kin` (`kinOf`): a thread under what its stand-in says; one of a thread a stand-in here shows, and one whose lead is
 * on a third machine, in `led`, under that row, by machine too.
 * @template {Chat} C
 * @param {Desk<C> | null} desk @param {ReadonlyMap<string, string>} ownKeys @param {ReadonlySet<string>} [hidden]
 * @param {{ merge?: boolean, inNow?: ReadonlySet<string>, kept?: Of, standIns?: Of, moved?: Moved<C>, pinnedHere?: ReadonlySet<string>, kin?: Kin<C> }} [o]
 * @returns {Placed<C>}
 */
export function deskProjects(desk, ownKeys, hidden = new Set(), { merge = true, inNow = new Set(), kept = ofNone, standIns = ofNone, moved = NONE_MOVED, pinnedHere = new Set(), kin = NO_KIN } = {}) {
  /** @type {Map<string, C[]>} */
  const joined = new Map();
  /** @type {{ lead: string, chat: C }[]} */
  const led = [];
  /** @type {Map<string, Apart<C>>} */
  const apart = new Map();
  /** The project here that has a chat's repository, by its id. @param {C} c */
  const ownOf = (c) => (merge && c.merge ? ownKeys.get(c.merge) : undefined);
  /** A chat's project's group here, where no project here has its repository. @param {On<C>} m @param {C} c */
  const groupOf = (m, c) => {
    const key = merge && c.merge ? `repo:${c.merge}` : `m:${m.id}/project:${c.projectId || c.project || "none"}`;
    const g = apart.get(key) || { key, name: c.project, merge: c.merge, machines: [], projects: [], chats: [], at: 0 };
    if (!g.machines.some((x) => x.id === m.id)) g.machines.push(m);
    if (c.projectId && c.projectId !== "none" && !g.projects.some((p) => p.machine.id === m.id && p.id === c.projectId)) g.projects.push({ machine: m, id: c.projectId });
    g.at = Math.max(g.at, c.when);
    apart.set(key, g);
    return g;
  };
  /** The groups whose chats stand in Now or under Pinned, which stand all the same. @type {Set<string>} */
  const stay = new Set();
  /** Whether neither a chat nor one it is under is among these, by their keys. @param {C} c @param {readonly ReadonlyMap<string, unknown>[]} among */
  const clearOf = (c, ...among) => {
    const seen = new Set();
    for (let /** @type {C | undefined} */ at = c; at && !seen.has(at.key); at = byKey.get(String(at.threadOf))) {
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
  /** A chat as it stands here: under its lead's row, and by its id here where a row here wears it. @param {C} c @returns {C} */
  const placed = (c) => {
    if (!moved.leads.size && kin === NO_KIN) return c;
    const by = kin.leads.get(c.key) || c;
    return { ...c, ...ledByRow(by, { moved, kin }), ...(moved.live.get(c.there.chain) === c ? { id: c.there.chain, pinned: pinnedHere.has(c.there.chain) } : {}) };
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
  /** The row here a thread there stands under, over the threads between them; null for none. @param {C} c */
  const leadHere = (c) => {
    const holds = (/** @type {string} */ id) => rowsHere.has(id) || all.has(id);
    const seen = new Set([c.id]);
    let at = threadParent(c, holds);
    for (; at && !rowsHere.has(at) && !seen.has(at); at = threadParent(all.get(at), holds)) seen.add(at);
    return at && rowsHere.has(at) ? at : null;
  };
  const parentOf = (/** @type {C | undefined} */ c) => threadParent(c, (id) => rowsHere.has(id) || all.has(id));
  /** Whether a chat there, or one it is under, stands under a chat of a third machine's: its list is that one's. @param {C} c */
  const follows = (c) => {
    const seen = new Set();
    let led = false;
    /** @type {C | undefined} */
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
  const newest = (/** @type {C} */ a, /** @type {C} */ b) => b.when - a.when;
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

/**
 * Whether a chat there stands in the bar at all, for `kinOf`: one of a project archived there does only as a thread's
 * stand-in, or while Now shows it (`inNow`, by key); a machine left out's (`hidden`) where `kept` keeps it; a copy
 * another row stands for in no case. @param {{ hidden: ReadonlySet<string>, inNow: ReadonlySet<string>, moved: Moved<any>, kept?: Of }} o
 */
export const recordStands = ({ hidden, inNow, moved, kept = ofNone }) => (/** @type {Machine} */ m, /** @type {Chat} */ c) =>
  ((!hidden.has(m.id) && (!c.shelved || !!c.runsOn || inNow.has(c.key))) || kept(m.id, c.there.chain)) && !moved.gone(m.id, c.there.chain);

/**
 * When each project here (`ownKeys`) was last worked in on the other machines, by its id: a project stands in the same
 * place on each of them. A record another row stands for says when its own machine last heard, not when the chat was used.
 * @template {Chat} C
 * @param {Desk<C> | null} desk @param {ReadonlyMap<string, string>} ownKeys @param {{ hidden: ReadonlySet<string>, moved: Moved<C>, kin: Kin<C> }} o
 * @returns {Map<string, number>}
 */
export function workedAt(desk, ownKeys, { hidden, moved, kin }) {
  /** @type {Map<string, number>} */
  const at = new Map();
  const twins = new Set(kin.twins.values());
  for (const m of desk?.machines || []) for (const c of hidden.has(m.id) ? [] : m.recent) {
    if ((kin.rows.has(c.key) && !twins.has(c)) || moved.gone(m.id, c.there.chain)) continue;
    const id = c.merge && !c.aside && !c.shelved ? ownKeys.get(c.merge) : undefined;
    if (id && c.when > (at.get(id) || 0)) at.set(id, c.when);
  }
  return at;
}

/**
 * The chats that follow another put in its list, whichever machine has either: a thread there of a chat here beside that
 * chat, and one here of a chat there, its threads with it, in that one's (`guests`). `placed`: where the other machines'
 * chats stand (`deskProjects`), its lists filled here; `each`: the same with each machine's projects its own, where the
 * bar lists them so. `pins`: this computer's chats that stand under Pinned; `projectOf`: the project of one of them.
 * @template {Chat} C
 * @template {{ id: string, threadOf?: string | null, threadUnder?: string | null }} S
 * @param {{ own: readonly S[], home: (s: S) => boolean, pins: ReadonlySet<string>, projectOf: (id: string) => string, placed: Placed<C> | null, each?: Placed<C> | null }} o
 *   `own`: this computer's chats, `home`: whether one stands in these lists, not in Now
 * @returns {{ joined: Map<string, (C | S)[]>, pinned: (C | S)[], guests: Map<string, S> }}  `joined`: what stands in each
 *   project here with its own; `pinned`: what stands under Pinned with this computer's own there
 */
export function joinLists({ own, home, pins, projectOf, placed, each = null }) {
  /** @type {Map<string, (C | S)[]>} */
  const joined = placed && !each ? placed.joined : new Map();
  /** @type {(C | S)[]} */
  const pinned = [];
  /** The list each chat stands in, by its id. @type {Map<string, (C | S)[]>} */
  const listOf = new Map();
  for (const chats of placed ? [placed.pinned, ...(each || placed).apart.map((g) => g.chats), ...joined.values()] : []) for (const c of chats) listOf.set(c.id, chats);
  /** The list of the others that stands with a chat of this computer's. @param {string} id */
  const beside = (id) => {
    if (pins.has(id)) return pinned;
    const project = projectOf(id);
    const list = joined.get(project) || [];
    joined.set(project, list);
    return list;
  };
  const mine = new Map(own.map((s) => [String(s.id), s]));
  const led = new Set((each || placed)?.led.map((x) => x.chat.id));
  const listedThere = (/** @type {string} */ id) => listOf.has(id) || led.has(id);
  /** The chat there a chat of this computer's stands under, over its own between them; "" for none. @param {S} s */
  const ledThere = (s) => {
    const seen = new Set();
    for (let /** @type {S | undefined} */ at = s; at && !seen.has(at) && !pins.has(String(at.id)); at = mine.get(String(at.threadOf))) {
      if (at.threadOf && isTheirs(String(at.threadOf))) return threadParent(at, listedThere) || "";
      seen.add(at);
    }
    return "";
  };
  const guests = new Map((placed ? own : []).filter((s) => home(s) && ledThere(s)).map((s) => [String(s.id), s]));
  /** @type {{ chat: C | S, lead: string }[]} */
  const follow = [
    ...(each ? [...(placed?.led || []).filter((x) => pins.has(x.lead)), ...each.led.filter((x) => !pins.has(x.lead))] : placed?.led || []),
    ...[...guests.values()].map((s) => ({ chat: s, lead: String(threadParent(s, (id) => listedThere(id) || mine.has(id))) })),
  ];
  for (const { lead } of follow) if (!isTheirs(lead) && !guests.has(lead) && !listOf.has(lead)) listOf.set(lead, beside(lead));
  // One whose lead stands in no list — chats that lead each other round — stands at home, and what follows it with it.
  for (let left = followLeads(follow, listOf), stray; (stray = left.find((x) => guests.has(String(x.chat.id)))); left = followLeads(left.filter((x) => x !== stray), listOf)) {
    const id = String(stray.chat.id);
    guests.delete(id);
    listOf.set(id, beside(id));
  }
  return { joined, pinned, guests };
}

/** The chats of the machines' that wait on you or work, by key (now.js `deskMarks`). @typedef {ReadonlyMap<string, "needs" | "works">} Marks */
/** A stand-in's state (app/remote-threads.js `StandInState`) that its row is marked by. @type {Readonly<Record<string, "needs" | "works">>} */
const STANDS = Object.freeze({ asks: "needs", works: "works" });
/**
 * How a chat there stands, as its row's mark says it: waiting on you or at work, its last run failed, or finished since
 * you looked; "" at rest. A stand-in, of a thread on a machine that is not among these, stands as it says the thread does.
 * @param {Chat} c @param {Marks} marks @returns {"needs" | "works" | "failed" | "unread" | ""}
 */
export const stateOf = (c, marks) => marks.get(c.key) || STANDS[c.runsOn?.state || ""] || (c.last?.failed ? "failed" : c.unread ? "unread" : "");
/** Whether a thread there finished and was seen, so it stands behind its lead's finished line; one with no turn yet does not. @param {Chat} c @param {Marks} marks */
export const isSettled = (c, marks) => !c.fresh && !stateOf(c, marks);

/**
 * Which records are one chat (family.js), for a bar with no machine of its own: `standIns`, those another row stands for.
 * @template {Chat} C
 * @param {Desk<C>} desk @param {{ hidden: ReadonlySet<string>, inNow: ReadonlySet<string> }} o
 */
export function joinedIn(desk, { hidden, inNow }) {
  const moved = movedChats(desk, [], hidden);
  const kin = kinOf(desk, [], recordStands({ hidden, inNow, moved }));
  /** @type {Of} */
  const standIns = (m, chain) => kin.rows.has(chatKey(m, chain));
  return { moved, kin, standIns };
}

/** A chat's row and its threads' under it, newest first; `finished`: a lead's threads finished and seen, behind its finished line. @template {Chat} C @typedef {{ chat: C, threads: Row<C>[], finished: Row<C>[] }} Row */

/**
 * The person's machines' chats as a bar with no machine of its own lists them, a phone's: the lists each machine's own
 * bar draws, without the word "here" in any. `inNow`: the chats its Now shows, by key, which stand there alone
 * (harness/lib/phone-bar.js `phoneNow`); `marks`: those that wait on you or work; `hidden`: the machines left out, by id; `byMachine`: each
 * machine's projects its own, else a repository's on every machine one; `inOne`: every project's chats in the one list `rows`, in no project.
 * What is asked of a row is done on `chat.machine`, by the id `chat.there` names: the record that stands for the chat
 * wherever it has gone — but where `chat.away` says it left, or `chat.runsOn` that it runs elsewhere, and no list here
 * tells the chat itself.
 * @template {Chat} C
 * @param {Desk<C>} desk @param {{ hidden?: ReadonlySet<string>, inNow?: ReadonlySet<string>, marks?: Marks, byMachine?: boolean, inOne?: boolean }} [o]
 * @returns {{ pinned: Row<C>[], projects: (Omit<Apart<C>, "chats"> & { rows: Row<C>[] })[], rows: Row<C>[] }}
 */
export function listed(desk, { hidden = new Set(), inNow = new Set(), marks = new Map(), byMachine = false, inOne = false } = {}) {
  const placed = deskProjects(desk, new Map(), hidden, { merge: !byMachine, inNow, ...joinedIn(desk, { hidden, inNow }) });
  joinLists({ own: [], home: () => false, pins: new Set(), projectOf: () => "", placed });
  /** @param {C[]} chats @returns {Row<C>[]} */
  const nested = (chats) => {
    const { top, under } = threadsNested([...chats].sort((a, b) => b.when - a.when));
    return top.map((chat) => {
      const done = threadsFinished(chat.id, under, (c) => isSettled(c, marks));
      /** @param {C} c @returns {Row<C>} */
      const row = (c) => ({ chat: c, threads: (done.under.get(c.id) || []).map(row), finished: [] });
      return { chat, threads: done.lines.map(row), finished: done.heads.map(row) };
    });
  };
  return {
    pinned: nested(placed.pinned), projects: inOne ? [] : placed.apart.map(({ chats, ...g }) => ({ ...g, rows: nested(chats) })),
    rows: inOne ? nested(placed.apart.flatMap((g) => g.chats)) : [],
  };
}
