// A repository copied to another machine as files (adapters/git/move-repo.js over services/move): git says the same of it
// on both sides, the worktrees the chats work in are still its worktrees there, and here nothing of it changed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { changedIn, differs, gitThere, goingWith, putRight, runMarks, stateOf } from "../src/adapters/git/move-repo.js";
import { gitElsewhere, snapshotTree } from "../src/adapters/git/snapshot.js";
import { removeTreeSync } from "../src/files/remove-tree.js";
import { createLanding } from "../src/services/move/landing.js";
import { copy } from "../src/services/move/pump.js";
import { endOf, landingCalls, sourceCalls } from "../src/services/move/sides.js";
import { createSource } from "../src/services/move/source.js";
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
/** Every file under a folder by its hash and time. @param {string} root */
function whole(root) {
  const h = createHash("sha256");
  const walk = (/** @type {string} */ dir) => {
    for (const n of readdirSync(dir).sort()) {
      const p = join(dir, n);
      const st = lstatSync(p);
      h.update(`${p}\0${st.size}\0${st.mtimeMs}\0`);
      if (st.isDirectory()) walk(p);
      else if (st.isFile()) h.update(readFileSync(p));
    }
  };
  walk(root);
  return h.digest("hex");
}
/** A repository with a few commits, a tag, a stash, an edit staged, one not, and a file of nobody's. @param {string} dir */
function repository(dir) {
  mkdirSync(dir, { recursive: true });
  run(dir, "init", "-q", "-b", "main");
  put(dir, { ".gitignore": "*.log\n.agents/\n", "a.txt": "one\ntwo\n", "src/b.txt": "b\n", "src/run.sh": "#!/bin/sh\necho hi\n", "big.txt": "0123456789abcdef".repeat(20_000) });
  run(dir, "add", ".");
  run(dir, "update-index", "--chmod=+x", "src/run.sh");
  run(dir, "commit", "-q", "-m", "first");
  put(dir, { "a.txt": "one\ntwo\nthree\n" });
  run(dir, "commit", "-qam", "second");
  run(dir, "tag", "v1");
  put(dir, { "src/b.txt": "stashed\n" });
  run(dir, "stash", "push", "-q", "-m", "for later");
  return dir;
}
/** Work left open in a working folder: staged, not staged, both, new. @param {string} dir */
function open(dir) {
  put(dir, { "a.txt": "one\n", "new-staged.txt": "n\n" });
  run(dir, "add", ".");
  put(dir, { "a.txt": "one\nand more\n", "src/b.txt": "edited\n", "loose.txt": "nobody's\n", "noise.log": "x" });
}

/**
 * The folders of a family of chats, sent and set right in a folder of their own, as the other machine does it.
 * @param {import("node:test").TestContext} t @param {string[]} folders @param {{ leave?: string[], known?: boolean }} [o]  `known`: git read them otherwise there, and is told how it knows them here
 */
async function move(t, folders, { leave = [], known = false } = {}) {
  const going = await goingWith(folders, { home: "/nobody" });
  assert.deepEqual(going.blockers, []);
  const dir = realpathSync.native(scratchDir("move-git-there"));
  const source = createSource({ file: join(dir, "source.sqlite") });
  const landing = createLanding({ file: join(dir, "landing.sqlite") });
  t.after(() => Promise.all([source.close(), landing.close()]));
  const there = join(dir, "there");
  mkdirSync(there);
  const at = Object.fromEntries(going.roots.map((r) => [r.key, join(there, r.name)]));
  const staged = (/** @type {string} */ key) => join(dir, `staged-${key}`);
  landing.open(Object.fromEntries(going.roots.map((r) => [r.key, { at: staged(r.key), final: at[r.key], ...(r.kind === "project" ? {} : { lend: [staged("project")] }) }])));
  const { calls } = sourceCalls(source, { roots: going.roots, leave: [...going.leave, ...leave], works: going.works, git: await gitElsewhere() });
  const out = await copy({ source: endOf(calls), landing: endOf(landingCalls(landing).calls), signal: new AbortController().signal });
  assert.equal(out.settled, true);
  for (const r of going.roots) renameSync(staged(r.key), at[r.key]);
  const right = async () => putRight({ roots: going.roots.map((r) => ({ key: r.key, was: r.spelled, now: at[r.key] })), repositories: await landing.repositories(), machine: going.machine, ...(known ? { known: { project: await changedIn(going.roots[0].path) } } : {}) });
  const { trees, notes, otherwise } = await right();
  /** A working folder on each side, by the wire's name. @param {string} p */
  const here = (p) => join(/** @type {any} */ (going.roots.find((r) => r.key === p.split("/")[0])).path, ...p.split("/").slice(1));
  const thereOf = (/** @type {string} */ p) => join(at[p.split("/")[0]], ...p.split("/").slice(1));
  return { going, out, trees, notes, otherwise, at, there, here, thereOf, right };
}
/** Both sides asked, by git itself and by `stateOf`. @param {Awaited<ReturnType<typeof move>>} m @param {string} p @param {string[]} [without] */
async function alike(m, p, without = []) {
  const [a, b] = [m.here(p), m.thereOf(p)];
  assert.equal(differs(await stateOf(a, { without }), await stateOf(b, { without })), "", p);
  if (without.length) return;
  for (const args of [["status", "--porcelain=v1", "-b"], ["diff", "--cached"], ["diff"], ["stash", "list"], ["log", "--all", "--format=%H %D"], ["for-each-ref"], ["ls-files", "-s", "-v"]]) assert.equal(run(b, ...args), run(a, ...args), `${p}: git ${args.join(" ")}`);
}

test("a repository arrives with its commits, branch, staged edits and stashes, and git says the same of it", async (t) => {
  const dir = realpathSync.native(scratchDir("move-git"));
  const repo = repository(join(dir, "Game"));
  open(repo);
  await snapshotTree(repo, { name: "chat/1" });
  const before = whole(repo);
  const m = await move(t, [join(repo, "src")]);
  assert.deepEqual(m.going.roots.map((r) => [r.key, r.name, r.kind]), [["project", "Game", "project"]]);
  assert.deepEqual(m.going.places, [{ folder: join(repo, "src"), key: "project", rel: "src" }]);
  assert.deepEqual(m.trees, ["project"]);
  assert.equal(whole(repo), before, "nothing here changed");
  await alike(m, "project");
  assert.match(run(m.at.project, "for-each-ref", "refs/filament"), /refs\/filament\/snapshots\//);
  assert.equal(run(m.at.project, "fsck", "--full", "--strict"), "");
  assert.equal(readFileSync(join(m.at.project, "loose.txt"), "utf8"), "nobody's\n");
  // The index knows its files there: git has nothing to read again.
  assert.equal(run(m.at.project, "diff-files", "--name-only").split("\n").sort().join(), "a.txt,src/b.txt");
  // Asked again, it is right already, and nothing is written.
  const now = whole(join(m.at.project, ".git"));
  await m.right();
  assert.equal(whole(join(m.at.project, ".git")).length, now.length);
  await alike(m, "project");
});

test("the worktrees the chats work in go too and stay its worktrees, and the others stay here", async (t) => {
  const dir = realpathSync.native(scratchDir("move-git"));
  const repo = repository(join(dir, "Game"));
  // A program's own kind of place, inside the project; one beside it; one no chat works in, and one inside that none does.
  run(repo, "worktree", "add", "-q", "-b", "side", join(dir, "elsewhere", "Game-side"));
  run(repo, "worktree", "add", "-q", "-b", "inner", join(repo, ".agents", "inner"));
  run(repo, "worktree", "add", "-q", "-b", "idle", join(dir, "Game-idle"));
  run(repo, "worktree", "add", "-q", "-b", "idle-inner", join(repo, ".agents", "idle"));
  const side = join(dir, "elsewhere", "Game-side");
  open(repo);
  open(side);
  put(join(repo, ".agents", "inner"), { "src/b.txt": "inner\n" });
  const before = [whole(repo), whole(side)];
  const m = await move(t, [side, join(repo, ".agents", "inner", "src"), side]);
  assert.deepEqual(m.going.roots.map((r) => [r.name, r.kind]), [["Game", "project"], ["Game-side", "worktree"]]);
  const key = m.going.roots[1].key;
  assert.match(key, /^w-[0-9a-f]{8}$/);
  assert.deepEqual(m.going.places.map((p) => [p.key, p.rel]), [[key, ""], ["project", ".agents/inner/src"], [key, ""]]);
  assert.deepEqual(m.going.stays, [{ folder: join(dir, "Game-idle"), branch: "idle" }]);
  assert.deepEqual(m.going.leave.map((l) => [l.path, l.kind]), [["project/.agents/idle", "worktree"]]);
  assert.deepEqual([whole(repo), whole(side)], before);
  assert.deepEqual(m.trees.sort(), ["project", "project/.agents/inner", key].sort());
  for (const p of m.trees) await alike(m, p);
  assert.ok(!existsSync(join(m.at.project, ".agents/idle")));
  const list = run(m.at.project, "worktree", "list", "--porcelain").split("\n").filter((l) => l.startsWith("worktree ")).map((l) => realpathSync.native(l.slice(9)));
  assert.deepEqual(list.sort(), [m.at.project, join(m.at.project, ".agents", "inner"), m.at[key]].sort());
  assert.doesNotMatch(run(m.at.project, "worktree", "list"), /prunable/);
  assert.equal(run(m.at.project, "fsck", "--full", "--strict"), "");
  // Work goes on there, in both, and the repository here hears nothing of it.
  run(m.at[key], "commit", "-qam", "there");
  assert.equal(run(m.at.project, "log", "-1", "--format=%s", "side"), "there");
  assert.notEqual(run(repo, "log", "-1", "--format=%s", "side"), "there");
  run(m.at.project, "stash", "push", "-q");
  run(m.at.project, "checkout", "-q", "idle");
});

test("a file two worktrees hold alike goes over the wire once", async (t) => {
  const dir = realpathSync.native(scratchDir("move-git"));
  const repo = join(dir, "Game");
  mkdirSync(repo);
  run(repo, "init", "-q", "-b", "main");
  run(repo, "config", "core.autocrlf", "false");
  // Bytes no packing makes smaller, so what is sent is what is counted.
  const noise = Array.from({ length: 12_000 }, (_, i) => createHash("sha256").update(String(i)).digest("base64")).join("\n");
  put(repo, { "noise.txt": noise, "small.txt": "s\n" });
  run(repo, "add", ".");
  run(repo, "commit", "-q", "-m", "one");
  run(repo, "gc", "-q");
  run(repo, "worktree", "add", "-q", "-b", "side", join(dir, "Game-side"));
  const alone = await move(t, [repo]);
  const both = await move(t, [join(dir, "Game-side")]);
  assert.equal(both.going.roots.length, 2);
  assert.ok(both.out.sentBytes - alone.out.sentBytes < 100_000, `${both.out.sentBytes - alone.out.sentBytes} bytes more for the worktree`);
});

test("a repository in the project, a module of it and its settings come along; sign-ins do not", async (t) => {
  const dir = realpathSync.native(scratchDir("move-git"));
  const lib = repository(join(dir, "lib"));
  const repo = repository(join(dir, "Game"));
  run(repo, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", lib, "libs/lib");
  run(repo, "commit", "-qam", "module");
  // A repository of its own in a folder of the project, with a worktree far away.
  const nested = repository(join(repo, "tools/nested"));
  run(nested, "worktree", "add", "-q", "-b", "far", join(dir, "far"));
  run(repo, "remote", "add", "origin", "https://someone:hunter2@example.com/o/game.git");
  run(repo, "remote", "add", "backup", join(dir, "gone-there"));
  run(repo, "config", "http.https://example.com/.extraheader", "AUTHORIZATION: basic aHVudGVyMg==");
  run(repo, "config", "url.https://token123@example.com/.insteadOf", "ex:");
  run(repo, "config", "core.hooksPath", join(repo, "hooks"));
  run(repo, "config", "core.fsmonitor", "/opt/watch");
  run(repo, "config", "--add", "remote.origin.fetch", "+refs/pull/*:refs/remotes/pull/*");
  run(join(repo, "libs/lib"), "config", "remote.origin.url", "https://someone:hunter2@example.com/o/lib.git");
  const before = whole(repo);
  const m = await move(t, [repo]);
  assert.equal(whole(repo), before);
  assert.deepEqual(m.trees.sort(), ["project", "project/libs/lib", "project/tools/nested"]);
  for (const p of m.trees) await alike(m, p);
  const all = run(m.at.project, "config", "--local", "--list") + run(join(m.at.project, "libs/lib"), "config", "--local", "--list");
  assert.doesNotMatch(all, /hunter2|token123|aHVudGVyMg|opt\/watch/);
  assert.match(all, /remote\.origin\.url=https:\/\/example\.com\/o\/game\.git/);
  assert.match(all, /remote\.origin\.url=https:\/\/example\.com\/o\/lib\.git/);
  assert.equal(run(m.at.project, "config", "--local", "--get-all", "remote.origin.fetch").split("\n").length, 2);
  assert.equal(realpathSync.native(join(run(m.at.project, "config", "core.hooksPath"), "..")), m.at.project);
  assert.deepEqual([...new Set(m.notes.map((n) => n.code))].sort(), ["PATH", "SIGN_IN"]);
  assert.ok(!JSON.stringify(m.notes).includes("hunter2"));
  assert.match(JSON.stringify(m.notes), /remote\.backup\.url/);
  // The worktree far away stayed, and its branch is free there.
  run(join(m.at.project, "tools/nested"), "checkout", "-q", "far");
});

/** The files of a folder marked as a copy from Windows leaves them: no mark of its own, and a run mark by its first bytes. @param {string} dir */
function asFromWindows(dir) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    const st = lstatSync(p);
    if (st.isDirectory()) n === ".git" || asFromWindows(p);
    else if (st.isFile()) chmodSync(p, readFileSync(p, "latin1").startsWith("#!") ? 0o755 : 0o644);
  }
}

test("a repository from Windows: each file runs that git says runs, and no other", { skip: process.platform === "win32" && "Windows keeps no run marks" }, async (t) => {
  const dir = realpathSync.native(scratchDir("move-git"));
  const repo = repository(join(dir, "Game"));
  // As in a project written on Windows: scripts git has as plain files, a program with no first line to know it by.
  run(repo, "config", "core.filemode", "false");
  put(repo, { "scripts/build.mjs": "#!/usr/bin/env node\n", "scripts/a b\u00e9.mjs": "#!/usr/bin/env node\n", "scripts/open.mjs": "#!/usr/bin/env node\n", "tool": "no first line\n" });
  run(repo, "add", ".");
  run(repo, "update-index", "--chmod=+x", "src/run.sh", "tool");
  run(repo, "commit", "-qm", "scripts");
  put(repo, { "scripts/open.mjs": "#!/usr/bin/env node\nedited\n", "loose.sh": "#!/bin/sh\n" });
  asFromWindows(repo);
  const m = await move(t, [repo]);
  const right = () => putRight({ roots: [{ key: "project", was: ["H:/Game"], now: m.at.project }], repositories: { dirs: ["project/.git"], files: [] }, machine: { platform: "win32" } });
  await right();
  await alike(m, "project");
  assert.equal(run(m.at.project, "config", "core.filemode"), "true");
  assert.equal(run(m.at.project, "status", "--porcelain"), " M scripts/open.mjs\n?? loose.sh");
  const runs = (/** @type {string} */ p) => (lstatSync(join(m.at.project, p)).mode & 0o111) !== 0;
  assert.deepEqual(["src/run.sh", "tool", "loose.sh", "scripts/build.mjs", "scripts/a b\u00e9.mjs", "scripts/open.mjs"].map(runs), [true, true, true, false, false, false]);
  // A move that failed on them left a copy: the next try sets it right, nothing sent again.
  asFromWindows(m.at.project);
  await right();
  await alike(m, "project");
  // In a folder that stood before what came, another's mark is the person's own.
  chmodSync(join(m.at.project, "scripts/build.mjs"), 0o755);
  chmodSync(join(m.at.project, "scripts/open.mjs"), 0o755);
  await runMarks(m.at.project, { came: async (paths) => paths.filter((p) => p === "scripts/open.mjs") });
  assert.deepEqual(["scripts/build.mjs", "scripts/open.mjs"].map(runs), [true, false]);
});

test("line ends and what the person left behind are no difference", async (t) => {
  const dir = realpathSync.native(scratchDir("move-git"));
  const repo = repository(join(dir, "Game"));
  put(repo, { "crlf.txt": "a\r\nb\r\n" });
  run(repo, "config", "core.autocrlf", "true");
  run(repo, "add", ".");
  run(repo, "commit", "-qam", "lines");
  put(repo, { "src/b.txt": "edited\r\n" });
  const m = await move(t, [repo], { leave: ["project/big.txt"] });
  await alike(m, "project", ["big.txt"]);
  assert.ok(!existsSync(join(m.at.project, "big.txt")));
  assert.match(differs(await stateOf(repo), await stateOf(m.at.project)), /^what is changed \(.*big\.txt/);
  put(m.at.project, { "crlf.txt": "changed\n" });
  run(m.at.project, "add", "crlf.txt");
  assert.match(differs(await stateOf(repo, { without: ["big.txt"] }), await stateOf(m.at.project, { without: ["big.txt"] })), /what is staged/);
});

/** A file written with a time of its own, long before git looks at it. @param {string} root @param {string} path @param {string} text @param {number} [at] */
function putAt(root, path, text, at = 1_700_000_000) {
  put(root, { [path]: text });
  utimesSync(join(root, path), at, at);
}
/** A repository whose rules for line ends changed since its files were written: git knows each by its time and size alone, and would find it changed if it read it. @param {string} dir */
function knownByTime(dir) {
  const repo = repository(dir);
  for (const n of ["one", "two", "three"]) putAt(repo, `pack/${n}.cs`, `${n}\r\nend\r\n`);
  putAt(repo, "old/notes.md", "kept\r\nso\r\n");
  run(repo, "-c", "core.autocrlf=false", "add", "old");
  run(repo, "config", "core.autocrlf", "true");
  run(repo, "add", ".");
  run(repo, "commit", "-qm", "the pack");
  put(repo, { ".gitattributes": "/pack/** -text\n/old/** text\n" });
  run(repo, "add", ".");
  run(repo, "commit", "-qm", "its bytes as they are");
  putAt(repo, "src/b.txt", "edited\r\n");
  assert.equal(run(repo, "status", "--porcelain"), " M src/b.txt", "git here calls the rest unchanged");
  return repo;
}
const OWN_RULES = "*.bin binary\n";

test("files whose rules for line ends changed since they were written are no change there either", async (t) => {
  const dir = realpathSync.native(scratchDir("move-git"));
  const repo = knownByTime(join(dir, "Game"));
  put(repo, { ".git/info/attributes": OWN_RULES });
  const before = whole(repo);
  const settings = run(repo, "config", "--local", "--list");
  const m = await move(t, [repo], { known: true });
  assert.equal(whole(repo), before, "nothing here changed");
  await alike(m, "project");
  assert.deepEqual(m.otherwise, { project: { here: [], there: [] } });
  assert.equal(readFileSync(join(m.at.project, "pack/one.cs"), "utf8"), "one\r\nend\r\n", "each file as it was sent");
  // The project's own rules and settings stand, and a stop in between leaves no others.
  const info = join(m.at.project, ".git/info");
  const own = () => [readFileSync(join(info, "attributes"), "utf8"), readdirSync(info).filter((n) => n.includes("filament")).length];
  assert.deepEqual(own(), [OWN_RULES, 0]);
  if (process.platform !== "win32") assert.equal(run(m.at.project, "config", "--local", "--list"), settings);
  renameSync(join(info, "attributes"), join(info, "attributes.filament-was"));
  put(info, { attributes: "* text !eol -filter -ident -working-tree-encoding\n" });
  await m.right();
  assert.deepEqual(own(), [OWN_RULES, 0]);
  await alike(m, "project");
  // Work goes on there: an edit is seen, of the same length and time too, and nothing but it is committed.
  putAt(m.at.project, "edit", "tow\r\nend\r\n");
  renameSync(join(m.at.project, "edit"), join(m.at.project, "pack/two.cs"));
  if (process.platform !== "win32") assert.equal(run(m.at.project, "status", "--porcelain"), " M pack/two.cs\n M src/b.txt");
  put(m.at.project, { "pack/two.cs": "two\r\nmore\r\n" });
  run(m.at.project, "add", "-A");
  assert.equal(run(m.at.project, "diff", "--cached", "--name-only"), "pack/two.cs\nsrc/b.txt");
});

test("what git here finds changed it finds changed there, be it line ends alone; and what it finds on one side alone is named", async (t) => {
  const dir = realpathSync.native(scratchDir("move-git"));
  const repo = knownByTime(join(dir, "Game"));
  // Its entry written anew, git here has read this one.
  run(repo, "update-index", "--cacheinfo", run(repo, "ls-files", "-s", "pack/two.cs").replace(/^(\d+) (\w+) \d\t/, "$1,$2,"));
  assert.equal(run(repo, "status", "--porcelain"), " M pack/two.cs\n M src/b.txt");
  const m = await move(t, [repo], { known: true });
  await alike(m, "project");
  assert.ok(!existsSync(join(m.at.project, ".git/info/attributes.filament-was")));
  const { otherwise } = await putRight({ roots: [{ key: "project", was: [repo], now: m.at.project }], repositories: { dirs: ["project/.git"], files: [] }, machine: m.going.machine, known: { project: ["pack/two.cs", "a.txt"] } });
  assert.deepEqual(otherwise, { project: { here: ["src/b.txt"], there: ["a.txt"] } });
  assert.equal(run(m.at.project, "status", "--porcelain"), " M pack/two.cs\n M src/b.txt", "an edit is never taken for none");
});

test("a file git keeps by a filter that is not set up there is named, and never taken for an edit", { skip: process.platform === "win32" && "git for Windows knows the files as they come" }, async (t) => {
  const dir = realpathSync.native(scratchDir("move-git"));
  const repo = repository(join(dir, "Game"));
  put(repo, { ".gitattributes": "*.art filter=paint\n" });
  putAt(repo, "a.art", "a picture\n");
  // As a filter of the person's own settings is, which stay on their machine.
  run(repo, "-c", "filter.paint.clean=tr a-z A-Z", "add", ".");
  run(repo, "commit", "-qm", "art");
  assert.equal(run(repo, "status", "--porcelain"), "");
  await assert.rejects(move(t, [repo], { known: true }), { code: "FILTER", message: /has no filter paint set up, by which the project keeps a\.art/ });
});

test("what is in the way of a repository is named before anything goes", async () => {
  const dir = realpathSync.native(scratchDir("move-git"));
  const codes = async (/** @type {string[]} */ ...folders) => (await goingWith(folders, { home: join(dir, "home") })).blockers;
  const repo = repository(join(dir, "Game"));
  run(repo, "worktree", "add", "-q", "-b", "side", join(dir, "side"));
  put(join(dir, "side"), { "a.txt": "theirs\n" });
  run(join(dir, "side"), "commit", "-qam", "theirs");
  put(repo, { "a.txt": "ours\n" });
  run(repo, "commit", "-qam", "ours");
  assert.throws(() => run(repo, "merge", "side"));
  const merge = await codes(repo);
  assert.deepEqual(merge.map((b) => b.code), ["UNDER_WAY"]);
  assert.match(merge[0].words, /Game is in the middle of a merge/);
  assert.deepEqual(await codes(join(dir, "side")), [], "the main folder's own merge is no chat's here, and goes as it is");
  run(repo, "merge", "--abort");
  assert.throws(() => run(repo, "rebase", "side"));
  assert.match((await codes(repo))[0].words, /a rebase/);
  run(repo, "rebase", "--abort");
  run(repo, "bisect", "start");
  assert.match((await codes(repo))[0].words, /a bisect/);
  run(repo, "bisect", "reset");
  writeFileSync(join(repo, ".git/index.lock"), "");
  const lock = await codes(repo);
  assert.deepEqual(lock.map((b) => b.code), ["LOCKED"]);
  assert.match(lock[0].words, /index\.lock/);
  rmSync(join(repo, ".git/index.lock"));
  assert.deepEqual(await codes(repo), []);

  // A module opened by itself, a git folder kept elsewhere, one that borrows its commits.
  const over = repository(join(dir, "Over"));
  run(over, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", repo, "lib");
  const module = await codes(join(over, "lib"));
  assert.deepEqual(module.map((b) => b.code), ["ELSEWHERE"]);
  assert.match(module[0].words, /is a module of .*Over/);
  run(dir, "init", "-q", `--separate-git-dir=${join(dir, "kept.git")}`, join(dir, "apart"));
  assert.deepEqual((await codes(join(dir, "apart"))).map((b) => b.code), ["ELSEWHERE"]);
  run(dir, "clone", "-q", "--shared", repo, join(dir, "shared"));
  assert.deepEqual((await codes(join(dir, "shared"))).map((b) => b.code), ["BORROWS"]);
  assert.deepEqual(await codes(join(dir, "shared"), repo), [], "with the lender along, nothing is lacking");

  // A whole home is no project; a home kept in git makes none of its folders one.
  const home = repository(join(dir, "home"));
  put(home, { "work/x.txt": "x" });
  assert.deepEqual((await codes(home)).map((b) => b.code), ["HOME"]);
  const inHome = await goingWith([join(home, "work")], { home });
  assert.deepEqual([inHome.blockers, inHome.roots.map((r) => r.name), inHome.needs.git], [[], ["work"], false]);
  assert.deepEqual((await codes(join(dir, "never"))).map((b) => b.code), ["GONE"]);
});

test("chats in several projects take each along, and one whose folder is gone holds none back", async () => {
  const dir = realpathSync.native(scratchDir("move-git"));
  const repo = repository(join(dir, "Game"));
  put(dir, { "Plain/x.txt": "x", "Plain/build/out/y.txt": "y" });
  const g = await goingWith([join(dir, "gone"), repo, join(dir, "Plain"), join(dir, "Plain/build/out")], { home: "/nobody" });
  assert.deepEqual(g.blockers, []);
  assert.deepEqual(g.notes.map((n) => n.code), ["GONE"]);
  assert.deepEqual(g.roots.map((r) => [r.name, r.kind]), [["Game", "project"], ["Plain", "folder"]]);
  assert.deepEqual(g.places.map((p) => [p.key, p.rel]), [[null, ""], ["project", ""], [g.roots[1].key, ""], [g.roots[1].key, "build/out"]]);
  assert.deepEqual(g.works, [`${g.roots[1].key}/build/out`]);
});

test("a repository of its own kind arrives whole: a bare one with its worktrees", async (t) => {
  const dir = realpathSync.native(scratchDir("move-git"));
  const seed = repository(join(dir, "seed"));
  run(dir, "clone", "-q", "--bare", seed, join(dir, "Game/.bare"));
  run(join(dir, "Game/.bare"), "worktree", "add", "-q", join(dir, "Game/main"), "main");
  put(join(dir, "Game/main"), { "a.txt": "edited\n" });
  const m = await move(t, [join(dir, "Game/main")]);
  assert.deepEqual(m.going.roots.map((r) => [r.name, r.kind]), [["main", "project"], [".bare", "folder"]]);
  await alike(m, "project");
  assert.equal(basename(m.at.project), "main");
});

test("the other machine's git is asked whether it can hold what comes", async () => {
  assert.deepEqual(await gitThere({ git: false, lfs: true, extensions: [["extensions.nonesuch", "1"]] }), []);
  assert.deepEqual(await gitThere({ git: true, lfs: false, extensions: [["extensions.worktreeconfig", "true"]] }), []);
  const no = await gitThere({ git: true, lfs: false, extensions: [["extensions.nonesuch", "1"]] });
  assert.deepEqual(no.map((n) => n.code), ["GIT"]);
  assert.match(no[0].words, /nonesuch/);
  const dir = realpathSync.native(scratchDir("move-git"));
  const repo = repository(join(dir, "Game"));
  put(repo, { "art/.gitattributes": "*.psd filter=lfs diff=lfs merge=lfs -text\n" });
  run(repo, "add", ".");
  assert.deepEqual((await goingWith([repo], { home: "/nobody" })).needs, { git: true, lfs: true, extensions: [] });
  removeTreeSync(join(repo, "art"));
  run(repo, "add", "-A");
  assert.equal((await goingWith([repo], { home: "/nobody" })).needs.lfs, false);
});
