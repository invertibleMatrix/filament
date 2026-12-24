// @ts-check
// How loaded a machine is, for the eye: its Filament's answer read into gauges (services/machines/gauges.js), and the
// window's reader of them (desktop/lib/loads.js), which asks only while someone looks and shows no figure past its time.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { factsOf } from "../src/services/machines/facts.js";
import { gaugesOf, readLoad, roomWords, workDisk } from "../src/services/machines/gauges.js";
import { placeWords } from "../src/ui/harness/lib/move-on.js";
import { idleOf, readPlaces, whyWords } from "../src/ui/harness/lib/run-on.js";
import { LOOK_MS, NEW_MS, OLD_WORDS, createLoads } from "../desktop/lib/loads.js";

const GB = 1024 ** 3;
const PC = {
  platform: "win32",
  at: 1,
  cpu: { count: 24, busyPercent: 97.4 },
  memory: { availableBytes: 17.8 * GB, totalBytes: 64 * GB, pressure: null },
  disks: [
    { of: ["system", "data"], drive: "C:", freeBytes: 15 * GB, totalBytes: 465 * GB },
    { of: ["projects"], drive: "H:", freeBytes: 162 * GB, totalBytes: 1908 * GB },
  ],
};
/** @param {any} raw */
const gauges = (raw) => gaugesOf(/** @type {any} */ (readLoad(raw)));
/** @param {any} raw */
const said = (raw) => gauges(raw).map((g) => `${g.name}: ${g.value}${g.short ? " !" : ""}`);

describe("a machine's gauges", () => {
  test("its CPUs, its memory and the disk with the least room, each saying when it runs short; every disk in the hover", () => {
    assert.deepEqual(said(PC), ["CPU: 97% !", "Memory: 18 GB free", "Disk C:: 15 GB free !"]);
    assert.deepEqual(gauges(PC).map((g) => [g.id, Math.round(g.used ?? -1)]), [["cpu", 97], ["memory", 72], ["disk", 97]]);
    assert.deepEqual(gauges(PC).map((g) => g.title), ["24 CPUs, 97% busy", "Memory: 18 GB free of 64 GB", "Disk C: 15 GB free of 465 GB (the system, Filament's data)\nDisk H: 162 GB free of 1.9 TB (projects)"]);
    assert.equal(readLoad(PC)?.system, "Windows");
    assert.deepEqual([roomWords(0.84 * GB), roomWords(9.96 * GB), roomWords(191.4 * GB), roomWords(2100 * GB)], ["0.8 GB", "10.0 GB", "191 GB", "2.1 TB"]);
  });

  test("a Mac's memory runs short by its own word, never by how little is free; a big disk nearly full still has room", () => {
    const mac = (/** @type {string} */ pressure) => ({ ...PC, platform: "darwin", cpu: { count: 12, busyPercent: 14 }, memory: { availableBytes: 1 * GB, totalBytes: 18 * GB, pressure }, disks: [{ of: ["system"], drive: null, freeBytes: 60 * GB, totalBytes: 926 * GB }] });
    assert.deepEqual(said(mac("normal")), ["CPU: 14%", "Memory: 1.0 GB free", "Disk: 60 GB free"]);
    assert.deepEqual(said(mac("short"))[1], "Memory: 1.0 GB free !");
    assert.match(gauges(mac("critical"))[1].title, /the system says it runs short$/);
  });

  test("another machine's answer is figures in their range or nothing: no word of it is passed on", () => {
    assert.equal(readLoad(null), null);
    assert.equal(readLoad("<b>"), null);
    assert.equal(readLoad({ platform: "win32" }), null, "no such answer");
    const odd = readLoad({ platform: "<img>", cpu: { count: "9", busyPercent: 400 }, memory: { availableBytes: 9 * GB, totalBytes: 8 * GB }, disks: [{ of: ["<b>"], drive: "<i>", freeBytes: 1, totalBytes: 2 }, { freeBytes: 3, totalBytes: 2 }, null, "x"] });
    assert.deepEqual(odd, { system: "", cpus: null, busy: null, memory: null, disks: [{ drive: "", holds: [], freeBytes: 1, totalBytes: 2 }] });
    assert.deepEqual(gaugesOf(/** @type {any} */ (odd)).map((g) => g.id), ["disk"]);
    assert.equal(readLoad({ ...PC, platform: "constructor" })?.system, "");
    assert.deepEqual(said({ ...PC, disks: null }), ["CPU: 97% !", "Memory: 18 GB free"], "its disks not read yet");
  });
});

describe("where a machine is chosen", () => {
  const CAPS = { cpu: { count: 12, load1: 9, busyPercent: null }, memory: { freeBytes: 0.2 * GB, totalBytes: 18 * GB } };
  /** @param {Record<string, any>} says */
  const read = (says) => factsOf(async (path) => says[path] ?? null);

  // (fails before: yes — a Mac at rest was "25% idle" by its Unix load, and had no memory by its free pages alone)
  test("how busy it is now, what a program can still take and the room on the disk work goes to; an older Filament's own figures where it says none", async () => {
    const mac = { platform: "darwin", cpu: { count: 12, busyPercent: 14 }, memory: { availableBytes: 7 * GB, totalBytes: 18 * GB, pressure: "normal" }, disks: [{ of: ["system", "projects"], drive: null, freeBytes: 191 * GB, totalBytes: 926 * GB }] };
    const now = await read({ "/machine/caps": CAPS, "/machine/load": mac });
    assert.deepEqual(now, { cpus: 12, load1: null, busy: 14, memFree: 7 * GB, memTotal: 18 * GB, diskFree: 191 * GB, models: null });
    const old = await read({ "/machine/caps": CAPS });
    assert.deepEqual(old, { cpus: 12, load1: 9, busy: null, memFree: 0.2 * GB, memTotal: 18 * GB, diskFree: null, models: null });
    const places = readPlaces({ here: null, last: null, machines: [{ id: "m-mac", name: "Mac", answers: true, words: null, ...now }, { id: "m-old", name: "Old", answers: true, words: null, ...old }] });
    const [a, b] = /** @type {any} */ (places).machines;
    assert.deepEqual([a, b].map((p) => placeWords(p, "m")), ["86% idle · 7.0 GB of memory free · 191.0 GB of disk free", "25% idle · 204.8 MB of memory free"]);
    assert.equal(idleOf(a), 0.86);
    assert.match(whyWords(a, { here: null, last: null }), /86% idle · 39% of its memory free · 191\.0 GB of disk free/);
  });

  test("the disk work goes to: the projects' with the most room, else Filament's data's, else the system's", () => {
    const disk = (/** @type {string} */ drive, /** @type {string[]} */ holds, /** @type {number} */ freeBytes) => ({ drive, holds, freeBytes, totalBytes: 100 });
    assert.equal(workDisk([disk("C:", ["system", "data"], 90), disk("D:", ["projects"], 10), disk("H:", ["projects"], 40)])?.drive, "H:");
    assert.equal(workDisk([disk("C:", ["system"], 90), disk("D:", ["data"], 10)])?.drive, "D:");
    assert.equal(workDisk([disk("C:", ["system"], 90), disk("D:", [], 99)])?.drive, "C:");
    assert.equal(workDisk([]), null);
  });
});

describe("the window's reader", () => {
  /** @param {(id: string) => any} ask */
  const rig = (ask) => {
    let now = 1000;
    /** @type {Function[]} */
    const ticks = [];
    /** @type {string[]} */
    const asked = [];
    const loads = createLoads({
      ask: async (id) => {
        asked.push(id);
        return ask(id);
      },
      now: () => now,
      readMs: 20,
      every: /** @type {any} */ ((/** @type {Function} */ fn, /** @type {number} */ ms) => (assert.equal(ms, LOOK_MS), ticks.push(fn))),
      stopEvery: /** @type {any} */ (() => void ticks.splice(0)),
    });
    return { loads, ticks, asked, pass: (/** @type {number} */ ms) => void (now += ms), settle: async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); } };
  };

  test("asks while someone looks and no longer, each machine told as it answers; one that is slow holds back no other and is asked once at a time", async () => {
    /** @type {(x: any) => void} */
    let late = () => {};
    const t = rig((id) => (id === "slow" ? new Promise((r) => (late = r)) : { load: PC }));
    assert.deepEqual(t.loads.of("local"), { system: "", gauges: null, words: "" });
    let landed = 0;
    const stop = t.loads.watch(() => ["local", "slow"], () => void landed++);
    await t.settle();
    assert.equal(landed, 1);
    assert.deepEqual([t.loads.of("local").gauges?.length, t.loads.of("slow").gauges], [3, null]);
    t.ticks[0]();
    await t.settle();
    assert.deepEqual(t.asked, ["local", "slow", "local"]);
    stop();
    assert.equal(t.ticks.length, 0);
    late({ load: PC });
    await t.settle();
    assert.equal(landed, 2, "nothing told once nobody looks");
  });

  // (fails before: yes — one machine asleep left every other's gauges empty until it gave up)
  test("a page that asks once has what landed in a moment, one that is slow with none yet", async () => {
    const t = rig((id) => (id === "slow" ? new Promise(() => {}) : { load: PC }));
    const now = await t.loads.read(["local", "slow"]);
    assert.deepEqual([now.local.gauges?.length, now.slow], [3, { system: "", gauges: null, words: "" }]);
  });

  test("a figure past its time is not shown, and a machine that stopped answering has none at once; its system stays known", async () => {
    /** @type {any} */
    let answer = { load: PC };
    const t = rig(() => answer);
    await t.loads.read(["m"]);
    t.pass(NEW_MS - 1);
    assert.equal(t.loads.of("m").gauges?.length, 3);
    t.pass(1);
    assert.deepEqual(t.loads.of("m"), { system: "Windows", gauges: null, words: "" });
    await t.loads.read(["m"]);
    answer = null;
    assert.deepEqual(await t.loads.read(["m"]), { m: { system: "Windows", gauges: null, words: "" } });
    answer = Promise.reject(new Error("gone"));
    assert.deepEqual((await t.loads.read(["m"])).m.gauges, null);
    answer = { old: true };
    assert.deepEqual((await t.loads.read(["m"])).m, { system: "Windows", gauges: null, words: OLD_WORDS });
  });
});
