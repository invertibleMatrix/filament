// @ts-check
// What the git card reads of a place past its branch and base (adapters/git/place-facts.js, and what a whole read says
// since the card of 12-26): the branch on its remote, the last commits and which of them it lacks, the remote's pages,
// a merge half done, and an untracked file too large to count.
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { placeInfo, placeChanges } from "../src/adapters/git/inspect.js";
import { pagesOf, placeFacts } from "../src/adapters/git/place-facts.js";
import { removeDirs } from "./helpers/wait.js";

const hasGit = spawnSync("git", ["--version"], { stdio: "ignore" }).status === 0;
/** @type {string[]} */
const dirs = [];
const fresh = () => {
  const d = realpathSync.native(mkdtempSync(join(tmpdir(), "filament-facts-")));
  dirs.push(d);
  return d;
};
after(() => removeDirs(...dirs));
/** @param {string} cwd @param {string[]} args */
const run = (cwd, args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
/** @param {string} dir @param {string} name @param {string} [text] */
const commit = (dir, name, text = `${name}\n`) => {
  writeFileSync(join(dir, name), text);
  run(dir, ["add", name]);
  run(dir, ["commit", "-q", "-m", `Add ${name}`]);
};
/** A repository that follows a bare one, with one commit there. */
const pair = () => {
  const root = fresh();
  const there = join(root, "there.git");
  const here = join(root, "here");
  mkdirSync(here);
  run(root, ["init", "-q", "--bare", "-b", "main", there]);
  run(here, ["init", "-q", "-b", "main"]);
  commit(here, "a.txt");
  run(here, ["remote", "add", "origin", there]);
  run(here, ["push", "-q", "-u", "origin", "main"]);
  return { root, there, here };
};

describe("a place's facts, for its card", { skip: !hasGit && "git is not on PATH" }, () => {
  test("the branch on its remote: up to date, commits to push, commits to pull, one whose own is gone, one never pushed", async () => {
    const { root, there, here } = pair();
    let f = await placeFacts(here);
    assert.deepEqual([f.ok, f.onRemote, f.commits.map((c) => [c.subject, c.there])], [true, { name: "origin/main", ahead: 0, behind: 0, gone: false }, [["Add a.txt", true]]]);
    assert.ok(Math.abs(Number(f.checkedAt) - Date.now()) < 60_000, "heard of as it was pushed");
    commit(here, "b.txt");
    commit(here, "c.txt");
    f = await placeFacts(here);
    assert.deepEqual([f.onRemote?.ahead, f.commits.map((c) => [c.subject, c.there])], [2, [["Add c.txt", false], ["Add b.txt", false], ["Add a.txt", true]]], "the ones it lacks marked");
    assert.deepEqual((await placeInfo(here, { whole: true })).upstream, { name: "origin/main", ahead: 2, behind: 0, gone: false }, "the pill's read says it too");

    // Another clone pushes; this one hears of it as it fetches.
    const other = join(root, "other");
    run(root, ["clone", "-q", there, other]);
    commit(other, "d.txt");
    run(other, ["push", "-q"]);
    run(here, ["fetch", "-q"]);
    assert.deepEqual((await placeFacts(here)).onRemote, { name: "origin/main", ahead: 2, behind: 1, gone: false });

    run(here, ["checkout", "-q", "-b", "topic"]);
    assert.equal((await placeFacts(here)).onRemote, null, "a branch the remote has not");
    run(here, ["push", "-q", "origin", "topic"]);
    commit(here, "e.txt");
    assert.deepEqual((await placeFacts(here)).onRemote, { name: "origin/topic", ahead: 1, behind: 0, gone: false }, "found by its name where git follows none");
    run(here, ["branch", "-q", "--set-upstream-to=origin/topic"]);
    run(here, ["push", "-q", "origin", "--delete", "topic"]);
    assert.deepEqual([(await placeFacts(here)).onRemote?.gone, (await placeInfo(here, { whole: true })).upstream?.gone], [true, true], "the one it follows is there no more");
  });

  test("a branch that follows one of another name is compared with that one; one that follows a branch of this repository is on no remote", async () => {
    const { here } = pair();
    run(here, ["checkout", "-q", "-b", "fix", "--track", "origin/main"]);
    commit(here, "f.txt");
    assert.deepEqual((await placeFacts(here)).onRemote, { name: "origin/main", ahead: 1, behind: 0, gone: false });
    run(here, ["checkout", "-q", "-b", "local", "--track", "fix"]);
    assert.equal((await placeFacts(here)).onRemote, null);
  });

  test("a merge half done, its conflicts counted; a file staged; a large untracked file said to be left out", async () => {
    const { here } = pair();
    run(here, ["checkout", "-q", "-b", "side"]);
    commit(here, "a.txt", "side\n");
    run(here, ["checkout", "-q", "main"]);
    commit(here, "a.txt", "main\n");
    spawnSync("git", ["merge", "-q", "side"], { cwd: here });
    writeFileSync(join(here, "s.txt"), "s\n");
    run(here, ["add", "s.txt"]);
    writeFileSync(join(here, "big.txt"), "x\n".repeat(5 * 1024 * 1024));
    writeFileSync(join(here, "mid.txt"), "x\n".repeat(400_000));
    const p = await placeInfo(here, { whole: true, sinceBase: true });
    assert.equal(p.doing, "a merge");
    assert.deepEqual([p.uncommitted?.files, p.uncommitted?.conflicted, p.uncommitted?.staged, p.uncommitted?.untracked, p.uncommitted?.uncounted], [4, 1, 1, 2, 1]);
    assert.ok(Number(p.uncommitted?.added) >= 400_001, "a file larger than a diff shows is counted all the same");
    assert.deepEqual([p.sinceBase?.added, p.sinceBase?.removed], [p.uncommitted?.added, p.uncommitted?.removed], "on the base, the pill's count and the card's are one");
    const c = await placeChanges(here);
    assert.equal(c.uncommitted?.added, p.uncommitted?.added, "and the Changes tab's");
    assert.deepEqual(c.files.filter((f) => f.untracked).map((f) => [f.path, f.added]), [["big.txt", null], ["mid.txt", 400_000]]);
  });

  test("an untracked file written again is counted again", async () => {
    const { here } = pair();
    writeFileSync(join(here, "n.txt"), "1\n");
    assert.equal((await placeInfo(here, { whole: true })).uncommitted?.added, 1);
    writeFileSync(join(here, "n.txt"), "1\n2\n");
    assert.equal((await placeInfo(here, { whole: true })).uncommitted?.added, 2);
  });
});

test("a remote's pages: the known sites by their own paths, a self-hosted one's home, none for an address no browser opens", () => {
  const gh = pagesOf("git@github.com:Own/app.git", "feat/x y", "main");
  assert.deepEqual(gh, {
    site: "GitHub", home: "https://github.com/Own/app", branch: "https://github.com/Own/app/tree/feat/x%20y", commit: "https://github.com/Own/app/commit/",
    request: "https://github.com/Own/app/compare/main...feat/x%20y?expand=1",
  });
  assert.equal(pagesOf("https://github.com/o/r", "main", "main").request, null, "none of the base into itself");
  assert.equal(pagesOf("https://github.com/o/r", "x", "origin/main").request, "https://github.com/o/r/compare/main...x?expand=1", "the base as the remote names it");
  assert.equal(pagesOf("https://gitlab.com/o/r.git", "x", "main").branch, "https://gitlab.com/o/r/-/tree/x");
  assert.deepEqual(pagesOf("http://code.home:3000/o/r.git", "x", "main"), { site: "code.home", home: "http://code.home:3000/o/r", branch: null, commit: null, request: null });
  for (const url of ["git@work-alias:o/r.git", "H:/repos/r.git", "/srv/r.git", "file:///srv/r.git", ""]) assert.equal(pagesOf(url, "x", "main").home, null, url || "none");
});
