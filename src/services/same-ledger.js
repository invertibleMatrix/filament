// @ts-check
// When each setting, saved agent and skill of the person's was last changed, and where: what two of their machines
// compare to find whose word is the newer (app/same-sync.js). A word is a hash of the thing, a clock (`c`), and the
// machine that said it (`m`); the greater clock stands, the machine's mark breaking a tie, so every machine comes to the
// same answer in whatever order it hears the others. A clock is past every clock this machine has heard, so one whose
// time is wrong is still followed by the next change.
//
// Which words may be weighed so at all is told by where they come from. A ledger has a life, begun as a machine first
// meets another; a word begun with it carries that life alone, and one made since carries every life its maker had heard
// of (`r`). Two words that share a life know of each other: the later stands. Two that share none were made apart, before
// their machines met: neither is written over, a deletion takes nothing, and where both have the thing the person picks
// (`differs`). A ledger let go and begun again, or a kind of thing looked at for the first time, begins a new life: what
// stands there then is asked about, not written over. The ledger is let go when the machine has no other: a person with
// one machine keeps none.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { replaceFileSync } from "../files/replace-file.js";
import { tryRemoveFileSync } from "../files/remove-tree.js";

/**
 * `h`: the hash of the thing, "" for one deleted or put back; `r`: the lives its maker had heard of; `as`: its hash as
 * this machine reads it, where that is another ("" where it reads none): an older or newer Filament's checks, not a
 * change made here; `was`: another version of Filament read it so, which this one may read whole; `part`: the machine
 * that tells of it has it only as it reads it.
 * @typedef {{ h: string, c: number, m: string, r: string[], as?: string, was?: true, part?: true }} Word
 */

/** The most things one machine is heard about, and the most lives a word is told by: the newest. */
export const THINGS_MOST = 20_000;
const LIVES_MOST = 64;

/** A value's words with its keys in order: alike on both machines, whatever order each wrote them in. @param {any} v @returns {string} */
const ordered = (v) =>
  Array.isArray(v) ? `[${v.map((x) => ordered(x ?? null)).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${ordered(v[k])}`).join(",")}}`
  : JSON.stringify(v ?? null);
/** @param {unknown} v */
export const hashOf = (v) => createHash("sha256").update(ordered(v)).digest("hex").slice(0, 32);

/** Whether one word is later than the other. @param {Word} a @param {Word} b */
const later = (a, b) => a.c > b.c || (a.c === b.c && a.m > b.m);
/** Whether the makers of two words knew of each other's machines. @param {Word} a @param {Word} b */
const related = (a, b) => a.r.some((x) => b.r.includes(x));
/** The lives of both, the newest kept. @param {string[]} a @param {string[]} b */
const joined = (a, b) => (b.every((x) => a.includes(x)) ? a : [...new Set([...a, ...b])].slice(-LIVES_MOST));
/** Lives as another machine sent them. @param {any} v @returns {string[]} */
export const livesOf = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && /^[0-9a-f]{8}$/.test(x)).slice(-LIVES_MOST) : []);
/** A word as another machine sent it; null for anything else. @param {any} w @returns {Word | null} */
export const wordOf = (w) =>
  typeof w?.h === "string" && /^[0-9a-f]{0,32}$/.test(w.h) && Number.isSafeInteger(w.c) && w.c >= 0 && typeof w.m === "string" && w.m.length <= 200
    ? { h: w.h, c: w.c, m: w.m, r: livesOf(w.r), ...(w.part === true ? { part: true } : {}) }
    : null;

/**
 * @param {{ file: string, me: () => string, version?: string, now?: () => number, log?: (level: string, msg: string) => void }} o
 *   `me`: this machine's mark; `version`: this Filament's
 */
export function createSameLedger({ file, me, version = "", now = Date.now, log = () => {} }) {
  /** @type {Record<string, Word>} */
  let words = {};
  /** The words of what is being taken from another machine: found here after a stop, they are that machine's, not a change made here. @type {Record<string, Word>} */
  let coming = {};
  /** When each of the others was first met. @type {Record<string, number>} */
  let met = {};
  /** Every life heard of, this one's among them, and the greatest clock. @type {string[]} */
  let lives = [];
  let top = 0;
  /** The kinds of thing looked at since the ledger began, and those here that could not be told of. @type {Set<string>} */
  let looked = new Set(), hid = new Set();
  /** What is kept beside them for whoever reads the things (skills' hashes). @type {Record<string, any>} */
  let kept = {};
  let head = "", era = 0;

  const clear = () => {
    [words, coming, met, kept, lives, looked, hid, top, head] = [{}, {}, {}, {}, [], new Set(), new Set(), 0, ""];
    era++;
  };
  try {
    const doc = JSON.parse(readFileSync(file, "utf8"));
    if (doc?.version === 1 && Array.isArray(doc.lives)) {
      const read = (/** @type {any} */ from) =>
        Object.fromEntries(Object.entries(from ?? {}).flatMap(([k, w]) => {
          const x = wordOf(w), { as, was } = /** @type {any} */ (w ?? {});
          return x ? [[k, /** @type {Word} */ (typeof as === "string" ? { ...x, as, ...(was === true || doc.by !== version ? { was: true } : {}) } : x)]] : [];
        }));
      [words, coming] = [read(doc.words), read(doc.coming)];
      met = Object.fromEntries(Object.entries(doc.met ?? {}).filter(([, at]) => Number.isSafeInteger(at)));
      lives = livesOf(doc.lives);
      top = Number.isSafeInteger(doc.top) ? doc.top : 0;
      [looked, hid] = [doc.looked, doc.hid].map((x) => new Set(Array.isArray(x) ? x.map(String) : []));
      kept = doc.kept && typeof doc.kept === "object" ? doc.kept : {};
    }
  } catch (/** @type {any} */ e) {
    if (e?.code !== "ENOENT") log("warn", `the same on your machines: what was agreed could not be read (${e?.message || e}): what differs is asked about again`);
  }

  const save = () => {
    head = "";
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify({ version: 1, by: version, met, lives, top, looked: [...looked], ...(hid.size ? { hid: [...hid] } : {}), words, ...(Object.keys(coming).length ? { coming } : {}), kept }), { flush: true });
      replaceFileSync(tmp, file);
    } catch (e) {
      tryRemoveFileSync(tmp);
      throw e;
    }
  };
  /** A word of now, by one who knows of every machine heard of so far. */
  const fresh = () => ({ c: (top = Math.max(now(), top + 1)), m: me(), r: lives });

  return {
    /** Whether this machine has met another. */
    begun: () => Object.keys(met).length > 0,
    /** Another number once what was agreed was let go: what was asked for before that is not to be taken. */
    era: () => era,
    words: () => words,
    lives: () => lives,
    /** The words as another machine is told them. */
    told: () => Object.fromEntries(Object.entries(words).map(([k, { as, was: _was, ...w }]) => [k, as === undefined ? w : { ...w, part: true }])),
    /** Kept beside the words, saved with them, or at once. @param {string} name @param {any} [to] @param {boolean} [atOnce] */
    kept(name, to, atOnce = false) {
      if (to !== undefined) kept[name] = to;
      if (atOnce && lives.length) save();
      return kept[name];
    },
    /** What the words come to: the same on two machines that agree in everything they say. */
    head() {
      if (!head) head = hashOf(Object.entries(words).map(([k, w]) => [k, w.h, w.c, w.m]).sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)));
      return head;
    },
    /**
     * A thing was deleted here by the person. Where it stood differently on another machine, that one's stays its own: a
     * deletion speaks for the thing that was here. @param {string} key @returns {boolean} whether that is news
     */
    deleted(key) {
      hid.delete(key);
      const w = words[key];
      if (!w?.h) return false;
      words[key] = { ...fresh(), h: "", r: w.r };
      save();
      return true;
    },
    /**
     * The things as they stand here now: what was changed since is this machine's word. One that is gone counts as
     * deleted where `emptied` says its absence is a choice: a setting put back, which speaks for every machine ("all"),
     * or a thing put back, which speaks for the one that was here ("here"). Else — its file lost, a folder brought back
     * from a backup — it is forgotten (`lost`), and heard again from the others. One that is here and cannot be told of
     * (`held`) keeps its word. Something of a kind never looked at before stood here before: it begins a life.
     * @param {Map<string, string>} things  each one's hash
     * @param {{ held?: Set<string>, of: (key: string) => boolean, part: (key: string) => string, parts?: readonly string[], emptied?: (key: string) => "" | "here" | "all", at?: (key: string) => number | undefined }} o
     *   `of`: those looked at; `part`: a thing's kind; `parts`: the kinds this look went through whole; `at`: when a
     *   thing was changed, where its files say: a change found days after it was made is as old as it is
     * @returns {{ moved: boolean, lost: boolean }} whether this machine says something new
     */
    see(things, { held = new Set(), of, part, parts = [], emptied = () => "", at = () => undefined }) {
      let moved = false, lost = false, noted = false, life = "";
      /** @param {string} key @param {Word | undefined} w */
      const changed = (key, w) => {
        const f = fresh(), then = at(key);
        return then && w && then < f.c ? { ...f, c: Math.max(w.c + 1, Math.floor(then)) } : f;
      };
      const begins = () => {
        if (!life) lives = joined(lives, [(life = randomBytes(4).toString("hex"))]);
        return { c: 0, m: me(), r: [life] };
      };
      // One with nothing set yet has a life too: what is made here later is known by it.
      if (!lives.length) begins();
      for (const [key, h] of things) {
        const w = words[key], from = coming[key];
        if (w && (w.as ?? w.h) === h) continue;
        words[key] = from?.h === h && (!w || related(w, from)) ? { ...from, r: joined(w?.r ?? [], from.r) } : w || (looked.has(part(key)) && !hid.has(key)) ? { h, ...changed(key, w) } : { h, ...begins() };
        moved = true;
      }
      for (const [key, w] of Object.entries(words)) {
        // One this machine reads none of has not gone.
        if (!w.h || w.as === "" || things.has(key) || held.has(key) || !of(key)) continue;
        const how = emptied(key);
        if (how) words[key] = { ...fresh(), h: "", ...(how === "here" ? { r: w.r } : {}) };
        else lost = delete words[key];
        moved = true;
      }
      for (const key of Object.keys(coming)) if (of(key)) noted = delete coming[key];
      for (const key of things.keys()) if (hid.delete(key)) noted = true;
      for (const key of held) if (!words[key] && !hid.has(key)) noted = !!hid.add(key);
      for (const p of parts) if (!looked.has(p)) noted = !!looked.add(p);
      if (moved || noted) save();
      return { moved, lost };
    },
    /** Another machine is met. @param {string} mark */
    meet(mark) {
      if (met[mark] !== undefined) return;
      met[mark] = now();
      save();
    },
    /** Another machine's list was gone through: what it had heard of, this one has now. @param {Iterable<Word>} its @param {string[]} their */
    learn(its, their) {
      let most = top;
      for (const w of its) most = Math.max(most, w.c);
      const all = joined(lives, their);
      if (most === top && all === lives) return;
      [top, lives] = [most, all];
      save();
    },
    /** Those not the person's any more. @param {(mark: string) => boolean} is */
    keepOnly(is) {
      const gone = Object.keys(met).filter((mark) => !is(mark));
      if (!gone.length) return;
      for (const mark of gone) delete met[mark];
      if (!Object.keys(met).length) clear();
      save();
    },
    /** This machine keeps its own from now on: what it agreed on is let go. */
    end() {
      clear();
      tryRemoveFileSync(file);
    },
    /**
     * What another machine's word on a thing comes to here: `take` it, `same` already, `mine` stands, or it `differs`
     * from before the two met.
     * @param {string} key @param {Word} theirs @returns {"take" | "same" | "mine" | "differs"}
     */
    weigh(key, theirs) {
      const mine = words[key];
      if (!mine) return theirs.h ? "take" : "same";
      // Read in part by the Filament that was here before: whole, now, from one that has it so.
      if (mine.h === theirs.h) return mine.was && theirs.h && !theirs.part ? "take" : "same";
      if (related(mine, theirs)) return later(theirs, mine) ? "take" : "mine";
      // Deleted on one side, before they met: the one that has it is heard.
      return !theirs.h ? "mine" : !mine.h ? "take" : "differs";
    },
    /** What is taken from now on is another machine's: known again should Filament stop between. @param {{ key: string, word: Word }[]} list */
    expect(list) {
      for (const { key, word } of list) if (word.h) coming[key] = word;
      save();
    },
    /**
     * Another machine's words agreed with: each thing now as it says, `as` this machine reads it. What the two did not
     * know of each other, and what the person picked, is a word of now: every machine takes it.
     * @param {{ key: string, word: Word, as?: string }[]} list @param {{ picked?: boolean }} [o]
     */
    agree(list, { picked = false } = {}) {
      let moved = false;
      for (const { key, word, as } of list) {
        const was = words[key];
        const on = picked || (was && was.h !== word.h && !related(was, word)) ? fresh() : was && was.h === word.h && !later(word, was) ? was : word;
        const own = as ?? (was?.h === word.h ? was.as : undefined);
        const next = /** @type {Word} */ ({ h: word.h, c: on.c, m: on.m, r: joined(joined(was?.r ?? [], word.r), on.r), ...(own !== undefined && own !== word.h ? { as: own } : {}) });
        if (coming[key]) moved = delete coming[key];
        if (JSON.stringify(next) === JSON.stringify(was)) continue;
        words[key] = next;
        moved = true;
      }
      if (moved) save();
      return moved;
    },
    /** The person picked what stands here: a word of now, for every machine. @param {string[]} keys */
    pick(keys) {
      for (const key of keys) if (words[key]) words[key] = { ...words[key], ...fresh() };
      if (keys.length) save();
    },
    save,
  };
}
