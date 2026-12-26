// @ts-check
// The git card's words (place-card.js), from a `/git/place` answer and its `/git/place/facts`: what is uncommitted, the
// branch against its base and on its remote — three comparisons, each told by what it is against —, what stands in the
// way of ordinary work, and what the card's asks write into the message box. Pure.

/**
 * @typedef {{ name: string, ahead: number | null, behind: number | null, gone: boolean }} OnRemote  the branch on its
 *   remote, as last heard of
 * @typedef {{ hash: string, at: number, subject: string, there: boolean | null }} LastCommit
 * @typedef {{ name: string, site: string | null, home: string | null, branch: string | null, commit: string | null, request: string | null }} RemotePages
 * @typedef {{ ok: boolean, commits: LastCommit[], onRemote: OnRemote | null, remote: RemotePages | null, checkedAt: number | null }} Facts
 *   `GET /git/place/facts`
 */

/** @param {number} n @param {string} word */
const many = (n, word) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;
/** @param {string} s */
const raised = (s) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

/**
 * What a place has uncommitted, in parts: "18 changed", "4 new", "3 staged"; the lines of some too large to count.
 * @param {any} u @returns {string}
 */
export function uncommittedParts(u) {
  if (!u?.files) return "";
  const fresh = Number(u.untracked) || 0;
  const changed = u.files - fresh;
  return [
    fresh && changed ? `${changed} changed, ${fresh} new` : fresh ? (fresh === 1 ? "new" : "all new") : "",
    u.staged ? `${u.staged === u.files ? "all" : u.staged} staged` : "",
    u.uncounted ? `lines of ${many(u.uncounted, "large file")} not counted` : "",
  ].filter(Boolean).join(" · ");
}

/**
 * The branch against its base: "6 commits ahead, 2 behind"; null on the base itself, and where there is none.
 * @param {any} p @returns {string | null}
 */
export function baseSaid(p) {
  if (!p?.base || p.onBase) return null;
  if (!p.head) return "nothing committed yet";
  if (p.ahead == null || p.behind == null) return "could not be compared";
  if (!p.ahead && !p.behind) return p.fresh ? "nothing of its own yet" : "even";
  if (!p.ahead) return `${p.fresh === false ? "merged, " : ""}${many(p.behind, "commit")} behind`;
  return `${many(p.ahead, "commit")} ahead${p.behind ? `, ${p.behind} behind` : ""}`;
}

/** The branch on its remote: the facts' word once they are read, else what git's status said. @type {(p: any, facts: Facts | null) => OnRemote | null} */
export const onRemote = (p, facts) => (facts?.ok ? facts.onRemote : p?.upstream?.name?.includes("/") ? p.upstream : null);

/** Whether a branch follows one of its own name there: then what the two lack is to push and to pull. @param {any} p @param {{ name: string }} on */
const itsOwn = (p, on) => !!p?.branch && on.name.endsWith(`/${p.branch}`);

/**
 * The branch on its remote: "3 commits to push", "3 to push, 2 to pull", "up to date"; null where the place has no branch or no
 * remote. `push` and `pull`: whether there is any.
 * @param {any} p @param {Facts | null} facts
 * @returns {{ label: string, said: string, push: boolean, pull: boolean, name: string | null } | null}
 */
export function remoteSaid(p, facts) {
  if (!p?.branch) return null;
  const on = onRemote(p, facts);
  if (!on) return facts?.ok && facts.remote && p.head ? { label: `On ${facts.remote.name}`, said: "not there yet", push: !p.base || p.onBase || p.ahead > 0, pull: false, name: null } : null;
  const own = itsOwn(p, on);
  const label = own ? `On ${on.name.slice(0, -p.branch.length - 1)}` : `Against ${on.name}`;
  if (on.gone) return { label, said: `${on.name} is gone`, push: false, pull: false, name: on.name };
  const ahead = Number(on.ahead) || 0;
  const behind = Number(on.behind) || 0;
  const said = !ahead && !behind ? (own ? "up to date" : "even")
    : own ? (ahead && behind ? `${ahead} to push, ${behind} to pull` : ahead ? `${many(ahead, "commit")} to push` : `${many(behind, "commit")} to pull`)
    : [ahead ? `${many(ahead, "commit")} ahead` : "", behind ? `${ahead ? behind : many(behind, "commit")} behind` : ""].filter(Boolean).join(", ");
  return { label, said, push: own && ahead > 0, pull: own && behind > 0, name: on.name };
}

/**
 * The pill's word on the base branch, whose count says only what is uncommitted: what of it the remote lacks, or it
 * lacks of the remote. Off the base the pill says the distance to the base (`aheadWords`).
 * @param {any} p
 */
export function pushWords(p) {
  const on = p?.ok && p.onBase ? onRemote(p, null) : null;
  if (!on || on.gone || !itsOwn(p, on)) return "";
  return [on.ahead ? `${on.ahead} to push` : "", on.behind ? `${on.behind} to pull` : ""].filter(Boolean).join(", ");
}

/**
 * What stands in the way of ordinary work there, above everything else: files in conflict, a merge or the like half
 * done, a commit checked out with no branch.
 * @param {any} p @returns {{ title: string, sub: string, ask: string | null } | null}
 */
export function inTheWay(p) {
  if (!p?.ok) return null;
  const n = Number(p.uncommitted?.conflicted) || 0;
  if (p.doing || n) {
    const what = p.doing || "a merge";
    return {
      title: p.doing ? `${raised(p.doing)} is half done` : `${many(n, "file")} in conflict`,
      sub: p.doing ? (n ? `${many(n, "file")} in conflict` : "no conflicts left: it waits to be finished") : "both sides changed the same lines",
      ask: `Finish ${what.replace(/^an? /, "the ")} that stands half done in this folder${n ? ": resolve its conflicts, keeping what both sides meant, and tell me what you chose" : ""}.`,
    };
  }
  if (p.detached && p.head) return { title: "No branch is checked out", sub: `at commit ${p.head}: new commits here would belong to no branch`, ask: null };
  return null;
}

/** What each ask writes into the message box. @param {"commit" | "push" | "pull"} what @param {any} p @param {string | null} name  the branch on its remote */
export function askWords(what, p, name) {
  if (what === "commit") return "Commit what is uncommitted here, in commits that each make sense on their own.";
  if (what === "push") return name ? `Push ${p.branch} to ${name.slice(0, name.indexOf("/"))}.` : `Push ${p.branch}, which is not on the remote yet.`;
  return `Bring what ${name} has into ${p.branch}, and tell me if anything conflicts.`;
}

/** Lines added and removed, for one who hears them. @param {number} added @param {number} removed */
export const linesSaid = (added, removed) => [added ? `${many(added, "line")} added` : "", removed ? `${many(removed, "line")} removed` : ""].filter(Boolean).join(", ");

/** How long ago, short: "now", "5 min", "3 h", "2 d", "5 w", then its day. @param {number} at @param {number} now */
export function ageShort(at, now) {
  const min = Math.max(0, now - at) / 60_000;
  if (min < 1) return "now";
  if (min < 60) return `${Math.floor(min)} min`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h`;
  const days = Math.floor(min / (24 * 60));
  if (days < 14) return `${days} d`;
  if (days < 70) return `${Math.floor(days / 7)} w`;
  return new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
/** When the remote was last heard of, in the row's words. @param {number} at @param {number} now */
export function heardWords(at, now) {
  const age = ageShort(at, now);
  return age === "now" ? "last heard of just now" : /^\d/.test(age) ? `last heard of ${age} ago` : `last heard of on ${age}`;
}
