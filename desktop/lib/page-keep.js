// @ts-check
// What the pages of one app keep in their browser's own storage, held by the app where a page's address does not hold it.
//
// The person's preferences (src/ui/harness/prefs.js `FOLLOWED`: the look, the sizes, the keys): one set for every page this
// app shows, this computer's and each other machine's, wherever one was changed. This computer's page keeps them, as it
// always has; the app hands them to each machine's page before its own scripts run, and tells every page of a change.
//
// What else a machine's page keeps — its panes, its folds, the model picked last — is its browser's, by address; and a
// machine has several, one a way it is reached by. Each page says what it holds as that moves, and one opened at another
// address than the last starts with it (machine-preload.cjs).
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { FOLLOWED } from "../../src/ui/harness/prefs.js";

/** The most one page keeps that is held, and the longest preference, in characters. */
export const KEEP_MAX = 2_000_000;
/** How long what the pages say is held before it is written: each says a move of its at once. */
export const WRITE_MS = 3_000;
const PREF_MAX = 50_000;

/** @param {unknown} v @returns {Record<string, any>} */
const record = (v) => (v && typeof v === "object" && !Array.isArray(v) ? /** @type {Record<string, any>} */ (v) : {});
/** Of what a page says, the preferences: each its raw text, or null for the default. @param {unknown} v @returns {Record<string, string | null>} */
const prefsOf = (v) => Object.fromEntries(FOLLOWED.filter((k) => Object.hasOwn(record(v), k)).map((k) => [k, record(v)[k]]).filter(([, raw]) => raw === null || (typeof raw === "string" && raw.length <= PREF_MAX)));

/** @param {{ file: string, log?: (line: string) => void, writeMs?: number }} o */
export function createPageKeep({ file, log = () => {}, writeMs = WRITE_MS }) {
  /** @type {{ person: Record<string, string | null> | null, machines: Record<string, { at: string, pairs: [string, string][] }> }} */
  let kept = { person: null, machines: {} };
  try {
    const v = record(JSON.parse(readFileSync(file, "utf8")));
    kept = { person: v.person ? prefsOf(v.person) : null, machines: record(v.machines) };
  } catch {}
  /** @type {NodeJS.Timeout | null} */
  let due = null;
  const flush = () => {
    if (!due) return;
    clearTimeout(due);
    due = null;
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(`${file}.tmp`, JSON.stringify(kept), { flush: true });
      renameSync(`${file}.tmp`, file);
    } catch (/** @type {any} */ e) {
      log(`what the pages keep could not be written: ${e?.message || e}`);
    }
  };
  const write = () => {
    due ??= setTimeout(flush, writeMs);
    due.unref?.();
  };
  /** Changed on another machine's page while This computer's was not there to hear it. @type {Record<string, string | null>} */
  let owed = {};
  return {
    /** What a machine's page opened at an address starts with: what it kept at the one before (null at the same one), and the person's preferences. @param {string} id @param {string} at */
    opened(id, at) {
      const had = kept.machines[id];
      return { pairs: had && had.at !== at && Array.isArray(had.pairs) ? had.pairs : null, prefs: kept.person ?? {} };
    },
    /** What a machine's page holds now. @param {string} id @param {string} at @param {unknown} pairs */
    holds(id, at, pairs) {
      if (!Array.isArray(pairs) || !pairs.every((p) => Array.isArray(p) && p.length === 2 && p.every((s) => typeof s === "string"))) return;
      const next = { at, pairs: /** @type {[string, string][]} */ (pairs) };
      const said = JSON.stringify(next);
      if (said.length > KEEP_MAX || said === JSON.stringify(kept.machines[id])) return;
      kept.machines[id] = next;
      write();
    },
    /**
     * This computer's page starts: its preferences are the person's, but for those changed elsewhere while it was gone, and
     * those it has not, its own address being a new one — one set is never unset.
     * @param {unknown} said @returns {Record<string, string | null>}  those, for it to wear
     */
    started(said) {
      const now = prefsOf(said);
      const back = { ...Object.fromEntries(Object.entries(kept.person ?? {}).filter(([k, raw]) => raw !== null && now[k] === null)), ...owed };
      owed = {};
      kept.person = { ...now, ...back };
      write();
      return back;
    },
    /** Preferences changed on a page. → those that moved, for the others to wear. @param {unknown} said @param {boolean} heard  whether This computer's page hears of it now @returns {Record<string, string | null>} */
    changed(said, heard) {
      const was = kept.person ?? {};
      const moved = Object.fromEntries(Object.entries(prefsOf(said)).filter(([k, raw]) => (was[k] ?? null) !== raw));
      if (!Object.keys(moved).length) return moved;
      kept.person = { ...was, ...moved };
      if (!heard) Object.assign(owed, moved);
      write();
      return moved;
    },
    /** What is not written yet, now: the app quits. */
    flush,
    /** A machine this app keeps no more. @param {readonly string[]} ids  those it does */
    only(ids) {
      const gone = Object.keys(kept.machines).filter((id) => !ids.includes(id));
      for (const id of gone) delete kept.machines[id];
      if (gone.length) write();
    },
  };
}
