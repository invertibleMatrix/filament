// @ts-check
// What of a chat's rows means something only in the archive that holds them, for the package a chat goes to another
// machine in (services/memory/chat-pack.js): the row numbers other rows name, the folders it worked in, and what stays
// on the machine. A chat's turns and compactions are numbered as the archive gives numbers out, so in a package each is
// named by its place among the chat's own, and takes a number of the other archive's there. Every place such a number is
// kept stands here: a new one is added here, or a chat that moved compares it with another chat's row.

/** Where a chat's meta names a compaction's row: which one its opening, its instructions, … were last made under. */
const META_ROWS = ["agentPrintSent.head", "briefingHead", "goalPinned.*.head", "instructionsLoad.head", "instructionsRead.head", "loopPrefix.head", "metaParallel.head", "ownMarkUpgrade.row", "prefixSent.head"];
/** The same in its bulky keys, each a value of its own. @type {Readonly<Record<string, string[]>>} */
const BULK_ROWS = { briefingSeat: ["*.head"] };
/** And in a turn's meta: the marks a compaction left on it, those under them, and what its start said. */
const TURN_ROWS = ["compacted.under~.id", "composed.compactions.*.id", "said.files.head", "retyped.*.said.files.head", "retyped.*.folded", "retyped.*.summary"];

/**
 * What of a chat's meta stays on its machine: what the person allowed it here, and what waits on this machine's
 * processes or on a move within it.
 */
export const STAYS = Object.freeze(["alwaysRun", "shellsRunning", "pendingProjectMove", "projectMoveOff", "moveOwed"]);

/** The folders a chat works in, as its meta names them. */
const META_FOLDERS = ["cwd", "places.*", "threadTree.main", "threadTree.folder"];
/** @type {Readonly<Record<string, string[]>>} */
const BULK_FOLDERS = { subagentThreads: ["*.cwd"] };

/**
 * `fn` over what stands at a place of a value, changed where it stands: a step a key, `*` each of a list or an object,
 * and `under~` that key as often as it holds itself, none among them.
 * @param {any} at @param {string[]} way @param {(v: any) => any} fn
 */
function eachAt(at, way, fn) {
  if (!at || typeof at !== "object") return;
  const [step, ...rest] = way;
  if (step.endsWith("~")) {
    eachAt(at, rest, fn);
    return eachAt(at[step.slice(0, -1)], way, fn);
  }
  for (const k of step === "*" ? Object.keys(at) : Object.hasOwn(at, step) ? [step] : [])
    if (rest.length) eachAt(at[k], rest, fn);
    else at[k] = fn(at[k]);
}
/** @param {any} value @param {readonly string[] | undefined} places @param {(v: any) => any} fn */
const mapped = (value, places, fn) => {
  for (const p of places ?? []) eachAt(value, p.split("."), fn);
  return value;
};
/** A row's number mapped; 0 and none, "before the first", are left. @param {(id: number) => number} fn */
const row = (fn) => (/** @type {any} */ v) => (Number.isSafeInteger(v) && v > 0 ? fn(v) : v);

/** A chat's meta with each compaction it names mapped, changed in place. @param {any} meta @param {(id: number) => number} fn */
export const metaRows = (meta, fn) => mapped(meta, META_ROWS, row(fn));
/** A bulky key's value, the same. @param {string} key @param {any} value @param {(id: number) => number} fn */
export const bulkRows = (key, value, fn) => mapped(value, BULK_ROWS[key], row(fn));
/** A turn's meta, the same. @param {any} meta @param {(id: number) => number} fn */
export const turnRows = (meta, fn) => mapped(meta, TURN_ROWS, row(fn));

/**
 * A window's last prompt (`last_prompts`) with the turns and the compaction it names mapped, changed in place.
 * @param {any} p @param {(id: number) => number} turn @param {(id: number) => number} compaction
 */
export function promptRows(p, turn, compaction) {
  mapped(p, ["head", "scope.head"], row(compaction));
  mapped(p, ["scope.turn", "answerNotes.*.ask", "answerNotes.*.answer"], row(turn));
  if (Array.isArray(p?.cuts)) for (const c of p.cuts) if (Array.isArray(c)) c[0] = row(turn)(c[0]);
  return p;
}

/** A chat's meta with the folders it works in mapped, changed in place. @param {any} meta @param {(path: string) => string} fn */
export const metaFolders = (meta, fn) => mapped(meta, META_FOLDERS, (v) => (typeof v === "string" ? fn(v) : v));
/** A bulky key's value, the same. @param {string} key @param {any} value @param {(path: string) => string} fn */
export const bulkFolders = (key, value, fn) => mapped(value, BULK_FOLDERS[key], (v) => (typeof v === "string" ? fn(v) : v));

/** @typedef {{ was: string, now: string }} Home  a folder a chat worked in, and where its copy stands on the other machine */

/** Whether a path is Windows': its case says nothing there, and it is parted by either slash. @param {string} p */
const windows = (p) => /^(?:[a-z]:|\\\\)/i.test(p);

/**
 * Where a path stands on the other machine: in the copy of the folder it is in, the innermost of those that went, its
 * parts joined as they are there; one in none of them is said as it was. @param {readonly Home[]} homes
 * @returns {(path: string) => string}
 */
export function pathsThere(homes) {
  const parts = (/** @type {string} */ p) => (windows(p) ? p.replace(/\\/g, "/") : p).replace(/\/+$/, "");
  const key = (/** @type {string} */ p) => (windows(p) ? parts(p).toLowerCase() : parts(p));
  const from = homes.map((h) => ({ key: key(h.was), at: parts(h.was).length, now: h.now })).sort((a, b) => b.key.length - a.key.length);
  return (path) => {
    const k = key(path);
    const home = from.find((h) => k === h.key || k.startsWith(`${h.key}/`));
    if (!home) return path;
    const rest = parts(path).slice(home.at);
    const now = home.now.replace(/[\\/]+$/, "");
    return rest ? now + (windows(now) ? rest.replace(/\//g, "\\") : rest) : home.now;
  };
}
