// @ts-check
// A folder of projects and a workspace file can suggest repositories. Neither chooses one for a chat.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startApp } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";
import { projectIdOf } from "../src/core/project-id.js";
import { Archive } from "../src/services/memory/archive.js";
import { createProjectRepositories } from "../src/app/project-repositories.js";
import { discoverRepositories } from "../src/adapters/git/discover.js";
import { pressClass } from "../src/http/admin/press.js";
import { agentRefusal, viewReads } from "../src/http/admin/remote.js";

const base = realpathSync.native(mkdtempSync(join(tmpdir(), "filament-repos-")));
after(() => removeDirs(base));
/** @param {string} path */
function directory(path) {
  mkdirSync(path, { recursive: true });
  return path;
}
/** @param {string} cwd @param {string[]} args */
const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8", windowsHide: true }).trim();
const hasGit = (() => {
  try { return !!git(base, "--version"); } catch { return false; }
})();
/** @param {string} path */
function repo(path) {
  git(directory(path), "init", "-q", "-b", "main");
  git(path, "commit", "--allow-empty", "-qm", "initial");
  return path;
}
/** @param {string} target @param {string} at */
const link = (target, at) => symlinkSync(target, at, process.platform === "win32" ? "junction" : "dir");

test("only an explicit selection changes the project's repositories, never its folder fence", { skip: !hasGit }, async (t) => {
  const allowed = directory(join(base, "allowed"));
  const cwd = directory(join(allowed, "game"));
  const client = repo(join(cwd, "client"));
  const server = repo(join(cwd, "services", "server"));
  const shared = repo(join(allowed, "shared"));
  const outside = repo(join(base, "outside"));
  repo(join(client, "nested"));
  repo(join(cwd, "node_modules", "dep"));
  repo(join(cwd, "one", "two", "three"));
  link(outside, join(cwd, "escape"));
  const workspace = join(cwd, "game.code-workspace");
  writeFileSync(workspace, '{ // These paths are suggestions only.\n "folders": [{"path":"client"},{"path":"../shared"}, {"path":"../../outside"}, {"uri":"file:///ignored"},],}');
  const shim = await startApp({
    memory: true,
    configure: (cfg) => { cfg.agentLoop = { enabled: true, permissions: "edit", roots: [allowed], readerModel: "" }; },
  });
  t.after(() => shim.stop());
  const path = "/api/git/repositories";
  const read = async () => {
    const r = await shim.api(path + "?cwd=" + encodeURIComponent(cwd));
    assert.equal(r.status, 200);
    return r.json();
  };
  const first = await read();
  /** @param {string[]} folders @param {string} [revision] @param {string[]} [excluded] */
  const save = (folders, revision = first.revision, excluded = []) => shim.api(path, { method: "POST", body: { cwd, revision, folders, excluded } });
  assert.equal(first.projectId, projectIdOf(cwd));
  assert.ok(first.revision);
  assert.deepEqual(first.members, []);
  assert.deepEqual(first.suggestions.map((/** @type {any} */ s) => s.folder).sort(), [client, server, shared, outside].sort());
  assert.equal(first.suggestions.find((/** @type {any} */ s) => s.folder === shared).workspace, "game.code-workspace");
  assert.equal((await save([outside])).status, 403);
  assert.equal((await save([join(cwd, "escape")])).status, 403);
  assert.equal((await save(["../shared"])).status, 400);
  assert.deepEqual((await read()).members, []);
  const saved = await save([client, server, shared], first.revision, [outside]);
  assert.equal(saved.status, 200);
  const chosen = await saved.json();
  assert.ok(chosen.revision);
  assert.deepEqual(chosen.members.map((/** @type {any} */ m) => m.folder), [client, server, shared]);
  assert.equal((await save([server])).status, 409, "a stale picker cannot discard the selection");

  writeFileSync(workspace, '{"folders":[{"path":"../../outside"},{"path":"../new"}]}');
  const edited = await read();
  assert.deepEqual(edited.members, chosen.members);
  assert.deepEqual(edited.suggestions.map((/** @type {any} */ s) => s.folder), [join(allowed, "new")]);
  assert.deepEqual(edited.excluded, [outside]);
  writeFileSync(workspace, '{"folders":[');
  const broken = await read();
  assert.equal(broken.warnings.length, 1);
  assert.deepEqual(broken.members, chosen.members);
  const changed = await (await save([shared, client], chosen.revision)).json();
  assert.deepEqual(changed.members.map((/** @type {any} */ m) => m.id), [chosen.members[2].id, chosen.members[0].id]);
  assert.equal((await shim.api("/api/git/place?cwd=" + encodeURIComponent(outside))).status, 403);
});

test("repository selection is a press, unavailable to an agents or view device", () => {
  for (const path of ["/git/repositories", "/git/worktree-sets"]) assert.equal(pressClass("POST " + path).press, "always");
  for (const path of ["/git/repositories", "/git/repositories/preview", "/git/worktree-sets"]) for (const method of ["GET", "POST"]) {
    assert.ok(!viewReads(method, path));
    assert.ok(agentRefusal(method, path, path, { name: "worker", grants: { agents: true } }));
  }
});

test("membership is local to the project and a run keeps its checkout and commit across edits", { skip: !hasGit }, async (t) => {
  const cwd = directory(join(base, "client and server"));
  const client = repo(join(cwd, "client"));
  const server = repo(join(cwd, "server"));
  const shared = repo(join(base, "shared"));
  const other = directory(join(base, "other"));
  const file = join(base, "membership.db");
  const memory = { archive: new Archive({ file }) };
  t.after(() => memory.archive.close());
  let roots = [base];
  const config = { get: () => ({ agentLoop: { roots } }) };
  const sets = createProjectRepositories({ memory, config });
  const a = memory.archive;
  const first = await sets.read(cwd);
  assert.deepEqual(a.projects(), []);
  a.ensureProject(cwd, { name: "My project" });
  a.setProjectSettings(first.projectId, { worktree: { copy: ["assets"] } });
  const saved = await sets.save({ cwd, revision: first.revision, folders: [client, shared], excluded: [server] });
  assert.deepEqual(a.chatFolders({ person: true }), [cwd]);
  assert.deepEqual(a.chatFolders(), [cwd]);
  assert.deepEqual(a.projectSettings(first.projectId), { worktree: { copy: ["assets"] } });
  assert.equal(a.getProject(first.projectId).name, "My project");
  const second = await sets.save({ cwd: other, revision: (await sets.read(other)).revision, folders: [shared] });
  assert.deepEqual(a.chatFolders({ person: true }), [cwd], "a new selection never registers a project");
  assert.deepEqual(a.chatFolders(), [cwd]);
  assert.notEqual(second.members[0].id, saved.members[1].id);
  a.close();
  memory.archive = new Archive({ file });
  const reopened = await sets.read(cwd);
  assert.deepEqual(reopened.members, saved.members);
  assert.deepEqual(reopened.excluded, [server]);
  assert.deepEqual(reopened.suggestions, []);
  const ids = saved.members.map((m) => m.id);
  const freeze = () => sets.freeze(cwd, saved.revision, ids);
  const frozen = await freeze();
  assert.ok(Object.isFrozen(frozen.members) && Object.isFrozen(frozen.members[0]));
  const old = git(client, "rev-parse", "HEAD");
  git(client, "commit", "--allow-empty", "-qm", "next");
  assert.equal(frozen.members[0].head, old);
  assert.equal((await freeze()).members[0].head, git(client, "rev-parse", "HEAD"));
  await assert.rejects(sets.freeze(cwd, saved.revision, [second.members[0].id]), { status: 409 });
  roots = [cwd];
  await assert.rejects(freeze(), { status: 403 });
  // A folder listed that is a link going round holds none.
  const round = ["one", "two"].map((n) => join(base, n));
  symlinkSync(round[1], round[0], "junction");
  symlinkSync(round[0], round[1], "junction");
  roots = [round[0]];
  await assert.rejects(freeze(), { status: 403 });
  for (const link of round) unlinkSync(link);
  roots = [base];
  renameSync(shared, join(base, "relocated"));
  await assert.rejects(freeze(), { status: 404 });
  assert.deepEqual((await sets.read(cwd)).members, saved.members);
  repo(shared);
  await assert.rejects(freeze(), { status: 409 });
  await sets.save({ cwd, revision: saved.revision, folders: [client] });
  await assert.rejects(freeze(), { status: 409 });
  assert.deepEqual(frozen.members.map((m) => m.folder), [client, shared]);
  memory.archive.deleteProject(first.projectId);
  assert.equal(memory.archive.projectRepositories(first.projectId), null);
  assert.deepEqual((await sets.read(other)).members, second.members);
});

test("one checkout of a repository, with explicit roots and submodules kept with their parent", { skip: !hasGit }, async (t) => {
  const cwd = directory(join(base, "roots"));
  const main = repo(join(cwd, "main"));
  const linked = join(cwd, "linked");
  git(main, "worktree", "add", "-q", "-b", "second", linked);
  const nested = repo(join(main, "other"));
  const alias = join(cwd, "alias");
  link(main, alias);
  const unborn = directory(join(cwd, "unborn"));
  git(unborn, "init", "-q");
  const bare = directory(join(cwd, "bare"));
  git(bare, "init", "-q", "--bare");
  const sub = repo(join(cwd, "sub"));
  git(main, "-c", "protocol.file.allow=always", "submodule", "add", "-q", sub, "dep");
  git(main, "commit", "-qm", "dep");
  const archive = new Archive({ file: ":memory:" });
  t.after(() => archive.close());
  const sets = createProjectRepositories({ memory: { archive }, config: { get: () => ({ agentLoop: { roots: [cwd] } }) } });
  const { revision } = await sets.read(cwd);
  /** @param {string[]} folders */
  const save = (folders) => sets.save({ cwd, revision, folders });
  await assert.rejects(save([bare]), { status: 400 });
  await assert.rejects(save([unborn]), /first commit/);
  await assert.rejects(save([directory(join(main, "inside"))]), /top folder/);
  await assert.rejects(save([join(main, "dep")]), /submodule/);
  await assert.rejects(save([main, linked]), /one checkout/);
  await assert.rejects(save([main, alias]), /one checkout/);
  if (process.platform === "win32") await assert.rejects(save([main, main.toUpperCase()]), /one checkout/);
  assert.equal((await sets.read(linked)).projectId, projectIdOf(main));
  const selected = await save([linked, nested]);
  const run = await sets.freeze(cwd, selected.revision, selected.members.map((m) => m.id));
  assert.deepEqual(run.members.map((m) => m.folder), [linked, nested]);
  const changed = await sets.save({ cwd, revision: selected.revision, folders: [main] });
  assert.equal(changed.members[0].id, selected.members[0].id);
});

test("oversized or broken workspace files do not multiply reads or hide valid suggestions", async () => {
  const cwd = directory(join(base, "many"));
  writeFileSync(join(cwd, "huge.code-workspace"), " ".repeat(256 * 1024 + 1));
  writeFileSync(join(cwd, "broken.code-workspace"), '{"folders": [/* missing end');
  writeFileSync(join(cwd, "many.code-workspace"), JSON.stringify({ folders: Array.from({ length: 600 }, (_, i) => ({ path: "repo-" + i })) }));
  const r = await discoverRepositories(cwd);
  assert.equal(r.truncated, true);
  assert.equal(r.suggestions.length, 256);
  assert.equal(r.warnings.length, 2);
});

test("a copied worktree pointer cannot make a different folder manage the main project's selection", { skip: !hasGit }, async (t) => {
  const cwd = directory(join(base, "records"));
  const main = repo(join(cwd, "main"));
  const linked = join(cwd, "linked");
  git(main, "worktree", "add", "-q", "-b", "alternate", linked);
  const mistaken = directory(join(cwd, "other"));
  const record = git(linked, "rev-parse", "--absolute-git-dir");
  writeFileSync(join(mistaken, ".git"), "gitdir: " + record + "\n");
  const archive = new Archive({ file: ":memory:" });
  t.after(() => archive.close());
  const sets = createProjectRepositories({ memory: { archive }, config: { get: () => ({ agentLoop: { roots: [cwd] } }) } });
  await assert.rejects(sets.save({ cwd: mistaken, revision: "", folders: [main] }), /worktree/);
  await assert.rejects(sets.save({ cwd, revision: (await sets.read(cwd)).revision, folders: [mistaken] }), /worktree/);
  assert.deepEqual(archive.projects(), []);
});

test("a Git pointer outside the roots is refused before checking whether its target is present", async (t) => {
  const cwd = directory(join(base, "pointers"));
  const archive = new Archive({ file: ":memory:" });
  t.after(() => archive.close());
  const sets = createProjectRepositories({ memory: { archive }, config: { get: () => ({ agentLoop: { roots: [cwd] } }) } });
  const alias = join(cwd, "alias");
  link(base, alias);
  for (const path of [join(base, "missing"), base, join(alias, "missing"), alias]) {
    writeFileSync(join(cwd, ".git"), "gitdir: " + path + "\n");
    await assert.rejects(sets.read(cwd), { status: 403 });
  }
});

test("the first repository save is bound to the project seen by the picker", async (t) => {
  const root = directory(join(base, "moving"));
  const cwd = join(root, "alias");
  link(directory(join(root, "first")), cwd);
  const archive = new Archive({ file: ":memory:" });
  t.after(() => archive.close());
  const sets = createProjectRepositories({ memory: { archive }, config: { get: () => ({ agentLoop: { roots: [root] } }) } });
  const { revision } = await sets.read(cwd);
  renameSync(cwd, join(root, "previous"));
  link(directory(join(root, "second")), cwd);
  await assert.rejects(sets.save({ cwd, revision, folders: [] }), { status: 409 });
});

test("a worktree subdirectory never becomes the project behind a link in its main checkout", { skip: !hasGit }, async (t) => {
  const cwd = directory(join(base, "subdirectory"));
  const main = repo(join(cwd, "main"));
  const linked = join(cwd, "linked");
  git(main, "worktree", "add", "-q", "-b", "alternate", linked);
  const target = directory(join(cwd, "other"));
  link(target, join(main, "src"));
  const folder = directory(join(linked, "src"));
  const archive = new Archive({ file: ":memory:" });
  t.after(() => archive.close());
  const sets = createProjectRepositories({ memory: { archive }, config: { get: () => ({ agentLoop: { roots: [cwd] } }) } });
  await assert.rejects(sets.read(folder), /different project/);
  assert.equal(archive.projectRepositories(projectIdOf(target)), null);
});

test("a link target with a trailing space cannot borrow another folder's permission", { skip: process.platform === "win32" }, async (t) => {
  const cwd = directory(join(base, "trim"));
  const alias = join(cwd, "alias");
  link(directory(cwd + " "), alias);
  const archive = new Archive({ file: ":memory:" });
  t.after(() => archive.close());
  const sets = createProjectRepositories({ memory: { archive }, config: { get: () => ({ agentLoop: { roots: [cwd] } }) } });
  await assert.rejects(sets.read(alias), { status: 403 });
});
