// @ts-check
// What keeps a machine up with the others (services/group/keeper.js), against machines that say what they like: whose
// place a device is kept in, what is ended as one goes, and the person's key as the app hands it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createGroup } from "../src/services/group/index.js";
import { createEntry, deviceText, enterAt } from "../src/services/group/entry.js";
import { createGroupKeeper } from "../src/services/group/keeper.js";
import { createDevices } from "../src/services/devices.js";
import { makeKey, markOf } from "../src/services/group/keys.js";
import { makeSecret } from "../src/services/link/knock.js";
import { hearPersonKey, onPersonKey, wantPersonKey } from "../src/services/group/person-port.js";
import { until } from "./helpers/wait.js";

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
 * @param {Group} here @param {Group} there @param {(b: any) => any} answer @param {any[]} rows @param {(row: any) => Promise<any>} [clientOf] @param {any} [more]
 */
const keeping = (here, there, answer, rows, clientOf = async () => ({}), more = {}) => {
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
    proofOf: (/** @type {any} */ row, /** @type {string} */ text) => `${row.token} ${text}`,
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
    ...more,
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

test("a machine heard of and removed in one word keeps no window it paired here by a code, and this one's agents none there", async () => {
  const ids = ["0c0c0c0c-0000-4000-8000-000000000001", "0c0c0c0c-0000-4000-8000-000000000002"];
  const [pc, mac, mini, laptop] = [machine("PC"), machine("Mac"), machine("Mini", ids[0]), machine("Laptop", ids[1])];
  add(pc, mac);
  const it = keeping(pc, mac, () => ({}), [{ ...work(), machine: { id: ids[0], name: "Mini" } }]);
  /** @param {string} id */
  const paired = (id) => {
    const got = it.devices.claim(it.devices.startPairing().code, { name: "An app", machine: id });
    assert.ok(got.ok);
    return got.device.id;
  };
  const [minis, laptops] = ids.map(paired);
  // The Mac's person adds the mini, and removes it as lost, before this one hears either.
  add(mac, mini);
  add(mac, laptop);
  mac.remove(markOf(mini.key()), { lost: true });
  assert.ok(pc.hear(mac.news(markOf(pc.key())), { by: markOf(mac.key()) }));
  assert.deepEqual([it.devices.get(minis)?.revokedAt === null, it.devices.get(laptops)?.revokedAt, it.rows], [false, null, []]);
  await it.keeper.stop();
});

test("a server that said the id of one of the person's machines before that one was heard of keeps nothing in its place", async () => {
  const [pc, mac, rented] = [machine("PC"), machine("Mac"), machine("Server", "id-mac")];
  add(pc, rented, "rented");
  const token = { device: { id: "d2", name: "x" }, token: "theirs" };
  const it = keeping(pc, rented, (b) => ({ agents: b.agents ? token : "ask" }), []);
  await it.keeper.run();
  assert.deepEqual(it.rows.map((x) => [x.machine.id, x.member]), [["id-mac", markOf(rented.key())]]);
  add(pc, mac);
  assert.deepEqual([pc.member(markOf(rented.key()))?.card, it.rows], [null, []]);
  await it.keeper.stop();
  // Nor where the Mac is heard of while the server is asked.
  const [pc2, mac2, rented2] = [machine("PC"), machine("Mac"), machine("Server", "id-mac")];
  add(pc2, rented2, "rented");
  const late = keeping(pc2, rented2, (b) => {
    if (b.agents) add(pc2, mac2);
    return { agents: b.agents ? token : "ask" };
  }, []);
  await late.keeper.run();
  assert.deepEqual([late.entered.length, late.rows], [2, []]);
  await late.keeper.stop();
});

test("a machine that enters twice in the same moment is let in both times, and by one hello once", async () => {
  const [pc, mac] = [machine("PC"), machine("Mac")];
  add(pc, mac);
  const entry = createEntry({ group: mac, now: () => clock.t });
  /** @type {any[]} */
  const said = [];
  const fetchImpl = /** @type {typeof fetch} */ (async (url, init) => {
    const b = JSON.parse(String(init?.body));
    if (String(url).endsWith("/hello")) return Response.json(entry.hello(b));
    said.push(b);
    const by = entry.prove(b);
    return "why" in by ? Response.json({ error: by.why }, { status: 403 }) : Response.json({ mark: by.mark });
  });
  const enter = () => enterAt("https://mac.example", mac.key(), { group: pc, fetchImpl });
  assert.deepEqual(await Promise.all([enter(), enter()]), [{ mark: markOf(pc.key()) }, { mark: markOf(pc.key()) }]);
  assert.match(String(/** @type {any} */ (entry.prove(said[0])).why), /answered before/);
});

test("a machine that did not answer is asked again the moment it enters here, and one that answered is not", async () => {
  const [pc, mac] = [machine("PC"), machine("Mac")];
  add(pc, mac);
  let up = false;
  const it = keeping(pc, mac, () => {
    if (!up) throw new TypeError("fetch failed");
    return { agents: "" };
  }, []);
  try {
    await it.keeper.run();
    const before = it.entered.length;
    assert.equal(it.keeper.standing(markOf(mac.key())).last?.answered, false);
    up = true;
    it.keeper.heard(markOf(mac.key()), {});
    await until(() => it.keeper.standing(markOf(mac.key())).last?.answered, "the Mac asked again");
    const asked = it.entered.length;
    assert.ok(asked > before);
    it.keeper.heard(markOf(mac.key()), {});
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(it.entered.length, asked, "and once it answers, what it says asks nothing");
  } finally {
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

test("the line from anywhere: tried where no address answers, kept as the last way, told to the person's own alone, and looked for again as it ends", async () => {
  const [laptop, home] = [machine("Laptop"), machine("Home")];
  add(laptop, home);
  const mark = markOf(home.key());
  const line = { url: "https://127.0.0.1:50123", fingerprint: printOf("Home") };
  const mine = { address: "", name: "", port: 0, door: "", secret: "", print: printOf("Laptop") };
  const theirs = { address: "81.2.69.142", name: "", port: 28443, door: makeKey().public, secret: makeSecret(), print: printOf("Home") };
  const address = laptop.member(mark)?.card?.ways[0].url;
  /** @type {[string[], string[]]} */
  const [tried, rested] = [[], []];
  let atHome = false;
  let moved = 0;
  const entry = createEntry({ group: home });
  /** @type {any[]} */
  const rows = [];
  const { keeper } = keeping(laptop, home, () => ({}), rows, undefined, {
    onMoved: () => void moved++,
    link: { said: () => mine, wayTo: () => line, isWay: (/** @type {string} */ u) => u === line.url, might: () => true, rest: (/** @type {string} */ m) => rested.push(m), line: () => null },
    fetchFor: () => async (/** @type {string} */ url, /** @type {any} */ init) => {
      const b = JSON.parse(String(init?.body));
      const at = new URL(url).origin;
      if (url.endsWith("/hello")) {
        tried.push(at);
        if (at !== line.url && !atHome) throw new Error("no one is there");
        return Response.json(entry.hello(b));
      }
      if (!b.agents) assert.deepEqual(b.link, mine);
      return Response.json({ news: home.news(markOf(laptop.key())), link: theirs, agents: b.agents ? { device: { id: "d1", name: "Laptop" }, token: "t" } : "ask" });
    },
  });
  await keeper.run();
  assert.deepEqual([tried.slice(0, 2), rested, laptop.linkOf(mark)], [[address, line.url], [], theirs]);
  // What calls it goes to its own address first the next time too.
  assert.deepEqual([rows[0].url, rows[0].routes], [address, [line]]);
  atHome = true;
  tried.length = 0;
  await keeper.run();
  assert.deepEqual([new Set(tried), rested], [new Set([address]), [mark]]);
  // Another port from outside is told on at once, as a window goes by it; the same again is no news.
  const was = moved;
  await keeper.run();
  assert.equal(moved, was);
  theirs.port = 28444;
  await keeper.run();
  assert.deepEqual([moved, laptop.linkOf(mark)?.port], [was + 1, 28444]);
  // Its line ended by itself: it is looked for at once, and at each look till it answers.
  atHome = false;
  tried.length = 0;
  keeper.lost(mark);
  await until(() => tried.includes(line.url), "it is looked for again");
  await keeper.stop();
});

// (fails before: yes — its addresses were tried one after another, four seconds each, and the line last)
test("away from home, a machine whose addresses are all silent is reached by the line at once, and hears that this one goes to sleep", async () => {
  const [laptop, home] = [machine("Laptop"), machine("Home")];
  home.card(["10.0.0.2", "10.0.0.3", "10.0.0.4"].map((ip) => ({ url: `https://${ip}:1`, fingerprint: printOf("Home") })));
  add(laptop, home);
  const mark = markOf(home.key());
  const line = { url: "https://127.0.0.1:50123", fingerprint: printOf("Home") };
  const entry = createEntry({ group: home });
  /** @type {any[]} */
  const [heard, silent] = [[], new Set()];
  const { keeper } = keeping(laptop, home, () => ({}), [], undefined, {
    link: { said: () => null, wayTo: () => line, isWay: (/** @type {string} */ u) => u === line.url, might: () => true, rest: () => {}, line: () => null },
    fetchFor: () => (/** @type {string} */ url, /** @type {any} */ init) => {
      const at = new URL(url).origin;
      const b = JSON.parse(String(init?.body));
      if (at !== line.url) {
        silent.add(at);
        return new Promise((_, no) => init.signal.addEventListener("abort", () => (silent.delete(at), no(init.signal.reason))));
      }
      if (url.endsWith("/hello")) return Promise.resolve(Response.json(entry.hello(b)));
      heard.push(b);
      return Promise.resolve(Response.json({ news: home.news(markOf(laptop.key())), agents: b.agents ? { device: { id: "d1", name: "Laptop" }, token: "t" } : "ask" }));
    },
  });
  let from = Date.now();
  await keeper.run();
  assert.equal(keeper.standing(mark).last?.answered, true);
  assert.ok(Date.now() - from < 3900, `${Date.now() - from} ms`);
  assert.deepEqual([...silent], [], "the others are let go");
  from = Date.now();
  await keeper.sleeps();
  assert.equal(heard.at(-1).asleep, true);
  assert.ok(Date.now() - from < 1000, "the way it answered at last is asked first");
  await keeper.stop();
});

// (fails before: yes — only a machine gone from the list was let in no more)
test("a server that is only rented again, and one a stop left let in, have their windows and agents ended here", async () => {
  const [pc, server, stolen] = [machine("PC"), machine("Server"), machine("Stolen")];
  add(pc, stolen);
  add(pc, server, "rented");
  stolen.add(server.introduction(), { role: "own" });
  const mark = markOf(server.key());
  const it = keeping(pc, server, () => ({}), []);
  pc.hear(stolen.news(markOf(pc.key())), { by: markOf(stolen.key()) });
  assert.equal(pc.member(mark)?.role, "own");
  /** @param {ReturnType<typeof createDevices>} devices */
  const letIn = (devices) => {
    const window = devices.claim(devices.startPairing({ member: mark }).code, { name: "Server's app", machine: "id-server", letIn: () => true });
    const agents = devices.mintMember(mark, { machine: "id-server", from: "Server" });
    assert.ok(window.ok && agents.ok);
    return [window.device.id, agents.device.id];
  };
  const its = letIn(it.devices);
  const code = it.devices.startPairing({ member: mark }).code;
  pc.remove(markOf(stolen.key()), { lost: true });
  assert.equal(pc.member(mark)?.role, "rented");
  assert.ok(its.every((id) => it.devices.get(id)?.revokedAt != null));
  assert.equal(it.devices.claim(code, { name: "late", letIn: () => true }).ok, false);
  await it.keeper.stop();
  // The list was kept and the devices were not: it is made good as Filament starts.
  const devices = createDevices({ now: () => clock.t });
  const left = letIn(devices);
  const next = keeping(pc, server, () => ({}), [], undefined, { devices });
  assert.ok(left.every((id) => devices.get(id)?.revokedAt != null));
  await next.keeper.stop();
});

test("a machine that leaves says whether any of the others heard it", async () => {
  for (const on of [true, false]) {
    const [pc, mac] = [machine("PC"), machine("Mac")];
    add(pc, mac);
    const it = keeping(pc, mac, () => ({}), [], undefined, on ? {} : { fetchFor: () => async () => { throw new Error("no one is there"); } });
    assert.deepEqual(await it.keeper.leave(), on ? [] : ["Mac"]);
    assert.deepEqual(pc.members(), []);
    await it.keeper.stop();
  }
});
