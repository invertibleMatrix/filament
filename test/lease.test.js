// @ts-check
// One machine at a time on a data folder that moves between machines (services/lease.js), the fence its stores ask
// before they write (files/write-fence.js), and a Filament that starts under a number and ends as another machine takes
// the folder (bin/filament.js). The machines share one clock here, which only their waits move.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Archive } from "../src/services/memory/archive.js";
import { defaultConfig } from "../src/config.js";
import { fenceWrites, mayWrite } from "../src/files/write-fence.js";
import { replaceFile, replaceFileSync } from "../src/files/replace-file.js";
import { removeFile, removeFileSync, removeTree, removeTreeSync } from "../src/files/remove-tree.js";
import { writeWhole } from "../src/adapters/agents/whole-file.js";
import { createEventBus } from "../src/services/events.js";
import { BEAT_MS, GONE_MS, HOLD_MS, machineNumberOf, takeLease, takenOver } from "../src/services/lease.js";
import { startLockHeld, takeStartLock } from "../src/cli/listening.js";
import { createOutbox } from "../src/services/outbox.js";
import { rotateLog } from "../src/services/records.js";
import { createRunLog, DRIVE_DISK } from "../src/services/runs.js";
import { scratchDir } from "./helpers/scratch.js";
import { SELF, selfEnv } from "./helpers/runtime.js";

/** @type {(() => void)[]} */
const ends = [];
after(() => ends.forEach((end) => end()));

/** Machines on one drive and one clock. */
function drive() {
  const dir = scratchDir("filament-lease-");
  let at = 1_800_000_000_000;
  /** @type {Set<{ machine: string, fn: () => Promise<void>, ms: number, due: number }>} */
  const beats = new Set();
  /** The machines that stand still, or are dead: none of their timers runs. @type {Set<string>} */
  const frozen = new Set();
  /** @param {number} ms */
  const pass = async (ms) => {
    for (const end = at + ms; at < end; ) {
      at = Math.min(end, at + 500);
      for (const b of [...beats].filter((x) => at >= x.due && !frozen.has(x.machine))) {
        b.due = at + b.ms;
        await b.fn();
      }
    }
  };
  const names = () => readdirSync(join(dir, "machines")).sort();
  return {
    dir,
    frozen,
    pass,
    names,
    /** A machine's beat begun now, whenever it is due. @param {string} machine */
    beat: (machine) => Promise.all([...beats].filter((b) => b.machine === machine).map((b) => b.fn())),
    claim: (/** @type {number} */ n) => JSON.parse(readFileSync(join(dir, "machines", `${n}.json`), "utf8")),
    /** A machine's start: `runs`, whether the process its own earlier claim names still does. @param {string} machine @param {number | "next"} asked @param {Record<string, any>} [o] */
    async start(machine, asked, o = {}) {
      const from = at;
      const r = await takeLease(dir, asked, {
        version: "1.0.0", machine, bootedAt: 1_000_000, pid: 7, now: () => at, mono: () => at, pause: pass, runs: async () => false,
        every: (fn, ms) => {
          const b = { machine, fn, ms, due: at + ms };
          beats.add(b);
          return () => void beats.delete(b);
        },
        ...o,
      });
      const lease = /** @type {import("../src/services/lease.js").Lease} */ (/** @type {any} */ (r).lease);
      return { ok: r.ok, waited: at - from, lease, why: String(/** @type {any} */ (r).why ?? "") };
    },
  };
}
/** A process's end: its claim marked, as its exit does. @param {{ lease: import("../src/services/lease.js").Lease }} m @param {string[]} [order] */
const endsAsTaken = (m, order = []) =>
  m.lease.onLost((by) => {
    order.push(`lost to ${by}`);
    m.lease.release();
  });

test("a machine with a higher number takes the folder: the one before ends at its next look, and the new one opens nothing before that", async () => {
  const d = drive();
  const a = await d.start("a", 1);
  assert.deepEqual([a.ok, a.waited, a.lease.left], [true, 0, null], "the first waits for nobody");
  a.lease.opens();
  /** @type {string[]} */
  const order = [];
  endsAsTaken(a, order);
  await d.pass(60_000);
  a.lease.guard();
  const b = await d.start("b", 2);
  order.push("b opens");
  assert.deepEqual(order, ["lost to 2", "b opens"]);
  assert.ok(b.waited > 0 && b.waited <= BEAT_MS + 2_000, `it waited ${b.waited} ms`);
  assert.equal(b.lease.left?.clean, false, "it was cut off, whatever it had begun");
  assert.throws(() => a.lease.guard(), /machine number 2 has this data folder now/);
  b.lease.guard();
  assert.deepEqual(d.names(), ["2.json"], "the claim before is gone with its machine");
  assert.deepEqual([takenOver(a.lease.held), takenOver(b.lease.held)], [2, 0]);
});

// Two copies of one machine, woken from the same picture of it, have one name, one boot and one number between them.
test("a number has one owner: a machine whose number another start claimed again writes no more, and leaves that claim as it is", async () => {
  const d = drive();
  const a = await d.start("a", 1);
  endsAsTaken(a);
  const twin = await d.start("a", 1);
  assert.equal(twin.ok, true);
  await d.pass(HOLD_MS + 1_000);
  assert.throws(() => a.lease.guard(), /another start under number 1 has this data folder now/);
  assert.deepEqual([d.claim(1).by, d.claim(1).ended], [twin.lease.held.by, null]);
  twin.lease.guard();
});

test("a beat written before something newer was said is not put over it", async () => {
  const d = drive();
  const a = await d.start("a", 1);
  const beat = d.beat("a");
  a.lease.opens();
  await beat;
  assert.equal(d.claim(1).opened, true);
  await d.pass(BEAT_MS + 1_000);
  assert.equal(d.claim(1).opened, true);
  assert.deepEqual(d.names(), ["1.json"], "nothing is left beside it");
});

test("a beat begun before another start claimed the number is not put over that claim", async () => {
  const d = drive();
  const a = await d.start("a", 1);
  endsAsTaken(a);
  const beat = d.beat("a");
  const claim = { ...d.claim(1), by: "another start" };
  writeFileSync(join(d.dir, "machines", "1.json"), JSON.stringify(claim));
  await beat;
  assert.deepEqual(d.claim(1), claim);
  assert.throws(() => a.lease.guard(), /another start under number 1/);
});

test("a claim that cannot be written whole ends nobody", async () => {
  const d = drive();
  const a = await d.start("a", 1);
  // Where its words are written first, they cannot be: a drive with no room left, say.
  await assert.rejects(d.start("b", 2, { version: /** @type {any} */ ({ toJSON() { throw new Error("no room"); } }) }), /no room/);
  assert.deepEqual(d.names(), ["1.json"]);
  a.lease.guard();
});

test("of two machines that claim at the same moment one opens the folder, whichever finishes its claim first", async () => {
  const d = drive();
  // Both read the folder empty; the lower one has claimed, looked and opened before the higher one's claim is there.
  /** @type {(v?: unknown) => void} */
  let go = () => {};
  const higher = d.start("b", 3, { lock: () => new Promise((r) => (go = r)) });
  const lower = await d.start("a", 2);
  assert.equal(lower.ok, true);
  endsAsTaken(lower);
  go();
  const b = await higher;
  assert.deepEqual([b.ok, b.waited > 0], [true, true], "it waits for the one that claimed since it first looked");
  assert.throws(() => lower.lease.guard(), /machine number 3/);
  // The other way round: the higher claim is there before the lower one's is.
  const e = drive();
  const late = e.start("a", 2, { lock: () => new Promise((r) => (go = r)) });
  assert.equal((await e.start("b", 3)).ok, true);
  go();
  assert.match((await late).why, /machine number 3 took this data folder meanwhile/);
});

test("a machine that died while it waited for the one before still waits for it as it starts again", async () => {
  const d = drive();
  const a = await d.start("a", 1);
  await d.pass(20_000);
  d.frozen.add("a");
  await assert.rejects(d.start("b", 2, { pause: async () => { throw new Error("killed"); } }), /killed/);
  const again = await d.start("b", 2);
  assert.ok(again.waited >= HOLD_MS, `it waited ${again.waited} ms`);
  const next = drive();
  await next.start("a", 1);
  await next.pass(20_000);
  next.frozen.add("a");
  await assert.rejects(next.start("b", 2, { pause: async () => { throw new Error("killed"); } }), /killed/);
  assert.ok((await next.start("b", "next")).waited >= HOLD_MS);
  assert.ok(a.ok);
});

test("a machine that stood still while another took the folder writes nothing as it wakes", async () => {
  const d = drive();
  const a = await d.start("a", 1);
  /** @type {number[]} */
  const lost = [];
  a.lease.onLost((by) => void lost.push(by));
  await d.pass(20_000);
  d.frozen.add("a");
  const b = await d.start("b", 2);
  assert.ok(b.waited >= HOLD_MS, `a look from before the claim may count for ${HOLD_MS} ms, and it waited ${b.waited}`);
  // Its timers have not run yet: the write that comes first asks for itself.
  assert.throws(() => a.lease.guard(), /machine number 2/);
  assert.deepEqual(lost, [2]);
});

test("a machine that wakes says that it runs before it writes again, so the next one waits for it; one that cannot say so writes nothing", async () => {
  const d = drive();
  const a = await d.start("a", 1);
  d.frozen.add("a");
  await d.pass(GONE_MS + 10_000);
  a.lease.guard();
  const said = d.claim(1).beatAt;
  const b = await d.start("b", 2);
  assert.ok(said > 1_800_000_000_000 && b.waited >= HOLD_MS, "silent for long, and yet it had begun to write again");
  const e = drive();
  const c = await e.start("c", 1);
  e.frozen.add("c");
  await e.pass(HOLD_MS + 1_000);
  removeTreeSync(join(e.dir, "machines"));
  writeFileSync(join(e.dir, "machines"), "no folder: nothing can be written in it");
  assert.throws(() => c.lease.guard());
});

test("one that stopped is followed at once, and one silent for long without a wait", async () => {
  const d = drive();
  const a = await d.start("a", 1);
  a.lease.opens();
  a.lease.release();
  await d.pass(5_000);
  const b = await d.start("b", 2);
  assert.deepEqual([b.waited, b.lease.left?.clean, b.lease.left?.version], [0, true, "1.0.0"]);
  b.lease.opens();
  d.frozen.add("b");
  await d.pass(GONE_MS + 10_000);
  const c = await d.start("c", "next");
  assert.deepEqual([c.ok, c.waited, c.lease.number, c.lease.left?.clean], [true, 0, 3, false]);
});

test("a start that never opened the data hands on what the one before it left", async () => {
  const d = drive();
  const a = await d.start("a", 1, { version: "1.0.0" });
  a.lease.opens();
  d.frozen.add("a");
  await d.pass(GONE_MS + 1_000);
  const b = await d.start("b", 2, { version: "2.0.0" });
  b.lease.release();
  await d.pass(2_000);
  const c = await d.start("c", 3, { version: "2.0.0" });
  assert.deepEqual([c.lease.left?.version, c.lease.left?.clean], ["1.0.0", false], "its config did not read, say: the data is still as 1.0.0 left it as it died");
  c.lease.release();
  const again = await d.start("c", 3, { version: "2.0.0" });
  assert.equal(again.lease.left?.version, "1.0.0");
  again.lease.release();
  await d.pass(2_000);
  // The next one dies before it has read what it follows, and the one after that is told all the same.
  await assert.rejects(d.start("d", 4, { version: "2.0.0", lock: async () => writeFileSync(join(d.dir, "machines", "4.json"), JSON.stringify({ ...d.claim(3), number: 4, by: "d", machine: "d", ended: null, left: null, beatAt: 1 })) }).then((r) => { if (!r.ok) throw new Error(r.why); }), /another machine took number 4/);
  const e = await d.start("e", 5, { version: "2.0.0" });
  assert.deepEqual([e.lease.left?.version, e.lease.left?.clean], ["1.0.0", false]);
});

test("a start lock another machine left holds nobody, whatever runs here under its pid", async () => {
  const dir = scratchDir("filament-locked-");
  const theirs = await takeStartLock(dir, { pid: process.pid, machine: "another" });
  assert.equal(theirs.ok, true);
  assert.equal(await startLockHeld(dir), false);
  const ours = await takeStartLock(dir, { pid: process.pid + 1, machine: "this one", alive: () => true });
  assert.equal(ours.ok, true);
  /** @type {any} */ (theirs).release();
  assert.match(readFileSync(join(dir, "filament.lock"), "utf8"), /this one/, "its own alone is let go");
});

test("a number is used once: a lower one, another machine's own and one just taken are refused, and a machine may start again with its own", async () => {
  const d = drive();
  const a = await d.start("a", 5);
  let locked = 0;
  const lock = async () => void locked++;
  assert.match((await d.start("b", 4, { lock })).why, /machine number 5 has this data folder, so number 4 may not open it/);
  assert.match((await d.start("b", 5, { lock })).why, /machine number 5 was used by another machine/);
  assert.match((await d.start("a", 5, { lock, bootedAt: 900_000_000 })).why, /used by another machine/, "a copy of its disk, by the same name");
  assert.equal(locked, 0, "one refused leaves the start lock of the machine that runs as it is");
  a.lease.guard();
  assert.match((await d.start("a", 5, { pid: 8, runs: async () => true })).why, /another Filament on this machine \(pid 7\) runs as machine number 5/);
  const again = await d.start("a", 5, { pid: 8 });
  assert.deepEqual([again.ok, again.waited, again.lease.number], [true, 0, 5]);
  assert.deepEqual([machineNumberOf("12"), machineNumberOf(" next ")], [12, "next"]);
  for (const bad of ["0", "-1", "1.5", "one", "", "1000000000000000"]) assert.throws(() => machineNumberOf(bad), /whole number/);
  const far = drive();
  await far.start("a", 999_999_999_999_999);
  await far.pass(1_000);
  far.frozen.add("a");
  const past = await far.start("b", "next");
  assert.deepEqual([past.lease.number, (await far.start("c", 1)).ok], [1_000_000_000_000_000, false]);
});

// Two machines whose service starts Filament again as it ends would else take the folder from one another for ever.
test("next leaves a machine that runs alone, one busy for a while too, and takes the folder of one that died", async () => {
  const d = drive();
  const a = await d.start("a", "next");
  assert.equal(a.lease.number, 1);
  await d.pass(12_000);
  assert.match((await d.start("b", "next")).why, /machine number 1 has this data folder open now/);
  // Its thread is held for 10 s: no beat comes, and it runs all the same.
  d.frozen.add("a");
  let held = 0;
  const no = await d.start("b", "next", { pause: async (/** @type {number} */ ms) => { if ((held += ms) >= 10_000) d.frozen.delete("a"); await d.pass(ms); } });
  assert.match(no.why, /machine number 1 has this data folder open now/);
  a.lease.guard();
  assert.deepEqual(d.names(), ["1.json"], "it claimed nothing");
  d.frozen.add("a");
  const b = await d.start("b", "next");
  assert.deepEqual([b.ok, b.lease.number], [true, 2]);
  assert.ok(b.waited >= HOLD_MS && b.waited < 2 * HOLD_MS, "the silence it saw before its claim counts after it");
});

test("a claim its machine died writing is waited for as one that runs, never read as nobody's", async () => {
  const d = drive();
  const a = await d.start("a", 1);
  a.lease.opens();
  a.lease.release();
  await d.pass(2_000);
  writeFileSync(join(d.dir, "machines", "2.json"), "");
  assert.match((await d.start("b", 2)).why, /number 2 was used by another machine/);
  const b = await d.start("b", 3);
  assert.deepEqual([b.ok, b.waited >= HOLD_MS, b.lease.left?.version], [true, true, "1.0.0"]);
  const e = drive();
  mkdirSync(join(e.dir, "machines"));
  writeFileSync(join(e.dir, "machines", "1.json"), "");
  const c = await e.start("c", "next");
  assert.deepEqual([c.ok, c.lease.number, c.waited >= HOLD_MS], [true, 2, true]);
});

test("a start that failed is no clean stop: the next one looks through what it left", async () => {
  const d = drive();
  for (const [number, code, clean] of /** @type {[number, number | undefined, boolean | undefined][]} */ ([[1, 1, undefined], [2, undefined, false], [3, 0, true]])) {
    const m = await d.start("a", number);
    assert.equal(m.lease.left?.clean, clean);
    m.lease.opens();
    m.lease.release(code);
  }
});

test("every store asks before it writes: refused, in words, once another machine has the folder", async () => {
  const dir = scratchDir("filament-fence-");
  const bus = createEventBus();
  const archive = new Archive({ file: join(dir, "archive.db"), drive: { dir, number: 1, by: "a" } });
  ends.push(() => archive.close());
  assert.equal(Number(Object.values(archive.db.prepare("PRAGMA synchronous").get() || {})[0]), 2, "each commit is on the drive as it is made");
  const plain = new Archive({ file: join(dir, "plain.db") });
  ends.push(() => plain.close());
  assert.equal(Number(Object.values(plain.db.prepare("PRAGMA synchronous").get() || {})[0]), 1, "as ever on a computer of one's own");
  const runs = createRunLog({ events: bus, dataDir: dir, config: () => ({ observability: { runEvents: { persist: true, retentionDays: 7, maxPerRun: 50, keepRuns: 10 } } }), disk: DRIVE_DISK });
  runs.startRun({ id: "r1", kind: "agent-turn", meta: {} });
  await runs.close();
  const file = join(dir, "runs", "r1.jsonl");
  const had = readFileSync(file, "utf8");

  const box = createOutbox({ file: join(dir, "feed.jsonl"), send: async () => {} });
  const fed = readFileSync(join(dir, "feed.jsonl"), "utf8");

  const open = fenceWrites(() => {
    throw new Error("machine number 2 has this data folder now");
  });
  try {
    assert.throws(() => archive.chainForKey("h:one", { cwd: dir, client: "harness", model: "m" }), /machine number 2/);
    writeFileSync(join(dir, "a.tmp"), "new");
    writeFileSync(join(dir, "a.json"), "old");
    assert.throws(() => replaceFileSync(join(dir, "a.tmp"), join(dir, "a.json")), /machine number 2/);
    await assert.rejects(replaceFile(join(dir, "a.tmp"), join(dir, "a.json")), /machine number 2/);
    assert.equal(readFileSync(join(dir, "a.json"), "utf8"), "old");
    await assert.rejects(box.put([{ a: 1 }]), /machine number 2/);
    assert.equal(readFileSync(join(dir, "feed.jsonl"), "utf8"), fed);
    const late = createRunLog({ events: createEventBus(), dataDir: dir, config: () => ({ observability: { runEvents: { persist: true, retentionDays: 7, maxPerRun: 50, keepRuns: 10 } } }), disk: DRIVE_DISK });
    late.startRun({ id: "r1", kind: "agent-turn", meta: {} });
    await late.close();
    assert.equal(readFileSync(file, "utf8"), had);
    assert.throws(() => removeFileSync(join(dir, "a.json")), /machine number 2/);
    await assert.rejects(removeFile(join(dir, "a.json")), /machine number 2/);
    assert.throws(() => removeTreeSync(join(dir, "runs")), /machine number 2/);
    await assert.rejects(removeTree(join(dir, "runs")), /machine number 2/);
    assert.equal(await rotateLog(join(dir, "a.json")), false);
    /** @type {string[]} */
    const failed = [];
    await writeWhole(join(dir, "a.json"), "late", (e) => void failed.push(e.message));
    assert.deepEqual([failed.length, readFileSync(join(dir, "a.json"), "utf8")], [1, "old"], "an agents' session map too");
    assert.deepEqual([existsSync(join(dir, "a.json")), existsSync(file)], [true, true]);
  } finally {
    open();
  }
  // Asked before each file: a machine that stood still in the middle of a removal leaves the rest.
  mkdirSync(join(dir, "tree", "in"), { recursive: true });
  for (const n of ["a", "b", "in/c"]) writeFileSync(join(dir, "tree", n), n);
  for (const remove of [removeTreeSync, removeTree]) {
    let asked = 0;
    const shut = fenceWrites(() => {
      if (++asked > 1) throw new Error("machine number 2 has this data folder now");
    });
    const before = readdirSync(join(dir, "tree"), { recursive: true }).length;
    try {
      await assert.rejects(async () => remove(join(dir, "tree")), /machine number 2/);
    } finally {
      shut();
    }
    assert.ok(readdirSync(join(dir, "tree"), { recursive: true }).length >= before - 1);
  }
  mayWrite();
  assert.ok(archive.chainForKey("h:one", { cwd: dir, client: "harness", model: "m" }).id);
});

test("a run's events a turn goes on by are on the drive as they are written; its words are not waited for", async () => {
  const dir = scratchDir("filament-synced-");
  const bus = createEventBus();
  let synced = 0;
  const runs = createRunLog({
    events: bus, dataDir: dir, config: () => ({ observability: { runEvents: { persist: true, retentionDays: 7, maxPerRun: 50, keepRuns: 10 } } }),
    disk: { ...DRIVE_DISK, sync: async (fd) => (synced++, /** @type {any} */ (DRIVE_DISK).sync(fd)) },
  });
  const file = join(dir, "runs", "r1.jsonl");
  /** @param {any} [e] */
  const after = async (e) => {
    if (e) bus.publish("run:r1", e);
    const had = existsSync(file) ? readFileSync(file, "utf8").length : 0;
    for (let i = 0; i < 200 && (existsSync(file) ? readFileSync(file, "utf8").length : 0) === had; i++) await new Promise((r) => setTimeout(r, 5));
    await new Promise((r) => setTimeout(r, 20));
    return synced;
  };
  runs.startRun({ id: "r1", kind: "coding-agent", meta: {} });
  assert.equal(await after(), 1, "what was asked");
  assert.equal(await after({ type: "round-text", round: 1, text: "Reading.", block: 0 }), 1);
  assert.equal(await after({ type: "ask", round: 1, id: "q1", questions: [] }), 2);
  assert.equal(await after({ type: "ask-end", round: 1, id: "q1", outcome: "answered" }), 3);
  await runs.close();
});

test("an answer is told as taken once it is on the drive, whoever says it in the run", async () => {
  const dir = scratchDir("filament-kept-");
  const bus = createEventBus();
  const config = () => ({ observability: { runEvents: { persist: true, retentionDays: 7, maxPerRun: 50, keepRuns: 10 } } });
  let letGo = () => {};
  /** @type {Promise<void> | null} */
  let held = null;
  const runs = createRunLog({ events: bus, dataDir: dir, config, disk: { ...DRIVE_DISK, sync: async (fd) => (await held, /** @type {any} */ (DRIVE_DISK).sync(fd)) } });
  runs.startRun({ id: "r1", kind: "coding-agent", meta: {} });
  const asked = runs.awaitAnswer("r1", "q1").then((a) => bus.publish("run:r1", { type: "ask-end", round: 1, id: "q1", outcome: a.outcome }));
  await runs.kept("r1");
  held = new Promise((r) => (letGo = () => r()));
  assert.equal(runs.answer("r1", "q1", { outcome: "answered" }).ok, true);
  let kept = false;
  const told = runs.kept("r1").then(() => (kept = true));
  await asked;
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(kept, false);
  letGo();
  await told;
  assert.match(readFileSync(join(dir, "runs", "r1.jsonl"), "utf8"), /"ask-end"/);
  await runs.close();
  await runs.kept("r1");
  const plain = createRunLog({ events: createEventBus(), dataDir: scratchDir("filament-kept-"), config });
  plain.startRun({ id: "r2", kind: "coding-agent", meta: {} });
  await plain.kept("r2");
  await plain.close();
});

test("filament start under a number ends with exit 7 as another machine takes the folder, and refuses a number that is not higher", async () => {
  const dir = scratchDir("filament-numbered-");
  const cfg = /** @type {any} */ (defaultConfig());
  cfg.server.inboundKeys = ["test-key"];
  cfg.observability.logFile = "";
  cfg.memory.enabled = false;
  writeFileSync(join(dir, "config.json"), JSON.stringify(cfg));
  const bin = fileURLToPath(new URL("../bin/filament.js", import.meta.url));
  /** @param {string} number @param {(out: string) => void} [heard] @returns {Promise<{ code: number | null, out: string }>} */
  const start = (number, heard = () => {}) =>
    new Promise((resolve) => {
      const c = spawn(SELF, [bin, "--data-dir", dir, "--port", "0"], { env: selfEnv({ ...process.env, FILAMENT_SUPERVISOR: "test", FILAMENT_MACHINE_NUMBER: number }), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      ends.push(() => c.kill());
      let out = "";
      const take = (/** @type {Buffer} */ d) => heard((out += d));
      c.stdout.on("data", take);
      c.stderr.on("data", take);
      c.on("exit", (code) => resolve({ code, out }));
    });
  /** @type {Promise<any> | null} */
  let other = null;
  const first = await start("3", (out) => {
    if (!other && /inbound key/.test(out)) other = takeLease(dir, 4, { machine: "another" });
  });
  assert.equal(first.code, 7, first.out);
  assert.match(first.out, /machine number 4 has this data folder now, so this one ends/);
  const taken = /** @type {any} */ (await other);
  assert.equal(taken.ok, true);
  assert.equal(taken.lease.left.clean, false);
  const late = await start("4");
  assert.equal(late.code, 7, late.out);
  assert.match(late.out, /machine number 4 was used by another machine/);
  assert.equal((await start("x")).code, 2);
  taken.lease.release();
});
