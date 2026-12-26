// @ts-check
// When each setting, saved agent and skill of the person's was last changed, and where: what two of their machines
// compare to find whose word is the newer (app/same-sync.js). A word is a hash of the thing, a clock (`c`), and the
// machine that said it (`m`); the greater clock stands, the machine's mark breaking a tie, so every machine comes to the
// same answer in whatever order it hears the others. A clock is past every clock the thing had, so one of a machine
// whose time is wrong is still followed by the next change.
//
// What stood before two machines met has no newer word: where both have a thing and it differs, neither is written over
// (`differs`), and the person picks. Any change made since is a word of its own. The ledger begins as a machine first
// meets another, and is let go when it has none: a person with one machine keeps none.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createHash } from "node:crypto";
import { replaceFileSync } from "../files/replace-file.js";
import { tryRemoveFileSync } from "../files/remove-tree.js";

/**
 * `h`: the hash of the thing, "" for one deleted or put back; `met`: two machines had it alike once; `as`: its hash as
 * this machine reads it, where that is another (an older or newer Filament's checks): not a change made here.
 * @typedef {{ h: string, c: number, m: string, met?: true, as?: string }} Word
 */

/** The most things one machine is heard about. */
export const THINGS_MOST = 20_000;

/** A value's words with its keys in order: alike on both machines, whatever order each wrote them in. @param {any} v @returns {string} */
const ordered = (v) =>
  Array.isArray(v) ? `[${v.map((x) => ordered(x ?? null)).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${ordered(v[k])}`).join(",")}}`
  : JSON.stringify(v ?? null);
/** @param {unknown} v */
export const hashOf = (v) => createHash("sha256").update(ordered(v)).digest("hex").slice(0, 32);

/** Whether one word is later than the other. @param {Word} a @param {Word} b */
const later = (a, b) => a.c > b.c || (a.c === b.c && a.m > b.m);
/** A word as another machine sent it; null for anything else. @param {any} w @returns {Word | null} */
export const wordOf = (w) =>
  typeof w?.h === "string" && /^[0-9a-f]{0,32}$/.test(w.h) && Number.isSafeInteger(w.c) && w.c >= 0 && typeof w.m === "string" && w.m.length <= 200
    ? { h: w.h, c: w.c, m: w.m, ...(w.met === true ? { met: true } : {}) }
    : null;

/**
 * @param {{ file: string, me: () => string, now?: () => number, log?: (level: string, msg: string) => void }} o
 *   `me`: this machine's mark
 */
export function createSameLedger({ file, me, now = Date.now, log = () => {} }) {
  /** @type {Record<string, Word>} */
  let words = {};
  /** When each of the others was first met. @type {Record<string, number>} */
  let met = {};
  /** What is kept beside them for whoever reads the things (skills' hashes). @type {Record<string, any>} */
  let kept = {};
  try {
    const doc = JSON.parse(readFileSync(file, "utf8"));
    if (doc?.version === 1) {
      for (const [k, w] of Object.entries(doc.words ?? {})) {
        const x = wordOf(w);
        if (x) words[k] = typeof (/** @type {any} */ (w).as) === "string" ? { ...x, as: /** @type {any} */ (w).as } : x;
      }
      met = Object.fromEntries(Object.entries(doc.met ?? {}).filter(([, at]) => Number.isSafeInteger(at)));
      kept = doc.kept && typeof doc.kept === "object" ? doc.kept : {};
    }
  } catch (/** @type {any} */ e) {
    if (e?.code !== "ENOENT") log("warn", `the same on your machines: what was agreed could not be read (${e?.message || e}): what differs is asked about again`);
  }
  /** Those deleted here by the person since the last look: a thing that is only not there is not one. @type {Set<string>} */
  const deleted = new Set();
  let head = "";

  const save = () => {
    head = "";
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify({ version: 1, met, words, kept }), { flush: true });
      replaceFileSync(tmp, file);
    } catch (e) {
      tryRemoveFileSync(tmp);
      throw e;
    }
  };
  /** A change made here to a thing. @param {string} key @param {string} h @returns {Word} */
  const changed = (key, h) => ({ h, c: Math.max(now(), (words[key]?.c ?? 0) + 1), m: me(), met: true });

  return {
    /** Whether this machine has met another. */
    begun: () => Object.keys(met).length > 0,
    words: () => words,
    /** Kept beside the words, saved with them. @param {string} name @param {any} [to] */
    kept(name, to) {
      if (to !== undefined) kept[name] = to;
      return kept[name];
    },
    /** What the words come to: the same on two machines that agree in everything they say. */
    head() {
      if (!head) head = hashOf(Object.entries(words).map(([k, w]) => [k, w.h, w.c, w.m, !!w.met]).sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)));
      return head;
    },
    /** A thing was deleted here by the person. @param {string} key */
    deleted: (key) => void deleted.add(key),
    /**
     * The things as they stand here now: what was changed since is this machine's word. One that is gone counts as
     * deleted where the person did it, or where `emptied` says its absence is a choice (a setting put back); else — its
     * file lost, a folder brought back from a backup — it is forgotten, and heard again from the others.
     * @param {Map<string, string>} things  each one's hash @param {{ emptied: (key: string) => boolean, of: (key: string) => boolean }} o  `of`: those looked at
     * @returns {boolean} whether this machine says something new
     */
    see(things, { emptied, of }) {
      let moved = false;
      const first = !Object.keys(met).length;
      for (const [key, h] of things) {
        const w = words[key];
        if (w && (w.as ?? w.h) === h) continue;
        words[key] = !w && first ? { h, c: 0, m: me() } : changed(key, h);
        moved = true;
      }
      for (const [key, w] of Object.entries(words)) {
        if (!w.h || things.has(key) || !of(key)) continue;
        if (deleted.has(key) || emptied(key)) words[key] = changed(key, "");
        else delete words[key];
        moved = true;
      }
      for (const key of [...deleted]) if (of(key)) deleted.delete(key);
      if (moved) save();
      return moved;
    },
    /** Another machine is met. @param {string} mark */
    meet(mark) {
      if (met[mark] !== undefined) return;
      met[mark] = now();
      save();
    },
    /** Those not the person's any more. @param {(mark: string) => boolean} is */
    keepOnly(is) {
      const gone = Object.keys(met).filter((mark) => !is(mark));
      if (!gone.length) return;
      for (const mark of gone) delete met[mark];
      if (!Object.keys(met).length) [words, kept] = [{}, {}];
      save();
    },
    /** This machine keeps its own from now on: what it agreed on is let go. */
    end() {
      [words, met, kept, head] = [{}, {}, {}, ""];
      tryRemoveFileSync(file);
    },
    /**
     * What another machine's word on a thing comes to here: `take` it, `same` already, `mine` stands, or it `differs`
     * from before the two met.
     * @param {string} mark @param {string} key @param {Word} theirs @returns {"take" | "same" | "mine" | "differs"}
     */
    weigh(mark, key, theirs) {
      const mine = words[key], first = met[mark] ?? now();
      if (!mine) return theirs.h ? "take" : "same";
      if (mine.h === theirs.h) return "same";
      if (theirs.c > first || (mine.met && theirs.met)) return later(theirs, mine) ? "take" : "mine";
      if (mine.c > first) return "mine";
      // Deleted or never there on one side, before they met: the one that has it is heard.
      return !theirs.h ? "mine" : !mine.h ? "take" : "differs";
    },
    /**
     * Another machine's words agreed with: each thing now as it says, `as` this machine reads it.
     * @param {{ key: string, word: Word, as?: string }[]} list
     */
    agree(list) {
      let moved = false;
      for (const { key, word, as } of list) {
        const was = words[key];
        const { h, c, m } = was && was.h === word.h && !later(word, was) ? was : word;
        const own = as ?? (was?.h === h ? was.as : undefined);
        const next = /** @type {Word} */ ({ h, c, m, met: true, ...(own !== undefined && own !== h ? { as: own } : {}) });
        if (JSON.stringify(next) === JSON.stringify(was)) continue;
        words[key] = next;
        moved = true;
      }
      if (moved) save();
      return moved;
    },
    /** The person picked what stands here: a word of now, for every machine. @param {string[]} keys */
    pick(keys) {
      for (const key of keys) if (words[key]) words[key] = { ...changed(key, words[key].h), ...(words[key].as !== undefined ? { as: words[key].as } : {}) };
      if (keys.length) save();
    },
    save,
  };
}
