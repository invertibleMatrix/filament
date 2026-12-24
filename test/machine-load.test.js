// @ts-check
// How loaded a machine is now (services/machine-load.js): its CPUs since the last look, the memory a program can still
// take, the room on each disk its work is on, read when asked and never at rest; GET /api/machine/load answers it, in
// numbers alone.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { removeDirs } from "./helpers/wait.js";
import { DISKS_MS, DISKS_WAIT_MS, FRESH_MS, PRESSURE_ARGS, PROJECTS_MOST, SINCE_MS, SYSCTL, WATCH_MS, cachedInContainer, createMachineLoad, systemPath } from "../src/services/machine-load.js";
import { VM_STAT } from "../src/services/machine-caps.js";
import { FOLDER_STATS_HUNG, folderThere, roomAt } from "../src/adapters/git/folder-there.js";
import { systemRoutes } from "../src/http/admin/system.js";
import { AGENT_ROUTES, DESK, VIEW_ROUTES } from "../src/http/admin/remote.js";

const GIB = 1024 ** 3;
/** The CPUs after `busy` of `all` ms at work, on two of them. @param {number} busy @param {number} all */
const cpusAt = (busy, all) => [0, 1].map(() => ({ times: { user: busy, nice: 0, sys: 0, irq: 0, idle: all - busy } }));

/** A load reader over a machine of the test's own, whose clock moves with its waits. @param {Record<string, any>} o */
function machine(o = {}) {
  const at = { t: 1_000_000, busy: 0, all: 0 };
  /** @type {any[]} */
  const waits = [];
  /** @type {string[]} */
  const asked = [];
  /** @param {number} ms @param {number} percent */
  const pass = (ms, percent) => {
    at.t += ms;
    at.all += ms;
    at.busy += (ms * percent) / 100;
  };
  const load = createMachineLoad({
    platform: "win32",
    cpus: () => cpusAt(at.busy, at.all),
    free: () => 12 * GIB,
    total: () => 64 * GIB,
    limit: () => 0,
    cached: async () => 0,
    now: () => at.t,
    wait: async (ms) => {
      waits.push(ms);
      if (ms === WATCH_MS) pass(ms, 50);
      else await new Promise(() => {});
    },
    ...o,
    room: async (path) => {
      asked.push(path);
      return o.room ? o.room(path) : { dev: path.slice(0, 2), freeBytes: 100 * GIB, totalBytes: 500 * GIB };
    },
  });
  return { load, at, pass, waits, asked };
}

describe("what the machine is asked (services/machine-load.js)", () => {
  // (fails before: yes — a machine said how busy it was a moment after each ask, or by a load average that counts waits
  // on a disk, and never its disks)
  test("its CPUs: watched a moment at the first look, since the last look after; one long after is watched anew", async () => {
    const m = machine();
    assert.deepEqual((await m.load.read()).cpu, { count: 2, busyPercent: 50 });
    m.pass(3000, 80);
    assert.equal((await m.load.read()).cpu.busyPercent, 80, "since the last look");
    assert.equal(m.waits.filter((w) => w === WATCH_MS).length, 1, "and with no wait");
    m.pass(SINCE_MS + 1, 100);
    assert.equal((await m.load.read()).cpu.busyPercent, 50, "what it did an hour ago is not now");
  });

  // (fails before: yes — a machine whose CPUs wait for its disk read as nearly full)
  test("on Linux, time its CPUs waited for a disk is idle: what the clock passed, not what Node counted", async () => {
    const busy = { t: 0, u: 0, i: 0 };
    const load = (/** @type {string} */ platform) => createMachineLoad({
      platform, room: async () => null, limit: () => 0, free: () => GIB, total: () => 2 * GIB, now: () => busy.t, run: async () => null,
      cpus: () => [0, 1].map(() => ({ times: { user: busy.u, nice: 0, sys: 0, irq: 0, idle: busy.i } })),
      // A tenth at work, a tenth idle, the rest waiting for the disk.
      wait: async (ms) => { if (ms === WATCH_MS) { busy.t += ms; busy.u += ms / 10; busy.i += ms / 10; } },
    });
    assert.equal((await load("linux").read()).cpu.busyPercent, 10);
    assert.equal((await load("win32").read()).cpu.busyPercent, 50, "elsewhere the CPUs' own count is whole");
  });

  test("windows that look at once share one reading, and a reading stands a moment", async () => {
    let reads = 0;
    const m = machine({ free: () => (reads++, GIB) });
    const [a, b] = await Promise.all([m.load.read(), m.load.read()]);
    assert.equal(a, b);
    m.pass(FRESH_MS - 1, 0);
    assert.equal(await m.load.read(), a);
    assert.equal(reads, 1);
    m.pass(1, 0);
    assert.notEqual(await m.load.read(), a);
  });

  test("its memory: what a program can still take — a container's own limit, a Mac's pages and its own word for how short it runs", async () => {
    assert.deepEqual((await machine().load.read()).memory, { availableBytes: 12 * GIB, totalBytes: 64 * GIB, pressure: null });
    const inside = machine({ platform: "linux", limit: () => 4 * GIB, allowed: () => GIB });
    assert.deepEqual((await inside.load.read()).memory, { availableBytes: GIB, totalBytes: 4 * GIB, pressure: null });
    // (fails before: yes — the files it had read counted as taken: a build's container read as full with room to spare)
    const read = machine({ platform: "linux", limit: () => 4 * GIB, allowed: () => GIB, cached: async () => 2 * GIB });
    assert.equal((await read.load.read()).memory.availableBytes, 3 * GIB);
    const more = machine({ platform: "linux", limit: () => 4 * GIB, allowed: () => 3 * GIB, cached: async () => 2 * GIB });
    assert.equal((await more.load.read()).memory.availableBytes, 4 * GIB, "never more than it has");
    const unlimited = machine({ platform: "linux", limit: () => 2 ** 64, allowed: () => GIB });
    assert.equal((await unlimited.load.read()).memory.totalBytes, 64 * GIB, "a limit past the machine's own is none");

    const pages = "Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free:      65536.\nFile-backed pages:   131072.\nPages purgeable:    0.\n";
    const mac = (/** @type {string | null} */ level, /** @type {string | null} */ vm = pages) => machine({
      platform: "darwin", total: () => 18 * GIB, free: () => GIB / 10,
      run: async (/** @type {string} */ file, /** @type {readonly string[]} */ args) => (file === VM_STAT ? vm : file === SYSCTL && args === PRESSURE_ARGS ? level : null),
    }).load.read();
    assert.deepEqual((await mac("1\n")).memory, { availableBytes: 3 * GIB, totalBytes: 18 * GIB, pressure: "normal" });
    assert.equal((await mac("2\n")).memory.pressure, "short");
    assert.equal((await mac("4\n")).memory.pressure, "critical");
    assert.deepEqual((await mac(null, null)).memory, { availableBytes: GIB / 10, totalBytes: 18 * GIB, pressure: null }, "neither program answered");
  });

  test("the files a container's memory holds, by its own group: the new kind and the old, seen from inside or by its path; 0 where none says", async () => {
    const from = (/** @type {Record<string, string>} */ files) => cachedInContainer(async (path) => files[path] ?? Promise.reject(new Error("ENOENT")));
    const own = "/proc/self/cgroup";
    assert.equal(await from({ [own]: "0::/\n", "/sys/fs/cgroup/memory.stat": "anon 5\ninactive_file 700\nactive_file 9\n" }), 700);
    assert.equal(await from({ [own]: "0::/system.slice/filament.service\n", "/sys/fs/cgroup/system.slice/filament.service/memory.stat": "inactive_file 40\n", "/sys/fs/cgroup/memory.stat": "inactive_file 700\n" }), 40, "its own, not the whole machine's");
    assert.equal(await from({ [own]: "5:cpu,cpuacct:/docker/a\n4:memory:/docker/a\n0::/\n", "/sys/fs/cgroup/memory/memory.stat": "inactive_file 3\ntotal_inactive_file 80\n" }), 80, "its path is the host's: seen from inside, its root");
    assert.equal(await from({}), 0);
  });

  test("its disks: each once, with what stands on it and its letter; asked again a minute on, the last ones standing meanwhile", async () => {
    const places = () => [{ of: /** @type {const} */ ("data"), path: "C:\\Users\\kai\\data" }, ...["H:\\game", "H:\\site", "C:\\old"].map((path) => ({ of: /** @type {const} */ ("projects"), path }))];
    let free = 100 * GIB;
    const m = machine({ places, room: async (/** @type {string} */ p) => ({ dev: p[0], freeBytes: p[0] === "H" ? free : 28 * GIB, totalBytes: p[0] === "H" ? 1900 * GIB : 460 * GIB }) });
    const first = await m.load.read();
    assert.deepEqual(first.disks, [
      { of: ["system", "data", "projects"], drive: "C:", freeBytes: 28 * GIB, totalBytes: 460 * GIB },
      { of: ["projects"], drive: "H:", freeBytes: 100 * GIB, totalBytes: 1900 * GIB },
    ]);
    const asks = m.asked.length;
    m.pass(3000, 0);
    await m.load.read();
    assert.equal(m.asked.length, asks, "not at each look");
    free = 90 * GIB;
    m.pass(DISKS_MS, 0);
    assert.equal((await m.load.read()).disks?.[1].freeBytes, 100 * GIB, "the last ones while they are read");
    await new Promise((r) => setImmediate(r));
    m.pass(3000, 0);
    assert.equal((await m.load.read()).disks?.[1].freeBytes, 90 * GIB);
  });

  // (fails before: yes — the last ones, however old, and a disk freed hours ago was said to be full)
  test("a watch on the machine goes by no disk read long ago: it waits for them to be read anew, not for long", async () => {
    let free = 2 * GIB;
    /** @type {Promise<any> | null} */
    let held = null;
    const m = machine({ room: async () => (await held, { dev: "C", freeBytes: free, totalBytes: 460 * GIB }), wait: async () => {} });
    assert.equal((await m.load.memoryAndDisks()).disks?.[0].freeBytes, 2 * GIB);
    free = 100 * GIB;
    m.pass(DISKS_MS, 0);
    held = new Promise(() => {});
    assert.equal((await m.load.memoryAndDisks()).disks, null, "one that does not answer says nothing");
  });

  test("a Mac's volumes that share one disk are one, by its size and room", async () => {
    const m = machine({ platform: "darwin", run: async () => null, places: () => [{ of: "data", path: "/Users/kai/data" }], room: async (/** @type {string} */ p) => ({ dev: p, freeBytes: (p.startsWith("/Users") ? 200 : 200.01) * GIB, totalBytes: 494 * GIB }) });
    assert.deepEqual((await m.load.read()).disks?.map((d) => [d.of, d.drive]), [[["system", "data"], null]]);
    assert.equal(systemPath("darwin"), "/System/Volumes/Data", "never the sealed system's own volume");
    assert.equal(systemPath("linux"), "/");
    // (fails before: yes — an image is full by design, and its machine was said to be out of disk for good)
    const mounts = (/** @type {string} */ opts) => `proc /proc proc rw,nosuid 0 0\ncomposefs / overlay ${opts} 0 0\n/dev/sda3 /var btrfs rw 0 0\n`;
    assert.deepEqual([systemPath("linux", mounts("ro,relatime")), systemPath("linux", mounts("rw,relatime,errors=remount-ro"))], ["/var", "/"]);
  });

  test("a disk that hangs is left out, and holds no answer; the newest projects alone are asked", async () => {
    const hung = machine({ room: () => new Promise(() => {}), wait: async (/** @type {number} */ ms) => assert.ok(ms === WATCH_MS || ms === DISKS_WAIT_MS) });
    const l = await hung.load.read();
    assert.equal(l.disks, null);
    assert.equal(l.memory.totalBytes, 64 * GIB, "the rest of it all the same");
    assert.equal(hung.asked.length, 1, "one ask under way");
    hung.pass(3000, 10);
    await hung.load.read();
    assert.equal(hung.asked.length, 1, "and never a second beside it");
    const gone = machine({ places: () => [{ of: "projects", path: "Z:\\share" }], room: async (/** @type {string} */ p) => (p[0] === "Z" ? null : { dev: "C", freeBytes: GIB, totalBytes: 2 * GIB }) });
    assert.deepEqual((await gone.load.read()).disks?.map((d) => d.of), [["system"]]);
    const many = machine({ places: () => Array.from({ length: 60 }, (_, i) => ({ of: /** @type {const} */ ("projects"), path: `H:\\p${i}` })) });
    await many.load.read();
    assert.equal(many.asked.length, 1 + PROJECTS_MOST);
  });

  test("the disk a folder is on, for real: its room and size; none for a folder that is not there", async () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-room-"));
    try {
      const at = await roomAt(dir);
      assert.ok(at && at.totalBytes > 0 && at.freeBytes > 0 && at.freeBytes <= at.totalBytes, JSON.stringify(at));
      assert.equal(await roomAt(join(dir, "gone")), null);
    } finally {
      await removeDirs(dir);
    }
  });

  // (fails before: yes — each look at a disk that hangs took one more of Node's few file threads, till none read a file)
  test("a disk that hangs is asked once, and counts among the few that may", async () => {
    const dirs = Array.from({ length: FOLDER_STATS_HUNG }, () => mkdtempSync(join(tmpdir(), "filament-hung-")));
    /** @type {(() => void)[]} */
    const answer = [];
    let asks = 0;
    const statOfDisk = () => (asks++, new Promise((r) => void answer.push(() => r({ bavail: 1n, blocks: 2n, bsize: 4096n }))));
    try {
      const looks = dirs.map((d) => roomAt(d, { ms: 60, statOfDisk: /** @type {any} */ (statOfDisk) }));
      assert.deepEqual(await Promise.all(looks), dirs.map(() => null));
      assert.equal(asks, FOLDER_STATS_HUNG);
      assert.equal(await roomAt(dirs[0], { ms: 20, statOfDisk: /** @type {any} */ (statOfDisk) }), null);
      assert.equal(asks, FOLDER_STATS_HUNG, "not asked again while it hangs");
      assert.equal(await folderThere(tmpdir(), { ms: 20 }), null, "no more threads go to it");
      for (const a of answer) a();
      await new Promise((r) => setImmediate(r));
      assert.equal(await folderThere(tmpdir()), true);
      const at = await roomAt(dirs[0], { statOfDisk: async () => ({ bavail: 1n, blocks: 2n, bsize: 4096n }) });
      assert.deepEqual([at?.freeBytes, at?.totalBytes], [4096, 8192]);
    } finally {
      for (const a of answer) a();
      await removeDirs(...dirs);
    }
  });
});

describe("GET /api/machine/load (http/admin/system.js)", () => {
  test("answers the machine's own figures, in numbers alone: no folder, user or project", async () => {
    const dir = mkdtempSync(join(tmpdir(), "filament-load-secret-"));
    try {
      const rows = systemRoutes(/** @type {any} */ ({ config: { get: () => ({ upstreams: [] }) }, dataDir: dir, memory: { projects: () => [{ id: "p", name: "secret-project", cwd: dir }, { id: "none", cwd: "" }] } }));
      const row = rows.find(([m, p]) => m === "GET" && p === "/machine/load");
      assert.ok(row, "the row is there");
      const res = { writableEnded: false, destroyed: false, status: 0, body: "", writeHead(/** @type {number} */ s) { res.status = s; }, end(/** @type {string} */ b) { res.body = b; res.writableEnded = true; } };
      await row[2](/** @type {any} */ ({ res, who: { kind: "local" } }), {});
      assert.equal(res.status, 200);
      const j = JSON.parse(res.body);
      assert.deepEqual(Object.keys(j).sort(), ["at", "cpu", "disks", "memory", "platform"]);
      assert.ok(j.cpu.count > 0 && j.cpu.busyPercent >= 0 && j.cpu.busyPercent <= 100, res.body);
      assert.ok(j.memory.availableBytes > 0 && j.memory.availableBytes <= j.memory.totalBytes, res.body);
      assert.ok(j.disks.some((/** @type {any} */ d) => d.of.includes("system")) && j.disks.some((/** @type {any} */ d) => d.of.includes("data") && d.of.includes("projects")), res.body);
      assert.doesNotMatch(res.body, /secret|filament-load|Users|home/i);
    } finally {
      await removeDirs(dir);
    }
  });

  test("the person's view-only devices read it, and another machine's agents; the desk knows which Filament says it", () => {
    assert.ok(VIEW_ROUTES.includes("/machine/load"));
    assert.ok(AGENT_ROUTES.includes("GET /machine/load"));
    assert.ok(DESK.includes("load"));
  });
});
