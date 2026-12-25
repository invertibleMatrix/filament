// A project that goes to a machine with a clone of it by git (adapters/git/by-git.js): a pack of what that clone lacks
// taken in, and the chat's folder standing there as it stood here, beside the clone or in its own folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CHANGED, branchThere, byGit, cloneAt, commitsNamed, hasOf, inTheWay, lfsNamed, packWork, putInPlace, takeWork, takenBack, tipOf, treeDropped, treeMade, treePlaced, workDropped } from "../src/adapters/git/by-git.js";
import { goingWith, real } from "../src/adapters/git/move-repo.js";
import { removeTreeSync } from "../src/files/remove-tree.js";
import { scratchDir } from "./helpers/scratch.js";

const ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_ALLOW_PROTOCOL: "file" };
/** @param {string} cwd @param {string[]} args */
const run = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: ENV, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trimEnd();
/** @param {string} root @param {Record<string, string>} files */
function put(root, files) {
  for (const [p, b] of Object.entries(files)) {
    mkdirSync(join(root, p, ".."), { recursive: true });
    writeFileSync(join(root, p), b);
  }
}
const read = (/** @type {string[]} */ ...p) => readFileSync(join(...p), "utf8");
const TRANSFER = "0123456789abcdef0123456789abcdef";
let n = 0;
/** A project, and a clone of it as its first commits stood; then work here: commits, an edit staged, one not, a file gone, one of nobody's. @param {{ behind?: boolean }} [o] */
function two({ behind = true } = {}) {
  const root = scratchDir(`by-git-${n++}`);
  const here = join(root, "here", "Game");
  const there = join(root, "there", "Game");
  mkdirSync(here, { recursive: true });
  run(here, "init", "-q", "-b", "main");
  run(here, "config", "core.autocrlf", "false");
  put(here, { ".gitignore": "*.log\ndist/\n", "a.txt": "one\n", "src/b.txt": "b\n", "gone.txt": "x\n" });
  run(here, "add", ".");
  run(here, "commit", "-qm", "first");
  const cloned = () => {
    mkdirSync(join(root, "there"), { recursive: true });
    run(root, "clone", "-q", "-c", "core.autocrlf=false", here, there);
  };
  if (behind) cloned();
  put(here, { "a.txt": "one\ntwo\n", "new.txt": "new\n" });
  run(here, "add", ".");
  run(here, "commit", "-qm", "second");
  if (!behind) cloned();
  return { root, here, there };
}
/** @param {string} dir */
function open(dir) {
  put(dir, { "a.txt": "staged\n" });
  run(dir, "add", "a.txt");
  put(dir, { "a.txt": "staged\nand not\n", "src/b.txt": "changed\n", "mine.txt": "of nobody's\n", "dist/big.bin": "built\n" });
  rmSync(join(dir, "gone.txt"));
}
/** What goes, packed and taken in there. @param {{ here: string, there: string, root: string }} o @param {{ any?: boolean }} [lfs] */
async function sent({ here, there, root }, lfs = {}) {
  const { why, trees } = await byGit({ ...(await goingWith([here])), works: [here] });
  assert.equal(why, "");
  const at = join(root, "pack");
  const { has, oids } = await hasOf(there, { shas: await commitsNamed(trees), oids: lfs.any ? await lfsNamed(trees) : [] });
  const said = await packWork({ trees, has, lfs: { any: lfs.any === true, has: oids }, at });
  await takeWork({ at, top: there, transfer: TRANSFER });
  return { said, at, work: said.trees[0], trees };
}
/** How a folder stands: its commit, what is staged and what is not, by git's own words, and its files' bytes. @param {string} dir */
const standing = (dir) => ({ commit: run(dir, "rev-parse", "HEAD"), staged: run(dir, "diff", "--cached"), not: run(dir, "diff"), a: read(dir, "a.txt"), gone: existsSync(join(dir, "gone.txt")) });
const moved = async (/** @type {string} */ from, /** @type {string} */ to) => renameSync(from, to);

test("the chat's folder stands beside the clone as it stood here, and the clone is as it was", async () => {
  const o = two();
  open(o.here);
  put(o.there, { "a.txt": "the person's own work there\n" });
  const before = { branch: run(o.there, "rev-parse", "main"), status: run(o.there, "status", "--porcelain") };
  const { work, said } = await sent(o);
  assert.equal(said.packs.length, 1);
  const c = await cloneAt(o.there);
  assert.deepEqual({ branch: c?.branch, changes: c?.changes, why: c?.why, main: c?.main }, { branch: "refs/heads/main", changes: 1, why: "", main: real(o.there) });
  assert.equal(await inTheWay({ top: o.there, work, transfer: TRANSFER }), CHANGED);
  const at = join(o.root, "there", ".Game-main.coming", "Game-main");
  const to = join(o.root, "there", "Game-main");
  await treeMade({ top: o.there, at, to, work });
  // Asked twice, it is one, and a git that was ended there is in nobody's way.
  put(o.there, { ".git/worktrees/Game-main/index.lock": "", ".git/worktrees/Game-main/HEAD.lock": "" });
  await treeMade({ top: o.there, at, to, work });
  mkdirSync(to);
  const branch = await branchThere(o.there, { branch: work.branch, commit: work.commit, from: "Studio PC" });
  assert.equal(branch, "refs/heads/main-from-studio-pc", "the clone's own folder is on main");
  await treePlaced({ top: o.there, at, to, branch, commit: work.commit, moved });
  await treePlaced({ top: o.there, at, to, branch, commit: work.commit, moved });
  assert.deepEqual(standing(to), standing(o.here));
  assert.ok(!existsSync(join(to, "mine.txt")) && !existsSync(join(to, "dist")), "what git does not track goes another way");
  assert.equal(run(to, "symbolic-ref", "HEAD"), branch);
  assert.ok(run(o.there, "worktree", "list", "--porcelain").includes("Game-main\n"));
  assert.deepEqual({ branch: run(o.there, "rev-parse", "main"), status: run(o.there, "status", "--porcelain") }, before);
  await workDropped(o.there, TRANSFER);
  assert.equal(run(o.there, "for-each-ref", "refs/filament"), "");
  assert.deepEqual(readFileSync(join(o.root, "there", "Game", "a.txt"), "utf8"), "the person's own work there\n");
});

test("in the clone's own folder: its branch goes forward, what is staged and what is not as here, what it had of its own stays", async () => {
  const o = two();
  open(o.here);
  put(o.there, { "dist/theirs.bin": "built there\n" });
  const { work } = await sent(o);
  assert.equal(await inTheWay({ top: o.there, work, transfer: TRANSFER }), "");
  const was = run(o.there, "rev-parse", "HEAD");
  const branch = await branchThere(o.there, { branch: work.branch, commit: work.commit, from: "PC", on: work.branch });
  assert.equal(branch, "refs/heads/main");
  await putInPlace({ top: o.there, work, branch, was, transfer: TRANSFER });
  assert.deepEqual(standing(o.there), standing(o.here));
  assert.deepEqual(readdirSync(join(o.there, ".git")).filter((f) => f.startsWith("index")), ["index"]);
  assert.equal(run(o.there, "rev-parse", "main"), run(o.here, "rev-parse", "HEAD"));
  assert.equal(read(o.there, "dist", "theirs.bin"), "built there\n");
});

test("a new branch asked for leaves the one the clone was on where it is", async () => {
  const o = two();
  const { work } = await sent(o);
  const was = run(o.there, "rev-parse", "HEAD");
  await putInPlace({ top: o.there, work, branch: "refs/heads/claw", was, transfer: TRANSFER });
  assert.equal(run(o.there, "symbolic-ref", "HEAD"), "refs/heads/claw");
  assert.equal(run(o.there, "rev-parse", "main"), was);
  assert.equal(run(o.there, "rev-parse", "claw"), work.commit);
});

/** What git's own folder has beside its index: a lock, a copy. @param {string} dir */
const besideIndex = (dir) => readdirSync(join(dir, ".git")).filter((f) => f.startsWith("index") && f !== "index");
const heldBy = (/** @type {string} */ transfer) => `Filament puts a chat's work in this folder: ${transfer}\n`;

test("cut short as it was put in place: what was written goes again, a file cut in the middle with it, and the folder is as it was", async () => {
  const o = two();
  open(o.here);
  const { work } = await sent(o);
  const was = run(o.there, "rev-parse", "HEAD");
  const before = standing(o.there);
  // …and the next one taken away, to be written.
  for (const a of ["staged\nand not\n", null]) {
    put(o.there, { "new.txt": "ne", "a.txt": a ?? "", "src/b.txt": "\0\0\0", ".git/index.lock": heldBy(TRANSFER) });
    for (const f of ["gone.txt", ...(a ? [] : ["a.txt"])]) rmSync(join(o.there, f));
    assert.equal(await takenBack({ top: o.there, work, was, transfer: TRANSFER }), false);
    assert.deepEqual([standing(o.there), run(o.there, "status", "--porcelain"), existsSync(join(o.there, "new.txt")), besideIndex(o.there)], [before, "", false, []]);
  }
  assert.equal(await inTheWay({ top: o.there, work, transfer: TRANSFER }), "");
  await putInPlace({ top: o.there, work, branch: work.branch, was, transfer: TRANSFER });
  assert.deepEqual(standing(o.there), standing(o.here));
});

test("cut short, and written in since: what the person wrote stands, and the chat's work goes beside it", async () => {
  const o = two();
  open(o.here);
  const { work } = await sent(o);
  const was = run(o.there, "rev-parse", "HEAD");
  put(o.there, { "new.txt": "new\n", "a.txt": "staged\nand not\n", "src/b.txt": "written since\n", "mine/too.txt": "theirs\n" });
  assert.equal(await takenBack({ top: o.there, work, was, transfer: TRANSFER }), false);
  assert.deepEqual([read(o.there, "src/b.txt"), read(o.there, "a.txt"), read(o.there, "mine/too.txt"), existsSync(join(o.there, "new.txt"))], ["written since\n", "one\n", "theirs\n", false]);
  assert.equal(await inTheWay({ top: o.there, work, transfer: TRANSFER }), CHANGED);
});

test("cut short, and staged in since: what the person staged stays staged, though no file of the chat's is another there", async () => {
  const same = two({ behind: false });
  const { work } = await sent(same);
  const was = run(same.there, "rev-parse", "HEAD");
  put(same.there, { "mine.txt": "theirs\n" });
  run(same.there, "add", "mine.txt");
  assert.equal(await takenBack({ top: same.there, work, was, transfer: TRANSFER }), false);
  assert.equal(await inTheWay({ top: same.there, work, transfer: TRANSFER }), CHANGED);
  assert.equal(run(same.there, "diff", "--cached", "--name-only"), "mine.txt");

  const o = two();
  open(o.here);
  const sends = await sent(o);
  const stood = run(o.there, "rev-parse", "HEAD");
  run(o.there, "read-tree", "-m", "-u", stood, sends.work.snapshot);
  run(o.there, "read-tree", stood);
  put(o.there, { "mine.txt": "theirs\n" });
  run(o.there, "add", "mine.txt");
  assert.equal(await takenBack({ top: o.there, work: sends.work, was: stood, transfer: TRANSFER }), true);
  await putInPlace({ top: o.there, work: sends.work, branch: "refs/heads/main", was: stood, transfer: TRANSFER, whole: true });
  assert.deepEqual([run(o.there, "rev-parse", "HEAD"), run(o.there, "ls-files", "mine.txt"), read(o.there, "a.txt")], [sends.work.commit, "mine.txt", "staged\nand not\n"]);
});

test("cut short once every file stood, and staged in since: that stays staged, over the chat's commits and what it had staged", async () => {
  for (const moved of [false, true]) {
    const o = two();
    open(o.here);
    const { work } = await sent(o);
    const was = run(o.there, "rev-parse", "HEAD");
    run(o.there, "read-tree", "-m", "-u", was, work.snapshot);
    if (moved) run(o.there, "update-ref", "HEAD", work.commit);
    run(o.there, "read-tree", was);
    put(o.there, { "src/mine.txt": "theirs\n" });
    run(o.there, "add", "src/mine.txt");
    run(o.there, "rm", "-q", "--cached", ".gitignore");
    assert.equal(await takenBack({ top: o.there, work, was, transfer: TRANSFER }), true);
    await putInPlace({ top: o.there, work, branch: work.branch, was, transfer: TRANSFER, whole: true });
    assert.deepEqual([run(o.there, "rev-parse", "HEAD"), run(o.there, "diff", "--cached", "--name-status").split("\n"), run(o.there, "show", ":a.txt")], [work.commit, ["D\t.gitignore", "M\ta.txt", "A\tsrc/mine.txt"], "staged"]);
    assert.deepEqual([read(o.there, "a.txt"), read(o.there, ".gitignore")], ["staged\nand not\n", "*.log\ndist/\n"]);
  }
});

test("cut short, and put on another branch since: that one is the person's, and nothing of the chat's is left under it", async () => {
  const o = two();
  open(o.here);
  const { work } = await sent(o);
  const was = run(o.there, "rev-parse", "HEAD");
  const before = standing(o.there);
  run(o.there, "read-tree", "-m", "-u", was, work.snapshot);
  run(o.there, "read-tree", was);
  run(o.there, "checkout", "-qb", "mine");
  await assert.rejects(putInPlace({ top: o.there, work, branch: work.branch, was, transfer: TRANSFER, whole: true }), { code: "HELD" });
  assert.equal(await takenBack({ top: o.there, work, was, transfer: TRANSFER }), false);
  assert.deepEqual([standing(o.there), run(o.there, "symbolic-ref", "--short", "HEAD"), run(o.there, "status", "--porcelain"), run(o.there, "rev-parse", "main")], [before, "mine", "", was]);
  assert.equal(await inTheWay({ top: o.there, work, transfer: TRANSFER }), "it is on mine");
  // …the one it was to go on on is the chat's.
  run(o.there, "read-tree", "-m", "-u", was, work.snapshot);
  run(o.there, "read-tree", was);
  assert.equal(await takenBack({ top: o.there, work, was, branch: "refs/heads/mine", transfer: TRANSFER }), true);
});

test("the folder is said to be the chat's as the first of its files is written, and not before", async () => {
  const o = two();
  open(o.here);
  const { work } = await sent(o);
  const was = run(o.there, "rev-parse", "HEAD");
  /** @type {string[]} */
  const said = [];
  const o_ = { top: o.there, work, branch: work.branch, was, transfer: TRANSFER, begins: () => void said.push(`${run(o.there, "status", "--porcelain")}${read(o.there, "a.txt")}`) };
  put(o.there, { ".git/index.lock": "" });
  await assert.rejects(putInPlace({ ...o_, lockMs: 300 }), { code: "HELD" });
  rmSync(join(o.there, ".git/index.lock"));
  put(o.there, { "a.txt": "theirs\n" });
  await assert.rejects(putInPlace(o_), { code: "WORKED" });
  run(o.there, "checkout", "-q", "--", "a.txt");
  assert.deepEqual(said, []);
  await putInPlace(o_);
  assert.deepEqual([said, standing(o.there)], [["one\n"], standing(o.here)]);
});

test("cut short once every file stood: it is gone on with, before its branch moved and after", async () => {
  for (const moved of [false, true]) {
    const o = two();
    open(o.here);
    const { work } = await sent(o);
    const was = run(o.there, "rev-parse", "HEAD");
    run(o.there, "read-tree", "-m", "-u", was, work.snapshot);
    if (moved) run(o.there, "update-ref", "HEAD", work.commit);
    run(o.there, "read-tree", was);
    if (moved) put(o.there, { "src/b.txt": "written since\n" });
    assert.equal(await takenBack({ top: o.there, work, was, transfer: TRANSFER }), true);
    await putInPlace({ top: o.there, work, branch: work.branch, was, transfer: TRANSFER, whole: true });
    assert.deepEqual([run(o.there, "rev-parse", "HEAD"), run(o.there, "diff", "--cached"), read(o.there, "src/b.txt")], [work.commit, run(o.here, "diff", "--cached"), moved ? "written since\n" : "changed\n"]);
  }
});

test("worked in once it was looked at, before it is put in place: what the person did stands, and nothing is written", async () => {
  /** @type {[string, (dir: string) => void][]} */
  const since = [
    ["a commit", (dir) => (put(dir, { "src/b.txt": "theirs\n" }), run(dir, "commit", "-qam", "theirs"))],
    ["something staged", (dir) => (put(dir, { "mine.txt": "theirs\n" }), run(dir, "add", "mine.txt"))],
    ["another branch", (dir) => void run(dir, "checkout", "-qb", "theirs")],
    ["a file written", (dir) => put(dir, { "a.txt": "theirs\n" })],
  ];
  for (const [what, does] of since) {
    const o = two();
    open(o.here);
    const { work } = await sent(o);
    const was = run(o.there, "rev-parse", "HEAD");
    assert.equal(await inTheWay({ top: o.there, work, transfer: TRANSFER }), "");
    does(o.there);
    const before = [standing(o.there), run(o.there, "status", "--porcelain", "-b"), run(o.there, "for-each-ref", "refs/heads"), besideIndex(o.there)];
    await assert.rejects(putInPlace({ top: o.there, work, branch: work.branch, was, transfer: TRANSFER }), { code: "WORKED" }, what);
    assert.deepEqual([standing(o.there), run(o.there, "status", "--porcelain", "-b"), run(o.there, "for-each-ref", "refs/heads"), besideIndex(o.there)], before, what);
  }
});

test("a branch that went on once it was picked is not moved, and one a stop left at the chat's commit is its own", async () => {
  const o = two();
  const { work } = await sent(o);
  const [at, to] = [join(o.root, "there", ".Game-claw.coming", "Game-claw"), join(o.root, "there", "Game-claw")];
  await treeMade({ top: o.there, at, to, work });
  const was = run(o.there, "rev-parse", "HEAD");
  const theirs = run(o.there, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "theirs");
  run(o.there, "branch", "claw", theirs);
  for (const had of ["", was]) await assert.rejects(treePlaced({ top: o.there, at, to, branch: "refs/heads/claw", had, commit: work.commit, moved }), { code: "MOVED" });
  assert.deepEqual([run(o.there, "rev-parse", "claw"), await tipOf(o.there, "refs/heads/claw"), await tipOf(o.there, "refs/heads/none")], [theirs, theirs, ""]);
  // …nor is one that another folder is on by now, here or in the clone's own.
  const other = join(o.root, "there", "Other");
  run(o.there, "worktree", "add", "-q", "-b", "reef", other, was);
  await assert.rejects(treePlaced({ top: o.there, at, to, branch: "refs/heads/reef", had: was, commit: work.commit, moved }), { code: "MOVED" });
  await assert.rejects(putInPlace({ top: o.there, work, branch: "refs/heads/reef", had: was, was, transfer: TRANSFER }), { code: "MOVED" });
  assert.deepEqual([run(o.there, "rev-parse", "reef"), run(other, "status", "--porcelain")], [was, ""]);
  run(o.there, "branch", "tide", work.commit);
  await treePlaced({ top: o.there, at, to, branch: "refs/heads/tide", had: "", commit: work.commit, moved });
  assert.deepEqual([run(to, "symbolic-ref", "HEAD"), run(to, "rev-parse", "HEAD")], ["refs/heads/tide", work.commit]);
});

test("a git at work in the clone's folder is waited for, and its lock is never taken off", async () => {
  const o = two();
  const { work } = await sent(o);
  put(o.there, { ".git/index.lock": "" });
  assert.match(await inTheWay({ top: o.there, work, transfer: TRANSFER, lockMs: 300 }), /^git is at work in /);
  await assert.rejects(putInPlace({ top: o.there, work, branch: work.branch, was: run(o.there, "rev-parse", "HEAD"), transfer: TRANSFER, lockMs: 300 }), /git is at work in/);
  await workDropped(o.there, TRANSFER);
  assert.deepEqual([besideIndex(o.there), run(o.there, "status", "--porcelain")], [["index.lock"], ""]);
  // One of a move that ended here goes with it.
  put(o.there, { ".git/index.lock": heldBy(TRANSFER) });
  await workDropped(o.there, TRANSFER);
  assert.deepEqual(besideIndex(o.there), []);
  // Where the clone was stands another folder since, or none: it holds nothing.
  renameSync(o.there, `${o.there} away`);
  await workDropped(o.there, TRANSFER);
  mkdirSync(o.there);
  await workDropped(o.there, TRANSFER);
});

test("what git was told not to look at: an edit there keeps the folder the person's, and one here goes along", async () => {
  const o = two();
  put(o.here, { "src/b.txt": "a setting of mine\n" });
  run(o.here, "update-index", "--skip-worktree", "src/b.txt");
  const { work } = await sent(o);
  assert.equal(run(o.here, "show", `${work.snapshot}:src/b.txt`), "a setting of mine");
  assert.match(run(o.here, "ls-files", "-v", "src/b.txt"), /^S /);
  run(o.there, "update-index", "--assume-unchanged", "src/b.txt");
  put(o.there, { "src/b.txt": "a setting of theirs\n" });
  assert.equal(run(o.there, "status", "--porcelain"), "");
  assert.match(await inTheWay({ top: o.there, work, transfer: TRANSFER }), /^git would not write this chat's work there: .*src\/b\.txt/);
  assert.equal(read(o.there, "src/b.txt"), "a setting of theirs\n");
});

test("a name whose case alone changed, a file that became a folder and a folder that became a file are git's own to put right", async () => {
  const o = two();
  put(o.here, { "Read.txt": "r\n", "kind": "a file\n", "deep/er/x.txt": "x\n" });
  run(o.here, "add", ".");
  run(o.here, "commit", "-qm", "names");
  run(o.there, "pull", "-q", "origin", "main");
  run(o.here, "mv", "Read.txt", "tmp");
  run(o.here, "mv", "tmp", "READ.txt");
  run(o.here, "rm", "-qr", "kind", "deep");
  put(o.here, { "kind/now.txt": "a folder\n", "deep": "a file\n" });
  run(o.here, "add", ".");
  run(o.here, "commit", "-qm", "other names");
  const { work } = await sent(o);
  assert.equal(await inTheWay({ top: o.there, work, transfer: TRANSFER }), "");
  put(o.there, { "deep/er/own.log": "theirs\n" });
  assert.match(await inTheWay({ top: o.there, work, transfer: TRANSFER }), /^deep\/er\/own\.log stands there/);
  rmSync(join(o.there, "deep/er/own.log"));
  await putInPlace({ top: o.there, work, branch: work.branch, was: run(o.there, "rev-parse", "HEAD"), transfer: TRANSFER });
  assert.deepEqual([run(o.there, "status", "--porcelain"), read(o.there, "kind/now.txt"), read(o.there, "deep")], ["", "a folder\n", "a file\n"]);
});

test("why the clone's own folder is not taken", async () => {
  const o = two();
  put(o.here, { "docs/x.log/y.txt": "tracked under a name git ignores there\n" });
  run(o.here, "add", "-f", ".");
  run(o.here, "commit", "-qm", "third");
  const { work } = await sent(o);
  const why = () => inTheWay({ top: o.there, work, transfer: TRANSFER, lockMs: 300 });
  assert.equal(await why(), "");
  put(o.there, { "new.txt": "theirs\n" });
  assert.equal(await why(), CHANGED);
  rmSync(join(o.there, "new.txt"));
  put(o.there, { "docs/x.log": "a file git ignores, where a folder comes\n" });
  assert.match(await why(), /^docs\/x\.log stands there, which git does not track/);
  removeTreeSync(join(o.there, "docs"));
  run(o.there, "commit", "-q", "--allow-empty", "-m", "theirs");
  assert.equal(await why(), "it has commits this chat's branch has not");
  assert.equal(await branchThere(o.there, { branch: work.branch, commit: work.commit, from: "PC", on: work.branch }), "refs/heads/main-from-pc");
  run(o.there, "switch", "-qc", "other");
  assert.equal(await why(), "it is on other");
  put(o.there, { ".git/MERGE_HEAD": `${work.commit}\n` });
  assert.match(await why(), /^it is in the middle of a merge/);
});

test("a branch nobody is on there goes forward; one taken by name alone, or in the way of git's names, gives another", async () => {
  const o = two();
  const { work } = await sent(o);
  const as = (/** @type {string} */ branch) => branchThere(o.there, { branch, commit: work.commit, from: "PC" });
  run(o.there, "branch", "feature/a", "main");
  assert.equal(await as("refs/heads/feature/a"), "refs/heads/feature/a");
  assert.equal(await as("refs/heads/feature/new"), "refs/heads/feature/new");
  assert.equal(await as("refs/heads/feature"), "refs/heads/feature-from-pc");
  assert.equal(await as("refs/heads/feature/a/b"), "refs/heads/feature-a-b-from-pc");
  run(o.there, "branch", "main-from-pc", "main");
  assert.equal(await as("refs/heads/main"), "refs/heads/main-from-pc-2", "a name that is there is somebody's, but at the very commit");
  assert.equal(await as(""), "");
});

test("a branch being rebased there, or searched by halves, is no free one", async () => {
  const o = two();
  const { work } = await sent(o);
  run(o.there, "worktree", "add", "-q", "--detach", "../Game-other");
  assert.equal(await branchThere(o.there, { branch: "refs/heads/old", commit: work.commit, from: "PC" }), "refs/heads/old");
  run(o.there, "branch", "old");
  put(o.there, { ".git/worktrees/Game-other/rebase-merge/head-name": "refs/heads/old\n" });
  assert.equal(await branchThere(o.there, { branch: "refs/heads/old", commit: work.commit, from: "PC" }), "refs/heads/old-from-pc");
  removeTreeSync(join(o.there, ".git/worktrees/Game-other/rebase-merge"));
  put(o.there, { ".git/worktrees/Game-other/BISECT_START": "old\n" });
  assert.equal(await branchThere(o.there, { branch: "refs/heads/old", commit: work.commit, from: "PC" }), "refs/heads/old-from-pc");
});

test("asked again, only what is new since goes; a clone that has not what the first leaned on is given all of it", async () => {
  const o = two();
  const first = await sent(o);
  put(o.here, { "a.txt": "three\n" });
  run(o.here, "commit", "-qam", "third");
  const again = await sent(o);
  assert.deepEqual([first.said.packs.length, again.said.packs.length], [1, 2]);
  const at = join(o.root, "there", ".x", "Game-main");
  await treeMade({ top: o.there, at, work: first.work });
  await treeMade({ top: o.there, at, work: again.work });
  assert.deepEqual(standing(at), standing(o.here));
  const anew = await packWork({ trees: again.trees, has: [], lfs: { any: false, has: [] }, at: again.at });
  assert.deepEqual([anew.packs.length, anew.had.length], [1, 0]);
  await treeDropped({ top: o.there, at });
  assert.ok(!existsSync(at) && run(o.there, "worktree", "list").split("\n").length === 1);
});

// (fails before: yes — git looks into no commit the clone has where none goes, and every file was packed anew)
test("where the clone has the commit already, only what is changed since goes, and nothing where nothing is", async () => {
  const o = two({ behind: false });
  const same = await sent(o);
  assert.deepEqual([same.said.packs, same.work.commit], [[], run(o.there, "rev-parse", "HEAD")]);
  open(o.here);
  const { said, at } = await sent(o);
  // The tree as it stands and as it is staged, the folder src of the first, and three texts: a pack says how many it has.
  assert.deepEqual([said.packs.length, readFileSync(join(at, said.packs[0].file)).readUInt32BE(8)], [1, 6]);
  const to = join(o.root, "there", ".x", "Game-main");
  await treeMade({ top: o.there, at: to, work: said.trees[0] });
  assert.deepEqual(standing(to), standing(o.here));
});

test("a pack that lacks something is told, and nothing of the clone changes", async () => {
  const o = two();
  const { trees } = await byGit({ ...(await goingWith([o.here])), works: [o.here] });
  const at = join(o.root, "pack");
  // A commit this side takes for one the clone has, and which it has not.
  await packWork({ trees, has: [run(o.here, "rev-parse", "HEAD")], lfs: { any: false, has: [] }, at });
  await assert.rejects(takeWork({ at, top: o.there, transfer: TRANSFER }), /did not come whole/);
  assert.equal(run(o.there, "for-each-ref", "refs/filament"), "");
});

test("what git alone cannot bring goes as a copy, with why", async () => {
  const why = async (/** @type {string[]} */ folders) => (await byGit({ ...(await goingWith(folders)), works: folders })).why;
  const plain = join(scratchDir("by-git-plain"), "Notes");
  put(plain, { "a.md": "x\n" });
  assert.match(await why([plain]), /outside of its repository/);
  const o = two();
  run(o.root, "clone", "-q", "--depth", "1", `file://${o.here.replaceAll("\\", "/")}`, join(o.root, "short"));
  assert.match(await why([join(o.root, "short")]), /only the newest of its commits/);
  assert.match(String((await cloneAt(join(o.root, "short")))?.why), /the clone there has only the newest/);
  put(o.here, { ".gitattributes": "*.key filter=git-crypt diff=git-crypt\n" });
  assert.match(await why([o.here]), /git-crypt/);
  rmSync(join(o.here, ".gitattributes"));
  run(o.here, "worktree", "add", "-q", join(o.here, "inner"), "-b", "inner");
  assert.match(await why([join(o.here, "inner")]), /a worktree inside it/);
  // One nobody works in stays here, and is in no chat's way.
  assert.equal(await why([o.here]), "");
  run(o.here, "worktree", "remove", "--force", join(o.here, "inner"));
  mkdirSync(join(o.here, "tools"));
  run(join(o.here, "tools"), "clone", "-q", o.there, "claw");
  assert.match(await why([o.here]), /it holds another repository \(tools\/claw\)/);
  removeTreeSync(join(o.here, "tools"));
  run(o.here, "-c", "protocol.file.allow=always", "submodule", "add", "-q", o.there, "engine");
  assert.match(await why([o.here]), /as a module \(engine\)/);
  const empty = join(o.root, "empty");
  mkdirSync(empty);
  run(empty, "init", "-q");
  assert.match(await why([empty]), /no commit yet/);
});

test("a chat in a worktree goes with that alone: the main folder stands for the clone", async () => {
  const o = two();
  const claw = join(o.root, "here", "Game-claw");
  run(o.here, "worktree", "add", "-q", claw, "-b", "claw");
  const { why, trees } = await byGit({ ...(await goingWith([o.here, claw])), works: [claw] });
  assert.equal(why, "");
  assert.deepEqual(trees.map((t) => [t.key.replace(/^w-.*/, "w"), t.work, t.branch]), [["project", false, "refs/heads/main"], ["w", true, "refs/heads/claw"]]);
});

test("each machine's git writes its own line ends, and reads nothing as changed", async () => {
  const o = two();
  run(o.here, "config", "core.autocrlf", "true");
  rmSync(join(o.here, "a.txt"));
  run(o.here, "checkout", "--", "a.txt");
  assert.equal(read(o.here, "a.txt"), "one\r\ntwo\r\n");
  put(o.here, { "src/b.txt": "b\r\nmore\r\n" });
  const { work } = await sent(o);
  await putInPlace({ top: o.there, work, branch: "refs/heads/main", was: run(o.there, "rev-parse", "HEAD"), transfer: TRANSFER });
  assert.equal(read(o.there, "a.txt"), "one\ntwo\n");
  assert.equal(read(o.there, "src", "b.txt"), "b\nmore\n");
  assert.equal(run(o.there, "status", "--porcelain"), "M src/b.txt".padStart(12));
});

const lfs = (() => {
  try {
    return run(process.cwd(), "lfs", "version") !== "";
  } catch {
    return false;
  }
})();
test("files git LFS keeps go along, those the clone lacks alone", { skip: lfs ? false : "git LFS is not installed" }, async () => {
  const o = two();
  for (const dir of [o.here, o.there]) run(dir, "lfs", "install", "--local", "--skip-smudge=false");
  put(o.here, { ".gitattributes": "*.bin filter=lfs diff=lfs merge=lfs -text\n", "art/one.bin": "first".repeat(1000) });
  run(o.here, "add", ".");
  run(o.here, "commit", "-qm", "art");
  put(o.here, { "art/two.bin": "second".repeat(1000) });
  run(o.here, "add", ".");
  put(o.here, { "art/one.bin": "changed".repeat(1000) });
  const { work, said } = await sent(o, { any: true });
  assert.equal(said.lfs.length, 3, "as committed, as staged and as it stands");
  await putInPlace({ top: o.there, work, branch: "refs/heads/main", was: run(o.there, "rev-parse", "HEAD"), transfer: TRANSFER });
  assert.equal(read(o.there, "art", "one.bin"), "changed".repeat(1000));
  assert.equal(read(o.there, "art", "two.bin"), "second".repeat(1000));
  rmSync(join(o.there, "art", "one.bin"));
  run(o.there, "checkout", "--", "art/one.bin");
  assert.equal(read(o.there, "art", "one.bin"), "first".repeat(1000));
});
