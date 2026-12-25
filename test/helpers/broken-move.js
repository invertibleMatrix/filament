// @ts-check
// A chat's move with something broken on its way, between two Filaments that may die (two-machines.js `machineProcess`):
// what test/chat-move-faults.test.js does on the way there and test/chat-return-faults.test.js on the way back. Each time
// a word is sent in the chat on both: at most one takes it. Then the move is tried once more, the same one, and ends: the
// chat is one machine's alone, with every word either ever took, and nothing is left of the way.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { machineProcess, moveOver, pairMachines } from "./two-machines.js";
import { scratchDir } from "./scratch.js";
import { until } from "./wait.js";

const ENV = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
/** @param {string} cwd @param {string[]} args */
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: ENV, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trimEnd();
let transfers = 0;
export const nextId = () => (++transfers).toString(16).padStart(32, "b");
/** How many pairs of machines are broken at once: a machine starts again on a core of its own, with some left for the run's other files. */
export const PAIRS = Math.max(2, Math.min(8, availableParallelism() >> 2));
/** In how many tests the writes of one move are gone through, so that none is long beside the runner's limit for one (scripts/test.mjs). */
export const PARTS = [1, 2, 3];
/** The faults of one of those tests: every third, for the slow ones stand together. @template T @param {T[]} faults @param {number} part @returns {T[]} */
export const partOf = (faults, part) => faults.filter((_, i) => i % PARTS.length === part - 1);

/** Two machines that may die, paired, and a folder for the projects of each. @param {string} upstream */
export async function pair(upstream) {
  const overrides = { handover: { restMs: 50, againMs: [500] }, calling: { answerMs: 4000 } };
  const [here, there] = await Promise.all(["Laptop", "Workstation"].map((name) => machineProcess({ name, upstream, overrides })));
  const dir = scratchDir("faults");
  const [mine, theirs] = [join(dir, "mine"), join(dir, "theirs")];
  for (const f of [mine, theirs]) mkdirSync(f);
  return { here, there, mine, theirs, ...(await pairMachines(here, there)), homeward: await pairMachines(there, here) };
}
/** @typedef {Awaited<ReturnType<typeof pair>>} Two */

/** @param {import("./two-machines.js").MachineProcess} m @param {string} method @param {string} path @param {any} [body] @returns {Promise<any>} */
const ok = async (m, method, path, body) => {
  const r = await m.api(path, { method, ...(body === undefined ? {} : { body }) });
  const said = await r.json();
  if (r.status >= 300) throw new Error(`${method} ${path}: HTTP ${r.status} ${JSON.stringify(said)}`);
  return said;
};

/** A chat with a thread, in a repository of its own on the first machine. @param {Pick<Two, "here" | "mine">} two @param {string} name */
export async function chatIn({ here, mine }, name) {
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

/** @typedef {"in" | "beside" | ""} Way  how the project goes to that machine: into a clone it has, into a worktree beside that, or "", as a copy */

/** That machine has a clone of the project, one commit behind, with a branch of the person's own; `way` "beside", they have work in it as well. @param {Two} two @param {string} name @param {Awaited<ReturnType<typeof chatIn>>} chat @param {Way} way */
async function cloned(two, name, chat, way) {
  const clone = join(two.theirs, name);
  // Both write a text the same, whatever this system's git is told.
  git(chat.folder, "config", "core.autocrlf", "false");
  git(two.theirs, "clone", "-q", "-c", "core.autocrlf=false", chat.folder, name);
  git(clone, "branch", "theirs");
  if (way === "beside") writeFileSync(join(clone, "crab.txt"), "the person's own\n");
  const { id } = await ok(two.there, "POST", "/api/sessions", { cwd: clone, model: "m-1", preset: "plain" });
  await ok(two.there, "POST", `/api/sessions/${id}/turns`, { content: "a chat of theirs", stream: false });
  writeFileSync(join(chat.folder, "claw.txt"), "a claw\n");
  git(chat.folder, "add", "claw.txt");
  git(chat.folder, "commit", "-qm", "claw");
  writeFileSync(join(chat.folder, "new.txt"), "of nobody's\n");
  return { clone, stands: () => [git(clone, "status", "--porcelain=v1", "-b"), readFileSync(join(clone, "crab.txt"), "utf8"), git(clone, "rev-parse", "HEAD", "theirs")] };
}

/** The chat gone on there, nothing broken, and its project changed on both machines since. @param {Two} two @param {string} name @param {Awaited<ReturnType<typeof chatIn>>} chat @param {Way} way */
async function goneThere(two, name, chat, way) {
  const move = moveOver(two, nextId());
  const asked = await move.look(chat.id, way ? { way } : { folder: join(two.theirs, name) });
  const { folder } = asked.sheet.there;
  await move.go(asked.print);
  await move.until((m) => m.state === "done", "the way there");
  await until(() => ![two.here, two.there].some((m) => existsSync(join(m.dataDir, "moves", move.transfer))), "what was kept of it gone");
  for (const [at, who] of [[chat.folder, "mine"], [folder, "theirs"]]) {
    writeFileSync(join(at, "crab.txt"), `${who}\n`);
    writeFileSync(join(at, `${who}.txt`), who);
    git(at, "add", ".");
    git(at, "commit", "-qm", who);
  }
  writeFileSync(join(folder, "claw.txt"), "not committed");
  return folder;
}

/**
 * One move from its sheet to its end, with something broken on the way. The machine it goes from is `here`, whichever of
 * the two that is: `back`, it is on its way back to the project it left.
 * @param {Two} two @param {string} name @param {{ here?: string, there?: string, cut?: number, full?: { here?: string, there?: string } }} fault
 *   where each machine dies or its disk runs full, or after how many bytes the network is cut, twice as many each time after
 * @param {{ back?: boolean, comes?: boolean, into?: Way }} [o]  `into`: a clone that machine has is where it goes, or comes back from; `comes`: asked for by the machine it comes to, over the line that one holds: on its way back, or where it never was
 * @returns {Promise<string[]>}  the machines that died, in turn
 */
export async function broken(two, name, fault, { comes = false, back = comes, into = "" } = {}) {
  const chat = await chatIn(comes && !back ? { here: two.there, mine: two.theirs } : two, name);
  const its = into ? await cloned(two, name, chat, into) : null;
  const from = back ? await goneThere(two, name, chat, into) : chat.folder;
  const theirs = its?.stands();
  const [here, there] = back || comes ? [two.there, two.here] : [two.here, two.there];
  const way = back && !comes ? { here, there, ...two.homeward } : { here: two.here, there: two.there, remote: two.remote, ask: two.ask };
  let folder = back ? chat.folder : join(comes ? two.mine : two.theirs, name);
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
  const move = moveOver(way, nextId(), { comes });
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
      if (cut && way.there.relay.whole()) {
        way.there.relay.cutAfter(cut);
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
        if (m ? m.state === "failed" && !m.sheet : (await here.api("/api/moves")).status === 200) await ok(way.here, "POST", comes ? "/api/moves/here" : "/api/moves", { chat: chat.id, transfer: move.transfer, ...(comes ? { at: here.machine } : { to: there.machine }), ways: [{ url: way.there.far, fingerprint: way.remote.fingerprint }], ticket: await move.ticket(), ...(back ? {} : into ? { way: into } : { folder }) });
        else if (m?.state === "asked") {
          if (into === "beside" && !back) folder = m.sheet.there.folder;
          if (!back) assert.equal(m.sheet.clone?.way ?? "", into, name);
          assert.deepEqual([m.sheet.blockers, m.sheet.there.folder, !!m.sheet.back], [[], folder, back], name);
          await move.go(m.print, comes ? { folder } : {});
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
    const takes = (await dead.api(`/api/sessions/${chat.id}/turns`, { method: "POST", body: { content: word, stream: false } })).status === 200;
    if (takes) chat.words.push(word);
    assert.ok(!(takes && took.some(Boolean)), `${name}: ${dead.machine.name} is back, and both took a word`);
    await probe();
  }
  way.there.relay.cutAfter(Infinity);
  assert.deepEqual(deaths.slice().sort(), [fault.here && here.machine.name, fault.there && there.machine.name].filter(Boolean).sort(), `${name}: each died where it was to`);
  assert.deepEqual([...filled].sort(), [fault.full?.here && here.machine.name, fault.full?.there && there.machine.name].filter(Boolean).sort(), `${name}: each disk ran full where it was to`);

  // It is that machine's alone, whole, and as it was.
  assert.deepEqual(await probe(), [false, true], name);
  const { turns } = await ok(there, "GET", `/api/sessions/${chat.id}/transcript`);
  const said = JSON.stringify(turns);
  assert.deepEqual(chat.words.map((w) => [w, said.split(`"${w}"`).length - 1 > 0]), chat.words.map((w) => [w, true]), name);
  assert.equal((await here.api(`/api/sessions/${chat.thread}/turns`, { method: "POST", body: { content: "and you?", stream: false } })).status, 410, name);
  assert.equal((await there.api(`/api/sessions/${chat.thread}/turns`, { method: "POST", body: { content: "and you?", stream: false } })).status, 200, name);
  assert.equal(git(folder, "rev-parse", "HEAD"), git(from, "rev-parse", "HEAD"), name);
  // The branch it stands on beside a clone is one of its own name there.
  const status = (/** @type {string} */ f) => git(f, "status", "--porcelain=v1", "-b").split("\n").slice(into === "beside" ? 1 : 0).join("\n").replace(/^(## \S+?)\.\.\..*/, "$1");
  assert.equal(status(folder), `${status(from)}${back ? "\n?? mine.txt" : ""}`, name);
  assert.equal(readFileSync(join(folder, "crab.txt"), "utf8"), back ? "theirs\n" : "a bigger crab\n", name);
  const trees = (/** @type {string} */ f) => git(f, "worktree", "list").split("\n").length; // the thread has one of its own
  if (its) {
    if (into === "beside" || back) assert.deepEqual(its.stands(), theirs, `${name}: the person's own work in the clone`);
    assert.equal(git(its.clone, "rev-parse", "theirs"), git(its.clone, "rev-list", "--max-parents=0", "HEAD"), name);
    assert.deepEqual([git(its.clone, "for-each-ref", "refs/filament"), trees(its.clone), readdirSync(join(its.clone, ".git")).filter((f) => /filament-|\.lock$/.test(f))], ["", trees(chat.folder) + (into === "beside" ? 1 : 0), []], `${name}: what is left in the clone`);
  }
  await until(() => ![here, there].some((m) => existsSync(join(m.dataDir, "moves", move.transfer))), `what was kept of ${name} gone`);
  assert.deepEqual([two.mine, two.theirs].flatMap((f) => readdirSync(f)).filter((f) => f.startsWith(`.${name}`)), [], name);
  if (!back) return deaths;
  // What was this machine's own is kept, once, and named to the chat's agent.
  const { boundaries } = await ok(there, "GET", `/api/sessions/${chat.id}/transcript`);
  const { was, aside, saved, left } = boundaries.filter((/** @type {any} */ b) => b.type === "machine").at(-1).back;
  assert.deepEqual([aside.files, saved.length, left], [1, 1, []], name);
  assert.equal(readFileSync(join(was, aside.paths[0]), "utf8"), "mine\n", name);
  assert.deepEqual([git(folder, "show", `${saved[0].as}:mine.txt`), git(folder, "for-each-ref", "refs/filament/arriving"), readFileSync(join(folder, "mine.txt"), "utf8")], ["mine", "", "mine"], name);
  return deaths;
}

/**
 * Each fault on the pair that is free first. @param {Two[]} pairs @param {[string, Parameters<typeof broken>[2]][]} faults @param {Parameters<typeof broken>[3]} [o]
 */
export async function each(pairs, faults, o = {}) {
  const left = faults.slice();
  await Promise.all(
    pairs.map(async (two) => {
      for (let f; (f = left.shift()); ) {
        try {
          await broken(two, ...f, o);
        } catch (/** @type {any} */ e) {
          left.length = 0;
          e.message = `${JSON.stringify(f)}: ${e.message}`;
          throw e;
        }
      }
    }),
  );
}
