// @ts-check
// A repository that goes to another machine as files (services/move), on both its sides. Here (`goingWith`): the folders
// that go with the ones a family of chats works in — a repository's main folder, whose git folder holds its commits,
// index and stashes, and the linked worktrees they work in, which stay worktrees of it there —, what stays, and what is
// in the way, each in words. There (`gitThere`, before; `putRight`, once the folders stand): whether that machine's git
// can hold it, a branch of its own for what comes, as it opens (`branchOff`), and what git keeps of a machine put right — the paths worktrees and modules name each other by, what the
// drive can do, run marks and links Windows has none of, sign-ins in addresses —, each index told of its files. And on
// both (`stateOf`, `differs`): what git says of a working folder, so the two are known to read the same. Nothing here
// writes in the repository that is copied.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, realpathSync, statSync } from "node:fs";
import { chmod, lstat, mkdir, mkdtemp, open, readFile, readdir, rename, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, parse, posix, relative, resolve, win32 } from "node:path";
import { setImmediate as yieldTurn, setTimeout as sleep } from "node:timers/promises";
import { shortHash } from "../../core/hash.js";
import { copyFailure, foldedPath, foldsNames } from "../../core/move-wire.js";
import { removeFile, removeTree } from "../../files/remove-tree.js";
import { replaceFileSync } from "../../files/replace-file.js";
import { halfDone } from "./half-done.js";
import { NO_LOCKS, withoutCredentials } from "./inspect.js";
import { badName, listWorktrees } from "./places.js";
import { firstLine, git, gitAbove, gitElsewhere, gitWithoutHooks, repoPlaceOf } from "./snapshot.js";
import { TASK_HOME, gitBytes } from "./worktree.js";

/**
 * The branches git has taken off a working folder for as long as work in it is half done — moved onto another, searched
 * by halves —, each as its whole name: none goes on elsewhere meanwhile. @param {string} common  the repository's own folder
 */
export async function branchesHeld(common) {
  const trees = join(common, "worktrees");
  const folders = [common, ...(await readdir(trees).catch(() => [])).map((n) => join(trees, n))];
  const said = await Promise.all(folders.flatMap((f) => ["rebase-merge/head-name", "rebase-apply/head-name", "BISECT_START"].map((n) => readFile(join(f, n), "utf8").then((s) => s.trim(), () => ""))));
  return said.filter((b) => b && !/^[0-9a-f]{40,64}$/.test(b) && b !== "detached HEAD").map((b) => (b.startsWith("refs/") ? b : `refs/heads/${b}`));
}
/** How long a lock of git's is waited for: a `git status` of an editor holds one for a moment. */
const LOCK_MS = 5000;
/** How long an index may take to be told of its files: each is read once, through its filter. */
const REFRESH_MS = 12 * 60 * 60_000;
/** How many files are marked at once. */
const AT_ONCE = 32;
/** How many paths a difference names. */
const NAMED = 5;
/** The settings git finds out about a drive and a system as it makes a repository. */
const DRIVE_SETTINGS = Object.freeze(["filemode", "ignorecase", "symlinks", "precomposeunicode"]);
/** What git is told of every file for one look past the project's own rules: its bytes as they stand, then all but their line ends. */
const PLAIN = Object.freeze(["-text", "text"].map((ends) => `* ${ends} !eol -filter -ident -working-tree-encoding\n`));

/**
 * @typedef {{ code: string, words: string }} Said
 * A folder that goes: its key on the wire, its name and what it is (app/project-arrival.js); `spelled`: every way its
 * path may be written in git's own files here; `whole`: a bare repository, which has no project's rules; `none`: no chat works in it, and nothing of it goes.
 * @typedef {{ key: string, name: string, kind: "project" | "worktree" | "folder", path: string, spelled: string[], whole?: boolean, none?: boolean }} Going
 * What the other machine is told of this one's git, for what differs there to be put right.
 * @typedef {{ platform: string, autocrlf: string | null, eol: string | null }} Machine
 * What the repositories ask of the other machine's git. @typedef {{ git: boolean, lfs: boolean, extensions: [string, string][] }} Needs
 */

const same = foldsNames(process.platform) ? foldedPath : (/** @type {string} */ p) => p;
const within = (/** @type {string} */ p, /** @type {string} */ dir) => !relative(same(dir), same(p)).split(/[\\/]/).includes("..") && parse(same(p)).root === parse(same(dir)).root;
const real = (/** @type {string} */ p) => {
  try {
    return realpathSync.native(p);
  } catch {
    return resolve(p);
  }
};
const isDir = (/** @type {string} */ p) => !!statSync(p, { throwIfNoEntry: false })?.isDirectory();
/** A path under a folder, as the wire writes it. @param {string} dir @param {string} p */
const under = (dir, p) => relative(dir, p).replaceAll("\\", "/");
/** @param {string} p */
const read = (p) => readFile(p, "utf8").catch(() => "");
/** A small file of git's written anew, whole or not at all. @param {string} file @param {string} text */
async function write(file, text) {
  await writeFile(`${file}.filament-tmp`, text, { flush: true });
  replaceFileSync(`${file}.filament-tmp`, file);
}

/**
 * A git call of any length and any size of answer, each NUL-ended part handed on as it comes.
 * @param {string[]} args @param {string} cwd @param {(part: string) => void} onPart @param {AbortSignal} [signal]
 * @returns {Promise<{ code: number, err: string }>}
 */
async function parts(args, cwd, onPart, signal) {
  const { program, before, env } = await gitElsewhere();
  return new Promise((done, fail) => {
    const c = spawn(program, [...before, ...args], { cwd, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, ...(signal ? { signal } : {}) });
    let held = "";
    let err = "";
    c.stdout.setEncoding("utf8").on("data", (/** @type {string} */ d) => {
      const all = (held + d).split("\0");
      held = all.pop() || "";
      for (const p of all) onPart(p);
    });
    c.stderr.setEncoding("utf8").on("data", (/** @type {string} */ d) => (err = (err + d).slice(-4000)));
    c.once("error", fail);
    c.once("close", (code) => {
      if (held) onPart(held);
      done({ code: code ?? -1, err });
    });
  });
}

export { parts as nulParts, real, same, settingsIn, write as writeWhole };

// What goes ---------------------------------------------------------------------------------------------------------

/**
 * The folders that go with the ones a family of chats works in, the first chat's first. A folder in no repository goes
 * as it is; one in a repository goes with the whole of it, and the worktrees of it no chat works in stay.
 * @param {readonly string[]} folders @param {{ home?: string }} [o]
 */
export async function goingWith(folders, { home = homedir() } = {}) {
  /** @type {Said[]} */
  const blockers = [];
  /** @type {Said[]} */
  const notes = [];
  const no = (/** @type {string} */ code, /** @type {string} */ words) => void (blockers.some((b) => b.words === words) || blockers.push({ code, words }));
  const wide = (/** @type {string} */ p) => within(real(home), p) || parse(p).root === p;

  /** Each folder, and the repository it is in: its top folder there, and the git folder that repository keeps. */
  const at = await Promise.all(
    folders.map(async (folder) => {
      if (!isDir(folder)) return { folder, real: "", top: "", common: "", gitDir: "" };
      const here = real(folder);
      const p = await repoPlaceOf(here);
      if (!p.repo && gitAbove(here)) no("REPO", p.error);
      const top = p.repo ? real(p.repo) : "";
      // A home folder kept in git is a person's settings, and no chat's project.
      if (!top || !p.common || wide(top)) return { folder, real: here, top: "", common: "", gitDir: "" };
      return { folder, real: here, top, common: real(p.common), gitDir: real(p.gitDir || "") };
    }),
  );

  /** @typedef {{ common: string, main: string, bare: boolean, used: { top: string, gitDir: string }[], spelled: Map<string, string>, others: { path: string, branch: string | null }[] }} Repo */
  /** @type {Map<string, Repo>} */
  const repos = new Map();
  for (const a of at) {
    if (!a.common) continue;
    let r = repos.get(same(a.common));
    if (!r) {
      const list = await listWorktrees(a.real);
      if (!list.ok) no("REPO", `${a.top}: ${list.error}`);
      const bare = list.all[0]?.bare === true && basename(a.common).toLowerCase() !== ".git";
      const own = basename(a.common).toLowerCase() === ".git" && isDir(join(dirname(a.common), ".git"));
      if (!bare && !own) no("ELSEWHERE", await keptElsewhere(a.top, a.common));
      r = { common: a.common, main: bare ? a.common : own ? dirname(a.common) : a.top, bare, used: [], spelled: new Map(), others: [] };
      const copies = join(a.common, TASK_HOME);
      for (const w of list.all) {
        const path = real(w.path);
        r.spelled.set(same(path), w.path);
        if (!w.bare && same(path) !== same(r.main) && isDir(path) && !within(path, copies)) r.others.push({ path, branch: w.branch });
      }
      repos.set(same(a.common), r);
    }
    if (!r.used.some((u) => same(u.top) === same(a.top))) r.used.push({ top: a.top, gitDir: a.gitDir });
  }
  for (const r of repos.values()) r.others = r.others.filter((o) => !r.used.some((u) => same(u.top) === same(o.path)));
  const others = [...repos.values()].flatMap((r) => r.others);

  /** The folders themselves, what is inside another of them left to it — unless a worktree that stays is in between. */
  /** @type {Map<string, { path: string, kind: Going["kind"], spelled: Set<string>, whole: boolean }>} */
  const tops = new Map();
  const add = (/** @type {string} */ path, /** @type {Going["kind"]} */ kind, /** @type {(string | undefined)[]} */ spelled, whole = false) => {
    const t = tops.get(same(path)) ?? { path, kind, spelled: new Set([path]), whole };
    for (const s of spelled) if (s) t.spelled.add(s);
    if (kind === "project") t.kind = kind;
    tops.set(same(path), t);
  };
  const lead = at.find((a) => a.real);
  if (!lead) no("GONE", "none of the folders these chats work in is there any more");
  for (const a of at) {
    if (!a.real) {
      notes.push({ code: "GONE", words: `${a.folder} is not there any more` });
      continue;
    }
    if (!a.top && wide(a.real)) {
      no("HOME", `a chat works in ${a.real}, which holds far more than a project: give it a project's folder`);
      continue;
    }
    const r = a.common ? repos.get(same(a.common)) : null;
    if (!r) add(a.real, a === lead ? "project" : "folder", [a.folder]);
    else {
      add(r.main, a === lead && !r.bare ? "project" : "folder", [r.spelled.get(same(r.main))], r.bare);
      if (same(a.top) !== same(r.main)) add(a.top, a === lead && r.bare ? "project" : "worktree", [r.spelled.get(same(a.top)), same(a.top) === same(a.real) ? a.folder : undefined]);
    }
  }
  /** @type {Going[]} */
  const roots = [];
  for (const t of [...tops.values()].sort((a, b) => a.path.length - b.path.length)) {
    const holder = roots.find((r) => within(t.path, r.path) && !others.some((o) => within(o.path, r.path) && within(t.path, o.path)));
    if (holder && t.kind === "project") holder.kind = "project";
    if (!holder) roots.push({ key: `w-${shortHash(same(t.path), 8)}`, name: basename(t.path), kind: t.kind, path: t.path, spelled: [...t.spelled], ...(t.whole ? { whole: true } : {}) });
  }
  roots.sort((a, b) => Number(b.kind === "project") - Number(a.kind === "project") || (a.path < b.path ? -1 : 1));
  for (const r of roots) if (r.kind === "project") r.key = "project";
  const rootOf = (/** @type {string} */ p) => roots.filter((r) => within(p, r.path)).sort((a, b) => b.path.length - a.path.length)[0];
  const wire = (/** @type {string} */ p) => {
    const r = rootOf(p);
    return r ? `${r.key}/${under(r.path, p)}`.replace(/\/$/, "") : "";
  };

  /** @type {{ path: string, kind: string, why: string }[]} */
  const leave = [];
  /** @type {{ folder: string, branch: string | null }[]} */
  const stays = [];
  /** @type {Needs} */
  const needs = { git: repos.size > 0, lfs: false, extensions: [] };
  for (const r of repos.values()) {
    if (isDir(join(r.common, TASK_HOME))) leave.push({ path: wire(join(r.common, TASK_HOME)), kind: "copies", why: "the copies of the project Filament's sub-agents worked in" });
    for (const o of r.others) {
      if (rootOf(o.path)) leave.push({ path: wire(o.path), kind: "worktree", why: `a worktree of this repository${o.branch ? `, on ${o.branch},` : ""} which none of these chats works in` });
      else stays.push({ folder: o.path, branch: o.branch });
    }
    for (const u of r.used) {
      const what = halfDone(u.gitDir);
      if (what) no("UNDER_WAY", `${u.top} is in the middle of ${what}: finish it or give it up first`);
    }
    const lock = await lockIn(r.common, r.used.map((u) => u.gitDir));
    if (lock) no("LOCKED", `git is at work in ${r.main}, by its file ${lock}: wait for it, or remove that file if no git runs`);
    for (const line of (await read(join(r.common, "objects/info/alternates"))).split(/\r?\n/)) {
      const lender = line && !line.startsWith("#") ? resolve(join(r.common, "objects"), line) : "";
      if (lender && !rootOf(real(lender))) no("BORROWS", `${r.main} borrows commits from ${lender}, which does not go along: "git repack -a -d" there, and its file objects/info/alternates removed, makes it whole`);
    }
    const top = r.used[0].top;
    needs.lfs ||= (await git([...NO_LOCKS, "grep", "-lI", "-e", "filter=lfs", "--", ":(glob)**/.gitattributes"], { cwd: top })).code === 0 || (await read(join(r.common, "info/attributes"))).includes("filter=lfs");
    for (const [k, v] of await settingsIn(join(r.common, "config"))) if (/^extensions\./i.test(k) && !needs.extensions.some((e) => e[0] === k)) needs.extensions.push([k, v]);
  }
  return {
    roots,
    /** Where each chat's folder is in them; `key` null where it is gone. */
    places: at.map((a) => {
      const r = a.real ? rootOf(a.real) : null;
      return { folder: a.folder, key: r?.key ?? null, rel: r ? under(r.path, a.real) : "" };
    }),
    works: at.filter((a) => a.real).map((a) => wire(a.real)).filter((w) => w.includes("/")),
    leave,
    stays,
    needs,
    machine: await machineOf(at.find((a) => a.top)?.top || tmpdir()),
    blockers,
    notes,
  };
}

/** Why a repository whose git folder is not in its own folder cannot go. @param {string} top @param {string} common */
async function keptElsewhere(top, common) {
  const over = await git(["rev-parse", "--show-superproject-working-tree"], { cwd: top });
  if (over.code === 0 && over.out) return `${top} is a module of ${over.out}, which keeps its commits: let the chat work in ${over.out}, and both go`;
  return `${top} keeps its commits in another folder, ${common}, which would not go along`;
}

/** A lock of git's that stands for longer than a moment, or "". @param {string} common @param {string[]} gitDirs */
async function lockIn(common, gitDirs) {
  const look = async () => {
    const names = async (/** @type {string} */ dir, recursive = false) => (await readdir(dir, { recursive }).catch(() => [])).filter((n) => n.endsWith(".lock")).map((n) => join(dir, n));
    const found = await Promise.all([names(common), names(join(common, "refs"), true), names(join(common, "objects")), names(join(common, "objects/info"), true), names(join(common, "reftable")), ...gitDirs.map((d) => names(d))]);
    return found.flat()[0] || "";
  };
  for (const until = Date.now() + LOCK_MS; ; await sleep(250)) {
    const lock = await look();
    if (!lock || Date.now() > until) return lock;
  }
}

/** What this machine's own git settings say of line ends: a repository's own go with it. @param {string} folder @returns {Promise<Machine>} */
async function machineOf(folder) {
  const of = async (/** @type {string} */ key) => {
    const r = await git(["config", "--show-scope", "--get-all", key], { cwd: folder });
    const own = r.out.split(/\r?\n/).map((l) => l.split("\t")).filter(([scope]) => scope === "system" || scope === "global");
    return own.pop()?.[1] ?? null;
  };
  return { platform: process.platform, autocrlf: await of("core.autocrlf"), eol: await of("core.eol") };
}

/** A settings file's entries, in their order; what it includes is not read. @param {string} file @returns {Promise<[string, string][]>} */
async function settingsIn(file) {
  if (!existsSync(file)) return [];
  const r = await git(["config", "--file", file, "--list", "-z"], { cwd: dirname(file) });
  if (r.code !== 0) throw copyFailure(`git cannot read ${file}: ${r.error || firstLine(r.err)}`, "GIT");
  return r.out.split("\0").filter(Boolean).map((e) => {
    const nl = e.indexOf("\n");
    return nl < 0 ? [e, "true"] : [e.slice(0, nl), e.slice(nl + 1)];
  });
}

// There, before -----------------------------------------------------------------------------------------------------

/** Why this machine's git cannot hold what comes, each in words; none where it can. @param {Needs} needs @returns {Promise<Said[]>} */
export async function gitThere({ git: any, lfs, extensions }) {
  if (!any) return [];
  const v = await git(["--version"], { cwd: tmpdir() });
  if (v.code !== 0) return [{ code: "GIT", words: "git is not installed on that machine, and the project is a repository" }];
  /** @type {Said[]} */
  const out = [];
  if (lfs && (await git(["lfs", "version"], { cwd: tmpdir() })).code !== 0) out.push({ code: "LFS", words: "Git LFS is not installed on that machine, and the project keeps files with it" });
  if (extensions.length) {
    // Asked of git itself, with a repository of nothing that says it needs the same.
    const dir = await mkdtemp(join(tmpdir(), "filament-git-"));
    try {
      await git(["init", "-q", "--template=", dir], { cwd: dir });
      const config = join(dir, ".git/config");
      await git(["config", "--file", config, "core.repositoryformatversion", "1"], { cwd: dir });
      for (const [k, value] of extensions) await git(["config", "--file", config, k, value], { cwd: dir });
      const r = await git(["rev-parse", "--git-dir"], { cwd: dir });
      if (r.code !== 0) out.push({ code: "GIT", words: `the git of that machine (${v.out.replace(/^git version /, "")}) is too old for this repository: ${r.err.replace(/\s+/g, " ").slice(0, 200)}` });
    } finally {
      await removeTree(dir).catch(() => {});
    }
  }
  return out;
}

// There, once it stands ---------------------------------------------------------------------------------------------

/**
 * What git keeps of a machine in the folders that came, put right for this one. Done again it changes nothing more.
 * @param {{ roots: { key: string, was: string[], now: string }[], repositories: { dirs: string[], files: string[] }, machine: Machine, known?: Record<string, readonly string[]>, signal?: AbortSignal }} o
 *   `roots`: each folder by its key, every way its path was written there and where it stands here; `repositories`: the
 *   git folders and `.git` files that came (services/move/landing.js); `machine`: what `goingWith` said of the other's;
 *   `known`: the working folders git read otherwise here than there, each with the files git there finds changed
 * @returns {Promise<{ trees: string[], notes: Said[], otherwise: Record<string, Otherwise> }>}  `trees`: the working folders git reads now, as the wire names them; `otherwise`: of those in `known`, the files git finds changed on one of the two machines alone still
 */
export async function putRight({ roots, repositories, machine, known = {}, signal }) {
  /** @type {Said[]} */
  const notes = [];
  const say = (/** @type {string} */ code, /** @type {string} */ words) => void (notes.some((n) => n.words === words) || notes.push({ code, words }));
  const places = placesOf(roots, machine.platform);
  const now = (/** @type {string} */ path) => places.now(path);
  const dirs = repositories.dirs.map((d) => ({ path: d, dir: now(d), was: places.was(d) }));
  if (dirs.length) {
    const drive = await driveSettings(dirs[0].dir);
    const here = await machineOf(tmpdir());
    for (const { dir, was } of dirs) {
      signal?.throwIfAborted();
      await settings(join(dir, "config"), { places, say, drive, lines: { here, there: machine } });
      await settings(join(dir, "config.worktree"), { places, say });
      for (const n of await readdir(join(dir, "worktrees")).catch(() => [])) {
        const record = join(dir, "worktrees", n);
        const to = await pointed(join(record, "gitdir"), { places, wasIn: places.path.join(was, "worktrees", n), says: "" });
        // Its folder stayed: git would keep its branch from being checked out here, for a worktree of another machine.
        if (!to || !existsSync(to)) await removeTree(record);
        else await settings(join(record, "config.worktree"), { places, say });
      }
      await borrowed(join(dir, "objects/info/alternates"), places, places.path.join(was, "objects"));
      if (machine.platform === "win32" && process.platform !== "win32") await hooksRun(join(dir, "hooks"));
    }
  }
  const trees = dirs.map((d) => d.path).filter((d) => d.endsWith("/.git")).map((d) => d.slice(0, -"/.git".length));
  for (const f of repositories.files) {
    const file = now(f);
    const to = await pointed(file, { places, wasIn: places.path.dirname(places.was(f)), says: "gitdir: " });
    if (to && existsSync(to)) trees.push(f.slice(0, -"/.git".length));
    else say("PATH", `${dirname(file)} names a git folder that is not on this machine: git reads no repository there`);
  }
  /** @type {string[]} */
  const standing = [];
  /** @type {Record<string, Otherwise>} */
  const otherwise = {};
  for (const path of trees) {
    signal?.throwIfAborted();
    const tree = now(path);
    if ((await git(["rev-parse", "--is-inside-work-tree"], { cwd: tree })).out !== "true") continue;
    standing.push(path);
    const rules = await rulesOf(tree);
    await rulesBack(rules);
    if (machine.platform === "win32" && process.platform !== "win32") await runMarks(tree, { signal });
    // Each file is as the index knows it, and only its times and numbers are this drive's: read once, so no status after is slow.
    await refreshed(tree, signal);
    if (Object.hasOwn(known, path)) otherwise[path] = await knownAsThere(tree, known[path], rules, signal);
  }
  if (dirs.length && machine.platform === "win32" && machine.autocrlf === "true" && process.platform !== "win32") say("LINES", "text files keep the line ends of Windows, as git wrote them there");
  return { trees: standing, notes, otherwise };
}
/** An index told of its files, by the rules that stand. @param {string} tree @param {AbortSignal} [signal] */
async function refreshed(tree, signal) {
  const r = await git(["update-index", "-q", "--refresh", "--ignore-submodules"], { cwd: tree, timeoutMs: REFRESH_MS, signal });
  if (r.error || r.code > 1) throw copyFailure(`git cannot read ${tree}: ${r.error || firstLine(r.err)}`, "GIT");
}

/**
 * The folders that came, by every way their paths were written on the other machine.
 * @param {{ key: string, was: string[], now: string }[]} roots @param {string} platform
 */
function placesOf(roots, platform) {
  const path = platform === "win32" ? win32 : posix;
  const names = (/** @type {string} */ p) => path.normalize(platform === "win32" ? p.replace(/^[\\/]{2}\?[\\/]/, "") : p).split(platform === "win32" ? /[\\/]/ : "/").filter(Boolean);
  const told = foldsNames(platform) ? foldedPath : (/** @type {string} */ n) => n;
  const known = roots.flatMap((r) => r.was.map((w) => ({ names: names(w).map(told), now: r.now }))).sort((a, b) => b.names.length - a.names.length);
  const root = (/** @type {string} */ p) => {
    const r = roots.find((x) => p === x.key || p.startsWith(`${x.key}/`));
    if (!r) throw copyFailure(`${p} came in no folder of the project`, "BAD");
    return r;
  };
  const rest = (/** @type {string} */ p) => p.split("/").slice(1);
  return {
    path,
    /** A wire's path as it is here, and as it was there. @param {string} p */
    now: (p) => join(root(p).now, ...rest(p)),
    was: (/** @type {string} */ p) => path.join(root(p).was[0], ...rest(p)),
    /** Whether a text is a whole path of the other machine's. @param {string} p */
    whole: (p) => (platform === "win32" ? /^[a-z]:[\\/]|^\\\\/i.test(p) : p.startsWith("/")),
    /** Whether a path is in a folder that came, where that stands now. @param {string} p */
    here: (p) => roots.some((r) => within(p, r.now)),
    /** Where a whole path of the other machine's came to stand; null where it stayed there. @param {string} p */
    to(p) {
      const own = names(p);
      const r = known.find((k) => k.names.length <= own.length && k.names.every((n, i) => n === told(own[i])));
      return r ? join(r.now, ...own.slice(r.names.length)) : null;
    },
  };
}
/** @typedef {ReturnType<typeof placesOf>} Places */
/** A path as git writes one, on every system. @param {string} p */
const asGit = (p) => p.replaceAll("\\", "/");

/**
 * A file of git's that names a folder or a file by its path — a worktree's record, a `.git` file — written for where
 * that stands now: in full where it was, from its own folder where it was so. Answers the path; null where it stayed.
 * @param {string} file @param {{ places: Places, wasIn: string, says: string }} o  `wasIn`: the folder the file was in; `says`: what stands before the path in it
 */
async function pointed(file, { places, wasIn, says }) {
  const text = await read(file);
  const named = text.startsWith(says) ? text.slice(says.length).trim() : "";
  if (!named) return null;
  // It names what came with it already: by a path of its own from here, or put right by a run before this one.
  const as = resolve(dirname(file), named);
  if (places.here(as) && existsSync(as)) return as;
  const to = places.to(places.whole(named) ? named : places.path.join(wasIn, named));
  if (to) await write(file, `${says}${asGit(places.whole(named) ? to : relative(dirname(file), to))}\n`);
  return to;
}

/** The folders a repository borrows commits from, where they stand now. @param {string} file @param {Places} places @param {string} wasIn */
async function borrowed(file, places, wasIn) {
  const text = (await read(file)).replaceAll("\r\n", "\n");
  const lines = text.split("\n").map((l) => {
    const as = resolve(dirname(dirname(file)), l);
    if (!l || l.startsWith("#") || (places.here(as) && existsSync(as))) return l;
    const to = places.to(places.whole(l) ? l : places.path.join(wasIn, l));
    return to ? asGit(to) : l;
  });
  if (lines.join("\n") !== text) await write(file, lines.join("\n"));
}

/** What git finds out about this drive as it makes a repository on it. @param {string} beside @returns {Promise<Record<string, string>>} */
async function driveSettings(beside) {
  const dir = await mkdtemp(join(beside, "filament-drive-"));
  try {
    const r = await git(["init", "-q", "--template=", dir], { cwd: dir });
    if (r.code !== 0) throw copyFailure(`git can make no repository on this drive: ${r.error || firstLine(r.err)}`, "GIT");
    const all = new Map(await settingsIn(join(dir, ".git/config")));
    return Object.fromEntries(DRIVE_SETTINGS.map((k) => [k, all.get(`core.${k}`) ?? ""]));
  } finally {
    await removeTree(dir);
  }
}

/**
 * A repository's settings file put right for this machine: what its drive can do, its line ends as they were written
 * there, the paths of what came along; a sign-in in an address or a header goes, and what names a folder that stayed
 * is said.
 * @param {string} file @param {{ places: Places, say: (code: string, words: string) => void, drive?: Record<string, string>, lines?: { here: Machine, there: Machine } }} o
 */
async function settings(file, { places, say, drive, lines }) {
  const all = await settingsIn(file);
  if (!all.length) return;
  /** @type {Map<string, string[]>} */
  const had = new Map();
  for (const [k, v] of all) had.set(k, [...(had.get(k) || []), v]);
  /** What each setting becomes; none where it goes. @type {Map<string, string[]>} */
  const to = new Map();
  for (const [k, values] of had) {
    const secretKey = withoutCredentials(keyPart(k)) !== keyPart(k).trim();
    const header = /^http\.(?:.*\.)?extraheader$/i.test(k) && values.some((v) => /^\s*(?:proxy-)?authorization\s*:/i.test(v));
    if (secretKey || header) {
      to.set(k, header && !secretKey ? values.filter((v) => !/^\s*(?:proxy-)?authorization\s*:/i.test(v)) : []);
      say("SIGN_IN", `a sign-in kept in the project's git settings (${secretKey ? "an address" : "a header"}) did not come along: git asks for one there`);
      continue;
    }
    const next = values.map((v) => {
      const plain = withoutCredentials(v);
      if (plain !== v.trim()) {
        say("SIGN_IN", `the sign-in in the address of ${/^remote\.(.+)\.(?:push)?url$/i.exec(k)?.[1] || k} did not come along: git asks for one there`);
        return plain;
      }
      if (!places.whole(v)) return v;
      const at = places.to(v);
      if (!at && !existsSync(v)) say("PATH", `the project's git setting ${k} names ${v}, which is not on this machine`);
      return at ? asGit(at) : v;
    });
    if (next.some((v, i) => v !== values[i])) to.set(k, next);
  }
  if (drive && lines) {
    const from = lines.there.platform;
    /** What the drive finds, unless both systems can do the same and the person chose. @type {Record<string, string | null>} */
    const here = {
      ignorecase: drive.ignorecase,
      precomposeunicode: drive.precomposeunicode,
      filemode: drive.filemode === "false" || from === "win32" ? drive.filemode : null,
      symlinks: drive.symlinks === "false" ? "false" : process.platform !== "win32" ? (from === "win32" ? "" : null) : from === "win32" ? null : "true",
    };
    for (const [k, v] of Object.entries(here)) if (v !== null && (had.get(`core.${k}`)?.at(-1) ?? "") !== v) to.set(`core.${k}`, v ? [v] : []);
    // A program that watches the files for git is started by its path, or not made for this system.
    const watch = had.get("core.fsmonitor")?.at(-1);
    if (watch && !(watch === "true" && process.platform !== "linux")) to.set("core.fsmonitor", []);
  }
  if (lines) {
    const { here, there } = lines;
    if (!had.has("core.autocrlf") && (here.autocrlf ?? "false") !== (there.autocrlf ?? "false")) to.set("core.autocrlf", [there.autocrlf ?? "false"]);
    if (!had.has("core.eol") && there.eol && here.eol !== there.eol) to.set("core.eol", [there.eol]);
  }
  for (const [k, values] of to) {
    const run = async (/** @type {string[]} */ ...args) => {
      const r = await git(["config", "--file", file, ...args], { cwd: dirname(file) });
      if (r.code !== 0) throw copyFailure(`git cannot write ${file}: ${r.error || firstLine(r.err)}`, "GIT");
    };
    if (values.length === 1 && (had.get(k)?.length ?? 0) <= 1) {
      await run(k, values[0]);
      continue;
    }
    if (had.has(k)) await run("--unset-all", k);
    for (const v of values) await run("--add", k, v);
  }
}
/** The middle of a setting's name, where git keeps an address (`url.<address>.insteadOf`). @param {string} k */
const keyPart = (k) => k.slice(k.indexOf(".") + 1, Math.max(k.lastIndexOf("."), k.indexOf(".") + 1));

/** The files git finds changed in a working folder. @param {string} folder @param {AbortSignal} [signal] */
export async function changedIn(folder, signal) {
  /** @type {Set<string>} */
  const out = new Set();
  const r = await parts([...NO_LOCKS, "ls-files", "-m", "-z"], folder, (p) => void out.add(p), signal);
  if (r.code !== 0) throw copyFailure(`git cannot read ${folder}: ${firstLine(r.err)}`, "GIT");
  return [...out];
}
/** Where a repository keeps rules for its files that go before any of the project's. @param {string} tree */
async function rulesOf(tree) {
  const r = await git(["rev-parse", "--git-path", "info/attributes"], { cwd: tree });
  if (r.code !== 0 || !r.out) throw copyFailure(`git cannot read ${tree}: ${r.error || firstLine(r.err)}`, "GIT");
  return resolve(tree, r.out);
}
/** Where those are while others stand in their place. @param {string} file */
const rulesAside = (file) => `${file}.filament-was`;
/** …and put back, whatever a stop left. @param {string} file */
async function rulesBack(file) {
  if (existsSync(rulesAside(file))) await rename(rulesAside(file), file);
  else if (PLAIN.includes(await read(file))) await removeFile(file);
}
/** The files git finds changed on one of two machines alone: on this one, or on the other. @typedef {{ here: string[], there: string[] }} Otherwise */
/**
 * Git here has the files of a working folder for what the other machine's had them. That one reads no file again whose
 * time and size are those it wrote: told since then to leave line ends alone, or to change them, it says nothing of a
 * file it would find changed if it read it. Git here has to read each, for the drive gave it another number. So it reads
 * them once past those rules: one that holds what the index has, or that but for its line ends, is known from then on.
 * A file that is another is found changed as ever, and so is one that machine found changed.
 * @param {string} tree @param {readonly string[]} changed  what git finds changed there @param {string} rules  `rulesOf` it @param {AbortSignal} [signal]
 * @returns {Promise<Otherwise>}
 */
async function knownAsThere(tree, changed, rules, signal) {
  const there = new Set(changed);
  if ((await changedIn(tree, signal)).some((p) => !there.has(p))) {
    await mkdir(dirname(rules), { recursive: true });
    if (existsSync(rules)) await rename(rules, rulesAside(rules));
    try {
      for (const rule of PLAIN) {
        await writeFile(rules, rule, { flush: true });
        await refreshed(tree, signal);
      }
    } finally {
      await rulesBack(rules);
    }
  }
  let now = new Set(await changedIn(tree, signal));
  const missed = () => [...there].filter((p) => !now.has(p));
  if (missed().length) {
    const again = new Set(missed());
    /** @type {string[]} */
    const entries = [];
    await parts([...NO_LOCKS, "ls-files", "-s", "-z"], tree, (e) => void (again.has(e.slice(e.indexOf("\t") + 1)) && entries.push(`${e}\0`)), signal);
    // An entry written anew says nothing of its file's time: git reads that, by the project's rules.
    if (entries.length) {
      const r = await git(["update-index", "-z", "--index-info"], { cwd: tree, signal, input: entries.join("") });
      if (r.code !== 0) throw copyFailure(`git cannot write the index of ${tree}: ${r.error || firstLine(r.err)}`, "GIT");
    }
    now = new Set(await changedIn(tree, signal));
  }
  const here = [...now].filter((p) => !there.has(p));
  const lacks = await filterLacking(tree, here, signal);
  if (lacks) throw copyFailure(`git on that machine has no filter ${lacks.filter} set up, by which the project keeps ${lacks.path}: ${lacks.filter === "lfs" ? 'run "git lfs install" there' : "set it up there"}, and try again`, "FILTER");
  return { here, there: missed() };
}
/**
 * The first of some files that git keeps by a filter it has none of here: it takes the file as it stands for what is
 * kept, and a commit would keep that. @param {string} tree @param {readonly string[]} files @param {AbortSignal} [signal]
 */
async function filterLacking(tree, files, signal) {
  if (!files.length) return null;
  const r = await git(["check-attr", "-z", "--stdin", "filter"], { cwd: tree, signal, input: files.map((p) => `${p}\0`).join("") });
  if (r.code !== 0) throw copyFailure(`git cannot read ${tree}: ${r.error || firstLine(r.err)}`, "GIT");
  /** By its name, the first file of each. @type {Map<string, string>} */
  const by = new Map();
  const said = r.out.split("\0");
  for (let i = 0; i + 2 < said.length; i += 3) if (!["unspecified", "unset", "set"].includes(said[i + 2]) && !by.has(said[i + 2])) by.set(said[i + 2], said[i]);
  for (const [filter, path] of by) if (!(await Promise.all(["clean", "process"].map((k) => git(["config", "--get", `filter.${filter}.${k}`], { cwd: tree })))).some((c) => c.code === 0 && c.out)) return { filter, path };
  return null;
}

/** The hooks a repository has, run marks set: Windows runs one without. @param {string} dir */
async function hooksRun(dir) {
  for (const n of await readdir(dir).catch(() => [])) if (!n.includes(".") && (await head(join(dir, n), 2)).toString("latin1") === "#!") await chmod(join(dir, n), 0o755);
}
/** A file's first bytes. @param {string} file @param {number} most */
async function head(file, most) {
  const fd = await open(file, "r").catch(() => null);
  try {
    const b = Buffer.alloc(most);
    return b.subarray(0, (await fd?.read(b, 0, most, 0))?.bytesRead ?? 0);
  } catch {
    return Buffer.alloc(0);
  } finally {
    await fd?.close();
  }
}

/**
 * What Windows keeps in the index alone, on the files: which of them run and which do not — a copy from there marks by
 * its first bytes what git has as no program —, and a link git wrote as a small file with its target in it. A file the
 * person changed is left as it is.
 * @param {string} tree @param {{ came?: (paths: string[]) => Promise<string[]>, signal?: AbortSignal }} [o]  `came`:
 *   those of some files the copy made here, in a folder that stood before it: another's run mark is the person's; none, all
 */
export async function runMarks(tree, { came = async (paths) => paths, signal } = {}) {
  /** @type {{ mode: string, id: string, path: string }[]} */
  const todo = [];
  const r = await parts([...NO_LOCKS, "ls-files", "-s", "-z"], tree, (e) => {
    if (e.startsWith("100755 ") || e.startsWith("120000 ")) todo.push({ mode: e.slice(0, 6), id: e.slice(7, e.indexOf(" ", 7)), path: e.slice(e.indexOf("\t") + 1) });
  }, signal);
  if (r.code !== 0) throw copyFailure(`git cannot read ${tree}: ${firstLine(r.err)}`, "GIT");
  for (let i = 0; i < todo.length; i += AT_ONCE) {
    signal?.throwIfAborted();
    await Promise.all(todo.slice(i, i + AT_ONCE).map(async ({ mode, id, path }) => {
      const file = join(tree, path);
      const st = await lstat(file).catch(() => null);
      if (!st?.isFile()) return;
      if (mode === "100755") return chmod(file, st.mode | 0o111);
      if (st.size > 4096) return;
      const target = await readFile(file);
      if (createHash(id.length === 64 ? "sha256" : "sha1").update(`blob ${target.length}\0`).update(target).digest("hex") !== id) return;
      const beside = `${file}.filament-link`;
      await removeFile(beside);
      await symlink(target, beside);
      await rename(beside, file);
    }));
    await yieldTurn();
  }
  /** @type {string[]} */
  const marked = [];
  let mode = "";
  // Two parts for each: its modes, by the index and on the drive, then its path.
  const d = await parts([...NO_LOCKS, "diff-files", "--raw", "-z", "--ignore-submodules"], tree, (e) => {
    if (!mode) return void (mode = e);
    if (mode.startsWith(":100644 100755 ")) marked.push(e);
    mode = "";
  }, signal);
  if (d.code !== 0) throw copyFailure(`git cannot read ${tree}: ${firstLine(d.err)}`, "GIT");
  for (let i = 0; i < marked.length; i += AT_ONCE) {
    signal?.throwIfAborted();
    await Promise.all((await came(marked.slice(i, i + AT_ONCE))).map(async (path) => {
      const file = join(tree, path);
      const st = await lstat(file).catch(() => null);
      if (st?.isFile()) await chmod(file, st.mode & 0o666);
    }));
  }
}

// On both sides -----------------------------------------------------------------------------------------------------

/**
 * What git says of a working folder: its commit and branch, every ref and stash, the index entry by entry, and the
 * tracked files that differ from it. The index is not refreshed: a repository looked at is not written.
 * @param {string} folder @param {{ without?: readonly string[], signal?: AbortSignal }} [o]  `without`: what stayed
 *   behind, from this folder, which is no difference
 * @returns {Promise<State>}
 */
export async function stateOf(folder, { without = [], signal } = {}) {
  /** One call's answer as one hash, its parts counted. @param {string[]} args @param {(part: string) => string} [as] */
  const digest = async (args, as = (p) => p) => {
    const h = createHash("sha256");
    let n = 0;
    const r = await parts([...NO_LOCKS, ...args], folder, (p) => {
      const said = as(p);
      if (said) h.update(`${said}\0`), n++;
    }, signal);
    if (r.code !== 0) throw copyFailure(`git cannot read ${folder}: ${firstLine(r.err)}`, "GIT");
    return `${n} ${h.digest("hex")}`;
  };
  const stayed = (/** @type {string} */ p) => without.some((w) => p === w || p.startsWith(`${w}/`));
  /** @type {string[]} */
  const named = [];
  const [at, branch, refs, stashes, index, changed] = await Promise.all([
    git(["rev-parse", "--verify", "-q", "HEAD"], { cwd: folder }),
    git(["symbolic-ref", "-q", "HEAD"], { cwd: folder }),
    digest(["for-each-ref", "--format=%(refname) %(objectname)%00"], (p) => p.trim()),
    git(["rev-parse", "--verify", "-q", "refs/stash"], { cwd: folder }).then((r) => (r.code === 0 ? digest(["-c", "log.showSignature=false", "stash", "list", "-z", "--format=%H %gs"]) : "")),
    digest(["ls-files", "-s", "-v", "-z"]),
    // What the drive makes of a mode, and a link written as a file, is no change of the person's.
    digest(["status", "--porcelain=v2", "-uno", "--no-renames", "--ignore-submodules=dirty", "-z"], (p) => {
      const [kind, xy, sub, ...f] = p.split(" ");
      const path = f.slice(kind === "u" ? 7 : 5).join(" ");
      if (!path || stayed(path)) return "";
      if (named.length < NAMED) named.push(path);
      return [kind, xy.replaceAll("T", "M"), sub, ...f.filter((_, i) => i !== (kind === "u" ? 3 : 2) && i < (kind === "u" ? 7 : 5)), path].join(" ");
    }),
  ]);
  if (at.error || branch.error) throw copyFailure(`git cannot read ${folder}: ${at.error || branch.error}`, "GIT");
  return { commit: at.out, branch: branch.out, refs, stashes, index, changed, named };
}
/** @typedef {{ commit: string, branch: string, refs: string, stashes: string, index: string, changed: string, named: string[] }} State */

const HEADS = "refs/heads/";
/**
 * Where a chat's work can go on on a branch of its own: the folder git reads it in, the branch that one is on — null on
 * none —, and why a name is none to give a new one, "" where it is one or none is asked for. Null where git reads no
 * commit there. @param {string} folder @param {string} [name] @returns {Promise<{ top: string, on: string | null, bad: string } | null>}
 */
export async function branchFor(folder, name = "") {
  const top = isDir(folder) ? (await repoPlaceOf(real(folder))).repo : null;
  if (!top) return null;
  const [commit, on, refs] = await Promise.all([
    git(["rev-parse", "--verify", "-q", "HEAD"], { cwd: top }), git(["symbolic-ref", "-q", "HEAD"], { cwd: top }),
    git(["for-each-ref", "--format=%(refname)", HEADS], { cwd: top }),
  ]);
  if (commit.code !== 0) return null;
  if (refs.code !== 0) throw copyFailure(`git cannot read ${top}: ${refs.error || firstLine(refs.err)}`, "GIT");
  return { top: real(top), on: on.out.startsWith(HEADS) ? on.out.slice(HEADS.length) : null, bad: name ? noBranch(name, refs.out.split(/\r?\n/).map((r) => r.slice(HEADS.length))) : "" };
}
/** The branch of those beside which git takes no new one of a name; "" where it does. Either machine may tell no case apart. @param {string} name @param {readonly string[]} branches */
export function branchClash(name, branches) {
  const as = name.toLowerCase();
  return branches.find((b) => b && (b.toLowerCase() === as || as.startsWith(`${b.toLowerCase()}/`) || b.toLowerCase().startsWith(`${as}/`))) ?? "";
}
/** Why a repository that has those branches takes no new one of a name, in words; "" where it does. @param {string} name @param {readonly string[]} branches */
function noBranch(name, branches) {
  const bad = badName(name);
  if (bad) return `${name} is no name for a branch: ${bad}`;
  const had = branchClash(name, branches);
  return !had ? "" : had.toLowerCase() === name.toLowerCase() ? `the project has a branch ${had} already` : `git keeps no branch ${name} beside ${had}, which the project has`;
}
/**
 * A working folder put on a new branch at the commit it is on: what is staged, changed or untracked in it stands as it
 * was. Done again it changes nothing more. No hook that came with the project runs for it.
 * @param {string} folder @param {string} name
 */
export async function branchOff(folder, name) {
  const to = `${HEADS}${name}`;
  const [commit, on, had] = await Promise.all([["rev-parse", "--verify", "-q", "HEAD"], ["symbolic-ref", "-q", "HEAD"], ["rev-parse", "--verify", "-q", to]].map((args) => git(args, { cwd: folder })));
  if (on.out === to) return;
  if (commit.code !== 0) throw copyFailure(`git reads no commit in ${folder}`, "GIT");
  // One a stop left at that commit, the folder not on it yet, is this branch.
  if (had.code === 0 && had.out !== commit.out) throw copyFailure(`the project has a branch ${name} already`, "TAKEN");
  for (const args of [...(had.code === 0 ? [] : [["update-ref", to, commit.out, ""]]), ["symbolic-ref", "-m", "filament: a new branch for the chat that came", "HEAD", to]]) {
    const r = await gitWithoutHooks(args, { cwd: folder });
    if (r.code !== 0) throw copyFailure(r.error || firstLine(r.err), "GIT");
  }
}

const COMMIT = /^[0-9a-f]{40,64}$/;
/** A file as a commit has it, written as git writes it in this folder; null where it has none. No large file is fetched for it. @param {string} folder @param {string} commit @param {string} path */
export async function fileAt(folder, commit, path) {
  if (!COMMIT.test(commit)) return null;
  const r = await gitBytes(["cat-file", "--filters", `${commit}:./${path}`], { cwd: folder, env: { GIT_LFS_SKIP_SMUDGE: "1" } });
  return r.code === 0 ? r.out : null;
}
/**
 * The working folder of the repository a folder is in, where that one has a commit: a clone or a copy of the project the
 * commit is of, whatever its folder is called. Null else; nothing is fetched to know it. @param {string} folder @param {string} commit
 */
export async function cloneWith(folder, commit) {
  if (!COMMIT.test(commit) || !gitAbove(folder)) return null;
  const top = (await repoPlaceOf(folder)).repo;
  return top && (await git(["cat-file", "-e", commit], { cwd: top, env: { GIT_NO_LAZY_FETCH: "1" } })).code === 0 ? real(top) : null;
}
/** How many commits a working folder's branch has that a commit has not; null where that one is not known here. @param {string} folder @param {string} commit */
export async function commitsSince(folder, commit) {
  if (!COMMIT.test(commit)) return null;
  const r = await git(["rev-list", "--count", `${commit}..HEAD`], { cwd: folder });
  return r.code === 0 ? Number(r.out) || 0 : null;
}

/** What two states of one working folder differ in, in words; "" where they are the same. @param {State} a @param {State} b */
export function differs(a, b) {
  /** @type {string[]} */
  const out = [];
  if (a.commit !== b.commit) out.push("its commit");
  if (a.branch !== b.branch) out.push("its branch");
  if (a.refs !== b.refs) out.push("its branches and tags");
  if (a.stashes !== b.stashes) out.push("its stashes");
  if (a.index !== b.index) out.push("what is staged");
  if (a.changed !== b.changed) out.push(`what is changed (${[...new Set([...a.named, ...b.named])].slice(0, NAMED).join(", ") || "nothing on one side"})`);
  return out.join(", ");
}
