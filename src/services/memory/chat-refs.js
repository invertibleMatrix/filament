// @ts-check
// The numbers a chat knows memories by. A memory's id (`i12`) is its row's number in one archive. A chat that came from
// another machine has read that archive's, and here a number of those may be another memory's, or none's: what each such
// number names is kept for the chat (`chat_refs`), null where its memory stayed behind. Everything this archive keeps and
// compares is in its own numbers. An id the chat gives is read as it comes in (`here`), and what is shown to it is said
// in the numbers it knows as it goes out (`said`, `answer`). A chat that never moved has none, and nothing is changed.

/** Where a chat knows a memory's own number as another's, it is shown under one this far on: a number no archive gives. */
export const APART = 1_000_000_000;
/** Where a line shows memories, or a memory call's result gives one, by their ids: never a name in a chat's code that looks like one. */
const SHOWN = /(?<=^|[^\w)\]]|\\[nrt])\[(?:memory )?(?:i[1-9]\d{0,14}, )*i[1-9]\d{0,14}\b|\bmemory i[1-9]\d{0,14}\b|"id\\*":\\*"i[1-9]\d{0,14}\b/g;
const ID = /\bi([1-9]\d{0,14})\b/g;
/** An id in words Filament wrote, never a part of a path or of a longer name. */
export const ID_SAID = /(?<![\w./\\-])i(\d{1,15})(?![\w/\\-]|\.\w)/g;
// What memory answers: the fields that give ids, the ones whose words are Filament's own, and those where a history's
// detail or a question's proposal (what has an `action`) gives a memory's bare number. Any other, a memory's own words
// first, is left as it is.
const IDS = new Set(["id", "ids", "covers", "shows", "replaces", "replacedBy", "replaced", "result"]);
const WORDS = new Set(["error", "flags", "note", "reason", "why"]);
const NUMBERS = new Set(["other", "replacement", "correction"]);
const PROPOSED = new Set(["id", "pick"]);

/** The number of an id, or null. @param {unknown} ref */
const numberOf = (ref) => {
  const m = /^i(\d{1,15})$/.exec(String(ref ?? "").trim());
  return m ? Number(m[1]) : null;
};
/** Anything that may be an id, in a text or in its JSON, where a line's end is a letter; a picture's data holds none. */
const MAY_BE = /(?<=^|[^\w./\\+-]|\\[nrt]|\bi\d{1,15}[/-])i([1-9]\d{0,14})(?![\w+]|\.\w|[/-](?!i\d))/g;
/** Every number a text may name a memory by: a name in code that looks like an id is one too many, and harms nothing. @param {string} text @returns {number[]} */
export const numbersIn = (text) => Array.from(text.matchAll(MAY_BE), (m) => Number(m[1]));
/** The memories a text shows, by their number. @param {string} text @returns {number[]} */
export const shownIn = (text) => Array.from(text.matchAll(SHOWN), ([shown]) => Array.from(shown.matchAll(ID), (m) => Number(m[1]))).flat();

/** @typedef {{ here: Map<number, number | null>, read: Map<number, number> }} Known  a chat's numbers: what each names here, and by which it knows a memory of here */

/** @param {import("node:sqlite").DatabaseSync} db */
export function createChatRefs(db) {
  /** Each chat asked for, null for one with none. @type {Map<string, Known | null>} */
  const known = new Map();
  /** @param {string | null | undefined} chain @returns {Known | null} */
  const of = (chain) => {
    if (!chain) return null;
    const had = known.get(chain);
    if (had !== undefined) return had;
    const rows = db.prepare("SELECT n, item_id FROM chat_refs WHERE chain_id = ? ORDER BY n DESC").all(chain);
    /** @type {Known | null} */
    const its = rows.length ? { here: new Map(), read: new Map() } : null;
    for (const r of rows) {
      const item = r.item_id == null ? null : Number(r.item_id);
      its?.here.set(Number(r.n), item);
      if (item != null) its?.read.set(item, Number(r.n)); // the lowest of its numbers, last
    }
    if (known.size > 500) known.clear();
    known.set(chain, its);
    return its;
  };
  /** The number a chat knows a memory of here by: given one now where its own is another's there. @param {string} chain @param {Known} its @param {number} item */
  const nameOf = (chain, its, item) => {
    const read = its.read.get(item);
    if (read !== undefined) return read;
    if (!its.here.has(item)) return item;
    let n = item + APART;
    while (its.here.has(n)) n += APART;
    db.prepare("INSERT OR IGNORE INTO chat_refs (chain_id, n, item_id) VALUES (?, ?, ?)").run(chain, n, item);
    its.here.set(n, item);
    its.read.set(item, n);
    return n;
  };
  /** Each text and number in a value, by the field it is in, as `fn` gives it. @param {any} v @param {(leaf: string | number, field: string, of: any) => any} fn @param {string} [field] @param {any} [of] @returns {any} */
  const through = (v, fn, field = "", of = null) => {
    if (typeof v === "string" || typeof v === "number") return fn(v, field, of);
    if (Array.isArray(v)) return v.map((x) => through(x, fn, field, of));
    if (!v || typeof v !== "object") return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, through(x, fn, k, v)]));
  };

  return {
    /** An id a chat gives, as this archive has it; null for a memory that stayed on the machine the chat came from. @param {string | null | undefined} chain @param {string} ref @returns {string | null} */
    here(chain, ref) {
      const n = numberOf(ref);
      const item = n === null ? undefined : of(chain)?.here.get(n);
      if (item === undefined) return n !== null && n > APART ? `i${n % APART}` : ref; // one another chat was given, in its letter
      return item === null ? null : `i${item}`;
    },
    /** Words a chat gives about memories, each id in them as this archive has it, `i0` for one that stayed. @param {string | null | undefined} chain @param {string} text */
    meant(chain, text) {
      const its = of(chain);
      return its && text ? text.replace(ID_SAID, (w, d) => (its.here.has(Number(d)) ? `i${its.here.get(Number(d)) ?? 0}` : w)) : text;
    },
    /** The ids found in what a chat has in view, each as this archive has it. @param {string} chain @param {Set<string>} ids */
    allHere(chain, ids) {
      if (!of(chain)) return ids;
      return new Set([...ids].flatMap((id) => this.here(chain, id) ?? []));
    },
    /** A text this archive made for a chat, which shows `ids`, in the numbers the chat knows them by. @param {string | null | undefined} chain @param {string} text @param {Iterable<string | null | undefined>} ids @returns {string} */
    said(chain, text, ids) {
      const its = of(chain);
      if (!its || !chain || !text) return text;
      /** @type {Map<number, number>} */
      const as = new Map();
      for (const id of ids) {
        const item = numberOf(id);
        if (item !== null) as.set(item, nameOf(chain, its, item));
      }
      return text.replace(ID_SAID, (w, d) => (as.has(Number(d)) ? `i${as.get(Number(d))}` : w));
    },
    /** What memory answers a chat that asked it, the same: every id Filament gives in it, none that a memory's own words name. @template T @param {string | null | undefined} chain @param {T} value @returns {T} */
    answer(chain, value) {
      const its = of(chain);
      if (!its || !chain) return value;
      const name = (/** @type {string} */ d) => `i${nameOf(chain, its, Number(d))}`;
      return through(value, (v, field, of) => {
        if (typeof v === "number") return NUMBERS.has(field) || (of?.action && PROPOSED.has(field)) ? nameOf(chain, its, v) : v;
        if (IDS.has(field)) return v.replace(/^i(\d{1,15})$/, (_w, d) => name(d));
        // A topic page's words are lines Filament wrote, each with the memories it rests on.
        return WORDS.has(field) || (field === "text" && of?.kind === "page") ? v.replace(ID_SAID, (_w, d) => name(d)) : v;
      });
    },
    /** What another chat was shown, read by this one: that chat's numbers as this one knows them, `i0` for a memory that stayed. @template T @param {string} from @param {string | null | undefined} chain @param {T} value @returns {T} */
    retold(from, chain, value) {
      const [theirs, its] = from === chain ? [null, null] : [of(from), of(chain)];
      if (!theirs && !its) return value;
      return through(value, (v) => (typeof v === "number" ? v : v.replace(SHOWN, (shown) => shown.replace(ID, (_w, d) => {
        const n = Number(d);
        const item = theirs?.here.has(n) ? theirs.here.get(n) : n;
        return `i${item == null ? 0 : its && chain ? nameOf(chain, its, item) : item}`;
      }))));
    },
    /** A chat that begins with what another has read: its fork, or a thread it started. @param {string} from @param {string} chain */
    inherit(from, chain) {
      if (!of(from)) return;
      db.prepare("INSERT OR IGNORE INTO chat_refs (chain_id, n, item_id) SELECT ?, n, item_id FROM chat_refs WHERE chain_id = ?").run(chain, from);
      known.delete(chain);
    },
    /** Read again: another connection wrote a chat's. @param {string} chain */
    reread: (chain) => void known.delete(chain),
  };
}

/** @typedef {ReturnType<typeof createChatRefs>} ChatRefs */
