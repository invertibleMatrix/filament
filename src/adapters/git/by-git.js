// @ts-check
// A project whose repository the other machine has already goes there by git (services/move): the commits that one lacks
// and the files git tracks as they stand, changed or staged, in one pack straight between the two — never by a push to
// the project's server, and nothing of it fetched from there. What git does not track goes as any copy does. git writes
// the files there itself, so line ends, run marks and links come as that machine's git has them.
//
// Here `byGit` says whether a project can go so and `packWork` writes what goes. There `cloneAt` says how a clone stands,
// `takeWork` takes the pack in and proves it whole — no branch and no file is touched —, and each working folder comes to
// stand as a worktree beside the clone (`treeMade`, `treePlaced`) or in the clone's own folder (`inTheWay`, `putInPlace`).
// Every step works from what it finds: cut short, it is done again.
import { existsSync, lstatSync, mkdirSync, renameSync, statSync } from "node:fs";
import { copyFile, lstat, readFile, rename, rmdir, utimes, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { copyFailure, foldedPath, foldsNames, isSha } from "../../core/move-wire.js";
import { removeFile, removeTree } from "../../files/remove-tree.js";
import { NO_LOCKS } from "./inspect.js";
import { linesIn } from "./line-ends.js";
import { halfDone } from "./half-done.js";
import { branchClash, branchesHeld, nulParts, real, same } from "./move-repo.js";
import { worktreesOf } from "./places.js";
import { ARRIVING, LONG_MS, inRef, isIn, known, letGo, lfsFile, lfsPut, lfsTaken, lockTaken, must, packTaken, pointers, unrecorded } from "./repo-back.js";
import { firstLine, gitWithoutHooks, repoPlaceOf } from "./snapshot.js";
import { worktreeRecords } from "./worktree-records.js";
import { gitBytes } from "./worktree.js";

/** What `packWork` says it wrote, in its folder. */
const SAID = "work.json";
/** How many of its commits a machine names for the other to say which it has: the newest each, then ever fewer. */
const NEWEST = 500;
const NAMED_MOST = 2000;
/** How far back they are looked for. */
const BACK_MOST = 200_000;
/** How long a lock of git's is waited for. */
const LOCK_MS = 20_000;
const HEADS = "refs/heads/";
const NONE = "0".repeat(40);
/** An index is written whole: never one part in the repository's own folder. */
const WHOLE = Object.freeze(["-c", "core.splitIndex=false"]);
/** …and files, where git LFS cannot get one as the words that stand for it, as they stood where it came from; and at a path of any length. */
const WRITES = Object.freeze([...WHOLE, "-c", "lfs.skipdownloaderrors=true", "-c", "core.longpaths=true"]);
/** The longest path git for Windows writes and reads where it was not told that longer ones may be. */
const WINDOWS_PATH = 259;
/** What the lock of an index says while a chat's work is put in its folder: one a stop left is known by it for that move's own. @param {string} transfer */
const lockWords = (transfer) => `Filament puts a chat's work in this folder: ${transfer}\n`;
/** The largest file that is read to tell whether a stop cut it short. */
const CUT_MOST = 64 * 1024 * 1024;

/**
 * One working folder that goes: the key it has on the wire, where it is, the branch and the commit it is on (`branch` ""
 * on none), and whether a chat works in it. One none works in stands for the clone itself there, as it is.
 * @typedef {{ key: string, top: string, work: boolean, branch: string, commit: string }} WorkTree
 * …as `packWork` writes it: `snapshot`, the tree of its tracked files as they stand; `index`, of what is staged.
 * @typedef {{ key: string, branch: string, commit: string, snapshot: string, index: string }} Work
 * @typedef {{ trees: Work[], packs: { file: string, came: string[] }[], had: string[], lfs: string[], lines?: import("../../core/line-ends.js").Machine | null }} Said  `lines`: what git is told of line ends there
 */

/** What git passes on where a drive has no room, or the person's share of it is used up. */
const FULL = /no space left on device|dis[ck] quota exceeded/i;
/** What changes a repository, with no hook of the project's run for it. @param {string[]} args @param {string} cwd @param {{ env?: Record<string, string>, signal?: AbortSignal, input?: string }} [o] */
async function change(args, cwd, o = {}) {
  // The system's own words for a full drive, in the one language they are known by.
  const r = await gitWithoutHooks(args, { cwd, ...o, env: { ...o.env, LC_MESSAGES: "C" }, timeoutMs: LONG_MS });
  if (r.code !== 0) throw copyFailure(`git failed in ${cwd}: ${r.error || firstLine(r.err)}`, FULL.test(r.err) ? "ENOSPC" : "GIT");
  return r.out;
}
/** What git keeps of a repository that another clone of it could not be given all of by a pack; "" where nothing is. @param {string} top @param {string} whose */
async function lacking(top, whose) {
  const said = async (/** @type {string[]} */ ...args) => (await gitWithoutHooks([...NO_LOCKS, ...args], { cwd: top })).out;
  if ((await said("rev-parse", "--is-shallow-repository")) === "true") return `${whose} has only the newest of its commits`;
  if (await said("config", "--get-regexp", "^(remote\\..*\\.promisor|extensions\\.partialclone)$")) return `${whose} leaves files out until they are asked for`;
  if ((await said("config", "--type=bool", "core.sparseCheckout")) === "true") return `only a part of ${whose === "it" ? "it" : "that one"} is checked out`;
  return "";
}

// Here ----------------------------------------------------------------------------------------------------------------

/**
 * Whether the folders that go are all of one repository git alone can bring to a clone of it, and why not; the first is
 * the project's own. @param {{ roots: readonly import("./move-repo.js").Going[], works: readonly string[], leave?: readonly { path: string }[] }} going  `works`: the folders the chats work in; `leave`: what stays here, by its path on the wire
 * @returns {Promise<{ why: string, trees: WorkTree[] }>}
 */
export async function byGit({ roots, works, leave = [] }) {
  const no = (/** @type {string} */ why) => ({ why, trees: [] });
  /** @type {WorkTree[]} */
  const trees = [];
  let common = "";
  const worked = await Promise.all(works.filter((w) => existsSync(w)).map(async (w) => same(real(String((await repoPlaceOf(w)).repo ?? w)))));
  for (const r of roots) {
    const p = r.whole ? null : await repoPlaceOf(r.path);
    if (!p?.repo || !p.common || same(real(p.repo)) !== same(real(r.path))) return no("a chat works outside of its repository");
    if (common && same(real(p.common)) !== same(common)) return no("the chats work in more than one repository");
    common = real(p.common);
    const [commit, branch] = await Promise.all([["rev-parse", "--verify", "-q", "HEAD"], ["symbolic-ref", "-q", "HEAD"]].map((args) => gitWithoutHooks(args, { cwd: r.path })));
    if (!commit.out) return no("it has no commit yet");
    trees.push({ key: r.key, top: r.path, work: worked.includes(same(real(r.path))), branch: branch.out, commit: commit.out });
  }
  if (!trees.length) return no("it is in no git repository");
  const lack = await lacking(trees[0].top, "it");
  if (lack) return no(lack);
  if (worked.some((w) => !trees.some((t) => same(real(t.top)) === w))) return no("a chat works in a repository or a worktree inside it");
  for (const t of trees.filter((w) => w.work)) {
    let module = "";
    await nulParts([...NO_LOCKS, "ls-files", "-s", "-z"], t.top, (l) => void (module ||= l.startsWith("160000 ") ? l.slice(l.indexOf("\t") + 1) : ""));
    if (module) return no(`it holds another repository as a module (${module})`);
    const filters = (await gitWithoutHooks([...NO_LOCKS, "grep", "--untracked", "-hI", "-e", "filter=", "--", ":(glob)**/.gitattributes"], { cwd: t.top })).out + (await readFile(join(common, "info/attributes"), "utf8").catch(() => ""));
    const [, other = ""] = [...filters.matchAll(/(?:^|\s)filter=(\S+)/g)].find(([, name]) => name !== "lfs") ?? [];
    if (other) return no(`its files go through ${other}, a filter set up there`);
    // Its own worktrees among them stay here, as in every move.
    const stays = new Set(leave.map((l) => l.path.toLowerCase()));
    let inner = "";
    await nulParts([...NO_LOCKS, "ls-files", "-o", "--exclude-standard", "-z"], t.top, (p) => void (inner ||= p.endsWith("/") && !stays.has(`${t.key}/${p.slice(0, -1)}`.toLowerCase()) ? p.slice(0, -1) : ""));
    if (inner) return no(`it holds another repository (${inner})`);
  }
  return { why: "", trees };
}

/**
 * Some of the commits a repository's folders stand on, for the other machine to say which it has: what its branches are
 * at, then back from where the folders are, ever fewer the older they are.
 * @param {readonly WorkTree[]} trees
 */
export async function commitsNamed(trees) {
  const [{ top }] = trees;
  const lines = async (/** @type {string[]} */ ...args) => (await gitBytes([...NO_LOCKS, ...args], { cwd: top })).out.toString("latin1").split("\n").filter((l) => /^[0-9a-f]{40,64}$/.test(l));
  const back = await lines("rev-list", `--max-count=${BACK_MOST}`, ...new Set(trees.map((t) => t.commit)), "--");
  const refs = await lines("for-each-ref", "--sort=-committerdate", `--count=${NEWEST}`, "--format=%(objectname)", "refs/heads", "refs/remotes");
  const out = new Set(refs);
  for (let i = 0; i < back.length && out.size < NAMED_MOST; i += i < NEWEST ? 1 : Math.max(1, Math.floor(i / 50))) out.add(back[i]);
  return [...out, ...back.slice(-1)];
}
/** The files git LFS keeps that the working folders stand with, by their ids. @param {readonly WorkTree[]} trees @param {AbortSignal} [signal] */
export async function lfsNamed(trees, signal) {
  const oids = new Set();
  for (const t of trees) for (const oid of await pointers(t.top, `${t.commit}^{tree}\n`, signal)) oids.add(oid);
  return /** @type {string[]} */ ([...oids]);
}

/**
 * What the clone there lacks of the working folders the chats work in, written into a folder of its own: asked again,
 * what is new since goes in a pack more. @param {{ trees: readonly WorkTree[], has: readonly string[], lfs: { any: boolean, has: readonly string[] }, at: string, signal?: AbortSignal }} o
 *   `has`: commits it has; `lfs`: whether the project keeps files with git LFS, and those it has
 * @returns {Promise<Said>}
 */
export async function packWork({ trees, has, lfs, at, signal }) {
  const [{ top }] = trees;
  const had = await known(top, [...has], signal);
  /** @type {Said | null} */
  let before = await readFile(join(at, SAID), "utf8").then((s) => JSON.parse(s)).catch(() => null);
  // What went before leans on commits it had then: one that has them no more is given all of it anew.
  if (!before || before.had.some((s) => !had.has(s)) || before.packs.some((p) => !existsSync(join(at, p.file)))) {
    await removeTree(at);
    before = null;
  }
  mkdirSync(at, { recursive: true });
  /** @type {Work[]} */
  const works = [];
  for (const t of trees) works.push({ key: t.key, ...(await asItStands(t.top, join(at, `${t.key}.index`), signal)) });
  const packs = before?.packs ?? [];
  const went = new Set(packs.flatMap((p) => p.came));
  // What a commit it has holds: git looks into none for what need not go where no commit goes.
  /** @type {Set<string>} */
  const held = new Set();
  for (const w of works) if (had.has(w.commit) || went.has(w.commit)) held.add(await must(["rev-parse", `${w.commit}^{tree}`], top));
  const want = [...new Set(works.flatMap((w) => [w.commit, w.snapshot, w.index]))].filter((s) => !had.has(s) && !went.has(s) && !held.has(s));
  if (want.length) {
    const file = `${packs.length}.pack`;
    const not = [...had, ...went, ...held].map((s) => `^${s}\n`).join("");
    const id = await must([...NO_LOCKS, "-c", "pack.packSizeLimit=0", "pack-objects", "--revs", "-q", "--delta-base-offset", join(at, "new")], top, { input: `${want.join("\n")}\n${not}`, signal, long: true });
    renameSync(join(at, `new-${id}.pack`), join(at, file));
    for (const end of ["idx", "rev"]) await removeFile(join(at, `new-${id}.${end}`));
    packs.push({ file, came: want });
  }
  /** @type {string[]} */
  let large = [];
  if (lfs.any) {
    const there = new Set(lfs.has);
    const named = await pointers(top, `${works.flatMap((w) => [w.snapshot, w.index]).join("\n")}\n`, signal);
    const { common } = await repoPlaceOf(top);
    large = await lfsTaken(real(String(common)), named.filter((oid) => !there.has(oid)), join(at, "lfs"));
  }
  const said = { trees: works, packs, had: before?.had ?? [...had], lfs: large, lines: await linesIn(top) };
  await writeFile(join(at, SAID), JSON.stringify(said));
  return said;
}
/** An index copied, of its own time: by that git knows the files that may have changed as it was written. @param {string} index @param {string} copy */
async function indexCopied(index, copy) {
  await removeFile(`${copy}.lock`);
  await copyFile(index, copy);
  const { atimeMs, mtimeMs } = statSync(index);
  await utimes(copy, Math.floor(atimeMs / 1000), Math.floor(mtimeMs / 1000));
}
const indexOf = (/** @type {string} */ top) => must(["rev-parse", "--path-format=absolute", "--git-path", "index"], top);
/**
 * A working folder's branch and commit, what is staged in it and its tracked files as they stand, as trees; nothing of it
 * is touched. @param {string} top @param {string} copy  where its index is copied @param {AbortSignal} [signal] @param {string[]} [also]  files git does not track that are taken for its own
 */
async function asItStands(top, copy, signal, also = []) {
  await indexCopied(await indexOf(top), copy);
  const env = { GIT_INDEX_FILE: copy };
  await gitWithoutHooks(["update-index", "--no-split-index", "--no-untracked-cache"], { cwd: top, env });
  const staged = await gitWithoutHooks([...WHOLE, "write-tree"], { cwd: top, env });
  if (staged.code !== 0) throw copyFailure(`${top} has files git holds two versions of, or cannot read: settle them there first (${staged.error || firstLine(staged.err)})`, "UNMERGED");
  await lookedAt(top, env, signal);
  await must([...WHOLE, "-c", "core.safecrlf=false", "add", "-u", "--", "."], top, { env, signal, long: true });
  if (also.length) await must([...WHOLE, "-c", "core.safecrlf=false", "update-index", "--add", "--replace", "-z", "--stdin"], top, { env, signal, input: `${also.join("\0")}\0`, long: true });
  const snapshot = await must([...WHOLE, "write-tree"], top, { env });
  const [commit, branch] = await Promise.all([["rev-parse", "--verify", "-q", "HEAD"], ["symbolic-ref", "-q", "HEAD"]].map((args) => gitWithoutHooks(args, { cwd: top })));
  await removeFile(copy);
  return { branch: branch.out, commit: commit.out, snapshot, index: staged.out };
}
/** …of a folder that is only looked at. @param {string} top */
export const standsAs = async (top) => asItStands(top, `${await indexOf(top)}.filament-look`);
/** The files git was told not to look at for changes looked at all the same, where they stand: what is changed in one is told by nothing else. @param {string} top @param {Record<string, string>} env  of a copy of the index @param {AbortSignal} [signal] */
async function lookedAt(top, env, signal) {
  /** @type {string[]} */
  const paths = [];
  const r = await nulParts([...NO_LOCKS, "ls-files", "-v", "-z"], top, (l) => void (/^[a-zS] /.test(l) && lstatSync(join(top, l.slice(2)), { throwIfNoEntry: false }) && paths.push(`${l.slice(2)}\0`)), signal);
  if (r.code !== 0) throw copyFailure(`git cannot read ${top}: ${firstLine(r.err)}`, "GIT");
  if (paths.length) for (const no of ["--no-assume-unchanged", "--no-skip-worktree"]) await must([...WHOLE, "update-index", no, "-z", "--stdin"], top, { env, signal, input: paths.join("") });
}

// There ---------------------------------------------------------------------------------------------------------------

/**
 * A clone of a project as it stands on this machine. `main`: the repository's main folder, beside which a worktree goes;
 * `branch` and `commit`: where the folder is; `changes`: how many of its files are changed or new; `half`: what is half
 * done in it; `why`: why it takes no project by git, "" where it does.
 * @typedef {{ folder: string, main: string, common: string, branch: string, commit: string, changes: number, half: string, why: string }} Clone
 * @param {string} folder  a working folder's top @returns {Promise<Clone | null>}
 */
export async function cloneAt(folder) {
  const [p, list] = await Promise.all([repoPlaceOf(folder), worktreesOf(folder)]);
  if (!p.repo || !p.common || !list.ok) return null;
  const [commit, branch] = await Promise.all([["rev-parse", "--verify", "-q", "HEAD"], ["symbolic-ref", "-q", "HEAD"]].map((args) => gitWithoutHooks(args, { cwd: folder })));
  return {
    folder: real(p.repo), main: real(list.main ?? p.repo), common: real(p.common), branch: branch.out, commit: commit.out,
    changes: await changesIn(folder), half: halfDone(p.gitDir || p.common), why: await lacking(folder, "the clone there"),
  };
}
/** How many files of a working folder are changed, staged or new. @param {string} folder */
async function changesIn(folder) {
  let n = 0;
  const r = await nulParts([...NO_LOCKS, "status", "--porcelain=v1", "--no-renames", "-z"], folder, () => void n++);
  if (r.code !== 0) throw copyFailure(`git cannot read ${folder}: ${firstLine(r.err)}`, "GIT");
  return n;
}
/** What a clone has of what the other machine names. @param {string} top @param {{ shas: string[], oids: string[] }} o @param {AbortSignal} [signal] */
export async function hasOf(top, { shas, oids }, signal) {
  const { common } = await repoPlaceOf(top);
  return { has: [...(await known(top, shas, signal))], oids: oids.filter((oid) => existsSync(lfsFile(real(String(common)), oid))) };
}

/** What came taken into the clone and proven whole there, and held; no branch of it is touched. @param {{ at: string, top: string, transfer: string, signal?: AbortSignal }} o @returns {Promise<Said>} */
export async function takeWork({ at, top, transfer, signal }) {
  /** @type {Said} */
  const said = JSON.parse(await readFile(join(at, SAID), "utf8"));
  const named = async (/** @type {string} */ ref) => !ref || (ref.startsWith(HEADS) && (await gitWithoutHooks(["check-ref-format", ref], { cwd: top })).code === 0);
  for (const w of said.trees) if (![w.commit, w.snapshot, w.index].every(isSha) || !/^[a-z0-9-]{1,40}$/.test(w.key) || !(await named(w.branch))) throw copyFailure("what came of the project's repository is none", "BAD");
  if (said.packs.some((p) => !/^\d+\.pack$/.test(p.file) || !p.came.every(isSha)) || !said.lfs.every((oid) => /^[0-9a-f]{64}$/.test(oid))) throw copyFailure("what came of the project's repository is none", "BAD");
  const came = [...new Set(said.trees.flatMap((w) => [w.commit, w.snapshot, w.index]))];
  for (const p of said.packs) if ((await known(top, p.came, signal)).size < p.came.length) await packTaken({ pack: join(at, p.file), came: p.came, cwd: top, signal });
  await packTaken({ pack: "", came, cwd: top, signal });
  const { common } = await repoPlaceOf(top);
  await lfsPut(join(at, "lfs"), said.lfs, real(String(common)));
  await letGo(top, transfer);
  await change(["update-ref", "--stdin"], top, { input: came.map((sha, i) => `update ${ARRIVING}${transfer}/${i} ${sha}\n`).join("") });
  return said;
}
/** What a transfer holds in a clone let go of. @param {string} top @param {string} transfer */
export async function workDropped(top, transfer) {
  // Taken away since, or a folder that is no repository any more: nothing is held in it.
  const { repo } = await repoPlaceOf(top);
  if (!repo || same(real(repo)) !== same(real(top))) return;
  await unlocked(`${await indexOf(top)}.lock`, transfer);
  await letGo(top, transfer);
}
/** A lock of a move's own taken off; never another's. @param {string} lock @param {string} transfer */
async function unlocked(lock, transfer) {
  if ((await readFile(lock, "utf8").catch(() => "")) === lockWords(transfer)) await removeFile(lock);
}

/** Those of some paths of a working folder that git ignores. @param {string} top @param {string[]} paths @returns {Promise<string[]>} */
export async function ignoredOf(top, paths) {
  if (!paths.length) return [];
  const r = await gitBytes([...NO_LOCKS, "check-ignore", "-z", "--stdin"], { cwd: top, input: Buffer.from(`${paths.join("\0")}\0`) });
  if (![0, 1].includes(r.code)) throw copyFailure(`git cannot read ${top}: ${firstLine(r.err)}`, "GIT");
  return r.out.toString("utf8").split("\0").filter(Boolean);
}

/** The branches the folders of a repository are on, or hold half done. @param {string} top @param {string} [but]  a folder of them that is not asked about @returns {Promise<Set<string>>} */
async function branchesOut(top, but = "") {
  const list = await worktreesOf(top);
  const others = but ? list.worktrees.filter((w) => same(real(w.path)) !== same(real(but))) : list.worktrees;
  return new Set([...others.map((w) => (w.branch ? `${HEADS}${w.branch}` : "")), ...(await branchesHeld(real(String((await repoPlaceOf(top)).common))))]);
}
/**
 * The branch a working folder goes on on here: its own where no folder of this machine is on it and it has nothing the
 * chat's lacks, else one named for the machine it came from. "" for none. @param {string} top
 * @param {{ branch: string, commit: string, from: string, on?: string }} o  `on`: the branch the folder it goes into is on
 */
export async function branchThere(top, { branch, commit, from, on = "" }) {
  if (!branch) return "";
  const out = await branchesOut(top);
  /** @type {Map<string, string>} */
  const refs = new Map((await must(["for-each-ref", "--format=%(refname) %(objectname)", HEADS], top)).split("\n").filter(Boolean).map((l) => /** @type {[string, string]} */ (l.trim().split(" "))));
  const names = [...refs.keys()].map((r) => r.slice(HEADS.length));
  /** Whether the chat's may go on under a name. @param {string} name @param {boolean} own */
  const may = async (name, own) => {
    const had = refs.get(`${HEADS}${name}`);
    if (!had) return !branchClash(name, names);
    return (own || had === commit) && (!out.has(`${HEADS}${name}`) || `${HEADS}${name}` === on) && (await isIn(top, had, commit));
  };
  const name = branch.slice(HEADS.length);
  if (await may(name, true)) return branch;
  for (const as of [`${name}-from-${inRef(from)}`, `${name.replaceAll("/", "-")}-from-${inRef(from)}`])
    for (let n = 1; n < 100; n++) if (await may(n > 1 ? `${as}-${n}` : as, false)) return `${HEADS}${n > 1 ? `${as}-${n}` : as}`;
  return "";
}

/** What an index knows of its files' times and sizes, as they are. @param {string} at @param {{ env?: Record<string, string>, signal?: AbortSignal }} [o] */
async function refreshed(at, o = {}) {
  const r = await gitWithoutHooks(["-c", "core.longpaths=true", "update-index", "-q", "--refresh"], { cwd: at, timeoutMs: LONG_MS, ...o });
  if (r.error || r.code > 1) throw copyFailure(`git cannot read ${at}: ${r.error || firstLine(r.err)}`, "GIT");
}
/** A working folder's index as the other machine had it, over files that stand. @param {string} at @param {string} index @param {{ env?: Record<string, string>, signal?: AbortSignal }} [o] */
async function staged(at, index, o = {}) {
  await change([...WHOLE, "read-tree", "-i", "-m", index], at, o);
  await refreshed(at, o);
}
/** Files of a tree that were to be written and are not there: something took them away as they came. @param {string} at @param {Record<string, string>} [env] */
async function whole(at, env) {
  let gone = "";
  const r = await gitBytes([...NO_LOCKS, "-c", "core.longpaths=true", "ls-files", "--deleted", "-z"], { cwd: at, ...(env ? { env } : {}) });
  if (r.code !== 0) throw copyFailure(`git cannot read ${at}: ${firstLine(r.err)}`, "GIT");
  [gone = ""] = r.out.toString("utf8").split("\0");
  if (gone) throw copyFailure(`${gone} did not stay in ${at} as git wrote it: another program takes files away there`, "GIT");
}
/** Where a file of a tree has a longer path in a folder than git for Windows reads of itself, the repository told that it may: what is written there is seen by any git after. @param {string} at @param {string} tree @param {string} [to]  where the folder goes */
async function longToo(at, tree, to = at) {
  if (process.platform !== "win32" || (await gitWithoutHooks(["config", "--type=bool", "core.longpaths"], { cwd: at })).out === "true") return;
  let most = 0;
  await nulParts([...NO_LOCKS, "ls-tree", "-r", "--name-only", "-z", tree], at, (p) => void (most = Math.max(most, p.length)));
  if (Math.max(at.length, to.length) + 1 + most > WINDOWS_PATH) await change(["config", "core.longpaths", "true"], at);
}

/**
 * A working folder that came made a worktree of a clone, where nobody works yet (`at`): on its commit, its files and what
 * is staged as they stood there. Made already, what changed since alone is written.
 * @param {{ top: string, at: string, to: string, work: Work, signal?: AbortSignal }} o  `to`: where it will stand
 */
export async function treeMade({ top, at, to, work, signal }) {
  const { common } = await repoPlaceOf(top);
  if (!existsSync(join(at, ".git"))) {
    await treeDropped({ top, at });
    mkdirSync(dirname(at), { recursive: true });
    await worktreeRecords(String(common), { alone: true }, () => change(["worktree", "add", "-q", "--no-checkout", "--detach", at, work.commit], top, { signal }));
  } else {
    // Nobody works in it yet: a lock of git's there is of one that was ended.
    for (const lock of ["index.lock", "HEAD.lock"]) await removeFile(await must(["rev-parse", "--path-format=absolute", "--git-path", lock], at));
    await change(["update-ref", "--no-deref", "HEAD", work.commit], at);
  }
  await longToo(at, work.snapshot, to);
  await change([...WRITES, "read-tree", "--reset", "-u", work.snapshot], at, { signal });
  await whole(at);
  await staged(at, work.index, { signal });
}
/** …taken away again, its record with it. @param {{ top: string, at: string }} o  `at`: in a folder of its own */
export async function treeDropped({ top, at }) {
  await removeTree(at, { tries: 10, delayMs: 200 });
  const { common } = existsSync(top) ? await repoPlaceOf(top) : { common: "" };
  // Its record is known by where it was, which the folder around it still says.
  if (common && existsSync(dirname(dirname(at)))) {
    mkdirSync(dirname(at), { recursive: true });
    await worktreeRecords(common, { alone: true }, () => unrecorded(real(common), [at]));
  }
  await removeTree(dirname(at), { tries: 10, delayMs: 200 });
}
/**
 * …put where it will stand, on its branch. `moved`: the rename, which waits for a program that holds a file.
 * @param {{ top: string, at: string, to: string, branch: string, had?: string, commit: string, moved: (from: string, to: string) => Promise<void> }} o  `branch`: "" for none; `had`: the commit that one was on as it was picked, "" where there was none
 */
export async function treePlaced({ top, at, to, branch, had = "", commit, moved }) {
  const { common } = await repoPlaceOf(top);
  if (existsSync(join(at, ".git"))) {
    // One the person made for it, with nothing in it: only on some systems does a folder take the place of another.
    await rmdir(to).catch((e) => {
      if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(e?.code)) throw e;
    });
    await moved(at, to);
  } else if (!existsSync(join(to, ".git"))) throw copyFailure(`what came for ${to} is gone`, "GONE");
  await worktreeRecords(String(common), { alone: true }, () => change(["worktree", "repair", to], top));
  await removeTree(dirname(at), { tries: 10, delayMs: 200 });
  await onBranch(to, branch, had, commit);
}
/** The commit a branch of a repository is on; "" where there is none. @param {string} folder @param {string} branch */
export const tipOf = async (folder, branch) => (await gitWithoutHooks(["rev-parse", "--verify", "-q", branch], { cwd: folder })).out;
/** A folder put on a branch at the commit it stands on: the branch goes on from where it was seen (`had`) alone, and no other folder is on it. @param {string} folder @param {string} branch @param {string} had @param {string} commit */
async function onBranch(folder, branch, had, commit) {
  const ref = branch || "HEAD";
  const its = (await gitWithoutHooks(["symbolic-ref", "-q", "HEAD"], { cwd: folder })).out === branch;
  if (branch && !its && (await branchesOut(folder, folder)).has(branch)) throw copyFailure(`another folder is on ${branchWords(branch)} by now`, "MOVED");
  const now = await tipOf(folder, ref);
  if (now !== commit) {
    if (now !== had || (had && !(await isIn(folder, had, commit)))) throw copyFailure(`${branchWords(branch)} went on in ${folder} as this chat's work was put there`, "MOVED");
    await change(["update-ref", ...(branch ? [] : ["--no-deref"]), "-m", "filament: a chat came here", ref, commit, had || NONE.padEnd(commit.length, "0")], folder);
  }
  if (branch && !its) await change(["symbolic-ref", "-m", "filament: a chat came here", "HEAD", branch], folder);
}

/**
 * Why a chat's work cannot go into a clone's own folder, in words; "" where it can: it is on the chat's branch, or on
 * none of its own; it has nothing that is not committed, no commit the chat's lacks, nothing where a file comes, and git
 * would write there. @param {{ top: string, work: Work, transfer: string, lockMs?: number }} o  what came is taken in already
 */
export async function inTheWay({ top, work, transfer, lockMs }) {
  const no = await barred(top, work, await cloneAt(top));
  if (no) return no;
  // git asked whether it would, on an index beside the folder's own: what it was told not to look at is in nothing above.
  try {
    return await withIndex(top, { transfer, lockMs }, async (env) => {
      await refreshed(top, { env });
      const r = await gitWithoutHooks([...WRITES, "read-tree", "-n", "-m", "-u", "HEAD", work.snapshot], { cwd: top, env, timeoutMs: LONG_MS });
      return r.code === 0 ? "" : `git would not write this chat's work there: ${r.error || firstLine(r.err)}`;
    });
  } catch (/** @type {any} */ e) {
    if (e?.code === "HELD") return e.message;
    throw e;
  }
}
/** …as the folder itself says it. @param {string} top @param {Work} work @param {Clone | null} c  how it stands @returns {Promise<string>} */
async function barred(top, work, c) {
  if (!c) return "git reads no repository there any more";
  if (c.half) return `it is in the middle of ${c.half}`;
  if (c.branch !== work.branch) return `it is on ${branchWords(c.branch)}`;
  if (c.changes) return CHANGED;
  if (!(await isIn(top, c.commit, work.commit))) return "it has commits this chat's branch has not";
  const there = await inThePlace(top, c.commit, work.snapshot);
  return there ? `${there} stands there, which git does not track, where a file of this chat's comes` : "";
}
/** How the paths of a commit and of a tree differ: each with what it is there, "" where it is gone, and its mode. @param {string} top @param {string} from @param {string} to */
async function changesOf(top, from, to) {
  /** @type {Map<string, { was: string, sha: string, mode: string }>} */
  const out = new Map();
  /** @type {{ was: string, sha: string, mode: string } | null} */
  let next = null;
  const r = await nulParts([...NO_LOCKS, "diff-tree", "-r", "--no-renames", "--no-abbrev", "-z", from, to], top, (l) => {
    if (next) return void (out.set(l, next), (next = null));
    const [, mode, was, sha] = l.split(" ");
    next = { was: /^0+$/.test(was) ? "" : was, sha: /^0+$/.test(sha) ? "" : sha, mode };
  });
  if (r.code !== 0) throw copyFailure(`git cannot read ${top}: ${firstLine(r.err)}`, "GIT");
  return out;
}
/** What stands in a clone's folder that git does not track where a file of a tree comes, or where a folder is needed for one: the first; "" for nothing. @param {string} top @param {string} commit  what it is on, with nothing changed @param {string} tree */
async function inThePlace(top, commit, tree) {
  const as = foldsNames(process.platform) ? foldedPath : (/** @type {string} */ p) => p;
  const next = await changesOf(top, commit, tree);
  // What git takes away there itself, by a name this system takes for the same.
  const goes = new Set([...next].filter(([, to]) => !to.sha).map(([p]) => as(p)));
  /** @type {Set<string>} */
  const seen = new Set();
  for (const [path] of [...next].filter(([, to]) => !to.was)) {
    const names = path.split("/");
    // From the top down: under a file there is nothing to look at.
    for (let n = 1; n <= names.length; n++) {
      const at = names.slice(0, n).join("/");
      const last = n === names.length;
      if (seen.has(as(at)) && !last) continue;
      seen.add(as(at));
      const st = lstatSync(join(top, at), { throwIfNoEntry: false });
      if (!st) break;
      if (st.isDirectory() && !last) continue;
      if (!st.isDirectory()) {
        if (goes.has(as(at))) break;
        return at;
      }
      let own = "";
      await nulParts([...NO_LOCKS, "ls-files", "-o", "--directory", "--no-empty-directory", "-z", "--", `:(literal)${at}`], top, (p) => void (own ||= p));
      if (own) return own.replace(/\/$/, "");
    }
  }
  return "";
}
/** A branch for the person. @param {string} ref */
export const branchWords = (ref) => (ref ? ref.replace(HEADS, "") : "no branch");
/** What a clone with work of its own is said to have. */
export const CHANGED = "it has changes of its own that are not committed";

/**
 * Something done on an index beside a folder's own, copied from it. `hold`: the folder's own is locked meanwhile, as git
 * locks it, so that no other git changes it, and the other takes its place after.
 * @template T @param {string} top @param {{ transfer: string, hold?: boolean, lockMs?: number }} o @param {(env: Record<string, string>) => Promise<T>} work @returns {Promise<T>}
 */
async function withIndex(top, { transfer, hold = false, lockMs = LOCK_MS }, work) {
  const index = await indexOf(top);
  const lock = `${index}.lock`;
  const own = `${index}.filament-${transfer.slice(0, 8)}`;
  const text = `${own}-held`;
  await writeFile(text, lockWords(transfer));
  try {
    await lockTaken({ beside: text, lock, folder: top, ms: lockMs });
    if (!hold) await removeFile(lock);
    await indexCopied(index, own);
    const out = await work({ GIT_INDEX_FILE: own });
    if (hold) await rename(own, index);
    return out;
  } finally {
    await unlocked(lock, transfer);
    for (const f of [own, `${own}.lock`, text]) await removeFile(f);
  }
}
/**
 * The chat's work put in a clone's own folder, which stood as `inTheWay` asks. `was`: the commit it stood on; `had`: the
 * one its branch to be was on; `whole`: its files stand there since before a stop (`takenBack`). Its index is held until
 * all of it is there, and how it stands is looked at once more under that: what the person did there meanwhile is theirs,
 * and nothing is written (code WORKED). HEAD goes on once the files stand. `begins`: told as the first of them is
 * written: until then all of the folder is the person's.
 * @param {{ top: string, work: Work, branch: string, had?: string, was: string, transfer: string, whole?: boolean, begins?: () => void, lockMs?: number }} o
 */
export async function putInPlace({ top, work, branch, was, had = branch === work.branch ? was : "", transfer, whole: stand = false, begins, lockMs }) {
  if (!stand) await longToo(top, work.snapshot);
  await withIndex(top, { transfer, hold: true, lockMs }, async (env) => {
    const c = await cloneAt(top);
    if (stand) {
      if (!c || ![was, work.commit].includes(c.commit) || ![work.branch, branch].includes(c.branch)) throw copyFailure(`${top} was worked in as this chat's work was put there`, "HELD");
    } else {
      const no = (await barred(top, work, c)) || (c?.commit === was ? "" : "it went on to another commit");
      if (no) throw copyFailure(no, "WORKED");
      await refreshed(top, { env });
      begins?.();
      await change([...WRITES, "read-tree", "-m", "-u", was, work.snapshot], top, { env });
      await whole(top, env);
    }
    await onBranch(top, branch, had, work.commit);
    // What the person staged after a stop stays staged, over what the chat had: theirs goes on from the chat's commits too.
    const theirs = stand ? await changesOf(top, was, await must([...WHOLE, "write-tree"], top, { env })) : new Map();
    await staged(top, work.index, { env });
    if (!theirs.size) return;
    const none = NONE.padEnd(work.index.length, "0");
    await change([...WHOLE, "update-index", "--replace", "-z", "--index-info"], top, { env, input: [...theirs].map(([p, to]) => `${to.sha ? `${to.mode} ${to.sha}` : `0 ${none}`}\t${p}\0`).join("") });
    await refreshed(top, { env });
  });
}
/** The tree of a commit. @param {string} top @param {string} commit */
const treeOf = (top, commit) => must(["rev-parse", `${commit}^{tree}`], top);
/**
 * What `putInPlace` left of itself where it was cut short, in a folder that stood on `was` with nothing changed: true where
 * the chat's files stand whole, and it can be gone on with: on the branch the folder was on, or `branch`, the one it was
 * to go on on. Else each of them there is taken away again and what stood there is back; what anyone wrote since is as
 * they wrote it. @param {{ top: string, work: Work, was: string, branch?: string, transfer: string, lockMs?: number }} o
 */
export async function takenBack({ top, work, was, branch = work.branch, transfer, lockMs }) {
  return withIndex(top, { transfer, hold: true, lockMs }, async (env) => {
    const next = await changesOf(top, was, work.snapshot);
    const added = [...next].filter(([p, to]) => !to.was && lstatSync(join(top, p), { throwIfNoEntry: false })?.isDirectory() === false).map(([p]) => p);
    const now = await asItStands(top, `${env.GIT_INDEX_FILE}-now`, undefined, added);
    // The branch goes on last. One the person put the folder on since stays under it, and the chat's work goes beside.
    const its = [work.branch, branch].includes(now.branch);
    if (now.commit !== was) return its && now.commit === work.commit;
    const own = await changesOf(top, was, now.snapshot);
    const all = [...next].filter(([, to]) => to.was !== to.sha);
    const ours = all.filter(([p, to]) => own.get(p)?.sha === to.sha);
    // Where no file of the chat's differs, what is staged alone says that it was put there.
    if (its && ours.length === all.length && (all.length || now.index === work.index)) return true;
    // Someone staged something since: what is in the folder is theirs to sort out, and the chat's work goes beside it.
    if (now.index !== (await treeOf(top, was))) return false;
    // git takes a file away before it writes the next one: one that is gone was on its way.
    for (const [p, to] of all) if (to.sha && own.get(p) && own.get(p)?.sha !== to.sha && (own.get(p)?.sha ? await cutShort(top, p, to.sha) : to.was)) ours.push([p, to]);
    for (const [p, to] of ours) {
      if (to.was) continue;
      await removeFile(join(top, p));
      for (let up = dirname(p); up !== "."; up = dirname(up)) if (!(await rmdir(join(top, up)).then(() => true, () => false))) break;
    }
    const back = ours.filter(([, to]) => to.was).map(([p]) => `${p}\0`);
    if (back.length) await change([...WRITES, "checkout-index", "-f", "-u", "-z", "--stdin"], top, { env, input: back.join("") });
    return false;
  });
}
/** Whether a file is the beginning of what git was to write there: a machine that goes off leaves the rest of one out, or empty. @param {string} top @param {string} path @param {string} sha */
async function cutShort(top, path, sha) {
  const at = join(top, path);
  const st = await lstat(at);
  if (!sha || !st.isFile() || st.size > CUT_MOST) return false;
  const all = await gitBytes([...NO_LOCKS, "cat-file", "--filters", `--path=${path}`, sha], { cwd: top });
  const has = await readFile(at);
  return all.code === 0 && has.length <= all.out.length && has.every((b, i) => b === 0 || b === all.out[i]);
}
