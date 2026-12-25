// @ts-check
// What can stand in the way between a chat's project and a clone of it (app/project-clone.js), on the way there and home:
// a name both machines have for a thing of their own, what git ignores, a folder worked in or gone since.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs, { existsSync, readFileSync, symlinkSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join, sep } from "node:path";
import { real } from "../src/adapters/git/move-repo.js";
import { removeTreeSync } from "../src/files/remove-tree.js";
import { beside, commit, git, nextId, put, standing, startCloned, textOf } from "./helpers/clones.js";
import { moveOver } from "./helpers/two-machines.js";

describe("what stands in the way between a project and a clone of it", () => {
  /** @type {Awaited<ReturnType<typeof startCloned>>} */
  let they;
  before(async () => void (they = await startCloned("chat-clone-edges")));
  after(() => they?.stop());

  const branches = (/** @type {string} */ f) => git(f, "for-each-ref", "--format=%(refname:short)", "refs/heads", "refs/tags").split("\n");
  const on = (/** @type {string} */ f) => git(f, "branch", "--show-current");
  /** What a chat's agent hears of its move, on the machine it is on. @param {typeof they.two.here} m @param {string} id */
  const told = async (m, id) => {
    they.asked.length = 0;
    assert.equal(await they.says(m, id, "where are you?"), 200);
    return JSON.stringify(they.asked.at(-1).messages);
  };

  test("a branch and a tag of one name on both, each of its own: neither is written over, there or here, however often the chat goes", async () => {
    const w = await they.both();
    const own = git(w.here, "commit-tree", "HEAD^{tree}", "-m", "an arena of here");
    git(w.here, "branch", "arena", own);
    git(w.here, "tag", "v1", own);
    git(w.here, "tag", "v0", "HEAD~1"); // and one of the chat's history, which a tag of there is on ahead of
    const old = git(w.here, "rev-parse", "v0");
    git(w.there, "checkout", "-qb", "arena");
    commit(w.there, { "arena.txt": "of there\n" }, "an arena of there");
    git(w.there, "checkout", "-q", "main");
    await they.moved(they.two, w.id);
    git(w.there, "stash", "-qu");
    git(w.there, "checkout", "-q", "arena");
    const sand = commit(w.there, { "arena.txt": "sand\n" }, "sand");
    git(w.there, "tag", "v1");
    git(w.there, "tag", "v0");
    git(w.there, "branch", "never");
    await they.moved(they.home, w.id);
    const [as] = branches(w.here).filter((b) => b.startsWith("arena-from-"));
    assert.deepEqual([git(w.here, "rev-parse", "arena", "v1", "v0", as), on(w.here), textOf(w.here, "arena.txt")], [`${own}\n${own}\n${old}\n${sand}`, as, "sand\n"]);
    assert.deepEqual(branches(w.here).map((b) => b.replace(/-from-.*/, "-from")), ["arena", "arena-from", "main", "v0", "v0-from", "v1", "v1-from"]);
    const words = await told(they.two.here, w.id);
    assert.match(words, /arena is another one here and stays as it is/);
    assert.match(words, /a branch made on .* since that the chat was never on stays there: never\./);

    const tide = commit(w.here, { "tide.txt": "a tide\n" }, "tide");
    await they.moved(they.two, w.id);
    assert.deepEqual([on(w.there), git(w.there, "rev-parse", "arena"), branches(w.there)], ["arena", tide, ["arena", "main", "never", "v0", "v1"]]);
    const high = commit(w.there, { "tide.txt": "a high tide\n" }, "high");
    await they.moved(they.home, w.id);
    assert.deepEqual([on(w.here), git(w.here, "rev-parse", as, "arena"), branches(w.here).length], [as, `${high}\n${own}`, 7]);
  });

  test("the clone's own branch taken up there is no newer one of the chat's here", async () => {
    const w = await they.both();
    // The chat goes on on a new branch there; the clone's main is the person's, and goes its own way.
    await they.moved(they.two, w.id, { branch: "work/claw" });
    commit(w.there, { "src/claw.txt": "a claw of its own\n" }, "claw");
    git(w.there, "checkout", "-q", "-f", "main");
    const theirs = commit(w.there, { "theirs.txt": "theirs\n" }, "theirs");
    const main = git(w.here, "rev-parse", "main");
    await they.moved(they.home, w.id);
    assert.deepEqual([git(w.here, "rev-parse", "main"), git(w.here, "rev-parse", on(w.here)), on(w.here).startsWith("main-from-")], [main, theirs, true]);
  });

  test("of what git ignores the clone's own stays there and this one's here; what came with the chat comes home with it", async () => {
    const w = await they.both();
    put(w.there, { ".env": "KEY=theirs\n", "dist/theirs.exe": "built there" });
    const take = ["project/.env", "project/dist"];
    await they.moved(they.two, w.id, { take });
    assert.deepEqual([textOf(w.there, ".env"), existsSync(join(w.there, "dist/game.exe"))], ["KEY=theirs\n", false]);
    assert.match(await told(they.two.there, w.id), /These were there already and stay as they were, not as this chat had them: (?:\.env, dist|dist, \.env)\./);
    put(w.there, { ".env": "KEY=theirs, changed\n", "dist/later.exe": "built later", "arena.txt": "sand\n" });
    await they.moved(they.home, w.id);
    assert.deepEqual([textOf(w.here, ".env"), textOf(w.here, "arena.txt"), ["theirs", "later", "game"].map((n) => existsSync(join(w.here, `dist/${n}.exe`)))], ["KEY=1\n", "sand\n", [false, false, true]]);

    const v = await they.both();
    await they.moved(they.two, v.id, { take });
    assert.deepEqual([textOf(v.there, ".env"), textOf(v.there, "dist/game.exe")], ["KEY=1\n", "built"]);
    put(v.there, { ".env": "KEY=2\n", "dist/later.exe": "built later", "new.log": "x" });
    await they.moved(they.home, v.id);
    assert.deepEqual([textOf(v.here, ".env"), textOf(v.here, "dist/later.exe")], ["KEY=2\n", "built later"]);
    put(v.here, { ".env": "KEY=3\n" });
    await they.moved(they.two, v.id);
    assert.equal(textOf(v.there, ".env"), "KEY=3\n");
  });

  test("a folder of the clone that is a drive of its own takes what git does not track, one file after another", async (t) => {
    const w = await they.both();
    const real_ = { rename: fs.promises.rename, renameSync: fs.renameSync };
    const there = real(w.there) + sep;
    const crosses = (/** @type {any} */ from, /** @type {any} */ to) => String(to).includes(`${there}src${sep}far`) && !String(from).includes(there);
    let crossed = 0;
    const no = () => (crossed++, Object.assign(new Error("another drive"), { code: "EXDEV" }));
    fs.promises.rename = async (from, to) => (crosses(from, to) ? Promise.reject(no()) : real_.rename(from, to));
    fs.renameSync = (from, to) => { if (crosses(from, to)) throw no(); real_.renameSync(from, to); };
    syncBuiltinESMExports();
    t.after(() => (Object.assign(fs.promises, { rename: real_.rename }), Object.assign(fs, { renameSync: real_.renameSync }), syncBuiltinESMExports()));
    put(w.here, { "src/far/sand.txt": "sand\n", "src/far/deep/fish.txt": "a fish\n" });
    await they.moved(they.two, w.id);
    assert.ok(crossed, "nothing crossed");
    assert.deepEqual([standing(w.there), textOf(w.there, "src/far/sand.txt"), textOf(w.there, "src/far/deep/fish.txt")], [standing(w.here), "sand\n", "a fish\n"]);
  });

  test("the clone's own folder worked in since the chat left it: next time the chat stands beside it", async () => {
    const w = await they.both();
    await they.moved(they.two, w.id);
    commit(w.there, { "src/claw.txt": "a bigger claw\n" }, "bigger");
    await they.moved(they.home, w.id);
    put(w.there, { "notes.txt": "the person's, since\n" });
    const was = standing(w.there);
    const { done } = await they.moved(they.two, w.id, {}, { sheet: (s) => assert.deepEqual([s.back, s.clone.way, s.clone.no.in], [null, "beside", "it has changes of its own that are not committed"]) });
    assert.deepEqual([standing(done.sheet.there.folder), standing(w.there)], [standing(w.here), was]);
    const claw = commit(done.sheet.there.folder, { "src/claw.txt": "the biggest claw\n" }, "biggest");
    await they.moved(they.home, w.id);
    assert.deepEqual([git(w.here, "rev-parse", "main"), on(w.here), standing(w.there)], [claw, "main", was]);
  });

  test("the chat's worktree there taken away since: it gets another", async () => {
    const w = await they.both();
    put(w.there, { "notes.txt": "the person's\n" });
    const { done } = await they.moved(they.two, w.id);
    await they.moved(they.home, w.id);
    git(w.there, "worktree", "remove", "--force", done.sheet.there.folder);
    const { done: again } = await they.moved(they.two, w.id, {}, { sheet: (s) => assert.deepEqual([s.back, s.clone.way], [null, "beside"]) });
    assert.deepEqual(standing(again.sheet.there.folder), standing(w.here));
  });

  test("a link git tracks that leads out of the project goes there, and stands in no way home", async (t) => {
    const w = await they.both();
    try {
      symlinkSync("../../elsewhere/shared.txt", join(w.here, "shared.txt"), "file");
    } catch {
      return t.skip("this account makes no links");
    }
    git(w.here, "config", "core.symlinks", "true");
    git(w.there, "config", "core.symlinks", "true");
    git(w.here, "add", "shared.txt");
    git(w.here, "commit", "-qm", "a link", "--", "shared.txt");
    await they.moved(they.two, w.id);
    put(w.there, { "notes.txt": "of the chat\n" });
    await they.moved(they.home, w.id);
    assert.deepEqual(standing(w.here), standing(w.there));
    assert.deepEqual(beside(w.there), [[], ""]);
  });

  test("a clone git cannot read is none: the project goes as a copy", async () => {
    const w = await they.both();
    put(w.there, { ".git/index": "no index" });
    const seen = await moveOver(they.two, nextId()).look(w.id);
    assert.deepEqual([seen.state, seen.sheet.clone, seen.sheet.blockers], ["asked", null, []]);
    assert.ok(readFileSync(join(w.there, ".git/index"), "utf8"));
  });
});
