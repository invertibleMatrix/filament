// @ts-check
// `filament machines --load`: how loaded this machine and each machine this command line reaches is now, to choose where
// work goes — how busy its CPUs are, the memory a program can still take, the room on each of its disks —, as each one's
// own Filament says it (GET /machine/load), in the words of the machines menu (services/machines/gauges.js).
import { diskWords, gaugesOf, readLoad } from "../services/machines/gauges.js";
import { connect } from "./client.js";
import { connectRemote, readRemotes } from "./remotes.js";

/** One machine, its load or why there is none. @typedef {{ name: string, machine: string | null, load: import("../services/machines/gauges.js").Load | null, words: string }} Said */

/** @param {string} name @param {string | null} machine  its id; null: this one @param {() => Promise<any>} client @returns {Promise<Said>} */
async function askLoad(name, machine, client) {
  try {
    const load = readLoad(await (await client()).get("/machine/load"));
    return { name, machine, load, words: load ? "" : "its answer does not read" };
  } catch (/** @type {any} */ e) {
    // An older Filament has no such answer, and says so as it lets a device that may not do all there do what it may.
    return { name, machine, load: null, words: e?.status === 404 || e?.status === 403 ? "update Filament there to see its load" : String(e?.message || e) };
  }
}

/** @param {Said} x */
function saidLines({ name, load, words }) {
  if (!load) return [`${name}: ${words}`];
  const said = new Map(gaugesOf(load).map((g) => [g.id, g.title]));
  return [`${name}${load.system ? ` (${load.system})` : ""}: ${said.get("cpu") ?? "how busy it is, unsaid"}`, ...(said.has("memory") ? [`  ${said.get("memory")}`] : []), ...load.disks.map((d) => `  Disk ${diskWords(d)}`)];
}

/**
 * Each asked at once; a machine kept twice — for the person's device and the agents' — asked once.
 * @param {{ dataDir: string, signal?: AbortSignal }} r @returns {Promise<{ lines: string[], json: Said[] }>}
 */
export async function machineLoads({ dataDir, signal }) {
  const kept = readRemotes(dataDir);
  /** @param {string} id */
  const ofMachine = (id) => kept.filter((x) => x.machine.id === id);
  const rows = kept.filter((x) => x === (ofMachine(x.machine.id).find((y) => y.device.scope !== "agent") ?? ofMachine(x.machine.id)[0]));
  const all = await Promise.all([
    askLoad("This machine", null, () => connect(dataDir, { signal })),
    ...rows.map((x) => askLoad(x.name, x.machine.id, () => connectRemote(dataDir, x.machine.id, { signal, agents: x.device.scope === "agent" }))),
  ]);
  return { lines: all.flatMap(saidLines), json: all };
}
