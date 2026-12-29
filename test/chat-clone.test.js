// @ts-check
// A chat that goes on on a machine which has its project's repository already (app/project-clone.js), between two
// Filaments of their own: its work goes into that clone by git, or beside it, what git does not track goes along as the
// person says, and what the person has there is as it was.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { real } from "../src/adapters/git/move-repo.js";
import { beside, git, nextId, put, standing, startCloned, textOf } from "./helpers/clones.js";
import { moveOver } from "./helpers/two-machines.js";
import { until } from "./helpers/wait.js";

describe("a chat goes on where its project is already", () => {
  /** @type {Awaited<ReturnType<typeof startCloned>>} */
  let they;
  before(async () => void (they = await startCloned("chat-clone")));
  after(() => they?.stop());

  test("into the clone's own folder, where nothing of the person's is in the way: its branch forward, the work open as here", async () => {
    const w = await they.both();
    const was = standing(w.here);
    const { transfer } = await they.moved(they.two, w.id, { take: ["project/.env"] }, {
      sheet: (s) => {
        assert.deepEqual(s.clone, { folder: real(w.there), branch: "main", way: "in", no: { in: "", beside: "" }, commits: 1 });
        assert.deepEqual([s.there.folder, s.project.copied.files, s.files.ignored.count], [real(w.there), 2, 1]);
      },
    });
    assert.deepEqual(standing(w.there), was);
    assert.deepEqual([git(w.there, "branch", "--show-current"), git(w.there, "rev-parse", "main")], ["main", was[0]]);
    assert.deepEqual([textOf(w.there, "new.txt"), textOf(w.there, ".env"), existsSync(join(w.there, "dist"))], ["of nobody's\n", "KEY=1\n", false]);
    assert.deepEqual(beside(w.there), [[], ""]);
    assert.deepEqual([they.projectOf(they.two.there, w.id), they.metaOf(they.two.there, w.id).cwd], [real(w.there), real(w.there)]);
    they.asked.length = 0;
    assert.deepEqual([await they.says(they.two.there, w.id, "where are you?"), await they.says(they.two.here, w.id, "and here?")], [200, 410]);
    assert.match(JSON.stringify(they.asked), /were put into it, at /);
    assert.deepEqual([they.two.here, they.two.there].map((m) => existsSync(join(m.dataDir, "moves-kept", `${transfer}.sqlite`))), [true, true]);
    assert.deepEqual(standing(w.here), was, "the project here is as it was");
  });

  // (fails before without the folder typed: yes — no clone found, and the whole project copied to "Crab 2" beside it)
  test("a clone Filament there knows nothing of yet, where the project would come to stand: found, its folder typed or not", async () => {
    const { there } = await they.both();
    const here = join(they.dir, "mine", "Crab");
    put(here, { "src/crab.txt": "a crab\n", "pack.cs": "a pack\r\n" });
    utimesSync(join(here, "pack.cs"), 1_700_000_000, 1_700_000_000);
    git(here, "init", "-q", "-b", "main");
    git(here, "config", "core.autocrlf", "true");
    git(here, "add", ".");
    git(here, "commit", "-qm", "first");
    put(here, { ".gitattributes": "pack.cs -text\n" });
    git(here, "add", ".");
    git(here, "commit", "-qm", "its bytes as they are");
    const id = await they.chatIn(they.two.here, here);
    const clone = join(there, "..", "Crab");
    git(they.dir, "clone", "-q", here, clone);
    put(here, { "src/crab.txt": "a changed crab\n" });
    const typed = await moveOver(they.two, nextId()).look(id, { folder: clone });
    assert.deepEqual([typed.sheet.clone?.way, typed.sheet.there.folder], ["in", real(clone)]);
    await they.moved(they.two, id, {}, { sheet: (s) => assert.deepEqual([s.clone?.way, s.clone?.no.in, s.there.folder], ["in", "", real(clone)]) });
    assert.deepEqual([git(clone, "status", "--porcelain"), textOf(clone, "src/crab.txt").trim()], [" M src/crab.txt", "a changed crab"]);
  });

  test("beside the clone, where the person has work of their own in it: a worktree on a branch of its name, the clone as it was", async () => {
    const w = await they.both();
    put(w.there, { "notes.txt": "the person's\n" });
    const clone = [git(w.there, "status", "--porcelain"), git(w.there, "rev-parse", "main")];
    const { done } = await they.moved(they.two, w.id, {}, { sheet: (s) => assert.deepEqual([s.clone.way, s.clone.no], ["beside", { in: "it has changes of its own that are not committed", beside: "" }]) });
    const at = done.sheet.there.folder;
    const branch = git(at, "branch", "--show-current");
    assert.match(branch, /^main-from-[a-z0-9-]+$/);
    assert.equal(at, join(real(join(w.there, "..")), `Game-${branch}`));
    assert.deepEqual(standing(at), standing(w.here));
    assert.deepEqual([git(w.there, "status", "--porcelain"), git(w.there, "rev-parse", "main")], clone);
    assert.deepEqual(beside(w.there), [[`Game-${branch}`], ""]);
    // The clone is the chat's project, and it works beside it.
    assert.deepEqual([they.projectOf(they.two.there, w.id), they.metaOf(they.two.there, w.id).cwd], [real(w.there), at]);
    they.asked.length = 0;
    assert.equal(await they.says(they.two.there, w.id, "where are you?"), 200);
    const told = JSON.stringify(they.asked.at(-1).messages).match(/since your last turn the person continued.{0,1200}/)?.[0] ?? "";
    assert.match(told, new RegExp(`on the branch ${branch}\\. The project's own folder, .* is as the person had it`));
  });

  test("the clone's folder begun to be worked in as it is on its way: beside it all the same, and why", async () => {
    const w = await they.both();
    const { done } = await they.moved(they.two, w.id, {}, { sheet: (s) => assert.equal(s.clone.way, "in"), pressed: () => put(w.there, { "notes.txt": "just now\n" }) });
    const came = /** @type {any} */ ((await they.call(they.two.there, "GET", `/api/sessions/${w.id}/transcript`)).body);
    assert.deepEqual([done.sheet.clone.way, came.cameFrom?.beside, came.cameFrom?.why], ["beside", real(w.there), "it has changes of its own that are not committed"]);
    assert.deepEqual(standing(done.sheet.there.folder), standing(w.here));
    assert.equal(textOf(w.there, "notes.txt"), "just now\n");
  });

  test("on a new branch, in the clone's folder: the branch it was on stays; a name it has already is said", async () => {
    const w = await they.both();
    git(w.there, "branch", "taken");
    const main = git(w.there, "rev-parse", "main");
    const no = await moveOver(they.two, nextId()).look(w.id, { branch: "taken" });
    assert.deepEqual(no.sheet.blockers.map((/** @type {any} */ b) => b.words), ["on Workstation, the project has a branch taken already"]);
    await they.moved(they.two, w.id, { branch: "work/claw" }, { sheet: (s) => assert.deepEqual([s.clone.way, s.branch], ["in", { on: "main", name: "work/claw" }]) });
    assert.deepEqual([git(w.there, "branch", "--show-current"), git(w.there, "rev-parse", "main"), git(w.there, "rev-parse", "work/claw")], ["work/claw", main, git(w.here, "rev-parse", "main")]);
    assert.deepEqual(standing(w.there), standing(w.here));
  });

  test("a chat that works in a worktree gets one there, and the clone stands for the project", async () => {
    const w = await they.both();
    const tree = join(w.here, "..", "Game-arena");
    git(w.here, "worktree", "add", "-q", "-b", "arena", tree);
    they.two.here.app.memory.archive?.mergeMeta(w.id, { cwd: tree });
    put(tree, { "arena.txt": "sand\n", "notes.txt": "of the arena\n" });
    const { done } = await they.moved(they.two, w.id, {}, { sheet: (s) => assert.deepEqual([s.clone.way, s.clone.no.in], ["beside", "the chat works in a worktree"]) });
    const at = done.sheet.there.folder;
    assert.equal(at, join(real(join(w.there, "..")), "Game-arena"));
    assert.deepEqual([git(at, "branch", "--show-current"), standing(at), textOf(at, "arena.txt")], ["arena", standing(tree), "sand\n"]);
    assert.deepEqual([git(w.there, "status", "--porcelain"), git(w.there, "log", "--format=%s")], ["", "first"], "the clone is as it was");

    // A folder the person types is where that worktree goes.
    const v = await they.both();
    const other = join(v.here, "..", "Game-arena");
    git(v.here, "worktree", "add", "-q", "-b", "arena", other);
    they.two.here.app.memory.archive?.mergeMeta(v.id, { cwd: other });
    const to = join(real(join(v.there, "..")), "Arena");
    const { done: went } = await they.moved(they.two, v.id, { folder: to }, { sheet: (s) => assert.deepEqual([s.there.folder, s.clone.folder, s.clone.way], [to, real(v.there), "beside"]) });
    assert.deepEqual([went.sheet.there.folder, git(to, "branch", "--show-current"), they.metaOf(they.two.there, v.id).cwd, they.projectOf(they.two.there, v.id)], [to, "arena", to, real(v.there)]);
  });

  test("a copy of its own, where the person says so; a move taken back leaves nothing in the clone", async () => {
    const w = await they.both();
    const move = moveOver(they.two, nextId());
    const seen = await move.look(w.id, { way: "beside" });
    assert.deepEqual([seen.sheet.clone.way, seen.sheet.there.folder], ["beside", join(real(join(w.there, "..")), "Game-" + `main-from-${seen.sheet.there.folder.split("main-from-")[1]}`)]);
    await move.go(seen.print);
    await they.call(they.two.here, "POST", `/api/moves/${move.transfer}/cancel`, {});
    await until(() => ![they.two.here, they.two.there].some((m) => existsSync(join(m.dataDir, "moves", move.transfer))), "what was kept of the move gone");
    assert.deepEqual([beside(w.there), git(w.there, "worktree", "list").split("\n").length, git(w.there, "status", "--porcelain")], [[[], ""], 1, ""]);
    const { done } = await they.moved(they.two, w.id, { way: "copy", folder: join(they.dir, "copy") }, { sheet: (s) => assert.equal(s.clone.way, "copy") });
    assert.ok(existsSync(join(done.sheet.there.folder, ".git", "HEAD")), "a repository of its own");
    assert.deepEqual(standing(done.sheet.there.folder), standing(w.here));
    assert.deepEqual(beside(w.there), [[], ""]);
  });
});
