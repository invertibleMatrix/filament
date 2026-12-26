// @ts-check
// Where a chat works, in words: a folder's name, its branch and what is ahead or uncommitted there, a copy of a project,
// the machine it stands on.
import { formatWorkedFor } from "../labels.js";

/**
 * A place as a person names it (HarnessV4_Git_Plan GW-D3): the name of its folder — "app-wt" for `H:/app-wt`.
 * @param {string} place
 */
export const placeName = (place) => String(place).replace(/[\\/]+$/, "").split(/[\\/]/).pop() || String(place);

/**
 * A path git spells with forward slashes, spelled as `like` is: back slashes where `like` (the chat's folder as the
 * page has it) uses them alone.
 * @param {string} path @param {string} [like]
 */
export const pathLike = (path, like = "") =>
  /\\/.test(like) && !/\//.test(like) ? String(path).replace(/\//g, "\\") : String(path);

/**
 * A place's branch in words (HarnessV4_Git_Plan GWC-28, GWC-58): its name, even before its first commit, or the
 * commit a detached HEAD is at.
 * @param {{ branch?: string | null, head?: string | null }} p
 */
export const branchWords = (p) => p?.branch || (p?.head ? `detached at ${p.head}` : "");

/**
 * How far a place is from its base, as its chip says it (GWC-60): `↑2 ↓1`; nothing on the base itself, without a base,
 * or when even.
 * @param {{ onBase?: boolean, ahead?: number | null, behind?: number | null }} p
 */
export function aheadWords(p) {
  if (!p || p.onBase) return "";
  return [p.ahead ? `↑${p.ahead}` : "", p.behind ? `↓${p.behind}` : ""].filter(Boolean).join(" ");
}

/**
 * A place against its base branch, in a card's words (GW-D21, GWC-27).
 * @param {{ base?: string | null, onBase?: boolean, head?: string | null, ahead?: number | null, behind?: number | null }} p
 */
export function baseWords(p) {
  if (!p?.base) return "no base branch to compare with (no main, master, trunk, develop or origin/HEAD)";
  if (p.onBase) return `${p.base} is the base branch`;
  if (!p.head) return `nothing committed yet; the base is ${p.base}`;
  if (p.ahead == null || p.behind == null) return `the base is ${p.base}`;
  const n = (k, word) => `${k} ${word}${k === 1 ? "" : "s"}`;
  if (!p.ahead && !p.behind) return `even with ${p.base}`;
  if (!p.behind) return `${n(p.ahead, "commit")} ahead of ${p.base}`;
  if (!p.ahead) return `${n(p.behind, "commit")} behind ${p.base}`;
  return `${n(p.ahead, "commit")} ahead of ${p.base}, ${p.behind} behind`;
}

/**
 * What a place has uncommitted, in a card's words: the files git status lists, and the lines against HEAD.
 * @param {{ files: number, added: number, removed: number } | null | undefined} u
 */
export function uncommittedWords(u) {
  if (!u) return "";
  if (!u.files) return "nothing uncommitted";
  const lines = u.added || u.removed ? `, +${u.added} −${u.removed}` : "";
  return `${u.files} uncommitted file${u.files === 1 ? "" : "s"}${lines}`;
}

/**
 * Whose worktree a place is, in a card's words (GWC-34): "worktree of app (H:\app)"; nothing for a main folder.
 * @param {{ worktree?: boolean, main?: string | null }} p @param {string} [like]  the chat's folder, for the slashes
 */
export function worktreeWords(p, like = "") {
  if (!p?.worktree) return "";
  return p.main ? `worktree of ${placeName(p.main)} (${pathLike(p.main, like)})` : "a worktree of a bare repository";
}

/**
 * A move's row between turns (HarnessV4_Git_Plan GW-D77): "Moved from Filament to filament-fix-login (fix-login) · 3
 * files carried"; the branch is left out where the folder has its name.
 * @param {{ from: string, to: string, branch?: string | null, files: number }} b
 */
export function movedWords(b) {
  const carried = b.files ? `${b.files} file${b.files === 1 ? "" : "s"} carried` : "no file of its own to carry";
  return `Moved from ${b.from} to ${b.to}${b.branch && b.branch !== b.to ? ` (${b.branch})` : ""} · ${carried}`;
}

/**
 * The chat gone on on another machine, as its row between turns says it there; what the copy left out, in its hover.
 * @param {{ from: string, to: string, at: number, left?: string[], held?: string[], ignored?: string[], branch?: { name: string, from: string | null, not?: string }, back?: { was: string, aside: { files: number, paths: string[] }, saved: { name: string, as: string }[], notes: string[], left: { path: string }[] } }} b
 */
export const machineRowWords = (b) => ({
  text: `Continued on ${b.to}, from ${b.from}${b.branch && !b.branch.not ? `, on the new branch ${b.branch.name}` : ""} · ${new Date(b.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}`,
  title: [
    b.left?.length ? `Left out, as it is made again here: ${listWords(b.left)}` : "",
    b.held?.length ? `Stayed on ${b.from}, and is not made again here: ${listWords(b.held)}` : "",
    b.ignored?.length ? `Stayed on ${b.from}, as git ignores it: ${listWords(b.ignored)}` : "",
  ].filter(Boolean).join("\n"),
  // What was this machine's own where a chat came back to a project that had changed here too, and where it is now.
  notes: b.branch?.not ? [`The new branch ${b.branch.name} could not be made: ${b.branch.not}`] : b.back
    ? [
        b.back.aside?.files ? `${b.back.aside.files === 1 ? "One file" : `${b.back.aside.files} files`} you had changed here too: ${b.from}'s stands, and yours is kept for 30 days in ${b.back.was} (${listWords(b.back.aside.paths.map(afterRoot))})` : "",
        ...(b.back.saved ?? []).map((s) => `${s.name} had commits of its own here: they are on ${s.as}`),
        ...(b.back.notes ?? []),
        b.back.left?.length ? `Not put here as ${b.from} had them: ${listWords(b.back.left.map((l) => afterRoot(l.path)))}` : "",
      ].filter(Boolean)
    : [],
});
/** A file's path as the person knows it, without the name its folder goes by between the machines. @param {string} path */
const afterRoot = (path) => path.slice(path.indexOf("/") + 1);

/** A size in words: "312 bytes", "24 KB", "1.2 MB", "8.4 GB". @param {number} n */
export function sizeWords(n) {
  if (!Number.isFinite(n) || n < 0) return "";
  if (n < 1024) return `${n} byte${n === 1 ? "" : "s"}`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

/**
 * The names a sentence lists, the rest counted: "Library", "Library and .env", "a, b, c and 2 more".
 * @param {string[]} names
 */
const listWords = (names) => {
  const shown = names.length > 4 ? names.slice(0, 3) : names;
  const rest = names.length - shown.length;
  if (rest) return `${shown.join(", ")} and ${rest} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}` : shown[0] || "";
};

/**
 * A worktree template's copy, as its row between turns says it (HarnessV4_Four_Plan FO-D37): what it copied, into
 * which worktree, how much and how long; then each thing it did not copy and why, the first few, the rest counted; a
 * copy cut says where and why, and that what was copied stays.
 * @param {{ into: string, paths: string[], state: "running" | "done" | "cut", why?: string, ms?: number | null,
 *   result?: { copied: string[], skipped: { path: string, why: string }[], failed: { path: string, error: string }[],
 *     failedMore: number, bytes: number, files: number, total: number, cut: string | null } | null }} b
 * @returns {{ text: string, notes: string[] }}
 */
export function copiedWords(b) {
  const r = b.result;
  if (b.state === "running") return { text: `Copying ${listWords(b.paths)} into ${b.into}…`, notes: [] };
  if (!r) return { text: `The copy of ${listWords(b.paths)} into ${b.into} was cut: ${b.why || "it did not end"}. What was copied stays`, notes: [] };
  const took = b.ms != null ? `, ${formatWorkedFor(b.ms)}` : "";
  const size = `${sizeWords(r.bytes)}, ${r.files.toLocaleString("en-US")} file${r.files === 1 ? "" : "s"}${took}`;
  const text = r.cut
    ? `The copy into ${b.into} was cut at ${sizeWords(r.bytes)} of ${sizeWords(r.total)}: ${r.cut}. What was copied stays`
    : r.copied.length
      ? `Copied ${listWords(r.copied)} into ${b.into} · ${size}`
      : `Copied nothing into ${b.into}`;
  const notes = [
    ...r.skipped.map((s) => (s.why === "not here" ? `${s.path} is not here, so not copied` : `${s.path} not copied: ${s.why}`)),
    ...r.failed.map((f) => `${f.path} not copied: ${f.error}`),
    ...(r.failedMore ? [`and ${r.failedMore.toLocaleString("en-US")} more not copied`] : []),
  ];
  return { text, notes };
}

/**
 * The sidebar's line for a chat that works anywhere but a repository's main folder (HarnessV4_Git_Plan GWC-36): its
 * folder when that is a worktree, and the other places its agents wrote in. A place of the folder's own repository is
 * named by its branch, another repository's by its folder and branch; more than one adds `+N`. Null where the chat
 * works only in a main folder, or nothing is known yet; a place not read (refused, gone) is left out (GWC-55, GWC-56).
 * `lead`: the folder leads even where it is a main folder — the mark beside the line is the folder's own (`apartMark`),
 * and stood beside a place its agents wrote in it read as that place's (the review's find of 10-31).
 * @param {{ cwd?: string | null, places?: string[] }} row
 * @param {(folder: string) => any} infoOf  the light read of a folder (`/git/where`), or null while unknown
 * @param {{ lead?: boolean }} [o]
 * @returns {{ text: string, title: string } | null}
 */
export function whereLine(row, infoOf, o = {}) {
  const folder = row?.cwd ? infoOf(row.cwd) : null;
  if (row?.cwd && !folder) return null;
  const family = (/** @type {any} */ p) => p.main || p.place;
  const items = [
    ...(folder?.ok && (folder.worktree || o.lead) ? [folder] : []),
    ...(row?.places || []).map(infoOf).filter((p) => p?.ok && p.place !== folder?.place),
  ].filter((p, i, all) => all.findIndex((q) => q.place === p.place) === i);
  if (!items.length) return null;
  const said = (/** @type {any} */ p) =>
    folder?.ok && family(p) === family(folder) ? branchWords(p) : `${placeName(p.place)} · ${branchWords(p)}`;
  const named = (/** @type {any} */ p) =>
    [`${placeName(p.place)} ⑂ ${branchWords(p)}`, worktreeWords(p, row.cwd || "")].filter(Boolean).join(", ");
  return {
    text: items.length > 1 ? `${said(items[0])} +${items.length - 1}` : said(items[0]),
    title: items.map((p) => `${p === folder ? "Works in" : "Its agents also wrote in"} ${named(p)}`).join("\n"),
  };
}

/**
 * What a chat's place holds that its base lacks, as its row's mark says it (the owner's of 10-31: "i might forget if a
 * thread has unapplied work into main branch"): its commits not on the base, `↑2`, and its files not committed, as
 * `/git/where?apart=1` reads a place kept apart from its base; the hover in a lane's words. Null where it holds nothing
 * apart — on the base itself, merged, nothing of its own yet — or was not read so.
 * @param {any} p  a place as `/git/where?apart=1` reads one, or null
 * @returns {{ text: string, title: string } | null}
 */
export function apartMark(p) {
  if (!p?.ok) return null;
  const ahead = p.base && !p.onBase ? Number(p.ahead) || 0 : 0;
  const files = Number(p.uncommitted?.files) || 0;
  if (!ahead && !files) return null;
  const n = (/** @type {number} */ k, /** @type {string} */ one) => `${k} ${one}${k === 1 ? "" : "s"}`;
  return {
    text: [ahead ? `↑${ahead}` : "", files ? `${files} uncommitted` : ""].filter(Boolean).join(" · "),
    title: [ahead ? `${n(ahead, "commit")} not on ${p.base}` : "", files ? `${n(files, "file")} changed, not committed` : ""].filter(Boolean).join(" · "),
  };
}

/**
 * What a place's rows say of it — the fields `whereLine` and `apartMark` read —, for telling whether a new read changed
 * them: one whose lines changed or whose distance behind moved, as an agent's edits move them, draws nothing again.
 * @param {any} p  a place as `/git/where` reads one, or null
 */
export const placeSaid = (p) =>
  p ? JSON.stringify([p.ok, p.place, p.worktree, p.main, p.branch, p.branch ? null : p.head, p.base, p.onBase, p.ahead, p.uncommitted?.files ?? null]) : "";

/**
 * The project a chat the archive does not list yet stands under in the sidebar: the one its create filed it in (a
 * worktree's folder stands in its main folder's project, HarnessV4_Git_Plan GW-D46), else a listed chat's of the same
 * folder, else a group of its folder's own.
 * @param {{ cwd?: string | null, projectId?: string | null }} chat
 * @param {{ cwd?: string | null, project?: string | null, projectName?: string | null }[]} sessions
 * @returns {{ project: string, projectName: string | null }}
 */
export function localProject(chat, sessions) {
  const key = (/** @type {any} */ p) => String(p || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const same = chat.cwd ? sessions.find((s) => s.cwd && key(s.cwd) === key(chat.cwd)) : null;
  return {
    project: chat.projectId || same?.project || (chat.cwd ? `folder:${key(chat.cwd)}` : "none"),
    projectName: same?.projectName || chat.cwd || null,
  };
}

/**
 * The project a chat's chip in Now names: the archive's row's; for a chat the archive does not list yet, the one it
 * stands under in Projects (`localProject`) — named as the bar names that project —; its folder's name only where
 * neither is known. A chat in a worktree is its project's from its first draw (the owner's of 10-31: it read
 * "webshop-uiux" until the list was read again, then "webshop").
 * @param {{ projectName?: string | null, cwd?: string | null } | null} row  the archive's row, or null
 * @param {{ cwd?: string | null, projectId?: string | null } | null} chat  the page's chat, or null
 * @param {{ cwd?: string | null, project?: string | null, projectName?: string | null }[]} sessions
 * @param {readonly { id?: string, name?: string }[]} projects  the archive's projects the bar lists
 */
export function chipProject(row, chat, sessions, projects) {
  let named = row?.projectName || "";
  if (!named && chat) {
    const { project, projectName } = localProject(chat, sessions);
    named = projects.find((p) => p?.id === project)?.name || (projectName && projectName !== chat.cwd ? projectName : "");
  }
  return placeName(String(named || row?.cwd || chat?.cwd || ""));
}

/**
 * What the main agent attached to a sub-agent's message, as its start event names it: the files and the pictures, each
 * by name. @param {any} a @returns {{ files: string[], pictures: string[] }}
 */
export const attachedOf = (a) => ({ files: Array.isArray(a?.files) ? a.files.map(String) : [], pictures: Array.isArray(a?.pictures) ? a.pictures.map(String) : [] });
