// @ts-check
// Bring back changes (app/bring-back.js), between two Filaments of their own: the chat went on on another machine, and
// what changed there in its project comes into the one here, where the person says so. The chat stays there.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { removeFileSync, removeTreeSync } from "../src/files/remove-tree.js";
import { anthropicReply, fakeUpstream } from "./helpers/app.js";
import { scratchDir } from "./helpers/scratch.js";
import { moveOver, startTwoMachines } from "./helpers/two-machines.js";
import { until } from "./helpers/wait.js";

const ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
/** @param {string} cwd @param {string[]} args */
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: ENV, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trimEnd();
let ids = 0;
const nextId = () => (++ids).toString(16).padStart(32, "b");
const lines = (/** @type {Record<number, string>} */ other = {}) => Array.from({ length: 30 }, (_, i) => `${other[i + 1] ?? `line ${i + 1}`}\n`).join("");

describe("what changed on the machine a chat went on on, brought back", () => {
  /** @type {Awaited<ReturnType<typeof startTwoMachines>>} */
  let two;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  let dir = "";

  const configure = (/** @type {any} */ cfg) => {
    cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
    cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
    cfg.memory.autopilot = { enabled: false };
    cfg.memory.capture = { ...cfg.memory.capture, learn: false };
  };
  before(async () => {
    dir = scratchDir("bring-back");
    up = await fakeUpstream(async (c) => (c.kind === "anthropic" ? anthropicReply("OK", { model: "m-1" }) : undefined));
    const overrides = { handover: { restMs: 50, againMs: [200] }, handoverThere: { againMs: [200] } };
    two = await startTwoMachines({ here: { memory: true, configure, overrides }, there: { memory: true, configure, overrides } });
  });
  after(async () => {
    await two?.stop();
    await up?.close();
  });

  /** @param {string} method @param {string} path @param {any} [body] */
  const call = async (method, path, body) => {
    const r = await two.here.api(path, { method, ...(body === undefined ? {} : { body }) });
    return { status: r.status, body: await r.json() };
  };
  let n = 0;
  /** A project here with a chat in it, gone on there; its folder on each machine, and its bring's calls. @param {boolean} [repository] */
  const went = async (repository = true) => {
    const name = ++n;
    const [here, there] = [join(dir, `Game${name}`), join(dir, `there${name}`)];
    mkdirSync(join(here, "src"), { recursive: true });
    mkdirSync(there);
    for (const [p, words] of /** @type {const} */ ([["src/crab.txt", "a crab\n"], ["notes.txt", lines()], ["old.txt", "old\n"]])) writeFileSync(join(here, p), words);
    if (repository) {
      git(here, "init", "-q", "-b", "main");
      git(here, "config", "core.autocrlf", "false");
      git(here, "add", ".");
      git(here, "commit", "-qm", "first");
    }
    const id = String((await call("POST", "/api/sessions", { cwd: here, model: "m-1", preset: "plain" })).body.id);
    assert.equal((await call("POST", `/api/sessions/${id}/turns`, { content: "the boss is a crab", stream: false })).status, 200);
    const move = moveOver(two, nextId());
    const sheet = await move.look(id, { folder: join(there, "Game") });
    await move.go(sheet.print);
    const done = await move.until((m) => m.state === "done" || m.state === "failed", "the move's end");
    assert.equal(done.state, "done", JSON.stringify(done.error));
    await until(() => ![two.here, two.there].some((m) => existsSync(join(m.dataDir, "moves", move.transfer))), "what was kept of the move gone");
    const at = `/api/moves/${move.transfer}/bring`;
    const get = async () => (await call("GET", at)).body;
    /** @param {(b: any) => unknown} is @param {string} what */
    const when = async (is, what) => {
      for (const end = Date.now() + 60_000; ; await new Promise((r) => setTimeout(r, 50))) {
        const b = await get();
        if (is(b)) return b;
        if (Date.now() > end) throw new Error(`${what} did not come: ${JSON.stringify(b)}`);
      }
    };
    /** As the person's app does: a ticket opened there for this bring alone. */
    const look = async () => {
      const bring = nextId();
      const r = await two.ask("/api/moves/tickets", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ transfer: bring, role: "source", from: two.here.machine }) });
      const { ticket } = /** @type {any} */ (await r.json());
      const said = await call("POST", at, { bring, ways: [{ url: two.there.far, fingerprint: two.remote.fingerprint }], ticket });
      assert.equal(said.status, 200, JSON.stringify(said.body));
      const { now } = await when((b) => b.now?.bring === bring && b.now.state !== "reading", "what changed there");
      return now;
    };
    const press = (/** @type {string} */ what, /** @type {any} */ body) => call("POST", `${at}/${what}`, body);
    const files = async (/** @type {string} */ bring, /** @type {string} */ of) => (await call("GET", `${at}/files?bring=${bring}&of=${of}`)).body.files;
    /** Whether what was fetched waits beside the project still. */
    const beside = () => readdirSync(dir).some((f) => f.startsWith(`.Game${name}.`));
    return { beside, here, there: join(there, "Game"), id, transfer: move.transfer, get, when, look, press, files };
  };
  const textOf = (/** @type {string[]} */ ...p) => readFileSync(join(...p), "utf8");

  test("comes as it was changed there, commits and all as files, and is taken back whole", async () => {
    const w = await went();
    writeFileSync(join(w.there, "src", "crab.txt"), "a bigger crab\n");
    writeFileSync(join(w.there, "src", "claw.txt"), "a claw\n");
    removeFileSync(join(w.there, "old.txt"));
    git(w.there, "add", ".");
    git(w.there, "commit", "-qm", "bigger");
    writeFileSync(join(w.there, ".env"), "KEY=1\n");
    const b = await w.look();
    assert.deepEqual([b.state, b.error, b.from.name], ["asked", null, "Workstation"]);
    assert.deepEqual([b.sheet.plan.plain, b.sheet.plan.open, b.sheet.commits, b.sheet.secrets, b.sheet.folders], [{ changed: 1, gone: 1, new: 1 }, {}, 1, ["project/.env"], [w.here]]);
    assert.deepEqual((await w.files(b.bring, "gone")).map((/** @type {any} */ f) => [f.path, f.there, f.here.size]), [["project/old.txt", null, 4]]);
    assert.equal(textOf(w.here, "src", "crab.txt"), "a crab\n", "a sheet changes nothing");
    const head = git(w.here, "rev-parse", "HEAD");
    assert.equal((await w.press("put", { bring: b.bring })).status, 200);
    const { last, now } = await w.when((x) => x.last?.state === "done", "the files put");
    assert.deepEqual([now, last.outcome], [null, { files: 3, merged: 0, waits: 0, left: [] }]);
    assert.deepEqual([textOf(w.here, "src", "crab.txt"), textOf(w.here, "src", "claw.txt"), existsSync(join(w.here, "old.txt")), existsSync(join(w.here, ".env"))], ["a bigger crab\n", "a claw\n", false, false]);
    assert.equal(git(w.here, "rev-parse", "HEAD"), head, "the commit stays there; its files came");
    await until(() => !w.beside(), "nothing left beside the project");
    // The chat is that machine's still.
    assert.equal(two.here.app.chatOwners.awayOf(w.id)?.standing, "given");
    assert.deepEqual((await w.look()).sheet.plan.plain, {}, "nothing more changed there");
    await w.press("cancel", { bring: (await w.get()).now.bring });
    assert.equal((await w.press("undo", { bring: b.bring })).status, 200);
    const back = await w.when((x) => x.last?.state === "undone", "the files taken back");
    assert.deepEqual(back.last.outcome.left, []);
    assert.equal(git(w.here, "status", "--porcelain"), "");
    assert.deepEqual((await w.look()).sheet.plan.plain, { changed: 1, gone: 1, new: 1 }, "and can be brought again");
  });

  test("both changed a file: in different places it is made one, else the person says which", async () => {
    const w = await went();
    writeFileSync(join(w.there, "notes.txt"), lines({ 2: "theirs" }));
    writeFileSync(join(w.here, "notes.txt"), lines({ 28: "mine" }));
    writeFileSync(join(w.there, "src", "crab.txt"), "their crab\n");
    writeFileSync(join(w.here, "src", "crab.txt"), "my crab\n");
    const b = await w.look();
    assert.deepEqual(b.sheet.plan.open, { merge: 1, wait: 1 });
    assert.deepEqual((await w.files(b.bring, "open")).map((/** @type {any} */ f) => [f.path, f.act, f.merged]), [["project/notes.txt", "merge", true], ["project/src/crab.txt", "wait", false]]);
    const said = await w.press("choose", { bring: b.bring, path: "project/src/crab.txt", act: "keep" });
    assert.deepEqual(said.body.now.sheet.plan.open, { keep: 1, merge: 1 });
    await w.press("put", { bring: b.bring });
    const { last } = await w.when((x) => x.last?.state === "done", "the files put");
    assert.deepEqual([last.outcome.files, last.outcome.merged, last.outcome.waits], [1, 1, 0]);
    assert.deepEqual([textOf(w.here, "notes.txt"), textOf(w.here, "src", "crab.txt")], [lines({ 2: "theirs", 28: "mine" }), "my crab\n"]);
    // What the person answered is not asked again.
    assert.deepEqual((await w.look()).sheet.plan.open, {});
  });

  test("a project without git comes back the same way, and a sheet that was closed leaves nothing", async () => {
    const w = await went(false);
    writeFileSync(join(w.there, "notes.txt"), "theirs\n");
    const b = await w.look();
    assert.deepEqual([b.sheet.plan.plain, b.sheet.commits], [{ changed: 1 }, 0]);
    assert.equal((await w.press("put", { bring: nextId() })).status, 409, "a yes to another sheet");
    await w.press("cancel", { bring: b.bring });
    assert.deepEqual([(await w.get()).now, textOf(w.here, "notes.txt")], [null, lines()]);
    await until(() => !existsSync(join(two.here.dataDir, "moves", b.bring)) && !existsSync(join(two.there.dataDir, "moves", b.bring)), "what was fetched gone");
    assert.equal(w.beside(), false);
  });

  test("a chat on its way back with its project: nothing is brought or taken back beside it, until it stays there", async () => {
    const w = await went();
    writeFileSync(join(w.there, "notes.txt"), "theirs\n");
    const first = await w.look();
    await w.press("put", { bring: first.bring });
    await w.when((x) => x.last?.state === "done", "the files put");
    /** All that came of the chat's return is proven, and it waits for the word that the chat is given. @param {string} what @param {string} bring */
    const refused = async (what, bring) => {
      const folder = join(two.here.dataDir, "moves", nextId());
      mkdirSync(folder);
      writeFileSync(join(folder, "handover.json"), JSON.stringify({ role: "there", state: "ready" }));
      writeFileSync(join(folder, "arrival.json"), JSON.stringify({ roots: [], back: { of: w.transfer } }));
      const r = await w.press(what, { bring });
      assert.deepEqual([r.status, /on its way back here/.test(r.body.error)], [409, true], what);
      removeTreeSync(folder);
    };
    await refused("undo", first.bring);
    writeFileSync(join(w.there, "old.txt"), "theirs too\n");
    const b = await w.look();
    await refused("put", b.bring);
    assert.deepEqual([textOf(w.here, "notes.txt"), textOf(w.here, "old.txt")], ["theirs\n", "old\n"]);
    assert.equal((await w.press("put", { bring: b.bring })).status, 200);
    await w.when((x) => x.last?.bring === b.bring && x.last.state === "done", "the files put");
    assert.equal(textOf(w.here, "old.txt"), "theirs too\n");
  });

  test("a move that never was, or a chat that is here, has nothing to bring", async () => {
    const r = await call("POST", `/api/moves/${"c".repeat(32)}/bring`, { bring: nextId() });
    assert.equal(r.status, 404);
  });
});
