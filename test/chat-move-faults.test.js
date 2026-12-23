// @ts-check
// A chat's move to another machine (app/chat-handover.js), whatever breaks: each of two Filaments killed at every write
// that says how the move stands, just before it and just after, one after the other in the same move, their disks full
// from each such write on, and the network between them cut again and again. Each time a word is sent in the chat on both: at most one takes it. Then the move is
// tried once more, the same one, and ends: the chat is one machine's alone, with every word either ever took, and
// nothing is left of the way there.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { anthropicReply, fakeUpstream } from "./helpers/app.js";
import { machineProcess, moveOver, pairMachines } from "./helpers/two-machines.js";
import { scratchDir } from "./helpers/scratch.js";
import { until } from "./helpers/wait.js";

const ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
/** @param {string} cwd @param {string[]} args */
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: ENV, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trimEnd();
let transfers = 0;
const nextId = () => (++transfers).toString(16).padStart(32, "b");
/** How many pairs of machines are broken at once. */
const PAIRS = 4;

/** Two machines that may die, paired, and a folder for the projects of each. @param {string} upstream */
async function pair(upstream) {
  const overrides = { handover: { restMs: 50, againMs: [500] } };
  const [here, there] = await Promise.all(["Laptop", "Workstation"].map((name) => machineProcess({ name, upstream, overrides })));
  const dir = scratchDir("faults");
  const [mine, theirs] = [join(dir, "mine"), join(dir, "theirs")];
  for (const f of [mine, theirs]) mkdirSync(f);
  return { here, there, mine, theirs, ...(await pairMachines(here, there)) };
}
/** @typedef {Awaited<ReturnType<typeof pair>>} Two */

/** @param {import("./helpers/two-machines.js").MachineProcess} m @param {string} method @param {string} path @param {any} [body] @returns {Promise<any>} */
const ok = async (m, method, path, body) => {
  const r = await m.api(path, { method, ...(body === undefined ? {} : { body }) });
  const said = await r.json();
  if (r.status >= 300) throw new Error(`${method} ${path}: HTTP ${r.status} ${JSON.stringify(said)}`);
  return said;
};

/** A chat with a thread, in a repository of its own on the first machine. @param {Two} two @param {string} name */
async function chatIn({ here, mine }, name) {
  const folder = join(mine, name);
  mkdirSync(folder);
  git(folder, "init", "-q", "-b", "main");
  writeFileSync(join(folder, "crab.txt"), "a crab\n");
  git(folder, "add", ".");
  git(folder, "commit", "-qm", "first");
  writeFileSync(join(folder, "crab.txt"), "a bigger crab\n");
  const { id } = await ok(here, "POST", "/api/sessions", { cwd: folder, model: "m-1", preset: "plain" });
  await ok(here, "POST", `/api/sessions/${id}/turns`, { content: `${name} begins`, stream: false });
  const { started } = await ok(here, "POST", `/api/sessions/${id}/threads`, { title: "Arena", brief: "Draw the arena." });
  return { folder, id: String(id), thread: String(started.id), words: [`${name} begins`] };
}

/**
 * One move from its sheet to its end, with something broken on the way.
 * @param {Two} two @param {string} name @param {{ here?: string, there?: string, cut?: number, full?: { here?: string, there?: string } }} fault
 *   where each machine dies or its disk runs full, or after how many bytes the network is cut, twice as many each time after
 * @returns {Promise<string[]>}  the machines that died, in turn
 */
async function broken(two, name, fault) {
  const { here, there, theirs } = two;
  const chat = await chatIn(two, name);
  /** A word sent in the chat on each machine that runs: who took it. */
  let sent = 0;
  const probe = async () => {
    const word = `word ${++sent} of ${name}`;
    const took = await Promise.all(
      [here, there].map(async (m) => m.runs() && (await m.api(`/api/sessions/${chat.id}/turns`, { method: "POST", body: { content: word, stream: false } }).catch((e) => {
        if (m.runs()) throw e; // one that died as it was asked took nothing it said
      }))?.status === 200),
    );
    assert.ok(took.filter(Boolean).length <= 1, `${name}: both machines took ${word}`);
    if (took.some(Boolean)) chat.words.push(word);
    return took;
  };
  here.die(fault.here);
  there.die(fault.there);
  here.fill(fault.full?.here);
  there.fill(fault.full?.there);
  /** The machines whose disk ran full on the way. @type {Set<string>} */
  const filled = new Set();
  const move = moveOver(two, nextId());
  const folder = join(theirs, name);
  const died = () => !here.runs() || !there.runs();
  /** The move as it stands, or null where none is kept, or the machine that keeps it died. */
  const stands = async () => {
    if (!here.runs()) return null;
    const r = await here.api(`/api/moves/${move.transfer}`).catch(() => null);
    return r?.status === 200 ? /** @type {any} */ (await r.json()) : null;
  };
  /** Pressed on from wherever it stands, as a person would, until it ends or a machine dies. */
  let cut = fault.cut ?? 0;
  const go = async () => {
    for (const end = Date.now() + 60_000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) {
      if (died()) return "died";
      const m = await stands();
      if (m?.state === "done") return "done";
      if (cut && there.relay.whole()) {
        there.relay.cutAfter(cut);
        cut *= 2;
        await probe();
      }
      // Its disk full, it says so and no more; then the person makes room on it.
      for (const f of [here, there].filter((x) => x.isFull())) {
        await new Promise((r) => setTimeout(r, 300));
        await probe();
        const { error } = await (await here.api(`/api/moves/${move.transfer}`)).json();
        if (error?.words) assert.match(error.words, /drive is full: make room on it/, `${name}: what is said`);
        f.fill();
        filled.add(f.machine.name);
      }
      try {
        if (m ? m.state === "failed" && !m.sheet : (await here.api("/api/moves")).status === 200) await ok(here, "POST", "/api/moves", { chat: chat.id, transfer: move.transfer, to: there.machine, ways: [{ url: there.far, fingerprint: two.remote.fingerprint }], ticket: await move.ticket(), folder });
        else if (m?.state === "asked") {
          assert.deepEqual(m.sheet.blockers, [], name);
          await move.go(m.print);
        } else if (m?.state === "failed" || m?.error) await move.again({ ticket: await move.ticket() });
      } catch (/** @type {any} */ e) {
        if (!died() && !fault.cut && e?.code === "ERR_ASSERTION") throw e;
      }
    }
    throw new Error(`${name}: the move did not end: ${JSON.stringify(await stands())}`);
  };

  const deaths = [];
  while ((await go()) === "died") {
    const dead = here.runs() ? there : here;
    deaths.push(dead.machine.name);
    const took = await probe();
    await dead.start();
    // The one that is back takes no word where the other took one.
    const word = `word ${++sent} of ${name}`;
    const back = (await dead.api(`/api/sessions/${chat.id}/turns`, { method: "POST", body: { content: word, stream: false } })).status === 200;
    if (back) chat.words.push(word);
    assert.ok(!(back && took.some(Boolean)), `${name}: ${dead.machine.name} is back, and both took a word`);
    await probe();
  }
  there.relay.cutAfter(Infinity);
  assert.deepEqual(deaths.slice().sort(), [fault.here && here.machine.name, fault.there && there.machine.name].filter(Boolean).sort(), `${name}: each died where it was to`);
  assert.deepEqual([...filled].sort(), [fault.full?.here && here.machine.name, fault.full?.there && there.machine.name].filter(Boolean).sort(), `${name}: each disk ran full where it was to`);

  // It is that machine's alone, whole, and as it was.
  assert.deepEqual(await probe(), [false, true], name);
  const { turns } = await ok(there, "GET", `/api/sessions/${chat.id}/transcript`);
  const said = JSON.stringify(turns);
  assert.deepEqual(chat.words.map((w) => [w, said.split(`"${w}"`).length - 1 > 0]), chat.words.map((w) => [w, true]), name);
  assert.equal((await here.api(`/api/sessions/${chat.thread}/turns`, { method: "POST", body: { content: "and you?", stream: false } })).status, 410, name);
  assert.equal((await there.api(`/api/sessions/${chat.thread}/turns`, { method: "POST", body: { content: "and you?", stream: false } })).status, 200, name);
  assert.equal(git(folder, "status", "--porcelain=v1", "-b"), git(chat.folder, "status", "--porcelain=v1", "-b"), name);
  assert.equal(readFileSync(join(folder, "crab.txt"), "utf8"), "a bigger crab\n", name);
  await until(() => ![here, there].some((m) => existsSync(join(m.dataDir, "moves", move.transfer))), `what was kept of ${name} gone`);
  assert.deepEqual(readdirSync(theirs).filter((f) => f.startsWith(`.${name}`)), [], name);
  return deaths;
}

describe("a chat's move, whatever breaks", () => {
  /** @type {Awaited<ReturnType<typeof fakeUpstream>>} */
  let up;
  /** @type {Two[]} */
  const pairs = [];
  /** What each machine passes on the way. */
  const passed = { here: /** @type {string[]} */ ([]), there: /** @type {string[]} */ ([]) };

  before(async () => {
    up = await fakeUpstream(async (c) => (c.kind === "anthropic" ? anthropicReply("OK", { model: "m-1" }) : undefined));
    pairs.push(...(await Promise.all(Array.from({ length: PAIRS }, () => pair(up.url)))));
    const [two] = pairs;
    assert.deepEqual(await broken(two, "whole", {}), []);
    Object.assign(passed, { here: two.here.points(), there: two.there.points() });
  });
  after(async () => {
    await Promise.all(pairs.flatMap((p) => [p.here.stop(), p.there.stop()]));
    await up?.close();
  });

  /** Each fault on the pair that is free first. @param {[string, Parameters<typeof broken>[2]][]} faults */
  const each = async (faults) => {
    const left = faults.slice();
    await Promise.all(
      pairs.map(async (two) => {
        for (let f; (f = left.shift()); ) {
          try {
            await broken(two, ...f);
          } catch (/** @type {any} */ e) {
            left.length = 0;
            e.message = `${JSON.stringify(f)}: ${e.message}`;
            throw e;
          }
        }
      }),
    );
  };

  test("both machines killed at every write that says how it stands", async () => {
    for (const at of ["after move giving 1", "before owner given 1"]) assert.ok(passed.here.includes(at), at);
    for (const at of ["after move opening 1", "before commit 1", "before owner here 1"]) assert.ok(passed.there.includes(at), at);
    // Each point of each once, the last of one with the middle of the other.
    const most = Math.max(passed.here.length, passed.there.length), half = passed.there.length >> 1;
    await each(Array.from({ length: most }, (_, i) => [`game${i}`, { here: passed.here[i] ?? "", there: passed.there[(i + half) % passed.there.length] }]));
  });
  test("the disk of either full at every write that says how it stands", async () => {
    const [mine, others] = [passed.here, passed.there].map((ps) => ps.filter((p) => p.startsWith("before")));
    await each(mine.map((here, i) => [`full${i}`, { full: { here } }]));
    await each(others.map((there, i) => [`filled${i}`, { full: { there } }]));
  });

  test("what was being opened is opened as that machine starts, the other one off", async () => {
    const [two] = pairs;
    const { here, there } = two;
    const chat = await chatIn(two, "alone");
    there.die("after move opening 1");
    const move = moveOver(two, nextId());
    const sheet = await move.look(chat.id, { folder: join(two.theirs, "alone") });
    await move.go(sheet.print);
    await there.dead();
    await here.kill();
    await there.start();
    const said = () => there.api(`/api/sessions/${chat.id}/turns`, { method: "POST", body: { content: "alone here", stream: false } });
    await until(async () => (await said()).status === 200, "the chat written there");
    await here.start();
    assert.equal((await here.api(`/api/sessions/${chat.id}/turns`, { method: "POST", body: { content: "and here?", stream: false } })).status, 410);
    await until(async () => (await (await here.api(`/api/moves/${move.transfer}`)).json()).state !== "given", "that this one hears of it", { timeoutMs: 30_000 });
  });

  test("killed as the project took its place, and cancelled then: nothing of it stays there", async () => {
    const [two] = pairs;
    const { here, there, theirs } = two;
    const chat = await chatIn(two, "halfway");
    const count = passed.there.filter((p) => p.startsWith("after folder")).length;
    assert.ok(count > 1, "a folder takes its place more than once");
    there.die("after folder 1");
    const move = moveOver(two, nextId());
    await move.go((await move.look(chat.id, { folder: join(theirs, "halfway") })).print);
    await there.dead();
    // A start tidies what a cleanup left of another move, too.
    mkdirSync(join(there.dataDir, "moves", "c".repeat(32)));
    writeFileSync(join(there.dataDir, "moves", "c".repeat(32), "copy.sqlite"), "");
    await move.cancel();
    await there.start();
    await until(() => ![here, there].some((m) => existsSync(join(m.dataDir, "moves", move.transfer))), "what was kept of it gone", { timeoutMs: 30_000 });
    assert.deepEqual(readdirSync(theirs).filter((f) => f.includes("halfway")), []);
    assert.equal(existsSync(join(there.dataDir, "moves", "c".repeat(32))), false);
    assert.equal((await here.api(`/api/sessions/${chat.id}/turns`, { method: "POST", body: { content: "still here", stream: false } })).status, 200);
  });

  test("the network cut again and again", async () => {
    await each([900, 2500, 4100, 7300, 9700, 12_100].map((cut, i) => [`cut${i}`, { cut }]));
  });
});
