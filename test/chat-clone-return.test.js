// @ts-check
// A chat that went on in a clone of its project (app/project-clone.js), home again: the two repositories have the chat's
// branches in common alone, each by the name it has on that machine, however often it goes back and forth.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { real } from "../src/adapters/git/move-repo.js";
import { beside, commit, git, nextId, put, standing, startCloned, textOf } from "./helpers/clones.js";
import { until } from "./helpers/wait.js";

describe("a chat comes home from a clone of its project", () => {
  /** @type {Awaited<ReturnType<typeof startCloned>>} */
  let they;
  before(async () => void (they = await startCloned("chat-clone-return")));
  after(() => they?.stop());

  const branches = (/** @type {string} */ f) => git(f, "for-each-ref", "--format=%(refname:short)", "refs/heads", "refs/tags", "refs/remotes").split("\n").filter((b) => !b.startsWith("origin"));
  /** What the person has in the clone that is no chat's. */
  const own = (/** @type {string} */ there) => {
    git(there, "branch", "theirs");
    git(there, "tag", "their-tag");
    git(there, "remote", "add", "work", "https://example.invalid/their.git");
    git(there, "config", "user.nickname", "theirs");
  };

  test("from the clone's own folder: its work and the branches it was on come, the person's own do not; and there and back again", async () => {
    const w = await they.both();
    own(w.there);
    await they.moved(they.two, w.id);
    const main = commit(w.there, { "src/claw.txt": "a bigger claw\n" }, "bigger");
    git(w.there, "checkout", "-qb", "work/arena");
    const arena = commit(w.there, { "arena.txt": "sand\n" }, "arena");
    git(w.there, "tag", "arena-1");
    put(w.there, { "notes.txt": "not committed\n" });
    await they.moved(they.home, w.id, {}, { sheet: (s) => assert.deepEqual([s.back.folder, s.back.repositories, s.back.turns, s.clone], [w.here, 1, { from: "main", to: "work/arena" }, null]) });
    assert.deepEqual(standing(w.here), standing(w.there));
    assert.deepEqual([branches(w.here), git(w.here, "remote"), git(w.here, "rev-parse", "main", "work/arena")], [["main", "work/arena", "arena-1"], "", `${main}\n${arena}`]);
    assert.throws(() => git(w.here, "config", "user.nickname"));
    assert.deepEqual([they.projectOf(they.two.here, w.id), await they.says(they.two.here, w.id, "home again")], [w.here, 200]);

    // What the person makes here of their own stays here as well.
    git(w.here, "branch", "mine");
    git(w.here, "stash", "push", "-qm", "of mine");
    const tide = commit(w.here, { "tide.txt": "a tide\n" }, "tide");
    const theirs = git(w.there, "rev-parse", "theirs", "their-tag");
    await they.moved(they.two, w.id, {}, { sheet: (s) => assert.equal(s.back.folder, real(w.there)) });
    assert.deepEqual([standing(w.there), git(w.there, "rev-parse", "HEAD")], [standing(w.here), tide]);
    assert.deepEqual([branches(w.there), git(w.there, "rev-parse", "theirs", "their-tag"), git(w.there, "stash", "list")], [["main", "theirs", "work/arena", "arena-1", "their-tag"], theirs, ""]);
    commit(w.there, { "tide.txt": "a high tide\n" }, "high");
    await they.moved(they.home, w.id);
    assert.deepEqual(standing(w.here), standing(w.there));
    assert.deepEqual(branches(w.here), ["main", "mine", "work/arena", "arena-1"]);
    assert.deepEqual(beside(w.there), [[], ""]);
  });

  test("from a worktree beside the clone: its branch comes by the name it has here, and goes by the one it has there", async () => {
    const w = await they.both();
    own(w.there);
    put(w.there, { "notes.txt": "the person's\n" });
    const { done } = await they.moved(they.two, w.id);
    const at = done.sheet.there.folder;
    const branch = git(at, "branch", "--show-current");
    const clone = () => [git(w.there, "status", "--porcelain"), git(w.there, "branch", "--show-current"), git(w.there, "rev-parse", "main", "theirs")];
    const was = clone();
    commit(at, { "src/claw.txt": "a bigger claw\n" }, "bigger");
    put(at, { "notes.txt": "not committed\n" });
    await they.moved(they.home, w.id, {}, { sheet: (s) => assert.deepEqual([s.back.folder, s.back.turns ?? null], [w.here, null]) });
    assert.deepEqual([standing(w.here), branches(w.here), git(w.here, "branch", "--show-current")], [standing(at), ["main"], "main"]);
    assert.deepEqual([they.projectOf(they.two.here, w.id), clone()], [w.here, was]);

    const tide = commit(w.here, { "tide.txt": "a tide\n" }, "tide");
    await they.moved(they.two, w.id, {}, { sheet: (s) => assert.deepEqual([s.back.folder, s.back.turns ?? null], [at, null]) });
    assert.deepEqual([standing(at), git(at, "rev-parse", branch), git(at, "branch", "--show-current")], [standing(w.here), tide, branch]);
    assert.deepEqual([clone(), they.projectOf(they.two.there, w.id), they.metaOf(they.two.there, w.id).cwd], [was, real(w.there), at]);
    commit(at, { "tide.txt": "a high tide\n" }, "high");
    await they.moved(they.home, w.id);
    assert.deepEqual([standing(w.here), branches(w.here), clone()], [standing(at), ["main"], was]);
  });

  test("a chat that works in a worktree here, and one that went on on a new branch", async () => {
    const w = await they.both();
    const tree = join(w.here, "..", "Game-arena");
    git(w.here, "worktree", "add", "-q", "-b", "arena", tree);
    they.two.here.app.memory.archive?.mergeMeta(w.id, { cwd: tree });
    const project = standing(w.here);
    const { done } = await they.moved(they.two, w.id);
    const at = done.sheet.there.folder;
    commit(at, { "arena.txt": "sand\n" }, "arena");
    await they.moved(they.home, w.id, {}, { sheet: (s) => assert.deepEqual([s.back.folder, s.back.repositories], [w.here, 1]) });
    assert.deepEqual([standing(tree), standing(w.here), branches(w.here)], [standing(at), project, ["arena", "main"]]);
    assert.deepEqual([they.projectOf(they.two.here, w.id), they.metaOf(they.two.here, w.id).cwd], [w.here, tree]);

    const v = await they.both();
    await they.moved(they.two, v.id, { branch: "work/claw" });
    const tip = commit(v.there, { "src/claw.txt": "a claw of its own\n" }, "claw");
    const main = git(v.here, "rev-parse", "main");
    await they.moved(they.home, v.id, {}, { sheet: (s) => assert.deepEqual(s.back.turns, { from: "main", to: "work/claw" }) });
    assert.deepEqual([git(v.here, "branch", "--show-current"), git(v.here, "rev-parse", "HEAD", "main"), branches(v.here)], ["work/claw", `${tip}\n${main}`, ["main", "work/claw"]]);
  });

  test("Bring back changes takes what the chat did beside the clone, and nothing of the clone's own folder", async () => {
    const w = await they.both();
    put(w.there, { "notes.txt": "the person's\n" });
    const { transfer, done } = await they.moved(they.two, w.id);
    commit(done.sheet.there.folder, { "src/claw.txt": "a bigger claw\n", "arena.txt": "sand\n" }, "bigger");
    const { now, press } = await they.brought(transfer);
    assert.deepEqual([now.state, now.error, now.sheet.plan.plain, now.sheet.plan.open, now.sheet.folders], ["asked", null, { changed: 1, new: 1 }, {}, [w.here]]);
    await press();
    assert.deepEqual([textOf(w.here, "src/claw.txt"), textOf(w.here, "arena.txt"), textOf(w.here, "notes.txt"), existsSync(join(w.here, "..", "Game-arena"))], ["a bigger claw\n", "sand\n", "notes\n", false]);
  });
});
