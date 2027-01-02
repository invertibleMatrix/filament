// @ts-check
// The person's machines as one group, between real Filaments (helpers/two-machines.js), each with its network between:
// a machine added on one is every other's though the one it was added on is off; each lets the others' agents in; a
// window is opened on any by a code its key got; one removed, or shut out, is let in nowhere, and what it held open ends.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pairMachines, startMachine } from "./helpers/two-machines.js";
import { until } from "./helpers/wait.js";
import { readRemotes } from "../src/services/machines/remotes.js";
import { pinnedFetch } from "../src/services/machines/pinned.js";
import { makeKey, markOf, once, signText } from "../src/services/group/keys.js";
import { ANSWER_MOST, deviceText, enterAt } from "../src/services/group/entry.js";
import { bindOf, sayCard } from "../src/services/group/statements.js";
import { createDevices, ownAgents } from "../src/services/devices.js";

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
/** @param {Machine} m @param {string} method @param {string} path @param {any} [body] */
const call = async (m, method, path, body) => {
  const r = await m.api(`/api${path}`, { method, ...(body === undefined ? {} : { body }) });
  return { status: r.status, body: await r.json() };
};
/** @param {Machine} m */
const list = async (m) => (await call(m, "GET", "/group")).body.machines;
/** @param {Machine} m @param {string} [names] */
const holds = (m, names) => until(async () => (await list(m)).map((/** @type {any} */ x) => x.name).sort().join(" ") === names, `${m.machine.name} holds ${names || "no one"}`);
/** `a` adds `b`, as its app does: its window paired there by a code, or as it stands, each introduced to the other. @param {Machine} a @param {Machine} b @param {"own" | "rented"} [role] @param {Awaited<ReturnType<typeof pairMachines>>} [paired] */
async function add(a, b, role = "own", paired) {
  const pairing = paired ?? (await pairMachines(a, b));
  const there = await (await pairing.ask("/api/group")).json();
  const who = (await call(a, "POST", "/group/introduction", role === "rented" ? { to: there.mark } : {})).body;
  const r = await pairing.ask("/api/group/join", { method: "POST", headers: { "content-type": "application/json", "x-filament-ui": "1" }, body: JSON.stringify({ who, as: role }) });
  const joined = await r.json();
  assert.equal(r.status, 200, JSON.stringify(joined));
  const took = await call(a, "POST", "/group/machines", { who: joined.who, role });
  assert.equal(took.status, 200, JSON.stringify(took.body));
  return pairing;
}
/** The agents' device `from` keeps for `to`. @param {Machine} from @param {Machine} to */
const agentsAt = (from, to) => readRemotes(from.dataDir).find((r) => r.machine.id === to.machine.id && r.device.scope === "agent");
/** What `to` answers `from`'s agents. @param {Machine} from @param {Machine} to @param {string} path */
const asAgents = async (from, to, path) => {
  const row = agentsAt(from, to);
  if (!row) return null;
  return pinnedFetch(row.fingerprint || "")(`${row.url}/api${path}`, { headers: { authorization: `Bearer ${row.token}` } });
};
/** @param {Machine} m */
const mark = async (m, /** @type {Machine} */ of) => (await list(m)).find((/** @type {any} */ x) => x.id === of.machine.id)?.mark;

test("a machine added on one is every other's, though that one is off by then; each opens each, and one removed is let in nowhere", async () => {
  const [pc, mac, laptop] = await start("PC", "Mac", "Laptop");
  const up = new Set([pc, mac, laptop]);
  try {
    await add(pc, mac);
    await Promise.all([holds(pc, "Mac"), holds(mac, "PC")]);
    // The agents of each work on the other, by its rules, and no more than that.
    await until(() => agentsAt(pc, mac) && agentsAt(mac, pc), "each lets the other's agents in");
    const me = await (await asAgents(mac, pc, "/remote/me"))?.json();
    assert.deepEqual([me.device.scope, me.device.grants.agents, me.device.grants.codingAgents, me.device.grants.full, me.device.grants.unasked, me.device.grants.models], ["agent", true, true, false, false, false]);
    assert.equal((await asAgents(mac, pc, "/remote/devices"))?.status, 403);

    // The Mac is off while the laptop is added on the PC; the PC is off as the Mac comes back.
    mac.relay.down(true);
    await add(pc, laptop);
    await holds(laptop, "Mac PC");
    await until(() => agentsAt(laptop, pc), "the laptop's agents at the PC");
    await pc.stop();
    up.delete(pc);
    assert.equal(agentsAt(laptop, mac), undefined);
    assert.deepEqual((await list(mac)).map((/** @type {any} */ m) => m.name), ["PC"], "the Mac heard nothing yet");
    mac.relay.down(false);
    laptop.app.groupKeeper.soon();
    await holds(mac, "Laptop PC");
    await until(() => agentsAt(laptop, mac) && agentsAt(mac, laptop), "the laptop and the Mac let each other's agents in");

    // A window of the laptop's on the Mac: a one-use code, a full device by it.
    const open = await call(laptop, "POST", `/group/machines/${await mark(laptop, mac)}/open`, {});
    assert.equal(open.status, 200, JSON.stringify(open.body));
    assert.deepEqual([open.body.url, open.body.fingerprint, open.body.name], [mac.far, mac.lan.fingerprint, "Mac"]);
    const claimed = await pinnedFetch(open.body.fingerprint)(`${open.body.url}/api/remote/claim`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: open.body.code, name: "Laptop's window" }) });
    const got = await claimed.json();
    assert.equal(claimed.status, 200, JSON.stringify(got));
    assert.equal(got.device.scope, "full");
    const window = (/** @type {string} */ path) => pinnedFetch(mac.lan.fingerprint)(`${mac.far}/api${path}`, { headers: { authorization: `Bearer ${got.token}` } });
    assert.equal((await window("/remote/devices")).status, 200);

    // Removed on the Mac: its window and its agents are out at once, and it hears so and knows no one.
    const events = await window("/events");
    const gone = await call(mac, "DELETE", `/group/machines/${await mark(mac, laptop)}`, { lost: true });
    assert.equal(gone.status, 200, JSON.stringify(gone.body));
    assert.equal((await window("/remote/devices")).status, 403);
    await assert.rejects(async () => {
      for await (const _ of /** @type {any} */ (events.body));
    }, "what it held open ended");
    await holds(mac, "PC");
    await holds(laptop, "");
    assert.equal(agentsAt(mac, laptop), undefined);
    await until(() => !agentsAt(laptop, mac) && !agentsAt(laptop, pc), "the laptop keeps no device of theirs");
    const again = await call(laptop, "GET", "/group");
    assert.deepEqual(again.body.machines, []);
  } finally {
    for (const m of up) await m.stop();
  }
});

test("a rented server is opened by all and opens none; shut out on one machine, a machine is out there alone; one that leaves is gone", async () => {
  const [pc, mac, server] = await start("PC", "Mac", "Server");
  try {
    await add(pc, mac);
    await add(pc, server, "rented");
    await Promise.all([holds(pc, "Mac Server"), holds(mac, "PC Server")]);
    await until(() => agentsAt(mac, server) && agentsAt(pc, server), "their agents at the server");
    assert.deepEqual([agentsAt(server, pc), agentsAt(server, mac)], [undefined, undefined]);
    const seen = await list(server);
    assert.deepEqual(seen.map((/** @type {any} */ m) => [m.name, m.ways]).sort(), [["Mac", []], ["PC", []]], "their names, not where they are");
    const no = await call(server, "POST", `/group/machines/${seen[0].mark}/open`, {});
    assert.equal(no.status, 409);
    // By its key, at the PC's address, all the same: known, told who counts, given nothing.
    const group = server.app.group;
    const there = await enterAt(pc.far, pc.app.group.key(), { group, body: { agents: true }, fetchImpl: pinnedFetch(pc.lan.fingerprint) });
    assert.deepEqual([there.role, there.agents, there.news.cards.map((/** @type {any} */ c) => [c.name, c.ways])], ["rented", "", [["PC", []]]]);
    server.app.group.filePerson();
    await assert.rejects(enterAt(pc.far, pc.app.group.key(), { group, as: "window", fetchImpl: pinnedFetch(pc.lan.fingerprint) }), /does not know the key/);

    // Shut out on the Mac alone.
    const pcAtMac = await mark(mac, pc);
    assert.equal((await call(mac, "POST", `/group/machines/${pcAtMac}/block`, { on: true })).status, 200);
    assert.equal((await asAgents(pc, mac, "/remote/me"))?.status, 403);
    await pc.app.groupKeeper.run();
    const last = (await list(pc)).find((/** @type {any} */ m) => m.name === "Mac").last;
    assert.deepEqual([last.answered, /shut out on Mac/.test(last.words)], [true, true], last.words);
    await holds(server, "Mac PC");
    assert.equal((await call(mac, "POST", `/group/machines/${pcAtMac}/block`, { on: false })).status, 200);
    await pc.app.groupKeeper.run();
    await until(async () => (await asAgents(pc, mac, "/remote/me"))?.status === 200, "let in again");

    assert.equal((await call(mac, "POST", "/group/leave", {})).status, 200);
    await holds(mac, "");
    await holds(pc, "Server");
    assert.equal(agentsAt(pc, mac), undefined);
  } finally {
    await Promise.all([pc, mac, server].map((m) => m.stop()));
  }
});

// (fails before: yes — every machine added was let have agents at work on the others, a phone, which has none, too)
test("a phone joins with one key for both and no address: it opens each machine with no code, no agents of it work on any, and removed it is let in nowhere", async () => {
  const [pc, mac] = await start("PC", "Mac");
  try {
    await add(pc, mac);
    await holds(mac, "PC");
    const pair = makeKey();
    const id = randomUUID();
    const json = { "content-type": "application/json", "x-filament-ui": "1" };
    /** @param {Machine} m @param {string} path @param {any} body @param {string} [token] */
    const post = async (m, path, body, token) => {
      const r = await pinnedFetch(m.lan.fingerprint)(`${m.far}/api${path}`, { method: "POST", headers: { ...json, ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
      return { status: r.status, body: await r.json() };
    };
    const { code } = (await call(pc, "POST", "/remote/pair", { scope: "full" })).body;
    const { token } = (await post(pc, "/remote/claim", { code, name: "Phone", machine: id })).body;
    const me = await (await pinnedFetch(pc.lan.fingerprint)(`${pc.far}/api/remote/me`, { headers: { authorization: `Bearer ${token}` } })).json();
    assert.ok(me.desk.includes("group-phone"), "it hears first that a phone may join here");
    const card = sayCard({ id, name: "Phone", kind: "phone", seq: 1, ways: [] }, pair);
    const joined = await post(pc, "/group/join", { who: { key: pair.public, person: pair.public, bind: bindOf(pair, pair), card }, as: "own" }, token);
    assert.equal(joined.status, 200, JSON.stringify(joined.body));
    await Promise.all([holds(pc, "Mac Phone"), holds(mac, "PC Phone")]);
    for (const m of [pc, mac]) assert.deepEqual((await list(m)).filter((/** @type {any} */ x) => x.name === "Phone").map((/** @type {any} */ x) => [x.kind, x.role, x.works, x.ways]), [["phone", "own", false, []]]);
    // What enters is the phone, by the one key it has.
    const group = /** @type {any} */ ({ key: () => pair.public, machineKey: () => pair, personKey: () => pair });
    const enter = (/** @type {Machine} */ m, /** @type {"machine" | "window"} */ as, body = {}) => enterAt(m.far, m.app.group.key(), { group, as, body, fetchImpl: pinnedFetch(m.lan.fingerprint) });
    assert.equal((await enter(mac, "machine", { agents: true })).agents, "", "no agents' device is made for it");
    const window = await enter(mac, "window");
    const there = await post(mac, "/remote/claim", { code: window.code, name: "Phone", machine: id });
    assert.equal(there.body.device?.scope, "full", JSON.stringify(there.body));
    const at = (await list(pc)).find((/** @type {any} */ x) => x.name === "Phone").mark;
    assert.equal((await call(pc, "DELETE", `/group/machines/${at}`, { lost: true })).status, 200);
    await Promise.all([holds(pc, "Mac"), holds(mac, "PC")]);
    const no = await enter(mac, "window").then(() => null, (e) => e);
    assert.equal(no?.body?.removed, true);
    const gone = await pinnedFetch(mac.lan.fingerprint)(`${mac.far}/api/remote/me`, { headers: { authorization: `Bearer ${there.body.token}` } });
    assert.deepEqual([gone.status, (await gone.json()).pair], [403, "/ui/pair.html"], "and its window there ended: whoever asks with it is asked to pair");
  } finally {
    await Promise.all([pc.stop(), mac.stop()]);
  }
});

test("the door: a stranger, a proof given to another machine, one said twice, one past its minute, and plain http open nothing", async () => {
  const [pc, mac] = await start("PC", "Mac");
  try {
    await add(pc, mac);
    await holds(mac, "PC");
    const ask = pinnedFetch(pc.lan.fingerprint);
    /** @param {string} path @param {any} body */
    const post = async (path, body) => {
      const r = await ask(`${pc.far}/api/group/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: r.status, body: await r.json() };
    };
    for (const bad of [{}, { key: "x", once: once() }, { key: makeKey().public }, { key: pc.app.group.key(), once: once() }]) assert.equal((await post("hello", bad)).status, 400);
    // A stranger is told it is one, and nothing of who is the person's.
    const { createGroup } = await import("../src/services/group/index.js");
    const stranger = createGroup({ machine: () => ({ id: "stranger", name: "Stranger" }) });
    const no = await enterAt(pc.far, pc.app.group.key(), { group: stranger, fetchImpl: ask }).then(() => null, (e) => e);
    assert.deepEqual([no.at, no.body], ["no", { error: "that machine is none of yours here", unknown: true }]);
    // The Mac's proof for the PC, kept by one that stood between, is good once and there alone.
    /** @type {any[]} */
    const sent = [];
    const tap = /** @type {typeof fetch} */ (async (url, init) => {
      if (String(url).endsWith("/enter")) sent.push(JSON.parse(String(init?.body)));
      return ask(url, init);
    });
    await enterAt(pc.far, pc.app.group.key(), { group: mac.app.group, fetchImpl: tap });
    assert.equal((await post("enter", sent[0])).status, 403, "said twice");
    // A machine that passes the PC's hello on for its own: the Mac signs for the machine it means.
    const between = createGroup({ machine: () => ({ id: "between", name: "Between" }) });
    await assert.rejects(enterAt(pc.far, between.key(), { group: mac.app.group, fetchImpl: ask }), /another machine answers there now/);
    const h = (await post("hello", { key: mac.app.group.key(), once: once() })).body;
    const proof = { ...sent[0], once: h.once };
    assert.equal((await post("enter", proof)).status, 403, "a signature for another hello");
    const sign = (/** @type {any} */ e, /** @type {string} */ to, by = mac.app.group.machineKey()) => signText(by.private, `filament-group 1 enter\n${JSON.stringify([to, e.key, e.person, e.once, e.as])}`);
    assert.equal((await post("enter", { ...proof, sig: sign(proof, between.key()) })).status, 403, "signed for another machine");
    // A window takes both keys: the machine's alone any program there could sign with, the person's alone is no machine.
    const person = /** @type {import("../src/services/group/keys.js").KeyPair} */ (mac.app.group.personKey());
    const window = { ...proof, as: "window", person: person.public };
    const [byMachine, byPerson] = [sign(window, pc.app.group.key()), sign(window, pc.app.group.key(), person)];
    for (const sigs of [{ sig: byMachine }, { sig: byMachine, personSig: byMachine }, { sig: byPerson, personSig: byPerson }]) assert.equal((await post("enter", { ...window, ...sigs })).status, 403);
    assert.equal((await post("enter", { ...window, sig: byMachine, personSig: byPerson })).status, 200);
    // What a caller no one knows may say is bounded.
    assert.equal((await post("enter", { ...proof, statements: ["x".repeat(ANSWER_MOST)] })).status, 413);
    // The rows a person's press opens are no device's of theirs that reads, nor its agents'.
    for (const [method, path] of [["GET", "/group"], ["POST", "/group/join"], ["POST", "/group/leave"]]) assert.equal((await pinnedFetch(pc.lan.fingerprint)(`${pc.far}/api${path}`, { method, headers: { authorization: `Bearer ${agentsAt(mac, pc)?.token}`, "content-type": "application/json", "x-filament-ui": "1" }, ...(method === "POST" ? { body: "{}" } : {}) })).status, 403, path);
  } finally {
    await Promise.all([pc, mac].map((m) => m.stop()));
  }
});

test("machines paired before stand as they were: the device kept is known by its token, and one that only says another's id gets neither its token nor its place", async () => {
  const [pc, mac, work] = await start("PC", "Mac", "Work");
  try {
    // The Mac was paired by its app before: its agents' device minted there, its rights as the person set them.
    const paired = await pairMachines(pc, mac);
    const { createMachines } = await import("../src/services/machines/index.js");
    const kept = async (/** @type {typeof paired} */ { ask: by, remote: at }, /** @type {Machine} */ there) => {
      const minted = await (await by("/api/remote/agent-device", { method: "POST", headers: { "content-type": "application/json", "x-filament-ui": "1" }, body: "{}" })).json();
      createMachines({ dataDir: pc.dataDir }).keep({ url: at.url, fingerprint: at.fingerprint, machine: at.machine, device: minted.device, token: minted.token });
      await call(there, "PATCH", `/remote/devices/${minted.device.id}`, { grants: { agents: true, models: true } });
      return minted;
    };
    const minted = await kept(paired, mac);
    await add(pc, mac, "own", paired);
    await until(() => agentsAt(mac, pc), "the Mac's agents at the PC");
    await pc.app.groupKeeper.run();
    assert.equal(agentsAt(pc, mac)?.token, minted.token, "the same device");
    assert.equal((await (await asAgents(pc, mac, "/remote/me"))?.json()).device.grants.models, true);
    assert.equal(ownAgents(createDevices({ dataDir: mac.dataDir }), minted.device.id, (mark) => mac.app.group.member(mark)), true, "the Mac knows it as the PC's now, so its agents there are the person's own");

    // The work computer is paired, and none of the group. A machine added on the Mac says its id.
    const theirs = await kept(await pairMachines(pc, work), work);
    const [liar] = await start({ name: "Liar", id: work.machine.id });
    try {
      await add(mac, liar);
      await holds(pc, "Liar Mac");
      await pc.app.groupKeeper.run();
      const row = agentsAt(pc, work);
      assert.deepEqual([row?.token, row?.url], [theirs.token, work.far], "the work computer's device stays its own, at its own address");
      assert.equal((await asAgents(pc, work, "/remote/me"))?.status, 200);
      assert.equal(ownAgents(createDevices({ dataDir: work.dataDir }), theirs.device.id, (mark) => work.app.group.member(mark)), false, "and the work computer takes the PC's agents for nobody of its own");
      assert.match((await list(pc)).find((/** @type {any} */ x) => x.name === "Liar").last.words, /goes by the id of Work/);
    } finally {
      await liar.stop();
    }
  } finally {
    await Promise.all([pc, mac, work].map((m) => m.stop()));
  }
});

test("what a window or a word of one of your machines may not do: bring in another, be told where the others are, outlive its machine", async () => {
  const [pc, mac, server] = await start("PC", "Mac", "Server");
  try {
    await add(pc, mac);
    await holds(mac, "PC");
    const group = mac.app.group;
    const at = pinnedFetch(pc.lan.fingerprint);
    const open = async () => (await enterAt(pc.far, pc.app.group.key(), { group, as: "window", fetchImpl: at })).code;
    /** @param {string} code */
    const claim = (code) => at(`${pc.far}/api/remote/claim`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name: "Mac's window" }) });
    /** @param {string} token @param {string} path @param {any} body */
    const as = async (token, path, body) => {
      const r = await at(`${pc.far}/api${path}`, { method: "POST", headers: { "content-type": "application/json", "x-filament-ui": "1", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
      return { status: r.status, body: await r.json() };
    };
    const { token, device } = await (await claim(await open())).json();
    // The Mac's window on the PC adds the Mac there, and no machine but it.
    server.app.group.filePerson();
    const other = await as(token, "/group/join", { who: server.app.group.introduction(), as: "own" });
    assert.deepEqual([other.status, /only that one is added in it/.test(other.body.error)], [403, true]);
    assert.equal((await as(token, "/group/join", { who: group.introduction(), as: "own" })).status, 200);
    assert.deepEqual((await list(pc)).map((/** @type {any} */ m) => m.name), ["Mac"]);
    // Nor does one the Mac paired by a code before.
    const older = await pairMachines(mac, pc);
    const joins = async (/** @type {any} */ who) => (await older.ask("/api/group/join", { method: "POST", headers: { "content-type": "application/json", "x-filament-ui": "1" }, body: JSON.stringify({ who, as: "own" }) })).status;
    assert.deepEqual([await joins(server.app.group.introduction()), await joins(group.introduction())], [403, 200]);
    assert.deepEqual((await list(pc)).map((/** @type {any} */ m) => m.name), ["Mac"]);
    // An introduction to a machine that names itself badly is none: it would say where this one is.
    for (const to of ["x", "", null, 5]) assert.equal((await call(pc, "POST", "/group/introduction", { to })).status, 400);
    // That window revoked, the Mac is let in still; its agents revoked, it is shut out here, and the code it holds unclaimed with it.
    assert.equal((await call(pc, "DELETE", `/remote/devices/${device.id}`)).status, 200);
    assert.equal((await list(pc))[0].blocked, false);
    const code = await open();
    const agents = await until(async () => (await call(pc, "GET", "/remote/devices")).body.devices.find((/** @type {any} */ d) => d.scope === "agent" && d.revokedAt == null), "the Mac's agents at the PC");
    assert.equal((await call(pc, "DELETE", `/remote/devices/${agents.id}`)).status, 200);
    assert.equal((await list(pc))[0].blocked, true);
    assert.equal((await claim(code)).status, 403);
    assert.equal((await call(pc, "POST", `/group/machines/${markOf(group.key())}/block`, { on: false })).status, 200);
    const last = await open();
    assert.equal((await call(pc, "DELETE", `/group/machines/${markOf(group.key())}`, {})).status, 200);
    assert.equal((await claim(last)).status, 403, "with no device of it left to end, its code ends all the same");
  } finally {
    await Promise.all([pc, mac, server].map((m) => m.stop()));
  }
});

test("a machine whose list was lost is added again in its app's window, in the place of the one it was; one that asks for another's proof gets none that is good", async () => {
  const [pc, mac, work] = await start("PC", "Mac", "Work");
  try {
    await add(pc, mac);
    await holds(mac, "PC");
    // The Mac's app pairs its window on the PC, and says which machine it is of. The Mac then loses its list.
    const pairing = await pairMachines(mac, pc);
    mac.app.group.leave();
    const window = pc.app.group.members().map((/** @type {any} */ m) => m.mark);
    assert.equal(window.length, 1);
    // A window paired long ago puts no machine in another's place: it may be a stolen one's.
    const [{ now }, later] = [Date, Date.now() + 11 * 60_000];
    Date.now = () => later;
    try {
      mac.app.group.filePerson();
      const no = await pairing.ask("/api/group/join", { method: "POST", headers: { "content-type": "application/json", "x-filament-ui": "1" }, body: JSON.stringify({ who: mac.app.group.introduction(), as: "own" }) });
      assert.deepEqual([no.status, /pair with it by a new code/.test((await no.json()).error)], [409, true]);
    } finally {
      Date.now = now;
    }
    assert.ok((await call(pc, "GET", "/remote/devices")).body.devices.some((/** @type {any} */ d) => d.machine === mac.machine.id && d.scope === "full" && !d.member));
    await add(mac, pc, "own", pairing);
    await holds(pc, "Mac");
    assert.notEqual((await list(pc))[0].mark, window[0]);
    assert.ok((await call(pc, "GET", "/group")).body.gone.includes(window[0]));

    // The work computer's agents have a device on the PC. The Mac says the work computer's id and asks for the proof.
    const there = await pairMachines(work, pc);
    const minted = await (await there.ask("/api/remote/agent-device", { method: "POST", headers: { "content-type": "application/json", "x-filament-ui": "1" }, body: "{}" })).json();
    const { createMachines } = await import("../src/services/machines/index.js");
    const store = createMachines({ dataDir: work.dataDir });
    const row = store.keep({ url: pc.far, fingerprint: pc.lan.fingerprint, machine: { id: pc.machine.id, name: "PC" }, device: minted.device, token: minted.token });
    const { sayCard } = await import("../src/services/group/statements.js");
    const lies = sayCard({ id: work.machine.id, name: "Mac", kind: "server", seq: 900, ways: [] }, mac.app.group.machineKey());
    assert.equal(pc.app.group.hear({ cards: [lies] }), false, "a machine's id is the first its key said");
    const [asked, me, pcs] = [once(), markOf(mac.app.group.key()), markOf(pc.app.group.key())];
    const got = await enterAt(pc.far, pc.app.group.key(), { group: mac.app.group, body: { cards: [lies], device: minted.device.id, deviceOnce: asked }, fetchImpl: pinnedFetch(pc.lan.fingerprint) });
    const works = markOf(work.app.group.key());
    for (const text of [deviceText(asked, works, pcs), deviceText(asked, works, me), asked]) assert.equal(store.provedBy(row, text, got.proof), false);
  } finally {
    await Promise.all([pc, mac, work].map((m) => m.stop()));
  }
});

/** A phone paired with `m` by a code: what it asks there, and its token. @param {Machine} m @param {string} code @param {string} [scope] */
async function phoneAt(m, code, scope = "full") {
  const fetchAt = pinnedFetch(m.lan.fingerprint);
  const r = await fetchAt(`${m.far}/api/remote/claim`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: code || (await call(m, "POST", "/remote/pair", { scope })).body.code, name: "Phone" }) });
  const { device, token, error } = await r.json();
  assert.equal(r.status, 200, error);
  return {
    device,
    /** @param {string} method @param {string} path @param {any} [body] */
    ask: async (method, path, body) => {
      const got = await fetchAt(`${m.far}/api${path}`, { method, headers: { authorization: `Bearer ${token}`, "x-filament-ui": "1", ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: got.status, body: await got.json().catch(() => null) };
    },
  };
}

test("a phone just paired with one is let in at the others on its person's yes, and let go of on one it is out on all", async () => {
  const [pc, mac, laptop] = await start("PC", "Mac", "Laptop");
  try {
    await add(pc, mac);
    await add(pc, laptop);
    await Promise.all([holds(mac, "Laptop PC"), holds(laptop, "Mac PC")]);
    const atMac = await phoneAt(mac, "");
    const others = (await atMac.ask("GET", "/group")).body.machines;
    assert.deepEqual(others.map((/** @type {any} */ m) => m.name), ["Laptop", "PC"]);
    const [laptopMark, pcMark] = others.map((/** @type {any} */ m) => m.mark);
    const got = await atMac.ask("POST", `/group/machines/${pcMark}/phone`, {});
    assert.equal(got.status, 200, JSON.stringify(got.body));
    assert.deepEqual([got.body.name, got.body.id, got.body.ways], ["PC", pc.machine.id, [{ url: pc.far, fingerprint: pc.lan.fingerprint }]]);
    const atPc = await phoneAt(pc, got.body.code);
    assert.equal((await atPc.ask("GET", "/remote/devices")).status, 200);
    // One phone on both, which comes in from anywhere at each; its agents and its machine are none.
    const kept = (/** @type {Machine} */ m, /** @type {any} */ p) => m.app.devices.get(p.device.id);
    assert.ok(kept(mac, atMac)?.phone);
    assert.equal(kept(pc, atPc)?.phone, kept(mac, atMac)?.phone);
    assert.deepEqual([pc.app.devices.phones().map((p) => p.id), pc.app.devices.ownerOf(atPc.device.id)], [[atPc.device.id], atPc.device.id]);

    // Let in so, it lets itself in nowhere further, and adds no machine; nor does a phone that looks, an older pairing, or a browser here.
    assert.equal((await atPc.ask("POST", `/group/machines/${await mark(pc, laptop)}/phone`, {})).status, 403);
    assert.equal((await atPc.ask("POST", "/group/join", { as: "own", who: mac.app.group.introduction() })).status, 403);
    assert.equal((await (await phoneAt(mac, "", "view")).ask("POST", `/group/machines/${pcMark}/phone`, {})).status, 403);
    assert.equal((await call(mac, "POST", `/group/machines/${pcMark}/phone`, {})).status, 403);
    const now = Date.now;
    Date.now = () => now() + 11 * 60_000;
    try {
      assert.deepEqual((({ status, body }) => [status, body.late])(await atMac.ask("POST", `/group/machines/${laptopMark}/phone`, {})), [403, true]);
    } finally {
      Date.now = now;
    }

    // A code got and not used yet ends with it. It signs itself out on the PC alone; let go of on the Mac, it is out on the laptop.
    const atLaptop = await phoneAt(laptop, (await atMac.ask("POST", `/group/machines/${laptopMark}/phone`, {})).body.code);
    assert.equal((await atPc.ask("POST", "/remote/sign-out", {})).status, 200);
    assert.deepEqual([(await atMac.ask("GET", "/group")).status, (await atLaptop.ask("GET", "/group")).status], [200, 200]);
    const unused = (await atMac.ask("POST", `/group/machines/${pcMark}/phone`, {})).body.code;
    assert.equal((await call(mac, "DELETE", `/remote/devices/${atMac.device.id}`)).status, 200);
    await until(async () => (await atLaptop.ask("GET", "/group")).status === 403, "the laptop let it go too");
    await until(() => pc.app.devices.phoneEnded(String(kept(mac, atMac)?.phone)), "the PC heard of it");
    await assert.rejects(phoneAt(pc, unused));
  } finally {
    await Promise.all([pc, mac, laptop].map((m) => m.stop()));
  }
});
