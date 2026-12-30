// @ts-check
// What the last look at each other machine found, kept by the app over its own restart: one that is off as the app starts
// stands in the left bar with its chats as they last stood, greyed, and not as a machine that has none. A `Map` the
// desk's looks go through (desktop/main.js `deskLooks`), written to a file where one moved. A machine removed,
// disconnected, or whose Filament signed this window out leaves the file as it leaves the map.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** @typedef {Pick<import("./watch.js").Look, "rows" | "recent" | "projects" | "flags">} DeskLook */

/** How long a look that moved is held before it is written: a machine at work moves at every look. */
export const WRITE_MS = 30_000;

/** A look as the file holds it, or null for what is none; what its rows say is the page's to check (src/ui/harness/lib/desk.js `readDesk`). @param {any} v @returns {DeskLook | null} */
const lookOf = (v) => {
  const lists = [v?.rows?.needs, v?.rows?.works, v?.rows?.done, v?.recent, v?.flags];
  return lists.every(Array.isArray) ? { rows: { needs: v.rows.needs, works: v.rows.works, done: v.rows.done }, recent: v.recent, projects: Array.isArray(v.projects) ? v.projects : [], flags: v.flags } : null;
};

/** @param {{ file: string, log?: (line: string) => void, writeMs?: number }} o */
export function createDeskLooks({ file, log = () => {}, writeMs = WRITE_MS }) {
  /** @type {Map<string, DeskLook>} */
  const looks = new Map();
  try {
    for (const [id, v] of Object.entries(JSON.parse(readFileSync(file, "utf8")))) {
      const look = lookOf(v);
      if (look) looks.set(id, look);
    }
  } catch {}
  /** @type {NodeJS.Timeout | null} */
  let due = null;
  const said = () => JSON.stringify(Object.fromEntries(looks));
  let written = said();
  /** What is not written yet, now: the app quits. */
  const flush = () => {
    if (!due) return;
    clearTimeout(due);
    due = null;
    const now = said();
    if (now === written) return;
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(`${file}.tmp`, now, { flush: true });
      renameSync(`${file}.tmp`, file);
      written = now;
    } catch (/** @type {any} */ e) {
      log(`the machines' chats could not be written: ${e?.message || e}`);
    }
  };
  const write = () => {
    due ??= setTimeout(flush, writeMs);
    due.unref?.();
  };
  return {
    /** @param {string} id */
    get: (id) => looks.get(id),
    /** @param {string} id @param {DeskLook} look */
    set(id, look) {
      looks.set(id, look);
      write();
    },
    /** The machines whose look is kept: none but those `on` says yes to. @param {(id: string) => boolean} on */
    only(on) {
      const gone = [...looks.keys()].filter((id) => !on(id));
      for (const id of gone) looks.delete(id);
      if (gone.length) write();
    },
    flush,
  };
}
