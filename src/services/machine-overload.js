// @ts-check
// When this machine is overloaded while chats work on it, and when it no longer is: its memory all but gone, its CPUs
// full for minutes, or a disk of theirs all but full. One word as a spell begins and one as it ends, never one a look:
// each begins at a hard limit, held a while, and ends below a softer one, held a while too, so nothing that moves about
// a limit is said twice. A gauge says a machine runs short long before (machines/gauges.js); the desktop
// app marks its Machines button and that machine's row in its menu by this (desktop/lib/rail.js `railRows`). Watched only
// while a page or a window listens (http/events.js), from the CPUs' own counters alone while no chat works.
import { cpus as osCpus } from "node:os";
import { busyBetween } from "./machine-caps.js";

/** How often the machine is looked at. */
export const LOOK_MS = 15_000;
/** The CPUs are full at this share of their time, over this long: a build of a few minutes is ordinary work. */
export const CPU_FULL = 95;
export const CPU_MS = 5 * 60_000;
/** The memory is all but gone with this share left, for this long; a Mac says so itself. */
export const MEMORY_OUT = 0.07;
export const MEMORY_MS = 30_000;
/** A disk is all but full with less than both of these. */
export const DISK_OUT_BYTES = 5 * 1024 ** 3;
export const DISK_OUT = 0.05;
/** A spell is over once it was calm this long: the CPUs under this share, */
export const CALM_MS = 2 * 60_000;
export const CPU_CALM = 90;
/** this share of the memory left, */
export const MEMORY_CALM = 0.1;
/** and this many times the room a full disk has. */
export const DISK_CALM = 1.4;
/** A look this late slept through what came before it: the machine was suspended. */
const SLEPT_MS = 3 * LOOK_MS;
/** How long the watch goes on once nobody listens: a page loaded again finds its spell where it was. */
export const LINGER_MS = 2 * 60_000;

/** @typedef {{ times: Record<string, number> }[]} Cpus */
/** @typedef {{ availableBytes: number, totalBytes: number, pressure: string | null }} Memory */
/** @typedef {{ drive: string | null, freeBytes: number, totalBytes: number }} Disk */
/**
 * What the machine is overloaded in, since when, and the figures as it began: the memory's, or the disk's.
 * @typedef {{ of: "memory" | "cpu" | "disk", since: number, freeBytes?: number, totalBytes?: number, drive?: string }} Spell
 */
/** @typedef {{ at: number, clock: number, cpus: Cpus, working: boolean, memory: Memory | null, disks: readonly Disk[] | null }} Look  `at`: the time that passes; `clock`: the time of day */

const memoryOut = (/** @type {Memory} */ m) => (m.pressure ? m.pressure === "critical" : m.availableBytes < m.totalBytes * MEMORY_OUT);
const memoryCalm = (/** @type {Memory} */ m) => (m.pressure ? m.pressure !== "critical" : m.availableBytes >= m.totalBytes * MEMORY_CALM);
const diskOut = (/** @type {Disk} */ d, times = 1) => d.freeBytes < DISK_OUT_BYTES * times && d.freeBytes < d.totalBytes * DISK_OUT * times;

/**
 * The spells, told by the looks taken: `look` answers those that stand after it. A chat at work is what one is about:
 * none begins while none works, and one is over once none has for as long as calm takes. A disk stays full meanwhile: as
 * the chats work again and it is, that is the same one, since when it was.
 */
export function createSpells({ platform = process.platform } = {}) {
  /** The CPUs' readings, the oldest first: as far back as a spell of theirs needs. @type {{ at: number, cpus: Cpus }[]} */
  let readings = [];
  /** @type {Map<Spell["of"], Spell>} */
  const standing = new Map();
  /** Since when each is at its limit, and since when each that stands is calm. @type {Map<Spell["of"], number>} */
  const outSince = new Map();
  /** @type {Map<Spell["of"], number>} */
  const calmSince = new Map();
  /** Since when a disk is full whose spell ended with it full still, for no chat worked; null where it was not. @type {number | null} */
  let fullSince = null;

  /** How busy the CPUs were over the last `ms`; null where they were not read for as long. @param {number} at @param {number} ms */
  const busyOver = (at, ms) => {
    const from = readings.findLast((r) => at - r.at >= ms);
    const now = readings.at(-1);
    return from && now ? busyBetween(from.cpus, now.cpus, platform === "linux" ? now.at - from.at : 0) : null;
  };

  /**
   * One of them by this look: `out`, it is at its limit; `calm`, well away from it.
   * @param {Look} l @param {Spell["of"]} of @param {boolean} out @param {boolean} calm @param {number} forMs @param {Omit<Spell, "of" | "since">} [figures]
   */
  const judge = (l, of, out, calm, forMs, figures) => {
    if (standing.has(of)) {
      if (l.working && !calm) return void calmSince.delete(of);
      const since = calmSince.get(of) ?? l.at;
      calmSince.set(of, since);
      if (l.at - since < CALM_MS) return;
      if (of === "disk") fullSince = calm ? null : standing.get(of)?.since ?? null;
      standing.delete(of);
      calmSince.delete(of);
      outSince.delete(of);
      // The next one's minutes are its own.
      if (of === "cpu") readings = readings.slice(-1);
      return;
    }
    if (of === "disk" && calm) fullSince = null;
    if (!out || !l.working) return void outSince.delete(of);
    const since = outSince.get(of) ?? l.at;
    outSince.set(of, since);
    if (l.at - since >= forMs) standing.set(of, { of, since: (of === "disk" && fullSince) || l.clock, ...figures });
  };

  return {
    /** Whether anything but the CPUs' counters is to be read for the next look. @param {boolean} working */
    reads: (working) => working || standing.size > 0,
    /** @param {Look} l @returns {Spell[]} */
    look(l) {
      const last = readings.at(-1);
      if (last && l.at - last.at > SLEPT_MS) {
        readings = [];
        outSince.clear();
        calmSince.clear();
      }
      // What was at its limit as the chats rested is looked at anew as they work: its minutes passed unseen.
      if (!l.working) outSince.clear();
      readings.push({ at: l.at, cpus: l.cpus });
      while (readings.length > 1 && l.at - readings[1].at >= CPU_MS) readings.shift();
      if (l.memory) judge(l, "memory", memoryOut(l.memory), memoryCalm(l.memory), MEMORY_MS, { freeBytes: l.memory.availableBytes, totalBytes: l.memory.totalBytes });
      // Over all of the minutes, not at each look of them: a build stops for breath.
      judge(l, "cpu", (busyOver(l.at, CPU_MS) ?? 0) >= CPU_FULL, (busyOver(l.at, 2 * LOOK_MS) ?? 100) < CPU_CALM, 0);
      if (l.disks) {
        const full = l.disks.filter((d) => diskOut(d)).sort((a, b) => a.freeBytes - b.freeBytes)[0];
        judge(l, "disk", !!full, !l.disks.some((d) => diskOut(d, DISK_CALM)), 0, full && { freeBytes: full.freeBytes, totalBytes: full.totalBytes, ...(full.drive ? { drive: full.drive } : {}) });
      }
      return [...standing.values()];
    },
  };
}

/**
 * @param {{ read: () => Promise<{ memory: Memory, disks: readonly Disk[] | null }>, working: () => boolean, on: () => boolean, tell: (spells: Spell[]) => void,
 *   cpus?: () => Cpus, now?: () => number, clock?: () => number, later?: (fn: () => void, ms: number) => any }} o
 *   `read`: the memory and the disks now (machine-load.js `memoryAndDisks`); `working`: whether a chat works here; `on`: whether
 *   the person wants it said; `tell`: those that stand, as one begins or ends; `now`: the time that passes, which no
 *   clock set anew moves; `clock`: the time of day
 */
export function createOverloadWatch({ read, working, on, tell, cpus = osCpus, now = () => performance.now(), clock = Date.now, later = setTimeout }) {
  let spells = createSpells();
  /** @type {Spell[]} */
  let said = [];
  let listeners = 0;
  let left = -Infinity;
  /** @type {any} */
  let timer = null;

  /** @param {Spell[]} next */
  const say = (next) => {
    const moved = next.length !== said.length || next.some((s, i) => s.of !== said[i].of || s.since !== said[i].since);
    said = next;
    if (moved) tell(next);
  };
  const rest = () => {
    spells = createSpells();
    say([]);
  };
  async function look() {
    if (!on()) return rest();
    const busy = working();
    const more = spells.reads(busy) ? await read().catch(() => null) : null;
    say(spells.look({ at: now(), clock: clock(), cpus: cpus(), working: busy, memory: more?.memory ?? null, disks: more?.disks ?? null }));
  }
  const next = () => {
    timer = later(async () => {
      if (!listeners && now() - left >= LINGER_MS) {
        timer = null;
        return rest();
      }
      await look().catch(() => {});
      next();
    }, LOOK_MS);
    timer?.unref?.();
  };

  return {
    /** Those that stand now. */
    spells: () => said,
    /** Watched while whoever asks listens; the function given back lets go. */
    listen() {
      listeners++;
      if (!timer) {
        void look().catch(() => {});
        next();
      }
      let over = false;
      return () => {
        if (over) return;
        over = true;
        listeners--;
        left = now();
      };
    },
  };
}
