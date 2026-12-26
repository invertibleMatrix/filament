// @ts-check
// Rewind in place (the owner's word of 10-27: "it rewinds in place"; the Designer's design; app/sessions/rewind.js): a
// harness chat goes back to before one of the person's messages — files and conversation, the conversation alone, or
// the files alone — each file the chat's agents changed from that turn on back to how it was before, the turns kept as
// a rewound line, and Undo puts both back until the next message. Against a throwaway repository under the temp folder.
import { countedUpstream } from "./helpers/counted-upstream.js";
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { planFiles, putBack, putForward, rewindNote } from "../src/app/sessions/rewind.js";
import { ownChangesOf } from "../src/adapters/git/changes.js";
import { snapshotTree } from "../src/adapters/git/snapshot.js";
import { startApp, fakeUpstream, anthropicReply } from "./helpers/app.js";
import { removeDirs } from "./helpers/wait.js";
import { removeTreeSync } from "../src/files/remove-tree.js";
import { createTurnTree } from "../src/app/turn-tree.js";
import { wireChat, signed, use, text } from "./helpers/loop-wire.js";
import { fakeLfs, useFakeLfs } from "./helpers/fake-lfs.js";

const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
/** @param {string} cwd @param {string[]} args */
const run = (cwd, args) => execFileSync("git", args, { cwd, encoding: "utf8", env: GIT_ENV, windowsHide: true }).trim();
const toolUse = (/** @type {string} */ id, /** @type {string} */ name, /** @type {any} */ input) => ({ type: "tool_use", id, name, input });
const reply = (/** @type {any[]} */ blocks, stop = "end_turn") => anthropicReply("", { model: "brain-model", stop, blocks, usage: { input_tokens: 30, output_tokens: 7 } });
/** What the model was sent, as one string. @param {any} call */
const said = (call) => JSON.stringify(call.body?.messages || []);

test("a stale preview cannot silently change the files", () => wireChat({
  answer: (b) => JSON.stringify(b.messages.at(-1)).includes("write a pair")
    ? signed(b, use("a", "write", { path: "a1.txt", content: "mine" }), use("b", "write", { path: "b1.txt", content: "mine" }))
    : signed(b, text()),
}, async (chat) => {
  const { root, id, archive, app } = chat;
  run(root, ["init", "-q", "-b", "main"]);
  run(root, ["add", "a.txt"]);
  run(root, ["commit", "-q", "-m", "init"]);
  await chat.send("write a pair");
  const url = chat.api + "/rewind";
  const preview = async () => (await app.api(url + "?turn=1")).json();
  const first = await preview();
  assert.equal(first.files.length, 2);
  writeFileSync(join(root, "b1.txt"), "person");
  const stale = await app.api(url, { method: "POST", body: { turn: 1, what: "files", hash: first.hash } });
  assert.equal(stale.status, 409, await stale.clone().text());
  const { plan } = await stale.json();
  assert.ok(first.hash && plan.hash && plan.hash !== first.hash);
  assert.deepEqual(plan.left.map(f => f.path), ["b1.txt"]);
  assert.equal(readFileSync(join(root, "a1.txt"), "utf8"), "mine");
  const applied = await app.api(url, { method: "POST", body: { turn: 1, what: "files" } });
  assert.equal(applied.status, 200, await applied.clone().text());
  const out = await applied.json();
  assert.deepEqual(out.moved.map(f => f.path), ["a1.txt"]);
  assert.deepEqual(out.left.map(f => f.path), ["b1.txt"]);
  assert.equal(readFileSync(join(root, "b1.txt"), "utf8"), "person");
  assert.equal(existsSync(join(root, "a1.txt")), false);
  assert.match(archive.getChain(id).meta.rewind.note, /b1.txt/);
}));

test("the live card and Undo withdraw a command claim when a writer records late", () => wireChat({
  answer: (b) => JSON.stringify(b.messages.at(-1)).includes("generate a file")
    ? signed(b, use("make", "bash", { command: `node -e "require('fs').writeFileSync('generated.txt', 'kept')"` }))
    : signed(b, text()),
}, async (chat) => {
  const { root, id, archive, app } = chat;
  run(root, ["init", "-q", "-b", "main"]);
  run(root, ["add", "a.txt"]);
  run(root, ["commit", "-q", "-m", "init"]);
  const later = archive.chainForKey("late", { cwd: root + "-other", client: "harness", model: "m" });
  const { turnId } = archive.beginTurn(later.id, { requestId: "later", model: "m", upstream: "u", userMessage: { role: "user", content: "go" } });
  await chat.send("generate a file");
  const [row] = archive.roundChanges(id);
  const [request] = archive.turnBodies(id)[0].requestIds;
  const card = async () => (await (await app.api("/api/runs/" + request + "/changes?first=20")).json()).whole;
  const paths = (whole) => [whole.files.map((f) => f.path), whole.during.map((f) => f.path)];
  assert.deepEqual(paths(await card()), [["generated.txt"], []]);
  const memory = app.app.memory;
  const roundsOf = memory.roundsOf.bind(memory);
  memory.roundsOf = (...args) => {
    const read = roundsOf(...args);
    memory.roundsOf = roundsOf;
    archive.addRoundChange(turnId, { ...row, command: false, own: ["generated.txt"] });
    archive.deleteChain(later.id);
    return read;
  };
  const applied = await app.api(chat.api + "/rewind", { method: "POST", body: { turn: 1, what: "files" } });
  assert.equal(applied.status, 409, await applied.clone().text());
  assert.deepEqual(paths(await card()), [[], ["generated.txt"]]);
  const plan = await (await app.api(chat.api + "/rewind?turn=1")).json();
  assert.deepEqual([plan.files, plan.left.map((f) => f.path)], [[], ["generated.txt"]]);
  assert.equal(readFileSync(join(root, "generated.txt"), "utf8"), "kept");
}));

for (const during of [false, true]) test("archiving a writer " + (during ? "during" : "after") + " a command never gives another chat its files", () => wireChat({
  answer: (b) => JSON.stringify(b.messages.at(-1)).includes("make a note")
    ? signed(b, use("w", "write", { path: "writer.txt", content: "other chat\n" }))
    : signed(b, text()),
}, async (chat) => {
  run(chat.root, ["init", "-q", "-b", "main"]);
  run(chat.root, ["add", "a.txt"]);
  run(chat.root, ["commit", "-q", "-m", "init"]);
  /** @param {string} path @param {any} [body] */
  const api = async (path, body = undefined, method = body ? "POST" : "GET") => {
    const r = await chat.app.api(path, { method, body });
    assert.equal(r.status, 200, r.ok ? undefined : await r.text());
    return r.json();
  };
  const { id, archive, app } = chat;
  await chat.send("check the build");
  const [{ id: turnId }] = archive.getTurns(id);
  const tree = createTurnTree({ root: chat.root, memory: app.app.memory, chainId: id, turnId, turnNo: 1 });
  if (during) await tree.begin();
  const writer = await api("/api/sessions", { cwd: chat.root, model: "agent/brain-model", preset: "plain", settings: { loop: { permissions: "auto" } } });
  const where = "/api/sessions/" + writer.id;
  const closeWriter = () => api(where + "/settings", { patch: { display: { archived: true } } }, "PATCH");
  if (!during) await tree.begin();
  await api(where + "/turns", { content: "make a note", stream: false });
  if (during) await closeWriter();
  const { rows } = await tree.take(1, { command: true });
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].own, []);
  assert.equal(rows[0].commandAlone, undefined);
  const changes = "/api/memory/sessions/" + id + "/changes?turn=1";
  const preview = "/api/sessions/" + id + "/rewind?turn=1";
  const paths = (files) => files.map((f) => f.path);
  const before = await api(changes);
  assert.deepEqual([paths(before.files), paths(before.during)], [[], ["writer.txt"]]);
  if (!during) await closeWriter();
  assert.ok(app.app.memory.placesAlone(id, [rows[0].place]).has(rows[0].place));
  await chat.restart();
  const after = await api(changes);
  const plan = await api(preview);
  const apply = await chat.app.api("/api/sessions/" + id + "/rewind", { method: "POST", body: { turn: 1, what: "files" } });
  assert.deepEqual({
    files: paths(after.files), during: paths(after.during), restoring: paths(plan.files), left: paths(plan.left),
    status: apply.status, kept: existsSync(join(chat.root, "writer.txt")),
  }, { files: [], during: ["writer.txt"], restoring: [], left: ["writer.txt"], status: 409, kept: true });
  assert.equal(readFileSync(join(chat.root, "writer.txt"), "utf8"), "other chat\n");
}));

describe("protect work in a shared repository", () => {
  /** @param {(o: { root: string, rounds: any[], file: string }) => Promise<void>} check */
  const replay = async (check) => {
    const root = mkdtempSync(join(tmpdir(), "filament-rewind-share-"));
    try {
      run(root, ["init", "-q", "-b", "main"]);
      const file = join(root, "first.txt");
      writeFileSync(file, "original\n");
      run(root, ["add", "."]);
      run(root, ["commit", "-q", "-m", "init"]);
      /** @type {any[]} */
      const rounds = [];
      const tree = createTurnTree({ root, memory: { recordRoundChange: (_, r) => rounds.push(r) }, chainId: "first", turnId: 1, turnNo: 1 });
      await tree.begin();
      writeFileSync(file, "first\n");
      await tree.take(1, { own: [file] });
      assert.equal(rounds.length, 1);
      await check({ root, rounds, file });
    } finally {
      await removeDirs(root);
    }
  };

  test("a coding agent's second turn does not hide an edit between turns", () => replay(async ({ rounds, root, file }) => {
    writeFileSync(file, "other chat\n");
    const gap = await snapshotTree(root, { name: "gap" });
    writeFileSync(file, "other chat\nmy edit\n");
    const last = await snapshotTree(root, { name: "again" });
    assert.ok(gap.ok && last.ok);
    const plan = await planFiles([{ ...rounds[0], turn: 1 }, { ...rounds[0], turn: 2, before: gap.at, after: last.at, base: "last" }]);
    assert.deepEqual([plan.files, plan.left.map((f) => f.path)], [[], ["first.txt"]]);
  }));

  // (fails before: yes — what an Apply brought in was neither put back nor named)
  test("what an Apply brought in stays, said so, save where a round's snapshots hold it", () => replay(async ({ rounds, root }) => {
    const apply = { ...rounds[0], round: null, agent: "sa_1", before: null, after: null, base: "apply", own: ["brought.txt"] };
    writeFileSync(join(root, "brought.txt"), "from a helper\n");
    const kept = await planFiles([...rounds, apply]);
    assert.deepEqual([kept.files.map((f) => f.path), kept.left.map((f) => [f.path, f.why])], [["first.txt"], [["brought.txt", "Brought in from a helper’s copy. Kept."]]]);
    const later = await snapshotTree(root, { name: "after-apply" });
    assert.ok(later.ok);
    const held = await planFiles([...rounds, apply, { ...rounds[0], round: 2, before: rounds[0].after, after: later.at, base: "round", own: ["brought.txt"] }]);
    assert.deepEqual([held.files.map((f) => f.path).sort(), held.left], [["brought.txt", "first.txt"], []]);
  }));

  test("a path another chat named in a single step's window is kept and an unrelated nested repository does not block Undo", () => replay(async ({ rounds, root, file }) => {
    const shared = await planFiles([{ ...rounds[0], met: [{ own: ["first.txt"], command: false, before: null, after: null }] }]);
    assert.deepEqual([shared.files, shared.left.map((f) => f.path)], [[], ["first.txt"]]);
    const nested = join(root, "nested");
    mkdirSync(nested);
    run(nested, ["init", "-q"]);
    const back = await putBack(await planFiles(rounds), { name: "nested/before" });
    assert.ok(back.ok, !back.ok ? back.error : "");
    assert.equal(readFileSync(file, "utf8"), "original\n");
    assert.equal(existsSync(join(nested, ".git")), true);
  }));

  // (fails before: yes — the review of ea5e73420: the test above put back no file in what the folder's snapshot leaves
  // out, and a rewind with no stage never read what it left out before then)
  test("a rewind whose file lies in a nested repository the folder's snapshot leaves out is refused, nothing moved", () => replay(async ({ rounds, root }) => {
    const nested = join(root, "nested");
    mkdirSync(nested);
    run(nested, ["init", "-q"]);
    writeFileSync(join(nested, "x.txt"), "the nested repository's\n");
    const plan = { files: [{ place: rounds[0].place, path: "nested/x.txt", oldPath: null, from: rounds[0].before, kind: /** @type {const} */ ("changed"), paths: ["nested/x.txt"], expected: [undefined] }], left: [], outside: [], cannot: [], errors: [] };
    const back = await putBack(plan, { name: "nested/left-out" });
    assert.deepEqual(back, { ok: false, error: "The snapshot left out files in " + rounds[0].place });
    assert.equal(readFileSync(join(nested, "x.txt"), "utf8"), "the nested repository's\n");
  }));

  // (fails before: yes — the snapshot of the turn's start leaves an ignored file out, so once the turn stopped ignoring
  // it the file read as new since, and the rewind deleted it)
  test("a file that was ignored as the turn began is no new file: it stays, and the rewind says why", () => replay(async ({ root }) => {
    writeFileSync(join(root, ".gitignore"), "*.local\nbuild/\n");
    run(root, ["add", ".gitignore"]);
    run(root, ["commit", "-q", "-m", "ignore"]);
    writeFileSync(join(root, "keys.local"), "mine\n");
    mkdirSync(join(root, "build"));
    writeFileSync(join(root, "build", "out.txt"), "built\n");
    /** @type {any[]} */
    const rounds = [];
    const tree = createTurnTree({ root, memory: { recordRoundChange: (_, r) => rounds.push(r) }, chainId: "first", turnId: 2, turnNo: 2 });
    await tree.begin();
    writeFileSync(join(root, ".gitignore"), "logs/\n");
    writeFileSync(join(root, "made.txt"), "new\n");
    for (const p of ["keys.local", "build/out.txt"]) writeFileSync(join(root, p), "changed\n");
    await tree.take(1, { own: [".gitignore", "made.txt", "keys.local", "build/out.txt"].map((p) => join(root, p)) });
    const plan = await planFiles(rounds);
    assert.deepEqual(plan.files.map((f) => [f.path, f.kind]).sort(), [[".gitignore", "changed"], ["made.txt", "deleted"]]);
    assert.deepEqual(plan.cannot.map((c) => c.path).sort(), ["build/out.txt", "keys.local"]);
    assert.match(plan.cannot[0].why, /ignored/);
    const back = await putBack(plan, { name: "ignored/before" });
    assert.ok(back.ok, !back.ok ? back.error : "");
    assert.deepEqual([existsSync(join(root, "made.txt")), readFileSync(join(root, "keys.local"), "utf8"), readFileSync(join(root, "build", "out.txt"), "utf8")], [false, "changed\n", "changed\n"]);
  }));

  // (fails before: yes — a filter that failed had the pointer git stores written over the file)
  test("a file Git LFS keeps goes back whole, or nothing moves where its filter fails", async () => {
    /** @type {string[]} */
    const made = [];
    const root = mkdtempSync(join(tmpdir(), "filament-rewind-lfs-"));
    try {
      const lfs = fakeLfs(made);
      run(root, ["init", "-q", "-b", "main"]);
      run(root, ["config", "core.autocrlf", "false"]);
      useFakeLfs(root, lfs);
      const file = join(root, "hero.bin");
      writeFileSync(join(root, ".gitattributes"), "*.bin filter=lfs -text\n");
      writeFileSync(file, "the first picture\n");
      run(root, ["add", "."]);
      run(root, ["commit", "-q", "-m", "init"]);
      /** @type {any[]} */
      const rounds = [];
      const tree = createTurnTree({ root, memory: { recordRoundChange: (_, r) => rounds.push(r) }, chainId: "first", turnId: 1, turnNo: 1 });
      await tree.begin();
      writeFileSync(file, "the second picture\n");
      await tree.take(1, { own: [file] });
      const plan = await planFiles(rounds);
      assert.deepEqual(plan.files.map((f) => f.path), ["hero.bin"]);
      run(root, ["config", "filter.lfs.process", lfs.process.replace("/store\"", "/gone\"")]);
      const no = await putBack(plan, { name: "lfs/failed" });
      assert.equal(no.ok, false);
      assert.equal(readFileSync(file, "utf8"), "the second picture\n");
      run(root, ["config", "--unset", "filter.lfs.process"]);
      run(root, ["config", "filter.lfs.required", "false"]);
      const none = await putBack(await planFiles(rounds), { name: "lfs/none" });
      assert.equal(none.ok, false, "no filter to bring it back");
      assert.equal(readFileSync(file, "utf8"), "the second picture\n");
      useFakeLfs(root, lfs);
      const back = await putBack(await planFiles(rounds), { name: "lfs/back" });
      assert.ok(back.ok, !back.ok ? back.error : "");
      assert.equal(readFileSync(file, "utf8"), "the first picture\n");
    } finally {
      await removeDirs(root, ...made);
    }
  });

  test("an old command with no proof of isolation stays separate in an empty chat list", () => replay(async ({ rounds }) => {
    const plan = await planFiles([{ ...rounds[0], own: [], command: true }], { alone: new Set([rounds[0].place]) });
    assert.deepEqual([plan.files.length, plan.left.map((f) => f.path)], [0, ["first.txt"]]);
  }));

  test("a later command snapshot cannot hide another writer's edit to a named file", () => replay(async ({ rounds, root, file }) => {
    writeFileSync(file, "later\n");
    writeFileSync(join(root, "another.txt"), "new\n");
    const snap = await snapshotTree(root, { name: "later" });
    assert.ok(snap.ok);
    const after = { ...rounds[0], round: 2, before: rounds[0].after, after: snap.at, own: [], command: true };
    const changes = await ownChangesOf([...rounds, after]);
    assert.deepEqual(changes.during.map(f => f.path).sort(), ["another.txt", "first.txt"]);
    assert.equal(changes.files.find(f => f.path === "first.txt")?.also, true);
    const plan = await planFiles([...rounds, after]);
    assert.deepEqual([plan.files.length, plan.left.map((f) => f.path).sort()], [0, ["another.txt", "first.txt"]]);
  }));

  for (const command of [true, false]) test("a different writer between two edits stays safe during " + (command ? "a command" : "an unrelated write"), () => replay(async ({ rounds, root, file }) => {
    const first = rounds[0];
    writeFileSync(file, "from another chat\n");
    writeFileSync(join(root, "second.txt"), "mine\n");
    const middle = await snapshotTree(root, { name: "middle" });
    assert.ok(middle.ok);
    writeFileSync(file, "from another chat\nand my update\n");
    const last = await snapshotTree(root, { name: "last" });
    assert.ok(last.ok);
    const plan = await planFiles([
      first,
      { ...first, round: 2, before: first.after, after: middle.at, own: ["second.txt"], command },
      { ...first, round: 3, before: middle.at, after: last.at },
    ]);
    assert.deepEqual([plan.files.map((f) => f.path), plan.left.map((f) => f.path)], [["second.txt"], ["first.txt"]]);
    const back = await putBack(plan, { name: "guard/middle" });
    assert.ok(back.ok, !back.ok ? back.error : "");
    assert.equal(readFileSync(file, "utf8"), "from another chat\nand my update\n");
    assert.equal(existsSync(join(root, "second.txt")), false);
  }));

  test("an edit between the plan and the backup cancels the rewind", () => replay(async ({ rounds, file }) => {
    const plan = await planFiles(rounds);
    assert.equal(plan.files.length, 1);
    writeFileSync(file, "later\n");
    const done = await putBack(plan, { name: "check/before" });
    assert.equal(done.ok, false);
    assert.equal(readFileSync(file, "utf8"), "later\n");
  }));

  test("Undo after a rewind refuses to overwrite a newer edit", () => replay(async ({ rounds, file }) => {
    const done = await putBack(await planFiles(rounds), { name: "undo/before" });
    assert.ok(done.ok, !done.ok ? done.error : "");
    assert.equal(readFileSync(file, "utf8"), "original\n");
    writeFileSync(file, "later\n");
    const undo = await putForward(done.spots, done.places);
    assert.equal(undo.ok, false);
    assert.equal(readFileSync(file, "utf8"), "later\n");
  }));
});

describe("rewind in place, against a real Filament", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Awaited<ReturnType<typeof startApp>>} */
  let shim;
  /** @type {string} */
  let root;
  /** The model's requests with tools, in order. @type {any[]} */
  const calls = [];
  before(async () => {
    root = mkdtempSync(join(tmpdir(), "filament-rewind-"));
    run(root, ["init", "-q", "-b", "main"]);
    // The repository's own line endings, whatever the machine's git says: a file comes back with the ones it had.
    run(root, ["config", "core.autocrlf", "false"]);
    writeFileSync(join(root, "a.txt"), "one\n");
    writeFileSync(join(root, "c.txt"), "keep\n");
    run(root, ["add", "."]);
    run(root, ["commit", "-q", "-m", "init"]);
    up = await countedUpstream(async (call) => {
      if (call.kind !== "anthropic") return undefined;
      if (!call.body?.tools?.length) return anthropicReply("A rewind chat", { model: "brain-model" });
      calls.push(call);
      const all = said(call);
      const answered = (/** @type {string} */ id) => all.includes(`"tool_use_id":"${id}"`);
      const last = JSON.stringify(call.body.messages.at(-1));
      // A file is read before it is written over, as the loop asks.
      if (last.includes("turn one")) return reply([toolUse(`r1-${calls.length}`, "read", { path: "a.txt" })], "tool_use");
      if (/"tool_use_id":"r1-\d+"/.test(last)) return reply([toolUse(`w1-${calls.length}`, "write", { path: "a.txt", content: "one\ntwo\n" })], "tool_use");
      if (last.includes("turn two") && !answered("w2")) return reply([toolUse("w2", "write", { path: "new.txt", content: "fresh\n" }), toolUse("b2", "bash", { command: `node -e "require('fs').unlinkSync('c.txt')"` })], "tool_use");
      if (last.includes("turn three") && !answered("e3")) return reply([toolUse("e3", "edit", { path: "a.txt", edits: [{ oldText: "two", newText: "three" }] })], "tool_use");
      return reply([{ type: "text", text: "Done." }]);
    });
    shim = await startApp({
      memory: true,
      configure: (cfg) => {
        cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
        cfg.routes = [{ match: "brain-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
        cfg.memory.autopilot = { enabled: false };
        cfg.agentLoop = { enabled: true, permissions: "auto", roots: [root], readerModel: "" };
      },
    });
  });
  after(async () => {
    await shim.stop();
    await up.close();
    await removeDirs(shim.dataDir, root);
  });
  /** @param {string} id @param {string} content */
  const turn = async (id, content) => {
    const r = await shim.api(`/api/sessions/${encodeURIComponent(id)}/turns`, { method: "POST", body: { content, stream: false } });
    if (r.status !== 200) assert.fail(`HTTP ${r.status}: ${await r.text()}`);
    return r.json();
  };
  /** @param {string} id */
  const doc = async (id) => (await shim.api(`/api/sessions/${encodeURIComponent(id)}/transcript`)).json();
  const file = (/** @type {string} */ name) => (existsSync(join(root, name)) ? readFileSync(join(root, name), "utf8") : null);
  const disk = () => ({ a: file("a.txt"), c: file("c.txt"), fresh: file("new.txt") });
  /** @param {string} id @param {any} body */
  const rewind = (id, body) => shim.api(`/api/sessions/${encodeURIComponent(id)}/rewind`, { method: "POST", body });
  /** @param {string} id */
  const undo = (id) => shim.api(`/api/sessions/${encodeURIComponent(id)}/rewind/undo`, { method: "POST", body: {} });

  // (fails before: yes — there was no rewind: the routes answered 404, and nothing put a chat's files back in place)
  test("the preview names each file with how it goes back; the files go back, the conversation stays, and Undo puts them as they were", async () => {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "agent/brain-model", preset: "plain", title: "Rewind (safe to delete)" } });
    assert.equal(r.status, 200, await r.clone().text());
    const id = (await r.json()).id;
    await turn(id, "turn one");
    await turn(id, "turn two");
    await turn(id, "turn three");
    assert.deepEqual(disk(), { a: "one\nthree\n", c: null, fresh: "fresh\n" });

    const p = await (await shim.api(`/api/sessions/${encodeURIComponent(id)}/rewind?turn=2`)).json();
    assert.deepEqual(
      p.files.map((/** @type {any} */ f) => [f.path, f.kind]).sort(),
      [
        ["a.txt", "changed"],
        ["c.txt", "restored"],
        ["new.txt", "deleted"],
      ],
      JSON.stringify(p),
    );
    assert.deepEqual([p.left, p.outside, p.cannot, p.errors], [[], [], [], []]);
    assert.deepEqual(disk(), { a: "one\nthree\n", c: null, fresh: "fresh\n" }, "a preview moves nothing");

    // The conversation is no longer rewound: an older page or phone that asks for it is refused, nothing moved.
    for (const what of ["both", "conversation", "everything"]) assert.equal((await rewind(id, { turn: 2, what })).status, 400, what);
    assert.deepEqual(disk(), { a: "one\nthree\n", c: null, fresh: "fresh\n" });
    const done = await rewind(id, { turn: 2, what: "files", hash: p.hash });
    assert.equal(done.status, 200, await done.clone().text());
    const out = await done.json();
    assert.deepEqual([out.turn, out.what, out.files, out.undoable], [2, "files", 3, true]);
    assert.deepEqual(disk(), { a: "one\ntwo\n", c: "keep\n", fresh: null }, "each file as it was before turn 2");
    const d = await doc(id);
    assert.deepEqual([d.rewind.turn, d.rewind.what, d.rewind.files], [2, "files", 3]);
    assert.deepEqual(d.turns.filter((/** @type {any} */ t) => t.rewound), [], "the conversation keeps its turns");

    const back = await undo(id);
    assert.equal(back.status, 200, await back.clone().text());
    assert.deepEqual(disk(), { a: "one\nthree\n", c: null, fresh: "fresh\n" }, "Undo: the files as they stood before the rewind");
    const d2 = await doc(id);
    assert.equal(d2.rewind, undefined);
    assert.equal((await undo(id)).status, 409, "nothing to undo twice");

    // Put back again, then a message: Undo is over.
    assert.equal((await rewind(id, { turn: 2, what: "files" })).status, 200);
    await turn(id, "after it");
    assert.equal((await doc(id)).rewind, undefined);
    assert.equal((await undo(id)).status, 409, "Undo lasts until the next message");
  });

  // (fails before: yes)
  test("the conversation stays, and the agent is told with the next message", async () => {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "agent/brain-model", preset: "plain", title: "Rewind sides (safe to delete)" } });
    const id = (await r.json()).id;
    writeFileSync(join(root, "a.txt"), "one\n");
    await turn(id, "turn one");
    assert.equal(file("a.txt"), "one\ntwo\n");
    const filesOnly = await (await rewind(id, { turn: 1, what: "files" })).json();
    assert.equal(filesOnly.files, 1);
    assert.equal(file("a.txt"), "one\n");
    assert.deepEqual((await doc(id)).turns.filter((/** @type {any} */ t) => t.rewound), [], "the conversation stays");
    const before = calls.length;
    await turn(id, "go on");
    const sent = JSON.stringify(calls[before].body.messages.at(-1));
    assert.match(sent, /\[Filament: the person put the files back to how they were before their message of turn 1; .*a\.txt/);
    const d = await doc(id);
    assert.equal(d.turns.at(-1).rewindNote, true, "the row says the line rode with it");
    assert.equal((await rewind(id, { turn: 1, what: "files" })).status, 409, "nothing left to put back");

  });

  // (fails before: yes — a second rewind before any message put its record in the first's place, and the first's note
  // went with it: the agent never heard of the turns the first took out)
  test("two rewinds before a message: the message says what each did, oldest first", async () => {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "agent/brain-model", preset: "plain", title: "Two rewinds (safe to delete)" } });
    const id = (await r.json()).id;
    writeFileSync(join(root, "a.txt"), "one\n");
    for (const words of ["turn one", "turn two"]) await turn(id, words);
    assert.equal((await rewind(id, { turn: 2, what: "files" })).status, 200);
    assert.equal((await rewind(id, { turn: 1, what: "files" })).status, 200);
    const at = calls.length;
    await turn(id, "go on");
    const sent = JSON.stringify(calls[at].body.messages.at(-1));
    const first = sent.indexOf("before their message of turn 2;");
    const second = sent.indexOf("before their message of turn 1;");
    assert.ok(first >= 0 && second > first, sent);
    assert.equal((await doc(id)).turns.at(-1).rewindNote, true, "the row says the word rode with it");
  });

  // (fails before: yes — the second rewind's record took the first's place: its files could not come back)
  test("two rewinds before a message: Undo takes the second back, then the first", async () => {
    const r = await shim.api("/api/sessions", { method: "POST", body: { cwd: root, model: "agent/brain-model", preset: "plain", title: "Two undos (safe to delete)" } });
    const id = (await r.json()).id;
    writeFileSync(join(root, "a.txt"), "one\n");
    await turn(id, "turn one");
    await turn(id, "turn two");
    const both = () => [file("a.txt"), file("new.txt")];
    assert.deepEqual(both(), ["one\ntwo\n", "fresh\n"]);
    assert.equal((await rewind(id, { turn: 2, what: "files" })).status, 200);
    assert.equal((await rewind(id, { turn: 1, what: "files" })).status, 200);
    assert.deepEqual(both(), ["one\n", null]);
    const undo = async () => shim.api(`/api/sessions/${id}/rewind/undo`, { method: "POST", body: {} });
    const second = await (await undo()).json();
    assert.deepEqual([second.turn, second.standing?.turn, second.standing?.what], [1, 2, "files"]);
    const stands = await doc(id);
    assert.deepEqual([stands.rewind?.turn, both()], [2, ["one\ntwo\n", null]]);
    const first = await undo();
    assert.equal(first.status, 200, await first.clone().text());
    assert.deepEqual([both(), (await doc(id)).rewind ?? null], [["one\ntwo\n", "fresh\n"], null]);
    assert.equal((await undo()).status, 409);
    const at = calls.length;
    await turn(id, "go on");
    assert.doesNotMatch(JSON.stringify(calls[at].body.messages.at(-1)), /the person (rewound|put the files back)/);
  });

  test("the note's words: none where no file moved", () => {
    assert.equal(rewindNote({ turn: 3, spots: [] }), null);
  });
});

describe("the page's words for a rewind", () => {
  test("the line, by who rewound and what went back; each file's act; the note on the next message", async () => {
    const { lineWords, filesLineWords, fileWords, rewoundRow, filesRewoundRow } = await import("../src/ui/harness/conversation/rewound.js");
    const { deliveredWords } = await import("../src/ui/harness/conversation/turn.js");
    assert.equal(lineWords({ from: 5, to: 7, by: "harness", what: "both" }, 5), "↺ You rewound turns 5–7 and their files");
    assert.equal(lineWords({ from: 5, to: 5, by: "harness", what: "conversation" }, 5), "↺ You rewound turn 5 · the files kept their changes");
    assert.equal(lineWords({ from: 5, to: 7, by: "h:z", clientLabel: "OpenCode" }, 5), "↺ Turns 5–7 were rewound in OpenCode");
    assert.equal(filesLineWords(4, 5), "↺ You put 4 files back as they were before turn 5");
    assert.equal(filesLineWords(1, 5), "↺ You put 1 file back as it was before turn 5");
    assert.deepEqual(
      ["changed", "deleted", "restored", "renamed"].map((kind) => fileWords({ kind }, 5)),
      ["changed back", "deleted — new since turn 5", "brought back — deleted since turn 5", "renamed back"],
    );
    assert.equal(deliveredWords({ deliveries: 1, rewindNote: true }), "with word of your rewind");
    assert.equal(deliveredWords({ deliveries: 2, rewindNote: true, shellExits: 1 }), "with word of your rewind and 1 background shell exit");

    /** @type {any[]} */
    const made = [];
    const mk = (/** @type {string} */ tag, /** @type {any} */ attrs = {}, /** @type {any[]} */ ...kids) => {
      const node = { tag, attrs, kids: kids.filter(Boolean) };
      made.push(node);
      return node;
    };
    let undone = 0;
    let shown = 0;
    const row = rewoundRow({ n: 5, userText: "Add retries to the upload client", rewound: { from: 5, to: 7, line: "r1", by: "harness", what: "both" } }, { chainId: "c1" }, { h: mk, show: () => shown++ });
    const buttons = made.filter((n) => n.tag === "button");
    assert.deepEqual(buttons.map((b) => b.kids[0]), ["Show them", "Open as a fork"]);
    assert.equal(/** @type {any} */ (row).attrs.title, "From “Add retries to the upload client”");
    buttons[0].attrs.onclick();
    assert.equal(shown, 1);
    made.length = 0;
    filesRewoundRow({ turn: 5, files: 1 }, { h: mk, undo: () => undone++ });
    assert.deepEqual(made.filter((n) => n.tag === "button").map((b) => b.kids[0]), ["Undo"]);
  });
});

describe("a rewind's files where a link stands in the way", () => {
  // (fails before: yes — the bug hunt of 10-30, GIT-2: a file whose folder had become a link out of the repository —
  // a junction on Windows, which git reads through — was put back through it, the file outside written over; Undo
  // wrote through one the same way)
  test("a file whose folder became a link out of the repository is not put back, said so; a write through one is refused, nothing moved", async (t) => {
    const base = mkdtempSync(join(tmpdir(), "filament-rewind-link-"));
    const dir = join(base, "repo");
    const outside = join(base, "outside");
    mkdirSync(join(dir, "sub"), { recursive: true });
    mkdirSync(outside);
    const read = (/** @type {string} */ p) => readFileSync(p, "utf8");
    try {
      run(dir, ["init", "-q", "-b", "main"]);
      run(dir, ["config", "core.autocrlf", "false"]);
      writeFileSync(join(dir, "a.txt"), "one\n");
      writeFileSync(join(dir, "sub", "file.txt"), "v1\n");
      run(dir, ["add", "."]);
      run(dir, ["commit", "-q", "-m", "init"]);
      const place = run(dir, ["rev-parse", "--show-toplevel"]);
      // A turn that changed both, between its round's snapshots.
      const before = await snapshotTree(dir, { name: "t/1-before" });
      writeFileSync(join(dir, "a.txt"), "one\ntwo\n");
      writeFileSync(join(dir, "sub", "file.txt"), "v2\n");
      const after = await snapshotTree(dir, { name: "t/1-1" });
      /** @type {any[]} */
      const rounds = [{ place, round: 1, agent: "", before: before.at, after: after.at, base: "round", own: ["a.txt", "sub/file.txt"], command: false, turn: 1 }];
      // Since: its folder is a link to one outside the repository, whose file is someone else's.
      removeTreeSync(join(dir, "sub"));
      writeFileSync(join(outside, "file.txt"), "someone's, outside\n");
      try {
        symlinkSync(outside, join(dir, "sub"), "junction");
      } catch (/** @type {any} */ e) {
        return t.skip(`no link can be made here (${e.code})`);
      }
      const plan = await planFiles(rounds);
      assert.deepEqual(plan.files.map((f) => [f.path, f.kind]), [["a.txt", "changed"]]);
      assert.deepEqual(plan.cannot, [{ place, path: "sub/file.txt", why: "a folder on its way is a link out of the project, which Filament leaves to you" }]);
      const done = await putBack(plan, { name: "t/rewind" });
      assert.ok(done.ok, !done.ok ? done.error : "");
      assert.deepEqual([read(join(dir, "a.txt")), read(join(outside, "file.txt"))], ["one\n", "someone's, outside\n"]);
      // Undo's write, of a file a rewind moved before its folder became a link: refused before anything moves.
      const undo = await putForward([{ place, path: "a.txt" }, { place, path: "sub/file.txt" }], [{ place, pre: String(after.at) }]);
      assert.deepEqual(undo, { ok: false, error: "sub/file.txt: a folder on its way is a link out of the project, which Filament leaves to you" });
      assert.deepEqual([read(join(dir, "a.txt")), read(join(outside, "file.txt"))], ["one\n", "someone's, outside\n"], "nothing moved");
    } finally {
      // The link goes as a link, never followed.
      try {
        unlinkSync(join(dir, "sub"));
      } catch {}
      await removeDirs(base);
    }
  });
});
