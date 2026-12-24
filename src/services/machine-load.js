// @ts-check
// How loaded this machine is now, for the person to choose where work goes on: how busy its CPUs are, the memory a
// program can still take, the room on the disks its work is on — in numbers alone: no folder, program, user or chat.
// GET /api/machine/load answers it (http/admin/system.js), to the person's own devices, a view-only one and another
// machine's agents too. The ask is the demand: nothing is read while nobody looks. What a machine is — its CPUs' model,
// its GPUs — is machine-caps.js's, which starts nvidia-smi for it.
import { readFile } from "node:fs/promises";
import { cpus as osCpus, freemem, totalmem } from "node:os";
import { VM_STAT, busyBetween, macAvailable, runOut } from "./machine-caps.js";

/** How long an answer stands: windows that look at once share one reading. */
export const FRESH_MS = 1000;
/** How old the CPUs' last reading may be for how busy they were since to be how busy they are now. */
export const SINCE_MS = 10_000;
/** How long the CPUs are watched where no reading is that new. */
export const WATCH_MS = 400;
/** How long the disks' room stands: it moves by the minute, and a disk asleep is not woken at each look. */
export const DISKS_MS = 60_000;
/** How long an answer waits for the disks' first reading: one that does not answer is left out, and holds nothing. */
export const DISKS_WAIT_MS = 1500;
/** The most projects whose disks are asked, the newest first. */
export const PROJECTS_MOST = 20;
/** What a Mac says of its own memory: 1 normal, 2 it runs short, 4 it stops programs for it. */
export const SYSCTL = "/usr/sbin/sysctl";
export const PRESSURE_ARGS = Object.freeze(["-n", "kern.memorystatus_vm_pressure_level"]);
const PROGRAM_MS = 1000;
/** Two readings of one disk through two of its folders, a moment apart: how far its room may have moved between them. */
const SAME_ROOM = 64 * 1024 * 1024;

/**
 * A disk this machine's work is on: what of it stands there — its system, Filament's data, projects —, its letter on
 * Windows, the room a program may still take and its size.
 * @typedef {{ of: ("system" | "data" | "projects")[], drive: string | null, freeBytes: number, totalBytes: number }} DiskRoom
 */
/**
 * `busyPercent`: of all the CPUs together, since the last reading; null where none could be told. `pressure`: a Mac's own
 * word, null elsewhere. `disks`: null until they are first read.
 * @typedef {{ at: number, cpu: { count: number, busyPercent: number | null },
 *   memory: { availableBytes: number, totalBytes: number, pressure: "normal" | "short" | "critical" | null }, disks: DiskRoom[] | null }} MachineLoad
 */
/** @typedef {{ of: "system" | "data" | "projects", path: string }} Place  a folder whose disk is asked, and what stands there */

/**
 * Where a system's own disk is asked: a Mac's is sealed apart from the volume its files are on, which has the room. So is
 * a Linux's whose root is an image, read alone and always full: what it writes is under /var. @param {string} platform
 * @param {string} [mounts]  a Linux's, as it lists them (/proc/self/mounts)
 */
export function systemPath(platform, mounts = "") {
  if (platform === "win32") return `${process.env.SystemDrive || "C:"}\\`;
  if (platform === "darwin") return "/System/Volumes/Data";
  const root = mounts.split("\n").map((l) => l.split(" ")).findLast((m) => m[1] === "/");
  return root?.[3]?.split(",").includes("ro") ? "/var" : "/";
}

/**
 * What of a container's memory holds files it read and has not used lately: counted as used, and given to a program that
 * asks for memory. 0 where its system does not say. @param {(path: string) => Promise<string>} [read] @returns {Promise<number>}
 */
export async function cachedInContainer(read = (path) => readFile(path, "utf8")) {
  const said = (/** @type {string} */ path) => read(path).catch(() => "");
  const own = (await said("/proc/self/cgroup")).split("\n").map((l) => /^\d+:([^:]*):(.*)$/.exec(l));
  const old = own.find((l) => l?.[1].split(",").includes("memory"));
  const [root, at, name] = old ? ["/sys/fs/cgroup/memory", old[2], "total_inactive_file"] : ["/sys/fs/cgroup", own.find((l) => l?.[1] === "")?.[2] ?? "", "inactive_file"];
  // Its own group, which a container sees as the root.
  for (const dir of new Set([`${root}${at.replace(/\/+$/, "")}`, root])) {
    const n = new RegExp(`^${name} (\\d+)$`, "m").exec(await said(`${dir}/memory.stat`));
    if (n) return Number(n[1]);
  }
  return 0;
}

/**
 * @param {{ room: (path: string) => Promise<{ dev: string, freeBytes: number, totalBytes: number } | null>, places?: () => Place[],
 *   platform?: string, cpus?: () => { times: Record<string, number> }[], free?: () => number, total?: () => number,
 *   limit?: () => number | undefined, allowed?: () => number, cached?: () => Promise<number>, mounts?: () => Promise<string>,
 *   run?: (file: string, args: readonly string[], timeoutMs: number) => Promise<string | null>, wait?: (ms: number) => Promise<void>, now?: () => number, clock?: () => number }} o
 *   `room`: a folder's disk, null where it does not answer (adapters/git/folder-there.js `roomAt`); `places`: the folders
 *   asked beside the system's; `limit`, `allowed`: a container's memory, all of it and what is left (Node's own);
 *   `cached`: what of the rest it gives back; `mounts`: a Linux's, as it lists them; `now`: the time that passes, which no clock set anew moves; `clock`: the time of day
 */
export function createMachineLoad({
  room,
  places = () => [],
  platform = process.platform,
  cpus = osCpus,
  free = freemem,
  total = totalmem,
  limit = () => process.constrainedMemory?.(),
  allowed = () => process.availableMemory(),
  cached = cachedInContainer,
  mounts = () => readFile("/proc/self/mounts", "utf8"),
  run = runOut,
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  now = () => performance.now(),
  clock = Date.now,
}) {
  /** The CPUs' last reading. @type {{ at: number, cpus: { times: Record<string, number> }[] } | null} */
  let last = null;
  /** @type {{ at: number, load: MachineLoad } | null} */
  let said = null;
  /** @type {Promise<MachineLoad> | null} */
  let reading = null;
  /** @type {{ at: number, list: DiskRoom[] | null }} */
  let disks = { at: -Infinity, list: null };
  /** @type {Promise<void> | null} */
  let looking = null;

  async function cpuNow() {
    if (!last || now() - last.at > SINCE_MS) {
      last = { at: now(), cpus: cpus() };
      await wait(WATCH_MS);
    }
    const next = { at: now(), cpus: cpus() };
    const busyPercent = busyBetween(last.cpus, next.cpus, platform === "linux" ? next.at - last.at : 0);
    last = next;
    return { count: next.cpus.length, busyPercent };
  }

  /** @returns {Promise<MachineLoad["memory"]>} */
  async function memoryNow() {
    const all = total();
    if (platform === "darwin") {
      const [pages, level] = await Promise.all([run(VM_STAT, [], PROGRAM_MS), run(SYSCTL, PRESSURE_ARGS, PROGRAM_MS)]);
      const n = Number(String(level ?? "").trim());
      return { availableBytes: Math.min(macAvailable(pages) ?? free(), all), totalBytes: all, pressure: n === 1 ? "normal" : n === 2 ? "short" : n === 4 ? "critical" : null };
    }
    // Inside a container what it may take is less than what the machine has.
    const most = Number(limit()) || 0;
    if (platform === "linux" && most > 0 && most < all) return { availableBytes: Math.min(allowed() + (await cached()), free(), most), totalBytes: most, pressure: null };
    return { availableBytes: free(), totalBytes: all, pressure: null };
  }

  /** Each disk once, one asked after another: a disk that hangs holds one ask, never one for each folder on it. */
  async function lookAtDisks() {
    /** @type {(DiskRoom & { dev: string })[]} */
    const found = [];
    const asked = [/** @type {Place} */ ({ of: "system", path: systemPath(platform, platform === "linux" ? await mounts().catch(() => "") : "") }), ...places()];
    const projects = asked.filter((p) => p.of === "projects").slice(0, PROJECTS_MOST);
    for (const p of [...asked.filter((x) => x.of !== "projects"), ...projects]) {
      const drive = platform === "win32" ? /^[A-Za-z]:/.exec(p.path)?.[0].toUpperCase() ?? null : null;
      const at = await room(p.path);
      if (!at?.totalBytes) continue;
      // One disk by its number, or by its size and room: a Mac's volumes share theirs, each under a number of its own.
      const had = found.find((d) => d.dev === at.dev || (d.totalBytes === at.totalBytes && Math.abs(d.freeBytes - at.freeBytes) < SAME_ROOM));
      if (!had) found.push({ of: [p.of], drive, dev: at.dev, freeBytes: at.freeBytes, totalBytes: at.totalBytes });
      else if (!had.of.includes(p.of)) had.of.push(p.of);
    }
    disks = { at: now(), list: found.map(({ dev: _, ...d }) => d) };
  }

  async function disksNow() {
    if (now() - disks.at < DISKS_MS) return disks.list;
    looking ??= lookAtDisks().catch(() => {}).finally(() => (looking = null));
    // Those known stand while they are read again; the first reading is waited for, not for long.
    if (!disks.list) await Promise.race([looking, wait(DISKS_WAIT_MS)]);
    return disks.list;
  }

  return {
    /** How loaded it is now. @returns {Promise<MachineLoad>} */
    read() {
      if (said && now() - said.at < FRESH_MS) return Promise.resolve(said.load);
      return (reading ??= Promise.all([cpuNow(), memoryNow(), disksNow()])
        .then(([cpu, memory, room]) => (said = { at: now(), load: { at: clock(), cpu, memory, disks: room } }).load)
        .finally(() => (reading = null)));
    },
    /** What a watch on this machine reads beside the CPUs' counters (machine-overload.js): no room that was read long ago, which says nothing of now. */
    async memoryAndDisks() {
      const [memory] = await Promise.all([memoryNow(), disksNow()]);
      if (looking) await Promise.race([looking, wait(DISKS_WAIT_MS)]);
      return { memory, disks: now() - disks.at < DISKS_MS ? disks.list : null };
    },
  };
}
