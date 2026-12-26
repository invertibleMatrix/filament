// @ts-check
// A machine held awake while chats work on it: what counts as work and for how long, plugged in or on battery
// (services/awake.js), how each system is asked and what it says it runs on (adapters/tools/keep-awake.js) — on this
// machine, the program that holds it ends with the process it holds for — and the words Settings says it in.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createKeepAwake, linuxPower, macPower, windowsPower } from "../src/adapters/tools/keep-awake.js";
import { helperFor } from "../src/adapters/tools/proc-tree.js";
import { AGAIN_MS, COMMAND_MS, LINGER_MS, LOOK_MS, createAwake } from "../src/services/awake.js";
import { awakeWords } from "../src/ui/harness/settings/machine-words.js";
import { anthropicReply, fakeUpstream, startApp } from "./helpers/app.js";
import { NODE } from "./helpers/runtime.js";
import { scratchDir } from "./helpers/scratch.js";
import { gate, removeDirs, until } from "./helpers/wait.js";
import { mockTimers } from "./helpers/clock.js";

const MIN = 60_000;
const settle = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};

/** A machine whose clock is moved a look at a time. @param {import("node:test").TestContext} t @param {{ mode?: "power" | "always" | "off" }} [o] */
function machine(t, { mode = "power" } = {}) {
  mockTimers(t.mock.timers, { apis: ["setInterval", "Date"], now: 1e12 });
  const w = {
    mode, power: /** @type {import("../src/core/ports.js").Power} */ ({ plugged: true, battery: null }),
    holds: /** @type {import("../src/core/running-state.js").Hold[]} */ ([]), next: /** @type {import("../src/core/running-state.js").Timer | null} */ (null),
    /** The programs that held it: begun, and still there. */
    begun: 0, live: 0, reads: 0, end: /** @type {(why: string) => void} */ (() => {}), said: /** @type {string[]} */ ([]),
  };
  const awake = createAwake({
    mode: () => w.mode, work: () => ({ holds: w.holds, next: w.next }), log: (level, text) => void w.said.push(`${level}: ${text}`),
    system: {
      power: async () => (w.reads++, w.power),
      hold: async () => {
        w.begun++;
        w.live++;
        return { over: new Promise((done) => (w.end = (why) => (w.live--, done(why)))), release: () => void w.live-- };
      },
    },
  });
  awake.start();
  t.after(() => awake.stop());
  return Object.assign(w, {
    awake,
    /** @param {number} ms */
    async pass(ms) {
      for (let left = ms; left > 0; left -= LOOK_MS) {
        t.mock.timers.tick(LOOK_MS);
        await settle();
      }
      return awake.said().state;
    },
  });
}
const turn = { kind: /** @type {const} */ ("turn"), chat: "c1", since: null };

describe("when a machine is held awake", () => {
  test("from a turn's start until five minutes after the last work, by one program; idle, nothing is asked", async (t) => {
    const m = machine(t);
    assert.equal(await m.pass(10 * MIN), "idle");
    assert.deepEqual([m.begun, m.reads], [0, 0]);
    m.holds = [turn];
    assert.equal(await m.pass(LOOK_MS), "held");
    assert.deepEqual(m.awake.said(), { state: "held", work: "1 turn at work" });
    await m.pass(20 * MIN);
    m.holds = [];
    assert.equal(await m.pass(LINGER_MS - LOOK_MS), "held");
    assert.equal(await m.pass(2 * LOOK_MS), "idle");
    assert.deepEqual([m.begun, m.live], [1, 0]);
  });

  test("a background command counts for its first two hours; a come-back that is near is work still, a routine is not", async (t) => {
    const m = machine(t);
    m.holds = [{ kind: "command", chat: "c1", since: Date.now() }];
    assert.equal(await m.pass(COMMAND_MS - MIN), "held");
    assert.equal(await m.pass(LINGER_MS + 2 * MIN), "idle");
    m.holds = [];
    m.next = { kind: "come-back", chat: "c1", at: Date.now() + 4 * MIN };
    assert.equal(await m.pass(LOOK_MS), "held");
    m.next = { kind: "routine", chat: null, at: Date.now() + 8 * MIN };
    assert.equal(await m.pass(LINGER_MS + LOOK_MS), "idle");
  });

  test("on battery it is let go, and held again once plugged in; on Always it is held down to 20%", async (t) => {
    const m = machine(t);
    m.holds = [turn];
    m.power = { plugged: false, battery: 90 };
    assert.equal(await m.pass(LOOK_MS), "battery");
    m.power = { plugged: true, battery: 90 };
    assert.equal(await m.pass(LOOK_MS), "held");
    m.power = { plugged: false, battery: 60 };
    assert.equal(await m.pass(LOOK_MS), "battery");
    assert.equal(m.live, 0);
    m.mode = "always";
    await m.awake.look();
    assert.equal(m.awake.said().state, "held");
    m.power = { plugged: false, battery: 19 };
    assert.equal(await m.pass(LOOK_MS), "low");
    m.mode = "off";
    assert.equal(m.awake.said().state, "off", "said at once, before the next look");
    await m.awake.look();
    assert.deepEqual([m.live, m.begun], [0, 2]);
  });

  test("one with no battery is asked for its power every ten minutes, not at each look", async (t) => {
    const m = machine(t);
    m.holds = [turn];
    await m.pass(30 * MIN);
    assert.equal(m.reads, 3);
  });

  test("a system that takes no such ask is asked again after ten minutes, and the log says it once", async (t) => {
    const m = machine(t);
    m.holds = [turn];
    await m.pass(LOOK_MS);
    m.end("caffeinate ended (1)");
    assert.equal(await m.pass(AGAIN_MS - LOOK_MS), "refused");
    assert.equal(m.begun, 1);
    assert.equal(await m.pass(2 * LOOK_MS), "held");
    m.end("caffeinate ended (1)");
    await settle();
    assert.deepEqual([m.begun, m.said], [2, ["warn: this machine may sleep while chats work: it could not be held awake (caffeinate ended (1))"]]);
  });

  test("stopped, it is let go, a program still starting too", async (t) => {
    const m = machine(t);
    m.holds = [turn];
    t.mock.timers.tick(LOOK_MS);
    m.awake.stop();
    await settle();
    assert.equal(m.live, 0);
  });
});

describe("what a machine runs on", () => {
  test("Windows: plugged in or not, its battery's share, and one with none", () => {
    assert.deepEqual(windowsPower("loaded\n1 8 76\n"), { plugged: true, battery: 76 });
    assert.deepEqual(windowsPower("loaded\n0 0 41\n"), { plugged: false, battery: 41 });
    assert.deepEqual(windowsPower("loaded\n1 128 255\n"), { plugged: true, battery: null });
    assert.deepEqual(windowsPower("loaded\n255 255 255\n"), { plugged: null, battery: null });
    assert.deepEqual(windowsPower(null), { plugged: null, battery: null });
  });

  test("a Mac: a laptop on battery, one that charges, a desktop", () => {
    const line = (/** @type {string} */ from, /** @type {string} */ rest) => `Now drawing from '${from}'\n${rest}`;
    assert.deepEqual(macPower(line("Battery Power", " -InternalBattery-0 (id=4653155)\t83%; discharging; 5:12 remaining present: true\n")), { plugged: false, battery: 83 });
    assert.deepEqual(macPower(line("AC Power", " -InternalBattery-0 (id=4653155)\t100%; charged; 0:00 remaining present: true\n")), { plugged: true, battery: 100 });
    assert.deepEqual(macPower(line("AC Power", "")), { plugged: true, battery: null });
    assert.deepEqual(macPower(null), { plugged: null, battery: null });
  });

  test("Linux: a charger online, a battery that discharges, and a mouse's battery left out", async () => {
    const battery = { type: "Battery", scope: "", online: "", status: "Discharging", capacity: "55" };
    assert.deepEqual(linuxPower([battery, { type: "Mains", scope: "", online: "0", status: "", capacity: "" }]), { plugged: false, battery: 55 });
    assert.deepEqual(linuxPower([{ ...battery, status: "Not charging" }, { type: "USB", scope: "", online: "1", status: "", capacity: "" }]), { plugged: true, battery: 55 });
    assert.deepEqual(linuxPower([{ ...battery, scope: "Device" }]), { plugged: true, battery: null });
    const root = scratchDir("filament-supplies-");
    for (const [name, of] of Object.entries({ BAT0: { type: "Battery", status: "Discharging", capacity: "31" }, AC: { type: "Mains", online: "0" } })) {
      mkdirSync(join(root, name));
      for (const [file, text] of Object.entries(of)) writeFileSync(join(root, name, file), `${text}\n`);
    }
    assert.deepEqual(await createKeepAwake({ platform: "linux", supplies: root }).power(), { plugged: false, battery: 31 });
    assert.deepEqual(await createKeepAwake({ platform: "linux", supplies: join(root, "none") }).power(), { plugged: true, battery: null });
  });
});

describe("how a system is asked to stay awake", () => {
  /** @param {string} platform @param {{ helper?: string | null }} [o] */
  const asked = async (platform, { helper = null } = {}) => {
    /** @type {{ file: string, args: string[], child: any }[]} */
    const programs = [];
    const start = /** @type {any} */ ((/** @type {string} */ file, /** @type {string[]} */ args) => {
      const child = Object.assign(new EventEmitter(), { stdin: Object.assign(new EventEmitter(), { end() {} }), kill: () => void child.emit("exit", null, "SIGTERM") });
      programs.push({ file, args, child });
      return child;
    });
    return { programs, held: await createKeepAwake({ platform, pid: 42, start, helper: async () => helper }).hold() };
  };

  test("a Mac by caffeinate for Filament's process; Windows by the helper; one that cannot be had is said", async () => {
    assert.deepEqual((await asked("darwin")).programs.map((p) => [p.file, p.args]), [["/usr/bin/caffeinate", ["-i", "-w", "42"]]]);
    assert.deepEqual((await asked("win32", { helper: "C:\\h.exe" })).programs.map((p) => [p.file, p.args[0], p.args[1]]), [["C:\\h.exe", "awake", "42"]]);
    assert.equal(await (await asked("win32")).held.over, "this system has no such program");
  });

  test("Linux by systemd and by GNOME, held while either is", async () => {
    const { programs, held } = await asked("linux");
    assert.deepEqual(programs.map((p) => [p.file, p.args.at(-1)]), [["systemd-inhibit", "cat"], ["gnome-session-inhibit", "cat"]]);
    let over = "";
    void held.over.then((why) => (over = why));
    programs[1].child.emit("error", new Error("spawn gnome-session-inhibit ENOENT"));
    await settle();
    assert.equal(over, "", "systemd holds it still");
    held.release();
    await settle();
    assert.equal(over, "systemd-inhibit ended (SIGTERM); spawn gnome-session-inhibit ENOENT");
  });

  test("on this machine: what it runs on is read, the program holds until it is released, and ends with the process it holds for", { skip: !["win32", "darwin"].includes(process.platform) && "Windows' and a Mac's own programs" }, async (t) => {
    const mine = createKeepAwake({ helper: helperFor });
    assert.equal(typeof (await mine.power()).plugged, "boolean");
    const held = await mine.hold();
    const over = held.over.then(() => "over");
    assert.equal(await Promise.race([over, new Promise((r) => setTimeout(r, 1000, "held"))]), "held");
    held.release();
    assert.equal(await over, "over");
    const other = spawn(NODE, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore", windowsHide: true });
    t.after(() => other.kill());
    const forIt = await createKeepAwake({ helper: helperFor, pid: other.pid }).hold();
    t.after(() => forIt.release());
    const ended = forIt.over.then(() => "over");
    assert.equal(await Promise.race([ended, new Promise((r) => setTimeout(r, 1000, "held"))]), "held");
    other.kill();
    assert.equal(await ended, "over");
  });
});

test("Filament's own work holds it, as its setting says from the moment it changes, and its stop lets it go", async () => {
  const held = gate();
  const up = await fakeUpstream(async () => {
    await held.promise;
    return anthropicReply("DONE", { model: "m-1" });
  });
  let live = 0;
  const shim = await startApp({
    configure(c) {
      c.upstreams = [{ id: "held", name: "Held", type: "anthropic", baseUrl: up.url, apiKey: "s", enabled: true }];
      c.routes = [{ match: "m-*", upstream: "held", upstreamModel: "{model}", enabled: true }];
    },
    overrides: { keepAwake: { power: async () => ({ plugged: false, battery: 80 }), hold: async () => (live++, { over: new Promise(() => {}), release: () => void live-- }) } },
  });
  const said = async () => (await (await shim.api("/api/state")).json()).awake;
  const set = async (/** @type {string} */ v) => assert.equal((await shim.api("/api/config/fields", { method: "PATCH", body: { set: { "server.awake": v } } })).status, 200);
  try {
    const call = shim.api("/v1/messages", { method: "POST", body: { model: "m-1", max_tokens: 8, messages: [{ role: "user", content: "wait" }] } });
    await until(() => up.received.length > 0, "the request to reach its provider");
    assert.deepEqual([await said(), live], [{ state: "off", work: "" }, 0]);
    await set("power");
    await until(async () => (await said()).state === "battery", "the battery to be read");
    await set("always");
    await until(() => live === 1, "it to be held awake");
    assert.deepEqual(await said(), { state: "held", work: "1 request at work" });
    held.open();
    await (await call).text();
  } finally {
    held.open();
    await shim.stop();
    await up.close();
    await removeDirs(shim.dataDir);
  }
  assert.equal(live, 0);
});

test("Settings says what holds it awake, or why nothing does", () => {
  assert.equal(awakeWords({ state: "held", work: "2 turns at work" }, "power"), "Held awake: 2 turns at work");
  assert.equal(awakeWords({ state: "held", work: "" }, "power"), "Held awake for a few minutes more");
  assert.match(awakeWords({ state: "battery", work: "1 turn at work" }, "power"), /On battery/);
  assert.match(awakeWords({ state: "held", work: "1 turn at work" }, "off"), /its own settings/, "off as it is pressed, before the machine heard");
  assert.match(awakeWords(undefined, "power"), /closed lid/, "an older Filament says nothing of it");
});
