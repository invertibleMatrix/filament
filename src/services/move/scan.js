// @ts-check
// A folder read for a move to another machine: every file, folder and link in it, what stays behind and why, and what
// cannot go. Runs in the copier's own process (copier.js) and writes each row to the source's database (source.js) as it
// goes, so a million files are held on disk and not in memory. What a program makes again stays where its project's own
// files say so (core/stays-behind.js), a secret's file by its name (core/secret-files.js), and in a repository whatever
// git ignores — but what git tracks goes always, and what the person ticked (`take`).
import { execFile, spawn } from "node:child_process";
import { open, lstat, readdir, readlink, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { foldedPath, foldsNames, linkStays } from "../../core/move-wire.js";
import { CACHE_SIGNATURE, CACHE_TAG, IGNORED, STAYS_NAMES, TAKE_IGNORED, staysAs, staysIn } from "../../core/stays-behind.js";
import { secretFileOf } from "../../core/secret-files.js";

/** What an entry is. */
export const FILE = 0;
export const FOLDER = 1;
export const LINK = 2;
/** One that stood as the project went to another machine and stands no more, in a list of what changed since. */
export const GONE = 3;
/** Why what git ignores stays. */
const UNKEPT = Object.freeze({ kind: IGNORED, why: "git ignores it" });
/** How many folders are read at once: more than the system's own readers gains nothing. */
const AT_ONCE = 16;
/** How many of one folder's entries are looked at together: a folder of a million is stopped, and held, a lot at a time. */
const LOT = 256;

/**
 * A path as the system opens it whatever its length: Windows holds 260 characters to a path that does not say so.
 * @param {string} p
 */
export const longPath = (p) => (process.platform === "win32" && !p.startsWith("\\\\") ? `\\\\?\\${resolve(p)}` : p);
/** A path as this system tells it from another. */
const told = foldsNames(process.platform) ? foldedPath : (/** @type {string} */ p) => p;
/** A file's run and write marks as they travel. Windows has a read-only mark alone. @param {number} mode */
export const modeOf = (mode) => (process.platform === "win32" ? (mode & 0o200 ? 0o644 : 0o444) : mode & 0o777);

/** What a link says, and where that leads from its own folder, as a list has it. @param {string} full @param {string} said */
export function leadsTo(full, said) {
  const plain = said.replace(/^\\\\\?\\/, "");
  const from = isAbsolute(plain) ? relative(dirname(full), plain) : plain;
  return { plain, target: (process.platform === "win32" ? from.replaceAll("\\", "/") : from).replace(/\/+$/, "") || "." };
}

/**
 * A root to read: its key in every path, its folder here, and `whole` where nothing of it is weighed — a chat's own
 * package, which has no project's rules; `byGit`: git brings what it tracks of it, which is told apart (`onTracked`), and
 * its own folder is passed over.
 * @typedef {{ key: string, path: string, whole?: boolean, byGit?: boolean }} Root
 * An entry as the scan hands it on. `size` is a file's; `target` a link's, from its own folder; a link to a folder has
 * mode 1; `out`: why it could go nowhere, of a link that came with the project all the same.
 * @typedef {{ path: string, kind: number, size: number, mtime: number, ctime: number, mode: number, target: string | null, out?: string }} Entry
 * The git that says what is tracked: its program, what every call says first, its environment.
 * @typedef {{ program: string, before: string[], env: Record<string, string> }} Git
 * What stays: a file or a folder, by its project's rule or as a secret.
 * @typedef {{ path: string, kind: string, why: string, folder: boolean }} Stay
 * What is left behind on purpose: by the person (its path alone), or for a reason of its own (another worktree of the
 * repository, which none of the chats works in). @typedef {string | { path: string, kind: string, why: string }} Left
 */

/**
 * The files git tracks in a repository that a rule could leave behind, read once where a rule first asks. No git, or no
 * repository: none.
 * @param {string} at  a folder in the repository @param {Git | null} git
 */
function repositoryAt(at, git) {
  /** @type {Promise<string[]> | null} */
  let list = null;
  /** @type {Promise<ReadonlySet<string>> | null} */
  let without = null;
  /** The files git lists that are wanted. @param {string[]} args @param {(path: string) => boolean} wanted */
  const listed = (args, wanted) =>
    new Promise((/** @type {(paths: string[]) => void} */ done) => {
      if (!git) return done([]);
      const c = spawn(git.program, [...git.before, "ls-files", "-z", ...args], { cwd: at, env: git.env, stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
      /** @type {string[]} */
      const kept = [];
      let held = "";
      c.stdout.setEncoding("utf8");
      c.stdout.on("data", (/** @type {string} */ d) => {
        const parts = (held + d).split("\0");
        held = parts.pop() || "";
        for (const p of parts) if (wanted(p)) kept.push(p);
      });
      c.once("error", () => done([]));
      c.once("close", (code) => done(code === 0 ? kept : []));
    });
  const read = () => listed([], (p) => p.split("/").some((n) => STAYS_NAMES.has(n.toLowerCase())) || !!secretFileOf(p));
  /** @type {Promise<ReadonlySet<string>> | null} */
  let all = null;
  return {
    at,
    /** Whether git tracks one, whatever it is. @param {string} rel */
    holds: async (rel) => (await (all ??= listed([], () => true).then((l) => new Set(l.map(told))))).has(told(rel)),
    /** Whether git ignores one, by its own path: what is in a folder it ignores is named by that folder alone. @param {string} rel */
    ignores: async (rel) => (await (without ??= listed(["-o", "-i", "--exclude-standard", "--directory", "--no-empty-directory"], () => true).then((all) => new Set(all.map((p) => told(p.replace(/\/$/, ""))))))).has(told(rel)),
    /** The tracked files under a folder of it, named by a rule (`rel`, from `at`). @param {string} rel */
    under: async (rel) => (await (list ??= read())).filter((p) => told(p).startsWith(told(`${rel}/`))),
    /** Whether it tracks a file a rule holds for a secret's. @param {string} rel */
    tracks: async (rel) => (await (list ??= read())).some((p) => told(p) === told(rel)),
    /** The tracked files under a folder no rule names (a Python environment, a marked cache). @param {string} rel */
    inside: (rel) =>
      new Promise((/** @type {(paths: string[]) => void} */ done) => {
        if (!git) return done([]);
        execFile(git.program, [...git.before, "ls-files", "-z", "--", rel], { cwd: at, env: git.env, maxBuffer: 256 * 1024 * 1024, windowsHide: true }, (e, out) => done(e ? [] : String(out).split("\0").filter(Boolean)));
      }),
  };
}

/** Whether a folder's CACHEDIR.TAG is one: its first bytes say so. @param {string} folder */
async function marked(folder) {
  let fd;
  try {
    fd = await open(longPath(join(folder, CACHE_TAG)), "r");
    const b = Buffer.alloc(CACHE_SIGNATURE.length);
    const { bytesRead } = await fd.read(b, 0, b.length, 0);
    return b.toString("latin1", 0, bytesRead) === CACHE_SIGNATURE;
  } catch {
    return false;
  } finally {
    await fd?.close();
  }
}

/**
 * Read the roots. Every entry, stay and trouble is handed on as it is found; the folders that stay are measured after,
 * so the rest is known first.
 * @param {{ roots: readonly Root[], take?: readonly string[], leave?: readonly Left[], works?: readonly string[], git?: Git | null,
 *   went?: (path: string) => boolean, measure?: boolean, gits?: boolean, onRepository?: (path: string) => void, signal: AbortSignal, onEntry: (e: Entry) => void, onTracked?: (path: string) => void, onStay: (s: Stay) => void, onTrouble: (path: string, why: string) => void,
 *   onMeasure: (path: string, files: number, bytes: number) => void, onRead?: () => void }} o
 *   `take`: what stays by a rule and goes all the same; `leave`: what is left behind besides; `works`: the folders the
 *   chats work in, which no rule leaves behind; `git`: the git that says what is tracked, and what it ignores; `went`:
 *   whether one went along as the project came here, so it goes back however git takes it; `onRead`: every entry is
 *   read; `measure`: what stays is measured then; `gits` false: what git keeps of its own is passed over,
 *   and `onRepository` told the folder it is in
 */
export async function scanRoots({ roots, take = [], leave = [], works = [], git = null, went = () => false, measure = false, gits = true, onRepository = () => {}, signal, onEntry, onTracked = () => {}, onStay, onTrouble, onMeasure, onRead = () => {} }) {
  const taken = new Set(take);
  const left = new Map(leave.map((l) => (typeof l === "string" ? [l, { kind: "left", why: "you left it here" }] : [l.path, { kind: l.kind, why: l.why }])));
  const everything = taken.has(TAKE_IGNORED);
  /** One folder to read. `out`: git ignores it, and it is read for a folder in it that a chat works in. @typedef {{ root: Root, rel: string, whole: boolean, out?: boolean, repo: ReturnType<typeof repositoryAt>, list?: import("node:fs").Dirent[] }} Todo */
  /** @type {Todo[]} */
  const todo = [];
  /** @type {{ path: string, at: string }[]} */
  const measured = [];
  const at = (/** @type {Root} */ r, /** @type {string} */ rel) => (rel ? join(r.path, rel) : r.path);
  const pathOf = (/** @type {Root} */ r, /** @type {string} */ rel) => `${r.key}/${rel}`;

  /** Of the roots git brings, the repository each is. @type {Map<Root, ReturnType<typeof repositoryAt>>} */
  const brought = new Map();
  /** Whether git brings one, which is then said. @param {Root} root @param {string} rel */
  const byGit = async (root, rel) => {
    const is = (await brought.get(root)?.holds(rel)) === true;
    if (is) onTracked(pathOf(root, rel));
    return is;
  };
  /** One file, by its own look at the disk. @param {Root} root @param {string} rel */
  const file = async (root, rel) => {
    const st = await lstat(longPath(at(root, rel)));
    await byGit(root, rel);
    if (st.isFile()) onEntry({ path: pathOf(root, rel), kind: FILE, size: st.size, mtime: st.mtimeMs, ctime: st.ctimeMs, mode: modeOf(st.mode), target: null });
    else onTrouble(pathOf(root, rel), "it is no ordinary file");
    return st.size;
  };
  /** A link, where it leads to a place inside its own root. @param {Root} root @param {string} rel */
  const link = async (root, rel) => {
    const full = at(root, rel);
    const { plain, target } = leadsTo(full, await readlink(longPath(full)));
    const out = !(await byGit(root, rel)) && !linkStays(pathOf(root, rel), target) ? `it links out of the project, to ${plain}` : "";
    if (out && !went(pathOf(root, rel))) return onTrouble(pathOf(root, rel), out);
    const st = await lstat(longPath(full));
    const dir = await stat(longPath(full)).then((s) => s.isDirectory(), () => false);
    onEntry({ path: pathOf(root, rel), kind: LINK, size: 0, mtime: st.mtimeMs, ctime: st.ctimeMs, mode: dir ? 1 : 0, target, ...(out ? { out } : {}) });
  };
  /** A folder left behind: what git tracks in it goes, with the folders on its way. @param {Todo} t @param {string} rel @param {{ kind: string, why: string }} s @param {string[]} tracked  from the repository's folder */
  const stays = async (t, rel, s, tracked) => {
    const path = pathOf(t.root, rel);
    onStay({ path, kind: s.kind, why: s.why, folder: true });
    const base = relative(t.root.path, t.repo.at).replaceAll("\\", "/");
    const went = new Set();
    for (const p of tracked) {
      const own = base ? `${base}/${p}` : p;
      const names = own.split("/");
      for (let n = rel.split("/").length; n < names.length; n++) {
        const dir = names.slice(0, n).join("/");
        if (went.has(dir)) continue;
        went.add(dir);
        onEntry({ path: pathOf(t.root, dir), kind: FOLDER, size: 0, mtime: 0, ctime: 0, mode: 0, target: null });
      }
      await file(t.root, own).then(() => went.add(own), () => {}); // deleted here, tracked still: git says so there too
    }
    measured.push({ path, at: at(t.root, rel) });
  };
  /** Its path from the repository that holds it. @param {Todo} t @param {string} rel */
  const inRepo = (t, rel) => relative(t.repo.at, at(t.root, rel)).replaceAll("\\", "/");

  /** One folder read: its rows, and the folders in it to read next. @param {Todo} t */
  const folder = async (t) => {
    /** @type {import("node:fs").Dirent[]} */
    let list;
    try {
      list = t.list ?? (await readdir(longPath(at(t.root, t.rel)), { withFileTypes: true }));
    } catch (/** @type {any} */ e) {
      // The root itself must be read; a folder in it gone since is nothing, any other failure keeps it here, named.
      if (!t.rel) throw e;
      if (e?.code !== "ENOENT") onTrouble(pathOf(t.root, t.rel), `it could not be read (${e?.code || e?.message || e})`);
      return;
    }
    const names = new Set(list.map((e) => e.name));
    const sub = (/** @type {string} */ n) => (t.rel ? `${t.rel}/${n}` : n);
    // A repository of its own answers for what is in it: a module's, a nested clone's.
    if (!t.whole && t.rel && names.has(".git")) t = { ...t, out: false, repo: repositoryAt(at(t.root, t.rel), git) };
    const folders = list.filter((e) => e.isDirectory()).map((e) => e.name);
    const byRule = t.whole ? new Map() : staysIn(names, folders);
    const here = t;
    for (let i = 0; i < list.length && !signal.aborted; i += LOT) await Promise.all(list.slice(i, i + LOT).map((e) => entry(here, e, sub(e.name), byRule)));
  };
  /** One of a folder's entries: its row, or why it stays. @param {Todo} t  its folder @param {import("node:fs").Dirent} e @param {string} rel @param {ReturnType<typeof staysIn>} byRule */
  const entry = async (t, e, rel, byRule) => {
    if ((!gits || (t.root.byGit && !t.rel)) && e.name === ".git") return onRepository(t.rel ? pathOf(t.root, t.rel) : t.root.key);
    const path = pathOf(t.root, rel);
    try {
      const leaves = taken.has(path) ? undefined : left.get(path);
      if (leaves) {
        onStay({ path, ...leaves, folder: e.isDirectory() });
        if (e.isDirectory()) measured.push({ path, at: at(t.root, rel) });
        else onMeasure(path, 1, (await lstat(longPath(at(t.root, rel)))).size);
        return;
      }
      const holds = works.some((w) => w === path || w.startsWith(`${path}/`));
      const out = !t.whole && !everything && !taken.has(path) && !works.includes(path) && (t.out || (await t.repo.ignores(inRepo(t, rel)))) && !went(path);
      if (out && !e.isDirectory() && !secretFileOf(rel)) {
        onStay({ path, ...UNKEPT, folder: false });
        return onMeasure(path, 1, (await lstat(longPath(at(t.root, rel)))).size);
      }
      if (e.name.includes("\ufffd") || !(/** @type {any} */ (e.name).isWellFormed?.() ?? true)) return onTrouble(path, "its name is no text another system could write");
      if (e.isSymbolicLink()) return await link(t.root, rel);
      if (!e.isDirectory() && !e.isFile()) {
        // A socket or a pipe holds nothing: the program that made it makes it again.
        onStay({ path, kind: "live", why: "a running program talks through it, and it holds nothing", folder: false });
        return onMeasure(path, 1, 0);
      }
      if (!e.isDirectory()) {
        const secret = t.whole || taken.has(path) ? "" : secretFileOf(rel);
        if (!secret || (await t.repo.tracks(inRepo(t, rel)))) return void (await file(t.root, rel));
        onStay({ path, kind: "secret", why: secret, folder: false });
        return onMeasure(path, 1, (await lstat(longPath(at(t.root, rel)))).size);
      }
      // git's own folder goes as it is, and so does everything under a folder the person ticked.
      const whole = t.whole || e.name === ".git" || taken.has(path);
      let inner;
      if (!whole && !holds) {
        const rule = byRule.get(e.name);
        if (rule && (!rule.file || (await stat(longPath(join(at(t.root, t.rel), rule.file))).then(() => true, () => false)))) return await stays(t, rel, rule, await t.repo.under(inRepo(t, rel)));
        const held = secretFileOf(`${rel}/-`);
        if (held.startsWith("in a credentials folder")) return await stays(t, rel, { kind: "secret", why: held }, await t.repo.inside(inRepo(t, rel)));
        inner = await readdir(longPath(at(t.root, rel)), { withFileTypes: true });
        const as = staysAs(e.name, new Set(inner.map((x) => x.name)));
        if (as && (!as.tag || (await marked(at(t.root, rel))))) return await stays(t, rel, as, await t.repo.inside(inRepo(t, rel)));
        // A repository of its own there is a project beside this one, not what this one makes: it goes, by its own rules.
        if (out && !inner.some((x) => x.name === ".git")) return await stays(t, rel, UNKEPT, []);
      }
      onEntry({ path, kind: FOLDER, size: 0, mtime: 0, ctime: 0, mode: 0, target: null });
      // What was just read of it is kept where few wait: a hundred thousand folders' lists are read again, not held.
      todo.push({ root: t.root, rel, whole, out: out && holds, repo: t.repo, ...(inner && todo.length < LOT ? { list: inner } : {}) });
    } catch (/** @type {any} */ err) {
      // Gone since its folder was read: nothing to say. Anything else keeps it here, named.
      if (err?.code !== "ENOENT") onTrouble(path, `it could not be read (${err?.code || err?.message || err})`);
    }
  };

  for (const root of roots) {
    const repo = repositoryAt(root.path, root.whole ? null : git);
    if (root.byGit) brought.set(root, repo);
    todo.push({ root, rel: "", whole: root.whole === true, repo });
  }
  await allOf(todo, folder, signal);
  onRead();
  if (!measure) return;
  // How much it is, for the person to weigh.
  await Promise.all(Array.from({ length: 2 }, async () => {
    for (let m; (m = measured.pop()) && !signal.aborted; ) {
      let files = 0;
      let bytes = 0;
      /** @type {string[]} */
      const dirs = [m.at];
      await allOf(dirs, async (d) => {
        const list = await readdir(longPath(d), { withFileTypes: true }).catch(() => []);
        await Promise.all(list.map(async (e) => {
          if (e.isDirectory()) return void dirs.push(join(d, e.name));
          if (!e.isFile()) return;
          const size = await lstat(longPath(join(d, e.name))).then((s) => s.size, () => 0);
          bytes += size; // added once it is known: many are read at a time
          files++;
        }));
      }, signal, 4);
      if (!signal.aborted) onMeasure(m.path, files, bytes);
    }
  }));
  signal.throwIfAborted();
}

/**
 * Every item of a list that grows as it is worked, `most` at a time; the first failure ends it.
 * @template T @param {T[]} todo @param {(t: T) => Promise<void>} work @param {AbortSignal} signal @param {number} [most]
 */
function allOf(todo, work, signal, most = AT_ONCE) {
  return new Promise((/** @type {(v?: unknown) => void} */ done, fail) => {
    let busy = 0;
    const next = () => {
      if (signal.aborted) return busy || fail(signal.reason);
      while (busy < most && todo.length) {
        busy++;
        work(/** @type {T} */ (todo.pop())).then(() => (busy--, next()), fail);
      }
      if (!busy && !todo.length) done();
    };
    next();
  });
}
