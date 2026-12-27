// @ts-check
// How loaded a machine is, as a person reads it at a glance: what its Filament answered (GET /machine/load,
// services/machine-load.js) as three gauges — its CPUs, its memory, the disk with the least room —, each a figure, how
// full it is and whether it runs short. The machines menu, Settings › Machines (desktop/lib/loads.js), an agent's list
// of machines and the command line say it by these. The answer may be another machine's: a figure is a number in its
// range or left out, and no word of it is passed on.

/** From here on a gauge says it runs short: the CPUs this busy, */
export const CPU_BUSY = 85;
/** this little of the memory left, where the machine has no word of its own on it, */
export const MEMORY_SHORT = 0.15;
/** and a disk with less than both of these. */
export const DISK_SHORT_BYTES = 20 * 1024 ** 3;
export const DISK_SHORT = 0.1;

/** The systems, in the names people know them by. @type {Readonly<Record<string, string>>} */
const SYSTEMS = Object.freeze({ win32: "Windows", darwin: "macOS", linux: "Linux" });
/** What stands on a disk. @type {Readonly<Record<string, string>>} */
const HOLDS = Object.freeze({ system: "the system", data: "Filament's data", projects: "projects" });
const DISKS_MOST = 24;

/**
 * `used`: how full, 0 to 100, null where it did not say; `short`: it runs short; `title`: the whole of it, for the hover.
 * @typedef {{ id: "cpu" | "memory" | "disk", name: string, value: string, used: number | null, short: boolean, title: string }} Gauge
 * @typedef {{ drive: string, holds: string[], freeBytes: number, totalBytes: number }} Disk
 * @typedef {{ system: string, cpus: number | null, busy: number | null, memory: { availableBytes: number, totalBytes: number, pressure: string | null } | null, disks: Disk[] }} Load
 */

/** A size in the words of a glance: "7.2 GB", "18 GB", "1.9 TB". @param {number} bytes */
export const roomWords = (bytes) => {
  const gb = Math.max(0, bytes) / 1024 ** 3;
  if (gb >= 1000) return `${(gb / 1024).toFixed(1)} TB`;
  return `${gb >= 10 ? Math.round(gb) : gb.toFixed(1)} GB`;
};

/** @param {unknown} n @param {number} [most] */
const figure = (n, most = Number.MAX_SAFE_INTEGER) => (typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= most ? n : null);

/** A machine's answer, read: each figure in its range, else left out. Null for what is no such answer. @param {any} raw @returns {Load | null} */
export function readLoad(raw) {
  if (!raw || typeof raw !== "object" || !raw.cpu || !raw.memory) return null;
  const [total, left] = [figure(raw.memory.totalBytes), figure(raw.memory.availableBytes)];
  /** @type {Disk[]} */
  const disks = [];
  for (const d of Array.isArray(raw.disks) ? raw.disks.slice(0, DISKS_MOST) : []) {
    const [size, free] = [figure(d?.totalBytes), figure(d?.freeBytes)];
    if (!size || free === null || free > size) continue;
    disks.push({ drive: /^[A-Z]:$/.test(d.drive) ? d.drive : "", holds: Object.keys(HOLDS).filter((k) => Array.isArray(d.of) && d.of.includes(k)), freeBytes: free, totalBytes: size });
  }
  return {
    system: Object.hasOwn(SYSTEMS, raw.platform) ? SYSTEMS[raw.platform] : "",
    cpus: figure(raw.cpu.count) || null,
    busy: figure(raw.cpu.busyPercent, 100),
    memory: total && left !== null && left <= total ? { availableBytes: left, totalBytes: total, pressure: ["normal", "short", "critical"].includes(raw.memory.pressure) ? raw.memory.pressure : null } : null,
    disks,
  };
}

/** The disk work goes to: of those projects are on the one with the most room; none, the one Filament's data is on, then the system's. @param {readonly Disk[]} disks */
export function workDisk(disks) {
  for (const what of ["projects", "data", "system"]) {
    const on = disks.filter((d) => d.holds.includes(what));
    if (on.length) return on.reduce((a, d) => (d.freeBytes > a.freeBytes ? d : a));
  }
  return null;
}

/**
 * What a machine says it is overloaded in (services/machine-overload.js), each figure in its range or left out; none
 * for what is no such word. @param {unknown} raw @returns {import("../machine-overload.js").Spell[]}
 */
export function readSpells(raw) {
  /** @type {import("../machine-overload.js").Spell[]} */
  const out = [];
  for (const s of Array.isArray(raw) ? raw.slice(0, 3) : []) {
    const since = figure(s?.since);
    if (!["memory", "cpu", "disk"].includes(s?.of) || since === null || out.some((x) => x.of === s.of)) continue;
    const [free, total] = [figure(s.freeBytes), figure(s.totalBytes)];
    out.push({ of: s.of, since, ...(total && free !== null && free <= total ? { freeBytes: free, totalBytes: total } : {}), ...(/^[A-Z]:$/.test(s.drive) ? { drive: s.drive } : {}) });
  }
  return out;
}

/** What is worst comes first. */
const WORST = ["memory", "cpu", "disk"];

/**
 * What a machine is overloaded in, in words, the worst first: `label`, a mark's beside its name; `says`, what stands
 * said of it; `why`, a line each for the hover. Null where nothing stands.
 * @param {readonly import("../machine-overload.js").Spell[]} spells @returns {{ label: string, says: string, why: string[] } | null}
 */
export function overloadOf(spells) {
  const said = [...spells].sort((a, b) => WORST.indexOf(a.of) - WORST.indexOf(b.of)).map((s) => {
    if (s.of === "memory") return { label: "Low memory", says: "almost out of memory", why: "Almost out of memory." };
    if (s.of === "cpu") return { label: "Full load", says: "at full load", why: "At full load: its CPUs have been full for over 5 minutes." };
    const disk = s.drive ? `disk ${s.drive}` : "a disk";
    return { label: "Low disk", says: `${disk} almost full`, why: `${disk[0].toUpperCase()}${disk.slice(1)} is almost full: builds and agents there can fail.` };
  });
  return said.length ? { label: said[0].label, says: said.map((s) => s.says).join(", "), why: said.map((s) => s.why) } : null;
}

/** Whether a disk runs short. @param {Disk} d */
const diskShort = (d) => d.freeBytes < DISK_SHORT_BYTES && d.freeBytes < d.totalBytes * DISK_SHORT;
/** A disk's line: its letter, its room and what stands on it. @param {Disk} d */
export const diskWords = (d) => `${d.drive ? `${d.drive} ` : ""}${roomWords(d.freeBytes)} free of ${roomWords(d.totalBytes)}${d.holds.length ? ` (${d.holds.map((k) => HOLDS[k]).join(", ")})` : ""}`;

/** Its gauges, each it said something of. @param {Load} load @returns {Gauge[]} */
export function gaugesOf({ cpus, busy, memory, disks }) {
  /** @type {Gauge[]} */
  const out = [];
  if (busy !== null) out.push({ id: "cpu", name: "CPU", value: `${Math.round(busy)}%`, used: busy, short: busy >= CPU_BUSY, title: `${cpus ? `${cpus} CPU${cpus === 1 ? "" : "s"}, ` : ""}${Math.round(busy)}% busy` });
  if (memory) {
    const share = memory.availableBytes / memory.totalBytes;
    // A Mac keeps its memory full by design and says itself when it runs short.
    const short = memory.pressure ? memory.pressure !== "normal" : share < MEMORY_SHORT;
    out.push({ id: "memory", name: "Memory", value: `${roomWords(memory.availableBytes)} free`, used: 100 * (1 - share), short, title: `Memory: ${roomWords(memory.availableBytes)} free of ${roomWords(memory.totalBytes)}${memory.pressure && short ? ", and the system says it runs short" : ""}` });
  }
  const least = disks.reduce((/** @type {Disk | null} */ a, d) => (!a || d.freeBytes < a.freeBytes ? d : a), null);
  if (least) out.push({ id: "disk", name: least.drive ? `Disk ${least.drive}` : "Disk", value: `${roomWords(least.freeBytes)} free`, used: 100 * (1 - least.freeBytes / least.totalBytes), short: diskShort(least), title: disks.map((d) => `Disk ${diskWords(d)}`).join("\n") });
  return out;
}
