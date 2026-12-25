// @ts-check
// A machine of the person's that goes to sleep says so to the others, and is woken by those on its network
// (services/group/wake.js, keeper.js): what a machine's networks are, the packet, who sends it, and when it is said to
// be awake, or not to have woken; and the words the page and the command line say it in.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createSocket } from "node:dgram";
import { EventEmitter } from "node:events";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { runMachines } from "../src/cli/group-tools.js";
import { createDevices } from "../src/services/devices.js";
import { createEntry } from "../src/services/group/entry.js";
import { createGroup } from "../src/services/group/index.js";
import { WAKE_MS, WAYS_EVERY_MS, createGroupKeeper } from "../src/services/group/keeper.js";
import { makeKey, markOf } from "../src/services/group/keys.js";
import { magicPacket, netsHere, readNets, sendWake, shared } from "../src/services/group/wake.js";
import { onPower } from "../src/services/power-port.js";
import { stateOf } from "../src/ui/harness/settings/machine-cards.js";
import { scratchDir } from "./helpers/scratch.js";
import { until } from "./helpers/wait.js";

/** @param {string} address @param {number} n */
const net = (address, n) => ({ mac: `a0:b1:c2:d3:e4:0${n}`, address, netmask: "255.255.255.0" });
const HOME = { pc: net("192.168.1.10", 1), mac: net("192.168.1.11", 2), mini: net("192.168.1.12", 3) };

describe("the networks a machine is on, and the packet", () => {
  test("its own addresses there alone; what another says of its networks is read, and nothing else kept", () => {
    const of = (/** @type {string} */ address, /** @type {any} */ o = {}) => [{ address, netmask: "255.255.255.0", family: "IPv4", mac: "AA:bb:cc:dd:ee:ff", internal: false, cidr: null, ...o }];
    assert.deepEqual(netsHere(/** @type {any} */ ({ Ethernet: of("192.168.1.10"), lo: of("127.0.0.1", { internal: true }), "vEthernet (WSL)": of("172.20.0.1"), Tailscale: of("100.64.0.3") })), [{ mac: "aa:bb:cc:dd:ee:ff", address: "192.168.1.10", netmask: "255.255.255.0" }]);
    assert.deepEqual(readNets([HOME.pc, { ...HOME.pc, mac: "00:00:00:00:00:00" }, { ...HOME.pc, address: "300.1.1.1" }, { ...HOME.pc, netmask: "0.0.0.0" }, null, "x"]), [HOME.pc]);
    assert.deepEqual([readNets("x"), readNets(Array(9).fill(HOME.pc)).length], [[], 4]);
    assert.equal(shared([HOME.pc], [HOME.mac]).length, 1);
    assert.equal(shared([HOME.pc], [net("192.168.2.11", 2)]).length, 0);
    const packet = magicPacket(HOME.pc.mac);
    assert.deepEqual([packet.length, packet.subarray(0, 6).toString("hex"), packet.subarray(96).toString("hex")], [102, "ffffffffffff", "a0b1c2d3e401"]);
  });

  test("it is sent from this machine's address on that network to everyone there, and nowhere where they share none", async () => {
    /** @type {any[]} */
    const sent = [];
    const socket = /** @type {any} */ (() =>
      Object.assign(new EventEmitter(), {
        /** @param {number} _port @param {string} from @param {() => void} then */
        bind(_port, from, then) { sent.push(["from", from]); then(); },
        setBroadcast() {}, close() {},
        /** @param {Buffer} b @param {number} port @param {string} to @param {(e: any) => void} done */
        send(b, port, to, done) { sent.push([b.length, port, to]); done(null); },
      }));
    assert.equal(await sendWake([HOME.mac], { here: [net("10.0.0.2", 9), HOME.pc], socket }), true);
    assert.deepEqual(sent.slice(0, 3), [["from", "192.168.1.10"], [102, 9, "192.168.1.255"], [102, 9, "255.255.255.255"]]);
    assert.equal(await sendWake([HOME.mac], { here: [net("10.0.0.2", 9)], socket }), false);
    // An address this machine does not have: no socket stands there.
    assert.equal(await sendWake([net("203.0.113.9", 1)], { here: [net("203.0.113.8", 2)], socket: createSocket }), false);
  });
});

/** The person's machines, each with its keeper, on one clock; one that is off answers nothing. @param {string[]} names @param {Partial<Record<string, any>>} [on] */
function home(names, on = {}) {
  const clock = { t: 1_000_000 };
  /** @type {Record<string, any>} */
  const all = {};
  for (const name of names) {
    const dataDir = mkdtempSync(join(scratchDir("filament-wake-"), "m-"));
    const make = () => createGroup({ dataDir, machine: () => ({ id: `id-${name}`, name }), now: () => clock.t });
    const group = make();
    assert.ok(group.takePerson(makeKey().private));
    const ways = [{ url: `https://${name}.example` }];
    group.card(ways);
    all[name] = { name, group, make, ways, up: true, sent: [], moved: 0, entry: createEntry({ group, now: () => clock.t }) };
  }
  for (const m of Object.values(all))
    m.keeper = createGroupKeeper({
      group: m.group, devices: createDevices({ now: () => clock.t }), machines: /** @type {any} */ ({ list: () => [], keep: () => {}, forget: async () => {}, provedBy: () => false }),
      ways: () => m.ways, now: () => clock.t, everyMs: 1e9, wakeEveryMs: 5, onMoved: () => void m.moved++,
      nets: () => [on[m.name] ?? /** @type {any} */ (HOME)[m.name]],
      send: async (/** @type {any} */ to, /** @type {any} */ o) => {
        const ok = shared(o.here, to).length > 0;
        if (ok) m.sent.push(to[0].mac);
        return ok;
      },
      fetchFor: () => /** @type {typeof fetch} */ (async (url, init) => {
        const there = all[new URL(String(url)).hostname.split(".")[0]];
        if (!there.up || !m.up) throw new Error("no answer");
        const b = JSON.parse(String(init?.body));
        if (String(url).endsWith("/hello")) return Response.json(there.entry.hello(b));
        // As http/admin/group.js answers one that enters.
        const who = there.entry.prove(b);
        there.group.hear(b, { by: who.mark });
        there.keeper.heard(who.mark, b);
        if (b.wake !== undefined) return Response.json({ woke: await there.keeper.wakeFor(who.mark, b.wake) });
        return Response.json({ news: there.group.news(who.mark), agents: "", ...there.keeper.self(who.mark) });
      }),
    });
  const [first, ...rest] = Object.values(all);
  for (const m of rest) {
    m.group.add(first.group.introduction());
    first.group.add(m.group.introduction(), { role: "own", until: null });
  }
  const mark = (/** @type {string} */ n) => markOf(all[n].group.key());
  return {
    clock, all, mark,
    /** Every machine hears of every other. */
    async meet() {
      for (let i = 0; i < 2; i++) for (const m of Object.values(all)) if (m.up) await m.keeper.run();
    },
    /** How `a` has `b`. @param {string} a @param {string} b */
    has: (a, b) => all[a].keeper.standing(mark(b)),
    stop: () => Promise.all(Object.values(all).map((m) => m.keeper.stop())),
  };
}

describe("one that goes to sleep", () => {
  test("says so to the others, which say it till it is heard again; its networks are kept through a restart", async (t) => {
    const h = home(["pc", "mac"]);
    t.after(h.stop);
    await h.meet();
    assert.deepEqual(h.has("pc", "mac"), { last: { at: h.clock.t, answered: true, words: "" } });
    await h.all.mac.keeper.sleeps();
    h.all.mac.up = false;
    assert.equal(h.has("pc", "mac").asleep, h.clock.t);
    h.clock.t += 60_000;
    await h.all.pc.keeper.run();
    const now = h.has("pc", "mac");
    assert.deepEqual([now.asleep, now.last.answered, now.wakes], [h.clock.t - 60_000, false, true]);
    assert.deepEqual(h.all.pc.make().netsOf(h.mark("mac")), [HOME.mac]);
    h.all.mac.up = true;
    await h.all.mac.keeper.run();
    assert.equal(h.has("pc", "mac").asleep, undefined, "it is heard: it came in by itself");
  });

  test("a look that comes late slept through those before it: the others are told anew", async (t) => {
    const h = home(["pc", "mac"]);
    t.after(h.stop);
    await h.meet();
    await h.all.mac.keeper.sleeps();
    h.clock.t += 8 * WAYS_EVERY_MS;
    h.all.mac.keeper.look();
    await until(() => h.has("pc", "mac").asleep === undefined, "the pc to hear it is awake");
  });

  test("is woken from here, and by another of theirs on its network; it is awake once it answers", async (t) => {
    const h = home(["pc", "mac", "mini"]);
    t.after(h.stop);
    await h.meet();
    await h.all.mac.keeper.sleeps();
    h.all.mac.up = false;
    await h.all.pc.keeper.run();
    await h.all.pc.keeper.wake(h.mark("mac"));
    assert.deepEqual([h.all.pc.sent, h.all.mini.sent, h.all.mac.sent], [[HOME.mac.mac], [HOME.mac.mac], []]);
    assert.ok(h.has("pc", "mac").waking);
    h.all.mac.up = true;
    await until(() => !h.has("pc", "mac").waking, "it to answer");
    assert.deepEqual(h.has("pc", "mac"), { last: { at: h.clock.t, answered: true, words: "" } });
    await assert.rejects(h.all.pc.keeper.wake(h.mark("mac")), /mac answers: it is awake/);
  });

  test("away from it, only another of theirs that is on there wakes it; with none, nothing is offered", async (t) => {
    const h = home(["pc", "mac", "mini"], { pc: net("10.0.0.5", 1) });
    t.after(h.stop);
    await h.meet();
    h.all.mac.up = false;
    await h.all.pc.keeper.run();
    await h.all.pc.keeper.wake(h.mark("mac"));
    assert.deepEqual([h.all.pc.sent, h.all.mini.sent], [[], [HOME.mac.mac]]);
    h.all.mini.up = false;
    await h.all.pc.keeper.run();
    assert.equal(h.has("pc", "mac").wakes, undefined);
    await assert.rejects(h.all.pc.keeper.wake(h.mark("mac")), /none of your machines that is on now is on mac's network/);
  });

  test("one that does not wake in time is said not to have, and may be asked again", async (t) => {
    const h = home(["pc", "mac"]);
    t.after(h.stop);
    await h.meet();
    h.all.mac.up = false;
    await h.all.pc.keeper.run();
    await h.all.pc.keeper.wake(h.mark("mac"));
    h.clock.t += WAKE_MS;
    await until(() => h.has("pc", "mac").waking?.failed, "it to be given up");
    await h.all.pc.keeper.wake(h.mark("mac"));
    assert.equal(h.has("pc", "mac").waking.failed, undefined);
  });

  test("a server they rent hears nothing of this machine's networks, and wakes none for it", async (t) => {
    const h = home(["pc", "mac"]);
    t.after(h.stop);
    const rented = createGroup({ machine: () => ({ id: "id-vps", name: "vps" }), now: () => h.clock.t });
    assert.ok(rented.takePerson(makeKey().private));
    rented.add(h.all.pc.group.introduction({ to: markOf(rented.key()) }));
    h.all.pc.group.add(rented.introduction(), { role: "rented", until: null });
    await h.meet();
    const it = markOf(rented.key());
    assert.deepEqual(h.all.pc.keeper.self(it), {});
    assert.equal(await h.all.pc.keeper.wakeFor(it, h.mark("mac")), false);
    assert.equal(await h.all.pc.keeper.wakeFor(h.mark("mac"), "no such mark"), false);
  });
});

test("the app says this computer sleeps and wakes over its port; anything else there is not that", () => {
  const port = new EventEmitter();
  /** @type {string[]} */
  const heard = [];
  onPower((move) => void heard.push(move), port);
  for (const power of ["suspend", "x", undefined, "resume"]) port.emit("message", { data: { power } });
  assert.deepEqual(heard, ["suspend", "resume"]);
});

test("the page's row says it is asleep, or that it wakes, but where its window answers", () => {
  const now = 10 * 3_600_000;
  const card = (/** @type {any} */ yours) => /** @type {any} */ ({ name: "Mac", yours, app: null, agents: null, row: null });
  const quiet = { at: now, answered: false, words: "no answer" };
  assert.deepEqual(stateOf(card({ asleep: now - 3 * 3_600_000, last: quiet }), { state: "offline" }, now), ["off", "Asleep · 3 h ago"]);
  assert.deepEqual(stateOf(card({ asleep: now, last: quiet }), { state: "online" }, now)[0], "up");
  assert.deepEqual(stateOf(card({ waking: { at: now }, last: quiet }), null, now), ["warn", "Waking…"]);
});

test("filament machines wake says whether it woke", async () => {
  /** @param {any[]} looks  the machine as each look finds it */
  const run = async (looks) => {
    const mac = { mark: "m1", id: "id-mac", name: "Mac", role: "own", blocked: false, ways: [], brought: [] };
    /** @type {string[]} */
    const asked = [];
    const client = { get: async () => ({ machine: { name: "PC" }, machines: [{ ...mac, ...(asked.length ? looks.shift() : {}) }] }), post: async (/** @type {string} */ path) => void asked.push(path) };
    const said = await runMachines({ dataDir: "", words: ["wake", "mac"], flags: {} }, /** @type {any} */ ({ ready: async () => ({ client }) })).then((r) => r.lines.join(), (e) => String(e.message));
    return [asked, said];
  };
  assert.deepEqual(await run([{ waking: { at: 1 } }, { last: { at: 1, answered: true, words: "" } }]), [["/group/machines/m1/wake"], "Mac is awake."]);
  assert.match(String((await run([{ waking: { at: 1, failed: true } }]))[1]), /asked to wake, and did not/);
});
