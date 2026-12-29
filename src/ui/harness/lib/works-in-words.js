// @ts-check
// Where a chat works, in words and names (conversation/works-in.js draws it): a new worktree's name made from the
// message, the repository's place that holds a folder, and what a send or a place says of itself. No DOM, no request.
import { branchWords, pathLike } from "./labels.js";

/** A path as the project id compares it: forward slashes, no trailing one, lower case. @param {unknown} p */
export const normalizeCwd = (p) => String(p ?? "").trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/** Words a name made from the message leaves out: they say nothing of the task. */
const FILLER = new Set(
  ("a an the to of in on at by for from with into onto about as and or but so then than now also just please can could " +
    "would should will shall may might must do does did done make made let lets i me my we us our you your it its this " +
    "that these those there here is are was were be been being have has had some any all after before when where what " +
    "which who how why if not no yes ok okay hi hey").split(" "),
);
/** What the row says with no folder chosen: where the chat works, and what a project would offer. */
export const OUTSIDE_WORDS = "No Project uses Everything, a folder of Filament's own. Pick a project to work in its repository or a new worktree.";

/** How many words a made name keeps, and its longest. */
const NAME_WORDS = 3;
const NAME_LONGEST = 40;

/**
 * A new worktree's name made from the message (GW-D44, GWC-115): its first words that are not filler, lower case,
 * joined by "-", "task" when none is left. "Fix the login redirect: …" → "fix-login-redirect".
 * @param {string} text
 */
export function nameFromMessage(text) {
  const words = String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !FILLER.has(w));
  let name = words.slice(0, NAME_WORDS).join("-");
  if (name.length > NAME_LONGEST) name = name.slice(0, NAME_LONGEST).replace(/-[^-]*$/, "") || name.slice(0, NAME_LONGEST);
  return name || "task";
}

/**
 * The choice A new worktree holds, its name made from the message: what its button chooses, and what the Space's New
 * lane… puts on a chat before its Start draws (proposal_ux §4.14).
 * @param {string} folder @param {string} [text]  the message so far
 */
export function newWorktreeChoice(folder, text = "") {
  const name = nameFromMessage(text);
  return { make: true, name, fromMessage: name, typed: false, folder };
}

/**
 * The choice A new worktree holds, its name given (Reproduce…'s `repro/play-91`, HarnessV4_Space_Plan S7-D2): kept as
 * the message moves — it is no name made from the message —, and, being Filament's own, it gives way to the first free
 * one where it is taken, as a name made from the message does (GW-D44).
 * @param {string} folder @param {string} name
 */
export function givenWorktreeChoice(folder, name) {
  return { make: true, name, fromMessage: name, given: name, typed: false, folder };
}

/**
 * A name as typed in the field: spaces become "-"; the rest is the server's to judge (GWC-106).
 * @param {string} typed
 */
export const typedName = (typed) => String(typed || "").trim().replace(/\s+/g, "-");

/**
 * The place a folder is in, among a repository's places: the deepest whose folder holds it. Null where none does.
 * @template {{ path: string }} P
 * @param {P[]} places @param {string} folder
 * @returns {P | null}
 */
export function placeHolding(places, folder) {
  const f = normalizeCwd(folder);
  let best = null;
  for (const p of places || []) {
    const k = normalizeCwd(p.path);
    if (k && (f === k || f.startsWith(`${k}/`)) && (!best || k.length > normalizeCwd(best.path).length)) best = p;
  }
  return best;
}

/**
 * The folder at the same place in `to` as `folder` is in `from` (GWC-117): `H:\app\src` from `H:\app` into
 * `H:/app-wt` is `H:/app-wt/src`.
 * @param {string} folder @param {string} from @param {string} to
 */
export function samePlaceIn(folder, from, to) {
  const rest = String(folder).replace(/\\/g, "/").replace(/\/+$/, "").slice(String(from).replace(/\\/g, "/").replace(/\/+$/, "").length);
  return `${String(to).replace(/[\\/]+$/, "")}${rest}`;
}

/** The longest a chat's name runs in a menu row's note: past it the name is cut, the sidebar has it whole. */
const NOTE_NAME = 40;

/**
 * Who works in a place, as its menu row says it: "this folder" for the chooser's own, else its chats, else what it is.
 * @param {{ main?: boolean, chats?: { name?: string }[] }} p @param {boolean} here
 */
export function placeNote(p, here) {
  if (here) return "this folder";
  const chats = p.chats || [];
  if (!chats.length) return p.main ? "the main folder" : "a worktree";
  if (chats.length > 1) return `${chats.length} chats work here`;
  const name = chats[0].name || "an untitled chat";
  return `“${name.length > NOTE_NAME ? `${name.slice(0, NOTE_NAME - 1).trimEnd()}…` : name}” works here`;
}

/**
 * Why a place cannot be worked in from the start (GWC-116), in words; null where it can.
 * @param {{ ok?: boolean, missing?: boolean, error?: string | null }} p
 */
export const placeBlocked = (p) => (p.missing ? "its folder is gone" : p.ok === false ? p.error || "git could not read it" : null);

/**
 * What the row says: which of its three is chosen, the second's label — the place chosen, with its branch — and the
 * quiet note beside them: the chosen place's folder, or the chats that already work in this one.
 * @param {any} choice  `chat.worksIn` @param {{ chats?: { name?: string }[], main?: boolean } | null} own  the chooser
 *   folder's place @param {string} folder  the chooser's folder, as typed
 * @returns {{ on: "here" | "other" | "new", other: string, note: string }}
 */
export function worksInWords(choice, own, folder) {
  if (choice?.make) return { on: "new", other: "Another worktree", note: "" };
  if (choice?.path) return { on: "other", other: `${choice.name} · ${choice.branch}`, note: pathLike(choice.cwd, folder) };
  return { on: "here", other: "Another worktree", note: (own?.chats || []).length ? placeNote(own || {}, false) : "" };
}

/**
 * The start's sentence after the project: its folder and the branch it is on ("H:\app · main").
 * @param {string} folder @param {{ branch?: string | null, head?: string | null } | null} own
 */
export const whereWords = (folder, own) => [folder, own ? branchWords(own) : ""].filter(Boolean).join(" · ");

/**
 * What the send will do, in words (GW-D45), from the server's plan of the name (`GET /git/places/new`): the sentence,
 * and the mark beside it — the name free, or why not, with a free one to use where it is taken by a name you typed.
 * @param {any} plan @param {string} like  a path spelled as the developer's folder is
 * @returns {{ say: string, mark: { ok: boolean, text: string }, use: string | null }}
 */
export function makeWords(plan, like = "") {
  if (!plan?.ok) return { say: "", mark: { ok: false, text: plan?.error || "git could not tell" }, use: null };
  const from = plan.from?.branch ? `${plan.from.branch}'s last commit (${plan.from.head})` : `commit ${plan.from?.head}`;
  const n = Number(plan.uncommitted) || 0;
  // What git ignores is the copy line's to say (HarnessV4_Four_Plan FO-D34): copied there, or said not copied.
  const stays = n ? ` Your ${n} uncommitted file${n === 1 ? "" : "s"} stay${n === 1 ? "s" : ""} in ${plan.here}.` : "";
  const say = plan.folder ? `Makes the branch ${plan.branch} from ${from} and the folder ${pathLike(plan.folder, like)} when you send.${stays}` : "";
  if (plan.bad) return { say, mark: { ok: false, text: plan.bad }, use: null };
  if (plan.taken) {
    const what = plan.taken === "folder" ? `the folder ${pathLike(String(plan.folder), like)}` : `the branch ${plan.name}`;
    return { say, mark: { ok: false, text: `${what} is there already` }, use: plan.free || null };
  }
  if (plan.refused) return { say, mark: { ok: false, text: plan.refused }, use: null };
  // A folder git does not track is not in the commit the worktree starts at (GW-D50).
  if (plan.lacks) return { say, mark: { ok: false, text: `${plan.lacks} is not in git, so the new worktree would not have it` }, use: null };
  return { say, mark: { ok: true, text: "the name is free" }, use: null };
}
