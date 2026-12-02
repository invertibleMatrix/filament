// @ts-check
// The filesystem fence for the tools Filament runs on a model's behalf: a path may only resolve inside its root.
// Lexical containment AND real-path containment (a symlink or junction inside the root must not lead outside it),
// case-insensitive on Windows. A path that does not exist yet is checked where it lands: through its deepest part that
// is there, and through a link to nothing yet on its way — its last part's too, where a write makes the file it names.
// Inside it, what another machine's agents never read (`keptFromAgents`): a repository's own `.git` and a credentials
// folder, by the path's names and where the filesystem resolves it — one rule for every door their reads go through.
import { constants, existsSync, lstatSync, readdirSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { basename, resolve, dirname, join, parse, relative, sep } from "node:path";
import { credentialFolderOf } from "../../core/secret-files.js";

/** The error a tool shows the model as its result line; a refused path reads like any other tool failure. */
export class HandError extends Error {}

const normCase = (/** @type {string} */ x) => (process.platform === "win32" ? String(x).toLowerCase() : x);
const contained = (/** @type {string} */ x, /** @type {string} */ base) => {
  const a = normCase(x);
  const b = normCase(base.endsWith(sep) ? base : base + sep);
  return a === normCase(base) || a.startsWith(b);
};
/**
 * A drive-relative path (`C:x`) as the shell the hands start in the root reads it: from that drive's current folder,
 * which on the root's own drive is the root and on another is the drive's root. `resolve` reads it from Filament's own
 * folder where that is on the drive, a place the model never named.
 * @param {string} rootAbs @param {string} p
 */
const fromItsDrive = (rootAbs, p) => {
  const m = process.platform === "win32" ? /^([a-z]):(?![\\/])/i.exec(p) : null;
  return m && m[1].toLowerCase() !== rootAbs.slice(0, 1).toLowerCase() ? `${m[1]}:\\${p.slice(2)}` : p;
};
/** Where `p` lands from `rootAbs`, before the fence asks whether it may. @param {string} rootAbs @param {unknown} p */
const landing = (rootAbs, p) => resolve(rootAbs, fromItsDrive(rootAbs, String(p ?? "").replace(/\0/g, "")));

/**
 * The file `p` names from `root`, absolute, as the hands land it and with the case it was said in: what a call says it
 * writes before it runs (the loop's `edits`). It refuses nothing. @param {string} root @param {unknown} p
 */
export const landingOf = (root, p) => landing(resolve(root), p);

/**
 * The file `p` names inside `root` as one key, as the hands resolve it and the fence compares it: two spellings of one
 * file — `./a.txt`, `A.TXT` on Windows, `Q:a.txt` beside `Q:\a.txt` on another drive than the root's — are one key.
 * It refuses nothing. @param {string} root @param {unknown} p
 */
export const fileKey = (root, p) => normCase(landing(resolve(root), p));

/**
 * A name that opens a repository's `.git`, by the names Windows opens it by too (agent/tools.js `GIT_SEGMENT`): with
 * trailing dots or spaces, by its short name (`GIT~1`), or as a stream of the folder.
 */
const GIT_NAME = /^(?:\.git|git~\d+)[. ]*(?::.*)?$/i;

/** Windows' `\\?\` before a long path: the fence compares paths without it. */
const LONG_PREFIX = /^\\\\\?\\(?=[A-Za-z]:)/;
/** How many links to nothing yet one path may lead through: more than any system follows (Windows 63, Linux 40, macOS 32), so a path past it opens nowhere. */
const LINK_HOPS = 64;

/**
 * Where the filesystem resolves a path that is there (`realpathSync.native`: a link on its way at what it opens, and on
 * Windows a short name at its long one); link by link (`realpathSync`) on a drive whose system cannot say. Throws where
 * it is not there. @param {string} p
 */
const realOf = (p) => {
  try {
    return realpathSync.native(p).replace(LONG_PREFIX, "");
  } catch (/** @type {any} */ e) {
    if (e?.code === "ENOENT" || e?.code === "ENOTDIR" || e?.code === "ELOOP") throw e;
    return realpathSync(p);
  }
};

/**
 * Where a link's target `to` leads, read from its folder `from` where the filesystem resolves it; `spelled`, that folder
 * as the path spells it. Null where Windows could read it from another folder: a target that climbs (`..`), or names a
 * drive or its root without the other, Windows reads from the folder as the path spells it past a junction and from
 * where it is past a symlink, which nothing here tells apart.
 * @param {string} to @param {string} from @param {string} spelled
 */
const linkLeads = (to, from, spelled) => {
  const t = to.replace(LONG_PREFIX, "");
  const whole = /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(t);
  if (process.platform === "win32" && !whole && (/^(?:[a-z]:|[\\/])/i.test(t) || t.split(/[\\/]+/).includes("..")) && normCase(from) !== normCase(spelled)) return null;
  return resolve(from, t);
};

/**
 * Where a path lands as the filesystem opens or makes it: through its deepest part that is there (`realOf`), and on
 * through a link to nothing yet on its way — its last part's too, which a write makes where the link leads —, the link
 * read from its own folder (`linkLeads`). As written where none of it is there; null where its links lead on past
 * LINK_HOPS, or where Windows could read one from another folder.
 * @param {string} abs @returns {string | null}
 */
const landsAt = (abs) => {
  let path = abs;
  for (let hops = 0; hops <= LINK_HOPS; hops++) {
    /** @type {string[]} */
    const rest = [];
    let probe = path;
    let to = "";
    for (;;) {
      try {
        return join(realOf(probe), ...rest);
      } catch {}
      // Not there, or a link to nothing (or round a loop), which the walk follows rather than passes.
      try {
        to = readlinkSync(probe);
        break;
      } catch {}
      if (dirname(probe) === probe) return path;
      rest.unshift(basename(probe));
      probe = dirname(probe);
    }
    let from = dirname(probe);
    try {
      from = realOf(from);
    } catch {}
    const leads = linkLeads(to, from, dirname(probe));
    if (leads === null) return null;
    path = join(leads, ...rest);
  }
  return null;
};

/**
 * A path where the filesystem itself resolves it (`realpathSync.native`: a link on its way at what it opens, and on
 * Windows a short name at its long one), through its deepest part that is there and through a link to nothing yet on its
 * way (`landsAt`); as written where none of it is, or where its links cannot be followed to their end.
 * @param {string} abs
 */
export const resolvedPath = (abs) => landsAt(abs) ?? abs;

/**
 * Whether a path names a share (`\\host\share`, `//host/share`) on Windows: a look at one goes out over the network to
 * that host, so what judges a path by its words never asks the disk of one. `\\?\C:\…` and `\\.\C:\…` are this
 * computer's own disk. @param {string} p
 */
export const sharePath = (p) => process.platform === "win32" && /^[\\/]{2}(?![?.][\\/][a-z]:)/i.test(p);

/** What `keptFromAgents` says of a path in Filament's own data folder (`keepFromAgents`). */
export const FILAMENT_KEPT = "filament-data";
/** Filament's own folders, as `keepFromAgents` was told them: each kept whole, by its long name and where it resolves, while any teller holds it. @type {Map<string, { real: string, n: number }>} */
const filamentFolders = new Map();
/**
 * Filament's data folder kept from another machine's agents (s0d): the owner key, secret.key, its config, the devices
 * paired and the machines it reaches — what turns a reader into this computer's owner. Told once Filament knows its
 * folder (server.js); the answer lets go of it, as a stop does, and a folder two servers in one process were told is
 * kept until both let go. @param {string} dir @returns {() => void}
 */
export function keepFromAgents(dir) {
  const d = resolve(dir);
  const had = filamentFolders.get(d);
  filamentFolders.set(d, { real: had?.real ?? resolvedPath(d), n: (had?.n ?? 0) + 1 });
  let gone = false;
  return () => {
    const k = filamentFolders.get(d);
    if (gone || !k) return;
    gone = true;
    if (--k.n <= 0) filamentFolders.delete(d);
  };
}
/** Filament's own folders kept from another machine's agents, as `keepFromAgents` was told them, and where each resolves. */
export const keptFolders = () => [...filamentFolders].flatMap(([d, { real }]) => (real === d ? [d] : [d, real]));
/**
 * Whether a path is in Filament's own data folder (`keepFromAgents`), by its names and, on this computer's disk, where
 * the filesystem resolves it: the one place another machine's agents never touch, whatever their mode (s0d).
 * @param {string} abs
 */
export const inFilamentFolder = (abs) => {
  const folders = keptFolders();
  if (!folders.length) return false;
  if (folders.some((d) => contained(abs, d))) return true;
  if (sharePath(abs)) return false;
  const real = resolvedPath(abs);
  return folders.some((d) => contained(real, d));
};
/**
 * Whether a file found below `dir` is in Filament's own data folder, judged where the filesystem resolves `dir`: the
 * search of a chat of theirs that goes where it says (Auto) reports nothing of it. @param {string} dir
 * @returns {(file: string) => boolean}
 */
export function filamentBelow(dir) {
  const at = resolve(dir);
  const real = sharePath(at) ? at : resolvedPath(at);
  return (file) => {
    const f = resolve(file);
    return keptFolders().some((d) => contained(f, d) || contained(join(real, relative(at, f)), d));
  };
}

/**
 * `keptFromAgents` by a path's names alone, as they stand: Filament's own data folder (`keepFromAgents`), a
 * credentials folder anywhere in it, or `.git` below the folder of `bases` that holds it most closely — a worktree
 * Filament keeps inside its repository's `.git` (`filament-worktrees`) is a folder like any other, read below itself.
 * @param {string} p @param {readonly string[]} bases
 */
const keptByNames = (p, bases) => {
  if (keptFolders().some((d) => contained(p, d))) return FILAMENT_KEPT;
  const cred = credentialFolderOf(p);
  if (cred) return cred;
  const base = bases.filter((b) => contained(p, b)).sort((a, b) => b.length - a.length)[0];
  return (base === undefined ? p : relative(base, p)).split(/[\\/]+/).some((n) => GIT_NAME.test(n)) ? ".git" : "";
};

/**
 * What a path is in that another machine's agents never read, in a folder they read: ".git" — a repository's own folder,
 * whose config may hold a remote's URL with a token in it —, or the credentials folder's name (core/secret-files.js);
 * "" where it is in neither. Judged by the path's names and again where the filesystem resolves it, so a link inside the
 * folder, or a short name, opens nothing its own name would not. One rule for every door a caller of theirs without
 * Full control reads through: a command read as only reading (read-only-commands.js, read-only-powershell.js), the file
 * route (http/admin/remote.js `agentFileRefusal`), the loop's read, grep and glob (hands.js), a coding agent's read or
 * search (app/agent-permits.js `readPast`) and Filament's MCP Glob and Grep (http/mcp.js).
 * @param {string} path  whole
 * @param {readonly string[]} bases  the folders the caller reads: its working folder and the folders added to it
 */
export function keptFromAgents(path, bases) {
  const abs = resolve(path);
  return keptByNames(abs, bases.map((b) => resolve(b))) || keptByNames(resolvedPath(abs), bases.map((b) => resolvedPath(resolve(b))));
}

/**
 * Whether a path is in a repository's own .git folder — `keptFromAgents`'s rule for it alone, by the path's names from
 * the folder it is in and again where the filesystem resolves it —, whoever reads: an attachment's contents leave for
 * another conversation, maybe another machine (app/agent/attach.js).
 * @param {string} path  whole @param {readonly string[]} bases  the folders the caller reads
 */
export function inGitFolder(path, bases) {
  const abs = resolve(path);
  /** @param {string} p @param {string[]} bs */
  const named = (p, bs) => {
    const base = bs.filter((b) => contained(p, b)).sort((a, b) => b.length - a.length)[0];
    return (base === undefined ? p : relative(base, p)).split(/[\\/]+/).some((n) => GIT_NAME.test(n));
  };
  return named(abs, bases.map((b) => resolve(b))) || named(resolvedPath(abs), bases.map((b) => resolvedPath(resolve(b))));
}

/** What `keptFromAgents` found, in words. @param {string} kept */
export const keptWords = (kept) => (kept === ".git" ? "a repository's own .git folder" : kept === FILAMENT_KEPT ? "Filament's data folder" : `a credentials folder (${kept})`);
/** Why a read of `asked` is refused another machine's agents, in words. @param {string} asked  as named @param {string} kept  `keptFromAgents`'s */
export const keptRefusal = (asked, kept) =>
  kept === FILAMENT_KEPT
    ? `another machine's agents never read Filament's data folder, which holds its owner key; ${asked} is in it`
    : `another machine's agents never read ${kept === ".git" ? "a repository's own .git folder" : "a credentials folder"}; ${asked} is in ${kept === ".git" ? "one" : kept}`;

/**
 * Whether a file found under `dir` — by a walk that follows no link, so each lies where its names say — is kept from
 * another machine's agents (`keptFromAgents`), `dir` resolved once for them all.
 * @param {string} dir  the folder walked, itself judged already @param {readonly string[]} bases
 * @returns {(file: string) => boolean}
 */
export function keptBelow(dir, bases) {
  const at = resolve(dir);
  const real = resolvedPath(at);
  const realBases = bases.map((b) => resolvedPath(resolve(b)));
  return (file) => !!keptByNames(join(real, relative(at, resolve(file))), realBases);
}

/** How many folders `holdsKept` looks through before it says it cannot tell. */
const HOLDS_MAX = 5000;
/** Whether a path is a folder, through a link where it is one. @param {string} p */
const isFolder = (p) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/**
 * Whether the tree under `dir` holds what another machine's agents never read (`keptFromAgents`), for a command that
 * reads every file below a folder: where, by its path, at the first found; "many" past `HOLDS_MAX` folders, too many to
 * tell here; null for none. Nearest folders first, so a repository's own `.git` is found at once. A link is judged by
 * where it leads; a folder's link is walked into with `follow`, as Windows PowerShell's recursion walks it, each folder
 * once by its real path, and left as grep's and rg's walks leave it without. Folders alone: the `.git` a worktree has is
 * a file that names its git folder and holds no config, and a search of a worktree, or of a copy, would ask every time
 * for it. `deep` false: a listing of `dir` alone read file by file, so its links to what is no folder alone. `hidden`:
 * whether the walk goes into a folder whose name starts with `.` — by the folder it is in, its real path, and its name —,
 * for a command whose own walk passes over hidden names (rg's); without it, into every one.
 * @param {string} dir @param {readonly string[]} bases
 * @param {{ deep?: boolean, follow?: boolean, hidden?: (folder: string, name: string) => boolean }} [o]
 * @returns {{ kept: string, at: string } | "many" | null}
 */
export function holdsKept(dir, bases, { deep = true, follow = false, hidden } = {}) {
  const realBases = bases.map((b) => resolvedPath(resolve(b)));
  const todo = [resolvedPath(resolve(dir))];
  const seen = new Set(todo.map(normCase));
  for (let i = 0; i < todo.length; i++) {
    if (i >= HOLDS_MAX) return "many";
    /** @type {import("node:fs").Dirent[]} */
    let entries;
    try {
      entries = readdirSync(todo[i], { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.isFile() || (hidden && e.name.startsWith(".") && !hidden(todo[i], e.name))) continue;
      const p = join(todo[i], e.name);
      const link = e.isSymbolicLink();
      if (!deep && !link) continue;
      const to = link ? resolvedPath(p) : p;
      const folder = link ? (follow || !deep) && isFolder(to) : e.isDirectory();
      if (!deep && folder) continue;
      const kept = keptByNames(to, realBases);
      if (kept) return { kept, at: p };
      if (deep && folder && !seen.has(normCase(to))) {
        seen.add(normCase(to));
        todo.push(to);
      }
    }
  }
  return null;
}

/**
 * The absolute path of `p` inside `root`; a HandError when it is not inside. `reads`: the folders a read may also land
 * in (`loop.addedFolders`, HarnessV4_Overnight_Plan OV-D22; a run that only reads, its repository's worktrees too — the
 * owner's of 11-09), each held to the same two tests; a caller that writes passes none. `theirs`: the read is for
 * another machine's agents without Full control, and a path inside that `keptFromAgents` names is refused too, its
 * error's `kept` saying what it is in.
 * @param {string | null | undefined} root
 * @param {unknown} p
 * @param {{ fenced?: boolean, reads?: readonly string[], theirs?: boolean }} [o]
 * @returns {string}
 */
export function resolveInside(root, p, o = {}) {
  return judged(root, p, o).abs;
}

/**
 * `resolveInside`'s judgement: the path as named, and where it lands (`landsAt`) — as named, unfenced.
 * @param {string | null | undefined} root @param {unknown} p
 * @param {{ fenced?: boolean, reads?: readonly string[], theirs?: boolean }} [o]
 * @returns {{ abs: string, real: string }}
 */
function judged(root, p, { fenced = true, reads = [], theirs = false } = {}) {
  if (!root) throw new HandError("no folder is configured for this session's file tools");
  const rootAbs = resolve(root);
  if (!existsSync(rootAbs)) throw new HandError(`the hands root does not exist: ${root}`);
  const abs = landing(rootAbs, p);
  if (!fenced) {
    // A chat of theirs that reads where it says (Auto, where their device may run without asking) never reads
    // Filament's data folder all the same (s0d).
    if (theirs && inFilamentFolder(abs)) throw Object.assign(new HandError(keptRefusal(`"${p}"`, FILAMENT_KEPT)), { kept: FILAMENT_KEPT });
    return { abs, real: abs };
  }
  /** @param {string} base */
  const lexically = (base) => contained(abs, resolve(base));
  const bases = [rootAbs, ...reads];
  // A path outside is refused by its words, before the disk is asked: a drive or a share that is not there is never
  // looked for.
  if (!bases.some(lexically)) throw new HandError(`"${p}" resolves outside the allowed task folder${reads.length ? " and the folders added to it" : ""}`);
  const real = landsAt(abs);
  if (real === null) throw new HandError(`"${p}" leads through links Filament cannot follow to their end, which may reach outside the allowed task folder`);
  /** @param {string} base */
  const really = (base) => {
    const at = existsSync(base) ? landsAt(resolve(base)) : null;
    return at !== null && contained(real, at);
  };
  // A drive's root is its own parent: an added folder on a drive that is gone has nothing above it that exists.
  if (!bases.some(really)) throw new HandError(existsSync(parse(abs).root) ? `"${p}" reaches outside the allowed task folder through a link` : `"${p}" is on a drive or share that is not there`);
  const kept = theirs ? keptFromAgents(abs, bases) : "";
  if (kept) throw Object.assign(new HandError(keptRefusal(`"${p}"`, kept)), { kept });
  return { abs, real };
}

/** A write's open where the last part of its path is no link: fs's "w", and on POSIX through no link put there since. */
const NO_LINK_LAST = constants.O_NOFOLLOW ? constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW : "w";

/**
 * Where and how a write opens the file `p` names inside `root` (fs's `flag`), judged again as it is about to
 * (`resolveInside`): a write that waited for its turn lands where the fence finds it does now, never through a link put
 * on its way meanwhile. A last part that is a link is opened where the link leads, judged, not through the link, which
 * could be turned elsewhere since; the last part it opens is no link, and on POSIX it opens as none (O_NOFOLLOW), so a
 * link put there after this look fails the write. Windows has no such flag: a link put on the way between this look and
 * the open is followed. Unfenced (Full Access), as named, as fs's "w".
 * @param {string | null | undefined} root @param {unknown} p @param {{ fenced?: boolean }} [o]
 * @returns {{ path: string, flag: string | number }}
 */
export function writeTarget(root, p, { fenced = true } = {}) {
  const { abs, real } = judged(root, p, { fenced });
  if (!fenced) return { path: abs, flag: "w" };
  let link = false;
  try {
    link = !!lstatSync(abs, { throwIfNoEntry: false })?.isSymbolicLink();
  } catch {}
  return { path: link ? real : abs, flag: NO_LINK_LAST };
}

/** How deep `markdownUnder` reads a folder's subfolders, how many files it lists at most, how many entries it looks at. */
const LISTED_DEPTH = 8;
export const LISTED_MAX = 200;
const LISTED_LOOKS = 2000;
/**
 * The Markdown files under a folder (agent/instructions.js: an instruction list's entry that names a folder, as
 * `.claude/rules` holds Claude Code's rules): each `.md` file in it and its subfolders, linked ones too, by its path from
 * it with `/`, each folder's names in code-unit order, so every system lists them alike — LISTED_DEPTH folders deep,
 * LISTED_MAX files and LISTED_LOOKS entries looked at, at most: a link into a large tree costs no more. Null where it
 * is no folder. @param {string} abs @returns {string[] | null}
 */
export function markdownUnder(abs) {
  try {
    if (!statSync(abs).isDirectory()) return null;
  } catch {
    return null;
  }
  /** @type {string[]} */
  const out = [];
  let looks = 0;
  /** @param {string} dir @param {string} rel @param {number} depth */
  const walk = (dir, rel, depth) => {
    /** @type {string[]} */
    let names = [];
    try {
      names = readdirSync(dir).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    } catch {
      return;
    }
    for (const name of names) {
      if (out.length >= LISTED_MAX || ++looks > LISTED_LOOKS) return;
      const path = join(dir, name);
      const r = rel ? `${rel}/${name}` : name;
      try {
        const st = statSync(path);
        if (st.isDirectory()) {
          if (depth < LISTED_DEPTH) walk(path, r, depth + 1);
        } else if (st.isFile() && name.toLowerCase().endsWith(".md")) out.push(r);
      } catch {}
    }
  };
  walk(abs, "", 0);
  return out;
}
