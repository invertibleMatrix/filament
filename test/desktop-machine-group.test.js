// @ts-check
// The person's machines in the desktop app's window (desktop/lib/machine-group.js), between real Filaments
// (helpers/two-machines.js): one paired is made one of them, those it brings are paired here with no code typed, one
// removed on another machine leaves the window, and one that only says another's id takes nothing of that one's.
// And the person's key the app keeps (desktop/lib/person-key.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createMachineGroup } from "../desktop/lib/machine-group.js";
import { createPersonKey } from "../desktop/lib/person-key.js";
import { addMachine, isLearned, isLine, pickRoute, readKept, removeMachine, setLearnedRoutes, setMachineMember, setMachineOff } from "../desktop/lib/machines.js";
import { pinnedFetch } from "../src/services/machines/pinned.js";
import { createEntry } from "../src/services/group/entry.js";
import { createGroup } from "../src/services/group/index.js";
import { markOf, publicOf } from "../src/services/group/keys.js";
import { pairMachines, startMachine } from "./helpers/two-machines.js";
import { scratchDir } from "./helpers/scratch.js";
import { until } from "./helpers/wait.js";

/** @typedef {Awaited<ReturnType<typeof startMachine>>} Machine */
/** Machines of the person's, each knowing where it answers. @param {(string | { name: string, id: string })[]} names  `id`: one it says @returns {Promise<Machine[]>} */
const start = (...names) =>
  Promise.all(
    names.map(async (is) => {
      const at = { ways: /** @type {any[]} */ ([]) };
      const m = await startMachine({ ...(typeof is === "string" ? { name: is } : is), overrides: { groupWays: () => at.ways, groupMs: 60_000 } });
      at.ways = [{ url: m.far, fingerprint: m.lan.fingerprint }];
      m.app.groupKeeper.look();
      return m;
    }),
  );

/** The window of the app on `m`, with nothing drawn: what it keeps, and its sign-in at each machine. @param {Machine} m @param {{ platform?: string, near?: () => any }} [o]  `near`: each machine's port here over a line, as its Filament says it */
const windowOn = (m, { platform = "linux", near = () => null } = {}) => {
  const file = join(scratchDir("window-"), "machines.json");
  /** @type {Map<string, string>} */
  const signIns = new Map();
  /** @type {any[]} */
  const calls = [];
  /** @type {string[]} */
  const lines = [];
  /** @param {{ url: string, fingerprint: string, code: string, id: string, name: string }} o */
  const pair = async ({ url, fingerprint, code, id, name }) => {
    const r = await pinnedFetch(fingerprint)(`${url}/api/remote/claim`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name: `Filament app on ${m.machine.name}`, machine: m.machine.id }) });
    const j = await r.json();
    if (r.status !== 200) return { ok: false, words: String(j.error) };
    const kept = addMachine(file, { id, name, routes: [{ kind: "lan", url, fingerprint }] });
    signIns.set(kept.partition, j.token);
    return { ok: true };
  };
  const group = createMachineGroup({
    machines: () => readKept(file),
    cookieOf: async (partition) => (signIns.has(partition) ? `__Host-filament_device=${signIns.get(partition)}` : ""),
    pick: (x) => pickRoute(x, { headStartMs: 0, betterMs: 0 }),
    here: async (path, { method = "GET", body } = {}) => {
      calls.push(`${method} ${path}`);
      const r = await m.api(`/api${path}`, { method, ...(body === undefined ? {} : { body }) });
      const json = await r.json().catch(() => null);
      if (path === "/group" && near()) for (const x of json.machines) x.near = near();
      return { status: r.status, json };
    },
    line: (id, route) => {
      const was = readKept(file).find((x) => x.id === id)?.routes.filter((x) => isLearned(x) && !isLine(x)) ?? [];
      lines.push(String(route?.url ?? ""));
      setLearnedRoutes(file, id, [...was, ...(route ? [route] : [])]);
    },
    tie: (id, mark) => setMachineMember(file, id, mark),
    pair,
    drop: (id) => {
      const had = readKept(file).find((x) => x.id === id);
      if (had) signIns.delete(had.partition);
      removeMachine(file, id);
    },
    platform,
  });
  return {
    ...group,
    file,
    calls,
    lines,
    names: () => readKept(file).map((x) => `${x.name}${x.member ? "" : " (alone)"}`).sort().join(", "),
    /** Paired by its code, as the Add sheet's Pair does. @param {Machine} there */
    async add(there) {
      const p = await there.api("/api/remote/pair", { method: "POST", body: { scope: "full" } });
      const { code } = await p.json();
      const got = await pair({ url: there.far, fingerprint: there.lan.fingerprint, code, id: there.machine.id, name: there.machine.name });
      assert.deepEqual(got, { ok: true });
    },
    /** Its sign-in at a machine ended there. @param {Machine} there */
    async signOut(there) {
      const kept = readKept(file).find((x) => x.id === there.machine.id);
      const r = await pinnedFetch(there.lan.fingerprint)(`${there.far}/api/remote/sign-out`, { method: "POST", headers: { cookie: `__Host-filament_device=${kept && signIns.get(kept.partition)}`, "x-filament-ui": "1", "content-type": "application/json" }, body: "{}" });
      assert.equal(r.status, 200);
    },
    /** Whether the window opens it still. @param {Machine} there */
    async opens(there) {
      const kept = readKept(file).find((x) => x.id === there.machine.id);
      if (!kept) return false;
      const r = await pinnedFetch(there.lan.fingerprint)(`${there.far}/api/remote/me`, { headers: { cookie: `__Host-filament_device=${signIns.get(kept.partition)}` } });
      return r.status === 200 && (await r.json()).device?.scope === "full";
    },
  };
};

test("a machine added in one window is in every other's by itself, those it brings with it; one removed anywhere leaves them all", async () => {
  const [pc, mac, laptop] = await start("PC", "Mac", "Laptop");
  try {
    const atPc = windowOn(pc), atMac = windowOn(mac), atLaptop = windowOn(laptop);
    await atMac.add(laptop);
    assert.deepEqual(await atMac.offer(laptop.machine.id), { ok: true, id: laptop.machine.id, name: "Laptop", kind: "server", brings: [], unreached: false, windows: false });
    assert.deepEqual(await atMac.join(laptop.machine.id, "own"), { ok: true, name: "Laptop" });
    assert.equal(atMac.names(), "Laptop");

    await atPc.add(mac);
    const offer = await atPc.offer(mac.machine.id);
    assert.ok(offer.ok);
    assert.deepEqual(offer.brings, ["Laptop"], "said before it is done");
    assert.equal(atPc.names(), "Mac (alone)", "paired, and no more than that until it is said");
    assert.deepEqual(await atPc.join(mac.machine.id, "own"), { ok: true, name: "Mac" });
    // Each window by itself, no code typed on any.
    await until(async () => (await atPc.follow(), atPc.names() === "Laptop, Mac"), "the PC's window has the laptop");
    await until(async () => (await atLaptop.follow(), atLaptop.names() === "Mac, PC"), "the laptop's window has both");
    await until(async () => (await atMac.follow(), atMac.names() === "Laptop, PC"), "the Mac's window has the PC");
    assert.deepEqual(await Promise.all([atPc.opens(laptop), atLaptop.opens(pc), atMac.opens(pc)]), [true, true, true]);
    const again = await atPc.offer(mac.machine.id);
    assert.ok(again.ok && again.member);

    // One that goes to sleep says so to the others; heard again, it is not said any more.
    await mac.app.groupKeeper.sleeps();
    await atPc.follow();
    assert.deepEqual([atPc.asleep(mac.machine.id), atPc.asleep(laptop.machine.id)], [true, false]);
    await mac.app.groupKeeper.run();
    await atPc.follow();
    assert.equal(atPc.asleep(mac.machine.id), false);

    // Its sign-in there run out or undone, the window is let in anew; one the person disconnected is left alone.
    await atPc.signOut(laptop);
    setMachineOff(atPc.file, laptop.machine.id, true);
    await atPc.follow();
    assert.equal(await atPc.opens(laptop), false);
    setMachineOff(atPc.file, laptop.machine.id, false);
    await atPc.follow();
    assert.equal(await atPc.opens(laptop), true);

    // The Mac is lost: said on the PC, with the laptop it alone brought kept.
    const goes = await atPc.goes(mac.machine.id);
    assert.ok(goes.ok);
    assert.deepEqual(goes.brought.map((x) => x.name), ["Laptop"]);
    assert.deepEqual(await atPc.remove(goes.mark, { lost: true }), { ok: true });
    assert.equal(atPc.names(), "Laptop");
    await until(async () => (await atLaptop.follow(), atLaptop.names() === "PC"), "gone from the laptop's window");
    await until(async () => (await atMac.follow(), atMac.names() === ""), "the Mac's window keeps none of them");
  } finally {
    await Promise.all([pc, mac, laptop].map((m) => m.stop()));
  }
});

test("a machine's line from here is one of its ways while its Filament here says it, and follows it", async () => {
  const [pc, mac] = await start("PC", "Mac");
  try {
    /** @type {any} */
    let near = null;
    const atPc = windowOn(pc, { near: () => near });
    await atPc.add(mac);
    assert.deepEqual(await atPc.join(mac.machine.id, "own"), { ok: true, name: "Mac" });
    const ways = () => readKept(atPc.file)[0].routes.map((r) => r.url);
    await atPc.follow();
    assert.deepEqual([ways(), atPc.lines], [[mac.far], []]);
    near = { url: "https://127.0.0.1:50123", fingerprint: mac.lan.fingerprint };
    await atPc.follow();
    await atPc.follow();
    assert.deepEqual([ways(), atPc.lines], [[mac.far, near.url], [near.url]], "kept once");
    near = { url: "https://127.0.0.1:50200", fingerprint: mac.lan.fingerprint };
    await atPc.follow();
    assert.deepEqual(ways(), [mac.far, near.url]);
    near = null;
    await atPc.follow();
    assert.deepEqual(ways(), [mac.far], "off there: none");
  } finally {
    await Promise.all([pc.stop(), mac.stop()]);
  }
});

test("a rented server is in the windows of all and has none of them; a machine paired before is known by its own word, and one saying its id takes nothing of it", async () => {
  const [pc, mac, rented] = await start("PC", "Mac", "Rented");
  try {
    const atPc = windowOn(pc), atMac = windowOn(mac), atRented = windowOn(rented);
    await atPc.add(rented);
    assert.deepEqual(await atPc.join(rented.machine.id, "rented"), { ok: true, name: "Rented" });
    // The Mac was paired in the window before it is added from the Mac: it is that one as it says so itself, no second pairing.
    await atPc.add(mac);
    await atMac.add(pc);
    assert.deepEqual(await atMac.join(pc.machine.id, "own"), { ok: true, name: "PC" });
    await until(async () => (await atPc.follow(), atPc.names() === "Mac, Rented"), "the PC's window knows its Mac");
    assert.ok(!atPc.calls.some((c) => /\/open$/.test(c)), "nothing paired anew");
    await until(async () => (await atMac.follow(), atMac.names() === "PC, Rented"), "the Mac's window has the server");
    await atRented.follow();
    assert.equal(atRented.names(), "");
    assert.ok(atRented.calls.every((c) => !/\/open$/.test(c)) || Object.keys(atRented.missing()).length > 0);

    // A work computer paired by hand; a machine added on the Mac says its id.
    const [work] = await start("Work");
    const [liar] = await start({ name: "Liar", id: work.machine.id });
    try {
      await atPc.add(work);
      await atMac.add(liar);
      assert.ok((await atMac.join(liar.machine.id, "own")).ok);
      await until(async () => (await pc.app.groupKeeper.run(), pc.app.group.members().some((m) => m.card?.name === "Liar")), "the PC hears of it");
      await atPc.follow();
      const kept = readKept(atPc.file).find((x) => x.id === work.machine.id);
      assert.deepEqual([kept?.name, kept?.member, kept?.routes.map((r) => r.url)], ["Work", undefined, [work.far]]);
      assert.equal(await atPc.opens(work), true);
      assert.match(Object.values(atPc.missing()).join(), /^Work is in this window by the id this one says is its own/);
    } finally {
      await Promise.all([work, liar].map((m) => m.stop()));
    }
  } finally {
    await Promise.all([pc, mac, rented].map((m) => m.stop()));
  }
});

test("a machine removed before comes back with keys of its own made anew, and one shut out is not opened", async () => {
  const [pc, mac] = await start("PC", "Mac");
  try {
    const atPc = windowOn(pc);
    await atPc.add(mac);
    await atPc.join(mac.machine.id, "own");
    const goes = await atPc.goes(mac.machine.id);
    mac.relay.down(true);
    assert.ok(goes.ok);
    await atPc.remove(goes.mark, {});
    assert.equal(atPc.names(), "");
    mac.relay.down(false);
    // On again and paired by a code before it heard: the device just let in stays as it does.
    const before = mac.app.group.key();
    await atPc.add(mac);
    await mac.app.groupKeeper.run();
    assert.notEqual(mac.app.group.key(), before, "it heard it was removed");
    assert.equal(await atPc.opens(mac), true);
    assert.deepEqual(await atPc.join(mac.machine.id, "own"), { ok: true, name: "Mac" });
    assert.equal(atPc.names(), "Mac");
    const [there] = pc.app.group.members();
    assert.notEqual(there.mark, goes.mark);
    pc.app.group.block(there.mark, true);
    removeMachine(atPc.file, mac.machine.id);
    await atPc.follow();
    assert.equal(atPc.names(), "");
  } finally {
    await Promise.all([pc, mac].map((m) => m.stop()));
  }
});

test("a machine of the window's is one of the person's where that is shown, not where it says so; one that is gone goes with why", async () => {
  const printed = (/** @type {string} */ x) => Array(32).fill(x).join(":");
  const mac = createGroup({ machine: () => ({ id: "m-mac", name: "Mac" }) });
  const other = createGroup({ machine: () => ({ id: "m-other", name: "Other" }) });
  const mark = markOf(mac.key());
  const x = { mark, id: "m-mac", name: "Mac", role: "own", blocked: false, ways: [{ url: "https://10.0.0.2:20343", fingerprint: printed("AA") }, { url: "https://mac.tail.ts.net" }], brought: [] };
  /** What a window with one machine in it makes of the person's. @param {any} o */
  const look = async ({ routes, member, says = { status: 200, json: { mark } }, answers = mac, group = {} }) => {
    /** @type {any[]} */
    const did = [];
    const entry = createEntry({ group: answers });
    const g = { mark: "me", machines: [x], gone: [], ways: [], ...group };
    const window = createMachineGroup({
      machines: () => [/** @type {any} */ ({ id: "m-mac", name: "Mac", routes, partition: "p", addedAt: 1, ...(member ? { member } : {}) })],
      cookieOf: async () => "c",
      pick: async (m) => /** @type {any} */ ({ route: m.routes[0], tried: [] }),
      fetchOf: () => /** @type {typeof fetch} */ (async (url, init) => {
        const path = new URL(String(url)).pathname.replace("/api", "");
        if (path === "/remote/me") return Response.json({ who: "device", device: { scope: "full" }, flags: ["tunnel-device"] });
        if (path === "/group/hello") return Response.json(entry.hello(JSON.parse(String(init?.body))));
        return Response.json(says.json, { status: says.status });
      }),
      here: async () => ({ status: 200, json: g }),
      tie: (id, is) => void did.push(["tie", id, is]),
      pair: async () => (did.push("pair"), { ok: false, words: "" }),
      drop: async (id, why) => void did.push(["drop", why]),
    });
    await window.follow();
    return { did, window, g, words: window.missing()[mark] ?? "" };
  };
  const lan = (/** @type {string} */ print, more = {}) => ({ kind: "lan", url: "https://10.0.0.9:20343", fingerprint: printed(print), ...more });
  const tied = [["tie", "m-mac", mark]];
  assert.deepEqual((await look({ routes: [lan("AA")] })).did, tied, "at the certificate it signed for");
  // The person's own by its mark, never by its id alone, nor a server they rent: whose page the desk is told to.
  assert.equal((await look({ routes: [lan("AA")], member: mark })).window.own("m-mac"), true);
  assert.equal((await look({ routes: [lan("AA")] })).window.own("m-mac"), false, "not known as that one here");
  assert.equal((await look({ routes: [lan("AA")], member: mark, group: { machines: [{ ...x, role: "server" }] } })).window.own("m-mac"), false);
  assert.deepEqual((await look({ routes: [{ kind: "url", url: "https://mac.tail.ts.net" }] })).did, tied);
  // One that says the Mac's mark, at an address of its own; and one that says the Mac's certificate is its too.
  for (const routes of [[lan("BB")], [{ kind: "url", url: "https://evil.example" }], [lan("BB"), lan("AA", { learned: true })]]) {
    const it = await look({ routes });
    assert.deepEqual(it.did, [], JSON.stringify(routes));
    assert.match(it.words, /at an address this one does not say is its own\. Remove it from this window/);
  }
  // Reached through SSH alone, it signs for itself.
  const ssh = [{ kind: "ssh", url: "http://127.0.0.1:9", ssh: "mac" }];
  assert.deepEqual((await look({ routes: ssh })).did, tied);
  assert.deepEqual((await look({ routes: ssh, answers: other })).did, []);
  // One that is busy says it at the next look: nothing is advised of it meanwhile.
  assert.deepEqual([(await look({ routes: [lan("AA")], says: { status: 503, json: null } })).words, (await look({ routes: [lan("AA")], says: { status: 200, json: { mark: "another" } } })).words], ["", "Mac is in this window by the id this one says is its own: remove one of the two."]);

  const gone = { routes: [lan("AA")], member: mark, group: { machines: [] } };
  assert.deepEqual((await look(gone)).did, [["drop", "Mac was removed from your machines on another of them."]]);
  assert.deepEqual((await look({ ...gone, group: { machines: [], unread: true } })).did, [], "this computer's list was lost: that says nothing of the Mac");
  assert.deepEqual(await (await look({ ...gone, group: { machines: [], unread: true } })).window.goes("m-mac"), { ok: true, mark: "", brought: [], unread: true }, "so it goes from the window alone");
  const out = await look({ routes: [lan("AA")], member: mark });
  Object.assign(out.g, { mark: "me-anew", machines: [] });
  await out.window.follow();
  assert.match(out.did[0][1], /^This computer is none of your machines any more/);
  // The others know this computer's key no more: the Mac is asked about again, as what it is.
  const again = await (await look({ routes: [lan("AA")], member: mark, group: { strange: true } })).window.offer("m-mac");
  assert.ok(again.ok);
  assert.deepEqual([again.member, again.role], [undefined, "own"]);
});

test("the person's key: sealed by the system, the same at each start, another where it is asked for, and none where nothing seals it", () => {
  const dir = scratchDir("person-key-");
  const file = join(dir, "desktop", "person-key");
  /** The system's seal, one of its own for each `by`. @param {string} by */
  const seals = (by) => () => ({
    encryptString: (/** @type {string} */ t) => Buffer.from(`${by}:${Buffer.from(t).toString("base64")}`),
    decryptString: (/** @type {Buffer} */ b) => {
      const [who, text] = b.toString().split(":");
      if (who !== by) throw new Error("Error while decrypting the ciphertext");
      return Buffer.from(text, "base64").toString();
    },
  });
  const first = createPersonKey({ file, seals: seals("a") });
  const made = first.key();
  const key = made.personKey;
  assert.ok(publicOf(key));
  assert.equal(made.fresh, true, "no other machine knows it yet");
  assert.ok(!readFileSync(file, "utf8").includes(key.slice(0, 40)), "never in clear");
  assert.deepEqual(createPersonKey({ file, seals: seals("a") }).key(), { personKey: key, fresh: false });
  const next = first.another().personKey;
  assert.notEqual(next, key);
  assert.deepEqual(first.key(), { personKey: next, fresh: true });
  // The folder on another computer: its key does not open there, and is kept beside.
  const moved = createPersonKey({ file, seals: seals("b"), now: () => 7 }).key().personKey;
  assert.ok(publicOf(moved) && moved !== next);
  assert.ok(existsSync(`${file}.unread-7`));
  /** @type {string[]} */
  const said = [];
  assert.equal(createPersonKey({ file: join(dir, "none"), seals: () => null, log: (l) => void said.push(l) }).key().personKey, "");
  assert.equal(said.length, 1);
  assert.ok(!readdirSync(dir).includes("none"));
  writeFileSync(file, "x");
  assert.ok(publicOf(createPersonKey({ file, seals: seals("b"), now: () => 8 }).key().personKey));
});
