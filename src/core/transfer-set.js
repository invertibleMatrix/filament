// @ts-check
/** @typedef {{ id: string, prefix: string, project: string, repo: string, commit: string }} TransferMember */
/** @typedef {{ request: string, members: TransferMember[] }} TransferSet */
/** @typedef {{ id: string, root: string, rootId: string, members: {id: string, prefix: string, repo: string}[] }} SourceSet */
/** @typedef {{ id: string, root: string, rootId: string, members: {id: string, prefix: string, repo: string, head: string, base: string}[] }} SentSet */

/** A capture may travel through a saved copy and several repositories before its report is read.
 * @param {unknown} left @param {number} [more] */
export function keptLeft(left, more = 0) {
  const all = Array.isArray(left) ? left : [];
  const paths = all.slice(0, 200).map(l => ({ path: String(l?.path ?? ""), why: String(l?.why ?? "") }));
  const count = all.length - paths.length + (Number.isSafeInteger(more) && more > 0 ? more : 0);
  return { left: paths, ...(count > 0 ? { leftMore: count } : {}) };
}

/** A layout has the same meaning on both machines. No absolute source path travels with it.
 * @param {unknown} value @returns {TransferSet | null} */
export function transferSet(value) {
  const group = /** @type {any} */ (value);
  if (!group || typeof group.request !== "string" || !/^[a-f0-9-]{36}$/.test(group.request)) return null;
  if (!Array.isArray(group.members) || !group.members.length || group.members.length > 32) return null;
  /** @type {TransferMember[]} */
  const members = [];
  /** @type {string[]} */
  const paths = [];
  for (const m of group.members) {
    if (!m || typeof m.id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(m.id)) return null;
    if (![m.repo, m.commit].every((s) => typeof s === "string" && /^[0-9a-f]{40}$/.test(s))) return null;
    if (members.some((prev) => prev.id === m.id || prev.repo === m.repo)) return null;
    if (typeof m.prefix !== "string" || m.prefix.length > 512 || /[\\<>:"|?*\x00-\x1f\x7f]/.test(m.prefix)) return null;
    const path = m.prefix.normalize("NFC").toLowerCase();
    const pieces = path.split("/");
    if (pieces.some((part) => !part || part.length > 200 || /[. ]$/.test(part) || /^(?:\.git|git~1)$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/.test(part))) return null;
    if (m.project !== m.prefix.split("/").at(-1) || paths.some((p) => (p + "/").startsWith(path + "/") || (path + "/").startsWith(p + "/"))) return null;
    paths.push(path);
    members.push({ id: m.id, prefix: m.prefix, project: m.project, repo: m.repo, commit: m.commit });
  }
  return { request: group.request, members };
}
