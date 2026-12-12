// @ts-check
// The checkout paths shared by the two turn engines, their connectors and Git snapshots.
import { realpathSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { folderKey } from "../adapters/git/discover.js";
import { memberRecord } from "../adapters/git/worktree-set.js";

/** @typedef {import("../adapters/git/worktree-set.js").WorktreeSet} WorktreeSet */
/** @typedef {import("../adapters/git/worktree-set.js").Member} Member */

/** @param {Member[]} list @returns {Member[]} */
export function allMembers(list) {
  return list.flatMap((m) => [m, ...allMembers(m.children)]);
}

const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
/** @param {any} snapshot @param {string} path */
export function snapshotAt(snapshot, path) {
  const entry = snapshot?.[path];
  return entry && oid.test(entry.at) && oid.test(entry.head) ? entry : null;
}

/** @param {WorktreeSet | undefined} run @param {any[]} turns @param {number} n */
export function missingSnapshot(run, turns, n) {
  const keys = run && allMembers(run.members).map((m) => relative(run.root, m.dest).split(sep).join("/"));
  return turns.find((t) => t.n >= n && !t.meta?.command &&
    (!keys?.length || keys.some((path) => !snapshotAt(t.meta?.worktreeSnapshot, path))));
}

/** @param {string} base @param {string} path */
function inside(base, path) {
  const rel = relative(base, path);
  return rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel) ? null : rel;
}

/** An explicit server folder is relative to the selected source it names. A server for a different
 * folder cannot be given its original cwd in an isolated run.
 * @param {WorktreeSet} run @param {string} path */
function mapped(run, path) {
  if (!isAbsolute(path)) return null;
  let match = null;
  let longest = -1;
  for (const m of run.members) {
    for (const source of [m.folder, ...(m.origins || [])]) {
      const rel = inside(source, path);
      if (rel !== null && source.length > longest) {
        match = join(m.dest, rel);
        longest = source.length;
      }
    }
  }
  if (match) return match;
  if (folderKey(path) === folderKey(run.home) || (run.projectHome && folderKey(path) === folderKey(run.projectHome))) return run.root;
  return inside(run.root, path) !== null ? path : null;
}

/** Read the same durable selection on every path. A missing set or a stale paused root cannot become
 * an ordinary single-folder launch.
 * @param {import("../services/memory/archive.js").Archive} archive @param {string} id @param {string} root */
export function worktreeFolders(archive, id, root) {
  /** @type {WorktreeSet} */
  const run = archive.worktreeSets(id)[0];
  if (!run || run.phase !== "ready" || !root || folderKey(root) !== folderKey(run.root)) {
    throw new Error("The working folder does not match the chat's worktree set.");
  }
  const members = new Map(allMembers(run.members).map((m) => [m.dest, m]));
  return {
    id: run.id,
    owner: run.owner,
    parentSet: run.parentSet,
    projectId: run.projectId,
    repositories: new Map(run.members.map((m) => [m.dest, m.id])),
    roots: run.members.map((m) => m.dest),
    places: [...members.keys()],
    /** @param {string} path */
    async confirm(path) {
      const member = members.get(path) || [...members.values()].find((m) => folderKey(m.dest) === folderKey(path));
      if (!member?.directory || !member.record || !member.checkedOut) throw new Error("Incomplete checkout: " + path);
      await memberRecord(run, member);
    },
    /** @param {any[]} specs @param {(line: string) => void} said */
    servers(specs, said) {
      return specs.flatMap((spec) => {
        if (!spec.cwd) return [spec];
        const cwd = mapped(run, spec.cwd);
        if (cwd) {
          try {
            if (folderKey(realpathSync.native(cwd)) === folderKey(cwd)) return [{ ...spec, cwd }];
          } catch { /* Missing in the checkout. */ }
        }
        said("MCP server " + spec.name + " left out because its working folder is unavailable in this worktree set.");
        return [];
      });
    },
  };
}
