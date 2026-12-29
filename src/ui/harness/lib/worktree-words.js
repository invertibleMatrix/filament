// @ts-check
// A chat's move to a worktree, in words (move-sheet.js draws it): where it goes, what goes with it and what stays, and
// what a new worktree gets a copy of. No DOM, no request.
import { pathLike, placeName, sizeWords } from "./labels.js";
import { placeHolding } from "./works-in-words.js";

/** One place, however its slashes and case are spelled. @param {string} p */
const placeKey = (p) => String(p || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
/** @param {number} n @param {string} one @param {string} [many] */
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The places of a repository a chat can move to: those that stand, but for the one its folder is in.
 * @param {any[]} places  `GET /git/places`'s @param {string} folder
 */
export function otherPlaces(places, folder) {
  const here = placeKey(placeHolding(places, folder)?.path || "");
  return places.filter((p) => p.ok && !p.missing && placeKey(p.path) !== here);
}

/** A place by its name and branch. @param {any} p */
export const placeWords = (p) => `${p.name || placeName(p.path)}${p.branch ? ` · ${p.branch}` : ""}`;

/**
 * What the sheet says of a read (`GET /sessions/:id/move`), in words: where to, the files that stay grouped by why,
 * the committed ones counted, everyone else's, what git ignores, what still runs. Pure, for the tests.
 * @param {any} plan @param {string} [like]  a path spelled as the chat's folder is
 * @param {readonly string[]} [copying]  what the new worktree gets a copy of (HarnessV4_Four_Plan FOC-67)
 */
export function moveWords(plan, like = "", copying = []) {
  const to = plan.to || {};
  const from = plan.from?.name || "its folder";
  const where = to.new
    ? to.folder
      ? `A new worktree ${pathLike(to.folder, like)} on a new branch ${to.branch || to.name}, made from ${plan.from?.branch ? `${plan.from.branch}'s` : "its"} commit.`
      : ""
    : `${to.name}${to.branch ? `, on ${to.branch}` : ""}: its files land there as uncommitted changes.`;
  const stays = (plan.stays || []).filter((/** @type {any} */ f) => f.why !== "committed");
  const committed = (plan.stays || []).length - stays.length;
  const ignored = plan.ignored?.names?.length ? `${plan.ignored.names.join(", ")}${plan.ignored.more ? `, and ${plan.ignored.more} more` : ""}` : "";
  return {
    where,
    goes: (plan.goes || []).length ? `Goes · ${count(plan.goes.length, "file")}` : `Nothing uncommitted of its own in ${from}: the chat moves alone.`,
    stays: stays.length ? `Stays in ${from} · ${count(stays.length, "file")}` : "",
    committed: committed ? `${count(committed, "of its files is", "of its files are")} committed: nothing to carry.` : "",
    others: plan.others ? `${count(plan.others, "other uncommitted file")} in ${from} ${plan.others === 1 ? "stays" : "stay"} where ${plan.others === 1 ? "it is" : "they are"}.` : "",
    ignored: ignored ? `Not carried: what git ignores — ${ignored}${to.new && copying.length ? ", but for what the line above copies" : ""}. The agent is told.` : "",
    running: (plan.running || []).map((/** @type {any} */ s) => `Still running in ${from}, left running: ${s.command}`),
    blocked: (plan.blocked || [])[0] || "",
  };
}

/**
 * What the line says of a template read (`GET /git/places/template`), with the paths left off for this worktree
 * (`off`): each entry ticked or not, its size, or "not here"; the ticked total; where the list comes from. Pure.
 * @param {any} t @param {readonly string[]} off
 * @returns {{ entries: { path: string, on: boolean, missing: boolean, size: string, title: string }[], total: string,
 *   from: string, empty: boolean, paths: string[] }}
 */
export function copyLineWords(t, off) {
  const left = new Set(off);
  const entries = (Array.isArray(t?.entries) ? t.entries : []).map((/** @type {any} */ e) => {
    const missing = !!e.missing;
    const files = Number(e.files) || 0;
    return {
      path: String(e.path),
      on: !missing && !left.has(String(e.path)),
      missing,
      size: missing ? "not here" : sizeWords(Number(e.bytes) || 0),
      title: missing ? `${e.path} is not in this folder: skipped` : `${e.path}: ${files.toLocaleString("en-US")} file${files === 1 ? "" : "s"}${e.link ? ", a link: copied as a link" : ""}`,
    };
  });
  const bytes = (Array.isArray(t?.entries) ? t.entries : []).reduce((/** @type {number} */ n, /** @type {any} */ e) => n + (!e.missing && !left.has(String(e.path)) ? Number(e.bytes) || 0 : 0), 0);
  const on = entries.filter((e) => e.on).length;
  return {
    entries,
    total: on > 1 ? sizeWords(bytes) : "",
    from: t?.from === "global" ? "from your defaults" : "",
    empty: !entries.length,
    // The paths the send copies: those left on, and those not here, which the copy's row then names as skipped.
    paths: entries.filter((e) => e.missing || e.on).map((e) => e.path),
  };
}
