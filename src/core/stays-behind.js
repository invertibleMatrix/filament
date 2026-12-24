// @ts-check
// What a copy of a project to another machine leaves behind unless the person ticks it (the owner's of 12-23): what its
// own program makes anew there — an engine's import cache, a build's output, a package manager's downloads. Each is
// known by its project's own files beside it, or by what stands in it, never by its name alone: a folder called
// `Library` or `Temp` with no Unity project around it is the person's. Pure: the scan (services/move/scan.js) reads the
// folders and asks here; what git tracks goes whatever this says.

/**
 * One rule: in a folder that holds `beside`, each folder `folders` names stays, for `why`.
 * @typedef {{ kind: string, beside: (names: ReadonlySet<string>) => boolean, folders: readonly string[], why: string,
 *   file?: string }} Rule  `file`: a file under the folder that must be there too, for a rule its names alone leave open
 */

/** Whether a folder holds a file whose name ends so. @param {string} end */
const ending = (end) => (/** @type {ReadonlySet<string>} */ names) => [...names].some((n) => n.toLowerCase().endsWith(end));
/** Whether a folder holds one of these. @param {string[]} any */
const holding = (...any) => (/** @type {ReadonlySet<string>} */ names) => any.some((n) => names.has(n));

/** @type {readonly Rule[]} */
const RULES = Object.freeze([
  {
    kind: "unity",
    beside: (names) => names.has("Assets") && names.has("ProjectSettings"),
    file: "ProjectSettings/ProjectVersion.txt",
    folders: ["Library", "Temp", "Obj", "Logs", "MemoryCaptures", "Build", "Builds"],
    why: "Unity makes it again",
  },
  { kind: "unreal", beside: ending(".uproject"), folders: ["DerivedDataCache", "Intermediate"], why: "Unreal makes it again" },
  { kind: "unreal", beside: ending(".uplugin"), folders: ["Intermediate"], why: "Unreal makes it again" },
  { kind: "godot", beside: holding("project.godot"), folders: [".godot", ".import"], why: "Godot makes it again" },
  { kind: "node", beside: holding("package.json"), folders: ["node_modules"], why: "the package manager downloads it again" },
  { kind: "rust", beside: holding("Cargo.toml"), folders: ["target"], why: "Cargo builds it again" },
  {
    kind: "gradle",
    beside: holding("build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts"),
    folders: [".gradle", "build"],
    why: "Gradle makes it again",
  },
  {
    kind: "xcode",
    beside: (names) => ending(".xcodeproj")(names) || ending(".xcworkspace")(names) || names.has("Package.swift"),
    folders: ["DerivedData"],
    why: "Xcode makes it again",
  },
]);

/** The names a rule may leave behind, in lower case: what git's list of a repository is read for. */
export const STAYS_NAMES = Object.freeze(new Set([...RULES.flatMap((r) => r.folders.map((f) => f.toLowerCase())), "__pycache__"]));

/**
 * The folders of a folder that may stay behind, by what stands beside them: each with the file its rule asks for too.
 * `names`: every name in the folder; `folders`: those of its folders. Windows and macOS name a folder in any case.
 * @param {ReadonlySet<string>} names @param {readonly string[]} folders
 * @returns {Map<string, { kind: string, why: string, file: string }>}
 */
export function staysIn(names, folders) {
  /** @type {Map<string, { kind: string, why: string, file: string }>} */
  const out = new Map();
  for (const r of RULES) {
    const wanted = new Set(r.folders.map((f) => f.toLowerCase()));
    const here = folders.filter((f) => wanted.has(f.toLowerCase()) && !out.has(f));
    if (here.length && r.beside(names)) for (const f of here) out.set(f, { kind: r.kind, why: r.why, file: r.file || "" });
  }
  return out;
}

/** What stays for another reason than that its program makes it anew: it is missing there until it is sent. */
export const MISSED = Object.freeze(["secret", "worktree", "copies", "left"]);
/**
 * What stays as git ignores it, in a project that is in git (the owner's of 12-25, whose builds of 25 GB went along):
 * nothing says whether a program makes it again, so each is named with its size.
 */
export const IGNORED = "ignored";
/** …and the tick that sends all of it, among the paths a move takes: no path, which begins with its folder's key. */
export const TAKE_IGNORED = ":ignored";
/** Whether what stays is made again on the other machine. @param {string} kind  as the scan says it */
export const madeAgain = (kind) => kind !== IGNORED && !MISSED.includes(kind);

/** The mark a program puts in a folder it can make again (bford.info/cachedir): the first bytes of its CACHEDIR.TAG. */
export const CACHE_TAG = "CACHEDIR.TAG";
export const CACHE_SIGNATURE = "Signature: 8a477f597d28d172789f06886806bc55";

/**
 * Why a folder may stay behind by what stands in it, or null: a Python environment, whose paths are this machine's; a
 * folder of Python's compiled files alone; one its program marked as a cache (`CACHE_TAG`, whose first bytes the scan
 * reads). @param {string} name  the folder's @param {ReadonlySet<string>} names  what stands in it
 * @returns {{ kind: string, why: string, tag?: true } | null}
 */
export function staysAs(name, names) {
  if (names.has("pyvenv.cfg")) return { kind: "python", why: "Python makes it again, with this machine's paths in it" };
  if (name === "__pycache__" && [...names].every((n) => /\.py[co](?:\.\d+)?$/.test(n))) return { kind: "python", why: "Python makes it again" };
  if (names.has(CACHE_TAG)) return { kind: "cache", why: "its program marked it as a cache", tag: true };
  return null;
}
