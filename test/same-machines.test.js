// @ts-check
// Three Filaments, two of them the person's own and one a server they rent: a setting, a saved agent and a skill of one
// are the other's by themselves, over the way the person's machines enter one another; the server is told nothing; what
// stood differently waits for a pick, over the routes Settings and the command line use.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pairMachines, startMachine } from "./helpers/two-machines.js";
import { until } from "./helpers/wait.js";
import { pinnedFetch } from "../src/services/machines/pinned.js";
import { enterAt } from "../src/services/group/entry.js";

/** @typedef {Awaited<ReturnType<typeof startMachine>>} Machine */
/** @param {string} name */
async function start(name) {
  const at = { ways: /** @type {any[]} */ ([]) };
  const m = await startMachine({ name, overrides: { groupWays: () => at.ways, groupMs: 60_000, memorySyncMs: 50 } });
  at.ways = [{ url: m.far, fingerprint: m.lan.fingerprint }];
  m.app.groupKeeper.look();
  return m;
}
/** @param {Machine} m @param {string} method @param {string} path @param {any} [body] */
const call = async (m, method, path, body) => {
  const r = await m.api(`/api${path}`, { method, ...(body === undefined ? {} : { body }) });
  const said = await r.json();
  assert.ok(r.ok, JSON.stringify(said));
  return said;
};
/** @param {Machine} a @param {Machine} b @param {"own" | "rented"} [role] */
async function add(a, b, role = "own") {
  const pairing = await pairMachines(a, b);
  const there = await (await pairing.ask("/api/group")).json();
  const who = await call(a, "POST", "/group/introduction", role === "rented" ? { to: there.mark } : {});
  const joined = await (await pairing.ask("/api/group/join", { method: "POST", headers: { "content-type": "application/json", "x-filament-ui": "1" }, body: JSON.stringify({ who, as: role }) })).json();
  await call(a, "POST", "/group/machines", { who: joined.who, role });
}
/** @param {Machine} m */
const idle = (m) => m.app.config.sessions.idleWakeMinutes;

test("settings, agents and skills of one are the other's; what differed is picked; a rented server gets none", async () => {
  const [pc, mac, server] = await Promise.all(["PC", "Mac", "Server"].map(start));
  try {
    await call(pc, "PATCH", "/config/fields", { set: { "sessions.idleWakeMinutes": 9, "experimental.nameChats": true } });
    await call(mac, "PATCH", "/config/fields", { set: { "sessions.idleWakeMinutes": 30 } });
    await call(pc, "POST", "/agents", { tag: "scout", name: "Scout", goodFor: "finding things", thinks: "Look first." });
    await call(mac, "POST", "/skills", { make: "sharp", description: "cuts" });
    assert.equal((await call(pc, "GET", "/group")).settings.differs, 0);
    await add(pc, mac);
    await add(pc, server, "rented");
    const agents = async (/** @type {Machine} */ m) => (await call(m, "GET", "/agents")).saved.map((/** @type {any} */ c) => c.tag);
    const skills = async (/** @type {Machine} */ m) => (await call(m, "GET", "/skills")).skills.map((/** @type {any} */ s) => s.name);
    await until(async () => (await agents(mac)).includes("scout") && (await skills(pc)).includes("sharp") && mac.app.config.experimental.nameChats === true, "each has what the other had");
    await until(async () => (await call(pc, "GET", "/group")).machines.find((/** @type {any} */ m) => m.name === "Mac").settings.same === true, "and says so");
    assert.deepEqual([idle(pc), idle(mac)], [9, 30], "what differed is written over on neither");
    const { differs } = await call(mac, "GET", "/group/differs");
    assert.deepEqual(differs.map((/** @type {any} */ d) => [d.key, d.here, d.there[0].machine, d.there[0].words]), [["set:sessions.idleWakeMinutes", "30", "PC", "9"]]);
    const did = await call(mac, "POST", "/group/differs", { keys: [differs[0].key], from: differs[0].there[0].mark });
    assert.deepEqual([did.used, did.not, did.differs, idle(mac)], [1, [], [], 9]);

    // Changed on one since, it is so on the other with no word of anyone's; a deletion too.
    await call(mac, "PATCH", "/config/fields", { set: { "sessions.idleWakeMinutes": 12 } });
    await until(() => idle(pc) === 12, "the PC hears the change");
    await call(pc, "DELETE", "/agents/scout");
    await until(async () => !(await agents(mac)).includes("scout"), "and the Mac the deletion");

    // The rented server is told nothing, though it asks as one of the person's own would.
    assert.deepEqual([await agents(server).then((x) => x.includes("scout")), server.app.config.experimental.nameChats], [false, false]);
    const asked = await enterAt(pc.far, pc.app.group.key(), { group: server.app.group, body: { asks: "same", q: { list: true } }, fetchImpl: pinnedFetch(pc.lan.fingerprint) });
    assert.deepEqual(asked.says, { off: true, why: "nothing is shared with a server you rent" });
    assert.ok(!("same" in asked), "nor is it told where they stand");
    assert.equal((await call(server, "GET", "/group")).settings, undefined);
    const bad = await pc.api("/api/group/differs", { method: "POST", body: { keys: ["set:sessions.idleWakeMinutes"], from: "nobody" } });
    assert.equal(bad.status, 404);
  } finally {
    await Promise.all([pc, mac, server].map((m) => m.stop()));
  }
});
