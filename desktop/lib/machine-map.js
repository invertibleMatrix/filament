// @ts-check
// An owner-requested snapshot, using the same paired device check as Settings. The desk's watch
// supplies recent counts. Reading the map never starts a watch or asks a provider to refresh.
import { machineMap } from "../../src/services/machines/map.js";
import { RANKS, rankOf } from "./machines.js";
import { createReach } from "./reach.js";

/**
 * @typedef {import("./machines.js").Machine} Machine
 * @typedef {import("../../src/services/machines/map.js").Check} Check
 * @typedef {{ at: number, needs: number, works: number } | null} Activity
 */
/** @param {number} rank */
const via = (rank) => Object.keys(RANKS).find((k) => RANKS[/** @type {keyof typeof RANKS} */ (k)] === rank);

/**
 * @param {Parameters<typeof createReach>[0] & { machines: () => Machine[], store: Pick<import("../../src/services/machines/index.js").Machines, "list">,
 *   local: (path: string) => Promise<any>, activity: (machine?: Machine) => Activity, revision?: (id: string) => number | null, now?: () => number }} o
 */
export function createMachineMap({ machines, store, local, activity, revision = () => 0, now = Date.now, ...io }) {
  const reach = createReach(io);
  /** @param {Machine} m @param {string | undefined} agentId @returns {Promise<Check>} */
  async function check(m, agentId) {
    const started = now();
    const r = await reach(m);
    const at = now();
    const connectMs = at - started;
    if ("words" in r) {
      if (r.viewRank !== undefined) return { state: "online", access: "view", at, connectMs, via: via(r.viewRank) };
      return { state: r.update ? "update" : r.refused ? "refused" : r.away === "quiet" ? "offline" : "unknown", at };
    }
    if (r.me.machine?.id && String(r.me.machine.id).toLowerCase() !== m.id) return { state: "unknown", at };
    /** @param {string} path */
    const get = (path) => r.send(path).catch(() => null);
    const [caps, models, devices] = await Promise.all([get("/machine/caps"), get("/models"), agentId ? get("/remote/devices") : null]);
    if ([caps, models, devices].some((x) => x?.status === 401 || x?.status === 403)) return { state: "refused", at: now() };
    const list = devices?.status === 200 ? devices.json?.devices : null;
    const agent = !agentId ? null : Array.isArray(list) ? list.find((/** @type {any} */ d) => d?.id === agentId && d.scope === "agent") ?? null : undefined;
    return { state: "online", access: "full", at, connectMs, via: via(rankOf(r.route)), agent,
      caps: caps?.status === 200 ? caps.json : null, models: models?.status === 200 ? models.json : null };
  }

  return async function snapshot() {
    const saved = machines();
    const versions = new Map(saved.map((m) => [m.id, revision(m.id)]));
    const before = saved.filter((m) => !m.local && !m.off && versions.get(m.id) != null);
    const agents = () => new Map(store.list().filter((r) => r.device.scope === "agent").map((r) => [r.machine.id.toLowerCase(), r.device.id]));
    const ids = agents();
    /** @param {string} path */
    const get = (path) => local(path).catch(() => null);
    const [me, devices, caps, models, results] = await Promise.all([
      get("/remote/me"), get("/remote/devices"), get("/machine/caps"), get("/models"),
      Promise.all(before.map((m) => check(m, ids.get(m.id)).catch(() => null))),
    ]);
    // A remove, re-pair, disconnect or change of device during a slow read wins over its reply.
    const current = machines();
    const after = agents();
    /** @type {Map<string, Check>} */
    const checks = new Map();
    for (const m of current) {
      const i = before.findIndex((x) => x.id === m.id && x.addedAt === m.addedAt && x.partition === m.partition);
      const result = results[i];
      if (result && !m.off && versions.get(m.id) === revision(m.id) && ids.get(m.id) === after.get(m.id)) checks.set(m.id, { ...result, activity: activity(m) });
    }
    return machineMap({ here: { id: me?.machine?.id, name: me?.machine?.name, activity: activity(), caps, models },
      machines: current, devices: devices?.devices, checks, now: now() });
  };
}
