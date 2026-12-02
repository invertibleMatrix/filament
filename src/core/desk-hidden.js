// @ts-check
// Other machines' chats in this computer's left bar (the desk): the data folder's `ui.desk.hidden`, the machines whose
// chats stay out of it, by their Filament ids in lower case (desktop/lib/machines.js `idOf`). Empty, every machine's are
// listed. The page moves it with its own copy (ui/harness/state.js `setDeskHidden`); the app's machines menu
// (desktop/lib/rail.js) and `filament desk` move it here, each against the configuration as it stands, read again where
// another write moved it meanwhile — so a machine moved in another place keeps its move.

export const DESK_HIDDEN = "ui.desk.hidden";
/** How many times a move is tried where another write moved the setting between its read and its write. */
const TRIES = 3;

/**
 * A machine's id as the desktop app keeps it (desktop/lib/machines.js `idOf` is this): its Filament's id in lower case —
 * letters, digits, - and _, 64 at most —, never This computer's slot, `local`. "" where it is none. A partition's folder
 * on disk is one whatever the case, so two ids that differ in case alone would share a cookie (the review of p3-machines).
 * @param {unknown} id
 */
export const deskMachineId = (id) => {
  const s = typeof id === "string" ? id.toLowerCase() : "";
  return /^[a-z0-9_-]{1,64}$/.test(s) && s !== "local" ? s : "";
};
/** The name a machine is shown by, as the app keeps it: its own, 64 characters at most, else its id. @param {unknown} name @param {string} id */
export const deskMachineName = (name, id) => String(name ?? "").trim().slice(0, 64) || id;

/**
 * The other machines the desktop app keeps, as its machines file (`<dataDir>/desktop/machines.json`) holds them, for
 * `filament desk`: each one's id, its name and whether it is kept disconnected, an entry the app passes over passed over
 * here too (desktop/lib/machines.js `readKept`), each id once. @param {any} file  the file's JSON
 * @returns {{ id: string, name: string, off: boolean }[]}
 */
export function deskMachinesOf(file) {
  /** @type {{ id: string, name: string, off: boolean }[]} */
  const out = [];
  for (const m of Array.isArray(file?.machines) ? file.machines : []) {
    const id = m && typeof m === "object" ? deskMachineId(m.id) : "";
    if (id && !out.some((x) => x.id === id)) out.push({ id, name: deskMachineName(m.name, id), off: m.off === true });
  }
  return out;
}

/**
 * The machines left out as a configuration holds them: ids in lower case, each once, in the order kept.
 * @param {any} config @returns {string[]}
 */
export const deskHiddenOf = (config) => [...new Set((Array.isArray(config?.ui?.desk?.hidden) ? config.ui.desk.hidden : []).filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim().toLowerCase()))];

/**
 * The list after `moves` — each machine's id, true to leave its chats out, false to list them —, those kept in their
 * order and those newly left out after them. @param {readonly string[]} list @param {Record<string, boolean>} moves
 * @returns {string[]}
 */
export function deskHiddenAfter(list, moves) {
  const out = list.filter((id) => moves[id] !== false);
  for (const [id, hide] of Object.entries(moves)) if (hide && !out.includes(id)) out.push(id);
  return out;
}

/**
 * Machines' chats put in the left bar or left out: `read` gives the configuration and its version, `write` sends the list
 * with that version as its base and answers `{ stale: true }` where Filament refused it because the setting moved since
 * (app/config-fields.js `changeFields`, 409 `stale`): read again and tried again, TRIES times at most. A move that changes
 * nothing writes nothing. → the list kept.
 * @param {{ read: () => Promise<{ config: any, version: number }>, write: (list: string[], base: number) => Promise<{ stale?: boolean } | void> }} io
 * @param {Record<string, boolean>} moves  ids in lower case
 * @returns {Promise<string[]>}
 */
export async function moveDeskHidden(io, moves) {
  for (let tries = 1; ; tries++) {
    const { config, version } = await io.read();
    const was = deskHiddenOf(config);
    const next = deskHiddenAfter(was, moves);
    if (next.length === was.length && next.every((id, i) => id === was[i])) return was;
    const got = await io.write(next, version);
    if (!got?.stale) return next;
    if (tries >= TRIES) throw new Error("the setting kept changing while it was written: try again");
  }
}
