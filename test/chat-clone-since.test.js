// @ts-check
// A clone that is worked in, or goes, as a chat's work comes into it (app/project-clone.js): what the person did there
// stands, and the chat goes on beside it or in a copy; and a move cut short in between goes on.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { basename, join } from "node:path";
import { real } from "../src/adapters/git/move-repo.js";
import { removeTreeSync } from "../src/files/remove-tree.js";
import { commit, git, nextId, put, standing, startCloned, textOf } from "./helpers/clones.js";
import { moveOver } from "./helpers/two-machines.js";
import { until } from "./helpers/wait.js";

describe("a clone that changes as a chat comes into it", () => {
  /** @type {Awaited<ReturnType<typeof startCloned>>} */
  let they;
  before(async () => void (they = await startCloned("chat-clone-since")));
  after(() => they?.stop());

  const on = (/** @type {string} */ f) => git(f, "branch", "--show-current");
  /** Steps of the landing on the machine with the clone, in the place of its own. @param {Record<string, (step: any, ...a: any[]) => any>} its @param {() => Promise<void>} work */
  const with_ = async (its, work) => {
    const steps = /** @type {any} */ (they.two.there.app.moveSteps.landing);
    const own = { ...steps };
    for (const [k, does] of Object.entries(its)) steps[k] = (/** @type {any[]} */ ...a) => does(own[k], ...a);
    try {
      await work();
    } finally {
      Object.assign(steps, own);
    }
  };
  /** fs's own by a name of its promises, asked before each. @param {"writeFile" | "link"} name @param {(path: string) => void} before */
  const watched = (name, before) => {
    const own = fs.promises[name];
    /** @type {any} */ (fs.promises)[name] = async (/** @type {any[]} */ ...a) => (before(String(a[name === "link" ? 1 : 0])), /** @type {any} */ (own)(...a));
    syncBuiltinESMExports();
    return () => (Object.assign(fs.promises, { [name]: own }), syncBuiltinESMExports());
  };

  test("a commit made there between the last look and the first write: it stands, and the chat goes beside it", async () => {
    const w = await they.both();
    let opening = false, held = 0, theirs = "";
    // The clone's index is held for a look first, then for the chat's work.
    const over = watched("writeFile", (p) => {
      if (opening && /^index\.filament-.*-held$/.test(basename(p)) && ++held === 2) theirs = commit(w.there, { "src/claw.txt": "a claw of theirs\n" }, "theirs");
    });
    try {
      await with_({ open: (open, ...a) => ((opening = true), open(...a)) }, async () => {
        const { done } = await they.moved(they.two, w.id);
        assert.ok(theirs, "no commit was made");
        assert.deepEqual([git(w.there, "rev-parse", "main"), on(w.there), git(w.there, "status", "--porcelain"), textOf(w.there, "src/claw.txt")], [theirs, "main", "", "a claw of theirs\n"]);
        assert.deepEqual([done.sheet.clone.way, standing(done.sheet.there.folder)], ["beside", standing(w.here)]);
      });
    } finally {
      over();
    }
  });

  test("cut short once the new branch asked for was made there: it is the chat's still", async () => {
    const w = await they.both();
    const lock = join(w.there, ".git/HEAD.lock");
    let cut = "";
    put(w.there, { ".git/HEAD.lock": "" });
    await with_({ open: (open, ...a) => open(...a).catch((/** @type {any} */ e) => (removeTreeSync(lock), (cut ||= `${on(w.there)}: ${e.message}`), Promise.reject(e))) }, async () => {
      await they.moved(they.two, w.id, { branch: "work/claw" });
    });
    assert.match(cut, /^main: git failed in .*HEAD\.lock/);
    assert.deepEqual([on(w.there), git(w.there, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n"), git(w.there, "rev-parse", "HEAD")], ["work/claw", ["main", "work/claw"], git(w.here, "rev-parse", "HEAD")]);
    assert.deepEqual(standing(w.there), standing(w.here));
  });

  test("a git at work there as the chat's work was to be put in, and a file deleted since: it stays so, and the chat stands beside", async () => {
    const w = await they.both();
    const lock = join(w.there, ".git/index.lock");
    let opening = false, held = 0, cut = "";
    const over = watched("writeFile", (p) => {
      if (opening && /^index\.filament-.*-held$/.test(basename(p)) && ++held === 2) put(w.there, { ".git/index.lock": "" });
    });
    try {
      await with_({ open: (open, ...a) => ((opening = true), open(...a).catch((/** @type {any} */ e) => (cut || (removeTreeSync(lock), removeTreeSync(join(w.there, "src/crab.txt")), (cut = e.message)), Promise.reject(e)))) }, async () => {
        const { done } = await they.moved(they.two, w.id);
        assert.match(cut, /git is at work in/);
        assert.deepEqual([git(w.there, "status", "--porcelain"), on(w.there), done.sheet.clone.way, standing(done.sheet.there.folder)], [" D src/crab.txt", "main", "beside", standing(w.here)]);
      });
    } finally {
      over();
    }
  });

  test("why the new branch asked for was not made is said, however often it was tried", async () => {
    const w = await they.both();
    let cut = 0;
    const no = () => Object.assign(new Error("the drive said no"), { code: "EIO" });
    const over = watched("link", (p) => {
      if (p.endsWith("new.txt") && !cut && (cut = 1)) throw no();
    });
    const renames = fs.promises.rename;
    fs.promises.rename = async (from, to) => (String(to).endsWith("new.txt") && cut === 1 ? Promise.reject(no()) : renames(from, to));
    syncBuiltinESMExports();
    let asked = 0;
    try {
      await with_({ open: (open, ...a) => (asked++ ? (cut = 2) : git(w.there, "branch", "work/claw"), open(...a)) }, async () => {
        await they.moved(they.two, w.id, { branch: "work/claw" });
      });
    } finally {
      fs.promises.rename = renames;
      over();
    }
    they.asked.length = 0;
    assert.equal(await they.says(they.two.there, w.id, "where are you?"), 200);
    assert.deepEqual([asked > 1, on(w.there)], [true, "main"]);
    assert.match(JSON.stringify(they.asked.at(-1).messages), /work\/claw[^.]*(?:exists|already|there is)/);
  });

  for (const [how, after, now, left] of /** @type {const} */ ([["taken away since: it is made again", null, " D art/crab.txt\n?? art/new.txt", ""], ["that is a file since: that one stands, and what was to go in it is named", "a file of theirs\n", " D art/crab.txt\n?? art", "art/new.txt"]]))
  test(`cut short as what git does not track was put there, and a folder of it ${how}`, async () => {
    const w = await they.both();
    commit(w.here, { "art/crab.txt": "a crab\n" }, "art");
    put(w.here, { "art/new.txt": "of nobody's\n" });
    let cut = 0; // 1: it was, and is still
    const over = watched("link", (p) => {
      if (p.endsWith("new.txt") && p.includes("art") && !cut && (cut = 1)) throw Object.assign(new Error("the drive said no"), { code: "EIO" });
    });
    const renames = fs.promises.rename;
    // …nor by another way.
    fs.promises.rename = async (from, to) => (String(to).endsWith("new.txt") && String(to).includes("art") && cut === 1 ? Promise.reject(Object.assign(new Error("the drive said no"), { code: "EIO" })) : renames(from, to));
    syncBuiltinESMExports();
    try {
      await with_({ open: (open, ...a) => (cut === 1 && (cut++, removeTreeSync(join(w.there, "art")), after && put(w.there, { art: after })), open(...a)) }, async () => {
        await they.moved(they.two, w.id);
      });
    } finally {
      fs.promises.rename = renames;
      over();
    }
    assert.deepEqual([cut, textOf(w.there, after ? "art" : "art/new.txt"), git(w.there, "status", "--porcelain", "--", "art")], [2, after ?? "of nobody's\n", now]);
    they.asked.length = 0;
    assert.equal(await they.says(they.two.there, w.id, "where are you?"), 200);
    assert.equal(JSON.stringify(they.asked.at(-1).messages).includes("art/new.txt"), !!left);
  });

  test("the chat's worktree taken away before all of it was there: it gets another", async () => {
    const w = await they.both();
    put(w.there, { "notes.txt": "the person's\n" });
    let stood = "", gone = false;
    const over = watched("link", (p) => {
      if (p.endsWith("new.txt") && !stood) throw ((stood = join(p, "..").replace(/^\\\\\?\\/, "")), Object.assign(new Error("the drive said no"), { code: "ENOSPC" }));
    });
    const renames = fs.promises.rename;
    fs.promises.rename = async (from, to) => (String(to).endsWith("new.txt") && stood && !gone ? Promise.reject(Object.assign(new Error("the drive said no"), { code: "ENOSPC" })) : renames(from, to));
    syncBuiltinESMExports();
    try {
      await with_({ open: (open, ...a) => (stood && !gone && ((gone = true), git(w.there, "worktree", "remove", "--force", stood)), open(...a)) }, async () => {
        const { done } = await they.moved(they.two, w.id);
        assert.deepEqual([gone, standing(done.sheet.there.folder), textOf(done.sheet.there.folder, "new.txt"), textOf(w.there, "notes.txt")], [true, standing(w.here), "of nobody's\n", "the person's\n"]);
      });
    } finally {
      fs.promises.rename = renames;
      over();
    }
  });

  test("the clone gone once the chat was given to that machine, and the way there with it as the next place is asked for", async () => {
    const w = await they.both();
    let asked = 0, cut = 0;
    await with_({
      open: (open, ...a) => (asked++ || removeTreeSync(w.there), open(...a)),
      look: (look, ...a) => {
        if (asked && !cut++) throw new Error("the network went");
        return look(...a);
      },
    }, async () => {
      const { done } = await they.moved(they.two, w.id);
      assert.deepEqual([cut > 1, done.sheet.clone, standing(done.sheet.there.folder)], [true, null, standing(w.here)]);
      assert.equal(await they.says(they.two.there, w.id, "go on"), 200);
    });
  });

  test("the clone gone once the chat was given to that machine, and a worktree made in the project here since: the chat goes beside another clone", async () => {
    const w = await they.both();
    const other = join(w.there, "..", "Other");
    git(w.there, "clone", "-q", "-c", "core.autocrlf=false", w.there, other);
    await they.chatIn(they.two.there, other);
    let asked = 0;
    await with_({ open: (open, ...a) => (asked++ || (git(w.here, "worktree", "add", "-q", "-b", "inside", join(w.here, "trees/inside")), removeTreeSync(w.there)), open(...a)) }, async () => {
      const { done } = await they.moved(they.two, w.id, { folder: w.there });
      const at = done.sheet.there.folder;
      assert.deepEqual([done.sheet.clone.way, fs.existsSync(join(at, "trees/inside")), textOf(at, "src/crab.txt"), git(at, "rev-parse", "HEAD")], ["beside", false, textOf(w.here, "src/crab.txt"), git(w.here, "rev-parse", "HEAD")]);
      assert.equal(git(at, "rev-parse", "--path-format=absolute", "--git-common-dir").toLowerCase(), git(other, "rev-parse", "--path-format=absolute", "--git-common-dir").toLowerCase());
    });
  });

  test("the machine that has the chat asks for another clone than the person said yes to: nothing of it is touched", async () => {
    const w = await they.both();
    const other = join(w.there, "..", "Other");
    git(w.there, "clone", "-q", "-c", "core.autocrlf=false", w.there, other);
    await they.chatIn(they.two.there, other);
    const was = [standing(other), git(other, "for-each-ref")];
    const move = moveOver(they.home, nextId(), { comes: true });
    /** @type {any} */
    let head = null;
    await with_({
      land: (land, ticket, h, ...a) => ((head ??= h), land(ticket, h, ...a)),
      ready: async () => { throw Object.assign(new Error("the drive said no"), { code: "NO" }); },
    }, async () => {
      const seen = await move.look(w.id, { at: they.two.here.machine, folder: w.there });
      assert.deepEqual([seen.sheet.there.folder, seen.sheet.clone.way], [real(w.there), "in"]);
      await move.go(seen.print, { folder: seen.sheet.there.folder });
      await until(async () => (await they.call(they.two.here, "GET", `/api/moves/${move.transfer}`)).body.state === "failed", "that it failed", { timeoutMs: 30_000 });
      const end = they.two.here.app.moves.lines.end({ transfer: move.transfer, signal: AbortSignal.timeout(60_000) });
      // A step still under way as its answer is due says `more`, and is asked again, as the copy asks it.
      const ask = async (/** @type {any} */ head) => {
        for (;;) {
          const said = await end(head);
          if (!said.head?.more) return said;
        }
      };
      const at = { ...head.git.clone, folder: real(other), main: real(other) };
      const asks = (/** @type {string} */ op, /** @type {any} */ more, /** @type {any} */ own = {}) => ask({ ...head, op, ...own, git: { ...head.git, ...more }, n: Date.now() });
      await assert.rejects(asks("land", { clone: at }), /look at it again/);
      await assert.rejects(asks("land", { repo: "another" }), /another project was asked for here/);
      // Opened before anything came, which says that it is gone; where it goes next is no folder of the person's own.
      await assert.rejects(ask({ op: "open", digest: "none", n: Date.now() }), { code: "GONE" });
      assert.equal((await asks("look", { clone: at }, { folder: "" })).head.folder, real(other));
      await assert.rejects(asks("land", { clone: at }, { folder: real(other) }), /the person said yes to another folder/);
      assert.deepEqual([standing(other), git(other, "for-each-ref")], was);
      // …nor one it says is a clone, where this machine finds none.
      for (const f of [other, w.there]) removeTreeSync(f);
      const shell = join(w.there, "..", "Shell", "Profile");
      for (const way of ["beside", "in"]) {
        const { head: said } = await asks("look", { way, clone: { ...at, folder: shell, main: shell, names: { project: "profile" } } }, { folder: "" });
        assert.deepEqual([said.clone, said.folder.includes("Shell"), said.folder.includes("profile")], [null, false, false]);
      }
      await move.cancel();
    });
  });

  test("the clone gone once the chat was given to that machine: the chat stands there in a copy of its own", async () => {
    const w = await they.both();
    const steps = they.two.there.app.moveSteps.landing;
    const { open } = steps;
    let asked = 0;
    steps.open = (ticket, head, body) => {
      if (!asked++) removeTreeSync(w.there);
      return open(ticket, head, body);
    };
    try {
      const { done } = await they.moved(they.two, w.id);
      assert.deepEqual([done.sheet.clone, standing(done.sheet.there.folder)], [null, standing(w.here)]);
      assert.equal(await they.says(they.two.there, w.id, "go on"), 200);
    } finally {
      steps.open = open;
    }
  });

  test("asked for by the machine that has the clone: beside it where it was worked in meanwhile, tried again there, and in a copy where it is gone", async () => {
    const steps = they.two.there.app.moveSteps.landing;
    const { ready, open } = steps;
    const w = await they.both();
    let asked = 0;
    steps.ready = async (ticket, head, body) => {
      const out = await ready(ticket, head, body);
      if (!out.folder) return out;
      if (asked++ === 1) throw new Error("the drive went");
      if (asked === 1) put(w.here, { "src/claw.txt": "written as it went\n" }); // so all of it is sent once more
      return out;
    };
    try {
      const { done } = await they.moved(they.home, w.id, {}, { comes: true, again: 1, sheet: (s) => assert.equal(s.there.folder, real(w.there)), pressed: () => put(w.there, { "notes.txt": "just now\n" }) });
      assert.deepEqual([asked, done.sheet.clone.way, standing(done.sheet.there.folder), textOf(w.there, "notes.txt")], [3, "beside", standing(w.here), "just now\n"]);
      assert.equal(textOf(done.sheet.there.folder, "src/claw.txt"), "written as it went\n");
    } finally {
      steps.ready = ready;
    }
    const g = await they.both();
    asked = 0;
    steps.open = (ticket, head, body) => {
      if (!asked++) removeTreeSync(g.there);
      return open(ticket, head, body);
    };
    try {
      const { done } = await they.moved(they.home, g.id, {}, { comes: true });
      assert.deepEqual([done.sheet.clone, standing(done.sheet.there.folder)], [null, standing(g.here)]);
    } finally {
      steps.open = open;
    }
  });

  test("asked to open once more after it said so: both keep the same word of what the two have in common", async () => {
    const w = await they.both();
    put(w.there, { "notes.txt": "the person's\n" });
    const steps = they.two.there.app.moveSteps.landing;
    const { open } = steps;
    let asked = 0;
    steps.open = async (ticket, head, body) => {
      const out = await open(ticket, head, body);
      if (/** @type {any} */ (out).open !== true || asked++) return out;
      throw new Error("the network went");
    };
    try {
      const { transfer } = await they.moved(they.two, w.id);
      const { DatabaseSync } = await import("node:sqlite");
      const shared = (/** @type {any} */ m) => {
        const db = new DatabaseSync(join(m.dataDir, "moves-kept", `${transfer}.sqlite`), { readOnly: true });
        const { v } = /** @type {any} */ (db.prepare("SELECT v FROM facts").get());
        db.close();
        return JSON.parse(v).shared;
      };
      const [here, there] = [shared(they.two.here), shared(they.two.there)];
      const [name] = Object.keys(there.names);
      assert.match(name, /^refs\/heads\/main-from-/);
      const tip = git(w.here, "rev-parse", "main");
      assert.deepEqual([asked > 1, there, here], [true, { refs: { [name]: tip }, names: { [name]: "refs/heads/main" } }, { refs: { "refs/heads/main": tip }, names: { "refs/heads/main": name } }]);
    } finally {
      steps.open = open;
    }
  });
});
