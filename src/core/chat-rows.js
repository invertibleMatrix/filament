// @ts-check
// What of a chat's rows means something only in the archive that holds them, for the package a chat goes to another
// machine in (services/memory/chat-pack.js): the row numbers other rows name, the folders it worked in, and what stays
// on the machine. A chat's turns and compactions are numbered as the archive gives numbers out, so in a package each is
// named by its place among the chat's own, and takes a number of the other archive's there. Every place such a number is
// kept stands here: a new one is added here, or a chat that moved compares it with another chat's row.

/**
 * Where a value names rows: a compaction's and a turn's of its chat, by their number, and a memory's, by its id (`i12`).
 * @typedef {{ compaction?: readonly string[], turn?: readonly string[], memory?: readonly string[] }} Rows
 */
/** A chat's meta: the compaction its opening, its instructions, … were last made under, the turns it goes on from, the memories in its briefing. @type {Rows} */
const META_ROWS = {
  compaction: ["briefingHead", "goalPinned.*.head", "instructionsLoad.head", "loopPrefix.head", "metaParallel.head", "ownMarkUpgrade.row", "takenIn.head"],
  turn: ["diesAgain", "moves.*.rounds.turnId", "takenIn.turn"],
  memory: ["briefingIds.*", "briefingListed.*", "errata.*.ref", "errata.*.nowRef"],
};
/** Its bulky keys, each a value of its own. @type {Readonly<Record<string, Rows>>} */
const BULK_ROWS = { briefingSeat: { compaction: ["*.head"], memory: ["*.ids.*"] } };
/** A turn's meta: the marks a compaction left on it, those under them, what its start said, and the turn it goes on for. @type {Rows} */
const TURN_ROWS = {
  compaction: ["compacted.under~.id", "composed.compactions.*.id", "said.files.head", "retyped.*.said.files.head", "retyped.*.folded", "retyped.*.summary"],
  turn: ["accountRecoveryOf"],
};
/** A window's last prompt (`last_prompts`); its cuts name a turn each, first in their list. @type {Rows} */
const PROMPT_ROWS = { compaction: ["head", "scope.head"], turn: ["scope.turn", "answerNotes.*.ask", "answerNotes.*.answer", "cuts.*.0"] };

/**
 * What of a chat's meta stays on its machine: what the person allowed it here, the transfer that brought it here, how far
 * it has read this archive's changes to memory, the copy of a folder made for it here, what waits on this machine's
 * processes or on a move within it, and what its prompt was told of this machine: its system and shell, the instruction
 * files it has, what its plugins said as the chat started, the tools and servers it was sent. The next turn reads that
 * anew where it runs, though its folder stands at the same path there.
 */
export const STAYS = Object.freeze(["agentPlugins", "agentPrintSent", "alwaysRun", "arrived", "briefingChanges", "briefingCursor", "copy", "copyLeft", "environment", "hooksSaid", "hooksStarted", "instructionsRead", "instructionsTold",
  "moveOwed", "pendingProjectMove", "prefixSent", "projectMoveOff", "shellsRunning"]);
/** …and of a turn's: the move its agent offered, which that machine is what came of. */
const TURN_STAYS = Object.freeze(["moveOffer"]);
/** A turn's meta without what stays, changed in place. @param {any} meta */
export function turnStripped(meta) {
  for (const k of TURN_STAYS) delete meta?.[k];
  return meta;
}
/** A chat's meta without what stays, changed in place. Its kept prompt goes, what it was kept for blank: warm-prefix.js writes one anew for the machine it is on. @param {any} meta */
export function stripped(meta) {
  for (const k of STAYS) delete meta[k];
  if (meta.loopPrefix) meta.loopPrefix.context = null;
  return meta;
}

/** A worktree made for a chat, as its threads and a flow's boxes keep it. @param {string} at */
const treeAt = (at) => ["main", "folder", "place"].map((k) => `${at}.${k}`);
/**
 * The folders a chat works in, or worked in, as its meta names them. Of a move between machines, where each stands now.
 */
const META_FOLDERS = [
  "cwd", "places.*", "tree.worktree", ...treeAt("threadTree"), ...treeAt("threadStart.tree"), "threadStart.made.dirs.*", ...treeAt("flowBox.place"), "copies.*.from", "copies.*.to", "paused.root",
  "moves.*.from.place", "moves.*.from.cwd", "moves.*.to.place", "moves.*.to.cwd", "moves.*.made.folder", "moves.*.made.main", "moves.*.was.cwd", "moves.*.was.worktree", "moves.*.was.places.*",
  "projectNotice.cwd", "machines.*.to.cwd", "machines.*.homes.*.now",
  "rewind.earlier~.places.*.place", "rewind.earlier~.spots.*.place", "rewind.earlier~.paused.root",
];
/** Those of them it works in now. */
const NOW_FOLDERS = ["cwd", "places.*", "tree.worktree", "threadTree.folder", "flowBox.place.folder"];
/** @type {Readonly<Record<string, string[]>>} */
const BULK_FOLDERS = {
  graph: ["tasks.*.base.repo", "tasks.*.base.folder"],
  subagentThreads: ["*.cwd", "*.work.repo", "*.work.dest", "*.exchanges.*.files.*"],
};
/** Where a chat's flows work, each and by box (core/flow.js `BoxPlace`), as their own file keeps them. */
const FLOW_FOLDERS = ["flows.*.place", "flows.*.steps.*.boxes.*.place"].flatMap((at) => [`${at}.folder`, `${at}.cwd`]);
/** The files a turn that failed keeps for the one that goes on with it. */
const TURN_FOLDERS = ["failed.kept.changed.*", "failed.kept.unread.*", "failed.kept.drift.sinceList.*.*"];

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
/** How a row's number is said in another archive, or in a package; null for a row that is not there. @typedef {Record<"compaction" | "turn" | "memory", (id: number) => number | null>} Names */
/**
 * The rows a value names, each said another way; 0 and none, "before the first", are left. A memory that is not there is
 * `i0`, which names none.
 * @param {any} value @param {Rows | undefined} rows @param {Names} names
 */
const named = (value, rows, names) => {
  for (const kind of /** @type {const} */ (["compaction", "turn"])) mapped(value, rows?.[kind], (v) => (Number.isSafeInteger(v) && v > 0 ? names[kind](v) : v));
  mapped(value, rows?.memory, (v) => (typeof v === "string" && /^i[1-9]\d*$/.test(v) ? `i${names.memory(Number(v.slice(1))) ?? 0}` : v));
  return value;
};
/** A chat's meta with each row it names said another way, changed in place, as each below is. @param {any} meta @param {Names} names */
export const metaRows = (meta, names) => named(meta, META_ROWS, names);
/** A bulky key's value. @param {string} key @param {any} value @param {Names} names */
export const bulkRows = (key, value, names) => named(value, BULK_ROWS[key], names);
/** A turn's meta. @param {any} meta @param {Names} names */
export const turnRows = (meta, names) => named(meta, TURN_ROWS, names);
/** A window's last prompt. @param {any} prompt @param {Names} names */
export const promptRows = (prompt, names) => named(prompt, PROMPT_ROWS, names);

/** @param {any} value @param {readonly string[] | undefined} places @param {(path: string) => string} fn */
const folders = (value, places, fn) => mapped(value, places, (v) => (typeof v === "string" ? fn(v) : v));
/** A chat's meta with the folders it names mapped, changed in place, as each below is. @param {any} meta @param {(path: string) => string} fn */
export const metaFolders = (meta, fn) => folders(meta, META_FOLDERS, fn);
/** The folders a chat works in now, those its flows still at work or waiting work in among them. @param {any} meta @param {readonly any[]} [flows] @returns {string[]} */
export function worksIn(meta, flows = []) {
  /** @type {string[]} */
  const at = [];
  const seen = (/** @type {string} */ path) => (path && at.push(path), path);
  folders(meta, NOW_FOLDERS, seen);
  folders({ flows: flows.filter((f) => !["done", "stopped"].includes(f?.state)) }, FLOW_FOLDERS.filter((p) => p.endsWith(".folder")), seen);
  return at;
}
/** A bulky key's value. @param {string} key @param {any} value @param {(path: string) => string} fn */
export const bulkFolders = (key, value, fn) => folders(value, BULK_FOLDERS[key], fn);
/** A turn's meta. @param {any} meta @param {(path: string) => string} fn */
export const turnFolders = (meta, fn) => folders(meta, TURN_FOLDERS, fn);
/** What a chat's flows are kept as (services/flow-store.js). @param {any} kept @param {(path: string) => string} fn */
export const flowFolders = (kept, fn) => folders(kept, FLOW_FOLDERS, fn);

/** What this file says of a key of a chat's meta, or of a turn's: each is thought of (test/ratchets.test.js). @param {"chat" | "turn"} whose @param {string} key */
export function saidOf(whose, key) {
  const [rows, folds, stays] = whose === "turn" ? [TURN_ROWS, TURN_FOLDERS, TURN_STAYS] : [META_ROWS, META_FOLDERS, STAYS];
  const names = (/** @type {readonly string[] | undefined} */ places) => !!places?.some((p) => p.split(".")[0] === key);
  const bulk = whose === "chat" && { rows: BULK_ROWS[key], folders: BULK_FOLDERS[key] };
  return [
    ...(stays.includes(key) ? ["stays"] : []),
    ...(names(rows.compaction) || names(rows.turn) || names(rows.memory) || (bulk && bulk.rows) ? ["names rows"] : []),
    ...(names(folds) || (bulk && bulk.folders) ? ["names folders"] : []),
  ].join(", ") || "as it is";
}

/** @typedef {{ was: string, now: string }} Home  a folder a chat worked in, and where its copy stands on the other machine */

/** Whether a path is Windows': its case says nothing there, and it is parted by either slash. @param {string} p */
const windows = (p) => /^(?:[a-z]:|\\\\)/i.test(p);

/**
 * Where a path stands on the other machine: in the copy of the folder it is in, the innermost of those that went, its
 * parts joined as they are there; one in none of them is `other`, by default itself. @param {readonly Home[]} homes
 * @returns {<T = string>(path: string, other?: T) => string | T}
 */
export function pathsThere(homes) {
  const parts = (/** @type {string} */ p) => (windows(p) ? p.replace(/\\/g, "/") : p).replace(/\/+$/, "");
  const key = (/** @type {string} */ p) => (windows(p) ? parts(p).toLowerCase() : parts(p));
  const from = homes.map((h) => ({ key: key(h.was), at: parts(h.was).length, now: h.now })).sort((a, b) => b.key.length - a.key.length);
  return (path, other = /** @type {any} */ (path)) => {
    const k = key(path);
    const home = from.find((h) => k === h.key || k.startsWith(`${h.key}/`));
    if (!home) return other;
    const rest = parts(path).slice(home.at);
    const now = home.now.replace(/[\\/]+$/, "");
    return rest ? now + (windows(now) ? rest.replace(/\//g, "\\") : rest) : home.now;
  };
}

/** Of some folders, those that are in none of the others, as they came. @param {Iterable<string>} folders @returns {string[]} */
export function outermost(folders) {
  /** @type {string[]} */
  let kept = [];
  for (const folder of folders) {
    if (kept.some((k) => pathsThere([{ was: k, now: k }])(folder, null) !== null)) continue;
    const here = pathsThere([{ was: folder, now: folder }]);
    kept = [...kept.filter((k) => here(k, null) === null), folder];
  }
  return kept;
}
