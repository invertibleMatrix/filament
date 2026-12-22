// @ts-check
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMachineMap } from "../desktop/lib/machine-map.js";
import { createMachineAgents } from "../desktop/lib/machine-agents.js";
import { createFleet, createWatch } from "../desktop/lib/watch.js";
import { startTwoMachines } from "./helpers/two-machines.js";
import { createMachines } from "../src/services/machines/index.js";
import { machineMap, machineSummary } from "../src/services/machines/map.js";

const one = "01010101-1111-1111-1111-111111111111";
const two = "02020202-2222-2222-2222-222222222222";
const now = 120000;
const here = { name: "Studio" };
const desk = { id: one, name: "Lab", routes: [{ url: "private" }], partition: "private" };
const app = { machine: two, name: "Filament app on Lab", id: "private", scope: "full", lastSeenAt: 1000, lastSeenFrom: "private" };
const agent = { id: "other", scope: "agent", of: app.id, grants: { agents: true, full: true, arbitrary: "private" } };

test("a route, a name and a last contact confer no authority on another link", () => {
  const devices = [app, agent, { ...app, machine: undefined }, { ...app, machine: one, scope: "view", id: "viewer" }];
  const map = machineMap({ here, machines: [desk, desk], devices, now });
  assert.equal(map.nodes.length, 2);
  const [a, b] = map.nodes;
  assert.equal(a.id, one);
  assert.equal(a.outgoing?.state, "unknown");
  assert.equal(a.outgoing?.grants, null);
  assert.deepEqual(a.incoming, [{ access: "view", lastSeenAt: 1000, grants: [] }]);
  assert.equal(b.id, two);
  assert.equal(b.outgoing, null);
  assert.deepEqual(b.incoming, [{ access: "full", lastSeenAt: 1000, grants: ["agents", "copies", "unasked", "codingAgents", "full"] }]);
  assert.doesNotMatch(JSON.stringify(map), /private/);
});

test("an expired app loses its access, but its independently active agent remains visible", () => {
  const expired = { ...app, expiresAt: now };
  const map = machineMap({ here, devices: [expired, agent], now });
  assert.equal(map.nodes[0]?.incoming[0].access, "expired");
  assert.ok(map.nodes[0].incoming[0].grants.includes("agents"));
  assert.deepEqual(machineMap({ here, devices: [expired, { ...agent, revokedAt: 1 }], now }).nodes, []);
});

test("stale or revoked devices, browsers and unidentifiable older apps stay off the map", () => {
  const devices = [{ ...app, expiresAt: now, id: "expired-alone" }, { ...app, revokedAt: 1 }, { ...app, machine: null }, { ...app, machine: "local" }, agent];
  assert.deepEqual(machineMap({ here, devices, now }).nodes, []);
  assert.equal(machineMap({ here, devices: null, now }).incomingKnown, false);
  const map = machineMap({ here, devices: [app, { ...agent, revokedAt: now }], machines: [{ ...desk, off: true }], now });
  assert.deepEqual(map.nodes[1].incoming[0].grants, []);
  assert.equal(map.nodes[0].outgoing?.state, "disconnected");
});

test("a snapshot discloses measured numbers, the system and the coding agents by name, no models, hardware, accounts or work", () => {
  const activity = { at: now - 3000, works: 2, needs: 0, paths: ["private"] };
  const caps = { cpu: { count: 8, busyPercent: 101, load1: 0.5, model: "private" }, memory: { freeBytes: 10, totalBytes: 100 }, gpus: [{ name: "private" }], platform: "darwin", codingAgents: ["Claude Code", "", 7, "Codex"] };
  const models = { models: [{ id: "private", answers: true }, { id: "b", answers: false }, { id: "c" }] };
  const summary = machineSummary({ activity, caps, models }, now);
  assert.deepEqual(summary.activity, { at: now - 3000, works: 2, needs: 0 });
  assert.deepEqual(summary.resources, { cpus: 8, busyPercent: null, load1: 0.5, freeBytes: 10, totalBytes: 100, gpus: 1 });
  assert.equal(summary.models, 1);
  assert.equal(summary.system, "darwin");
  assert.deepEqual(summary.agents, ["Claude Code", "Codex"]);
  assert.equal(machineSummary({ caps: { platform: "private" } }, now).system, null);
  assert.doesNotMatch(JSON.stringify(summary), /private/);
  for (const at of [now - 31000, now + 1]) assert.equal(machineSummary({ activity: { ...activity, at } }, now).activity, null);
  assert.deepEqual(machineSummary({ caps: {}, models: { models: [{ id: "legacy" }] } }, now), { system: null, agents: null, activity: null, resources: null, models: null });
});

const machine = { ...desk, addedAt: 1, routes: [{ kind: "url", url: "https://private.invalid" }, { kind: "lan", url: "https://192.168.1.20", fingerprint: "private" }] };

test("the closed map adds no requests to the watch, and counts come from the last successful look", async () => {
  /** @type {string[]} */
  const calls = [];
  const watch = createWatch({ now: () => now, call: async (path) => {
    calls.push(path);
    return { runs: [], sessions: [] };
  } });
  const map = createMachineMap({
    local: async (path) => { calls.push(path); return null; },
    store: { list: () => [] }, activity: watch.activity, machines: () => [], cookieOf: async () => "", now: () => now,
  });
  assert.equal(watch.activity(), null);
  await watch.look();
  const baseline = calls.length;
  for (let n = 0; n < 100; n++) assert.deepEqual(watch.activity(), { at: now, works: 0, needs: 0 });
  assert.equal(calls.length, baseline);
  assert.ok(!calls.includes("/machine/caps") && !calls.includes("/models"));
  assert.deepEqual((await map()).here.activity, watch.activity());
  assert.equal(calls.length, baseline + 4);
  const main = readFileSync(new URL("../desktop/main.js", import.meta.url), "utf8");
  assert.match(main, /"filament:machine-map", \(e\) => \(deskPage\(e\) \? machineMap\(\) : null\)/);
  assert.doesNotMatch(readFileSync(new URL("../desktop/machine-preload.cjs", import.meta.url), "utf8"), /machine-map/);
});

test("only the selected route category survives and each machine is checked once, even with overlapping routes", async () => {
  /** @type {string[]} */
  const got = [];
  let mode = "view";
  let off = false;
  let seen = 0;
  /** @type {number | null} */
  let revision = 0;
  const read = createMachineMap({
    revision: () => revision, now: () => now, store: { list: () => [] }, machines: () => [{ ...machine, ...(off ? { off: /** @type {const} */ (true) } : {}) }],
    local: async () => null, cookieOf: async () => "", activity: () => ({ at: now, works: 42, needs: 3 }),
    pick: async (m) => {
      seen++;
      return { route: mode === "offline" ? null : m.routes[1], name: m.name, version: null, tried: [] };
    },
    fetchOf: () => async (input) => {
      const path = new URL(String(input)).pathname;
      got.push(path);
      if (mode === "removed" && path === "/api/models") off = true;
      if (mode === "repaired" && path === "/api/models") revision = 1;
      if (mode === "refused" || (mode === "lost" && path === "/api/machine/caps")) return Response.json({ error: "private" }, { status: 403 });
      if (path === "/api/remote/me") return Response.json({ who: "device", device: { scope: mode === "view" ? "view" : "full" }, machine: { id: one } });
      if (mode === "old") return Response.json({}, { status: 404 });
      return Response.json({ models: [{ id: "private", answers: true }], cpu: { count: 1 } });
    },
  });
  assert.equal(seen, 0);
  const link = async () => {
    got.length = 0;
    const data = await read();
    assert.doesNotMatch(JSON.stringify(data), /private|192\.168|https:/);
    return data.nodes[0].outgoing;
  };
  const view = await link();
  assert.equal(seen, 1);
  assert.deepEqual(got, ["/api/remote/me"]);
  assert.deepEqual([view?.access, view?.via, view?.activity, view?.grants], ["view", "lan", null, null]);
  mode = "full";
  const full = await link();
  assert.deepEqual([full?.activity?.works, full?.resources?.cpus, full?.models, full?.grants], [42, 1, 1, []]);
  mode = "old";
  const old = await link();
  assert.deepEqual([old?.state, old?.resources, old?.models], ["online", null, null]);
  for (mode of ["offline", "refused", "lost"]) {
    const row = await link();
    assert.deepEqual([row?.state, row?.via, row?.access, row?.resources, row?.activity, row?.models], [mode === "offline" ? "offline" : "refused", null, null, null, null, null]);
  }
  mode = "repaired";
  const replaced = await link();
  assert.deepEqual([replaced?.state, replaced?.access, replaced?.models], ["unknown", null, null]);
  revision = null;
  assert.equal((await link())?.state, "unknown");
  assert.deepEqual(got, []);
  revision = 2;
  mode = "removed";
  assert.equal((await link())?.state, "disconnected");
  const picked = seen;
  assert.equal((await link())?.state, "disconnected");
  assert.equal(seen, picked);
});

test("two temporary Filaments report the current agent grant separately from the app's own access", async (t) => {
  const pair = await startTwoMachines();
  t.after(() => pair.stop());
  const { here, there } = pair;
  const peer = { ...machine, id: there.machine.id, name: there.machine.name, routes: [{ kind: "lan", url: there.far, fingerprint: there.lan.fingerprint }] };
  const io = { store: createMachines({ dataDir: here.dataDir }), machines: () => [peer], cookieOf: async () => `filament_device=${pair.remote.token}` };
  const read = createMachineMap({ ...io, local: async (path) => (await here.api(`/api${path}`)).json(), activity: () => null });
  const before = await read();
  assert.equal(before.here.name, here.machine.name);
  assert.equal(before.nodes[0].outgoing?.access, "full");
  assert.deepEqual(before.nodes[0].outgoing?.grants, []);
  const flow = createMachineAgents(io);
  assert.equal((await flow.set(peer.id, true)).on, true);
  const after = await read();
  assert.ok(after.nodes[0].outgoing?.grants?.includes("agents"));
  assert.ok(after.nodes[0].outgoing?.resources?.cpus);
  assert.doesNotMatch(JSON.stringify(after), /https?:|fingerprint|filament_device|lastSeenFrom|partition/);
  assert.equal((await flow.set(peer.id, false)).on, false);
  assert.ok(!(await read()).nodes[0].outgoing?.grants?.includes("agents"));
});

test("a new pairing waits for its own activity even when it keeps the old machine's id and partition", async () => {
  let version = 0;
  const fleet = createFleet({
    machines: () => [machine], revision: () => version, now: () => now, cookieOf: async () => "",
    pick: async (m) => ({ route: m.routes[0], name: m.name, version: null, tried: [] }),
    fetchOf: () => async () => Response.json({ runs: [], sessions: [] }),
  });
  await fleet.look();
  await fleet.look();
  assert.deepEqual(fleet.activity(machine), { at: now, needs: 0, works: 0 });
  version++;
  assert.equal(fleet.activity(machine), null);
  await fleet.look();
  assert.deepEqual(fleet.activity(machine), { at: now, needs: 0, works: 0 });
});
