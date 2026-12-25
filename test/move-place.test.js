// Where a copied project comes to stand (app/project-arrival.js): in a real folder, judged before anything is sent,
// whole or not at all, and never over what is there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { getPriority } from "node:os";
import { basename, dirname, join, sep } from "node:path";
import { cloneWith } from "../src/adapters/git/move-repo.js";
import { repoKeyOf } from "../src/app/agent/remote-agents.js";
import { createArrivals } from "../src/app/project-arrival.js";
import { endOf, sourceCalls } from "../src/services/move/sides.js";
import { copy } from "../src/services/move/pump.js";
import { createSource } from "../src/services/move/source.js";
import { createCopiers } from "../src/services/move/copiers.js";
import { scratchDir } from "./helpers/scratch.js";
import { removeDirs } from "./helpers/wait.js";

const id = () => randomBytes(16).toString("hex");
/** @param {string} root @param {Record<string, string>} files */
function put(root, files) {
  for (const [p, b] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), b);
  }
}
const GAME = [{ key: "project", name: "Game", kind: /** @type {const} */ ("project") }];

/** A machine's arrivals over real copies' processes, its projects as named. @param {import("node:test").TestContext} t @param {any} [o] */
function machine(t, o = {}) {
  const dir = realpathSync.native(scratchDir("place"));
  const dataDir = join(dir, "filament-data");
  mkdirSync(dataDir);
  mkdirSync(join(dir, "Work"));
  /** @type {string[]} */
  const projects = [];
  const start = () => {
    const copiers = createCopiers({ dataDir });
    t.after(() => copiers.stop());
    return { copiers, arrivals: createArrivals({ copiers, projects: () => projects, closed: () => [dataDir], home: dir, ...o }) };
  };
  return { dir, work: join(dir, "Work"), dataDir, projects, start, ...start() };
}
/** A folder sent into a transfer's landing, as the other machine sends it. @param {import("node:test").TestContext} t @param {ReturnType<typeof createCopiers>} copiers @param {string} transfer @param {Record<string, string>} from */
async function send(t, copiers, transfer, from) {
  const s = createSource({ file: join(scratchDir("place-src"), "copy.sqlite") });
  t.after(() => s.close());
  const { calls } = sourceCalls(s, { roots: Object.entries(from).map(([key, path]) => ({ key, path })) });
  return copy({ source: endOf(calls), landing: (h, b) => copiers.call(transfer, h, b ?? null), signal: new AbortController().signal });
}

test("a copy's process runs at the priority of everything else: one below it is starved on Windows while every core is busy", async (t) => {
  const m = machine(t);
  const from = scratchDir("place-priority");
  put(from, { "a.txt": "a" });
  /** @type {import("node:child_process").ChildProcess[]} */
  const started = [];
  const seen = (/** @type {any} */ e) => void started.push(e.process);
  subscribe("child_process", seen);
  t.after(() => unsubscribe("child_process", seen));
  const transfer = id();
  await m.copiers.open(transfer, { role: "source", what: { roots: [{ key: "project", path: from }] } });
  while (!(await m.copiers.call(transfer, { op: "scan", pass: "one", measure: true })).head.done);
  // The copy's own stays for the next thing asked of it.
  assert.ok(started[0]?.pid);
  assert.equal(getPriority(started[0].pid), getPriority());
});

test("a project comes whole into a folder of its own, by one rename, and is nothing before", async (t) => {
  const m = machine(t);
  const from = scratchDir("place-from");
  put(from, { "Assets/a.txt": "a", "b.txt": "b" });
  const transfer = id();
  const c = await m.arrivals.check({ folder: join(m.work, "Game"), roots: GAME, files: 2, bytes: 2 });
  assert.deepEqual(c.blockers, []);
  assert.equal(c.folder, join(m.work, "Game"));
  assert.ok(c.free > 0);
  assert.deepEqual(readdirSync(m.work), [], "a look makes nothing");
  await m.arrivals.land(transfer, { folder: c.folder, roots: GAME });
  assert.equal((await send(t, m.copiers, transfer, { project: from })).settled, true);
  assert.ok(!existsSync(c.folder), "it stands only once it is whole");
  assert.deepEqual(readdirSync(m.work), [`.Game.filament-arriving-${transfer.slice(0, 8)}`]);
  const placed = await m.arrivals.place(transfer);
  assert.equal(placed.folder, c.folder);
  assert.deepEqual(readdirSync(m.work), ["Game"]);
  assert.equal(readFileSync(join(c.folder, "Assets/a.txt"), "utf8"), "a");
  // Asked again, it stands; let go, only what Filament kept of the copy goes.
  await m.arrivals.place(transfer);
  await m.arrivals.settled(transfer);
  assert.equal(m.arrivals.of(transfer), null);
  assert.ok(existsSync(join(c.folder, "b.txt")));
});

test("let go of while the copy still comes, nothing of it is made again after it went", async (t) => {
  const m = machine(t);
  const from = scratchDir("place-from");
  put(from, { "Assets/a.txt": "a" });
  /** @type {string[]} */
  const late = [];
  // What was on its way arrives as the folders are gone, and only what is kept of the copy is left to go.
  const copiers = { ...m.copiers, drop: async (/** @type {string} */ transfer) => {
    late.push(await send(t, m.copiers, transfer, { project: from }).then(() => "taken", (e) => String(e.message)));
    await m.copiers.drop(transfer);
  } };
  const arrivals = createArrivals({ copiers, projects: () => [], closed: () => [m.dataDir], home: m.dir });
  const transfer = id();
  await arrivals.land(transfer, { folder: join(m.work, "Game"), roots: GAME });
  await arrivals.drop(transfer);
  assert.deepEqual([readdirSync(m.work), late, m.copiers.transfers()], [[], ["this copy is not open"], []]);
});

// (fails before: yes — the home's Projects was offered, where no chat may work)
test("the folder offered is one a chat may work in: beside its projects, else in one the person lists", async (t) => {
  /** @type {string[]} */
  const listed = [];
  const m = machine(t, { listed: () => listed, may: (/** @type {string} */ p) => (listed.some((r) => p === r || p.startsWith(r + sep)) ? "" : "outside") });
  const first = () => m.arrivals.check({ roots: GAME });
  assert.equal((await first()).folder, join(m.dir, "Projects", "Game"), "none is: the usual one, and why it is not");
  assert.deepEqual((await first()).blockers.map((b) => b.code), ["FOLDER"]);
  // A project's own folder is no place for another, listed or not.
  mkdirSync(join(m.work, "Repo", ".git"), { recursive: true });
  mkdirSync(join(m.dir, "Code"));
  listed.push(join(m.work, "Repo"), join(m.dir, "Code"));
  assert.deepEqual([(await first()).folder, (await first()).blockers], [join(m.dir, "Code", "Game"), []]);
  // Beside its projects, where a chat may work there.
  mkdirSync(join(m.work, "Other"));
  m.projects.push(join(m.work, "Other"));
  assert.equal((await first()).folder, join(m.dir, "Code", "Game"));
  listed.push(m.work);
  assert.equal((await first()).folder, join(m.work, "Game"));
});

test("each thing in the way is said before anything is sent", async (t) => {
  const m = machine(t, { may: (/** @type {string} */ p) => (basename(p) === "Closed" ? "no chat may work there" : "") });
  put(m.work, { "Full/x.txt": "x", "file.txt": "x" });
  mkdirSync(join(m.work, "Closed"));
  mkdirSync(join(m.work, "Empty"));
  const why = async (/** @type {string} */ folder, /** @type {any} */ o = {}) => (await m.arrivals.check({ folder, roots: GAME, ...o })).blockers.map((b) => b.code);
  assert.deepEqual(await why(join(m.work, "Empty")), []);
  assert.deepEqual(await why(join(m.work, "new/deeper/Game")), []);
  assert.deepEqual(await why(join(m.work, "Full")), ["TAKEN"]);
  assert.deepEqual(await why(join(m.work, "file.txt")), ["TAKEN"]);
  assert.deepEqual(await why(join(m.work, "Closed/Game")), ["FOLDER"]);
  assert.deepEqual(await why("Game"), ["FOLDER"]);
  assert.deepEqual(await why(join(m.dataDir, "Game")), ["FOLDER"]);
  assert.deepEqual(await why(m.dir), ["FOLDER"]);
  assert.deepEqual(await why(join(m.dir, ".ssh/Game")), ["FOLDER"]);
  assert.deepEqual(await why(join(m.work, "repo/.git/Game")), ["FOLDER"]);
  const room = (await m.arrivals.check({ folder: join(m.work, "Game"), roots: GAME, files: 10, bytes: 1e15 })).blockers;
  assert.deepEqual(room.map((b) => b.code), ["ROOM"]);
  assert.match(room[0].words, /needs 1000000\.0 GB and that drive has [\d.]+ [GM]B free/);
  assert.equal((await m.arrivals.check({ folder: join(m.work, "Full"), roots: GAME })).instead, join(m.work, "Full 2"));
  if (process.platform === "win32") {
    assert.deepEqual(await why(join(m.work, "aux")), ["NAME"]);
    const long = await m.arrivals.check({ folder: join(m.work, "Game"), roots: GAME, longest: 250 });
    assert.deepEqual([long.blockers, long.notes.map((n) => n.code)], [[], ["LONG"]]);
  }
  // What goes with the project stands beside it, under a name that is free there and is only a name.
  const beside = [...GAME, ...["Full", "Full", "Game", "../out"].map((name, i) => ({ key: `w-${i}`, name, kind: /** @type {const} */ ("worktree") }))];
  const c = await m.arrivals.check({ folder: join(m.work, "Game"), roots: beside });
  assert.deepEqual(c.blockers, []);
  assert.deepEqual(c.roots.map((r) => r.final), ["Game", "Full 2", "Full 3", "Game 2", "..-out"].map((n) => join(m.work, n)));
  // Named as git's own folder, or as one that holds sign-ins, it would speak for all that stands beside it: its key names it.
  const sly = await m.arrivals.check({ folder: join(m.work, "Game"), roots: [...GAME, ...[".git", ".GIT", ".ssh"].map((name, i) => ({ key: `w-${i}`, name, kind: /** @type {const} */ ("folder") }))] });
  assert.deepEqual([sly.blockers, sly.roots.map((r) => r.final)], [[], ["Game", "w-0", "w-1", "w-2"].map((n) => join(m.work, n))]);
});

test("a project on a share that does not answer is not waited on: it offers no place, and lends nothing", async (t) => {
  /** @type {string[]} */
  const asked = [];
  const m = machine(t, { there: async (/** @type {string} */ p) => (asked.push(p), /Offline/.test(p) ? null : true), cloneWith: async (/** @type {string} */ p) => assert.doesNotMatch(p, /Offline/) });
  put(m.dir, { "Work/One/x": "x", "Offline/Two/x": "x", "Offline/Game/x": "x" });
  m.projects.push(join(m.work, "One"), join(m.dir, "Offline/Two"), join(m.dir, "Offline/Game"));
  const c = await m.arrivals.check({ roots: GAME });
  assert.deepEqual([c.places, asked.filter((p) => /Offline/.test(p)).length], [[m.work], 1]);
  await m.arrivals.land(id(), { folder: c.folder, roots: GAME, repo: "a".repeat(40) });
});

test("the place offered is where this machine's projects are, under a name that is free", async (t) => {
  const m = machine(t);
  assert.equal((await m.arrivals.check({ roots: GAME })).folder, join(m.dir, "Projects", "Game"));
  put(m.dir, { "Work/One/x": "x", "Work/Two/x": "x", "Else/Three/x": "x", "Work/Game/x": "x" });
  m.projects.push(join(m.dir, "Else/Three"), join(m.work, "One"), join(m.work, "Two"), join(m.dataDir, "inner"));
  const c = await m.arrivals.check({ roots: GAME });
  assert.deepEqual(c.places, [m.work, join(m.dir, "Else")]);
  assert.equal(c.folder, join(m.work, "Game 2"));
  assert.deepEqual((await m.arrivals.check({ roots: [{ ...GAME[0], name: "What? A: game" }] })).folder, join(m.work, "What- A- game"));
});

test("a link on the way is read as the folder it leads to", async (t) => {
  const m = machine(t);
  symlinkSync(m.work, join(m.dir, "shortcut"), "junction");
  assert.equal((await m.arrivals.check({ folder: join(m.dir, "shortcut/Game"), roots: GAME })).folder, join(m.work, "Game"));
  symlinkSync(m.dataDir, join(m.dir, "sneaky"), "junction");
  assert.deepEqual((await m.arrivals.check({ folder: join(m.dir, "sneaky/Game"), roots: GAME })).blockers.map((b) => b.code), ["FOLDER"]);
});

test("a folder of the project there already is not written in, and lends what is equal", async (t) => {
  const m = machine(t);
  const from = scratchDir("place-from");
  const big = randomBytes(300_000).toString("base64");
  put(from, { "big.txt": big, "new.txt": "new" });
  put(m.work, { "Game/big.txt": big, "Game/theirs.txt": "mine" });
  m.projects.push(join(m.work, "Game"));
  const transfer = id();
  const c = await m.arrivals.check({ roots: GAME });
  assert.equal(c.folder, join(m.work, "Game 2"));
  await m.arrivals.land(transfer, { folder: c.folder, roots: GAME });
  const out = await send(t, m.copiers, transfer, { project: from });
  assert.ok(out.sentBytes < 1000, `${out.sentBytes} bytes went`);
  await m.arrivals.place(transfer);
  assert.deepEqual(readdirSync(join(m.work, "Game 2")).sort(), ["big.txt", "new.txt"]);
  assert.deepEqual(readdirSync(join(m.work, "Game")).sort(), ["big.txt", "theirs.txt"]);
});

// (fails before: yes — a project was known by its folder's name alone)
test("a second copy of one repository, under another name, sends what differs alone, into a folder of its own", async (t) => {
  const git = (/** @type {string} */ at, /** @type {string[]} */ ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.invalid", ...args], { cwd: at, encoding: "utf8" }).trim();
  const m = machine(t, { cloneWith });
  const from = scratchDir("place-from");
  const big = randomBytes(300_000).toString("base64");
  git(from, "init", "-q");
  put(from, { "big.txt": big, "a.txt": "a" });
  git(from, "add", ".");
  git(from, "commit", "-q", "-m", "first");
  const repo = await repoKeyOf(from);
  // One in another's way: a project of no repository, one of another's, and a folder gone.
  for (const other of ["Plain", "Else"]) put(m.work, { [`${other}/big.txt`]: "small" });
  git(join(m.work, "Else"), "init", "-q");
  git(join(m.work, "Else"), "add", ".");
  git(join(m.work, "Else"), "commit", "-q", "-m", "another");
  m.projects.push(...["Gone", "Plain", "Else"].map((n) => join(m.work, n)));
  const sent = async (/** @type {string} */ name) => {
    const transfer = id();
    await m.arrivals.land(transfer, { folder: join(m.work, name), roots: GAME, repo });
    const out = await send(t, m.copiers, transfer, { project: from });
    await m.arrivals.place(transfer);
    return out.sentBytes;
  };
  assert.ok((await sent("Crab")) > big.length, "the first goes whole");
  m.projects.unshift(join(m.work, "Crab"));
  put(from, { "new.txt": "new" });
  const again = await sent("Tide");
  assert.ok(again < 1000, `${again} bytes went`);
  assert.deepEqual(readdirSync(m.work).sort(), ["Crab", "Else", "Plain", "Tide"]);
  assert.deepEqual([readFileSync(join(m.work, "Tide/big.txt"), "utf8") === big, git(join(m.work, "Tide"), "status", "--porcelain"), existsSync(join(m.work, "Crab/new.txt"))], [true, "?? new.txt", false]);
  // Nor is a project that lies in a folder of its repository passed over.
  m.projects.splice(0, 1, join(m.work, "Tide/tools"));
  mkdirSync(join(m.work, "Tide/tools"));
  assert.ok((await sent("Third")) < 1000);
});

test("a stop at any point leaves it whole or nothing, and the next start goes on", async (t) => {
  const m = machine(t);
  const from = scratchDir("place-from");
  const wt = scratchDir("place-wt");
  put(from, { "a.txt": "a" });
  put(wt, { "w.txt": "w" });
  const roots = [...GAME, { key: "wt-1", name: "Game-side", kind: /** @type {const} */ ("worktree") }, { key: "chat", name: "chat", kind: /** @type {const} */ ("chat") }];
  const chat = scratchDir("place-chat");
  put(chat, { "chat.sqlite": "chat" });
  const transfer = id();
  const folder = join(m.work, "Game");
  await m.arrivals.land(transfer, { folder, roots });
  await send(t, m.copiers, transfer, { project: from, "wt-1": wt, chat });
  assert.equal(readFileSync(join(m.copiers.folderOf(transfer), "chat/chat.sqlite"), "utf8"), "chat");
  // Filament stopped, and started again: asked for the same folder, it goes on with what is there.
  await m.copiers.stop();
  const again = m.start();
  await again.arrivals.land(transfer, { folder, roots });
  assert.equal((await send(t, again.copiers, transfer, { project: from, "wt-1": wt, chat })).sentBytes, 0, "what is there goes by its hash alone, whoever asks");
  // Stopped right after one rename, before it was written down that it was done.
  const arrival = /** @type {any} */ (again.arrivals.of(transfer));
  arrival.roots[1].placing = true;
  writeFileSync(join(again.copiers.folderOf(transfer), "arrival.json"), JSON.stringify(arrival));
  renameSync(arrival.roots[1].at, arrival.roots[1].final);
  const placed = await again.arrivals.place(transfer);
  assert.deepEqual(placed.roots.slice(0, 2).map((r) => r.folder), [folder, join(m.work, "Game-side")]);
  assert.deepEqual(readdirSync(m.work).sort(), ["Game", "Game-side"]);
  // Given up, all of it goes again, and what was there before stays.
  put(m.work, { "Other/x.txt": "x" });
  await again.arrivals.drop(transfer);
  assert.deepEqual(readdirSync(m.work), ["Other"]);
  assert.ok(!existsSync(again.copiers.folderOf(transfer)));
});

test("a folder of the person's own under that name since is theirs, however the arrival ends", async (t) => {
  const m = machine(t);
  const from = scratchDir("place-from");
  put(from, { "a.txt": "a" });
  const transfer = id();
  const folder = join(m.work, "Game");
  await m.arrivals.land(transfer, { folder, roots: GAME });
  await send(t, m.copiers, transfer, { project: from });
  await m.arrivals.place(transfer);
  await removeDirs(folder);
  put(folder, { "theirs.txt": "x" });
  // Set aside as Filament starts, and then let go of.
  await m.copiers.stop();
  const next = m.start();
  await next.arrivals.back(transfer);
  assert.deepEqual([readdirSync(m.work), readdirSync(folder)], [["Game"], ["theirs.txt"]]);
  await next.arrivals.drop(transfer);
  assert.deepEqual([readdirSync(m.work), readdirSync(folder)], [["Game"], ["theirs.txt"]]);
});

test("nor is one of theirs taken for it by the number it has on the drive, or by a drive that says nothing of when it was made", async (t) => {
  const m = machine(t);
  const from = scratchDir("place-from");
  put(from, { "a.txt": "a" });
  const transfer = id();
  const folder = join(m.work, "Game");
  await m.arrivals.land(transfer, { folder, roots: GAME });
  await send(t, m.copiers, transfer, { project: from });
  await m.arrivals.place(transfer);
  const file = join(m.copiers.folderOf(transfer), "arrival.json");
  const kept = JSON.parse(readFileSync(file, "utf8"));
  const { mark } = kept.roots[0];
  for (const other of [{ id: mark.id, born: "1" }, { id: "1:1", born: mark.born }]) {
    kept.roots[0].mark = other;
    kept.roots[0].placed = true;
    writeFileSync(file, JSON.stringify(kept));
    await m.arrivals.back(transfer);
    assert.deepEqual(readdirSync(m.work), ["Game"], JSON.stringify(other));
  }
});

test("a folder made there meanwhile is never written over", async (t) => {
  const m = machine(t);
  const from = scratchDir("place-from");
  put(from, { "a.txt": "a" });
  const transfer = id();
  const folder = join(m.work, "Game");
  await m.arrivals.land(transfer, { folder, roots: GAME });
  await send(t, m.copiers, transfer, { project: from });
  put(folder, { "theirs.txt": "x" });
  await assert.rejects(m.arrivals.place(transfer), (/** @type {any} */ e) => e.code === "TAKEN");
  assert.deepEqual(readdirSync(folder), ["theirs.txt"]);
  await m.arrivals.drop(transfer);
  assert.deepEqual(readdirSync(m.work), ["Game"]);
  assert.deepEqual(readdirSync(folder), ["theirs.txt"]);
  // Another folder chosen: what came to the first goes.
  const other = id();
  await m.arrivals.land(other, { folder: join(m.work, "One"), roots: GAME });
  await m.arrivals.land(other, { folder: join(m.work, "Two"), roots: GAME });
  assert.deepEqual(readdirSync(m.work).filter((n) => n.startsWith(".")), [`.Two.filament-arriving-${other.slice(0, 8)}`]);
  assert.ok(lstatSync(m.work).isDirectory());
});
