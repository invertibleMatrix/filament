// @ts-check
// A repository's worktree records in one line (adapters/git/worktree-records.js, x94): a call that deletes a record
// runs alone, the calls that read the records, an add among them, beside one another, each repository's line found
// from any of its folders; a worktree is added in two steps, its checkout outside the line, and a checkout that fails
// takes back what the add made. Over real repositories: worktrees removed at once while their list is read all go,
// where git on Windows gave up reading a record another remove was deleting and a thread's folder stayed.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHECKOUT_RESET, addThenCheckout, callsIn, commonOf, linesHeld, worktreeRecords } from "../src/adapters/git/worktree-records.js";
import { removeWorktree, worktreesOf } from "../src/adapters/git/places.js";
import { git } from "../src/adapters/git/snapshot.js";
import { gate, scaledMs, until } from "./helpers/wait.js";

const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
/** @param {string} cwd @param {string[]} args */
const run = (cwd, args) => execFileSync("git", args, { cwd, encoding: "utf8", env: GIT_ENV, windowsHide: true }).trim();
/** @type {string[]} */
const made = [];
const fresh = (/** @type {string} */ prefix) => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  made.push(d);
  return d;
};
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
/** A repository with one commit, in its own folder. */
const repoIn = () => {
  const root = fresh("filament-records-");
  const repo = join(root, "repo");
  mkdirSync(repo);
  run(repo, ["init", "-q", "-b", "main"]);
  run(repo, ["config", "core.autocrlf", "false"]);
  writeFileSync(join(repo, "a.txt"), "a\n");
  run(repo, ["add", "-A"]);
  run(repo, ["commit", "-q", "-m", "one"]);
  return { root, repo };
};
/** A stretch in which nothing should start. */
const none = () => new Promise((r) => setTimeout(r, scaledMs(100)));

describe("the line of a repository's worktree records", () => {
  test("one repository's line, found from its main folder, a worktree, its git folder or a worktree's record", async () => {
    const { root, repo } = repoIn();
    const wt = join(root, "wt");
    run(repo, ["worktree", "add", "-q", "--detach", wt, "HEAD"]);
    const record = run(wt, ["rev-parse", "--absolute-git-dir"]);
    const key = await commonOf(repo);
    assert.equal(await commonOf(wt), key);
    assert.equal(await commonOf(join(repo, ".git")), key);
    assert.equal(await commonOf(record), key);
    const other = repoIn();
    assert.notEqual(await commonOf(other.repo), key, "another repository has a line of its own");
    const plain = fresh("filament-records-plain-");
    assert.equal(await commonOf(plain), await commonOf(plain), "a folder in no repository is its own key");
    assert.notEqual(await commonOf(plain), key);
  });

  test("a deletion runs alone: after the reads that joined before it, before those that joined after it; reads run together", async () => {
    const { root, repo } = repoIn();
    const wt = join(root, "wt");
    run(repo, ["worktree", "add", "-q", "--detach", wt, "HEAD"]);
    /** @type {string[]} */
    const seen = [];
    const r1 = gate();
    const r2 = gate();
    const d = gate();
    const read1 = worktreeRecords(repo, { alone: false }, async () => (seen.push("read1"), await r1.promise, "r1"));
    const read2 = worktreeRecords(wt, { alone: false }, async () => (seen.push("read2"), await r2.promise, "r2"));
    await until(() => seen.length === 2, "two reads, from two of its folders, to run at once");
    const del = worktreeRecords(join(repo, ".git"), { alone: true }, async () => (seen.push("delete"), await d.promise, "d"));
    await until(async () => (await callsIn(repo)) === 3, "the deletion to join the line");
    const read3 = worktreeRecords(repo, { alone: false }, async () => (seen.push("read3"), "r3"));
    await until(async () => (await callsIn(repo)) === 4, "the third read to join the line");
    r1.open();
    await none();
    assert.deepEqual(seen, ["read1", "read2"], "the deletion waits for every read before it");
    r2.open();
    await until(() => seen.includes("delete"), "the deletion to run once the reads before it ended");
    await none();
    assert.deepEqual(seen, ["read1", "read2", "delete"], "a read that joined after the deletion waits for it");
    d.open();
    assert.deepEqual(await Promise.all([read1, read2, del, read3]), ["r1", "r2", "d", "r3"]);
    assert.deepEqual(seen, ["read1", "read2", "delete", "read3"]);
    assert.equal(linesHeld(), 0, "the line goes once its calls have ended");
  });

  test("another repository's calls wait for none of this one's", async () => {
    const a = repoIn();
    const b = repoIn();
    const held = gate();
    const del = worktreeRecords(a.repo, { alone: true }, () => held.promise);
    let ran = false;
    await worktreeRecords(b.repo, { alone: false }, async () => (ran = true));
    assert.equal(ran, true);
    held.open();
    await del;
  });

  test("a call's throw is its own: the line goes on after it", async () => {
    const { repo } = repoIn();
    await assert.rejects(
      worktreeRecords(repo, { alone: true }, async () => {
        throw new Error("no");
      }),
      /no/,
    );
    assert.equal(await worktreeRecords(repo, { alone: false }, async () => "next"), "next");
    assert.equal(linesHeld(), 0);
  });

  test("a worktree added in two steps holds its files; a checkout that fails takes back the folder and git's record", async () => {
    const { root, repo } = repoIn();
    const good = join(root, "good");
    const ok = await addThenCheckout(
      repo,
      good,
      () => git(["worktree", "add", "--no-checkout", "--detach", good, "HEAD"], { cwd: repo }),
      () => git([...CHECKOUT_RESET], { cwd: good }),
    );
    assert.equal(ok.r.code, 0);
    assert.equal(ok.step, "checkout");
    assert.equal(existsSync(join(good, "a.txt")), true, "its files are checked out");
    assert.equal(run(good, ["status", "--porcelain"]), "", "and its index is the commit's");

    const bad = join(root, "bad");
    const failed = await addThenCheckout(
      repo,
      bad,
      () => git(["worktree", "add", "--no-checkout", "--detach", bad, "HEAD"], { cwd: repo }),
      async () => ({ code: 1, out: "", err: "no room", error: "" }),
    );
    assert.equal(failed.step, "checkout");
    assert.equal(failed.r.err, "no room");
    assert.equal(existsSync(bad), false, "its folder went");
    const listed = run(repo, ["worktree", "list", "--porcelain"]);
    assert.doesNotMatch(listed, /^worktree .*\/bad$/m, "git lists it no more");
    assert.match(listed, /^worktree .*\/good$/m);

    const refused = await addThenCheckout(
      repo,
      good,
      () => git(["worktree", "add", "--no-checkout", "--detach", good, "HEAD"], { cwd: repo }),
      async () => ({ code: 0, out: "", err: "", error: "" }),
    );
    assert.equal(refused.step, "add", "an add git refuses is said as the add's");
    assert.notEqual(refused.r.code, 0);
    assert.equal(existsSync(join(good, "a.txt")), true, "and takes nothing back");
  });

  // Sixteen at once: with no line, git on Windows gave up on a record another remove was deleting in about half the runs.
  test("worktrees removed at once while their list is read all go", async () => {
    const { root, repo } = repoIn();
    const paths = Array.from({ length: 16 }, (_, i) => join(root, `wt${i}`));
    for (const p of paths) run(repo, ["worktree", "add", "-q", "--detach", p, "HEAD"]);
    const lists = Array.from({ length: 16 }, () => worktreesOf(repo));
    const gone = await Promise.all(paths.map((p) => removeWorktree(repo, p)));
    for (const [i, g] of gone.entries()) assert.deepEqual(g, { ok: true, left: null }, `wt${i} went`);
    for (const l of await Promise.all(lists)) assert.equal(l.ok, true, l.error || "");
    assert.deepEqual((await worktreesOf(repo)).worktrees.map((w) => w.main), [true], "only the main folder is left");
    for (const p of paths) assert.equal(existsSync(p), false);
  });
});
