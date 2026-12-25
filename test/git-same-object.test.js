// @ts-check
// Two gits that put the same object in place at one moment (src/adapters/git/snapshot.js `pastOthers`). On Windows the
// second is refused the file the first is writing, and stops: "unable to write file .git/objects/…: Permission denied".
// Sub-agents launched together each have a copy taken of the same folder, so they met on its first changed file, and one
// never ran. The command is run again past the object, which stands by then; an object that is not there is the
// folder's own refusal, and is said as it was. Every repository here is a throwaway under the temp folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pastOthers, snapshotTree } from "../src/adapters/git/snapshot.js";
import { gitBytes } from "../src/adapters/git/worktree.js";
import { removeDirs } from "./helpers/wait.js";

const hasGit = spawnSync("git", ["--version"], { stdio: "ignore", windowsHide: true }).status === 0;
const GIT = { skip: !hasGit && "git is not on PATH" };
const HASH = "712bee86b2d6bce059f92b8c5bc51dd88c48c110";
const refused = (/** @type {string} */ sep) => ({ code: 128, err: `error: unable to write file .git${sep}objects${sep}71${sep}${HASH.slice(2)}: Permission denied\nfatal: adding files failed` });

/** A git that answers in turn, what it was asked kept. @param {{ code: number, err: string }[]} answers */
const gitOf = (...answers) => {
  /** @type {string[][]} */
  const asked = [];
  const run = async (/** @type {string[]} */ args) => (asked.push(args), answers[asked.length - 1] ?? assert.fail(`asked once more: ${args.join(" ")}`));
  return { asked, run };
};
const GOOD = { code: 0, err: "" };

test("a command refused an object another git just wrote is run again, past git's own options, with either slash", async () => {
  for (const sep of ["/", "\\"]) {
    const g = gitOf(refused(sep), GOOD, GOOD);
    const args = ["-c", "core.splitIndex=false", "--git-dir=x", "add", "-A"];
    assert.equal(await pastOthers(args, g.run, (r) => r.err), GOOD);
    assert.deepEqual(g.asked, [args, ["-c", "core.splitIndex=false", "--git-dir=x", "cat-file", "-e", HASH], args]);
  }
});

test("an object that is not there, another failure, and a command that does more than put objects in place are answered as they were", async () => {
  const no = refused("/");
  const absent = gitOf(no, { code: 1, err: "" });
  assert.equal(await pastOthers(["write-tree"], absent.run, (r) => r.err), no);
  const other = { code: 128, err: "fatal: 'made/' does not have a commit checked out" };
  assert.equal(await pastOthers(["add", "-A"], gitOf(other).run, (r) => r.err), other);
  // A commit moves a branch as well: never made twice.
  assert.equal(await pastOthers(["commit", "-m", "add"], gitOf(no).run, (r) => r.err), no);
});

// (fails before on Windows: yes — most of the five were refused at each round)
test("one folder's copies taken at the same moment are all taken, and are one tree; so are a file's bytes", GIT, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "filament-same-object-"));
  t.after(() => removeDirs(dir));
  const git = (/** @type {string[]} */ ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd: dir, windowsHide: true });
  git("init", "-q");
  git("commit", "-q", "--allow-empty", "-m", "first");
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < 80; i++) writeFileSync(join(dir, `f${i}`), randomBytes(9000).toString("hex"));
    const all = await Promise.all(Array.from({ length: 5 }, () => snapshotTree(dir, { name: "t", keep: false })));
    assert.deepEqual(all.map((s) => s.error), Array(5).fill(null));
    assert.equal(new Set(all.map((s) => s.tree)).size, 1);
    const bytes = randomBytes(200_000);
    const put = await Promise.all(Array.from({ length: 5 }, () => gitBytes(["hash-object", "-w", "--stdin", "--no-filters"], { cwd: dir, input: bytes })));
    assert.deepEqual(put.map((r) => [r.code, r.err]), Array(5).fill([0, ""]));
  }
});
