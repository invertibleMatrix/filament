// @ts-check
// What a chat's row in the left bar says beside its name and its mark: the machine it runs on, what it does now, where one
// that left went; a project's colour; and why a machine's list is empty. Without a document: the desktop's bar
// (sidebar.js, now-list.js) and the phone's app say them alike.
import { awayRowWords } from "./move-on.js";

/** @typedef {import("./row-machine.js").RowMachine} RowMachine */

/** The project chip's colours: one per project, the same on every row and in every window (Your Space's too). */
const CHIP_TONES = ["blue", "orange", "green", "purple", "teal", "pink", "indigo", "yellow"];
/** @param {string} name */
export const chipTone = (name) => {
  let n = 0;
  for (const c of name) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return CHIP_TONES[n % CHIP_TONES.length];
};

/**
 * What a chat does, by how it stands (rules/marks.js `State`): `fact` — what it asks, the call it is in — where it waits
 * or works and says one. @param {string} as @param {string} [fact]
 */
export const standsWords = (as, fact = "") =>
  as === "needs" ? fact || "waits for you" : as === "works" ? fact || "working" : as === "failed" ? "failed" : as === "unread" ? "finished · unread" : "idle";

/** A row of a machine's Now, as far as its words go (lib/desk.js `DeskRow`). @typedef {{ chain: string, thread: string | null, fact: string }} RowSaid */
/**
 * What a chat does on the machine that has it: what its row in that machine's Now says, else how it stands.
 * @param {{ key: string }} c @param {string} as  how it stands (rules/lists.js `stateOf`)
 * @param {{ needs: readonly RowSaid[], works: readonly RowSaid[] } | null | undefined} now  the machines' rows of Now
 */
export const factThere = (c, as, now) =>
  standsWords(as, as === "needs" || as === "works" ? [...(now?.needs || []), ...(now?.works || [])].find((r) => !r.thread && r.chain === c.key)?.fact : "");

/** Which machine has a chat that left this one, or that it is on its way there; and why its word is old, where that machine does not answer. @param {any} s */
export function awayLine(s) {
  const at = s.live?.machine;
  return [awayRowWords(s.live ? s.live.away || { standing: "given", to: at } : s.away), at && at.status !== "online" ? at.status : ""].filter(Boolean).join(" · ");
}

/**
 * A machine as a row names it. @param {{ id: string, name: string, icon: string, color: string }} m
 * @param {ReadonlyMap<string, string>} names  each machine's short name (lib/desk.js `shortNames`) @param {boolean} off  it does not answer now
 * @param {boolean} [going]  the chat is on its way there @returns {RowMachine}
 */
export const machineNamed = (m, names, off, going = false) => ({ id: m.id, name: names.get(m.id) || m.name, icon: m.icon, color: m.color, ...(off ? { off } : {}), ...(going ? { going } : {}) });

/**
 * The machine a chat runs on, whatever it stands under: null for one of the computer's whose list it is (`desk.here`; a
 * phone has none), but where the chat is on its way back to it.
 * @param {any} s  a chat of this computer's list, or one another machine has
 * @param {{ here?: { id: string, name: string, icon: string, color: string, machine: string | null } | null, machines: readonly { id: string, name: string, icon: string, color: string, status: string, refused: boolean }[] } | null} desk
 * @param {ReadonlyMap<string, string>} names @returns {RowMachine | null}
 */
export function runsOn(s, desk, names) {
  /** A machine by its id: as the app keeps it, else as the record names it; this one only for what is on its way here. @param {{ id?: string, name?: string }} at @param {boolean} [off] @param {boolean} [going] */
  const at = (at, off = false, going = false) => {
    const id = String(at.id || "").toLowerCase();
    if (desk?.here && id && id === desk.here.machine) return going ? machineNamed(desk.here, names, false, true) : null;
    const m = desk?.machines.find((x) => x.id === id);
    return m ? machineNamed(m, names, off || m.status !== "online" || m.refused, going) : machineNamed({ id, name: at.name || "another machine", icon: "monitor", color: "" }, names, off, going);
  };
  const away = s.machine ? s.away : s.live ? s.live.away : s.away;
  if (away) return at(away.to, false, away.standing === "held");
  if (s.machine) return s.runsOn ? at(s.runsOn.machine, s.runsOn.state === "away" || s.runsOn.state === "ended") : at(s.machine);
  if (s.live) return at(s.live.machine);
  return s.there ? at(s.there.machine, s.there.state === "away" || s.there.state === "ended") : null;
}

/** A row's machine, its icon alone where the chat it stands under runs there too. @param {RowMachine | null} on @param {RowMachine | null | undefined} over  that chat's */
export const machineUnder = (on, over) => (on && over && over.id === on.id ? { ...on, quiet: true } : on);

/**
 * Why a machine has no project in a list grouped by machine. @param {{ chats: number, gone: boolean, pinned: boolean }} o
 *   how many chats it told; `gone`: every one moved to another machine; `pinned`: some stand under Pinned
 */
export const noneThereWords = ({ chats, gone, pinned }) =>
  !chats ? "No chats there yet" : gone ? "Its chats moved to another machine" : pinned ? "Its chats stand in Now or under Pinned" : "Its chats stand in Now";
