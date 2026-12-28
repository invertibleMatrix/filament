// @ts-check
// A machine overloaded while chats work on it: when a spell begins and is over (services/machine-overload.js), told
// once each on the events stream while someone listens (http/events.js), carried from another machine's to the app
// (desktop/lib/desk.js) and from this computer's by its page (ui/harness/lib/machine-chip.js `tellOverload`), and its
// words (services/machines/gauges.js `overloadOf`). The menu's row and the button's mark: desktop-rail, machine-chip.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { frameOf } from "../desktop/lib/desk.js";
import { attachEventsStream } from "../src/http/events.js";
import { createEventBus } from "../src/services/events.js";
import { LINGER_MS, LOOK_MS, createOverloadWatch, createSpells } from "../src/services/machine-overload.js";
import { overloadOf } from "../src/services/machines/gauges.js";
import { tellOverload } from "../src/ui/harness/lib/machine-chip.js";
import { parseRoute, routeFor } from "../src/ui/harness/lib/router.js";

const GB = 1024 ** 3;
const MIN = 60_000;
const settle = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};

/** A machine looked at every 15 s, its CPUs `busy`% of each step; → each change of what stands, by the minute it came. */
function machine() {
  const spells = createSpells({ platform: "win32" });
  let at = 0;
  let [used, idle] = [0, 0];
  /** @type {string[]} */
  const told = [];
  let was = "";
  /** @type {ReturnType<ReturnType<typeof createSpells>["look"]>} */
  let now = [];
  return {
    told,
    /** Those that stand after the last look. */
    stand: () => now,
    /** @param {number} minutes @param {{ busy?: number | ((step: number) => number), free?: number, pressure?: string | null, disk?: number, working?: boolean, gap?: number }} [o] */
    run(minutes, { busy = 10, free = 8, pressure = null, disk = 200, working = true, gap = 0 } = {}) {
      at += gap;
      for (let step = 0; step < (minutes * MIN) / LOOK_MS; step++) {
        at += LOOK_MS;
        const share = typeof busy === "function" ? busy(step) : busy;
        used += (LOOK_MS * share) / 100;
        idle += (LOOK_MS * (100 - share)) / 100;
        const reads = spells.reads(working);
        now = spells.look({
          at, clock: 1e12 + at, working, cpus: [{ times: { user: used, idle } }], memory: reads ? { availableBytes: free * GB, totalBytes: 32 * GB, pressure } : null,
          disks: !reads ? null : [{ drive: "C:", freeBytes: 900 * GB, totalBytes: 1000 * GB }, { drive: "D:", freeBytes: disk * GB, totalBytes: 1000 * GB }],
        });
        const key = now.map((s) => s.of).join("+");
        if (key !== was) told.push(`${at / MIN}: ${(was = key) || "over"}`);
      }
      return spells;
    },
  };
}

describe("when a machine is overloaded", () => {
  test("a build of four minutes raises nothing; one of five does, once, and is over after two calm minutes", () => {
    const m = machine();
    m.run(3);
    m.run(4, { busy: 100 });
    m.run(6);
    assert.deepEqual(m.told, []);
    m.run(12, { busy: 100 });
    assert.deepEqual(m.told, ["17.75: cpu"], "five minutes in, 95% of them, and nothing more while it lasts");
    m.run(10);
    assert.deepEqual(m.told.slice(1), ["27.25: over"]);
  });

  test("a build that stops for breath is as full; one that swings about the limit is not said twice", () => {
    const m = machine();
    m.run(8, { busy: (i) => (i % 8 === 7 ? 70 : 100) });
    assert.deepEqual(m.told.map((t) => t.split(": ")[1]), ["cpu"]);
    m.run(30, { busy: (i) => (Math.floor(i / 4) % 2 ? 96 : 91) });
    assert.equal(m.told.length, 1, "at 91% to 96% it is neither over nor begun again");
    m.run(5, { busy: 40 });
    assert.equal(m.told.length, 2);
  });

  test("memory all but gone for half a minute; a moment of it, or a swing about the limit, says no more", () => {
    const m = machine();
    m.run(0.25, { free: 1 });
    m.run(5);
    assert.deepEqual(m.told, []);
    m.run(1, { free: 2 });
    assert.deepEqual(m.told, ["6: memory"]);
    for (let i = 0; i < 20; i++) m.run(0.5, { free: i % 2 ? 2 : 2.6 });
    m.run(1.5, { free: 9 });
    assert.equal(m.told.length, 1, "8% left is not calm yet, nor a minute and a half of it");
    m.run(1, { free: 9 });
    assert.equal(m.told.length, 2);
  });

  test("a Mac's memory by its own word alone: full by design, critical where it says so", () => {
    const m = machine();
    m.run(5, { free: 0.5, pressure: "short" });
    assert.deepEqual(m.told, []);
    m.run(1, { free: 6, pressure: "critical" });
    assert.deepEqual(m.told, ["5.75: memory"]);
  });

  test("a disk all but full at once, its figures with it; one that swings about the limit once", () => {
    const m = machine();
    const spells = m.run(0.25, { disk: 4 });
    for (let i = 0; i < 20; i++) m.run(1, { disk: i % 2 ? 4.9 : 5.5 });
    assert.deepEqual(m.told, ["0.25: disk"]);
    assert.ok(spells);
    m.run(3, { disk: 60 });
    assert.equal(m.told.at(-1), "22.5: over");
  });

  test("none while no chat works, and one is over once none has for two minutes; a machine that slept starts anew", () => {
    const m = machine();
    m.run(10, { busy: 100, free: 1, disk: 1, working: false });
    assert.deepEqual(m.told, []);
    m.run(0.25, { busy: 100 });
    assert.deepEqual(m.told, ["10.25: cpu"], "its CPUs were read all along");
    m.run(3, { busy: 100, working: false });
    assert.equal(m.told.at(-1), "12.5: over");
    m.run(3, { busy: 100 });
    m.run(4, { busy: 100, gap: 60 * MIN });
    assert.equal(m.told.length, 2, "the hour it slept is no hour of work");
  });

  // (fails before: yes — each pause of the chats' work began another, which Not now did not hold for)
  test("a disk still full as the chats go on after a rest is the same one; full anew after it had room, another", () => {
    const m = machine();
    const since = () => (m.run(0.25, { disk: 4 }), m.stand()[0]?.since);
    const first = since();
    m.run(3, { disk: 4, working: false });
    assert.deepEqual(m.told, ["0.25: disk", "2.5: over"]);
    assert.equal(since(), first);
    m.run(3, { disk: 60 });
    assert.notEqual(since(), first);
  });

  // (fails before: yes — half a minute of it was counted over the hours nothing was read in)
  test("what was out for a moment as the chats rested is not out as long as they did", () => {
    const m = machine();
    m.run(0.25, { free: 1 });
    m.run(60, { working: false, free: 1 });
    m.run(0.25, { free: 1 });
    assert.deepEqual(m.told, []);
    m.run(0.5, { free: 1 });
    assert.deepEqual(m.told, ["61: memory"]);
  });

  test("the figures it began with, and when", () => {
    const spells = createSpells({ platform: "win32" });
    const look = (/** @type {number} */ at) => spells.look({ at, clock: 5000 + at, working: true, cpus: [{ times: { idle: at } }], memory: { availableBytes: GB, totalBytes: 32 * GB, pressure: null }, disks: [{ drive: "D:", freeBytes: 2 * GB, totalBytes: 500 * GB }] });
    look(0);
    look(LOOK_MS);
    assert.deepEqual(look(2 * LOOK_MS), [
      { of: "disk", since: 5000, freeBytes: 2 * GB, totalBytes: 500 * GB, drive: "D:" },
      { of: "memory", since: 5000 + 2 * LOOK_MS, freeBytes: GB, totalBytes: 32 * GB },
    ]);
  });
});

describe("the watch", () => {
  /** @param {{ on?: boolean, working?: boolean }} [o] */
  const watching = ({ on = true, working = true } = {}) => {
    const at = { now: 0, free: 1, on, working, reads: 0 };
    /** @type {any[]} */
    const told = [];
    /** @type {(() => void)[]} */
    const timers = [];
    const watch = createOverloadWatch({
      read: async () => (at.reads++, { memory: { availableBytes: at.free * GB, totalBytes: 32 * GB, pressure: null }, disks: null }),
      working: () => at.working, on: () => at.on, tell: (s) => void told.push(s.map((x) => x.of)), cpus: () => [{ times: { idle: at.now } }], now: () => at.now, clock: () => at.now,
      later: (fn) => (timers.push(fn), {}),
    });
    const step = async (/** @type {number} */ n) => {
      for (let i = 0; i < n; i++) {
        at.now += LOOK_MS;
        timers.shift()?.();
        await settle();
      }
    };
    return { watch, told, timers, at, step };
  };

  test("looks only while someone listens, tells each beginning and end once, and keeps what stands through a page loaded again", async () => {
    const { watch, told, timers, at, step } = watching();
    assert.equal(timers.length, 0);
    const page = watch.listen();
    const desk = watch.listen();
    await step(3);
    assert.deepEqual([told, watch.spells().map((s) => s.of)], [[["memory"]], ["memory"]]);
    await step(20);
    assert.equal(told.length, 1);
    page();
    page();
    desk();
    await step(2);
    const again = watch.listen();
    assert.equal(watch.spells().length, 1, "a page loaded again finds it");
    at.free = 20;
    await step(10);
    assert.deepEqual(told, [["memory"], []]);
    again();
    await step(LINGER_MS / LOOK_MS + 2);
    assert.equal(timers.length, 0, "nobody listens: no more looks");
  });

  test("asks the system for its memory and disks only while a chat works; switched off, what stands goes at once", async () => {
    const { watch, told, at, step } = watching({ working: false });
    watch.listen();
    await step(5);
    assert.deepEqual([at.reads, told], [0, []]);
    at.working = true;
    await step(4);
    assert.deepEqual(told, [["memory"]]);
    at.on = false;
    await step(1);
    assert.deepEqual([told, watch.spells()], [[["memory"], []], []]);
  });

  test("a stream's hello says what stands and each change after it, a desk's own too; a website's visitor hears none of it", () => {
    const bus = createEventBus();
    const spells = [{ of: "cpu", since: 7 }];
    let listening = 0;
    const overload = { listen: () => (listening++, () => void listening--), spells: () => /** @type {any} */ (spells) };
    /** @param {string} url @param {any} [as] */
    const opened = (url, as = null) => {
      const req = Object.assign(new EventEmitter(), { url });
      /** @type {any[]} */
      const heard = [];
      const res = { writableEnded: false, destroyed: false, writableNeedDrain: false, writableLength: 0, writeHead: () => res, write: (/** @type {string} */ s) => (heard.push(JSON.parse(s.slice(6))), true), destroy() {} };
      attachEventsStream(/** @type {any} */ (req), /** @type {any} */ (res), { events: bus, sseClients: new Set(), VERSION: "t", overload }, null, as);
      return { req, heard };
    };
    const page = opened("/api/events?tab=p");
    const desk = opened("/api/events?tab=d&only=turns,writers,load");
    const old = opened("/api/events?tab=o&only=turns,writers");
    const guest = opened("/api/events?tab=g", () => null);
    assert.equal(listening, 3);
    bus.publish("load", { type: "overload", spells: [] });
    const hello = { type: "hello", version: "t", overload: spells };
    assert.deepEqual([page.heard, desk.heard, old.heard, guest.heard], [[hello, { type: "overload", spells: [] }], [hello, { type: "overload", spells: [] }], [hello], [{ type: "hello", version: "t" }]]);
    for (const s of [page, desk, old, guest]) s.req.emit("close");
    assert.equal(listening, 0);
  });
});

test("another machine's word: each kind known, once, its figures in range; nothing else of it goes on", () => {
  const raw = [{ of: "memory", since: 5, freeBytes: 1, totalBytes: 9, note: "<b>" }, { of: "memory", since: 6 }, { of: "disk", since: 7, freeBytes: 9, totalBytes: 1, drive: "D:\\secret" }, { of: "gpu", since: 1 }];
  const want = [{ of: "memory", since: 5, freeBytes: 1, totalBytes: 9 }, { of: "disk", since: 7 }];
  assert.deepEqual(frameOf({ type: "overload", spells: raw }, "t"), { type: "overload", spells: want });
  assert.deepEqual(frameOf({ type: "hello", version: "1", overload: raw.slice(2, 3) }, "t"), { type: "hello", spells: [{ of: "disk", since: 7 }] });
  assert.deepEqual(frameOf({ type: "overload" }, "t"), { type: "overload", spells: [] });
  for (const none of ["x", [null], undefined]) assert.deepEqual(frameOf({ type: "overload", spells: none }, "t"), { type: "overload", spells: [] });
});

test("a chat's address with an item of its menu pressed on it: the chat alone where it is not known", () => {
  for (const act of /** @type {const} */ (["move", "fork", "project", "worktree", "watch"])) {
    assert.equal(routeFor("task", { id: "c 1", act }), `#/task/c%201/${act}`);
    assert.deepEqual(parseRoute(`#/task/c%201/${act}`), { kind: "task", id: "c 1", view: "chat", act });
  }
  assert.deepEqual(parseRoute("#/task/c1/delete"), { kind: "task", id: "c1", view: "chat" });
  assert.deepEqual(parseRoute("#/task/c1"), { kind: "task", id: "c1", view: "chat" });
});

test("in words, the worst first: a mark's, what stands, and a line each for the hover", () => {
  const memory = { of: /** @type {const} */ ("memory"), since: 3, freeBytes: GB, totalBytes: 32 * GB };
  const cpu = { of: /** @type {const} */ ("cpu"), since: 1 };
  const disk = { of: /** @type {const} */ ("disk"), since: 2, freeBytes: 3 * GB, totalBytes: 900 * GB, drive: "D:" };
  assert.equal(overloadOf([]), null);
  assert.deepEqual(overloadOf([cpu]), { label: "Full load", says: "at full load", why: ["At full load: its CPUs have been full for over 5 minutes."] });
  assert.deepEqual(overloadOf([disk, cpu, memory]), {
    label: "Low memory", says: "almost out of memory, at full load, disk D: almost full",
    why: ["Almost out of memory.", "At full load: its CPUs have been full for over 5 minutes.", "Disk D: is almost full: builds and agents there can fail."],
  });
  assert.equal(overloadOf([{ of: "disk", since: 1 }])?.why[0], "A disk is almost full: builds and agents there can fail.");
});

describe("this computer's own, handed to the app by its page", () => {
  /** @param {any} [bridge] */
  const page = (bridge) => {
    /** @type {any[]} */
    const told = [];
    /** @type {(msg: any) => void} */
    let say = () => {};
    /** @type {() => void} */
    let move = () => {};
    let on = true;
    tellOverload({ bridge: bridge === undefined ? { overload: (/** @type {any} */ o) => void told.push(o) } : bridge, hear: (fn) => void (say = fn), said: () => on, onMoved: (fn) => void (move = fn) });
    return { told, say: (/** @type {any} */ m) => say(m), set: (/** @type {boolean} */ v) => ((on = v), move()) };
  };
  const spells = [{ of: "cpu", since: 5 }];

  test("each time it moves, once: what stands as the feed joins, as it begins and ends, and the person's wish", () => {
    const p = page();
    p.say({ type: "turn" });
    p.say({ type: "hello", version: "1" });
    p.say({ type: "overload", spells });
    p.say({ type: "hello", version: "1", overload: spells });
    p.set(true);
    p.set(false);
    p.say({ type: "overload", spells: [] });
    assert.deepEqual(p.told, [{ said: true, spells: [] }, { said: true, spells }, { said: false, spells }, { said: false, spells: [] }]);
  });

  test("a browser, another machine's page, an older app: nothing", () => {
    for (const bridge of [null, {}, { open() {} }]) page(bridge).say({ type: "overload", spells });
  });
});
