// @ts-check
// Continue here (app/chat-calling.js), between two Filaments of their own: the copy a chat left behind asks the machine
// the chat went on on for it. That one has no way into this one, and needs none: its calls come over the line held here.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { callSteps } from "../src/app/chat-calling.js";
import { anthropicReply, fakeUpstream } from "./helpers/app.js";
import { scratchDir } from "./helpers/scratch.js";
import { moveOver, startTwoMachines } from "./helpers/two-machines.js";
import { until } from "./helpers/wait.js";

let ids = 0;
const nextId = () => (++ids).toString(16).padStart(32, "e");
const put = (/** @type {string} */ folder, /** @type {Record<string, string | Buffer>} */ files) => {
  for (const [p, words] of Object.entries(files)) {
    mkdirSync(join(folder, p, ".."), { recursive: true });
    writeFileSync(join(folder, p), words);
  }
};
const textOf = (/** @type {string[]} */ ...p) => readFileSync(join(...p), "utf8");

// (fails before: yes — any transfer's sheet was read, and its move cancelled, by whoever had a ticket for its id)
test("a line's ticket is for the move that machine asked for, by a device that may: another's is none, and is not named", async () => {
  /** @type {Record<string, any>} */
  const moves = {
    asked: { transfer: "asked", state: "asked", chat: "x", to: { id: "mac" }, line: true, sheet: {} },
    persons: { transfer: "persons", state: "asked", chat: "x", to: { id: "box" }, line: false, sheet: {} },
    boxs: { transfer: "boxs", state: "asked", chat: "x", to: { id: "box" }, line: true, sheet: {} },
  };
  /** @type {string[]} */
  const done = [];
  const refuse = (/** @type {number} */ status, /** @type {any} */ extra = {}) => { throw Object.assign(new Error("no"), { status, extra }); };
  const act = (/** @type {string} */ what) => (/** @type {string} */ t) => (done.push(`${what} ${t}`), moves[t]);
  const steps = callSteps({
    handover: () => /** @type {any} */ ({ get: (/** @type {string} */ t) => moves[t] ?? refuse(404), go: () => refuse(409, { transfer: "persons", code: "X" }), again: act("again"), cancel: act("cancel"), resting: () => true }),
    lines: /** @type {any} */ ({ held: () => false, open: act("open"), take: async () => ({ call: { id: 1 } }) }),
    may: (ticket) => ticket.device !== "agents",
  });
  const ticket = (/** @type {string} */ transfer, /** @type {string} */ device = "app") => /** @type {any} */ ({ transfer, device, from: { id: "mac", name: "MacBook" } });
  for (const t of [ticket("persons"), ticket("boxs"), ticket("asked", "agents"), ticket("none")]) {
    for (const op of ["get", "go", "again", "cancel"]) assert.equal(/** @type {any} */ (await steps[op](t, { print: "p" }, new Uint8Array())).refused?.status, 404, `${op} ${t.transfer}`);
    assert.deepEqual(await steps.line(t, { n: 1 }, new Uint8Array()), { over: true });
  }
  assert.deepEqual(done, []);
  const own = ticket("asked");
  assert.deepEqual([await steps.get(own, {}, new Uint8Array()), await steps.line(own, { n: 1 }, new Uint8Array())], [{ move: moves.asked }, { call: { id: 1 } }]);
  assert.deepEqual(/** @type {any} */ (await steps.go(own, { print: "p" }, new Uint8Array())).refused, { status: 409, error: "no", extra: { code: "X" } });
  await steps.cancel(own, {}, new Uint8Array());
  assert.deepEqual(done, ["open asked", "cancel asked"]);
});

describe("a chat asked for by the copy it left behind", () => {
  /** @type {Awaited<ReturnType<typeof startTwoMachines>>} */
  let two;
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  let dir = "";
  before(async () => {
    dir = scratchDir("chat-calling");
    up = await fakeUpstream(async (c) => (c.kind === "anthropic" ? anthropicReply("OK", { model: "m-1" }) : undefined));
    const configure = (/** @type {any} */ cfg) => {
      cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
      cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
      cfg.memory.autopilot = { enabled: false };
      cfg.memory.capture = { ...cfg.memory.capture, learn: false };
    };
    const overrides = { handover: { restMs: 50, againMs: [200] }, handoverThere: { againMs: [200] } };
    two = await startTwoMachines({ here: { memory: true, configure, overrides }, there: { memory: true, configure, overrides } });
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
  let n = 0;
  /** A project with a chat here, gone on there. */
  const went = async () => {
    const here = join(dir, `Game${++n}`);
    const there = join(dir, `there${n}`, "Game");
    mkdirSync(join(dir, `there${n}`));
    put(here, { "src/crab.txt": "a crab\n", "notes.txt": "notes\n" });
    const id = String((await call(two.here, "POST", "/api/sessions", { cwd: here, model: "m-1", preset: "plain" })).body.id);
    assert.equal(await says(two.here, id, "the boss is a crab"), 200);
    const move = moveOver(two, nextId());
    await move.go((await move.look(id, { folder: there })).print);
    await move.until((m) => m.state === "done", "the way there");
    await gone(move.transfer);
    return { here, there, id };
  };
  const gone = (/** @type {string} */ transfer) => until(() => ![two.here, two.there].some((m) => existsSync(join(m.dataDir, "moves", transfer))), "what was kept of the move gone");
  const asksFor = () => moveOver(two, nextId(), { comes: true });
  const held = () => JSON.parse(textOf(two.here.dataDir, "moves", "lines.json")).lines;

  test("it comes back over the way this machine has there, and both show how it goes", async () => {
    assert.deepEqual((await call(two.there, "GET", "/api/moves/places")).body.machines, [], "that machine keeps no way in here");
    const w = await went();
    put(w.here, { "src/crab.txt": "my crab\n" });
    put(w.there, { "src/crab.txt": "their crab\n", "claw.txt": "a claw\n", "big.bin": randomBytes(9_000_000) });
    assert.equal(await says(two.there, w.id, "it has claws"), 200);
    const move = asksFor();
    const asked = await move.look(w.id);
    assert.equal(asked.state, "asked", JSON.stringify(asked.error));
    assert.deepEqual([asked.here, asked.of.name, asked.to.name, asked.sheet.there.folder, asked.sheet.back.files.map((/** @type {any} */ f) => f.path)], [true, two.there.machine.name, two.here.machine.name, w.here, ["project/src/crab.txt"]]);
    // The same move stands on both machines' pages, each with its own words.
    const [mine, theirs] = await Promise.all([two.here, two.there].map(async (m) => (await call(m, "GET", "/api/moves")).body.moves.find((/** @type {any} */ x) => x.transfer === move.transfer)));
    assert.deepEqual([mine.here, mine.state, theirs.here, theirs.state], [true, "asked", undefined, "asked"]);
    await move.go(asked.print, { folder: asked.sheet.there.folder });
    await until(async () => (await call(two.here, "GET", `/api/moves/${move.transfer}`)).status === 404, "the end heard here");
    assert.deepEqual([textOf(w.here, "src/crab.txt"), textOf(w.here, "claw.txt")], ["their crab\n", "a claw\n"]);
    assert.ok(readFileSync(join(w.here, "big.bin")).equals(readFileSync(join(w.there, "big.bin"))));
    assert.deepEqual([await says(two.here, w.id, "home again"), await says(two.there, w.id, "and here?")], [200, 410]);
    await gone(move.transfer);
    assert.deepEqual(held(), []);
  });

  test("before the person's yes here that machine reads alone, and after it writes where they said yes to", async () => {
    const w = await went();
    const move = asksFor();
    const asked = await move.look(w.id);
    const ask = two.there.app.moves.lines.end({ transfer: move.transfer, signal: AbortSignal.timeout(20_000) });
    const elsewhere = join(dir, "elsewhere");
    const lands = (/** @type {string} */ folder, /** @type {any} */ more = {}) => ask({ op: "land", folder, roots: [], files: 0, bytes: 0, n: Date.now(), ...more });
    await assert.rejects(lands(elsewhere), /has not said yes/);
    await assert.rejects(ask({ op: "stands", chat: "another", n: Date.now() }), /another chat/);
    // A yes to a sheet that is not this one is none.
    await assert.rejects(move.go("another print", { folder: elsewhere }), /not what stands on this sheet/);
    await assert.rejects(lands(elsewhere), /has not said yes/);
    await assert.rejects(move.go(asked.print), /which folder/);
    await move.cancel();
    await gone(move.transfer);
    await until(() => held().length === 0, "the line let go of");
    assert.deepEqual([existsSync(elsewhere), await says(two.there, w.id, "still there"), await says(two.here, w.id, "not here")], [false, 200, 410]);
  });

  test("the way there broken in the middle of it: it goes on, and says so meanwhile", async () => {
    const w = await went();
    put(w.there, Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`big${i}.bin`, randomBytes(4_000_000)])));
    const move = asksFor();
    const asked = await move.look(w.id);
    two.there.relay.cutAfter(6_000_000);
    await move.go(asked.print, { folder: asked.sheet.there.folder });
    await until(async () => (await call(two.here, "GET", `/api/moves/${move.transfer}`)).status === 404, "the end heard here", { timeoutMs: 60_000 });
    assert.equal(two.there.relay.whole(), true, "it was cut");
    for (let i = 0; i < 6; i++) assert.ok(readFileSync(join(w.here, `big${i}.bin`)).equals(readFileSync(join(w.there, `big${i}.bin`))), `big${i}`);
    assert.equal(await says(two.here, w.id, "home again"), 200);
  });

  test("one that failed is tried again from the machine that has the chat, for the line is held on", async () => {
    const w = await went();
    const move = asksFor();
    const asked = await move.look(w.id);
    const steps = two.here.app.moveSteps.landing;
    const { ready } = steps;
    steps.ready = async () => { throw Object.assign(new Error("the drive said no"), { code: "NO" }); };
    try {
      await move.go(asked.print, { folder: asked.sheet.there.folder });
      await until(async () => (await call(two.there, "GET", `/api/moves/${move.transfer}`)).body.state === "failed", "that it failed");
      await until(async () => (await call(two.here, "GET", "/api/moves")).body.moves.find((/** @type {any} */ m) => m.transfer === move.transfer)?.state === "failed", "that it failed, heard here");
      // The yes said here was to this machine's having it, on the branch it is on. (fails before: yes — both were taken)
      const ask = two.there.app.moves.lines.end({ transfer: move.transfer, signal: AbortSignal.timeout(20_000) });
      await assert.rejects(ask({ op: "ready", branch: { tree: "project", name: "surprise" }, n: Date.now() }), /no such branch was asked for/);
      const elsewhere = await call(two.here, "POST", "/api/moves/here", { chat: w.id, transfer: move.transfer, at: { id: "another", name: "Another" }, ways: [{ url: "https://127.0.0.1:1" }], ticket: "t" });
      assert.deepEqual([elsewhere.status, held().find((/** @type {any} */ l) => l.transfer === move.transfer).of.id], [409, two.there.machine.id]);
    } finally {
      steps.ready = ready;
    }
    assert.equal(await says(two.there, w.id, "still there"), 200);
    // A newer one that went in its place here, and was then refused room, ended the ticket its calls go by.
    two.here.app.moves.tickets.end(move.transfer, "cancel");
    assert.equal((await call(two.here, "POST", `/api/moves/${move.transfer}/again`, {})).status, 200);
    await until(async () => (await call(two.here, "GET", `/api/moves/${move.transfer}`)).status === 404, "the end heard here", { timeoutMs: 30_000 });
    assert.equal(await says(two.here, w.id, "home again"), 200);
    await gone(move.transfer);
    await until(() => held().length === 0, "the line let go of");
  });

  test("the ticket its calls go by lapsed, the yes said here opens another", async () => {
    const w = await went();
    const move = asksFor();
    const asked = await move.look(w.id);
    const { tickets } = two.here.app.moves;
    const { get, mint } = tickets;
    let lapsed = 1;
    Object.assign(tickets, { get: (/** @type {string} */ t) => (lapsed ? null : get(t)), mint: (/** @type {any} */ o) => ((lapsed = 0), mint(o)) });
    try {
      await move.go(asked.print, { folder: asked.sheet.there.folder });
      await until(async () => (await call(two.here, "GET", `/api/moves/${move.transfer}`)).status === 404, "the end heard here");
      assert.equal(await says(two.here, w.id, "home again"), 200);
    } finally {
      Object.assign(tickets, { get, mint });
    }
    await gone(move.transfer);
  });

  test("one that failed is let go of here once the chat came by another move", async () => {
    const w = await went();
    const steps = two.here.app.moveSteps.landing;
    const { ready } = steps;
    steps.ready = async () => { throw Object.assign(new Error("the drive said no"), { code: "NO" }); };
    // Into the same folder: the one that failed holds it for no other project.
    const [first, second] = [asksFor(), moveOver(two, randomBytes(16).toString("hex"), { comes: true })];
    const mine = async () => (await call(two.here, "GET", "/api/moves")).body.moves.filter((/** @type {any} */ m) => m.here).map((/** @type {any} */ m) => [m.transfer, m.state]);
    try {
      const asked = await first.look(w.id);
      await first.go(asked.print, { folder: asked.sheet.there.folder });
      await until(async () => (await mine()).some(([t, s]) => t === first.transfer && s === "failed"), "that it failed, heard here");
    } finally {
      steps.ready = ready;
    }
    const again = await second.look(w.id);
    await second.go(again.print, { folder: again.sheet.there.folder });
    await until(async () => (await mine()).length === 0, "both let go of here", { timeoutMs: 30_000 });
    assert.equal(await says(two.here, w.id, "home again"), 200);
    await gone(first.transfer);
    assert.deepEqual(held(), []);
  });

  test("the yes said here stands while that machine refuses to read a move anew", async () => {
    const w = await went();
    const move = asksFor();
    const asked = await move.look(w.id);
    const steps = two.here.app.moveSteps.landing;
    const { land } = steps;
    /** @type {any} */
    let refused = null;
    steps.land = async (...a) => {
      refused ??= await move.look(w.id).then(() => "read anew", (e) => String(e.message));
      return land(...a);
    };
    try {
      await move.go(asked.print, { folder: asked.sheet.there.folder });
      await until(async () => (await call(two.here, "GET", `/api/moves/${move.transfer}`)).status === 404, "the end heard here", { timeoutMs: 30_000 });
    } finally {
      steps.land = land;
    }
    assert.match(refused, /this move is under way/);
    assert.equal(await says(two.here, w.id, "home again"), 200);
  });

  test("a chat that is here is not asked for", async () => {
    const { body } = await call(two.here, "POST", "/api/sessions", { cwd: dir, model: "m-1", preset: "plain" });
    await assert.rejects(asksFor().look(body.id), /this chat is on this machine/);
    await assert.rejects(asksFor().look(body.id, { at: two.there.machine }), /this chat is on this machine/);
  });

  /** A project with a chat there, that never was here. @param {Record<string, string | Buffer>} files */
  const theirOwn = async (files) => {
    const there = join(dir, `own${++n}`, `Reef${n}`);
    put(there, files);
    const id = String((await call(two.there, "POST", "/api/sessions", { cwd: there, model: "m-1", preset: "plain" })).body.id);
    assert.equal(await says(two.there, id, "a chat of that machine's"), 200);
    return { there, id, at: two.there.machine };
  };

  // (fails before: yes — "this chat is on this machine": only a chat that had left here was asked for)
  test("one that never was here comes with its project, into a folder of its own; it is this machine's then, and goes back the same way", async () => {
    const w = await theirOwn({ "reef.txt": "a reef\n", "deep/fish.bin": randomBytes(3_000_000) });
    const here = join(dir, "pulled");
    const move = asksFor();
    await assert.rejects(asksFor().look(w.id), /which machine has the chat/);
    const asked = await move.look(w.id, { at: w.at, folder: here });
    assert.deepEqual([asked.state, asked.here, asked.of, asked.to.name, asked.sheet.back ?? null, asked.sheet.there.folder], ["asked", true, w.at, two.here.machine.name, null, here]);
    await move.go(asked.print, { folder: here });
    await until(async () => (await call(two.here, "GET", `/api/moves/${move.transfer}`)).status === 404, "the end heard here");
    assert.ok(readFileSync(join(here, "deep/fish.bin")).equals(readFileSync(join(w.there, "deep/fish.bin"))));
    assert.deepEqual([await says(two.here, w.id, "now here"), await says(two.there, w.id, "and there?")], [200, 410]);
    await gone(move.transfer);
    put(here, { "reef.txt": "a bigger reef\n" });
    const back = moveOver(two, nextId());
    const sheet = await back.look(w.id);
    assert.deepEqual([sheet.sheet.there.folder, sheet.sheet.back.files], [w.there, []], "home is where it left");
    await back.go(sheet.print);
    await back.until((m) => m.state === "done", "the way back");
    assert.equal(textOf(w.there, "reef.txt"), "a bigger reef\n");
    await gone(back.transfer);
  });

  // (fails before: yes — with no chat here it was taken as come by another move, and let go of: no Try again)
  test("one that never was here and failed to come is kept, to be tried again from here", async () => {
    const w = await theirOwn({ "reef.txt": "a reef\n" });
    const here = join(dir, "pulled again");
    const move = asksFor();
    const asked = await move.look(w.id, { at: w.at, folder: here });
    const steps = two.here.app.moveSteps.landing;
    const { ready } = steps;
    steps.ready = async () => { throw Object.assign(new Error("the drive said no"), { code: "NO" }); };
    const mine = async () => (await call(two.here, "GET", "/api/moves")).body.moves.find((/** @type {any} */ m) => m.transfer === move.transfer)?.state;
    try {
      await move.go(asked.print, { folder: here });
      await until(async () => (await mine()) === "failed", "that it failed, heard here");
      // Long enough for the line to be held on again.
      await new Promise((r) => setTimeout(r, 2500));
      assert.equal(await mine(), "failed");
    } finally {
      steps.ready = ready;
    }
    await move.again();
    await until(async () => (await call(two.here, "GET", `/api/moves/${move.transfer}`)).status === 404, "the end heard here", { timeoutMs: 30_000 });
    assert.equal(await says(two.here, w.id, "now here"), 200);
    await gone(move.transfer);
  });
});
