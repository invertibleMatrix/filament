// @ts-check
// Bring back changes, the page's part that draws nothing: its calls — read by the desktop app's own way in where the page
// is in one, as a move's sheet is (lib/move-on.js `asker`) —, and what its sheet, its progress and the bar of a chat that
// is on another machine say of it (app/bring-back.js).
import { sizeWords } from "./labels.js";
import { asker } from "./move-on.js";

/** @param {number} n @param {string} one @param {string} [many] */
const count = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const files = (/** @type {number} */ n) => count(n, "file");

/** @param {Parameters<typeof asker>[0]} o */
export function bringCalls(o) {
  const by = asker(o);
  const at = (/** @type {string} */ transfer) => `/moves/${encodeURIComponent(transfer)}/bring`;
  const post = (/** @type {string} */ transfer, /** @type {string} */ what, /** @type {any} */ body) => o.api(`${at(transfer)}/${what}`, { method: "POST", body });
  return {
    /** How it stands, and the last one that was put. @param {string} transfer */
    get: (transfer) => o.api(at(transfer)),
    /** What changed there read, under an id of its own. @param {{ machine: string, transfer: string, bring: string }} o */
    look: ({ machine, transfer, bring }) => by({ op: "bring", machine, transfer, bring }, at(transfer), { method: "POST", body: { bring } }),
    /** A page of its files. @param {string} transfer @param {{ bring: string, of: string, after?: string }} o */
    files: (transfer, { bring, of, after = "" }) => o.api(`${at(transfer)}/files?bring=${encodeURIComponent(bring)}&of=${encodeURIComponent(of)}&after=${encodeURIComponent(after)}`),
    /** @param {string} transfer @param {{ bring: string, path?: string, act: string }} body */
    choose: (transfer, body) => post(transfer, "choose", body),
    /** @param {string} transfer @param {string} bring */
    put: (transfer, bring) => post(transfer, "put", { bring }),
    /** @param {string} transfer @param {string} bring */
    undo: (transfer, bring) => post(transfer, "undo", { bring }),
    /** @param {string} transfer @param {string} bring */
    cancel: (transfer, bring) => post(transfer, "cancel", { bring }),
  };
}
/** @typedef {ReturnType<typeof bringCalls>} BringCalls */

/** A file's path as the person knows it: without the name its folder goes by between the machines. @param {string} path */
export const nameOf = (path) => path.slice(path.indexOf("/") + 1);

/** How far the read of what changed is, or the putting of it. @param {any} b */
export function bringingWords(b) {
  const p = b.progress;
  if (b.link && !b.link.up) return `${b.from.name} does not answer: it goes on as soon as it does…`;
  if (b.state === "putting") return p?.done ? `Putting them in place: ${files(p.done)} so far…` : "Putting them in place…";
  if (b.state === "undoing") return "Taking them back…";
  if (p?.phase === "send" && p.files) return `Fetching what changed: ${sizeWords(p.doneBytes)} of ${sizeWords(p.bytes)}, ${files(p.files)}…`;
  if (p?.phase === "look" && p.files) return `Looking for what changed on ${b.from.name}: ${files(p.files)} so far…`;
  return `Looking for what changed on ${b.from.name}…`;
}

/** Why a file is not put, or not taken back, in words. @type {Readonly<Record<string, string>>} */
const LEFT = Object.freeze({
  WAY: "a folder on its way is a link or a file here",
  ODD: "something that is no file stands there here",
  NAME: "this computer takes its name and another file's for one",
  MOVED: "it changed here while you looked",
  FOLDER: "a folder with files of its own stands there here",
  HELD: "another program holds it: close that program",
  CHANGED: "it changed here since",
  LOST: "the file that stood here is not kept any more",
});
/** @param {{ path: string, why: string }} f */
export const leftWords = (f) => `${nameOf(f.path)}: ${LEFT[f.why] ?? `it could not be written (${f.why})`}`;

/** What happened to a file both sides changed. @param {any} f  as a page lists it @param {string} there */
export function bothWords(f, there) {
  if (f.why !== "both") return `Its .meta file changed on ${there} and here`;
  if (!f.there) return `Deleted on ${there}, changed here`;
  return f.here ? `Changed on ${there} and here` : `Changed on ${there}, deleted here`;
}
/** Both of them, how large and since when. @param {any} f @param {string} there @param {(at: number) => string} clock */
export const sizesOf = (f, there, clock) =>
  [[there, f.there], ["here", f.here]].flatMap(([where, one]) => (one ? [`${where}: ${sizeWords(one.size)}, ${clock(one.mtime)}`] : [])).join(" · ");
/** What the person can say of one, the first what stands till they do. @param {any} f @param {string} there @returns {{ act: string, label: string }[]} */
export const choicesOf = (f, there) => [
  { act: "wait", label: "Decide later" },
  ...(f.merged ? [{ act: "merge", label: "Both changes" }] : []),
  { act: "take", label: f.there ? `Take ${there}'s` : "Delete it here" },
  { act: "keep", label: f.here ? "Keep this one" : "Leave it deleted" },
];

/**
 * What the sheet says of what came. Pure. @param {any} b  as GET …/bring says it, read
 * @returns {{ takes: number, none: boolean, parts: { of: string, head: string, n: number }[], both: number, press: string, said: string, notes: string[], left: string[] }}
 *   `takes`: how many files a press puts; `parts`: the lists nobody has to say anything of
 */
export function bringWords(b) {
  const { plan, commits, secrets, troubles, troublesMore } = b.sheet;
  const there = b.from.name;
  const { new: fresh = 0, changed = 0, gone = 0 } = plan.plain;
  const { take = 0, keep = 0, merge = 0, wait = 0 } = plan.open;
  const both = take + keep + merge + wait;
  const takes = fresh + changed + gone + take + merge;
  const stays = troubles.length + troublesMore;
  return {
    takes,
    none: !takes && !both && !plan.left.length,
    parts: [
      { of: "changed", head: `Changed on ${there}`, n: changed },
      { of: "new", head: `New on ${there}`, n: fresh },
      { of: "gone", head: `Deleted on ${there}`, n: gone },
    ].filter((p) => p.n),
    both,
    press: takes ? `Bring back ${files(takes)}` : keep ? `Keep ${files(keep)} as they are here` : "Bring back",
    said: wait ? `${files(wait)} changed on both ${wait === 1 ? "stays as it is" : "stay as they are"} here till you say which.` : "",
    notes: [
      commits ? `${count(commits, "commit")} made on ${there} ${commits === 1 ? "comes" : "come"} as changed files: the ${commits === 1 ? "commit itself stays" : "commits themselves stay"} there.` : "",
      secrets.length ? `${secrets.map(nameOf).join(", ")} ${secrets.length === 1 ? "stays" : "stay"} on ${there}: ${secrets.length === 1 ? "it looks" : "they look"} like ${secrets.length === 1 ? "a file" : "files"} with secrets.` : "",
      stays ? `${files(stays)} on ${there} could not come: ${troubles.slice(0, 3).map((/** @type {any} */ t) => `${nameOf(t.path)} (${t.why})`).join(", ")}${stays > 3 ? ` and ${stays - 3} more` : ""}.` : "",
    ].filter(Boolean),
    left: plan.left.map(leftWords),
  };
}

/** What a bring came to, in a line. @param {any} b  one that was put, or taken back @param {string} [when]  " at 14:20" */
export function broughtWords(b, when = "") {
  const { files: n, merged, back = 0, waits, left } = b.outcome;
  if (b.state === "undone") return `${files(back)} taken back${when}${left.length ? `, ${files(left.length)} left as ${left.length === 1 ? "it is" : "they are"}` : ""}`;
  return [n ? `Brought back ${files(n)}${when}` : "The files here stay as they are", merged ? `${merged} with both changes` : "", waits ? `${waits} changed on both still ${waits === 1 ? "waits" : "wait"} for you` : "", left.length ? `${files(left.length)} could not be put` : ""].filter(Boolean).join(", ");
}

/**
 * What the bar of a chat that is on another machine says of its last bring, and whether it can be taken back. Null where
 * there is nothing to say. @param {{ now: any, last: any } | null | undefined} brings @param {(at: number) => string} clock
 */
export function lastBringWords(brings, clock) {
  const b = [brings?.now, brings?.last].find((x) => x && ["putting", "undoing"].includes(x.state)) ?? brings?.last;
  if (!b) return null;
  if (b.state === "putting" || b.state === "undoing") return { words: b.error ? `${b.error.words}.` : bringingWords(b), undo: b.error ? b.bring : "", again: b.error && b.state === "putting" ? b.bring : "" };
  return { words: `${broughtWords(b, ` at ${clock(b.at)}`)}.`, undo: b.state === "done" && b.outcome.files ? b.bring : "", again: "" };
}
