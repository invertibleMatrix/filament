// @ts-check
// `filament desk …` (the owner's of 12-02: other machines' chats in this computer's left bar, on by default, a switch
// per machine, and everything new in Filament reached from the CLI too): the machines this computer's desktop app drives,
// each with whether its chats are listed in the left bar or left out, and a machine's chats listed or left out. The
// machines are the app's (its machines file, `<dataDir>/desktop/machines.json`, read alone: the file is the app's to
// write); the switch is the data folder's `ui.desk.hidden` (src/core/desk-hidden.js), moved against the configuration as
// it stands, as the left bar, Settings › Remote access and the machines menu move it.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DESK_HIDDEN, deskHiddenOf, deskMachinesOf, moveDeskHidden } from "../core/desk-hidden.js";
import { machineMap } from "../services/machines/map.js";
import { CliError, EXIT } from "./client.js";
import { need } from "./library.js";

export const DESK_USAGE = "desk [list] | desk map | desk show <machine> | desk hide <machine>";

/** @typedef {{ id: string, name: string, off: boolean }} DeskMachine */

/**
 * The other machines this computer's desktop app drives, as its machines file holds them: none where the app keeps no
 * file (it never ran here, or drives no other machine). A file that does not read is said, never taken for none.
 * @param {string} dataDir @returns {DeskMachine[]}
 */
export function appMachines(dataDir) {
  const file = join(dataDir, "desktop", "machines.json");
  if (!existsSync(file)) return [];
  try {
    return deskMachinesOf(JSON.parse(readFileSync(file, "utf8")));
  } catch (/** @type {any} */ e) {
    throw new CliError(`This computer's desktop app keeps its machines in ${file}, which does not read: ${e instanceof SyntaxError ? "invalid JSON" : e?.message || e}`, EXIT.failed);
  }
}

/** A machine's line: its name, its id, whether its chats are listed, and disconnected where it is. @param {DeskMachine} m @param {boolean} listed */
const machineLine = (m, listed) => `- ${m.name}  ${m.id}  ${listed ? "listed" : "left out"}${m.off ? " · disconnected" : ""}`;

/**
 * The machine a word names: its id, or its name in any case. One that two machines are named by is refused with their
 * ids; one the app does not drive is taken by its id where the setting still leaves it out (a machine removed since),
 * so it can be listed again. @param {DeskMachine[]} machines @param {string[]} hidden @param {string} word
 * @returns {DeskMachine}
 */
function machineNamed(machines, hidden, word) {
  const w = word.trim().toLowerCase();
  const byId = machines.find((m) => m.id === w);
  if (byId) return byId;
  const byName = machines.filter((m) => m.name.toLowerCase() === w);
  if (byName.length > 1) throw new CliError(`${byName.length} machines are named "${word}": name one by its id (${byName.map((m) => m.id).join(", ")})`, EXIT.usage);
  if (byName.length) return byName[0];
  if (hidden.includes(w)) return { id: w, name: w, off: false };
  throw new CliError(`This computer's desktop app drives no machine "${word}": filament desk lists those it drives`, EXIT.usage);
}

/**
 * `filament desk …`. → the lines to say, and the answer for --json.
 * @param {any} client @param {any} r  the command's run, its words after `desk`
 * @returns {Promise<{ lines: string[], json: any }>}
 */
export async function runDesk(client, r) {
  const [first, ...rest] = r.words;
  const sub = first ?? "list";
  if (!["list", "map", "show", "hide"].includes(sub)) throw new CliError(`no desk command "${sub}" — usage: filament ${DESK_USAGE}`, EXIT.usage);
  const machines = appMachines(r.dataDir);
  if (sub === "map") {
    if (rest.length) throw new CliError("usage: filament desk map [--json]", EXIT.usage);
    const me = await client.get("/remote/me");
    if (me?.who !== "local" || !me.machine) throw new CliError("The machine map is available on this computer only.", EXIT.failed);
    const devices = await client.get("/remote/devices");
    const json = machineMap({ here: me.machine, machines, devices: devices?.devices });
    const lines = [`${json.here.name} (this computer)`];
    if (!json.incomingKnown) lines.push("Incoming connections could not be read.");
    for (const node of json.nodes) {
      lines.push(`- ${node.name}  ${node.id}`);
      if (node.outgoing) lines.push(node.outgoing.state === "disconnected" ? "  To this machine · disconnected" : "  To this machine · saved in the app, access not checked");
      for (const link of node.incoming) lines.push(`  From this machine · app ${link.access}${link.grants.length ? ` · ${link.grants.join(", ")}` : ""}`);
    }
    if (json.incomingKnown && !json.nodes.length) lines.push("No identified machine connections.");
    return { lines, json };
  }
  if (sub === "list") {
    if (rest.length) throw new CliError(`filament desk lists every machine: usage: filament ${DESK_USAGE}`, EXIT.usage);
    /** @type {any} */
    const st = await client.get("/state");
    const hidden = deskHiddenOf(st?.config);
    // A machine left out that the app drives no more: said, so it can be listed again.
    const gone = hidden.filter((id) => !machines.some((m) => m.id === id));
    const rows = machines.map((m) => ({ ...m, listed: !hidden.includes(m.id) }));
    const lines = machines.length
      ? ["Other machines this computer's desktop app drives, and whether their chats are in its left bar:", ...rows.map((m) => machineLine(m, m.listed))]
      : ["This computer's desktop app drives no other machine: its machines menu's Add a machine adds one."];
    if (gone.length) lines.push(`Left out, and no longer among the app's machines: ${gone.join(", ")} (filament desk show <id> lists one again).`);
    return { lines, json: { machines: rows, hidden } };
  }
  const word = need(rest.join(" ").trim(), `desk ${sub} <machine>`);
  const hide = sub === "hide";
  /** The setting as it stands, read for the machine named and again by each try of the move. */
  const read = async () => {
    /** @type {any} */
    const st = await client.get("/state");
    return { config: st?.config, version: Number(st?.configVersion) };
  };
  const m = machineNamed(machines, deskHiddenOf((await read()).config), word);
  let changed = false;
  const kept = await moveDeskHidden(
    {
      read,
      write: async (list, base) => {
        try {
          await client.patch("/config/fields", { set: { [DESK_HIDDEN]: list }, base });
          changed = true;
        } catch (/** @type {any} */ e) {
          if (e?.body?.stale === true) return { stale: true };
          throw e;
        }
      },
    },
    { [m.id]: hide },
  );
  const said = hide
    ? `${m.name}'s chats ${changed ? "are now" : "were already"} left out of this computer's left bar: the machines menu at the top of the desktop app opens ${m.name}, whose chip still counts what needs you there.`
    : `${m.name}'s chats ${changed ? "are now" : "were already"} listed in this computer's left bar.`;
  return { lines: [said], json: { id: m.id, name: m.name, listed: !hide, changed, hidden: kept } };
}
