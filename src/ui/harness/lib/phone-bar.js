// @ts-check
// The left bar of one who sits at none of the machines: a phone, which hears each of them alike (mobile/). Its Now and
// its lists are those each machine's own bar draws (now-list.js, sidebar.js), by the same rules, with no chat that is
// "here" (test/ui-rules.test.js holds them to it). Facts in, lists out: the clock is the caller's, and what it keeps
// from one look to the next (`places`) it hands back.
import { mergeKey, momentOf, ofNone } from "../../rules/family.js";
import { joinedIn, listed } from "../../rules/lists.js";
import { deskGroups, deskMarks } from "../../rules/now.js";
import { deskLed, deskRowsIn } from "./desk.js";
import { withThreads } from "./now.js";
import { placedRows, settlePlaces, wantedIn } from "./now-place.js";

/** @typedef {import("./desk.js").Desk} Desk */
/** @typedef {import("./desk.js").DeskChat} DeskChat */
/** @typedef {import("./desk.js").DeskRow} DeskRow */
/** @typedef {import("./now-place.js").Places} Places */
/** @typedef {{ needs: DeskRow[], works: DeskRow[], done: DeskRow[] }} Rows */

/** Where the chats stood before the first look. @type {Readonly<Places>} */
export const NO_PLACES = Object.freeze({ placed: new Map(), withLead: new Map() });

/**
 * Now as it is drawn: `rows`, a lead's threads in its row (now.js `withThreads`), Done's those that stand here;
 * `needs`, `works`, `done`: how many groups wait for you, work and are done, drawn or folded; `earlier`: how many done ones stand at home,
 * past the newest three; `shown`: the chats that stand here, by key, and so in no other list; `marks`: how each chat that
 * waits or works stands; `finished`: every chat done, drawn or not, which Clear marks seen; `apart`: each row by itself, a
 * lead's threads too, on every machine, one left out here among them, for a list that is not grouped (a phone's Inbox);
 * `places`, and `again`: when to look again though nothing moved, null for never.
 * @param {Desk} desk
 * @param {{ hidden?: ReadonlySet<string>, open: boolean, earlier: boolean, opened: string | null, places: Places, now: number }} o
 *   `open`: Now is not folded; `earlier`: Earlier was pressed; `opened`: the chat last opened, by key, which stays till
 *   it is left for another
 */
export function phoneNow(desk, { hidden = new Set(), open, earlier, opened, places, now }) {
  const all = deskGroups(desk);
  const { moved, kin, standIns } = joinedIn(desk, { hidden, inNow: new Set([...all.needs, ...all.works, ...all.done].map((r) => r.chain)) });
  const theirs = deskGroups(desk, hidden, ofNone, moved.gone);
  const led = deskLed(theirs, desk, hidden, ofNone, (m, chain) => standIns(m, chain) || moved.gone(m, chain), { kin });
  const { chats } = led;
  const made = /** @type {(chain: string) => DeskRow} */ (led.made);
  const grouped = withThreads({ needs: led.needs, works: led.works, done: led.done }, { chats, made });
  const alone = deskGroups(desk, new Set(), ofNone, (m, chain) => standIns(m, chain) || moved.gone(m, chain));
  /** Whose thread it is, said on its row. @param {DeskRow} r */
  const byline = (r) => ({ ...r, ofWords: led.led(kin.rows.get(r.chain) ?? r.chain)?.ofWords ?? "" });
  const s = settlePlaces(places, { wanted: wantedIn(grouped, earlier), chats, holds: () => true, gone: (c) => !chats(c), opened, home: null, open, until: 0, now });
  const rows = placedRows(grouped, {
    placed: s.placed, chats, made,
    here: (r) => open && (!!r.thread || s.placed.has(r.chain)),
    stayOf: (chain, since) => ({ ...made(chain), ...(since > 0 ? { at: since } : {}) }),
  });
  return {
    rows: /** @type {Rows} */ (rows),
    needs: grouped.needs.length,
    works: grouped.works.length,
    done: grouped.done.length,
    earlier: open && !earlier ? grouped.done.filter((r) => !r.thread && !s.placed.has(r.chain)).length : 0,
    shown: new Set([...s.placed.keys(), ...s.withLead.keys()]),
    marks: deskMarks(theirs),
    finished: deskRowsIn(/** @type {DeskRow[]} */ (grouped.done)).filter((r) => !r.stay),
    apart: { needs: alone.needs.map(byline), works: alone.works.map(byline), done: alone.done.map(byline) },
    places: { placed: s.placed, withLead: s.withLead },
    again: s.again,
  };
}

/** A project as its machine's feed tells it (feed-rows.js). @typedef {{ project: string, name: string, seen: number, remoteKey: string | null, archived?: boolean, outside?: boolean }} ProjectSaid */
/** A project of a machine's, by that one's id. @param {string} machine @param {string} project */
export const projectKey = (machine, project) => `m:${machine}/project:${project}`;
/** The project a machine's stands in here: one of all that have its repository, where they are not listed by machine. @param {string} machine @param {string} project @param {string | null} merge @param {boolean} [byMachine] */
export const listKey = (machine, project, merge, byMachine = false) => (merge && !byMachine ? `repo:${merge}` : projectKey(machine, project));
/**
 * The lists under Now (rules/lists.js `listed`), with each project that has no chat among those told, by when it was
 * last used: a machine's own bar has every project its person named.
 * @param {Desk} desk @param {ReadonlyMap<string, readonly ProjectSaid[]>} projects  each machine's, by its id
 * @param {{ hidden?: ReadonlySet<string>, inNow: ReadonlySet<string>, marks: import("../../rules/lists.js").Marks, byMachine?: boolean, inOne?: boolean, spaces?: ReadonlySet<string>, at?: (c: DeskChat) => number }} o
 *   `inOne`: every chat in the one list `rows`, a Space's too, and no project; `spaces`: the projects (`projectKey`) that are a Space
 *   of the person's own, which stand under Spaces alone; `at`: the moment the lists are sorted by, a chat's newest where none is given
 */
export function phoneLists(desk, projects, { hidden = new Set(), inNow, marks, byMachine = false, inOne = false, spaces = new Set(), at }) {
  const { pinned, projects: used, rows } = listed(desk, { hidden, inNow, marks, byMachine, inOne });
  const keyOf = (/** @type {string} */ machine, /** @type {string} */ project, /** @type {string | null} */ merge) => listKey(machine, project, merge, byMachine);
  if (at) {
    for (const list of [rows, ...used.map((g) => g.rows)]) list.sort((a, b) => at(b.chat) - at(a.chat));
    // By every chat of its, a thread's too and one Now shows: a project moves for no chat that goes to work.
    /** @type {Map<string, number>} */
    const newest = new Map();
    for (const m of desk.machines)
      for (const c of hidden.has(m.id) ? [] : m.recent) {
        const key = keyOf(m.id, c.projectId, c.merge);
        if (!c.shelved) newest.set(key, Math.max(at(c), newest.get(key) ?? 0));
      }
    for (const g of used) g.at = newest.get(g.key) ?? g.at;
  }
  if (inOne) return { pinned, projects: [], rows };
  const spaced = (/** @type {DeskChat} */ c) => spaces.has(projectKey(c.machine.id, c.projectId));
  const lifted = new Set(desk.machines.flatMap((m) => m.recent.filter(spaced).map((c) => keyOf(m.id, c.projectId, c.merge))));
  const groups = new Map(used.map((g) => ({ ...g, rows: g.rows.filter(({ chat }) => !spaced(chat)) })).filter((g) => g.rows.length || !lifted.has(g.key)).map((g) => [g.key, g]));
  for (const m of desk.machines) {
    if (hidden.has(m.id)) continue;
    for (const p of projects.get(m.id) || []) {
      if (p.archived || p.project === "none" || spaces.has(projectKey(m.id, p.project))) continue;
      const merge = mergeKey(p.remoteKey);
      const key = keyOf(m.id, p.project, merge);
      const g = groups.get(key) || { key, name: p.name, merge, machines: [m], projects: [{ machine: m, id: p.project }], at: momentOf(p.seen), rows: [] };
      // Its chats name its folder.
      if (p.outside) g.name = "No Project";
      if (!g.rows.length && !(at && used.some((u) => u.key === key))) g.at = Math.max(g.at, momentOf(p.seen));
      groups.set(key, g);
    }
  }
  return { pinned, projects: [...groups.values()].sort((a, b) => b.at - a.at), rows };
}
