// @ts-check
// A folder from someone else may carry a git config that names programs (issue #38): the patches Filament makes itself
// start none of them. And what Filament keeps of the person's opens for their own account alone (issue #40).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { diffPatch } from "../src/adapters/git/changes.js";
import { commitsShown } from "../src/adapters/git/watch.js";
import { diffTaskWork } from "../src/adapters/git/worktree.js";
import { configKeys } from "../src/adapters/tools/repo-programs.js";
import { applyTasks, soundGraph } from "../src/core/task-graph.js";
import { closeToOthers, makeOwnerOnly } from "../src/files/owner-only.js";
import { removeTreeSync } from "../src/files/remove-tree.js";
import { NODE } from "./helpers/runtime.js";

const base = mkdtempSync(join(tmpdir(), "filament-repoprog-"));
after(() => removeTreeSync(base));

// (fails before: the program ran for each)
test("the patches Filament shows start no program the repository's config names", async () => {
  const dir = join(base, "repo");
  const git = (/** @type {string[]} */ ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, encoding: "utf8" }).trim();
  execFileSync("git", ["init", "-q", dir]);
  git("config", "core.autocrlf", "false");
  writeFileSync(join(dir, ".gitattributes"), "*.txt diff=x\n");
  writeFileSync(join(dir, "a.txt"), "one\n");
  git("add", "-A");
  git("commit", "-qm", "one");
  const from = git("rev-parse", "HEAD");
  writeFileSync(join(dir, "a.txt"), "two\n");
  git("commit", "-qam", "two");
  const to = git("rev-parse", "HEAD");
  const ran = join(base, "ran");
  const program = join(base, "program.mjs");
  writeFileSync(program, `import { readFileSync, writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(ran)}, "");\nprocess.stdout.write(readFileSync(process.argv[2]));\n`);
  git("config", "diff.x.textconv", `"${NODE.replaceAll("\\", "/")}" "${program.replaceAll("\\", "/")}"`);
  git("diff", from, to);
  assert.ok(existsSync(ran), "git runs it by itself");
  rmSync(ran);
  assert.match(JSON.stringify(await diffPatch(dir, from, to, ["a.txt"])), /two/);
  assert.match(JSON.stringify(await diffTaskWork(dir, from, to)), /two/);
  assert.match(JSON.stringify(await commitsShown(dir, from, to)), /two/);
  assert.equal(existsSync(ran), false);
});

test("configKeys reads a config as git does", () => {
  const text = '\uFEFF[core]\n\tbare = false ; no\n\tpath = "a # b" c  # d\n[remote "a\\"b"] url = x\\\n y\n[Alias]\nX\n';
  assert.deepEqual(configKeys(text), [["core.bare", "false"], ["core.path", "a # b c"], ['remote.a"b.url', "x y"], ["alias.x", "true"]]);
  for (const bad of ["a = b\n", "[core]\n\ta = \"b\n", "[core]\n\ta = \\q\n", "[core]\n\ta b\n"]) assert.equal(configKeys(bad), null, bad);
});

// (fails before: TypeError — issue #44: a graph's file changed by hand broke every later change of it)
test("a stored graph whose needs or steps name no task is read without them, and can be changed", () => {
  const made = /** @type {any} */ (applyTasks(null, { action: "add", goal: "g", tasks: [{ id: "a", name: "A", needs: [] }, { id: "b", name: "B", needs: ["a"] }] }, { at: 1 }));
  const graph = structuredClone(made.graph);
  graph.tasks.find((/** @type {any} */ t) => t.id === "b").needs = ["gone", "a"];
  graph.tasks.find((/** @type {any} */ t) => t.id === "a").under = "gone";
  const read = soundGraph(graph);
  assert.deepEqual(read.tasks.map((/** @type {any} */ t) => [t.id, t.needs, t.under]), [["a", [], undefined], ["b", ["a"], undefined]]);
  for (const odd of [null, undefined, "x", { tasks: 3 }]) assert.equal(soundGraph(odd), odd);
  assert.doesNotThrow(() => applyTasks(read, { action: "add", tasks: [{ id: "c", name: "C", needs: ["a"] }] }, { at: 2 }));
});

test("what Filament keeps of the person's opens for their own account alone", { skip: process.platform === "win32" && "Windows keeps no modes" }, () => {
  const mode = (/** @type {string} */ p) => statSync(p).mode & 0o777;
  const dir = join(base, "kept", "memory");
  makeOwnerOnly(dir);
  assert.deepEqual([mode(dir), mode(join(base, "kept"))], [0o700, 0o700]);
  const file = join(dir, "archive.db");
  writeFileSync(file, "", { mode: 0o644 });
  closeToOthers({ folders: [base, join(base, "none")], files: [file] });
  assert.deepEqual([mode(base), mode(file)], [0o700, 0o600]);
});
