// @ts-check
// A repository that went to another machine with its project and comes back (src/adapters/git/repo-back.js), between two
// copies of one: what was committed, staged and stashed there joined to what stands here, by git itself. A branch only
// one side touched is that side's; one both did is the chat's, this machine's kept beside it; nothing is lost, and done
// again nothing changes.
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { differs, stateOf } from "../src/adapters/git/move-repo.js";
import { dropGit, gitOf, joinGit, packGit, takeGit, tipsOf } from "../src/adapters/git/repo-back.js";
import { sha256 } from "../src/core/hash.js";
import { scratchDir } from "./helpers/scratch.js";
import { removeDirs } from "./helpers/wait.js";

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
 * `back` brings it from there to here: the working files first, as the copy puts them, then what git keeps.
 */
async function apart(/** @type {{ beside?: (here: string) => void }} */ { beside = () => {} } = {}) {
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
  const place = (/** @type {string} */ w) => join(here, w === "project" ? "Game" : w);
  const base = await gitOf(folders(here));
  const join_ = () => joinGit({ at, place, transfer: TRANSFER, base, here: "This PC", there: "Studio" });
  const back = async ({ files = true } = {}) => {
    await packGit({ trees: folders(there), there: tipsOf(await gitOf(folders(here))), at });
    await takeGit({ at, place, transfer: TRANSFER });
    if (files) cpSync(there, here, { recursive: true, filter: (f) => !/[\\/]\.git(?:[\\/]|$)/.test(f) });
    return join_();
  };
  return { here: game, there: join(there, "Game"), dirs: { here, there }, at, place, back, again: join_ };
}
const same = async (/** @type {string} */ a, /** @type {string} */ b) => assert.equal(differs(await stateOf(a), await stateOf(b)), "");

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

  test("a module added there keeps its commits where the project's git does", async () => {
    const p = await apart();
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
