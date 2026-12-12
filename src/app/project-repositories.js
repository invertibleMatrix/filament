// @ts-check
// Repository membership is a choice on a project, never a folder grant. Only an explicit save probes
// a suggestion. A launch reads the selected checkouts again, including their current commits.
import { randomUUID } from "node:crypto";
import { lstat, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { discoverRepositories, folderKey, smallFile } from "../adapters/git/discover.js";
import { folderHung, folderThere } from "../adapters/git/folder-there.js";
import { git, repoPlaceOf } from "../adapters/git/snapshot.js";
import { worktreeBranches } from "../adapters/git/worktree-set.js";
import { fewAtOnce } from "../core/at-once.js";
import { shortHash } from "../core/hash.js";
import { projectIdOf } from "../core/project-id.js";
import { folderVerdict, networkShare, realFolder, shareKeptOut } from "./agent/turn.js";

/** @typedef {{ id: string, folder: string, common: string, identity: string }} Member */
/** @typedef {{ revision: string, home: string, members: Member[], excluded: string[] }} Selection */
/** @param {number} status @param {string} message */
const refused = (status, message) => Object.assign(new Error(message), { status });
const stale = () => refused(409, "The repositories changed. Read the project again before continuing.");

/** @param {unknown} value */
function absolute(value) {
  if (typeof value !== "string" || !isAbsolute(value) || value !== value.trim() || /[\0\r\n]/.test(value) ||
      (process.platform === "win32" && !/^(?:[A-Za-z]:[\\/]|[\\/]{2}[^?.])/.test(value))) {
    throw refused(400, "Name a folder by its full path on this machine.");
  }
  return resolve(value);
}

/** @param {string} path */
async function marker(path) {
  return lstat(path).catch((/** @type {any} */ e) => {
    if (e.code === "ENOENT") return null;
    throw refused(403, "Could not read the repository's Git record.");
  });
}

/** Check the target before Git follows a worktree's record. @param {string} root @param {(path: string, record: boolean) => Promise<string>} allowed */
async function gitFolders(root, allowed) {
  /** A local marker is not consent to contact a network share. @param {string} path */
  const recordFolder = async (path) => {
    if (networkShare(path) !== networkShare(root)) throw refused(403, "The Git record names a different share.");
    return allowed(path, true);
  };
  const dot = join(root, ".git");
  const st = await marker(dot);
  if (!st) return null;
  if (st.isSymbolicLink()) throw refused(403, "A repository's .git cannot be a link.");
  let dir = dot;
  if (!st.isDirectory()) {
    const line = await smallFile(dot, 8192).catch(() => "");
    const record = /^gitdir: ([^\r\n]+)\s*$/.exec(line);
    if (!record) throw refused(400, "Invalid .git file in " + root);
    dir = resolve(root, record[1]);
  }
  if (dir !== dot) dir = await recordFolder(dir);
  const file = join(dir, "commondir");
  if (!(await marker(file))) return { dir, common: dir };
  // A copied .git file still names the original checkout's record. Check both directions.
  const back = (await smallFile(join(dir, "gitdir"), 8192).catch(() => "")).trim();
  if (!back || folderKey(resolve(dir, back)) !== folderKey(dot)) throw refused(409, "The worktree record does not point back to its checkout.");
  const path = (await smallFile(file, 8192).catch(() => "")).trim();
  if (!path) throw refused(400, "Invalid Git common directory in " + root);
  const common = await recordFolder(resolve(dir, path));
  if (folderKey(dirname(dir)) !== folderKey(join(common, "worktrees"))) throw refused(409, "The worktree record belongs to a different repository.");
  return { dir, common };
}

/**
 * @param {{ config: { get: () => any }, memory: { archive?: import("../services/memory/archive.js").Archive | null } }} deps
 */
export function createProjectRepositories({ config, memory }) {
  const archive = () => {
    if (!memory?.archive) throw refused(503, "Project repositories need the memory archive.");
    return memory.archive;
  };

  /** Before asking the filesystem, check the name against the configured roots and their real names.
   * A .git file may have supplied this path. @param {string} path */
  function inBounds(path) {
    const cfg = config.get();
    const roots = Array.isArray(cfg.agentLoop?.roots) ? cfg.agentLoop.roots.map(String).filter(Boolean) : [];
    if (shareKeptOut(cfg, path)) return false;
    const key = folderKey(path);
    const inside = (/** @type {string} */ root) => {
      const k = folderKey(root);
      return key === k || key.startsWith(k.endsWith(sep) ? k : k + sep);
    };
    return !roots.length || roots.some((/** @type {string} */ r) => !folderHung(r) && (inside(r) || inside(realFolder(r))));
  }

  /** A person's folder, including when a linked checkout points elsewhere. @param {string} path */
  async function allowed(path, record = false) {
    const cwd = absolute(path);
    if (!inBounds(cwd)) throw refused(403, "Choose a folder allowed by agentLoop.roots.");
    if (record) {
      // Check every component with lstat before a stat can follow a link named in a repository's records.
      let at = parse(cwd).root;
      for (const part of relative(at, cwd).split(sep)) {
        at = join(at, part);
        const st = await marker(at);
        if (!st?.isDirectory() || st.isSymbolicLink()) throw refused(403, "The Git record needs a directory with no links in its path.");
      }
    }
    const there = await folderThere(cwd);
    if (there === null) throw refused(503, "This folder's drive or share is not answering.");
    if (!there) throw refused(404, "This folder is missing on this machine.");
    const real = await realpath(cwd).catch(() => "");
    const verdict = folderVerdict(config.get(), real, { person: true });
    if (!real || real !== real.trim() || !verdict.ok || folderKey(verdict.root) !== folderKey(real)) {
      throw refused(403, "Choose a folder allowed by agentLoop.roots.");
    }
    return real;
  }

  // Preserve the project's subdirectory in a linked worktree, as projectFolderOf does. Check each record first.
  /** @param {string} cwd */
  async function project(cwd) {
    const cfg = config.get();
    const roots = Array.isArray(cfg.agentLoop?.roots) ? cfg.agentLoop.roots.map(String).filter(Boolean) : [];
    await Promise.all(roots.map((/** @type {string} */ r) => folderThere(r)));
    const root = await allowed(cwd);
    let home = root;
    for (let dir = root, level = 0; level < 64; dir = dirname(dir), level++) {
      const dot = join(dir, ".git");
      const st = await marker(dot);
      if (st) {
        if (st.isFile()) {
          const g = await gitFolders(dir, allowed);
          if (g && g.dir !== g.common && basename(g.common).toLowerCase() === ".git") {
            const mapped = join(dirname(g.common), relative(dir, root));
            home = await allowed(mapped);
            if (folderKey(home) !== folderKey(mapped)) throw refused(409, "The main checkout maps this folder into a different project.");
          }
        }
        break;
      }
      if (dir === dirname(dir) || !inBounds(dirname(dir))) break;
    }
    const projectId = projectIdOf(home);
    /** @type {Selection} */
    const saved = archive().projectRepositories(projectId) ?? { revision: "", home, members: [], excluded: [] };
    if (folderKey(saved.home) !== folderKey(home)) throw refused(409, "A different folder already has this project ID.");
    return { projectId, home, saved, revision: saved.revision || shortHash(folderKey(home), 32) };
  }

  /** @param {string} path @param {Member | null} [parent] */
  async function inspect(path, parent = null) {
    const folder = await allowed(path);
    if (parent && folderKey(folder) !== folderKey(path)) throw refused(403, "The submodule path contains a link.");
    const g = await gitFolders(folder, allowed);
    if (!g) throw refused(400, parent ? "Initialize the submodule locally first: " + folder : "Choose the top folder of a Git checkout, not a bare repository or a subfolder.");
    if (parent && !folderKey(g.common).startsWith(folderKey(join(parent.common, "modules")) + sep)) {
      throw refused(403, "The submodule needs a local Git record under its parent: " + folder);
    }
    const place = await repoPlaceOf(folder);
    if (!place.repo || !place.common || !place.gitDir || folderKey(place.repo) !== folderKey(folder) ||
        folderKey(place.common) !== folderKey(g.common) || folderKey(place.gitDir) !== folderKey(g.dir)) {
      throw refused(409, "Git could not confirm this checkout. Choose its top folder again.");
    }
    if (!place.head) throw refused(409, "The repository needs a first commit before it can have an isolated checkout.");
    const superproject = await git(["rev-parse", "--show-superproject-working-tree"], { cwd: folder });
    if (superproject.code !== 0) throw refused(409, "Git could not check the repository's parent.");
    if (parent) {
      if (!superproject.out || folderKey(superproject.out) !== folderKey(parent.folder)) throw refused(409, "The submodule belongs to a different parent.");
    } else if (superproject.out || g.common.split(sep).some((p, i, a) => p === "modules" && a[i - 1] === ".git")) {
      throw refused(400, "A submodule goes with its parent repository. Choose the parent.");
    }
    const st = await stat(g.common, { bigint: true });
    return { folder, common: g.common, identity: String(st.dev) + ":" + String(st.ino), head: place.head };
  }

  /** @param {string} projectId @param {Selection} selection */
  function view(projectId, { revision, members, excluded }) {
    return { projectId, revision, members: members.map(({ id, folder }) => ({ id, folder })), excluded };
  }

  /** Only inspect saved members on an explicit request. Workspace suggestions remain unprobed.
   * @param {string} cwd @param {boolean} [details] */
  async function read(cwd, details = false) {
    const { projectId, home, saved, revision } = await project(cwd);
    const omit = [...saved.excluded, ...saved.members.map((m) => m.folder)];
    const result = { ...view(projectId, saved), revision, ...await discoverRepositories(home, omit) };
    if (!details) return result;
    const members = await fewAtOnce(saved.members, async (m) => {
      const { id, folder } = m;
      try {
        const { head } = await confirm(m);
        const { heads, current } = await worktreeBranches(folder);
        return { id, folder, head, current, branches: [...heads.keys()] };
      } catch (error) {
        return { id, folder, error: error instanceof Error ? error.message : String(error) };
      }
    });
    return { ...result, members };
  }

  /** @param {{ cwd: string, revision: string, folders: string[], excluded?: string[] }} input */
  async function save({ cwd, revision, folders, excluded = [] }) {
    if (!Array.isArray(folders) || folders.length > 32 || !Array.isArray(excluded) || excluded.length > 256) {
      throw refused(400, "Choose up to 32 repositories and exclude up to 256 suggestions.");
    }
    const { projectId, home, saved, revision: currentRevision } = await project(cwd);
    if (currentRevision !== revision) throw stale();
    const paths = folders.map(absolute);
    const hidden = [...new Map(excluded.map((v) => { const p = absolute(v); return [folderKey(p), p]; })).values()];
    const current = await fewAtOnce(paths, (path) => inspect(path));
    const seen = new Set();
    const members = current.map(({ folder, common, identity }) => {
      const key = folderKey(common);
      if (seen.has(key)) throw refused(400, "Choose only one checkout of each repository.");
      seen.add(key);
      if (hidden.some((p) => folderKey(p) === folderKey(folder))) throw refused(400, "A repository cannot be selected and excluded.");
      const old = saved.members.find((m) => folderKey(m.common) === key && m.identity === identity);
      return { id: old?.id ?? randomUUID(), folder, common, identity };
    });
    const next = { home, revision: randomUUID(), members, excluded: hidden };
    if (!archive().saveProjectRepositories(projectId, saved.revision, next)) throw stale();
    return view(projectId, next);
  }

  /** Recheck the source of a saved checkout even when selection has changed since launch.
   * @param {Member} m @param {Member | null} [parent] */
  async function confirm(m, parent = null) {
    const now = await inspect(m.folder, parent);
    if (folderKey(now.folder) !== folderKey(m.folder) || folderKey(now.common) !== folderKey(m.common) || now.identity !== m.identity) throw stale();
    return now;
  }

  /** @param {string} cwd @param {string} revision @param {string[]} ids */
  async function freeze(cwd, revision, ids) {
    const { projectId, home, saved } = await project(cwd);
    if (!revision || saved.revision !== revision) throw stale();
    if (!Array.isArray(ids) || !ids.length || ids.length > saved.members.length || new Set(ids).size !== ids.length) {
      throw refused(400, "Select the repositories for this run once each.");
    }
    const chosen = ids.map((id) => {
      const m = saved.members.find((member) => member.id === id);
      if (!m) throw stale();
      return m;
    });
    const members = await fewAtOnce(chosen, async (m) => {
      const now = await confirm(m);
      return Object.freeze({ ...m, head: now.head });
    });
    if (archive().projectRepositories(projectId)?.revision !== revision) throw stale();
    return Object.freeze({ home, projectId, revision, members: Object.freeze(members) });
  }
  return { project, read, save, freeze, confirm, submodule: (/** @type {Member} */ parent, /** @type {string} */ path) => inspect(path, parent) };
}
