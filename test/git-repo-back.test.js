// @ts-check
// A repository that went to another machine with its project and comes back (src/adapters/git/repo-back.js), between two
// copies of one: what was committed, staged and stashed there joined to what stands here, by git itself. A branch only
// one side touched is that side's; one both did is the chat's, this machine's kept beside it; nothing is lost, and done
// again nothing changes.
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { branchFor, branchOff, differs, stateOf } from "../src/adapters/git/move-repo.js";
import { busyIn, dropGit, gitOf, joinGit, packGit, takeGit, tipsOf } from "../src/adapters/git/repo-back.js";
import { sha256 } from "../src/core/hash.js";
import { removeFileSync } from "../src/files/remove-tree.js";
import { scratchDir } from "./helpers/scratch.js";
import { removeDirs, until } from "./helpers/wait.js";

const root = scratchDir("repo-back");
after(() => removeDirs(root));

const TRANSFER = "c".repeat(32);
let made = 0;
const git = (/** @type {string} */ cwd, /** @type {string[]} */ ...args) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "protocol.file.allow=always", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const put = (/** @type {string} */ folder, /** @type {string} */ name, /** @type {string} */ text) => (mkdirSync(join(folder, name, ".."), { recursive: true }), writeFileSync(join(folder, name), text));
const commit = (/** @type {string} */ folder, /** @type {string} */ name, /** @type {string} */ text) => (put(folder, name, text), git(folder, "add", name), git(folder, "commit", "-qm", `${name}: ${text.trim()}`), git(folder, "rev-parse", "HEAD"));
const refs = (/** @type {string} */ folder) => Object.fromEntries(git(folder, "for-each-ref", "--format=%(refname) %(objectname)").split("\n").map((l) => l.split(" ")));

/**
 * A project on two machines, as it stood when its chat went: a branch checked out, two more, a tag, a stash.
 * `linked`: here it is reached through a link. `back` brings it from there to here: the working files first, as the copy puts them, then what git keeps.
 */
async function apart(/** @type {{ beside?: (here: string) => void, linked?: boolean }} */ { beside = () => {}, linked = false } = {}) {
  const dir = join(root, String(++made));
  const [here, there, at] = ["here", "there", "came"].map((n) => join(dir, n));
  mkdirSync(join(here, "Game"), { recursive: true });
  const game = join(here, "Game");
  git(game, "init", "-q", "-b", "main");
  git(game, "config", "core.autocrlf", "false");
  commit(game, "a.txt", "one\n");
  git(game, "branch", "side");
  git(game, "branch", "old");
  git(game, "tag", "v1");
  put(game, "a.txt", "kept for later\n");
  git(game, "stash", "push", "-qm", "the first");
  beside(here);
  cpSync(here, there, { recursive: true });
  const folders = (/** @type {string} */ of) => Object.fromEntries(readdirSync(of).flatMap((n) => [n, `${n}/lib`]).filter((w) => existsSync(join(of, w))).map((w) => [w === "Game" ? "project" : w, join(of, w)]));
  const by = linked ? join(dir, "link") : here;
  if (linked) symlinkSync(here, by, "junction");
  const place = (/** @type {string} */ w) => join(by, w === "project" ? "Game" : w);
  const base = await gitOf(folders(here));
  const join_ = () => joinGit({ at, place, transfer: TRANSFER, base, here: "This PC", there: "Studio" });
  const back = async ({ files = true, join: joins = true } = {}) => {
    await packGit({ trees: folders(there), there: tipsOf(await gitOf(folders(here))), at });
    await takeGit({ at, place, transfer: TRANSFER });
    if (files) cpSync(there, here, { recursive: true, filter: (f) => !/[\\/]\.git(?:[\\/]|$)/.test(f) });
    return joins ? join_() : { saved: [], notes: [], trees: [] };
  };
  return { here: game, there: join(there, "Game"), dirs: { here, there }, at, place, back, again: join_ };
}
const same = async (/** @type {string} */ a, /** @type {string} */ b) => assert.equal(differs(await stateOf(a), await stateOf(b)), "");

// (fails before: yes — nothing made one)
test("a new branch for what came: made at its commit, once, whatever a stop left of it; one of that name elsewhere is left alone", async () => {
  const folder = join(root, String(++made));
  git(root, "init", "-q", "-b", "main", folder);
  await assert.rejects(branchOff(folder, "work"), /no commit/);
  const first = commit(folder, "a.txt", "a\n");
  const on = () => [git(folder, "branch", "--show-current"), git(folder, "rev-parse", "HEAD")];
  await branchOff(folder, "work/crab");
  await branchOff(folder, "work/crab");
  assert.deepEqual(on(), ["work/crab", first]);
  // Stopped with the branch made and the folder not on it yet.
  git(folder, "branch", "arena");
  await branchOff(folder, "arena");
  assert.deepEqual(on(), ["arena", first]);
  const second = commit(folder, "a.txt", "b\n");
  await assert.rejects(branchOff(folder, "work/crab"), /has a branch work\/crab already/);
  assert.deepEqual([on(), git(folder, "rev-parse", "work/crab")], [["arena", second], first]);
  git(folder, "checkout", "-q", "--detach");
  assert.deepEqual([(await branchFor(folder))?.on, await branchFor(join(folder, "gone"))], [null, null]);
  await branchOff(folder, "off-none");
  assert.deepEqual(on(), ["off-none", second]);
  // (fails before: yes — it ran before anybody worked there)
  for (const hook of ["reference-transaction", "post-checkout"]) put(folder, `.git/hooks/${hook}`, "#!/bin/sh\necho ran >> hooked\n"), chmodSync(join(folder, ".git/hooks", hook), 0o755);
  await branchOff(folder, "quiet");
  assert.deepEqual([on(), existsSync(join(folder, "hooked")), existsSync(join(folder, ".git", "hooked"))], [["quiet", second], false, false], "no hook that came with it runs");
});

describe("a repository that comes back", () => {
  test("nothing touched here: it reads as it does there, commit, branches, tags, what is staged and stashes", async () => {
    const p = await apart();
    commit(p.there, "b.txt", "two\n");
    git(p.there, "tag", "-a", "v2", "-m", "the second");
    git(p.there, "branch", "-D", "old");
    git(p.there, "checkout", "-qb", "work/crab");
    commit(p.there, "c.txt", "three\n");
    put(p.there, "a.txt", "staged there\n");
    git(p.there, "add", "a.txt");
    put(p.there, "a.txt", "and changed again\n");
    put(p.there, "b.txt", "for later\n");
    git(p.there, "stash", "push", "-qm", "the second", "b.txt");
    git(p.there, "remote", "add", "origin", "https://me:secret@example.com/game.git");
    put(p.there, ".git/info/exclude", "# mine\n*.log\n");
    const { saved, notes } = await p.back();
    assert.deepEqual([saved, notes], [[], []]);
    await same(p.here, p.there);
    assert.equal(git(p.here, "stash", "list").split("\n").length, 2);
    assert.equal(git(p.here, "remote", "get-url", "origin"), "https://example.com/game.git", "its sign-in stays there");
    assert.match(readFileSync(join(p.here, ".git/info/exclude"), "utf8"), /^\*\.log$/m);
    assert.equal(git(p.here, "fsck", "--connectivity-only", "--no-dangling"), "");
    const now = refs(p.here);
    assert.ok(!Object.keys(now).some((r) => r.includes("arriving")), "what held the commits is let go of");
    await p.again();
    assert.deepEqual(refs(p.here), now, "done again nothing changes");
    assert.equal(git(p.here, "stash", "list").split("\n").length, 2);
  });

  test("a branch both went on with is the chat's, this machine's kept beside it; the newer of one line stays, whoever has it", async () => {
    const p = await apart();
    const mine = commit(p.here, "mine.txt", "made here\n");
    const theirs = commit(p.there, "theirs.txt", "made there\n");
    git(p.here, "checkout", "-q", "side");
    const ahead = commit(p.here, "side.txt", "side, here\n");
    git(p.here, "checkout", "-q", "main");
    git(p.here, "tag", "-f", "v1", mine);
    git(p.here, "branch", "only-here");
    const { saved } = await p.back();
    const now = refs(p.here);
    assert.deepEqual(saved, [{ tree: "project", name: "main", as: "main-on-this-pc" }]);
    assert.deepEqual([now["refs/heads/main"], now["refs/heads/main-on-this-pc"], now["refs/heads/side"], now["refs/heads/only-here"], now["refs/tags/v1"]], [theirs, mine, ahead, mine, mine]);
    assert.equal(git(p.here, "show", "main-on-this-pc:mine.txt"), "made here");
    assert.equal(git(p.here, "status", "--porcelain"), "?? mine.txt", "a file made here stays, whatever branch it was committed on");
    assert.deepEqual((await p.again()).saved, saved, "done again it still says what was kept");
    assert.deepEqual(refs(p.here), now);

    // The next time the name is taken: another is found, and the one that is there stays.
    const p2 = await apart();
    git(p2.here, "branch", "main-on-this-pc");
    const second = commit(p2.here, "mine.txt", "made here\n");
    commit(p2.there, "theirs.txt", "made there\n");
    assert.deepEqual((await p2.back()).saved.map((s) => s.as), ["main-on-this-pc-2"]);
    assert.equal(refs(p2.here)["refs/heads/main-on-this-pc-2"], second);
  });

  test("the branch chosen here stays chosen, and what is staged here staged, where nobody chose another there", async () => {
    const p = await apart();
    git(p.here, "checkout", "-q", "side");
    put(p.here, "new.txt", "staged here\n");
    git(p.here, "add", "new.txt");
    const theirs = commit(p.there, "b.txt", "two\n");
    await p.back({ files: false });
    assert.equal(git(p.here, "symbolic-ref", "HEAD"), "refs/heads/side");
    assert.equal(git(p.here, "status", "--porcelain"), "A  new.txt");
    assert.equal(refs(p.here)["refs/heads/main"], theirs);
  });

  test("what was staged here is kept as a stash where the chat's index takes its place", async () => {
    const p = await apart();
    put(p.here, "new.txt", "staged here\n");
    git(p.here, "add", "new.txt");
    put(p.here, "new.txt", "and changed again\n");
    put(p.here, ".git/index.filament-read.lock", ""); // of a reading of it that was killed
    commit(p.there, "b.txt", "two\n");
    const { notes } = await p.back();
    assert.equal(git(p.here, "status", "--porcelain"), "?? new.txt", "the chat's index, and the file as it stood here");
    assert.match(notes.join(), /^what was staged in .*Game is kept as a stash, "staged on This PC, before the chat came back"$/);
    assert.match(git(p.here, "stash", "list"), /^stash@\{0\}: staged on This PC, before the chat came back$/m);
    assert.deepEqual([git(p.here, "show", "stash@{0}:new.txt"), git(p.here, "stash", "show", "--name-only", "stash@{0}")], ["staged here", "new.txt"]);
    assert.deepEqual((await p.again()).notes, notes);
    assert.equal(git(p.here, "stash", "list").split("\n").length, 2, "done again it is kept once");
    assert.deepEqual(readdirSync(join(p.here, ".git")).filter((f) => f.startsWith("index")), ["index"]);
    // Committed here since, nothing is staged: a branch keeps it.
    const p2 = await apart();
    commit(p2.here, "mine.txt", "made here\n");
    commit(p2.there, "b.txt", "two\n");
    assert.deepEqual((await p2.back()).notes, []);
    assert.equal(git(p2.here, "stash", "list").split("\n").length, 1);
  });

  test("what is staged here at the last moment is kept too: as git was still at work, and as it is joined again", async () => {
    const p = await apart();
    commit(p.there, "b.txt", "two\n");
    const index = join(p.here, ".git/index");
    await p.back({ join: false });
    writeFileSync(`${index}.lock`, ""); // another git has it
    const joined = p.again();
    const own = join(p.dirs.here, "..", "index");
    const kept = JSON.parse(await until(() => (existsSync(join(p.at, "joined.json")) ? readFileSync(join(p.at, "joined.json"), "utf8") : ""), "what stood here written down"));
    assert.equal(kept.staged.project.sha, "", "nothing was staged as it was read");
    cpSync(index, own);
    put(p.here, "late.txt", "staged late\n");
    execFileSync("git", ["add", "late.txt"], { cwd: p.here, env: { ...process.env, GIT_INDEX_FILE: own } });
    renameSync(own, index);
    removeFileSync(`${index}.lock`);
    assert.match((await joined).notes.join(), /^what was staged in .*Game is kept as a stash/);
    assert.equal(git(p.here, "show", "stash@{0}:late.txt"), "staged late");
    assert.equal(git(p.here, "status", "--porcelain"), "?? late.txt");
    // Cut short after that, and staged in again before it goes on.
    put(p.here, "later.txt", "and later\n");
    git(p.here, "add", "later.txt");
    writeFileSync(`${index}.lock`, readFileSync(join(p.at, readdirSync(p.at).find((f) => f.endsWith(".index")) ?? "")));
    await p.again();
    assert.equal(git(p.here, "show", "stash@{0}:later.txt"), "and later");
    assert.deepEqual([git(p.here, "stash", "list").split("\n").length, git(p.here, "diff", "--cached", "--name-only"), existsSync(`${index}.lock`)], [3, "", false]);
    await p.again();
    assert.equal(git(p.here, "stash", "list").split("\n").length, 3, "nothing more to keep");
  });

  test("cut short with a worktree just made here: nothing was staged in it, and it goes on", async () => {
    const p = await apart();
    git(p.there, "worktree", "add", "-q", "-b", "thread/two", join(p.dirs.there, "Game-two"));
    await p.back({ join: false });
    const all = readdirSync(p.at).filter((f) => f.endsWith(".index")).map((f) => join(p.at, f));
    assert.equal(all.length, 2);
    for (const f of all) renameSync(f, `${f}.away`);
    await assert.rejects(p.again());
    assert.ok(existsSync(join(p.dirs.here, "Game-two", ".git")), "made, its index not come");
    for (const f of all) renameSync(`${f}.away`, f);
    assert.deepEqual((await p.again()).notes, []);
    assert.equal(git(p.here, "stash", "list").split("\n").length, 1);
    assert.equal(git(join(p.dirs.here, "Game-two"), "status", "--porcelain"), "");
    // Staged in it meanwhile, that is the person's as anywhere.
    const two = join(p.dirs.here, "Game-two");
    removeFileSync(git(two, "rev-parse", "--path-format=absolute", "--git-path", "index"));
    put(two, "mine.txt", "staged in the new one\n");
    git(two, "add", "mine.txt");
    assert.match((await p.again()).notes.join(), /^what was staged in .*Game-two is kept as a stash/);
    assert.deepEqual([git(two, "show", "stash@{0}:mine.txt"), git(two, "status", "--porcelain")], ["staged in the new one", "?? mine.txt"]);
  });

  test("a repository made there: its commits are taken in though a stop left it here empty", async () => {
    const p = await apart();
    const lib = join(p.there, "lib");
    mkdirSync(lib);
    git(lib, "init", "-q", "-b", "trunk");
    git(lib, "config", "core.autocrlf", "false");
    const tip = commit(lib, "lib.txt", "a library\n");
    await p.back({ join: false });
    git(join(p.here, "lib"), "init", "-q", "-b", "main");
    assert.deepEqual((await p.again()).notes, []);
    assert.deepEqual([git(join(p.here, "lib"), "rev-parse", "HEAD"), git(join(p.here, "lib"), "branch", "--show-current"), git(join(p.here, "lib"), "status", "--porcelain")], [tip, "trunk", ""]);
  });

  test("a merge half done here is said before anything goes; one begun later stays as it is", async () => {
    const p = await apart();
    const theirs = commit(p.there, "b.txt", "two\n");
    git(p.here, "checkout", "-q", "side");
    commit(p.here, "a.txt", "on the side\n");
    git(p.here, "checkout", "-q", "main");
    commit(p.here, "a.txt", "on main\n");
    const merge = () => assert.throws(() => git(p.here, "merge", "-q", "side"));
    merge();
    const words = `${p.here} is in the middle of a merge: finish it or give it up first`;
    assert.deepEqual(await busyIn([p.here, p.at]), [{ code: "UNDER_WAY", words }]);
    await assert.rejects(p.back(), { code: "UNDER_WAY", message: words });
    git(p.here, "merge", "--abort");
    await p.back({ files: false, join: false });
    merge();
    const { notes } = await p.again();
    assert.match(notes.join("\n"), /Game is in the middle of a merge: its branch and what is staged there stay as they are\nmain is checked out in another folder here and stays as it is: what Studio has of it is main-from-studio/);
    assert.equal(git(p.here, "ls-files", "-u").split("\n").length, 3);
    assert.equal(refs(p.here)["refs/heads/main-from-studio"], theirs);
  });

  test("commits made here on no branch are given one before the folder leaves them", async () => {
    const p = await apart();
    git(p.here, "checkout", "-q", "--detach");
    const mine = commit(p.here, "mine.txt", "made here\n");
    git(p.there, "checkout", "-qb", "work");
    commit(p.there, "b.txt", "two\n");
    const { notes } = await p.back();
    assert.deepEqual([git(p.here, "symbolic-ref", "HEAD"), refs(p.here)["refs/heads/detached-on-this-pc"]], ["refs/heads/work", mine]);
    assert.match(notes.join(), /the commits made in .*Game on no branch are kept as detached-on-this-pc/);
    // On a commit a branch has, there is nothing to keep.
    const p2 = await apart();
    git(p2.here, "checkout", "-q", "--detach");
    git(p2.there, "checkout", "-qb", "work");
    assert.deepEqual((await p2.back()).notes, []);
    assert.ok(!("refs/heads/detached-on-this-pc" in refs(p2.here)));
  });

  test("commits made there on no branch are given one where the folder here is in the middle of a merge", async () => {
    const p = await apart();
    git(p.there, "checkout", "-q", "--detach");
    const theirs = commit(p.there, "b.txt", "made there\n");
    git(p.here, "checkout", "-q", "side");
    commit(p.here, "a.txt", "on the side\n");
    git(p.here, "checkout", "-q", "main");
    commit(p.here, "a.txt", "on main\n");
    await p.back({ files: false, join: false });
    assert.throws(() => git(p.here, "merge", "-q", "side"));
    const { notes } = await p.again();
    assert.deepEqual([refs(p.here)["refs/heads/detached-on-studio"], git(p.here, "symbolic-ref", "HEAD")], [theirs, "refs/heads/main"]);
    assert.match(notes.join("\n"), /the commits Studio made in .*Game on no branch are kept as detached-on-studio/);
    assert.deepEqual((await p.again()).notes, notes);
  });

  test("a worktree on a drive that is not in is still one once a new one came", async () => {
    const p = await apart({ beside: (here) => git(join(here, "Game"), "worktree", "add", "-q", "-b", "far", join(here, "..", "far")) });
    const [far, out] = [join(p.dirs.here, "..", "far"), join(p.dirs.here, "..", "drive")];
    renameSync(far, out);
    git(p.there, "worktree", "add", "-q", "-b", "thread/two", join(p.dirs.there, "Game-two"));
    await p.back();
    renameSync(out, far);
    assert.equal(git(far, "branch", "--show-current"), "far");
    assert.equal(git(p.here, "worktree", "list", "--porcelain").match(/^worktree /gm)?.length, 3);
  });

  test("a branch another folder here stands on is not moved under it", async () => {
    const p = await apart();
    git(p.here, "worktree", "add", "-q", join(p.dirs.here, "..", "aside"), "side");
    const was = refs(p.here)["refs/heads/side"];
    git(p.there, "checkout", "-q", "side");
    const theirs = commit(p.there, "s.txt", "side, there\n");
    const { notes } = await p.back();
    assert.deepEqual([refs(p.here)["refs/heads/side"], refs(p.here)["refs/heads/side-from-studio"]], [was, theirs]);
    assert.equal(git(p.here, "symbolic-ref", "HEAD"), "refs/heads/side-from-studio");
    assert.equal(git(join(p.dirs.here, "..", "aside"), "status", "--porcelain"), "");
    assert.match(notes.join(), /side is checked out in another folder here/);
  });

  test("a worktree and a repository made there stand here too, and a worktree that went follows its own branch", async () => {
    const p = await apart({ beside: (here) => git(join(here, "Game"), "worktree", "add", "-q", "-b", "thread/one", join(here, "Game-one")) });
    // On the other machine a copy of the folders names its worktrees by where they stand there.
    git(p.there, "worktree", "repair", join(p.dirs.there, "Game-one"));
    const one = commit(join(p.dirs.there, "Game-one"), "one.txt", "the first thread\n");
    git(p.there, "worktree", "add", "-q", "-b", "thread/two", join(p.dirs.there, "Game-two"));
    const two = commit(join(p.dirs.there, "Game-two"), "two.txt", "the second thread\n");
    mkdirSync(join(p.there, "lib"));
    git(join(p.there, "lib"), "init", "-q", "-b", "trunk");
    const lib = commit(join(p.there, "lib"), "l.txt", "a library\n");
    await p.back();
    for (const [folder, tip, branch] of [["Game-one", one, "thread/one"], ["Game-two", two, "thread/two"], ["Game/lib", lib, "trunk"]]) {
      const at = join(p.dirs.here, folder);
      assert.deepEqual([git(at, "rev-parse", "HEAD"), git(at, "branch", "--show-current"), git(at, "status", "--porcelain")], [tip, branch, ""], folder);
    }
    assert.equal(git(p.here, "worktree", "list", "--porcelain").match(/^worktree /gm)?.length, 3);
    assert.deepEqual(readdirSync(p.dirs.here).sort(), ["Game", "Game-one", "Game-two"], "nothing is left beside them");
  });

  for (const linked of [false, true]) test(`a module added there keeps its commits where the project's git does${linked ? ", which is reached through a link" : ""}`, async () => {
    const p = await apart({ linked });
    const lib = join(p.dirs.there, "..", "origin");
    mkdirSync(lib);
    git(lib, "init", "-q", "-b", "trunk");
    const tip = commit(lib, "l.txt", "a library\n");
    git(p.there, "submodule", "--quiet", "add", lib, "lib");
    git(p.there, "commit", "-qm", "the library");
    await p.back();
    assert.equal(git(join(p.here, "lib"), "rev-parse", "HEAD"), tip);
    assert.ok(existsSync(join(p.here, ".git/modules/lib/HEAD")));
    assert.match(readFileSync(join(p.here, "lib/.git"), "utf8"), /^gitdir: /);
    assert.equal(git(p.here, "status", "--porcelain"), "");
    assert.match(git(p.here, "submodule", "status"), new RegExp(`^${tip} lib`));
  });

  test("the large files its new commits name come with them", async () => {
    const p = await apart();
    const big = "a rock, 40 MB of it";
    const oid = sha256(Buffer.from(big));
    put(p.there, `.git/lfs/objects/${oid.slice(0, 2)}/${oid.slice(2, 4)}/${oid}`, big);
    commit(p.there, "rock.bin", `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${big.length}\n`);
    await p.back();
    assert.equal(readFileSync(join(p.here, `.git/lfs/objects/${oid.slice(0, 2)}/${oid.slice(2, 4)}/${oid}`), "utf8"), big);
  });

  test("commits that did not come whole are refused before anything is touched, and let go of", async () => {
    const p = await apart();
    commit(p.there, "b.txt", "two\n");
    const was = refs(p.here);
    await packGit({ trees: { project: p.there }, there: tipsOf(await gitOf({ project: p.here })), at: p.at });
    const gone = JSON.parse(readFileSync(join(p.at, "git.json"), "utf8"));
    writeFileSync(join(p.at, "git.json"), JSON.stringify([{ ...gone[0], pack: "" }]));
    await assert.rejects(takeGit({ at: p.at, place: p.place, transfer: TRANSFER }), { code: "GIT" });
    writeFileSync(join(p.at, "git.json"), JSON.stringify(gone));
    await takeGit({ at: p.at, place: p.place, transfer: TRANSFER });
    assert.equal(Object.keys(refs(p.here)).filter((r) => r.includes("arriving")).length > 0, true, "held while the move is decided");
    await dropGit({ at: p.at, place: p.place, transfer: TRANSFER });
    assert.deepEqual(refs(p.here), was);
  });

  test("two versions of a file git was left with there are said before anything goes", async () => {
    const p = await apart();
    git(p.there, "checkout", "-q", "side");
    commit(p.there, "a.txt", "of the side\n");
    assert.throws(() => git(p.there, "stash", "pop"));
    await assert.rejects(packGit({ trees: { project: p.there }, there: tipsOf(await gitOf({ project: p.here })), at: p.at }), { code: "UNMERGED" });
  });
});
