// @ts-check
// What keeps a machine up with the others (services/group/keeper.js), against machines that say what they like: whose
// place a device is kept in, what is ended as one goes, and the person's key as the app hands it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createGroup } from "../src/services/group/index.js";
import { createEntry, deviceText } from "../src/services/group/entry.js";
import { createGroupKeeper } from "../src/services/group/keeper.js";
import { createDevices } from "../src/services/devices.js";
import { makeKey, markOf } from "../src/services/group/keys.js";
import { hearPersonKey, onPersonKey, wantPersonKey } from "../src/services/group/person-port.js";

const clock = { t: 1_000_000 };
/** @param {string} name @param {string} [id] */
const machine = (name, id = `id-${name.toLowerCase()}`) => {
  const group = createGroup({ machine: () => ({ id, name }), now: () => clock.t });
  assert.ok(group.takePerson(makeKey().private));
  group.card([{ url: `https://${name.toLowerCase()}.example`, fingerprint: printOf(name) }]);
  return group;
};
/** @typedef {ReturnType<typeof machine>} Group */
/** @param {string} name */
const printOf = (name) => Array(32).fill(name.charCodeAt(0).toString(16).toUpperCase()).join(":");
/** `a` adds `b`. @param {Group} a @param {Group} b @param {"own" | "rented"} [role] @param {number | null} [until] */
const add = (a, b, role = "own", until = null) => {
  b.add(a.introduction(role === "rented" ? { to: markOf(b.key()) } : {}));
  a.add(b.introduction(), { role, until });
};
/**
 * `here`'s keeper, what it reaches answering as `answer` says beside the news, and its store of machines kept.
 * @param {Group} here @param {Group} there @param {(b: any) => any} answer @param {any[]} rows @param {(row: any) => Promise<any>} [clientOf]
 */
const keeping = (here, there, answer, rows, clientOf = async () => ({})) => {
  const entry = createEntry({ group: there });
  const devices = createDevices({ now: () => clock.t });
  /** @type {any[]} */
  const entered = [];
  const machines = {
    list: () => [...rows],
    keep: (/** @type {any} */ row) => {
      rows.splice(0, rows.length, ...rows.filter((x) => x.machine.id !== row.machine.id && x.member !== row.member), row);
      return row;
    },
    forget: async (/** @type {any} */ row) => void rows.splice(rows.indexOf(row), 1),
    clientOf,
    provedBy: (/** @type {any} */ row, /** @type {string} */ text, /** @type {unknown} */ proof) => proof === `${row.token} ${text}`,
  };
  const keeper = createGroupKeeper({
    group: here,
    devices,
    machines: /** @type {any} */ (machines),
    ways: () => here.introduction().card.ways,
    now: () => clock.t,
    fetchFor: () => /** @type {typeof fetch} */ (async (url, init) => {
      const b = JSON.parse(String(init?.body));
      if (String(url).endsWith("/hello")) return Response.json(entry.hello(b));
      assert.ok(!("why" in entry.prove(b)));
      entered.push(b);
      return Response.json({ news: there.news(markOf(here.key())), ...answer(b) });
    }),
  });
  return { keeper, devices, rows, entered };
};
const work = () => ({ url: "https://work.example", fingerprint: printOf("W"), name: "Work", machine: { id: "id-work", name: "Work" }, device: { id: "d1", name: "x", scope: "agent" }, token: "works-token" });

test("a rented server that says another machine's id gets neither its place nor its devices ended, whatever it answers", async () => {
  const [pc, rented] = [machine("PC"), machine("Server", "id-work")];
  add(pc, rented, "rented");
  const token = { device: { id: "d2", name: "x" }, token: "theirs" };
  // It hands out a token no one asked for; then says it knows the device; then asks for one to be asked for.
  for (const agents of [token, "known", "ask"]) {
    const it = keeping(pc, rented, (b) => ({ agents: b.agents ? token : agents, proof: "none" }), [work()], async () => ({}));
    const theirs = it.devices.claim(it.devices.startPairing().code, { name: "Work's app", machine: "id-work" });
    assert.ok(theirs.ok);
    await it.keeper.run();
    assert.deepEqual(it.rows, [work()], String(agents));
    const mark = markOf(rented.key());
    if (agents !== token) assert.match(String(it.keeper.standing(mark).last?.words), /goes by the id of Work/);
    pc.block(mark, true);
    assert.deepEqual([it.rows.length, it.devices.get(theirs.device.id)?.revokedAt], [1, null], "nor as it goes");
    pc.block(mark, false);
    await it.keeper.stop();
  }
});

test("a device kept by an id is let go for a machine that is proved to be that one, or where that one knows it no more", async () => {
  const token = { device: { id: "d2", name: "x" }, token: "new" };
  /** @param {any} row @param {(row: any) => Promise<any>} clientOf @param {(b: any, pc: Group, mac: Group) => any} [answer] */
  const after = async (row, clientOf, answer = (b) => ({ agents: b.agents ? token : "ask" })) => {
    const [pc, mac] = [machine("PC"), machine("Mac")];
    add(pc, mac);
    const it = keeping(pc, mac, (b) => answer(b, pc, mac), [row], clientOf);
    await it.keeper.run();
    await it.keeper.stop();
    return { ...it, mark: markOf(mac.key()) };
  };
  const kept = { ...work(), machine: { id: "id-mac", name: "Mac" } };
  const no = (/** @type {any} */ more) => async () => Promise.reject(Object.assign(new Error("no"), more));
  assert.equal((await after(kept, no({}))).rows[0].token, "works-token", "one that does not answer has said nothing");
  assert.equal((await after(kept, no({ known: false }))).rows[0].token, "new");
  const same = await after({ ...kept, fingerprint: printOf("Mac") }, no({}));
  assert.deepEqual([same.rows[0].token, same.rows[0].member], ["new", same.mark], "its certificate is the one kept");
  // It handed the token out: the same device, at the address its card says.
  const proved = await after(kept, no({}), (b, pc, mac) => ({ agents: "known", proof: `works-token ${deviceText(b.deviceOnce, markOf(pc.key()), markOf(mac.key()))}` }));
  assert.deepEqual([proved.rows.length, proved.rows[0].url, proved.rows[0].device.id, proved.rows[0].member, proved.entered.length], [1, "https://mac.example", "d1", proved.mark, 1]);
});

test("a machine removed or shut out while it is asked leaves nothing kept here by what it answers", async () => {
  const token = { device: { id: "d2", name: "x" }, token: "late" };
  for (const goes of [(/** @type {Group} */ pc, /** @type {string} */ mark) => void pc.block(mark, true), (/** @type {Group} */ pc, /** @type {string} */ mark) => void pc.remove(mark)])
    for (const at of ["first", "device"]) {
      const [pc, mac] = [machine("PC"), machine("Mac")];
      add(pc, mac);
      const mark = markOf(mac.key());
      const it = keeping(pc, mac, (b) => {
        if (at === "first" || b.agents) goes(pc, mark);
        return { agents: b.agents ? token : "ask" };
      }, []);
      await it.keeper.run();
      assert.deepEqual([it.rows, it.entered.length, it.keeper.standing(mark)], [[], at === "first" ? 1 : 2, {}], at);
      await it.keeper.stop();
    }
});

test("a server past its end is kept no more, by the clock alone", async () => {
  const [pc, rented] = [machine("PC"), machine("Server")];
  add(pc, rented, "rented", clock.t + 1000);
  const it = keeping(pc, rented, (b) => ({ agents: b.agents ? { device: { id: "d2", name: "x" }, token: "t" } : "ask" }), []);
  await it.keeper.run();
  assert.equal(it.rows.length, 1);
  clock.t += 1000;
  await it.keeper.run();
  assert.equal(it.rows.length, 0);
  await it.keeper.stop();
});

test("the app's key comes over its port, with whether it was made just now, and none said as none", () => {
  const port = Object.assign(new EventEmitter(), { postMessage: (/** @type {unknown} */ m) => void asked.push(m) });
  /** @type {unknown[]} */
  const asked = [];
  hearPersonKey(port);
  /** @type {any[]} */
  const heard = [];
  port.emit("message", { data: { personKey: "a", fresh: true } });
  const off = onPersonKey((h) => heard.push(h));
  port.emit("message", { data: { personKey: "" } });
  port.emit("message", { data: { pressKey: "x" } });
  off();
  assert.deepEqual(heard, [{ key: "a", fresh: true }, { key: "", fresh: false }]);
  wantPersonKey(port);
  assert.deepEqual(asked, [{ personKey: "another" }]);
});
