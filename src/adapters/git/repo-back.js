// @ts-check
// A repository whose project went to another machine with a chat and comes back with it (services/move): what was
// committed, staged and stashed there joined to what stands here. Nothing of git's own files is written over: the
// commits this machine has not come as a pack that git itself takes in and proves whole, and each branch and tag is
// decided by three looks — as it went, as it is there, as it is here. One this machine did not touch takes the other's;
// one that has the other's commits in it is the newer; where both went their own way the chat's is taken, and this
// machine's is kept beside it under a name that says so.
//
// There `packGit` writes what goes; here `takeGit` takes the commits in and proves them, before the chat is given, and
// `joinGit` puts the branches, HEAD, what is staged and the stashes where they belong, once the files stand. It works
// from what it finds: cut short, it is done again.
import { createHash } from "node:crypto";
import { constants, createReadStream, existsSync, mkdirSync } from "node:fs";
import { copyFile, link, open, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { copyFailure, isRef, isSha } from "../../core/move-wire.js";
import { removeFile, removeTree } from "../../files/remove-tree.js";
import { NO_LOCKS, withoutCredentials } from "./inspect.js";
import { linesIn } from "./line-ends.js";
import { halfDone } from "./half-done.js";
import { branchesHeld, nulParts, real, same, settingsIn, writeWhole } from "./move-repo.js";
import { worktreeList } from "./places.js";
import { firstLine, git, repoPlaceOf } from "./snapshot.js";
import { namesCopy } from "./worktree-records.js";
import { gitBytes } from "./worktree.js";

/** What `packGit` says it wrote, in its folder; and what `joinGit` is about to do there, so that one cut short still tells it. */
const SAID = "git.json";
const JOINED = "joined.json";
/** Where the commits that came are held till a branch has them. */
export const ARRIVING = "refs/filament/arriving/";
/** Filament's own names for this machine's dealings with others: no part of a chat's project. */
const OWN = [ARRIVING, "refs/filament/sent/", "refs/filament/copies/", "refs/filament/back/", "refs/filament/kept/"];
/** The settings a repository is given by work in it: its remotes, what its branches follow, its modules. */
const GIVEN = /^(?:remote|branch|submodule|lfs)\./i;
/** The largest a file is that stands for one git LFS keeps. */
const POINTER_MOST = 1024;
/** How long a pack may take, made or taken in; and how long a lock of git's is waited for. */
export const LONG_MS = 12 * 60 * 60_000;
const LOCK_MS = 20_000;
const NONE = "0".repeat(40);
const HEADS = "refs/heads/";

/**
 * A repository as it stands: `trees`, each working folder by its name on the wire, with the one its repository goes by
 * (`repo`), its branch or commit (`head`), and what is staged, as one hash; by `repo` its refs, its stashes, and the
 * settings work in it gave it.
 * @typedef {{ repo: string, head: string, commit: string, index: string }} Tree
 * @typedef {{ trees: Record<string, Tree>, refs: Record<string, Record<string, string>>, stashes: Record<string, string[]>, settings: Record<string, [string, string][]> }} Git
 * @typedef {{ trees: Record<string, Tree & { file: string }>, refs: Record<string, string>, stashes: { sha: string, words: string }[], staged: string[], pack: string, lfs: string[],
 *   settings: [string, string][], exclude: string, module: boolean, some?: boolean, names?: Record<string, string>, stay?: string[], lines?: import("../../core/line-ends.js").Machine | null }} Gone  one repository as `packGit` writes it down; `staged`: what is staged, as trees; `some`: of the chat's branches
 *   alone, each by the name it has where it goes (`names`: where that is another than its own); `stay`: those made there since that the chat was never on, which do not come; `lines`: what git is told of line ends there
 * What two repositories have in common where one of them is the person's own: the chat's branches, and the tags on them,
 * each at the commit both had it on last (`refs`), and by the name it has on the other where that is another (`names`).
 * @typedef {import("../../core/move-wire.js").Common} Common
 * …since a time (`at`), and how the one here stood then (`was`). @typedef {Common & { at: number, was: Git | null }} Shared
 * @typedef {{ tree: string, on: string, sha: string }} Staged  what was staged in a folder here, as a tree, the commit it was staged on, and the stash made of it ("" where there is nothing to keep)
 * @typedef {{ saved: { tree: string, name: string, as: string }[], notes: string[], staged: Record<string, Staged> }} Joined
 *   `saved`: this machine's own branches and tags the chat's took the place of; `staged`: what was staged in each folder
 *   here since the project went
 */

/** What git answers, or its words thrown. @param {string[]} args @param {string} cwd @param {{ input?: any, signal?: AbortSignal, env?: Record<string, string>, long?: boolean }} [o] */
export async function must(args, cwd, { input = null, signal, env, long = false } = {}) {
  return outOf(await git(args, { cwd, input, signal, ...(env ? { env } : {}), ...(long ? { timeoutMs: LONG_MS } : {}) }), cwd);
}
/** What git answered, where it did. @param {Awaited<ReturnType<typeof git>>} r @param {string} cwd */
function outOf(r, cwd) {
  if (r.code !== 0) throw copyFailure(`git failed in ${cwd}: ${r.error || firstLine(r.err)}`, "GIT");
  return r.out;
}
/** The repository whose working folder this is; null where it is none. @param {string} folder */
async function repoAt(folder) {
  if (!existsSync(join(folder, ".git"))) return null;
  const p = await repoPlaceOf(folder);
  return p.repo && p.common && same(real(p.repo)) === same(real(folder)) ? { common: real(p.common), gitDir: real(p.gitDir || p.common) } : null;
}
/** @param {string} folder @param {AbortSignal} [signal] */
async function refsOf(folder, signal) {
  /** @type {Record<string, string>} */
  const refs = {};
  const r = await nulParts([...NO_LOCKS, "for-each-ref", "--format=%(refname) %(objectname) %(symref)%00"], folder, (p) => {
    const [name, sha, link] = p.trim().split(" ");
    if (name && !link && name !== "refs/stash" && !OWN.some((o) => name.startsWith(o))) refs[name] = sha;
  }, signal);
  if (r.code !== 0) throw copyFailure(`git cannot read ${folder}: ${firstLine(r.err)}`, "GIT");
  return refs;
}
/** The stashes, the newest first. @param {string} folder @returns {Promise<{ sha: string, words: string }[]>} */
async function stashesOf(folder) {
  if ((await git(["rev-parse", "--verify", "-q", "refs/stash"], { cwd: folder })).code !== 0) return [];
  const out = await must([...NO_LOCKS, "-c", "log.showSignature=false", "stash", "list", "-z", "--format=%H %gs"], folder);
  return out.split("\0").filter(Boolean).map((l) => ({ sha: l.slice(0, l.indexOf(" ")), words: l.slice(l.indexOf(" ") + 1) }));
}
/** A working folder's branch or commit, and what is staged. @param {string} folder @param {AbortSignal} [signal] */
async function standing(folder, signal) {
  const h = createHash("sha256");
  const [commit, branch, listed] = await Promise.all([
    git(["rev-parse", "--verify", "-q", "HEAD"], { cwd: folder }), git(["symbolic-ref", "-q", "HEAD"], { cwd: folder }),
    nulParts([...NO_LOCKS, "ls-files", "-s", "-v", "-z"], folder, (p) => void h.update(`${p}\0`), signal),
  ]);
  if (commit.error || branch.error || listed.code !== 0) throw copyFailure(`git cannot read ${folder}: ${commit.error || branch.error || firstLine(listed.err)}`, "GIT");
  return { commit: commit.out, head: branch.out || commit.out, index: h.digest("hex") };
}

/** The repositories of a project's folders as they stand. @param {Record<string, string>} trees  each folder by its name on the wire; one git reads no repository in is left out @param {{ signal?: AbortSignal }} [o] @returns {Promise<Git>} */
export async function gitOf(trees, { signal } = {}) {
  /** @type {Git} */
  const out = { trees: {}, refs: {}, stashes: {}, settings: {} };
  /** @type {Map<string, { wire: string, folder: string, main: boolean, common: string }[]>} */
  const repos = new Map();
  for (const [wire, folder] of Object.entries(trees).sort(([a], [b]) => (a < b ? -1 : 1))) {
    signal?.throwIfAborted();
    const at = await repoAt(folder);
    if (at) repos.set(same(at.common), [...(repos.get(same(at.common)) ?? []), { wire, folder, main: same(at.common) === same(at.gitDir), common: at.common }]);
  }
  for (const own of repos.values()) {
    const lead = own.find((t) => t.main) ?? own[0];
    for (const t of own) out.trees[t.wire] = { repo: lead.wire, ...(await standing(t.folder, signal)) };
    out.refs[lead.wire] = await refsOf(lead.folder, signal);
    out.stashes[lead.wire] = (await stashesOf(lead.folder)).map((s) => s.sha);
    out.settings[lead.wire] = (await settingsIn(join(lead.common, "config"))).filter(([k]) => GIVEN.test(k)).map(([k, v]) => [k, withoutCredentials(v)]);
  }
  return out;
}
/** Every commit a repository is known to have by what stands in it. @param {Git} g @param {string} repo */
const tipsIn = (g, repo) => [...new Set([...Object.values(g.refs[repo]), ...g.stashes[repo], ...Object.values(g.trees).filter((t) => t.repo === repo).map((t) => t.commit)])].filter(Boolean);
/**
 * What of it the other machine needs to know: each folder's repository, and the commits each has.
 * @typedef {{ trees: Record<string, { repo: string }>, tips: Record<string, string[]> }} Tips
 * @param {Git} g @returns {Tips}
 */
export const tipsOf = (g) => ({ trees: Object.fromEntries(Object.entries(g.trees).map(([w, t]) => [w, { repo: t.repo }])), tips: Object.fromEntries(Object.keys(g.refs).map((r) => [r, tipsIn(g, r)])) });
/** What a repository of one look is in another: by any working folder they share. @param {{ trees: Record<string, { repo: string }> } | null | undefined} g @param {string[]} wires */
const repoIn = (g, wires) => wires.map((w) => g?.trees[w]?.repo).find((r) => r) ?? "";

// There ---------------------------------------------------------------------------------------------------------------

/**
 * What the repositories here have that the other machine's have not, written into a folder of its own, made anew.
 * @param {{ trees: Record<string, string>, there: Tips, at: string, signal?: AbortSignal, shared?: Shared | null }} o  `there`: the other machine's as they stand
 * @returns {Promise<Git>}  how these stand
 */
export async function packGit({ trees, there, at, signal, shared = null }) {
  await removeTree(at);
  mkdirSync(at, { recursive: true });
  const now = await gitOf(trees, { signal });
  /** @type {Gone[]} */
  const gone = [];
  for (const repo of Object.keys(now.refs)) {
    const n = gone.length;
    const folder = trees[repo];
    const place = /** @type {{ common: string, gitDir: string }} */ (await repoAt(folder));
    const own = Object.keys(now.trees).filter((w) => now.trees[w].repo === repo);
    // One that came to be here since is the chats' own, and goes whole.
    const common = shared && repoIn(shared.was, own) ? shared : null;
    /** @type {Gone["trees"]} */
    const stand = {};
    /** @type {string[]} */
    const staged = [];
    for (const [i, w] of own.entries()) {
      const index = await must(["rev-parse", "--path-format=absolute", "--git-path", "index"], trees[w]);
      const file = existsSync(index) ? `${n}-${i}.index` : "";
      stand[w] = { ...now.trees[w], file };
      if (!file) continue;
      await copyFile(index, join(at, file));
      const env = { GIT_INDEX_FILE: join(at, file) };
      await git(["update-index", "--no-split-index", "--no-untracked-cache"], { cwd: trees[w], env });
      // Its files are the other machine's own, with that one's line ends.
      if (common) await sizesLet(trees[w], env, signal);
      const tree = await git(["write-tree"], { cwd: trees[w], env });
      if (tree.code !== 0) throw copyFailure(`${trees[w]} has files git holds two versions of, or cannot read: settle them there first (${tree.error || firstLine(tree.err)})`, "UNMERGED");
      staged.push(tree.out);
    }
    const some = common ? await branchesShared({ trees, own, now, repo, shared: common }) : null;
    const refs = some ? some.refs : now.refs[repo];
    if (some) for (const w of own) stand[w].head = some.as.get(stand[w].head) ?? stand[w].head;
    const stashes = some ? [] : await stashesOf(folder);
    const had = await known(folder, there.tips[repoIn(there, own)] ?? [], signal);
    const wants = [...new Set([...(some ? [...Object.values(refs), ...own.map((w) => now.trees[w].commit)].filter(Boolean) : tipsIn(now, repo)), ...staged])].filter((s) => !had.has(s));
    const pack = wants.length ? `${n}.pack` : "";
    const revs = `${wants.join("\n")}\n${[...had].map((s) => `^${s}\n`).join("")}`;
    if (pack) {
      const id = await must(["-c", "pack.packSizeLimit=0", "pack-objects", "--revs", "-q", "--delta-base-offset", join(at, `${n}`)], folder, { input: revs, signal, long: true });
      await rename(join(at, `${n}-${id}.pack`), join(at, pack));
      for (const end of ["idx", "rev"]) await removeFile(join(at, `${n}-${id}.${end}`));
    }
    const lfs = pack && existsSync(join(place.common, "lfs/objects")) ? await pointers(folder, revs, signal) : [];
    const large = await lfsTaken(place.common, lfs, join(at, `${n}.lfs`));
    gone.push({ trees: stand, refs, ...(some ? { some: true, names: some.names, stay: some.stay } : {}), stashes, staged, pack, lfs: large, settings: some ? [] : now.settings[repo], exclude: some ? "" : await readFile(join(place.common, "info/exclude"), "utf8").catch(() => ""), module: /[\\/]\.git[\\/]modules[\\/]/i.test(place.gitDir), lines: await linesIn(folder) });
  }
  await writeFile(join(at, SAID), JSON.stringify(gone));
  return now;
}
/** An empty file, and one git was only told of (`add -N`): its size says nothing of either. */
const EMPTY = new Set(["e69de29bb2d1d6434b8b29ae775ad8c2e48c5391", "473a0f4c3be8a93681a267e3b1e9a7dcda1185436fe141f7749120a303721813"]);
/**
 * What an index says of its files' sizes let go of: git takes one of another size for changed, unread, and a text has
 * another where it has other line ends. Those git was told to look at no more stay so. @param {string} folder @param {Record<string, string>} env  of the index @param {AbortSignal} [signal]
 */
async function sizesLet(folder, env, signal) {
  const said = await gitBytes(["ls-files", "-s", "-v", "-z"], { cwd: folder, env, signal });
  const rows = said.out.toString("latin1").split("\0").flatMap((l) => {
    const [, mode, sha] = /^H (\d+) ([0-9a-f]+) 0\t/.exec(l) ?? [];
    return !mode || mode === "160000" || EMPTY.has(sha) ? [] : [`${l.slice(2)}\0`];
  });
  const r = said.code === 0 ? await gitBytes(["update-index", "-z", "--index-info"], { cwd: folder, env, input: Buffer.from(rows.join(""), "latin1"), signal }) : said;
  if (r.code !== 0) throw copyFailure(`git cannot read ${folder}: ${firstLine(r.err)}`, "GIT");
}
/**
 * The branches a chat's folders were on since a time, and are on now, with what changed of them, and the tags made on
 * them, by the names the other machine has them by. @param {{ trees: Record<string, string>, own: string[], now: Git, repo: string, shared: Shared }} o
 * @returns {Promise<{ refs: Record<string, string>, as: Map<string, string>, names: Record<string, string>, stay: string[] }>}  `as`: each by its name here; `names`: those that have another there, by that; `stay`: made here since, and no chat's
 */
async function branchesShared({ trees, own, now, repo, shared }) {
  const all = now.refs[repo];
  const was = shared.was?.refs[repoIn(shared.was, own)] ?? {};
  const heads = new Set(own.map((w) => now.trees[w].head).filter((h) => h.startsWith(HEADS)));
  const been = new Set([...heads, ...own.map((w) => String(shared.was?.trees[w]?.head)), ...Object.keys(shared.refs)].filter((b) => b.startsWith(HEADS) && all[b]));
  for (const w of own) {
    const said = await git([...NO_LOCKS, "log", "-g", "--date=unix", "--format=%gd%x09%gs", "HEAD", "--"], { cwd: trees[w] });
    for (const l of said.out.split("\n")) {
      const [, at, from, to] = /^HEAD@\{(\d+)\}\tcheckout: moving from (\S+) to (\S+)$/.exec(l.trim()) ?? [];
      if (at && Number(at) * 1000 >= shared.at - 1000) for (const name of [from, to]) if (all[`${HEADS}${name}`]) been.add(`${HEADS}${name}`);
    }
  }
  /** @type {Record<string, string>} */
  const refs = {};
  /** @type {Map<string, string>} */
  const as = new Map();
  // One that has another name there keeps that: no other takes it.
  const given = new Set(Object.values(shared.names));
  for (const name of [...been].sort()) {
    if (all[name] === was[name] && !heads.has(name)) continue;
    let to = shared.names[name] ?? name;
    if (!shared.names[name]) for (let n = 2; given.has(to); n++) to = `${name}-${n}`;
    given.add(to);
    as.set(name, to);
    refs[to] = all[name];
  }
  const tags = Object.keys(all).filter((name) => name.startsWith("refs/tags/") && was[name] !== all[name]);
  if (tags.length)
    for (const b of been) {
      const on = new Set((await must([...NO_LOCKS, "for-each-ref", `--merged=${all[b]}`, "--format=%(refname)", "refs/tags"], trees[own[0]])).split("\n").map((l) => l.trim()));
      for (const name of tags) if (on.has(name)) refs[name] = all[name];
    }
  const stay = Object.keys(all).filter((name) => name.startsWith(HEADS) && !was[name] && !been.has(name));
  return { refs, as, names: Object.fromEntries([...as].filter(([a, b]) => a !== b).map(([a, b]) => [b, a])), stay };
}
/** Those of some commits a repository has. @param {string} folder @param {string[]} shas @param {AbortSignal} [signal] */
export async function known(folder, shas, signal) {
  if (!shas.length) return new Set();
  const out = await must(["cat-file", "--batch-check=%(objectname) %(objecttype)"], folder, { input: `${[...new Set(shas)].join("\n")}\n`, signal });
  return new Set(out.split("\n").flatMap((l) => (l.endsWith(" missing") ? [] : [l.split(" ")[0]])));
}
/** Where a repository keeps a file of git LFS. @param {string} common @param {string} oid */
export const lfsFile = (common, oid) => join(common, "lfs/objects", oid.slice(0, 2), oid.slice(2, 4), oid);
/** Those of some files of git LFS a repository has, laid in a folder to be sent; the others git LFS fetches from the project's server there, as it would have here. @param {string} common @param {string[]} oids @param {string} to */
export async function lfsTaken(common, oids, to) {
  const had = oids.filter((oid) => existsSync(lfsFile(common, oid)));
  if (had.length) mkdirSync(to, { recursive: true });
  for (const oid of had) await link(lfsFile(common, oid), join(to, oid)).catch(() => copyFile(lfsFile(common, oid), join(to, oid)));
  return had;
}
/** Files of git LFS that came put where a repository keeps them. @param {string} from @param {string[]} oids @param {string} common */
export async function lfsPut(from, oids, common) {
  for (const oid of oids) {
    const to = lfsFile(common, oid);
    if (existsSync(to)) continue;
    mkdirSync(dirname(to), { recursive: true });
    await copyFile(join(from, oid), `${to}.filament-tmp`);
    await rename(`${to}.filament-tmp`, to);
  }
}
/** The files git LFS keeps that some commits or trees name. @param {string} folder @param {string} revs @param {AbortSignal} [signal] */
export async function pointers(folder, revs, signal) {
  const names = await gitBytes(["rev-list", "--objects", "--no-object-names", "--stdin"], { cwd: folder, input: Buffer.from(revs), signal });
  const sizes = await gitBytes(["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"], { cwd: folder, input: names.out, signal });
  const small = sizes.out.toString("utf8").split("\n").flatMap((l) => {
    const [sha, type, size] = l.split(" ");
    return type === "blob" && Number(size) <= POINTER_MOST ? [sha] : [];
  });
  if (names.code !== 0 || sizes.code !== 0) throw copyFailure(`git cannot read ${folder}: ${firstLine(names.err || sizes.err)}`, "GIT");
  const oids = new Set();
  for (let i = 0; i < small.length; i += 10_000) {
    const said = await gitBytes(["cat-file", "--batch"], { cwd: folder, input: Buffer.from(`${small.slice(i, i + 10_000).join("\n")}\n`), signal });
    for (const [, oid] of said.out.toString("latin1").matchAll(/^version https:\/\/git-lfs[^\n]*\n(?:[^\n]*\n)??oid sha256:([0-9a-f]{64})$/gm)) oids.add(oid);
  }
  return [...oids];
}

// Here ----------------------------------------------------------------------------------------------------------------

/** What is half done in a working folder here, in words; "" where nothing is, or no repository. @param {string} folder */
async function halfIn(folder) {
  const at = await repoAt(folder);
  if (!at) return "";
  return halfDone(at.gitDir) || ((await must([...NO_LOCKS, "ls-files", "-u", "-z"], folder)) ? "a merge" : "");
}
/**
 * Why nothing can be joined to these folders now, each in words: work in them is half done. @param {string[]} folders
 * @returns {Promise<{ code: string, words: string }[]>}
 */
export async function busyIn(folders) {
  const out = [];
  for (const folder of folders) {
    const what = await halfIn(folder);
    if (what) out.push({ code: "UNDER_WAY", words: `${folder} is in the middle of ${what}: finish it or give it up first` });
  }
  return out;
}

/** What the other machine wrote of its repositories, none but what git takes for a name or a commit in it. @param {string} at @returns {Promise<Gone[]>} */
async function goneIn(at) {
  /** @type {Gone[]} */
  const all = JSON.parse(await readFile(join(at, SAID), "utf8"));
  const none = (/** @type {any} */ v) => v === "" || isSha(v);
  for (const g of all) {
    const trees = Object.values(g.trees);
    if (!Object.entries(g.refs).every(([name, sha]) => isRef(name) && isSha(sha)) || !g.stashes.every((s) => isSha(s.sha)) || !g.staged.every(isSha) || !trees.every((t) => none(t.commit) && (none(t.head) || isRef(t.head)))
      || ![g.pack, ...trees.map((t) => t.file)].every((f) => /^(?:\d+(?:\.pack|-\d+\.index))?$/.test(f)) || !g.lfs.every((oid) => /^[0-9a-f]{64}$/.test(oid))) throw copyFailure("what came of the project's repositories is none", "BAD");
  }
  return all;
}
/** The one of a repository's folders that is one here; "" where it is new. @param {Gone} g @param {(wire: string) => string} place */
async function homeOf(g, place) {
  for (const w of Object.keys(g.trees)) if (await repoAt(place(w))) return place(w);
  return "";
}
/** Every commit that came, and what was staged. @param {Gone} g */
const cameOf = (g) => [...new Set([...Object.values(g.refs), ...g.stashes.map((s) => s.sha), ...Object.values(g.trees).map((t) => t.commit), ...g.staged].filter(Boolean))];
/** @param {string} at @param {Gone} g @param {string[]} where  git's own words for the repository @param {string} cwd @param {AbortSignal} [signal] */
const indexed = (at, g, where, cwd, signal) => packTaken({ pack: g.pack && join(at, g.pack), came: cameOf(g), where, cwd, signal });
/**
 * A pack taken into a repository, and what came by it proven whole there. @param {{ pack: string, came: string[], where?: string[], cwd: string, signal?: AbortSignal }} o
 *   `pack`: "" where the repository had it all; `where`: git's own words for the repository
 */
export async function packTaken({ pack, came, where = [], cwd, signal }) {
  if (pack) await must([...where, "index-pack", "--stdin", "--fix-thin"], cwd, { input: createReadStream(pack), signal, long: true });
  const whole = await git([...where, "rev-list", "--objects", "--stdin", "--not", "--all", "--quiet"], { cwd, input: `${came.join("\n")}\n`, signal, timeoutMs: LONG_MS });
  if (whole.code !== 0) throw copyFailure(`the project's commits did not come whole: ${whole.error || firstLine(whole.err)}`, "GIT");
}

/**
 * The commits that came taken into the repositories here, proven whole and held; no branch is touched. A repository
 * that is new here is proven beside, and made as the rest is joined.
 * @param {{ at: string, place: (wire: string) => string, transfer: string, signal?: AbortSignal }} o  `at`: the folder that came
 */
export async function takeGit({ at, place, transfer, signal }) {
  const repos = await goneIn(at);
  const [busy] = await busyIn(repos.flatMap((g) => Object.keys(g.trees).map(place)));
  if (busy) throw copyFailure(busy.words, busy.code);
  for (const [n, g] of repos.entries()) {
    const home = await homeOf(g, place);
    if (home) {
      await indexed(at, g, [], home, signal);
      const input = cameOf(g).map((sha, i) => `update ${ARRIVING}${transfer}/${i} ${sha}\n`).join("");
      if (input) await must(["update-ref", "--stdin"], home, { input });
      continue;
    }
    const aside = join(at, `${n}.new`);
    await removeTree(aside);
    mkdirSync(aside);
    await must(["init", "-q", "--bare", "--template=", aside], at);
    await indexed(at, g, ["--git-dir", aside], at, signal);
    await removeTree(aside);
  }
}
/** What git is told of line ends in each working folder that came, on the machine it came from, and what is staged in it there (`index`, a tree). @param {string} at */
export const linesThere = async (at) => (await goneIn(at)).flatMap((g) => Object.keys(g.trees).map((wire, i) => ({ wire, lines: g.lines, index: g.staged.length === Object.keys(g.trees).length ? g.staged[i] : "" })));
/** What `takeGit` holds let go of. @param {{ at: string, place: (wire: string) => string, transfer: string }} o */
export async function dropGit({ at, place, transfer }) {
  for (const g of await goneIn(at).catch(() => [])) {
    const home = await homeOf(g, place);
    if (home) await letGo(home, transfer);
  }
}
/** What is held for a transfer let go of. @param {string} folder @param {string} transfer */
export async function letGo(folder, transfer) {
  const names = await must(["for-each-ref", "--format=%(refname)", `${ARRIVING}${transfer}/`], folder);
  if (names) await must(["update-ref", "--stdin"], folder, { input: names.split("\n").map((r) => `delete ${r.trim()}\n`).join("") });
}

/** A machine's name as a part of a branch's. @param {string} name */
export const inRef = (name) => name.normalize("NFKD").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "the-other";
/** @param {string} folder @param {string} a @param {string} b  whether b has a in it */
export const isIn = async (folder, a, b) => (await git(["merge-base", "--is-ancestor", a, b], { cwd: folder })).code === 0;

/**
 * What came joined to what stands here, the files in their place already.
 * @param {{ at: string, place: (wire: string) => string, transfer: string, base: Git | null, common?: Common | null, here: string, there: string, signal?: AbortSignal }} o
 *   `base`: the repositories as they went; `common`: what one of them has in common with the other machine's, where one of the two is the person's own; `here`, `there`: the two machines' names
 * @returns {Promise<Joined & { trees: string[], common: Common | null }>}  `trees`: every working folder that came; `common`: what the two have in common from now on
 */
export async function joinGit({ at, place, transfer, base, common: shared = null, here, there, signal }) {
  const told = join(at, JOINED);
  /** @type {Joined} */
  const out = existsSync(told) ? JSON.parse(await readFile(told, "utf8")) : { saved: [], notes: [], staged: {} };
  const note = (/** @type {string} */ words) => void (out.notes.includes(words) || out.notes.push(words));
  const tell = () => writeWhole(told, JSON.stringify(out));
  /** @type {string[]} */
  const modules = [];
  /** @type {string[]} */
  const trees = [];
  let both = shared;
  for (const [n, g] of (await goneIn(at)).entries()) {
    signal?.throwIfAborted();
    const wires = Object.keys(g.trees);
    trees.push(...wires);
    let home = await homeOf(g, place);
    const fresh = !home;
    if (fresh) {
      home = place(wires.find((w) => g.trees[w].repo === w) ?? wires[0]);
      mkdirSync(home, { recursive: true });
      await must(["init", "-q", home], home);
    }
    // Made here before a stop, it may lack what came still; one that was here has it since it was proven.
    if ((await known(home, cameOf(g), signal)).size < cameOf(g).length) await indexed(at, g, [], home, signal);
    if (g.module && !repoIn(base, wires)) modules.push(home);
    const { common } = /** @type {{ common: string }} */ (await repoAt(home));
    /** Those work was begun in since the chat was given: git's part of them stays as it is. @type {Set<string>} */
    const busy = new Set();
    for (const w of wires) {
      const what = await halfIn(place(w));
      if (!what) continue;
      busy.add(w);
      note(`${place(w)} is in the middle of ${what}: its branch and what is staged there stay as they are`);
    }
    const free = wires.filter((w) => !busy.has(w));
    // Written down before a folder is made here: gone on with after a stop, its empty index is nobody's work.
    for (const w of free) out.staged[w] ??= fresh ? { ...NOTHING } : await stagedOf(place(w), base?.trees[w] ?? null, here);
    await tell();
    for (const w of wires) if (!(await repoAt(place(w)))) await attached(home, common, place(w), g.trees[w].commit, transfer);
    await git(["worktree", "repair", ...wires.map(place)], { cwd: home });
    const was = repoIn(base, wires);
    const had = { refs: base?.refs[was] ?? {}, stashes: base?.stashes[was] ?? [], settings: base?.settings[was] ?? [] };
    // Of the person's own repository a branch is the chat's by its name alone where the two exchanged it before.
    const named = await refsJoined({ home, wires: free.map(place), some: g.some === true, base: g.some ? Object.fromEntries(Object.entries(shared?.refs ?? {}).filter(([name]) => g.refs[name])) : had.refs, came: g.refs, here, there, tree: wires[0], out, note, tell });
    if (g.some) both = commonNow(both, g, named);
    if (g.stay?.length) {
      const names = g.stay.filter(isRef).map((b) => b.slice(HEADS.length));
      note(`${names.length === 1 ? "a branch" : "branches"} made on ${there} since that the chat was never on ${names.length === 1 ? "stays" : "stay"} there: ${names.slice(0, 5).join(", ")}${names.length > 5 ? ` and ${names.length - 5} more` : ""}`);
      await tell();
    }
    for (const w of free) await headJoined({ folder: place(w), base: base?.trees[w] ?? null, came: g.trees[w], file: g.trees[w].file && join(at, g.trees[w].file), named, staged: out.staged[w], here, note, tell, signal });
    for (const w of busy) {
      // What was committed there on no branch has no other name here, where its folder stays on its own.
      const { head, commit } = g.trees[w];
      const as = head.startsWith("refs/") ? "" : await branched(place(w), commit, "HEAD", there);
      if (!as) continue;
      note(`the commits ${there} made in ${place(w)} on no branch are kept as ${as}`);
      await tell();
    }
    const stands = new Set((await stashesOf(home)).map((s) => s.sha));
    for (const s of [...g.stashes].reverse()) if (!stands.has(s.sha) && !had.stashes.includes(s.sha)) await must(["stash", "store", "-q", "-m", s.words || "a stash", s.sha], home);
    await settingsJoined(common, g, had.settings);
    await lfsPut(join(at, `${n}.lfs`), g.lfs, common);
    await letGo(home, transfer);
  }
  // A module keeps its commits in the git folder of the project it is one of, as it did there.
  for (const m of modules) {
    const { repo } = await repoPlaceOf(dirname(m));
    // git says where the project is past any link on the way to it.
    if (repo) await git(["submodule", "absorbgitdirs", relative(real(repo), real(m)).replaceAll("\\", "/")], { cwd: repo });
  }
  return { ...out, trees, common: both };
}
/** What two repositories have in common once some of it came: as it came, by the names it has here (`named`). @param {Common | null} had @param {Gone} g @param {ReadonlyMap<string, string>} named @returns {Common} */
function commonNow(had, g, named) {
  const out = { refs: { ...had?.refs }, names: { ...had?.names } };
  for (const [name, sha] of Object.entries(g.refs)) {
    const here = named.get(name) ?? name;
    const there = g.names?.[name] ?? name;
    out.refs[here] = sha;
    if (there === here) delete out.names[here];
    else out.names[here] = there;
  }
  return out;
}

/** What this machine kept of its own is named so in git's lists. @param {string} what @param {string} here */
const ownWords = (what, here) => `${what} on ${here}, before the chat came back`;
/** Of a folder that was no repository here. @type {Readonly<Staged>} */
const NOTHING = Object.freeze({ tree: "", on: "", sha: "" });
const indexOf = (/** @type {string} */ folder) => must(["rev-parse", "--path-format=absolute", "--git-path", "index"], folder);
/** What is staged in a folder, as a tree, read from a copy: whoever has its index alone may ask. @param {string} folder */
async function stagedTree(folder) {
  const index = await indexOf(folder);
  if (!existsSync(index)) return must(["mktree"], folder, { input: "" });
  const beside = `${index}.filament-read`;
  const lock = `${beside}.lock`; // git's own of the copy, which one that was killed leaves
  try {
    await removeFile(lock);
    await copyFile(index, beside);
    return await must(["write-tree"], folder, { env: { GIT_INDEX_FILE: beside } });
  } finally {
    for (const f of [beside, lock]) await removeFile(f);
  }
}
/** What is staged as a stash that nothing names yet; "" where the commit it is staged on, or the folder's own, has it. @param {string} folder @param {string} tree @param {string} on @param {string} here */
async function stashOf(folder, tree, on, here) {
  const none = on ? "" : await must(["mktree"], folder, { input: "" });
  if (tree === (none || (await must(["rev-parse", `${on}^{tree}`], folder))) || tree === (await git(["rev-parse", "--verify", "-q", "HEAD^{tree}"], { cwd: folder })).out) return "";
  const made = (/** @type {string} */ of, /** @type {string[]} */ ...by) => must(["commit-tree", of, ...by.flatMap((p) => ["-p", p]), "-m", ownWords("staged", here)], folder);
  const first = on || (await made(none));
  return made(tree, first, await made(tree, first)); // as git's own stash is: what is staged a commit of its own beside it
}
/** What is staged in a folder here before anything of it moves; no stash of it where it was so as the project went. @param {string} folder @param {Tree | null} base @param {string} here @returns {Promise<Staged>} */
async function stagedOf(folder, base, here) {
  if (!(await repoAt(folder))) return { ...NOTHING };
  const now = await standing(folder);
  const tree = await stagedTree(folder);
  return { tree, on: now.commit, sha: now.index === base?.index ? "" : await stashOf(folder, tree, now.commit, here) };
}
/**
 * git's records of worktrees at these folders, where there are none, gone: those alone. Another whose folder is missing
 * may be on a drive that is not in. @param {string} common @param {string[]} folders
 */
export async function unrecorded(common, folders) {
  const records = join(common, "worktrees");
  for (const name of await readdir(records).catch(() => [])) {
    const record = join(records, name);
    if (!existsSync(join(record, "locked")) && folders.some((f) => !existsSync(join(f, ".git")) && namesCopy(record, f))) await removeTree(record);
  }
}
/** A folder whose files stand made a worktree of a repository here. @param {string} home @param {string} common @param {string} folder @param {string} commit @param {string} transfer */
async function attached(home, common, folder, commit, transfer) {
  if (!commit) return;
  const beside = join(dirname(folder), `.filament-tree-${transfer.slice(0, 8)}`);
  const made = join(beside, basename(folder));
  await removeTree(beside);
  mkdirSync(beside, { recursive: true });
  await unrecorded(common, [folder, made]);
  await must(["worktree", "add", "-q", "--no-checkout", "--detach", made, commit], home);
  mkdirSync(folder, { recursive: true });
  await rename(join(made, ".git"), join(folder, ".git"));
  await removeTree(beside);
}

/**
 * The branches, tags and Filament's own names decided and set. → each of the other machine's by the name it has here,
 * where that is another.
 * @param {{ home: string, wires: string[], some: boolean, base: Record<string, string>, came: Record<string, string>, here: string, there: string, tree: string, out: Joined, note: (words: string) => void, tell: () => Promise<void> }} o  `wires`: the folders that come;
 *   `some`: one of the two repositories is the person's own, and what `base` does not name was never the chat's here
 */
async function refsJoined({ home, wires, some, base, came, here, there, tree, out, note, tell }) {
  const now = await refsOf(home);
  /** Branches another working folder of this machine stands on. @type {Set<string>} */
  const elsewhere = new Set(await branchesHeld(/** @type {{ common: string }} */ (await repoAt(home)).common));
  const own = new Set(wires.map((w) => same(real(w))));
  let path = "";
  for (const l of outOf(await worktreeList(home), home).split("\0")) {
    if (l.startsWith("worktree ")) path = l.slice("worktree ".length);
    if (l.startsWith("branch ") && existsSync(path) && !own.has(same(real(path)))) elsewhere.add(l.slice("branch ".length));
  }
  /** @type {Map<string, string>} */
  const named = new Map();
  /** @type {{ name: string, to: string, from: string }[]} */
  const moves = [];
  const free = (/** @type {string} */ name, /** @type {string} */ sha) => {
    for (let n = 1; ; n++) {
      const as = n > 1 ? `${name}-${n}` : name;
      if (!now[as] || now[as] === sha) return as;
    }
  };
  const put = (/** @type {string} */ name, /** @type {string} */ to) => {
    if ((now[name] ?? "") !== to) moves.push({ name, to, from: now[name] ?? "" });
    if (to) now[name] = to;
    else delete now[name];
  };
  for (const name of new Set([...Object.keys(came), ...Object.keys(base)])) {
    const was = base[name] ?? "", t = came[name] ?? "", h = now[name] ?? "";
    if (t === was || t === h) continue;
    const both = h !== was;
    /** Whether one is a branch that went on from another: a tag never does. @param {string} a @param {string} b */
    const grew = async (a, b) => !name.startsWith("refs/tags/") && (await isIn(home, a, b));
    if (both && h && (!t || (await grew(t, h)))) continue; // it went on from there
    const other = some && !was && h && !(await grew(h, t));
    if (h && (elsewhere.has(name) || other)) {
      if (!t) continue;
      const as = free(`${name}-from-${inRef(there)}`, t);
      put(as, t);
      named.set(name, as);
      const short = (/** @type {string} */ ref) => ref.replace(/^refs\/(?:heads|tags)\//, "");
      note(`${short(name)} ${elsewhere.has(name) ? "is checked out in another folder here" : "is another one here"} and stays as it is: what ${there} has of it is ${short(as)}`);
      continue;
    }
    if (both && h && /^refs\/(?:heads|tags)\//.test(name) && !(await grew(h, t))) {
      const as = free(`${name}-on-${inRef(here)}`, h);
      put(as, h);
      const s = { tree, name: name.replace(/^refs\/(?:heads|tags)\//, ""), as: as.replace(/^refs\/(?:heads|tags)\//, "") };
      if (!out.saved.some((o) => o.tree === s.tree && o.as === s.as)) out.saved.push(s);
    }
    put(name, t);
  }
  await tell();
  const line = (/** @type {typeof moves[number]} */ m) => (m.to ? `update ${m.name} ${m.to} ${m.from || NONE.padEnd(m.to.length, "0")}\n` : `delete ${m.name} ${m.from}\n`);
  // One that goes first: its name may be the folder of one that comes.
  for (const lot of [moves.filter((m) => !m.to), moves.filter((m) => m.to)]) {
    if (!lot.length || (await git(["update-ref", "-m", `filament: the chat came back from ${there}`, "--stdin"], { cwd: home, input: lot.map(line).join("") })).code === 0) continue;
    for (const m of lot) {
      const r = await git(["update-ref", "-m", `filament: the chat came back from ${there}`, "--stdin"], { cwd: home, input: line(m) });
      if (r.code !== 0) note(`${m.name.replace(/^refs\/heads\//, "")} could not be set as it is on ${there}: ${r.error || firstLine(r.err)}`);
    }
  }
  return named;
}

/** The commit a working folder stands on by itself, on no branch, given one where nothing else has it. @param {string} folder @param {string} commit @param {string} to  where the folder goes @param {string} here */
async function branched(folder, commit, to, here) {
  if (!commit || (await must(["for-each-ref", "--count=1", "--contains", commit, "refs/heads", "refs/tags", "refs/remotes"], folder)) || (await isIn(folder, commit, to))) return "";
  for (let n = 1; ; n++) {
    const as = `detached-on-${inRef(here)}${n > 1 ? `-${n}` : ""}`;
    if ((await git(["rev-parse", "--verify", "-q", `refs/heads/${as}`], { cwd: folder })).code === 0) continue;
    await must(["update-ref", `refs/heads/${as}`, commit, ""], folder);
    return as;
  }
}
/**
 * A working folder's branch, and what is staged in it. `staged`: what was staged here (`stagedOf`)
 * @param {{ folder: string, base: Tree | null, came: Tree, file: string, named: Map<string, string>, staged: Staged, here: string, note: (words: string) => void, tell: () => Promise<void>, signal?: AbortSignal }} o
 */
async function headJoined({ folder, base, came, file, named, staged, here, note, tell, signal }) {
  const now = await standing(folder, signal);
  const to = named.get(came.head) ?? came.head;
  if (to !== base?.head && now.head !== to) {
    const as = now.head.startsWith("refs/") ? "" : await branched(folder, now.commit, came.commit, here);
    if (as) note(`the commits made in ${folder} on no branch are kept as ${as}`);
    await tell();
    if (to.startsWith("refs/")) await must(["symbolic-ref", "-m", "filament: the chat came back", "HEAD", to], folder);
    else await must(["update-ref", "--no-deref", "-m", "filament: the chat came back", "HEAD", to], folder);
  }
  const at = await standing(folder, signal);
  // What is staged goes with the commit it was staged on: the other machine's where this folder is on that one now.
  if (!file || at.commit !== came.commit || at.head !== to || at.index === came.index || (came.index === base?.index && came.commit === base?.commit)) return;
  const index = await indexOf(folder);
  const lock = `${index}.lock`;
  // On the drive whole before it has git's name for one that has the index alone, so none half written ever has that.
  const beside = `${index}.filament-came`;
  await removeFile(beside);
  await copyFile(file, beside);
  await onDrive(beside);
  await lockTaken({ beside, lock, folder });
  try {
    // From here no git stages anything: what was since it was read is the person's as well.
    const tree = await stagedTree(folder);
    if (tree !== staged.tree) {
      Object.assign(staged, { tree, sha: await stashOf(folder, tree, staged.on, here) });
      await tell();
    }
    if (staged.sha) {
      if (!(await stashesOf(folder)).some((s) => s.sha === staged.sha)) await must(["stash", "store", "-q", "-m", ownWords("staged", here), staged.sha], folder);
      note(`what was staged in ${folder} is kept as a stash, "${ownWords("staged", here)}"`);
      await tell();
    }
    await rename(lock, index);
  } catch (e) {
    await removeFile(lock);
    throw e;
  } finally {
    await removeFile(beside);
  }
  const r = await git(["-c", "core.fsync=index", "update-index", "-q", "--refresh", "--ignore-submodules"], { cwd: folder, timeoutMs: LONG_MS, signal });
  if (r.error || r.code > 1) throw copyFailure(`git cannot read ${folder}: ${r.error || firstLine(r.err)}`, "GIT");
}

/**
 * git's lock of a folder's index taken, by a file of this one's own that is whole already: from there on no git changes
 * that index. @param {{ beside: string, lock: string, folder: string, ms?: number }} o  `beside`: that file; `ms`: how long another's is waited for
 */
export async function lockTaken({ beside, lock, folder, ms = LOCK_MS }) {
  for (const until = Date.now() + ms; ; await sleep(200)) {
    try {
      return await link(beside, lock).catch((e) => {
        if (e?.code === "EEXIST") throw e;
        return copyFile(beside, lock, constants.COPYFILE_EXCL); // a drive that gives a file one name alone
      });
    } catch (/** @type {any} */ e) {
      if (e?.code !== "EEXIST") throw e;
      if (await alike(beside, lock)) return; // this one's own, where it was cut short
      if (Date.now() > until) throw copyFailure(`git is at work in ${folder}, by its file ${lock}: wait for it, or remove that file if no git runs`, "HELD");
    }
  }
}
/** @param {string} file */
async function onDrive(file) {
  const f = await open(file, "r+");
  await f.sync().finally(() => f.close());
}
/** Whether two files have the same bytes. @param {string} a @param {string} b */
async function alike(a, b) {
  const [x, y] = await Promise.all([a, b].map((f) => readFile(f).catch(() => null)));
  return !!x && !!y && x.equals(y);
}

/** The settings and the files left out that work there added. @param {string} common @param {Gone} g @param {[string, string][]} had */
async function settingsJoined(common, g, had) {
  const file = join(common, "config");
  const here = new Set((await settingsIn(file)).map(([k]) => k));
  const was = new Set(had.map(([k]) => k));
  for (const [k, v] of g.settings) if (!here.has(k) && !was.has(k)) await must(["config", "--file", file, "--add", k, v], common);
  const exclude = join(common, "info/exclude");
  const stands = await readFile(exclude, "utf8").catch(() => "");
  const lines = new Set(stands.split(/\r?\n/));
  const more = g.exclude.split(/\r?\n/).filter((l) => l && !l.startsWith("#") && !lines.has(l));
  if (!more.length) return;
  mkdirSync(dirname(exclude), { recursive: true });
  await writeWhole(exclude, `${stands}${!stands || stands.endsWith("\n") ? "" : "\n"}${more.join("\n")}\n`);
}
