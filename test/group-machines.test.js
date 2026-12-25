// @ts-check
// The person's machines as one group, between real Filaments (helpers/two-machines.js), each with its network between:
// a machine added on one is every other's though the one it was added on is off; each lets the others' agents in; a
// window is opened on any by a code its key got; one removed, or shut out, is let in nowhere, and what it held open ends.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pairMachines, startMachine } from "./helpers/two-machines.js";
import { until } from "./helpers/wait.js";
import { readRemotes } from "../src/services/machines/remotes.js";
import { pinnedFetch } from "../src/services/machines/pinned.js";
import { makeKey, once } from "../src/services/group/keys.js";
import { enterAt } from "../src/services/group/entry.js";

/** @typedef {Awaited<ReturnType<typeof startMachine>>} Machine */
/** Machines of the person's, each knowing where it answers. @param {string[]} names @returns {Promise<Machine[]>} */
const start = (...names) =>
  Promise.all(
    names.map(async (name) => {
      const at = { ways: /** @type {any[]} */ ([]) };
      const m = await startMachine({ name, overrides: { groupWays: () => at.ways, groupMs: 60_000 } });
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
    assert.deepEqual(seen.map((/** @type {any} */ m) => [m.name, m.ways]).sort(), [["Mac", 0], ["PC", 0]], "their names, not where they are");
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
    const { signText } = await import("../src/services/group/keys.js");
    const sign = (/** @type {any} */ e, /** @type {string} */ to) => signText(mac.app.group.machineKey().private, `filament-group 1 enter\n${JSON.stringify([to, e.key, e.person, e.once, e.as])}`);
    assert.equal((await post("enter", { ...proof, sig: sign(proof, between.key()) })).status, 403, "signed for another machine");
    assert.equal((await post("enter", { ...proof, as: "window", person: mac.app.group.personKey()?.public, sig: sign({ ...proof, as: "window", person: mac.app.group.personKey()?.public }, pc.app.group.key()) })).status, 403, "a window by the machine's key: what any program there could sign");
    assert.equal((await post("enter", { ...proof, sig: sign(proof, pc.app.group.key()) })).status, 200);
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

    // The work computer is paired, and none of the group. The Mac now says its id.
    const theirs = await kept(await pairMachines(pc, work), work);
    const { sayCard } = await import("../src/services/group/statements.js");
    const card = pc.app.group.members()[0].card;
    const lies = sayCard({ id: work.machine.id, name: "Mac", kind: "server", seq: (card?.seq ?? 0) + 1, ways: card?.ways ?? [] }, mac.app.group.machineKey());
    assert.ok(pc.app.group.hear({ cards: [lies] }));
    await pc.app.groupKeeper.run();
    const row = agentsAt(pc, work);
    assert.deepEqual([row?.token, row?.url], [theirs.token, work.far], "the work computer's device stays its own, at its own address");
    assert.equal((await asAgents(pc, work, "/remote/me"))?.status, 200);
  } finally {
    await Promise.all([pc, mac, work].map((m) => m.stop()));
  }
});
