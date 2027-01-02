// @ts-check
// Notifications while nobody is at the computer (the owner's of 01-02): Windows keeps each one a locked screen could not
// show and plays them one by one on return, so none is given to it then. What came is held here, and told once as one
// note when somebody is back — without what was settled meanwhile, on a phone or another machine. Plain Node (NA-D13);
// main.js asks it at each tick of the watch.
import { cut, tickNote } from "./notes.js";

/** Nobody touched the computer this long: what comes is held, as it is behind a locked screen. */
export const AWAY_S = 5 * 60;
/** The title of what came meanwhile, several things in one. */
const BACK = "While you were away";

/** Whether nobody is at the computer, by what the system says of it (Electron's `getSystemIdleState`). @param {string} state */
export const isAway = (state) => state === "locked" || state === "idle";

/**
 * @typedef {import("./notes.js").TickPart} TickPart @typedef {import("./notes.js").Note} Note
 * @typedef {NonNullable<ReturnType<typeof tickNote>>} Tick
 * @typedef {{ rows: { needs: readonly any[], works: readonly any[], done: readonly any[] }, flags: readonly string[] }} Stands  how a machine's chats stand now, by its look (watch.js `Look`)
 */

export function createHeld() {
  /** What the looks brought, a machine's in one part. @type {Map<string, TickPart>} */
  const parts = new Map();
  /** The app's other notes, one of a title. @type {Map<string, Note>} */
  const notes = new Map();
  /** Whether any of it waited for somebody to be back. */
  let waited = false;

  /** A machine's part with more of it: a chat is told as it stood last. @param {TickPart} was @param {TickPart} now @returns {TickPart} */
  const more = (was, now) => {
    const newest = (/** @type {readonly any[]} */ a, /** @type {readonly any[]} */ b) => [...a.filter((x) => !b.some((y) => y.chain === x.chain)), ...b];
    /** @type {Map<string, number>} */
    const space = new Map();
    for (const { project, count } of [...was.space, ...now.space]) space.set(project, (space.get(project) || 0) + count);
    return { ...now, needs: newest(was.needs, now.needs), ended: newest(was.ended, now.ended), space: [...space].map(([project, count]) => ({ project, count })) };
  };
  /** What of a part still holds: a chat that waits on you no more, works again or was read since is not told. @param {TickPart} p @param {Stands | undefined} is */
  const standing = (p, is) => {
    if (!is) return p;
    const at = (/** @type {readonly any[]} */ rows, /** @type {any} */ r) => rows.some((x) => x.chain === r.chain);
    const reads = is.flags.includes("marks-unread");
    return { ...p, needs: p.needs.filter((r) => at(is.rows.needs, r)), ended: p.ended.filter((r) => !at(is.rows.needs, r) && !at(is.rows.works, r) && (!reads || at(is.rows.done, r))) };
  };

  return {
    /** What a tick's looks brought, held. @param {readonly TickPart[]} found */
    add(found) {
      for (const p of found) if (p.needs.length || p.ended.length || p.space.length) parts.set(p.machine, parts.has(p.machine) ? more(/** @type {TickPart} */ (parts.get(p.machine)), p) : p);
      if (parts.size) waited = true;
    },
    /** Another note of the app's, held. @param {Note} note */
    keep(note) {
      notes.delete(note.title);
      notes.set(note.title, note);
      waited = true;
    },
    waits: () => waited,
    /**
     * Somebody is there: what this tick brought, and all that waited, as one note; held no more. Null where there is
     * nothing to tell. @param {readonly TickPart[]} found
     * @param {ReadonlyMap<string, Stands>} stands  by machine, where its look landed
     * @param {import("./notes.js").Showing | null} showing @param {string} here  this computer's id, whose the app's own notes are
     * @returns {Tick | null}
     */
    take(found, stands, showing, here) {
      const was = waited;
      for (const [machine, p] of parts) parts.set(machine, standing(p, stands.get(machine)));
      this.add(found);
      const all = [...parts.values()];
      const others = [...notes.values()];
      parts.clear();
      notes.clear();
      waited = false;
      const tick = tickNote(all, showing, was ? BACK : "");
      if (!others.length) return tick;
      const own = { machine: here, chat: null, home: false };
      if (!tick) return { ...own, note: others.length === 1 ? others[0] : { title: BACK, text: cut(`${others.map((n) => n.title).join(", ")}.`), tone: others.some((n) => n.tone === "warning") ? "warning" : "info" } };
      const also = `Also: ${others.map((n) => n.title).join(", ")}.`;
      const one = tick.chat || tick.home;
      return { ...tick, note: { title: BACK, text: cut(`${one ? `${tick.note.title}: ${tick.note.text}` : tick.note.text} ${also}`), tone: tick.note.tone } };
    },
  };
}
