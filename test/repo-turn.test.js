// @ts-check
// A repository's turn over its worktrees' records (src/adapters/git/repo-turn.js): git writes a new worktree's record a
// file at a time, and another worktree command of the same repository run meanwhile can read it half written and stop
// ("failed to read .git/worktrees/<name>/commondir"). Every git call of Filament's that writes the records, or reads
// them, takes the turn of its repository — one turn for every worktree of it and every caller: a helper's copy made
// while a thread's worktree is made waits for it, and a stop leaves the wait. Copies of a repository are checked out
// one at a time (worktree.js), each taking the turn inside its own checkout: a thread's worktree made meanwhile waits
// for no copy's files. Git calls are held where they end (helpers/git-fault.js), on the spawn pool's threads and this
// one, armed before any starts.
import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { getEventListeners } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ownWorktree } from "../src/adapters/git/places.js";
import { inRepoTurn, inRepoTurnUnless } from "../src/adapters/git/repo-turn.js";
import { lastCheckout, takeTaskWorktree } from "../src/adapters/git/worktree.js";
import { gitFaultsHere } from "./helpers/git-fault.js";
import { removeDirs, scaledMs, until } from "./helpers/wait.js";

/** Git calls held in this process, armed before the pool starts its first thread. */
const faults = gitFaultsHere();
/** A promise's answer, or "late" past `ms`. @template T @param {Promise<T>} p @param {number} ms @returns {Promise<T | "late">} */
const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms, "late").unref())]);

const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
/** @param {string} cwd @param {string[]} args */
const git = (cwd, args) => execFileSync("git", args, { cwd, encoding: "utf8", env: GIT_ENV, windowsHide: true }).trim();

/** @type {string[]} */
const made = [];
after(() => removeDirs(...made));
/** A fresh folder under the system's temp, as the filesystem spells it. @param {string} prefix */
const fresh = (prefix) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  made.push(dir);
  return dir;
};
/** A repository on `main` with a few files committed, in a folder of its own beside the worktrees made of it. */
const repoOf = () => {
  const dir = join(fresh("filament-repo-turn-"), "proj");
  mkdirSync(join(dir, "src"), { recursive: true });
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["config", "core.autocrlf", "false"]);
  for (let i = 0; i < 20; i++) writeFileSync(join(dir, "src", `f${i}.txt`), `file ${i}\n`);
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-qm", "init"]);
  return { dir, head: git(dir, ["rev-parse", "HEAD"]), records: join(dir, ".git", "worktrees") };
};

describe("one turn for a repository's worktrees' records", () => {
  // (fails before: yes — a thread's make held its own turn (places.js `making`) and a helper's copy its own
  // (worktree.js `checkingOut`): with the make held in its turn, the copy's `git worktree add` ran meanwhile, its record
  // written beside the make's — "the copy's record is not written while the thread's make holds the turn")
  test("a helper's copy waits for a thread's worktree made in its repository, a stop leaves the wait, and both are made whole", async () => {
    const r = repoOf();
    // The make holds the repository's turn from its name's check through its branch and its record: held at its branch.
    const branch = faults.arm({ match: { has: ["branch", "th-one"] }, hold: true });
    const make = ownWorktree(r.dir, "th-one");
    assert.notEqual(await within(branch.reached, 30_000), "late", "the make holds its turn");
    try {
      const first = takeTaskWorktree(r.dir, { id: "sa_first", commit: r.head, base: r.head });
      assert.equal(await within(first, scaledMs(400)), "late", "the copy waits");
      assert.equal(existsSync(join(r.records, "sa_first")), false, "the copy's record is not written while the thread's make holds the turn");
      // A copy stopped while it waits answers at once, the make still held; its record never written.
      const stop = new AbortController();
      const stopped = takeTaskWorktree(r.dir, { id: "sa_stopped", commit: r.head, base: r.head, signal: stop.signal });
      await until(() => getEventListeners(stop.signal, "abort").length > 0, "the stopped copy to wait for its turn", { timeoutMs: 30_000 });
      stop.abort();
      assert.deepEqual(await within(stopped, 10_000), { ok: false, error: "it was stopped while its copy was made", kind: "failed" });
      assert.equal(existsSync(join(r.records, "sa_stopped")), false);
      assert.equal(await within(first, scaledMs(200)), "late", "the first copy still waits for the make under way");
      branch.go();
      const [m, c] = await Promise.all([make, first]);
      assert.ok(m.ok && "folder" in m, JSON.stringify(m));
      assert.ok(c.ok, JSON.stringify(c));
      assert.equal(git(m.folder, ["symbolic-ref", "--short", "HEAD"]), "th-one");
      assert.equal(git(m.folder, ["status", "--porcelain"]), "", "the thread's worktree is checked out whole");
      assert.equal(readdirSync(join(m.folder, "src")).length, 20);
      assert.equal(git(c.wt.dest, ["status", "--porcelain"]), "", "the copy is checked out whole");
      assert.deepEqual(readdirSync(r.records).sort(), ["proj-th-one", "sa_first"]);
    } finally {
      branch.go();
    }
  });

  // (fails before: yes — on the record turn alone (722215fe1), with no queue of copies' checkouts: the second copy's
  // record and files were made while the first's files were held — "the second copy waits for the first's checkout")
  test("two copies of a repository check out one at a time, and a thread's worktree made during a copy's checkout is not held behind it", async () => {
    const r = repoOf();
    // The first copy's files are held where git has written them: the copy holds its home's checkouts, not the turn.
    const files = faults.arm({ match: { has: ["reset", "--hard", "--no-recurse-submodules"] }, hold: true });
    const first = takeTaskWorktree(r.dir, { id: "sa_one", commit: r.head, base: r.head });
    assert.notEqual(await within(files.reached, 30_000), "late", "the first copy checks out");
    try {
      // A taking listens for its stop, while nothing holds the turn, only where it waits for its home's checkouts.
      const stop = new AbortController();
      const second = takeTaskWorktree(r.dir, { id: "sa_two", commit: r.head, base: r.head, signal: stop.signal });
      await until(() => getEventListeners(stop.signal, "abort").length > 0, "the second copy to wait for its turn", { timeoutMs: 30_000 });
      const thread = await within(ownWorktree(r.dir, "th-during"), 30_000);
      assert.ok(thread !== "late" && thread.ok && "folder" in thread, `the thread's worktree is made during the copy's checkout: ${JSON.stringify(thread)}`);
      assert.equal(git(thread.folder, ["status", "--porcelain"]), "", "the thread's worktree is checked out whole");
      assert.equal(await within(second, scaledMs(200)), "late", "the second copy waits for the first's checkout");
      assert.equal(existsSync(join(r.records, "sa_two")), false, "its record is not made while the first checks out");
      const letGo = Date.now();
      files.go();
      const [a, b] = await Promise.all([first, second]);
      const ended = Date.now();
      for (const c of [a, b]) {
        assert.ok(c.ok, JSON.stringify(c));
        assert.equal(git(c.wt.dest, ["status", "--porcelain"]), "", "the copy is checked out whole");
      }
      assert.deepEqual(readdirSync(r.records).sort(), ["proj-th-during", "sa_one", "sa_two"]);
      // The newest checkout's time is the second's own, its wait for the first left out: all of it after the first was
      // let go.
      const took = await lastCheckout(r.dir);
      assert.ok(took && took.ms <= ended - letGo, JSON.stringify({ took, sinceLetGo: ended - letGo }));
    } finally {
      files.go();
    }
  });

  // (fails before: yes — there was no turn of a repository's own: each caller kept one of its own, and places.js keyed
  // its by the git folder as named; keyed so, the name through the junction did not wait: "the other name waits for the
  // turn")
  test("two names of one repository's git folder — one through a junction — share its turn; a stop leaves the wait and the next still waits for the turn under way", async () => {
    const r = repoOf();
    const link = join(fresh("filament-repo-turn-link-"), "via");
    symlinkSync(r.dir, link, process.platform === "win32" ? "junction" : "dir");
    /** @type {string[]} */
    const order = [];
    /** @type {() => void} */
    let letGo = () => {};
    const held = new Promise((done) => (letGo = () => done(undefined)));
    const a = inRepoTurn(join(r.dir, ".git"), async () => {
      order.push("a");
      await held;
      order.push("a ends");
    });
    const stop = new AbortController();
    const b = inRepoTurnUnless(join(link, ".git"), stop.signal, async () => order.push("b"));
    const c = inRepoTurn(join(link, ".git"), async () => order.push("c"));
    await until(() => order.length > 0, "the first in its turn");
    assert.equal(await within(c, scaledMs(200)), "late", "the other name waits for the turn");
    stop.abort();
    assert.equal(await b, null, "a stopped wait answers at once, its work not run");
    assert.equal(await within(c, scaledMs(200)), "late", "the next still waits for the turn under way");
    letGo();
    await Promise.all([a, c]);
    assert.deepEqual(order, ["a", "a ends", "c"]);
  });
});
