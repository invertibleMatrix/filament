// @ts-check
// A chat that goes on on another machine (app/chat-handover.js, app/chat-handover-there.js), between two Filaments of
// their own: its project's files copied and still here, the chat there with its threads and written there alone, one
// decision for all of them, on this machine's disk before the other opens any. Up to it a cancel, or anything that goes
// wrong, leaves them here as they were; after it no answer lost, and no restart of either, makes them this machine's.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { anthropicReply, fakeUpstream } from "./helpers/app.js";
import { createChatHandover } from "../src/app/chat-handover.js";
import { removeTreeSync } from "../src/files/remove-tree.js";
import { moveOver, pairMachines, startTwoMachines } from "./helpers/two-machines.js";
import { scratchDir } from "./helpers/scratch.js";
import { until } from "./helpers/wait.js";

const ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
/** @param {string} cwd @param {string[]} args */
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: ENV, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trimEnd();
let transfers = 0;
const nextId = () => (++transfers).toString(16).padStart(32, "a");

test("till what the disk says of the moves is read, none is said to be over", async () => {
  // What is held for a move whose word cannot be read now stays held.
  const held = ["b", "c"].map((c) => ({ transfer: c.repeat(32), standing: "held", chats: [c], other: { name: "Studio" } }));
  /** @type {string[]} */
  const freed = [];
  const none = /** @type {any} */ ({ records: { transfers: () => ["b".repeat(32)], read: () => null, has: () => true }, owners: { all: () => held, free: (/** @type {string} */ t) => freed.push(t) }, notYet: () => "no chat can be read" });
  const moves = createChatHandover(none);
  for (const ask of [() => moves.all(), () => moves.get("a".repeat(32))]) assert.throws(ask, { status: 503, message: "no chat can be read" });
  moves.start();
  assert.deepEqual([moves.all(), freed], [[], ["c".repeat(32)]]);
  assert.throws(() => moves.get("a".repeat(32)), { status: 404 });
});

describe("a chat that goes on on another machine", () => {
  /** @type {Awaited<ReturnType<typeof startTwoMachines>>} */
  let two;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** The projects' folder on each machine. */
  let mine = "", theirs = "";
  /** What the model says of a message, held while a test wants its chat at work. @type {{ text: string, go: Promise<void> } | null} */
  let slow = null;
  /** @type {any[]} */
  const asked = [];

  const configure = (/** @type {any} */ cfg) => {
    cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
    cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
    cfg.memory.autopilot = { enabled: false };
    cfg.memory.capture = { ...cfg.memory.capture, learn: false };
  };
  /** How far the first machine's moves are ahead of the clock. */
  let ahead = 0;
  /** What else is done as the chats are being held. @type {() => Promise<void>} */
  let settles = async () => {};
  const overrides = { handover: { restMs: 50, againMs: [200], now: () => Date.now() + ahead, settle: () => settles() }, handoverThere: { againMs: [200] } };
  const archive = (/** @type {any} */ m) => /** @type {import("../src/services/memory/archive.js").Archive} */ (m.app.memory.archive);
  /** @param {any} m @param {string} method @param {string} path @param {any} [body] */
  const call = async (m, method, path, body) => {
    const r = await m.api(path, { method, ...(body === undefined ? {} : { body }) });
    const text = await r.text();
    return { status: r.status, body: text.startsWith("{") ? JSON.parse(text) : text };
  };
  /** @param {any} m @param {string} method @param {string} path @param {any} [body] */
  const ok = async (m, method, path, body) => {
    const r = await call(m, method, path, body);
    assert.ok(r.status < 300, `${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const say = (/** @type {any} */ m, /** @type {string} */ id, /** @type {string} */ content) => call(m, "POST", `/api/sessions/${id}/turns`, { content, stream: false });
  /** A project of its own here, a repository with something staged and something not; a chat in it that said a word. */
  let n = 0;
  const game = async () => {
    const folder = join(mine, `Game${++n}`);
    mkdirSync(join(folder, "src"), { recursive: true });
    git(folder, "init", "-q", "-b", "main");
    writeFileSync(join(folder, "src", "crab.txt"), "a crab\n");
    writeFileSync(join(folder, "notes.txt"), "one\n");
    git(folder, "add", ".");
    git(folder, "commit", "-qm", "first");
    writeFileSync(join(folder, "notes.txt"), "one\ntwo\n");
    git(folder, "add", ".");
    writeFileSync(join(folder, "src", "crab.txt"), "a bigger crab\n");
    const id = String((await ok(two.here, "POST", "/api/sessions", { cwd: folder, model: "m-1", preset: "plain" })).id);
    await ok(two.here, "POST", `/api/sessions/${id}/turns`, { content: `the boss of game ${n} is a crab`, stream: false });
    return { folder, id };
  };
  const thread = async (/** @type {string} */ lead, /** @type {string} */ title) => String((await ok(two.here, "POST", `/api/sessions/${lead}/threads`, { title, brief: `Draw ${title}.` })).started.id);
  const quiet = () => until(() => !two.here.app.sessions.running().length && archive(two.here).threadStarts().length === 0, "the chats at rest");
  const wordsOf = (/** @type {any} */ m, /** @type {string} */ id) => archive(m).turnBodies(id).map((/** @type {any} */ t) => [t.n, t.user, t.final]);

  before(async () => {
    const dir = scratchDir("handover");
    [mine, theirs] = [join(dir, "mine"), join(dir, "theirs")];
    for (const f of [mine, theirs]) mkdirSync(f);
    up = await fakeUpstream(async (c) => {
      if (c.kind !== "anthropic") return undefined;
      asked.push(c.body);
      if (slow && JSON.stringify(c.body.messages.at(-1)).includes(slow.text)) await slow.go;
      return anthropicReply("OK", { model: "m-1" });
    });
    two = await startTwoMachines({ here: { memory: true, configure, overrides }, there: { memory: true, configure, overrides } });
  });
  after(async () => {
    await two?.stop();
    await up?.close();
  });
  beforeEach(() => {
    slow = null;
    settles = async () => {};
  });

  test("goes with nine threads two levels deep and its project, and is written there alone", async () => {
    const { folder, id } = await game();
    const threads = [];
    for (const t of ["Arena", "Crab", "Music"]) threads.push(await thread(id, t));
    for (const under of threads.slice()) for (const t of ["one", "two"]) threads.push(await thread(under, t));
    await quiet();
    const all = [id, ...threads];
    const was = Object.fromEntries(all.map((c) => [c, wordsOf(two.here, c)]));
    const status = git(folder, "status", "--porcelain=v1", "-b");

    const move = moveOver(two, nextId());
    const sheet = await move.look(id, { folder: join(theirs, "Crab game") });
    assert.deepEqual([sheet.state, sheet.sheet?.blockers], ["asked", []], JSON.stringify(sheet.error));
    assert.deepEqual([[...sheet.chats].sort(), sheet.sheet.chats.length, sheet.sheet.there.folder, sheet.given], [[...all].sort(), 10, join(theirs, "Crab game"), false]);
    assert.equal(existsSync(join(theirs, "Crab game")), false, "a sheet writes nothing there");
    // Pressed twice, it is one move.
    const [a, b] = await Promise.all([move.go(sheet.print), move.go(sheet.print)]);
    assert.deepEqual([a.transfer, b.transfer], [move.transfer, move.transfer]);
    const done = await move.until((m) => m.state === "done" || m.state === "failed", "the move's end");
    assert.deepEqual([done.state, done.given, done.error], ["done", true, null]);

    for (const c of all) {
      assert.deepEqual([two.here.app.chatOwners.awayOf(c)?.standing, two.there.app.chatOwners.awayOf(c)], ["given", null], c);
      assert.deepEqual(wordsOf(two.there, c), was[c]);
    }
    assert.deepEqual(archive(two.there).threadsOf(threads[0]).started.map((t) => String(t)).sort(), threads.slice(3, 5).sort());
    const there = join(theirs, "Crab game");
    assert.equal(git(there, "status", "--porcelain=v1", "-b"), status);
    assert.equal(git(folder, "status", "--porcelain=v1", "-b"), status, "the project here is as it was");
    assert.equal(readFileSync(join(there, "src", "crab.txt"), "utf8"), "a bigger crab\n");
    // Each thread's own worktree went beside it, and is that repository's there.
    const trees = (/** @type {string} */ at) => git(at, "worktree", "list", "--porcelain").split("\n").filter((l) => l.startsWith("branch ")).sort();
    assert.equal(trees(there).length, 10);
    assert.deepEqual(trees(there), trees(folder));
    assert.equal(readdirSync(theirs).length, 10, "and nothing is left beside them");
    for (const c of threads) assert.ok(resolve(String(archive(two.there).metaOf(c, ["cwd"])?.cwd)).startsWith(resolve(theirs)), c);
    // Written there, and here no more.
    assert.equal((await say(two.here, id, "go on")).status, 410);
    asked.length = 0;
    assert.equal((await say(two.there, id, "go on")).status, 200);
    assert.match(JSON.stringify(asked.at(-1).messages.at(-1)), /Laptop.*Workstation|Workstation.*Laptop/);
    // Nothing is kept of it but whose it is.
    await until(() => ![two.here, two.there].some((m) => existsSync(join(m.dataDir, "moves", move.transfer))), "what was kept of it gone");
    // What a page is told of it: here that it is that machine's, on the chat and on its row in the list; there where it
    // came from, and the row after the turn it followed.
    const [mine, other] = await Promise.all([two.here, two.there].map(async (m) => (await m.api(`/api/sessions/${id}/transcript`)).json()));
    assert.deepEqual([mine.away?.standing, mine.away?.to.name, mine.cameFrom, other.away, other.cameFrom?.name], ["given", "Workstation", undefined, undefined, "Laptop"]);
    const [row, ...more] = other.boundaries.filter((/** @type {any} */ b) => b.type === "machine");
    assert.deepEqual([row.id, row.afterTurn, row.from, row.to, more.length, mine.boundaries.some((/** @type {any} */ b) => b.type === "machine")], [move.transfer, 1, "Laptop", "Workstation", 0, false]);
    const list = (await (await two.here.api("/api/memory/sessions?limit=50")).json()).sessions;
    assert.deepEqual(all.map((c) => list.find((/** @type {any} */ r) => r.id === c)?.away?.standing), all.map(() => "given"));
  });

  test("waits for a thread that works, naming it, and goes once it is done", async () => {
    const { id } = await game();
    const t = await thread(id, "Arena");
    await quiet();
    /** @type {() => void} */
    let go = () => {};
    slow = { text: "draw slowly", go: new Promise((r) => (go = r)) };
    const turn = say(two.here, t, "draw slowly");
    await until(() => two.here.app.sessions.running().length > 0, "its turn");
    const move = moveOver(two, nextId());
    const sheet = await move.look(id, { folder: join(theirs, "slow") });
    await move.go(sheet.print);
    const waits = await move.until((m) => m.waits.length, "what it waits for");
    assert.deepEqual([waits.state, waits.waits.map((/** @type {any} */ w) => w.chat), waits.given], ["waiting", [t], false]);
    assert.match(waits.waits[0].words, /“Arena”: 1 turn/);
    assert.equal(two.here.app.chatOwners.awayOf(id), null, "till then it is written here");
    go();
    assert.equal((await turn).status, 200);
    assert.equal((await move.until((m) => m.state === "done" || m.state === "failed", "its end")).state, "done");
    assert.match(JSON.stringify(wordsOf(two.there, t)), /draw slowly/);
  });

  test("cancelled before it is given, nothing went: the chat is written here, and nothing stays there", async () => {
    const { id } = await game();
    /** @type {() => void} */
    let go = () => {};
    slow = { text: "think slowly", go: new Promise((r) => (go = r)) };
    const turn = say(two.here, id, "think slowly");
    await until(() => two.here.app.sessions.running().length > 0, "its turn");
    const move = moveOver(two, nextId());
    await move.go((await move.look(id, { folder: join(theirs, "never") })).print);
    await move.until((m) => m.waits.length, "what it waits for");
    const said = await move.cancel();
    assert.deepEqual([said.state, said.given], ["cancelled", false]);
    go();
    assert.equal((await turn).status, 200);
    await until(() => ![two.here, two.there].some((m) => existsSync(join(m.dataDir, "moves", move.transfer))), "what was kept of it gone");
    assert.equal(readdirSync(theirs).some((f) => f.includes("never")), false);
    assert.equal(archive(two.there).hasChain(id), false);
    assert.equal((await say(two.here, id, "go on here")).status, 200);
  });

  test("what the person said yes to is what goes: another sheet's print, or a project that changed since, is asked again", async () => {
    const { folder, id } = await game();
    const move = moveOver(two, nextId());
    const sheet = await move.look(id, { folder: join(theirs, "asked") });
    assert.equal((await move.call("POST", `/api/moves/${move.transfer}/go`, { print: "0".repeat(16) })).body.changed, true);
    // A thread since, in a worktree beside the project.
    const tree = `${folder}-side`;
    git(folder, "worktree", "add", "-q", "-b", "side", tree);
    archive(two.here).mergeMeta(id, { places: [folder, tree] });
    const r = await move.call("POST", `/api/moves/${move.transfer}/go`, { print: sheet.print });
    assert.deepEqual([r.status, r.body.changed], [409, true]);
    const again = await move.until((m) => m.state === "asked", "the sheet read anew");
    assert.notEqual(again.print, sheet.print);
    await move.cancel();
  });

  test("a thread alone, a folder with files in it and a second move of the chat are refused, each in words", async () => {
    const { id } = await game();
    const t = await thread(id, "Arena");
    await quiet();
    const alone = moveOver(two, nextId());
    const sheet = await alone.look(t, { folder: join(theirs, "alone") });
    assert.match(sheet.sheet.blockers[0].words, /“Arena” is a thread of .* and goes with it/);
    assert.equal((await alone.call("POST", `/api/moves/${alone.transfer}/go`, { print: sheet.print })).status, 409);
    await alone.cancel();

    mkdirSync(join(theirs, "full"));
    writeFileSync(join(theirs, "full", "mine.txt"), "theirs");
    const taken = moveOver(two, nextId());
    const no = await taken.look(id, { folder: join(theirs, "full") });
    assert.deepEqual(no.sheet.blockers.map((/** @type {any} */ b) => b.code), ["TAKEN"]);
    assert.equal(basename(no.sheet.there.instead), "full 2");

    /** @type {() => void} */
    let go = () => {};
    slow = { text: "hold on", go: new Promise((r) => (go = r)) };
    const turn = say(two.here, id, "hold on");
    await until(() => two.here.app.sessions.running().length > 0, "its turn");
    const yes = await taken.look(id, { folder: join(theirs, "second") });
    const other = moveOver(two, nextId());
    const too = await other.look(id, { folder: join(theirs, "third") });
    await taken.go(yes.print);
    const r = await other.call("POST", `/api/moves/${other.transfer}/go`, { print: too.print });
    assert.deepEqual([r.status, r.body.transfer], [409, taken.transfer]);
    await other.cancel();
    await taken.cancel();
    go();
    await turn;
  });

  test("a cancel while the yes is weighed ends it, and tried again twice at once it is driven once", async () => {
    const { id } = await game();
    const steps = two.there.app.moveSteps.landing;
    const { look } = steps;
    const move = moveOver(two, nextId());
    const { print } = await move.look(id, { folder: join(theirs, "twice") });
    /** @type {() => void} */
    let on = () => {};
    const held = new Promise((r) => (on = () => r(undefined)));
    let weighed = false;
    steps.look = async (...a) => {
      weighed = true;
      await held;
      return look(...a);
    };
    try {
      const yes = move.call("POST", `/api/moves/${move.transfer}/go`, { print });
      await until(() => weighed, "the yes weighed there");
      assert.equal((await move.cancel()).state, "cancelled");
      on();
      assert.equal((await yes).status, 409);
    } finally {
      steps.look = look;
    }
    await until(() => !existsSync(join(two.here.dataDir, "moves", move.transfer)), "what was kept of it gone");
    assert.equal((await say(two.here, id, "still here")).status, 200);

    /** @type {() => void} */
    let go = () => {};
    slow = { text: "one more", go: new Promise((r) => (go = r)) };
    const turn = say(two.here, id, "one more");
    await until(() => two.here.app.sessions.running().length > 0, "its turn");
    const next = moveOver(two, nextId());
    await next.go((await next.look(id, { folder: join(theirs, "twice") })).print);
    await next.until((m) => m.state === "waiting", "that it waits");
    const said = await Promise.all([next.again(), next.again(), next.again()]);
    assert.deepEqual(said.map((m) => m.given), [false, false, false]);
    await next.until((m) => m.state === "waiting", "that it waits again");
    // Another tab that looks at it anew is refused, and what is under way goes on.
    const look2 = await next.call("POST", "/api/moves", { chat: id, transfer: next.transfer, to: two.there.machine, ways: [{ url: two.there.far, fingerprint: two.remote.fingerprint }], ticket: await next.ticket(), folder: join(theirs, "other") });
    assert.equal(look2.status, 409);
    // What was asked of the other machine before a newer step changes nothing there.
    await assert.rejects(steps.land(/** @type {any} */ ({ transfer: next.transfer, from: two.here.machine }), { n: 1 }, new Uint8Array()), { code: "LATE" });
    go();
    assert.equal((await turn).status, 200);
    assert.equal((await next.until((m) => ["done", "failed"].includes(m.state), "its end")).state, "done");
    assert.match(JSON.stringify(wordsOf(two.there, id)), /still here.*one more/);
    const gone = moveOver(two, nextId());
    assert.ok((await gone.look(id, { folder: join(theirs, "thrice") })).sheet.blockers.some((/** @type {any} */ b) => b.code === "AWAY"));
    await gone.cancel();
  });

  test("a chat that began to work in another folder on the way is looked at again, and goes with that one too", async () => {
    const { folder, id } = await game();
    /** @type {() => void} */
    let go = () => {};
    slow = { text: "branch out", go: new Promise((r) => (go = r)) };
    const turn = say(two.here, id, "branch out");
    await until(() => two.here.app.sessions.running().length > 0, "its turn");
    const move = moveOver(two, nextId());
    await move.go((await move.look(id, { folder: join(theirs, "branches") })).print);
    await move.until((m) => m.state === "waiting", "that it waits");
    git(folder, "worktree", "add", "-q", "-b", "side", `${folder}-side`);
    archive(two.here).mergeMeta(id, { places: [folder, `${folder}-side`] });
    go();
    await turn;
    const no = await move.until((m) => m.state === "failed", "that it asks again");
    assert.deepEqual([no.error.code, no.given], ["CHANGED", false]);
    const sheet = await move.look(id, { folder: join(theirs, "branches") });
    assert.deepEqual([sheet.state, sheet.sheet?.blockers], ["asked", []]);
    await move.go(sheet.print);
    const end = await move.until((m) => ["done", "failed"].includes(m.state), "its end");
    assert.deepEqual([end.state, end.error], ["done", null]);
    assert.match(git(join(theirs, "branches"), "worktree", "list", "--porcelain"), /branch refs\/heads\/side/);
  });

  test("nothing stands there under the project's name before it is given, and what is gone by then is sent again", async () => {
    const { id } = await game();
    const steps = two.there.app.moveSteps.landing;
    const { open } = steps;
    const move = moveOver(two, nextId());
    const at = join(theirs, "gone");
    /** @type {boolean[]} */
    const stood = [];
    steps.open = (ticket, head, body) => {
      stood.push(existsSync(at));
      if (stood.length === 1) {
        const file = join(two.there.dataDir, "moves", move.transfer, "handover.json");
        writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), state: "landing" }));
      }
      return open(ticket, head, body);
    };
    try {
      await move.go((await move.look(id, { folder: at })).print);
      const end = await move.until((m) => m.state === "done" || m.error, "its end");
      assert.deepEqual([end.state, end.error], ["done", null]);
      assert.deepEqual(stood.slice(0, 2), [false, false]);
    } finally {
      steps.open = open;
    }
    assert.equal((await say(two.there, id, "go on")).status, 200);
    assert.equal(readFileSync(join(at, "src", "crab.txt"), "utf8"), "a bigger crab\n");
  });

  /** The folders a move brought that do not stand yet, or that do. @param {string} name */
  const standing = (name) => readdirSync(theirs).filter((f) => f.replace(/^\./, "").startsWith(name)).sort();

  test("a proof that fails leaves nothing under the project's name, and cancelled twice all that came goes", async () => {
    const { id } = await game();
    const steps = two.there.app.moveSteps.landing;
    const { ready, cancel } = steps;
    const move = moveOver(two, nextId());
    steps.ready = (ticket, head, body) => ready(ticket, { ...head, roots: head.roots.map((/** @type {any} */ r) => ({ ...r, was: null })) }, body);
    try {
      await move.go((await move.look(id, { folder: join(theirs, "unproven") })).print);
      const no = await move.until((m) => m.state === "failed", "that it fails");
      assert.equal(no.given, false);
      assert.deepEqual(standing("unproven").map((f) => f.startsWith(".")), [true]);
      // A project on its way there has that place already.
      const { id: other } = await game();
      const second = moveOver(two, nextId());
      const sheet = await second.look(other, { folder: join(theirs, "unproven") });
      assert.deepEqual(sheet.sheet.blockers.map((/** @type {any} */ b) => b.code), ["TAKEN"]);
      await second.cancel();
      // That machine lets no one in just now: what is there is said, and goes with a ticket it takes.
      steps.cancel = async () => {
        throw Object.assign(new Error("not taken"), { code: "TICKET" });
      };
      await move.cancel();
      const left = await move.until((m) => m.error, "what is left there");
      assert.deepEqual([left.state, left.error.code], ["cancelled", "TICKET"]);
      assert.match(left.error.words, /could not be taken away yet: it waits there beside .*unproven/);
      assert.equal((await say(two.here, id, "still here")).status, 200);
    } finally {
      Object.assign(steps, { ready, cancel });
    }
    await Promise.all([move.ticket(), move.ticket()].map(async (ticket) => move.call("POST", `/api/moves/${move.transfer}/cancel`, { ticket: await ticket })));
    await until(() => !standing("unproven").length && ![two.here, two.there].some((m) => existsSync(join(m.dataDir, "moves", move.transfer))), "what came gone");
  });

  test("given, a chat is opened by the machine that has it, though a folder that came was lost, or none asks for it any more", async () => {
    const steps = two.there.app.moveSteps.landing;
    const { open } = steps;
    const lost = await game();
    const move = moveOver(two, nextId());
    let times = 0;
    steps.open = (ticket, head, body) => {
      if (!times++) for (const f of standing("lost folder")) removeTreeSync(join(theirs, f));
      return open(ticket, head, body);
    };
    try {
      await move.go((await move.look(lost.id, { folder: join(theirs, "lost folder") })).print);
      const end = await move.until((m) => m.state === "done" || (m.given && m.error), "its end");
      assert.deepEqual([end.state, end.error], ["done", null]);
      assert.equal(git(join(theirs, "lost folder"), "status", "--porcelain=v1", "-b"), git(lost.folder, "status", "--porcelain=v1", "-b"));

      // Its place taken as it is opened, and the machine it came from heard of no more.
      const { id } = await game();
      const late = moveOver(two, nextId());
      const at = join(theirs, "late");
      let asks = 0;
      steps.open = async (ticket, head, body) => {
        if (asks++) throw Object.assign(new Error("nobody there"), { code: "LOST" });
        mkdirSync(at);
        writeFileSync(join(at, "mine.txt"), "in the way");
        return open(ticket, head, body);
      };
      await late.go((await late.look(id, { folder: at })).print);
      const no = await late.until((m) => m.given && m.error?.code === "LOST", "that it is asked in vain");
      assert.equal(no.state, "given");
      assert.equal(archive(two.there).hasChain(id), false);
      removeTreeSync(at);
      await until(async () => (await say(two.there, id, "go on")).status === 200, "that it opens by itself");
      assert.equal(readFileSync(join(at, "src", "crab.txt"), "utf8"), "a bigger crab\n");
      steps.open = open;
      await late.until((m) => m.state === "done", "that the first one hears of it");
    } finally {
      steps.open = open;
    }
  });

  // (fails before on Linux and macOS: yes — "git does not read the project on Workstation as it does here", naming the file)
  test("a project whose rules for line ends changed since its files were written goes, and git says the same of it there", async () => {
    const { folder, id } = await game();
    writeFileSync(join(folder, "pack.cs"), "a pack\r\n");
    utimesSync(join(folder, "pack.cs"), 1_700_000_000, 1_700_000_000);
    git(folder, "-c", "core.autocrlf=true", "add", "pack.cs");
    writeFileSync(join(folder, ".gitattributes"), "pack.cs -text\n");
    git(folder, "add", ".gitattributes");
    git(folder, "commit", "-qm", "a pack, its bytes as they are");
    const status = git(folder, "status", "--porcelain");
    assert.doesNotMatch(status, /pack\.cs/);
    const move = moveOver(two, nextId());
    await move.go((await move.look(id, { folder: join(theirs, "Pack game") })).print);
    const done = await move.until((m) => m.state === "done" || m.state === "failed", "the move's end");
    assert.deepEqual([done.state, done.error], ["done", null]);
    assert.equal(git(join(theirs, "Pack game"), "status", "--porcelain"), status);
    assert.equal(readFileSync(join(theirs, "Pack game", "pack.cs"), "utf8"), "a pack\r\n");
    asked.length = 0;
    assert.equal((await say(two.there, id, "go on")).status, 200);
    assert.doesNotMatch(JSON.stringify(asked.at(-1).messages.at(-1)), /git there did not|git here does not show/);
  });

  test("files git lists as changed on one machine alone keep no chat back: its agent is told; a Filament that cannot be asked is named", async () => {
    const { folder, id } = await game();
    const status = git(folder, "status", "--porcelain");
    const steps = two.there.app.moveSteps.landing;
    const { ready } = steps;
    /** @type {any[]} */
    const known = [];
    const other = (/** @type {any} */ said, /** @type {any} */ more) => (said.states ? { ...said, ...more, states: { project: { ...said.states.project, changed: "1 other", named: ["src/crab.txt"] } } } : said);
    try {
      steps.ready = async (ticket, head, body) => other(await ready(ticket, head, body), { knows: undefined });
      const old = moveOver(two, nextId());
      await old.go((await old.look(id, { folder: join(theirs, "Old there") })).print);
      const no = await old.until((m) => m.state === "failed", "that it fails");
      assert.deepEqual([no.given, no.error.code], [false, "UPDATE"]);
      assert.match(no.error.words, /the Filament there is too old to put right: update it there, and try again/);
      await old.cancel();
      // There git finds a file changed that it does not here, whatever it is told.
      steps.ready = async (ticket, head, body) => {
        known.push(head.known);
        return other(await ready(ticket, { ...head, known: head.known.project ? { project: ["notes.txt"] } : {} }, body), {});
      };
      const move = moveOver(two, nextId());
      await move.go((await move.look(id, { folder: join(theirs, "Told there") })).print);
      const done = await move.until((m) => m.state === "done" || m.state === "failed", "the move's end");
      assert.deepEqual([done.state, done.error], ["done", null]);
    } finally {
      steps.ready = ready;
    }
    assert.deepEqual([known[0], known.at(-1)], [{}, { project: ["src/crab.txt"] }], "it is told how git here knows them once they differ");
    assert.equal(git(join(theirs, "Told there"), "status", "--porcelain"), status);
    asked.length = 0;
    assert.equal((await say(two.there, id, "go on")).status, 200);
    const heard = JSON.stringify(asked.at(-1).messages.at(-1));
    assert.match(heard, /Git here lists these as changed, which git there did not: [^,]*Told there[^,]*crab\.txt\. They came as they were and nobody edited them/);
    assert.match(heard, /These were changed there, which git here does not show: [^,]*Told there[^,]*notes\.txt\. Say so to the person\./);
  });

  test("another version of Filament there, and a model that does not answer there, are said before anything goes", async () => {
    const { id } = await game();
    const steps = two.there.app.moveSteps.landing;
    const { look } = steps;
    try {
      steps.look = async (...a) => ({ ...(await look(...a)), wire: 99 });
      const older = moveOver(two, nextId());
      const no = await older.look(id, { folder: join(theirs, "older") });
      assert.deepEqual([no.state, no.given, no.error.words], ["failed", false, "Workstation runs another version of Filament: update the older of the two"]);
      await older.cancel();
      steps.look = async (...a) => ({ ...(await look(...a)), models: { "m-1": false } });
      const { sheet } = await moveOver(two, nextId()).look(id, { folder: join(theirs, "older") });
      assert.deepEqual([sheet.blockers, sheet.notes.filter((/** @type {any} */ x) => x.code === "MODEL")], [[], [{ code: "MODEL", words: "m-1 does not answer on Workstation: pick another model there" }]]);
      assert.equal((await say(two.here, id, "still here")).status, 200);
      assert.ok(!existsSync(join(theirs, "older")));
    } finally {
      steps.look = look;
    }
  });

  test("this machine's access there taken away: before the chat is given it stays here, after it is that machine's, and paired again the same move ends", async () => {
    const steps = two.there.app.moveSteps.landing;
    const { ready, open } = steps;
    /** Paired anew, as the person does it. */
    const again = async () => Object.assign(two, await pairMachines(two.here, two.there));
    const revoke = () => ok(two.there, "DELETE", `/api/remote/devices/${two.remote.device.id}`);
    try {
      const { id } = await game();
      const move = moveOver(two, nextId());
      const sheet = await move.look(id, { folder: join(theirs, "revoked") });
      steps.ready = async (...a) => (await revoke(), ready(...a));
      await move.go(sheet.print);
      const m = await move.until((x) => x.state === "failed", "the move refused there");
      assert.equal(m.given, false);
      assert.equal((await say(two.here, id, "still here")).status, 200);
      assert.equal((await say(two.there, id, "and there?")).status, 404);
      steps.ready = ready;
      await again();
      const back = moveOver(two, move.transfer);
      await back.again({ ticket: await back.ticket() });
      await back.until((x) => x.state === "done", "the same move, ended");

      const other = await game();
      const given = moveOver(two, nextId());
      const print = (await given.look(other.id, { folder: join(theirs, "revoked2") })).print;
      steps.open = async () => (await revoke(), Promise.reject(Object.assign(new Error("off"), { code: "LOST" })));
      await given.go(print);
      const g = await given.until((x) => x.given && x.error, "given, and not heard opened");
      assert.equal(g.state, "given");
      assert.equal((await say(two.here, other.id, "still here?")).status, 410);
      steps.open = open;
      await again();
      const on = moveOver(two, given.transfer);
      await on.again({ ticket: await on.ticket() });
      await on.until((x) => x.state === "done", "opened by the new pairing");
      assert.equal((await say(two.there, other.id, "go on")).status, 200);
      assert.equal((await say(two.here, other.id, "go on")).status, 410);
    } finally {
      Object.assign(steps, { ready, open });
    }
  });

  test("the answer that it opened lost, the chat stays that machine's, and is opened once", async () => {
    const { id } = await game();
    const steps = two.there.app.moveSteps.landing;
    const { open } = steps;
    let times = 0;
    steps.open = async (...a) => {
      const out = await open(...a);
      if (out.open && times++ < 2) throw Object.assign(new Error("the answer was lost"), { code: "LOST" });
      return out;
    };
    try {
      const move = moveOver(two, nextId());
      await move.go((await move.look(id, { folder: join(theirs, "lost") })).print);
      const asks = await move.until((m) => m.error, "the first answer lost");
      // Where what it sent is lost there, all of it goes from here once more: till that machine says it opened it, this copy stays.
      await assert.rejects(two.here.app.memory.deleteSession(id), { status: 409, message: /has not opened it yet/ });
      // …or a machine that never answers again keeps the person from it no longer than that.
      ahead = 30 * 86_400_000;
      assert.equal(two.here.app.memory.awayWhy(id, { held: true }), null);
      ahead = 0;
      assert.deepEqual([asks.state, asks.given, asks.error.words], ["given", true, "the answer was lost"]);
      assert.equal((await say(two.here, id, "go on")).status, 410);
      const cancel = await move.call("POST", `/api/moves/${move.transfer}/cancel`);
      assert.deepEqual([cancel.status, cancel.body.given], [409, true]);
      assert.equal((await move.until((m) => m.state === "done", "asked again by itself")).given, true);
      assert.equal(archive(two.there).getTurns(id).length, 1);
    } finally {
      steps.open = open;
    }
    assert.ok(await two.here.app.memory.deleteSession(id));
  });

  test("a move that failed is let go of as the chat goes by another, there as well", async () => {
    const { folder, id } = await game();
    writeFileSync(join(folder, ".env"), "KEY=1\n");
    const first = moveOver(two, nextId());
    const { ready } = two.there.app.moveSteps.landing;
    two.there.app.moveSteps.landing.ready = async () => { throw Object.assign(new Error("the drive said no"), { code: "NO" }); };
    try {
      await first.go((await first.look(id, { folder: join(theirs, "first try") })).print);
      await first.until((m) => m.state === "failed", "that it failed");
    } finally {
      two.there.app.moveSteps.landing.ready = ready;
    }
    // Into the same folder, which no other project is on its way to. Its list is kept, slow as that may be, as it is said to be done.
    const { copiers } = two.here.app.moves;
    const { call: asked } = copiers;
    copiers.call = async (/** @type {any[]} */ ...a) => (a[1].op === "keep" && (await new Promise((r) => setTimeout(r, 400))), asked(.../** @type {Parameters<typeof asked>} */ (a)));
    const second = moveOver(two, randomBytes(16).toString("hex"));
    const { sheet, print } = await second.look(id, { folder: join(theirs, "first try") });
    assert.deepEqual([sheet.blockers, sheet.files.stays.map((/** @type {any} */ s) => [s.path, s.kind, s.made]), sheet.mode], [[], [["project/.env", "secret", false]], null]);
    const other = moveOver(two, nextId());
    assert.deepEqual((await other.look((await game()).id, { folder: join(theirs, "first try") })).sheet.blockers.map((/** @type {any} */ b) => b.code), ["TAKEN"]);
    await other.cancel();
    // Nor does a machine that names the first one get its place, where it was another's.
    const { moves, moveSteps } = two.there.app;
    const third = nextId();
    moves.tickets.mint({ transfer: third, role: "landing", device: "", from: { id: "another", name: "Another" } });
    // Asked again while it says it is still at it, as a machine that moves a chat asks.
    const says = async (/** @type {any} */ head) => {
      for (;;) {
        const r = await moves.answer(/** @type {any} */ (moves.tickets.get(third)), head, new Uint8Array());
        if (!r.head.more) return r.head;
      }
    };
    const head = await says({ op: "look", n: 1, folder: join(theirs, "first try"), roots: [{ key: "project", name: "Game", kind: "project" }], replaces: [first.transfer] });
    assert.deepEqual(head.blockers.map((/** @type {any} */ b) => b.code), ["TAKEN"]);
    // Nor is a move of that machine's own let go of, whoever names it.
    const own = join(two.there.dataDir, "moves", nextId());
    mkdirSync(own);
    writeFileSync(join(own, "handover.json"), JSON.stringify({ role: "back", state: "done" }));
    const said = await says({ op: "land", n: 2, folder: join(theirs, "third"), roots: [{ key: "project", name: "Game", kind: "project" }], replaces: [basename(own)] });
    assert.deepEqual([said.replaced, existsSync(own)], [[], true], JSON.stringify(said));
    assert.equal((await says({ op: "cancel", n: 3 })).gone, true);
    removeTreeSync(own);
    // What came of the first is gone there before room is made for the second.
    const { land } = moveSteps.landing;
    /** @type {any} */
    let landed = null;
    moveSteps.landing.land = async (...a) => (landed ??= { ...(await land(...a)), left: existsSync(join(two.there.dataDir, "moves", first.transfer)) });
    await second.go(print);
    await until(() => landed, "room made there");
    moveSteps.landing.land = land;
    assert.deepEqual([landed.replaced, landed.left], [[first.transfer], false]);
    assert.equal((await second.until((m) => ["done", "failed"].includes(m.state), "its end")).state, "done");
    assert.ok(existsSync(join(two.here.dataDir, "moves-kept", `${second.transfer}.sqlite`)));
    copiers.call = asked;
    await until(() => ![two.here, two.there].some((m) => existsSync(join(m.dataDir, "moves", first.transfer))), "what was kept of the first gone");
    assert.deepEqual([(await first.call("GET", `/api/moves/${first.transfer}`)).status, readdirSync(theirs).filter((f) => f.includes("first try"))], [404, ["first try"]]);
    const row = (await (await two.there.api(`/api/sessions/${id}/transcript`)).json()).boundaries.find((/** @type {any} */ b) => b.type === "machine");
    assert.deepEqual([row.left, row.held], [[], [".env"]]);
  });

  test("a thread started as the chat is being held goes with it, and none is started once it is", async () => {
    const { folder, id } = await game();
    await quiet();
    const { sessions, chatOwners } = two.here.app;
    const start = (/** @type {string} */ title) => String(sessions.create({ cwd: folder, model: "m-1", title, thread: id }).id);
    let late = "";
    settles = async () => void (late ||= start("Late"));
    const { ready } = two.there.app.moveSteps.landing;
    /** @type {any} */
    let refused = null;
    two.there.app.moveSteps.landing.ready = (...a) => {
      try {
        start("Too late");
      } catch (e) {
        refused = e;
      }
      return ready(...a);
    };
    try {
      const move = moveOver(two, nextId());
      await move.go((await move.look(id, { folder: join(theirs, "one more") })).print);
      const end = await move.until((m) => ["done", "failed"].includes(m.state), "its end");
      assert.deepEqual([end.state, end.error, end.chats], ["done", null, [id, late]]);
    } finally {
      two.there.app.moveSteps.landing.ready = ready;
    }
    assert.deepEqual([chatOwners.awayOf(late)?.standing, archive(two.there).hasChain(late), archive(two.here).threadsOf(id).started.length], ["given", true, 1]);
    assert.deepEqual([refused?.status, /on its way/.test(refused?.message)], [409, true]);
  });
});
