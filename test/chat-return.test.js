// @ts-check
// A chat that went on on another machine goes back (app/project-return.js), between two Filaments of their own: to the
// project it left, which gets what changed there alone, joined to what changed here meanwhile. The chat is one machine's
// at any moment, as on the way out; nothing of the person's own is lost; and it may go again, as often as they like.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { branchFor, branchOff, commitsSince, differs, gitThere, goingWith, putRight, stateOf } from "../src/adapters/git/move-repo.js";
import { byGit, commitsNamed, hasOf, lfsNamed, packWork, standsAs } from "../src/adapters/git/by-git.js";
import { gitOf, isIn, packGit } from "../src/adapters/git/repo-back.js";
import { repoKeyOf } from "../src/app/agent/remote-agents.js";
import { createReturns } from "../src/app/project-return.js";
import { moveNote } from "../src/core/move-note.js";
import { removeFileSync, removeTreeSync } from "../src/files/remove-tree.js";
import { keepList, keptFile } from "../src/services/move/kept-list.js";
import { anthropicReply, fakeUpstream } from "./helpers/app.js";
import { holdFiles } from "./helpers/held-files.js";
import { scratchDir } from "./helpers/scratch.js";
import { moveOver, pairMachines, startTwoMachines } from "./helpers/two-machines.js";
import { until } from "./helpers/wait.js";

const ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
/** @param {string} cwd @param {string[]} args */
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: ENV, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trimEnd();
let ids = 0;
const nextId = () => (++ids).toString(16).padStart(32, "d");
const put = (/** @type {string} */ folder, /** @type {Record<string, string>} */ files) => {
  for (const [p, words] of Object.entries(files)) {
    mkdirSync(join(folder, p, ".."), { recursive: true });
    writeFileSync(join(folder, p), words);
  }
};
const textOf = (/** @type {string[]} */ ...p) => readFileSync(join(...p), "utf8");
const commit = (/** @type {string} */ folder, /** @type {Record<string, string>} */ files, /** @type {string} */ words) => (put(folder, files), git(folder, "add", "."), git(folder, "commit", "-qm", words), git(folder, "rev-parse", "HEAD"));

test("changes brought back by hand meanwhile: the chat's own are not proven, nor put, beside them", async () => {
  const dataDir = scratchDir("returns");
  const a = "a".repeat(32);
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE entries(path TEXT PRIMARY KEY, kind INTEGER, size INTEGER, mtime REAL, mode INTEGER, target TEXT, sha BLOB, brought INTEGER) WITHOUT ROWID");
  keepList(db, { to: keptFile(dataDir, a), facts: /** @type {any} */ ({ roots: { project: dataDir } }) });
  db.close();
  let busy = false;
  let begins = false;
  /** The transfers that something came of. @type {string[]} */
  let came = [];
  const returns = createReturns(/** @type {any} */ ({
    dataDir,
    copiers: { transfers: () => came, folderOf: () => "", call: async () => ((busy ||= begins), { head: { after: null } }) },
    arrivals: { of: (/** @type {string} */ t) => (t === "t" ? { back: { of: a }, roots: [] } : null) },
    owners: { awayOf: () => ({ standing: "given", to: { id: "far" }, transfer: a }) },
    brings: { busy: (/** @type {string} */ of) => of === a && busy },
    git: { takeGit: async () => {}, linesThere: async () => [] },
    machine: () => ({ id: "s", name: "Studio" }),
  }));
  const { signal } = new AbortController();
  const no = { code: "BRINGING", message: /changes are being brought back into the project now/ };
  await returns.prove("t", signal);
  begins = true;
  await assert.rejects(returns.prove("t", signal), no, "begun as it was proven");
  await assert.rejects(returns.prove("t", signal), no);
  await assert.rejects(returns.put("t", { of: a, from: "Studio", windows: false }), no);
  // What this machine is known to have is said once something came, and none of it is taken back from then on.
  assert.deepEqual([returns.brought("c", "far", "").rows, returns.returning(a)], [[], false]);
  came = ["x", "t"];
  assert.deepEqual([returns.returning(a), returns.returning("b".repeat(32))], [true, false]);
  assert.throws(() => returns.brought("c", "far", ""), no);
});

describe("a chat goes back to the machine it came from", () => {
  /** @type {Awaited<ReturnType<typeof startTwoMachines>>} */
  let two;
  /** The way back: the other machine, paired with this one as well. @type {Pick<typeof two, "here" | "there" | "remote" | "ask">} */
  let home;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  let dir = "";

  const configure = (/** @type {any} */ cfg) => {
    cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
    cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
    cfg.memory.autopilot = { enabled: false };
    cfg.memory.capture = { ...cfg.memory.capture, learn: false };
  };
  /** What the model was sent. @type {any[]} */
  const asked = [];
  /** Why git on the other machine makes no new branch. */
  let noBranch = "";
  /** What a machine says a chat's project comes from is Windows. */
  let windows = false;
  before(async () => {
    dir = scratchDir("chat-return");
    up = await fakeUpstream(async (c) => (c.kind === "anthropic" ? (asked.push(c.body), anthropicReply("OK", { model: "m-1" })) : undefined));
    /** @type {typeof goingWith} */
    const going = async (...a) => {
      const g = await goingWith(...a);
      return windows ? { ...g, machine: { ...g.machine, platform: "win32" } } : g;
    };
    const overrides = { handover: { restMs: 50, againMs: [200], git: { goingWith: going, stateOf, differs, branchFor, commitsSince, gitOf, packGit, isIn, repoKeyOf, byGit, commitsNamed, lfsNamed, packWork, standsAs } }, handoverThere: { againMs: [200], git: { gitThere, putRight, stateOf, hasOf, gitOf, branchOff: async (/** @type {[string, string]} */ ...a) => { if (noBranch) throw new Error(noBranch); await branchOff(...a); } } } };
    two = await startTwoMachines({ here: { memory: true, configure, overrides }, there: { memory: true, configure, overrides } });
    home = { here: two.there, there: two.here, ...(await pairMachines(two.there, two.here)) };
  });
  after(async () => {
    await two?.stop();
    await up?.close();
  });

  /** @param {typeof two.here} m @param {string} method @param {string} path @param {any} [body] */
  const call = async (m, method, path, body) => {
    const r = await m.api(path, { method, ...(body === undefined ? {} : { body }) });
    return { status: r.status, body: await r.json() };
  };
  const says = async (/** @type {typeof two.here} */ m, /** @type {string} */ id, /** @type {string} */ content) => (await call(m, "POST", `/api/sessions/${id}/turns`, { content, stream: false })).status;
  /** A move from its sheet to its end. @param {Parameters<typeof moveOver>[0]} way @param {string} id @param {{ folder?: string, branch?: string, comes?: boolean, sheet?: (s: any) => void }} [o] */
  const moved = async (way, id, { folder, branch, comes = false, sheet } = {}) => {
    const move = moveOver(way, nextId(), { comes });
    const asked = await move.look(id, { ...(comes ? { at: way.there.machine } : {}), ...(folder ? { folder } : {}), ...(branch ? { branch } : {}) });
    assert.equal(asked.state, "asked", JSON.stringify(asked.error));
    assert.deepEqual(asked.sheet.blockers, []);
    sheet?.(asked.sheet);
    await move.go(asked.print, comes ? { folder: asked.sheet.there.folder } : {});
    // One asked for from here is let go of here as its end is heard.
    const done = await move.until((m) => m.state === "done" || m.state === "failed" || (comes && m.error === "no such move"), "the move's end");
    assert.notEqual(done.state, "failed", JSON.stringify(done.error));
    await until(() => ![two.here, two.there].some((m) => existsSync(join(m.dataDir, "moves", move.transfer))), "what was kept of the move gone");
    return move.transfer;
  };
  let n = 0;
  /** A project here with a chat in it, gone on there. @param {{ repository?: boolean, begin?: (folder: string) => void, branch?: string, sheet?: (s: any) => void }} [o] */
  const went = async ({ repository = true, begin = () => {}, branch, sheet } = {}) => {
    const here = join(dir, `Game${++n}`);
    const there = join(dir, `there${n}`, "Game");
    mkdirSync(join(dir, `there${n}`));
    put(here, { "src/crab.txt": "a crab\n", "notes.txt": "notes\n", "old.txt": "old\n", "node_modules/x/index.js": "x", "package.json": "{}\n", ".gitignore": "node_modules\n" });
    if (repository) {
      git(here, "init", "-q", "-b", "main");
      git(here, "config", "core.autocrlf", "false");
      git(here, "add", ".");
      git(here, "commit", "-qm", "first");
      git(here, "branch", "side");
    }
    begin(here);
    const id = String((await call(two.here, "POST", "/api/sessions", { cwd: here, model: "m-1", preset: "plain" })).body.id);
    assert.equal(await says(two.here, id, "the boss is a crab"), 200);
    const transfer = await moved(two, id, { folder: there, branch, sheet });
    /** Nothing is left beside the project on either machine. */
    const beside = () => [dir, join(there, "..")].flatMap((f) => readdirSync(f)).filter((f) => f.startsWith("."));
    return { here, there, id, transfer, beside };
  };
  const metaOf = (/** @type {typeof two.here} */ m, /** @type {string} */ id) => m.app.memory.archive?.metaOf(id, ["machines"]);
  const listOf = (/** @type {typeof two.here} */ m, /** @type {string} */ transfer) => existsSync(join(m.dataDir, "moves-kept", `${transfer}.sqlite`));

  test("nothing changed here meanwhile: the project is as the chat left it there, and only that came", async () => {
    const w = await went();
    assert.equal(await says(two.there, w.id, "it has claws"), 200);
    const tip = commit(w.there, { "src/crab.txt": "a bigger crab\n", "src/claw.txt": "a claw\n" }, "bigger");
    git(w.there, "checkout", "-qb", "work/arena");
    const arena = commit(w.there, { "arena.txt": "sand\n" }, "arena");
    removeFileSync(join(w.there, "old.txt"));
    put(w.there, { "notes.txt": "not committed\n", "node_modules/y/index.js": "y" });
    git(w.there, "add", "notes.txt");
    const status = git(w.there, "status", "--porcelain");
    const back = await moved(home, w.id, {
      sheet: (s) => {
        assert.deepEqual([s.back.folder, s.back.repositories, s.back.files, s.back.more, s.there.folder], [w.here, 1, [], 0, w.here]);
        assert.deepEqual([s.project.files, s.files.gone], [4, 1]);
      },
    });
    assert.deepEqual([textOf(w.here, "src/crab.txt"), textOf(w.here, "src/claw.txt"), textOf(w.here, "notes.txt"), existsSync(join(w.here, "old.txt"))], ["a bigger crab\n", "a claw\n", "not committed\n", false]);
    assert.deepEqual([git(w.here, "rev-parse", "HEAD", "main", "side"), git(w.here, "branch", "--show-current"), git(w.here, "status", "--porcelain")], [[arena, tip, git(w.there, "rev-parse", "side")].join("\n"), "work/arena", status]);
    assert.deepEqual(readdirSync(join(w.here, "node_modules")), ["x"], "what each machine made again is its own");
    assert.deepEqual(w.beside(), []);
    // The chat is this machine's, with every word of it, and that one's copy is to read.
    assert.deepEqual([await says(two.here, w.id, "home again"), await says(two.there, w.id, "and here?")], [200, 410]);
    const words = JSON.stringify((await call(two.here, "GET", `/api/sessions/${w.id}/transcript`)).body.turns);
    for (const said of ["the boss is a crab", "it has claws"]) assert.ok(words.includes(said), said);
    // What the project was is known of the way back alone from now on.
    await until(() => ![two.here, two.there].some((m) => listOf(m, w.transfer)), "the list of the way out gone");
    assert.deepEqual([two.here, two.there].map((m) => listOf(m, back)), [true, true]);
    assert.equal(existsSync(join(two.here.dataDir, "moves-kept", back)), false, "nothing of this machine's had to be kept");
  });

  // (fails before: yes — a chat went on on the branch it was on alone)
  test("on a new branch there: what is staged, changed and untracked stands on it, main stays; home again it comes along, main here untouched", async () => {
    const begin = (/** @type {string} */ here) => {
      put(here, { "src/crab.txt": "a staged crab\n", "new.txt": "untracked\n" });
      git(here, "add", "src/crab.txt");
      put(here, { "notes.txt": "changed\n", "src/crab.txt": "a changed crab\n" });
    };
    const w = await went({ begin, branch: "work/claw", sheet: (s) => assert.deepEqual([s.branch, s.back], [{ on: "main", name: "work/claw" }, null]) });
    const main = git(w.here, "rev-parse", "main");
    assert.deepEqual([git(w.there, "branch", "--show-current"), git(w.there, "rev-parse", "HEAD", "main")], ["work/claw", `${main}\n${main}`]);
    assert.equal(git(w.there, "status", "--porcelain"), git(w.here, "status", "--porcelain"));
    assert.equal(git(w.there, "diff", "--cached"), git(w.here, "diff", "--cached"));
    assert.deepEqual([git(w.here, "branch", "--show-current"), git(w.here, "branch", "--list", "work/claw")], ["main", ""], "nothing of it is made here");
    asked.length = 0;
    assert.equal(await says(two.there, w.id, "where are you?"), 200);
    assert.match(JSON.stringify(asked.at(-1).messages), /It is on a new branch, work\/claw, made from main as it was copied, uncommitted work with it: main stays as it was\./);

    const tip = commit(w.there, { "src/claw.txt": "a claw\n" }, "a claw");
    await moved(home, w.id, { sheet: (s) => assert.deepEqual([s.branch, s.back.turns], [null, { from: "main", to: "work/claw" }]) });
    assert.deepEqual([git(w.here, "branch", "--show-current"), git(w.here, "rev-parse", "HEAD", "main"), git(w.here, "status", "--porcelain")], ["work/claw", `${tip}\n${main}`, ""]);
  });

  test("a new branch in a chat asked for from here, and in a folder of its own worktree", async () => {
    const [there, main, here] = [join(dir, "own", "Bay-reef"), join(dir, "own", "Bay"), join(dir, "taken", "Bay")];
    for (const f of [main, join(here, "..")]) mkdirSync(f, { recursive: true });
    git(main, "init", "-q", "-b", "main");
    commit(main, { "a.txt": "a\n" }, "first");
    git(main, "worktree", "add", "-q", "-b", "reef", there);
    const id = String((await call(two.there, "POST", "/api/sessions", { cwd: there, model: "m-1", preset: "plain" })).body.id);
    assert.equal(await says(two.there, id, "the reef"), 200);
    await moved(two, id, { folder: here, branch: "reef-2", comes: true, sheet: (s) => assert.deepEqual(s.branch, { on: "reef", name: "reef-2" }) });
    const work = String(two.here.app.memory.archive?.metaOf(id, ["cwd"])?.cwd);
    assert.deepEqual([git(work, "branch", "--show-current"), git(here, "branch", "--show-current"), git(here, "rev-parse", "reef-2")], ["reef-2", "main", git(there, "rev-parse", "reef")], "the chat's own folder alone");
  });

  // (fails before: yes — the project there was looked for by its folder's name alone, and all of it went again)
  test("a second chat of a project that is there under another name has a folder of its own, and only what differs goes", async () => {
    const big = randomBytes(2_000_000).toString("base64");
    const first = await went({ begin: (here) => commit(here, { "big.txt": big }, "big") });
    const id = String((await call(two.here, "POST", "/api/sessions", { cwd: first.here, model: "m-1", preset: "plain" })).body.id);
    assert.equal(await says(two.here, id, "the tide"), 200);
    put(first.here, { "tide.txt": "a tide\n" });
    const folder = join(dir, `there${n}`, "Tide");
    const before = two.there.relay.passed();
    await moved(two, id, { folder });
    const passed = two.there.relay.passed() - before;
    assert.ok(passed < big.length / 2, `${passed} bytes went`);
    assert.deepEqual([textOf(folder, "big.txt") === big, textOf(folder, "tide.txt"), existsSync(join(first.there, "tide.txt"))], [true, "a tide\n", false]);
    assert.equal(git(folder, "status", "--porcelain"), git(first.here, "status", "--porcelain"));
  });

  test("a name that is taken, or none for a branch, is said on the sheet; none is offered where there is nothing to branch, nor on a machine that makes none", async () => {
    const plain = await went({ repository: false, sheet: (s) => assert.equal(s.branch, null) });
    assert.equal(existsSync(join(plain.there, ".git")), false);
    const here = join(dir, `Game${++n}`);
    git(dir, "init", "-q", "-b", "main", here);
    const id = String((await call(two.here, "POST", "/api/sessions", { cwd: here, model: "m-1", preset: "plain" })).body.id);
    assert.equal(await says(two.here, id, "hello"), 200);
    const move = moveOver(two, nextId());
    const said = async (/** @type {string} */ branch) => {
      const { sheet } = await move.look(id, { folder: join(dir, `there${n}`), branch });
      return [sheet.branch, ...sheet.blockers.filter((/** @type {any} */ b) => b.code === "BRANCH").map((/** @type {any} */ b) => b.words)];
    };
    assert.deepEqual(await said(""), [null], "no commit yet");
    commit(here, { "a.txt": "a\n" }, "first");
    git(here, "branch", "work/claw");
    const on = (/** @type {string} */ name) => ({ on: "main", name });
    assert.deepEqual(await said("fresh"), [on("fresh")]);
    assert.deepEqual(await said("Work/Claw"), [on("Work/Claw"), "the project has a branch work/claw already"]);
    assert.deepEqual(await said("work"), [on("work"), "git keeps no branch work beside work/claw, which the project has"]);
    assert.deepEqual(await said("my branch"), [on("my branch"), "my branch is no name for a branch: only letters, digits and . _ - /"]);
    const { landing } = two.there.app.moveSteps;
    const { look } = landing;
    landing.look = async (/** @type {Parameters<typeof look>} */ ...a) => {
      const { branches: _, ...older } = await look(...a);
      return older;
    };
    try {
      assert.deepEqual([await said(""), await said("fresh")], [[null], [null, `${two.there.machine.name} runs an older Filament, which makes no new branch`]]);
    } finally {
      landing.look = look;
    }
    await move.call("POST", `/api/moves/${move.transfer}/cancel`, {});
  });

  // (fails before: yes — the yes named the new branch alone: neither the one it starts from, nor the one the project here leaves)
  test("the branches a sheet speaks of are part of the yes: another one checked out since, on either machine, is shown first", async () => {
    const w = await went();
    /** @param {Parameters<typeof moveOver>[0]} way @param {any} o @param {() => void} change */
    const pressed = async (way, o, change) => {
      const move = moveOver(way, nextId());
      const asked = await move.look(w.id, o);
      change();
      await assert.rejects(move.go(asked.print), /changed since you looked/);
      const anew = await move.until((m) => m.state === "asked" && m.print !== asked.print, "the sheet read anew");
      await move.cancel();
      return [asked.sheet, anew.sheet];
    };
    git(w.there, "checkout", "-qb", "work/arena");
    const back = await pressed(home, {}, () => git(w.here, "checkout", "-q", "side"));
    assert.deepEqual(back.map((s) => s.back.turns), ["main", "side"].map((from) => ({ from, to: "work/arena" })));
    const out = await pressed(home, { folder: join(dir, `other${n}`), branch: "claw" }, () => git(w.there, "checkout", "-q", "main"));
    assert.deepEqual(out.map((s) => s.branch), ["work/arena", "main"].map((on) => ({ on, name: "claw" })));
  });

  // (fails before: yes — it was given and opened nowhere, for as long as that branch stood here)
  test("the branch made here once the chat was given, and what came there lost: it goes on without it, and says so", async () => {
    const { landing } = two.there.app.moveSteps;
    const { open, ready } = landing;
    let opens = 0;
    landing.open = async (ticket, head, body) => {
      if (!opens++) {
        const file = join(two.there.dataDir, "moves", ticket.transfer, "handover.json");
        writeFileSync(file, JSON.stringify({ ...JSON.parse(textOf(file)), state: "landing" }));
        git(join(dir, `Game${n}`), "branch", "work/reef");
      }
      return open(ticket, head, body);
    };
    try {
      const w = await went({ branch: "work/reef" });
      assert.equal(git(w.there, "branch", "--show-current"), "main");
      const row = (await call(two.there, "GET", `/api/sessions/${w.id}/transcript`)).body.boundaries?.find((/** @type {any} */ b) => b.type === "machine");
      assert.deepEqual(row?.branch, { name: "work/reef", from: "main", not: "the project has a branch work/reef already" });
      // A name git takes for none, of a machine that checks none.
      landing.ready = (ticket, head, body) => ready(ticket, { ...head, branch: { tree: "project", name: "a\nword" } }, body);
      await assert.rejects(went(), /a name git takes for none/);
    } finally {
      Object.assign(landing, { open, ready });
    }
  });

  test("git there makes no branch: the chat opens all the same, on the branch it came on, and its agent and its row say so", async () => {
    noBranch = "the disk said no";
    try {
      const w = await went({ branch: "work/arena" });
      assert.equal(git(w.there, "branch", "--show-current"), "main");
      asked.length = 0;
      assert.equal(await says(two.there, w.id, "where are you?"), 200);
      assert.match(JSON.stringify(asked.at(-1).messages), /a new branch work\/arena here, which git could not make \(the disk said no\): the work is on main still/);
      const row = (await call(two.there, "GET", `/api/sessions/${w.id}/transcript`)).body.boundaries?.find((/** @type {any} */ b) => b.type === "machine");
      assert.deepEqual(row?.branch, { name: "work/arena", from: "main", not: "the disk said no" });
    } finally {
      noBranch = "";
    }
  });

  test("both changed the project: the chat's stands, and this machine's own is kept and named", async () => {
    const w = await went();
    const mine = commit(w.here, { "src/crab.txt": "my crab\n", "mine.txt": "only here\n" }, "mine");
    const theirs = commit(w.there, { "src/crab.txt": "their crab\n", "claw.txt": "a claw\n" }, "theirs");
    put(w.here, { "notes.txt": "my notes\n" });
    const back = await moved(home, w.id, { sheet: (s) => assert.deepEqual(s.back.files.map((/** @type {any} */ f) => [f.path, f.here.size, f.there.size]), [["project/src/crab.txt", 11, 8]]) });
    assert.deepEqual(["src/crab.txt", "claw.txt", "mine.txt", "notes.txt"].map((p) => textOf(w.here, p)), ["their crab\n", "a claw\n", "only here\n", "my notes\n"]);
    const as = `main-on-${two.here.machine.name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-")}`;
    assert.deepEqual([git(w.here, "rev-parse", "main"), git(w.here, "rev-parse", as)], [theirs, mine]);
    const was = join(two.here.dataDir, "moves-kept", back);
    assert.equal(textOf(was, "project/src/crab.txt"), "my crab\n");
    const [out, returned] = metaOf(two.here, w.id)?.machines;
    assert.equal(out.back, undefined);
    assert.deepEqual(returned.back, { was, aside: { files: 1, paths: ["project/src/crab.txt"] }, saved: [{ tree: "project", name: "main", as }], notes: [], left: [] });
    const note = moveNote(metaOf(two.here, w.id))?.text ?? "";
    assert.ok(note.includes(`took this chat to another machine and back`) && note.includes(was) && note.includes(`what was here is ${as}`), note);
  });

  test("there and back, and there again: each way brings what changed since the last one", async () => {
    const w = await went();
    commit(w.there, { "one.txt": "1\n" }, "one");
    await moved(home, w.id);
    const two_ = commit(w.here, { "two.txt": "2\n" }, "two");
    removeFileSync(join(w.here, "old.txt"));
    await moved(two, w.id, { sheet: (s) => assert.deepEqual([s.back.folder, s.back.files, s.files.gone], [w.there, [], 1]) });
    assert.deepEqual([git(w.there, "rev-parse", "HEAD"), textOf(w.there, "two.txt"), existsSync(join(w.there, "old.txt")), git(w.there, "status", "--porcelain")], [two_, "2\n", false, " D old.txt"]);
    const three = commit(w.there, { "three.txt": "3\n" }, "three");
    await moved(home, w.id);
    assert.deepEqual([git(w.here, "rev-parse", "HEAD"), textOf(w.here, "three.txt"), git(w.here, "status", "--porcelain")], [three, "3\n", ""]);
    assert.deepEqual([await says(two.here, w.id, "home for good"), two.here.app.chatOwners.epochOf(w.id)], [200, 4]);
  });

  test("home from Windows: a script that is new here runs only where git says so, and another's run mark is the person's", { skip: process.platform === "win32" && "Windows keeps no run marks" }, async () => {
    const w = await went();
    // As Windows has them: git says which run, and a copy from there marks each by its first bytes.
    git(w.there, "config", "core.filemode", "false");
    commit(w.there, { "tool.mjs": "#!/usr/bin/env node\n", "run.sh": "#!/bin/sh\n" }, "scripts");
    git(w.there, "update-index", "--chmod=+x", "run.sh");
    git(w.there, "commit", "-qm", "it runs");
    for (const p of ["tool.mjs", "run.sh"]) chmodSync(join(w.there, p), 0o755);
    chmodSync(join(w.here, "notes.txt"), 0o755);
    windows = true;
    try {
      await moved(home, w.id);
    } finally {
      windows = false;
    }
    const runs = (/** @type {string} */ p) => (statSync(join(w.here, p)).mode & 0o111) !== 0;
    assert.deepEqual(["tool.mjs", "run.sh", "notes.txt"].map(runs), [false, true, true]);
    assert.equal(git(w.here, "status", "--porcelain"), " M notes.txt");
  });

  test("a project without git, and a thread's worktree made there", async () => {
    const plain = await went({ repository: false });
    put(plain.there, { "notes.txt": "theirs\n", "new.txt": "new\n" });
    put(plain.here, { "notes.txt": "mine\n" });
    await moved(home, plain.id);
    assert.deepEqual([textOf(plain.here, "notes.txt"), textOf(plain.here, "new.txt")], ["theirs\n", "new\n"]);

    const w = await went();
    const side = join(w.there, "..", "Game-arena");
    git(w.there, "worktree", "add", "-q", "-b", "thread/arena", side);
    const tip = commit(side, { "arena.txt": "sand\n" }, "arena");
    const said = await call(two.there, "POST", `/api/sessions/${w.id}/threads`, { title: "Arena", brief: "Draw the arena.", folder: side, yes: true });
    const { started } = said.body;
    assert.ok(started?.id, JSON.stringify(said));
    await moved(home, w.id);
    const here = join(dir, "Game-arena");
    assert.deepEqual([git(here, "rev-parse", "HEAD"), git(here, "branch", "--show-current"), git(here, "status", "--porcelain"), textOf(here, "arena.txt")], [tip, "thread/arena", "", "sand\n"]);
    assert.equal((await call(two.here, "GET", `/api/sessions/${started.id}/transcript`)).body.cwd, here);
    assert.deepEqual([await says(two.here, String(started.id), "go on"), await says(two.there, String(started.id), "go on")], [200, 410]);
  });

  test("changes brought back before are known, and what was brought is no longer taken back", async () => {
    const w = await went();
    put(w.there, { "src/crab.txt": "brought\n" });
    const at = `/api/moves/${w.transfer}/bring`;
    const bring = nextId();
    const r = await two.ask("/api/moves/tickets", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ transfer: bring, role: "source", from: two.here.machine }) });
    const { ticket } = /** @type {any} */ (await r.json());
    await call(two.here, "POST", at, { bring, ways: [{ url: two.there.far, fingerprint: two.remote.fingerprint }], ticket });
    await until(async () => (await call(two.here, "GET", at)).body.now?.state === "asked", "what changed there");
    await call(two.here, "POST", `${at}/put`, { bring });
    await until(async () => (await call(two.here, "GET", at)).body.last?.state === "done", "the files put");
    // Changed here since it was brought: this machine's own change, for the chat does not know of it.
    put(w.here, { "src/crab.txt": "brought, and mine\n" });
    put(w.there, { "notes.txt": "later\n" });
    await moved(home, w.id, { sheet: (s) => assert.deepEqual(s.back.files, []) });
    assert.deepEqual([textOf(w.here, "src/crab.txt"), textOf(w.here, "notes.txt")], ["brought, and mine\n", "later\n"]);
    assert.deepEqual((await call(two.here, "GET", at)).body.last, null);
    assert.equal(existsSync(join(two.here.dataDir, "moves", bring)), false);
  });

  test("a program holds a file here: nothing moved, and said so; let go of, the same move goes on", { skip: process.platform !== "win32" ? "nothing holds a file here" : false }, async () => {
    const w = await went();
    put(w.there, { "src/crab.txt": "theirs\n" });
    const move = moveOver(home, nextId());
    const sheet = await move.look(w.id);
    const release = await holdFiles([join(w.here, "src", "crab.txt")]);
    try {
      await move.go(sheet.print);
      const failed = await move.until((m) => m.state === "failed" || m.state === "done", "its end");
      assert.deepEqual([failed.state, failed.error.code, failed.error.files], ["failed", "HELD", [{ path: "project/src/crab.txt", why: "a program holds it" }]]);
      assert.deepEqual([textOf(w.here, "notes.txt"), await says(two.there, w.id, "still here")], ["notes\n", 200]);
    } finally {
      await release();
    }
    await move.again();
    const done = await move.until((m) => m.state === "done" || m.state === "failed", "the move's end");
    assert.equal(done.state, "done", JSON.stringify(done.error));
    assert.equal(textOf(w.here, "src/crab.txt"), "theirs\n");
  });

  test("a machine that ran on meanwhile knows the chat's sub-agents and reports as they come, not as it left", async () => {
    const w = await went({ repository: false });
    const agent = (/** @type {typeof two.here} */ m, /** @type {string} */ name, /** @type {string[]} */ reports) => /** @type {any} */ (m.app).sessions.saveSubagentThread(w.id, {
      id: name, status: "done", startedAt: 1, card: { tag: "builder", name: "Builder", thinks: "think" }, team: null, model: "m-1", description: name, cwd: w.there,
      exchanges: reports.map((report, i) => ({ prompt: "draw", description: name, startedAt: i + 1, endedAt: i + 2, status: "done", delivery: "read", outcome: { status: "done", report } })),
    }, 30);
    const known = async (/** @type {typeof two.here} */ m) => (await call(m, "GET", `/api/sessions/${w.id}/subagents`)).body.subagents.map((/** @type {any} */ s) => [s.id, s.exchanges.length]).sort();
    assert.deepEqual(await known(two.here), []);
    agent(two.there, "sa_crab", ["a crab"]);
    assert.deepEqual(await known(two.there), [["sa_crab", 1]]);
    /** @type {any} */ (two.there.app).sessions.saveSubagentQueue(w.id, [{ text: "SUB REPORT: a crab is drawn", from: "sa_crab", description: "sa_crab", kind: "report" }]);
    await moved(home, w.id);
    assert.deepEqual(await known(two.here), [["sa_crab", 1]]);
    asked.length = 0;
    assert.equal(await says(two.here, w.id, "home again"), 200);
    assert.match(JSON.stringify(asked.at(-1).messages.at(-1)), /a crab is drawn/, "what waited there is told here");
    agent(two.here, "sa_crab", ["a crab", "a bigger crab"]);
    agent(two.here, "sa_claw", ["a claw"]);
    await moved(two, w.id);
    assert.deepEqual(await known(two.there), [["sa_claw", 1], ["sa_crab", 2]]);
  });

  test("cancelled, all of it is as it was; its folder gone here, or another asked for, the project goes whole", async () => {
    const w = await went();
    const tip = commit(w.there, { "one.txt": "1\n" }, "one");
    const before = git(w.here, "for-each-ref");
    const move = moveOver(home, nextId());
    const sheet = await move.look(w.id);
    await move.go(sheet.print);
    await move.cancel().catch(() => {});
    const end = await move.until((m) => ["cancelled", "done"].includes(m.state) || !m.state, "its end");
    if (end.state !== "done") {
      // Here nothing may have come yet as it was cancelled: the machine it left keeps its word of it till this one let go.
      await until(() => ![two.here, two.there].some((m) => existsSync(join(m.dataDir, "moves", move.transfer))), "what came gone");
      assert.deepEqual([git(w.here, "for-each-ref"), existsSync(join(w.here, "one.txt")), await says(two.there, w.id, "still there"), w.beside()], [before, false, 200, []]);
      const other = join(dir, `${basename(w.here)} beside`);
      await moved(home, w.id, { folder: other, sheet: (s) => assert.equal(s.back, null) });
      assert.deepEqual([git(other, "rev-parse", "HEAD"), existsSync(join(w.here, "one.txt"))], [tip, false]);
    }

    const gone = await went();
    removeTreeSync(gone.here);
    put(gone.there, { "one.txt": "1\n" });
    await moved(home, gone.id, { folder: gone.here, sheet: (s) => assert.equal(s.back, null) });
    assert.equal(textOf(gone.here, "one.txt"), "1\n");
  });
});
