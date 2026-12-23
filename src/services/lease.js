// @ts-check
// One machine at a time on a data folder that moves between machines: a drive a website hands to each machine it
// starts in turn (`filament start --machine-number`). The start lock (cli/listening.js) knows the processes of one
// machine alone. Here each machine claims the folder with a number higher than every one before, in a file only one
// can make (`machines/<number>.json`), and the highest number holds the folder:
// - The holder writes every BEAT_MS that it runs, then looks whether a higher number came. One that finds one ends,
//   and until then its writes are refused (files/write-fence.js).
// - A look counts for HOLD_MS. A process that stood still longer (a machine put to sleep and woken) says that it runs
//   and looks again before it writes anything.
// - The next machine claims first and reads the claims before it after. It opens nothing until each of those has ended,
//   was silent for GONE_MS, or can no longer hold a look from before the claim. The machines' clocks agree within half a minute.
// What no program can take back is a write the system was already doing as its machine stood still: the drive itself
// must serve one machine at a time. Nor can two machines woken from one snapshot of a running one's memory be told
// apart: each machine starts on its own.
import { randomUUID } from "node:crypto";
import { linkSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, writeFileSync } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { hostname, uptime } from "node:os";
import { join } from "node:path";
import { removeFileSync } from "../files/remove-tree.js";
import { whileHeldSync } from "../files/replace-file.js";

/** The folder of the claims, in the data folder. */
export const MACHINES_DIR = "machines";
/** The exit of a Filament whose data folder is another machine's: one that took it over, or that has it yet. */
export const ANOTHER_MACHINE = 7;
export const BEAT_MS = 5_000;
export const HOLD_MS = 15_000;
export const GONE_MS = 45_000;
/** A claim whose beat stood still this long, or that was there this long before another's, holds no look any more. */
export const QUIET_MS = HOLD_MS + 2_000;
/** How long after a machine said it ended the next one waits: a program it ran may still be at its last write. */
const LAST_WRITES_MS = 1_000;
/** Two boots of a computer that names none are the same where they began this close: its clock may be set meanwhile. */
const SAME_BOOT_MS = 120_000;

/**
 * What the last Filament that opened the data left: its version, whether it stopped as one does, and when it last said
 * it runs, by its own clock.
 * @typedef {{ version: string, clean: boolean, lastAt: number }} Left
 * A claim. `by`: the start that made it, as no other is named; `machine`, `bootedAt`: where its holder ran; `beatAt`: when it last said it runs; `opened`: whether it opened
 * the data; `ended`: "clean" where it stopped, "cut" where it failed, "over" where a higher number ended it, null while it runs, or since it
 * died; `left`: what it found left.
 * @typedef {{ number: number, by: string, machine: string, bootedAt: number, pid: number, made?: string, version: string, startedAt: number, beatAt: number,
 *   opened: boolean, ended: "clean" | "over" | "cut" | null, left: Left | null }} Claim
 * @typedef {{ dir: string, number: number, by: string }} Held  the claims' folder, and this start's claim in it: `takenOver` asks by them, on a thread and in another process too
 * @typedef {{ number: number, left: Left | null, held: Held, guard: () => void, opens: () => void, onLost: (fn: (number: number) => void) => void, release: (code?: number) => void }} Lease
 *   `guard` throws where this machine may not write; `opens` says the data is opened from here on, by this version
 */

/**
 * The machine this process runs on, told apart from every other: Linux's boot and the process's own space of pids (two
 * containers of one host share the first alone); elsewhere the computer's name, with when it was started (`bootedAt`).
 */
export function thisMachine() {
  try {
    return `${readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim()} ${readlinkSync("/proc/self/ns/pid")}`;
  } catch {
    return hostname();
  }
}

const NAMED = /^(\d{1,16})\.json$/;
/** The numbers claimed, by the names of a claims' folder, the highest first. @param {string[]} names */
const numbersIn = (names) => names.flatMap((n) => (NAMED.test(n) ? [Number.parseInt(n, 10)] : [])).sort((a, b) => b - a);
const highestOf = (/** @type {string[]} */ names) => numbersIn(names)[0] ?? 0;

/**
 * The number of the claim the folder is held by, where it is no longer `held`'s: a higher one, or its own made again by
 * another start, as two copies of one machine do. 0 while it is.
 * @param {Held} held @param {string[]} [names]  the claims' folder's
 */
export function takenOver({ dir, number, by }, names = readdirSync(dir)) {
  const highest = highestOf(names);
  if (highest > number) return highest;
  const own = claimAt(join(dir, `${number}.json`));
  return own && own.by !== by ? number : 0;
}

/** Who has the data folder now, to the start of machine `number`. @param {number} by @param {number} number */
export const holderWords = (by, number) => (by === number ? `another start under number ${number}` : `machine number ${by}`);

/** @param {string} text @returns {Claim | null} */
const claimOf = (text) => {
  try {
    const c = JSON.parse(text);
    if (!c || !Number.isSafeInteger(c.number)) return null;
    return { ...c, by: String(c.by ?? ""), machine: String(c.machine ?? ""), bootedAt: Number(c.bootedAt) || 0, version: String(c.version ?? ""), beatAt: Number(c.beatAt) || 0, opened: c.opened === true, ended: c.ended === "clean" || c.ended === "over" ? c.ended : null, left: c.left ?? null };
  } catch {
    return null;
  }
};
/** @param {string} file */
const claimAt = (file) => {
  try {
    return claimOf(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};
/** What the data was left as, by a claim on it. @param {Claim} c @returns {Left | null} */
const leftBy = (c) => (c.opened ? { version: c.version, clean: c.ended === "clean", lastAt: c.beatAt } : c.left);

/** "a moment ago", "40 s ago", "3 h ago". @param {number} ms */
const agoWords = (ms) => (ms < 2_000 ? "a moment ago" : ms < 120_000 ? `${Math.round(ms / 1000)} s ago` : ms < 7_200_000 ? `${Math.round(ms / 60_000)} min ago` : `${Math.round(ms / 3_600_000)} h ago`);

/**
 * What `--machine-number` says: a whole number from 1, or "next". Throws, in words, on anything else.
 * @param {unknown} said @returns {number | "next"}
 */
export function machineNumberOf(said) {
  const s = String(said ?? "").trim();
  if (s === "next") return "next";
  if (/^[1-9]\d{0,14}$/.test(s)) return Number(s);
  throw new Error("--machine-number is a whole number, higher than that of each machine before, or next");
}

/**
 * Claim the data folder for this machine, before anything in it is opened.
 * @param {string} dataDir @param {number | "next"} asked
 * @param {{ version?: string, lock?: () => Promise<unknown>, machine?: string, bootedAt?: number, pid?: number, now?: () => number, mono?: () => number,
 *   pause?: (ms: number) => Promise<unknown>, every?: (fn: () => Promise<void>, ms: number) => () => void, made?: string,
 *   runs?: (pid: number, row: { startedAt: number, made?: string }) => Promise<boolean>, log?: (line: string) => void }} [o]
 *   `lock`: takes the machine's own start lock: once the number may be this machine's, so one refused leaves the lock of
 *   another machine as it is; `made`, `runs`: this process's making, and whether one of this machine runs still, as the start lock tells them
 * @returns {Promise<{ ok: true, lease: Lease } | { ok: false, why: string }>}
 */
export async function takeLease(dataDir, asked, { version = "", lock = async () => {}, machine = thisMachine(), bootedAt = Date.now() - uptime() * 1000, pid = process.pid, now = Date.now, mono = () => performance.now(), pause = (ms) => new Promise((r) => setTimeout(r, ms)), every = unrefEvery, made, runs = async () => true, log = () => {} } = {}) {
  const dir = join(dataDir, MACHINES_DIR);
  const fileOf = (/** @type {number} */ n) => join(dir, `${n}.json`);
  mkdirSync(dir, { recursive: true });
  const numbers = async () => numbersIn(await readdir(dir));
  /** @param {number} n */
  const read = async (n) => claimOf(await readFile(fileOf(n), "utf8").catch(() => ""));
  /** Whether a claim is of this machine, since its last start. @param {Claim | null} c */
  const here = (c) => !!c && c.machine === machine && Math.abs(c.bootedAt - bootedAt) < SAME_BOOT_MS;
  /** Whether a claim of this machine is held by a process that runs. @param {Claim} c */
  const runsHere = async (c) => c.pid !== pid && c.ended === null && (await runs(c.pid, { startedAt: c.startedAt, ...(c.made ? { made: c.made } : {}) }));
  /** Each claim's beat, and since when it stands still, by this machine's own clock. @type {Map<number, { beatAt: number, since: number }>} */
  const beats = new Map();
  /** Whether the holder of a claim, as it reads now, may write no more: null where its words do not read. @param {number} n @param {Claim | null} c */
  const done = async (n, c) => {
    const had = beats.get(n);
    if (!had || had.beatAt !== (c?.beatAt ?? 0)) beats.set(n, { beatAt: c?.beatAt ?? 0, since: mono() });
    else if (mono() - had.since >= QUIET_MS) return true;
    if (!c) return false;
    return c.ended !== null || (here(c) ? !(await runsHere(c)) : now() - c.beatAt > GONE_MS);
  };

  const top = (await numbers())[0] ?? 0;
  const newest = top ? await read(top) : null;
  if (typeof asked === "number") {
    if (top > asked) return { ok: false, why: `machine number ${top} has this data folder, so number ${asked} may not open it: a machine's number is higher than that of each one before` };
    if (top === asked && !here(newest)) return { ok: false, why: `machine number ${asked} was used by another machine${newest ? ` (${agoWords(now() - newest.beatAt)})` : ""}: give this one a higher number` };
  } else if (top && !here(newest)) {
    // Two machines that each start Filament again when it ends would take the folder from one another for ever.
    let first = newest;
    for (let c = newest; !(await done(top, c)); c = await read(top)) {
      if (c === newest) log(`machine number ${top} had this data folder ${c ? agoWords(now() - c.beatAt) : "a moment ago"}: seeing whether it still runs`);
      first ??= c;
      if (c && first && c.beatAt !== first.beatAt) return { ok: false, why: `machine number ${top} has this data folder open now: stop Filament there first, or name this machine's number yourself to take it over` };
      await pause(500);
    }
  }
  await lock();

  const number = typeof asked === "number" ? asked : top + 1;
  const own = number === top ? newest : null;
  /** @type {Claim} */
  const claim = { number, by: randomUUID(), machine, bootedAt, pid, made, version, startedAt: now(), beatAt: now(), opened: false, ended: null, left: null };
  /** @type {Held} */
  const held = { dir, number, by: claim.by };
  const file = fileOf(number);
  const part = `${file}.${claim.by}.part`;
  const words = () => `${JSON.stringify(claim)}\n`;
  /** How often the claim was written: a beat begun before the newest is not put over it. */
  let written = 0;
  /** The claim written whole over this machine's own. */
  const writeSync = () => {
    written++;
    writeFileSync(`${part}2`, words(), { flush: true });
    whileHeldSync(() => renameSync(`${part}2`, file));
  };
  /** The claim made where none is: whole or not at all, or a drive with no room left would end the machine that runs. */
  const makeSync = () => {
    try {
      writeFileSync(part, words(), { flush: true });
      try {
        linkSync(part, file);
      } catch (/** @type {any} */ e) {
        if (e?.code === "EEXIST") throw e;
        // A drive with no links.
        writeFileSync(file, words(), { flag: "wx", flush: true });
      }
    } finally {
      removeFileSync(part);
    }
  };
  if (own) {
    if (await runsHere(own)) return { ok: false, why: `another Filament on this machine (pid ${own.pid}) runs as machine number ${number}` };
    claim.left = leftBy(own);
    writeSync();
  } else
    try {
      makeSync();
    } catch (/** @type {any} */ e) {
      if (e?.code !== "EEXIST") throw e;
      return { ok: false, why: `another machine took number ${number} at this moment: it has this data folder` };
    }
  const claimedAt = mono();

  let gone = false;
  let over = 0;
  /** When the look that counts began, by both clocks: one of them may stand still while the machine sleeps. */
  let seen = { at: claim.beatAt, m: claimedAt };
  /** @type {((number: number) => void)[]} */
  const told = [];
  /** @param {number} by */
  const lose = (by) => {
    if (over || gone) return;
    over = by;
    stopBeat();
    for (const fn of told) fn(by);
  };
  /** What a look found, begun at `at` after the beat was written: said to run, a machine is waited for by the next. @param {string[]} names @param {{ at: number, m: number }} at */
  const looked = (names, at) => {
    const other = takenOver(held, names);
    if (other) lose(other);
    else seen = at;
  };
  let beating = false;
  const beat = async () => {
    if (beating || over || gone) return;
    beating = true;
    const at = { at: now(), m: mono() };
    try {
      const other = takenOver(held);
      if (other) return lose(other);
      claim.beatAt = at.at;
      const before = written;
      await writeFile(part, words(), { flush: true });
      if (gone || written !== before) return removeFileSync(part);
      const since = takenOver(held);
      if (since) return lose(since);
      renameSync(part, file);
      looked(await readdir(dir), at);
    } catch {
      // Not said, so not held: a write from here on asks for itself (`guard`).
      const highest = highestOf(await readdir(dir).catch(() => []));
      if (highest > number) lose(highest);
    } finally {
      beating = false;
    }
  };
  const stopBeat = every(beat, BEAT_MS);

  const fresh = () => now() >= seen.at && now() - seen.at < HOLD_MS && mono() - seen.m < HOLD_MS;
  const guard = () => {
    if (!over && !fresh()) {
      const at = { at: now(), m: mono() };
      const other = takenOver(held);
      if (other) lose(other);
      else {
        claim.beatAt = at.at;
        writeSync();
        looked(readdirSync(dir), at);
      }
    }
    if (over) throw Object.assign(new Error(`${holderWords(over, number)} has this data folder now: nothing more is written here`), { code: "EMACHINE" });
  };
  /** Let go of as the process ends: `clean` where it ended as asked, by its exit code. @param {number} [code] */
  const release = (code = 0) => {
    if (gone) return;
    stopBeat();
    gone = true;
    claim.ended = over ? "over" : code === 0 ? "clean" : "cut";
    claim.beatAt = now();
    try {
      // Its number another start's by now, the claim there is that one's.
      if (over !== number) writeSync();
    } catch {}
  };
  /** @param {number} by @returns {{ ok: false, why: string }} */
  const taken = (by) => {
    lose(by);
    release();
    return { ok: false, why: `${holderWords(by, number)} took this data folder meanwhile` };
  };

  // Every claim there before this one was made is among those read after it, and a later one ends this.
  /** @type {Map<number, Claim | null>} */
  const earlier = new Map();
  let waits = false;
  for (;;) {
    const all = await numbers();
    if (all[0] > number) return taken(all[0]);
    let open = 0;
    for (const n of all.filter((x) => x < number)) {
      earlier.set(n, await read(n));
      if (!(await done(n, earlier.get(n) ?? null)) && mono() - claimedAt < QUIET_MS) open ||= n;
    }
    if (!open) break;
    if (!waits) log(`waiting for machine number ${open} to let this data folder go`);
    waits = true;
    await pause(500);
  }
  if ([...earlier.values()].some((c) => c?.ended && now() - c.beatAt < LAST_WRITES_MS)) await pause(LAST_WRITES_MS);
  const highest = (await numbers())[0];
  if (highest > number) return taken(highest);
  const claims = [...earlier.values()].filter((c) => c !== null).sort((a, b) => b.number - a.number);
  claim.left ??= claims.map(leftBy).find((l) => l !== null) ?? null;
  guard();
  writeSync();
  for (const n of readdirSync(dir))
    if (Number.parseInt(n, 10) < number)
      try {
        removeFileSync(join(dir, n));
      } catch {}
  return {
    ok: true,
    lease: {
      number, left: claim.left, held, guard, release,
      opens: () => {
        claim.opened = true;
        guard();
        writeSync();
      },
      onLost: (fn) => void (over ? fn(over) : told.push(fn)),
    },
  };
}

/** @param {() => Promise<void>} fn @param {number} ms */
function unrefEvery(fn, ms) {
  const t = setInterval(() => void fn(), ms);
  t.unref();
  return () => clearInterval(t);
}
