// @ts-check
// What the agent hears of its chat's move to another place (HarnessV4_Git_Plan GW-D72): the first turn after a move
// carries Filament's word, on its newest message alone — where it works now, which machine it runs on, what came
// with it, what did not. The move is told once that turn ran to its end (GW-D86); a turn that failed or was cut off
// leaves it for the next.
import { clip } from "./text.js";
import { startOf } from "./turn-facts.js";

/** The files, or folders, a note names at most; the rest are counted. */
const NAMED_MAX = 20;
/** @param {readonly string[]} names @param {number} [all]  how many there are, where not all are named here */
const listed = (names, all = names.length) => names.slice(0, NAMED_MAX).join(", ") + (all > Math.min(names.length, NAMED_MAX) ? `, and ${all - Math.min(names.length, NAMED_MAX)} more` : "");

/**
 * A chat's move from one machine to another, kept on it there (`meta.machines`): the transfer's id, when, the chat's
 * newest turn as it went and when that one last started (`startOf`), each machine by its name and system with the chat's folder on it, where each folder that was
 * copied stood and stands, and the names of what was left behind: made again there (`left`), or not (`held`), or for git's ignoring it, which says neither (`ignored`). `told`: the turn its agent heard of it with.
 * @typedef {{ id: string, at: number, turn: number, start?: number, from: { name: string, system: string, cwd?: string }, to: { name: string, system: string, cwd?: string },
 *   homes: import("./chat-rows.js").Home[], left: string[], held?: string[], ignored?: string[], otherwise?: { here: string[], there: string[] }, branch?: { name: string, from: string | null, not?: string }, told?: number, back?: Returned, by?: Into }} WentTo
 * `otherwise`: the files, by where they stand here, that git lists as changed on this machine alone, and on the other alone.
 * `branch`: the new one the person asked for there, the one the chat came on, and why git could not make it (`not`).
 * Where the project was there already (`by`), which way its work came into that one.
 * @typedef {{ way: string, clone: string, branch: string, why?: string, left?: string[] }} Into  `clone`: its folder; `way`: "in" it, or "beside" it in a worktree on `branch`, and `why` where it was to go in; `left`: what git does not track that was there already, and stayed as it was
 * Where it came back to the project it had left (`back`), whose own changes since were kept beside the chat's: how many
 * files and in which folder, the branches by the names they have now, what could not be put and why.
 * @typedef {{ was: string, aside: { files: number, paths: string[] }, saved: { name: string, as: string }[], notes: string[], left: { path: string, why: string }[] }} Returned
 */

/** The most names of what was left behind kept with a chat. */
const KEPT_MAX = 500;
/**
 * What the machine a chat comes from says of the move, as it is kept here and its agent hears it: each word of it known,
 * of one line and no longer than a name. Where its folders stand here, and the move's id, are this machine's to say.
 * @param {any} v @returns {Pick<WentTo, "at" | "from" | "to" | "left" | "held" | "ignored">}
 */
export function wentHeard(v) {
  const machine = (/** @type {any} */ m) => ({ name: clip(m?.name, 80), system: clip(m?.system, 80) });
  const names = (/** @type {any} */ l) => (Array.isArray(l) ? l.slice(0, KEPT_MAX).map((x) => clip(x, 200)) : []);
  return { at: Number(v?.at) || 0, from: machine(v?.from), to: machine(v?.to), left: names(v?.left), held: names(v?.held), ignored: names(v?.ignored) };
}

/** The mark of a chat that came here from another machine: which and when, and the project it was to go into where it stands beside that. @param {WentTo} went */
export const cameFromOf = ({ from, at, by }) => ({ name: from.name, at, ...(by?.why ? { beside: by.clone, why: by.why } : {}) });

/** Which way a chat's work came into the project that was there; "" for a copy of its own. @param {Into | undefined} by */
function intoWords(by) {
  if (!by) return "";
  const left = by.left?.length ? ` These were there already and stay as they were, not as this chat had them: ${listed(by.left)}. Where your work needs the chat's own, say so to the person.` : "";
  if (by.way === "in") return `The commits and the uncommitted changes of this chat were put into it, at ${by.clone}.${left}`;
  return `This chat works in a worktree of it that was made beside it${by.branch ? `, on the branch ${by.branch}` : ""}. The project's own folder, ${by.clone}, is as the person had it${by.why ? ` (${by.why})` : ""}: leave it so.`;
}

/** @param {{ name?: string, system?: string } | undefined} m */
const machineWords = (m) => `${m?.name || "another machine"}${m?.system ? ` (${m.system})` : ""}`;

/** What this machine's own version became where a chat came back to a project both changed; "" where only one did. @param {Returned | undefined} b */
function keptWords(b) {
  if (!b) return "";
  const said = [
    ...(b.aside?.files ? [`${b.aside.files === 1 ? "One file was" : `${b.aside.files} files were`} changed on both machines: the chat's version stands, and the one that was here is kept in ${b.was} (${listed(b.aside.paths, b.aside.files)}).`] : []),
    ...(b.saved ?? []).map((s) => `${s.name} went on on both machines: it is as this chat left it, and what was here is ${s.as}.`),
    ...(b.notes ?? []).map((n) => `${n}.`),
    ...(b.left?.length ? [`These could not be put here as the chat had them: ${listed(b.left.map((l) => l.path))}.`] : []),
  ];
  return said.length ? `This folder had changed too while the chat was away. ${said.join(" ")}` : "";
}

/** The new branch a chat came to go on on, as its agent hears of it; "" where none was asked for. @param {WentTo["branch"]} b */
const branchWords = (b) =>
  !b ? "" : b.not ? `The person asked for a new branch ${b.name} here, which git could not make (${b.not}): the work is on ${b.from ?? "no branch"} still. Say so to the person.` : `It is on a new branch, ${b.name}, made from ${b.from ?? "the commit it was on"} as it was copied, uncommitted work with it: ${b.from ? `${b.from} stays as it was` : "commit there"}.`;

/**
 * What the agent hears where the person continued its chat on another machine: which one it runs on now, where the paths
 * of its earlier turns are here, and what the copies left behind. Several it has not heard of are said as one; none
 * where they brought it back to where its last turn ran.
 * @param {readonly WentTo[]} went @returns {string | null}
 */
function machineNote(went) {
  if (!went.length) return null;
  const last = /** @type {WentTo} */ (went.at(-1));
  const from = went[0].from;
  const kept = keptWords(last.back) || null;
  if (went.length > 1 && /** @type {const} */ (["name", "system", "cwd"]).every((k) => (from?.[k] ?? "") === (last.to?.[k] ?? ""))) return kept && `[Filament: since your last turn the person took this chat to another machine and back. ${kept}]`;
  const moved = [...new Set(went.flatMap((w) => w.homes ?? []).filter((h) => h.was !== h.now).map((h) => `${h.was} is ${h.now} here`))];
  const all = (/** @type {"left" | "held" | "ignored"} */ k) => [...new Set(went.flatMap((w) => (Array.isArray(w[k]) ? w[k].map(String) : [])))];
  const [left, held, ignored] = [all("left"), all("held"), all("ignored")];
  const { here = [], there = [] } = last.otherwise ?? {};
  return [
    `[Filament: since your last turn the person continued this chat on another machine. It ran on ${machineWords(from)} and runs on ${machineWords(last.to)} now, ${last.by ? "where the project was already" : "where its files were copied"}.`,
    ...[intoWords(last.by)].filter(Boolean),
    ...(last.to?.cwd ? [`Work in ${last.to.cwd}.`] : []),
    moved.length ? `Earlier turns name folders as they stood there: ${listed(moved)}. Read each path in them so.` : "Its folders stand at the same paths here.",
    ...[branchWords(last.branch)].filter(Boolean),
    ...(kept ? [kept] : []),
    ...(left.length ? [`The copy left out what can be made again: ${listed(left)}. Install or build what your work needs before you run it.`] : []),
    ...(held.length ? [`These stayed there and are not made again: ${listed(held)}. Where your work needs one, say so to the person.`] : []),
    ...(ignored.length ? [`What git ignores stayed there too: ${listed(ignored)}. Where your work needs one, build it again, or say so to the person.`] : []),
    ...(here.length ? [`Git here lists these as changed, which git there did not: ${listed(here)}. They came as they were and nobody edited them: commit none of them on that account, and say so to the person.`] : []),
    ...(there.length ? [`These were changed there, which git here does not show: ${listed(there)}. Say so to the person.`] : []),
    "Go by the system, shell and tools you are given now, not by what earlier turns say of them. No command, server or sub-agent that ran there runs here.]",
  ].join(" ");
}

/**
 * The note for the chat's moves its agent has not heard of yet; null when it heard of every one. Several are said as
 * one: from the first one's folder to the last one's. `to` is what it moved to, for the turn's record.
 * @param {any} meta  the chat's
 * @returns {{ ids: string[], text: string, to: "machine" | "folder" } | null}
 */
export function moveNote(meta) {
  const went = (Array.isArray(meta?.machines) ? meta.machines : []).filter((/** @type {any} */ w) => w?.id && !w.told);
  const machine = machineNote(went);
  const place = placeNote(meta);
  if (!machine) return place && { ...place, to: "folder" };
  return { to: "machine", ids: [...went.map((/** @type {WentTo} */ w) => w.id), ...(place?.ids ?? [])], text: [machine, ...(place ? [place.text] : [])].join("\n") };
}

/**
 * Whether a turn ran on another machine, before the chat came here: its newest one there did not where a try has gone on
 * in its row since. @param {any} meta  the chat's @param {any} t
 */
export function ranElsewhere(meta, t) {
  const came = Array.isArray(meta?.machines) ? meta.machines.at(-1) : null;
  return !!came && (t.n < came.turn || (t.n === came.turn && (came.start == null || startOf(t) === came.start)));
}

/**
 * A chat's moves between machines as its history stands up to turn `n` alone — a fork made there, a rewind of the turns
 * after it —: one its agent heard of in a later turn is not heard of. As a part of its meta, none where it made none.
 * @param {any} meta @param {number} n @returns {{ machines?: WentTo[] }}
 */
export const machinesAt = (meta, n) =>
  Array.isArray(meta?.machines) ? { machines: meta.machines.map((/** @type {WentTo} */ w) => ({ ...w, ...(w.turn > n && { turn: n, start: undefined }), ...(Number(w.told) > n && { told: undefined }) })) } : {};

/** Its moves to another project, worktree or folder. @param {any} meta @returns {{ ids: string[], text: string } | null} */
function placeNote(meta) {
  const project = meta?.projectNotice;
  if (project?.id && project.cwd) return {
    ids: [project.id],
    text: `[Filament: the person moved this chat to another project. Work in ${JSON.stringify(project.cwd)} from now on. Files and uncommitted changes stayed in the old folder. Check paths from earlier turns before using them.]`,
  };
  const untold = (Array.isArray(meta?.moves) ? meta.moves : []).filter((/** @type {any} */ m) => m && !m.told);
  const first = untold[0];
  const last = untold.at(-1);
  if (!first || !last) return null;
  const from = String(first.from?.cwd || "");
  const to = String(last.to?.cwd || "");
  const files = [...new Set(untold.flatMap((/** @type {any} */ m) => (Array.isArray(m.files) ? m.files : []).map((/** @type {any} */ f) => String(f.path))))];
  // The project's worktree template copied into the worktree the last move made (HarnessV4_Four_Plan FOC-67).
  const copy = Array.isArray(last.copy) ? last.copy.map(String) : [];
  const lines = [
    `[Filament: since your last turn the person moved this chat from ${from} to ${to}${last.to?.branch ? ` (branch ${last.to.branch})` : ""}.`,
    `Work in ${to} from now on: your commands start there, and the paths in earlier turns that name ${from} are the old folder.`,
    files.length ? `Your uncommitted changes moved with it, at the same paths: ${listed(files)}.` : "No uncommitted change of yours was there to move.",
    copy.length
      ? `What git ignores (node_modules, .env, build output) stayed in ${from}, but for what Filament copies into the new worktree from the project's list: ${listed(copy)}. Install or copy what else your work needs before you run it.]`
      : `What git ignores (node_modules, .env, build output) stayed in ${from}: install or copy what your work needs before you run it.]`,
  ];
  return { ids: untold.map((/** @type {any} */ m) => String(m.id)), text: lines.join(" ") };
}

/**
 * The meta patch that marks the moves turn `n` told as told.
 * @param {any} meta @param {readonly string[]} ids @param {number} n @returns {Record<string, any>}
 */
export const toldPatch = (meta, ids, n) => {
  const told = (/** @type {any[]} */ moves, /** @type {number | true} */ by) => moves.map((m) => (ids.includes(String(m?.id)) ? { ...m, told: by } : m));
  return {
    ...(meta?.projectNotice && ids.includes(meta.projectNotice.id) ? { projectNotice: undefined } : { moves: told(Array.isArray(meta?.moves) ? meta.moves : [], true) }),
    ...(Array.isArray(meta?.machines) && { machines: told(meta.machines, n) }),
  };
};
