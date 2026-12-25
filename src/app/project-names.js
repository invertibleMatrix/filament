// @ts-check
// What this machine's projects are known by on the person's others (app/memory-sync.js): a repository by its address and
// the project's place in it; one with no remote by its first commit, its folder's name and the place, since projects made
// from one template share a first commit; and by what a chat's move between two machines named it. One whose folder is not
// here now, or that git does not answer for, has no names for the moment: it is told to nobody, and nothing is taken into it.
import { readFile, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { firstCommit, folderThere, remoteKey, remoteRead } from "../adapters/git/inspect.js";
import { networkShare } from "./agent/turn.js";

/** @typedef {import("./memory-sync.js").ProjectNames} ProjectNames */

/** How long a folder that did not answer is left alone. */
const AWAY_MS = 60_000;
/** How many folders are read at once. */
const LANES = 4;

/** A host that is another machine's own on each: this computer by its name to itself. */
const ITSELF = /^(localhost|127\.[\d.]+|0\.0\.0\.0|\[::1?\])$/;
/**
 * A repository's address as every machine writes it, or null: a folder's path, or a server on this computer, is another
 * one on each. @param {string} url @returns {string | null}
 */
export function addressOf(url) {
  const key = remoteKey(url);
  if (!key || /\s/.test(key) || /^[./~]/.test(key) || /^[a-z]:/.test(key) || !/^[^/]+\/./.test(key)) return null;
  return ITSELF.test(key.slice(0, key.indexOf("/"))) ? null : key;
}

/**
 * The repository a folder is in, its own or one above it: its top folder, and the config file its remotes are in, which a
 * worktree and a submodule have elsewhere. Null for none. @param {string} folder @returns {Promise<{ top: string, config: string } | null>}
 */
async function repositoryOf(folder) {
  for (let at = folder; ; at = dirname(at)) {
    const dot = join(at, ".git");
    const is = await stat(dot).catch(() => null);
    if (is?.isDirectory()) return { top: at, config: join(dot, "config") };
    if (is) {
      const dir = resolve(at, /^gitdir:\s*(.+)$/m.exec(await readFile(dot, "utf8"))?.[1]?.trim() ?? ".git");
      const common = await readFile(join(dir, "commondir"), "utf8").then((t) => resolve(dir, t.trim()), () => dir);
      return { top: at, config: join(common, "config") };
    }
    if (dirname(at) === at) return null;
  }
}

/** @param {{ now?: () => number, there?: typeof folderThere, remote?: typeof remoteRead, first?: typeof firstCommit }} [o] */
export function createProjectNames({ now = Date.now, there = folderThere, remote = remoteRead, first = firstCommit } = {}) {
  /** Each repository's address and first commit, git asked for them once until its config file is another. @type {Map<string, { config: string, address: string | null, root: string | null }>} */
  const kept = new Map();
  /** Folders that did not answer, and until when they are left alone. @type {Map<string, number>} */
  const away = new Map();
  /** Those read now, each once however many ask. @type {Map<string, Promise<Named | null>>} */
  const reading = new Map();
  /** @typedef {{ git: string | null, root: string | null }} Named */
  /** @param {string} cwd @returns {Promise<Named | null>}  null where it does not answer, or is not there */
  const read = async (cwd) => {
    const is = await there(cwd);
    if (!is) {
      if (is === null) away.set(cwd, now() + AWAY_MS);
      return null;
    }
    const repo = await repositoryOf(cwd);
    if (!repo) return { git: null, root: null };
    const at = await stat(repo.config).then((x) => `${repo.config} ${x.mtimeMs} ${x.size}`, () => repo.config);
    let its = kept.get(repo.top);
    if (its?.config !== at) {
      const r = await remote(repo.top);
      if (r.unread) return null;
      its = { config: at, address: r.remote ? addressOf(r.remote.url) : null, root: null };
      kept.set(repo.top, its);
    }
    // One with no commit yet has none till its first.
    if (!its.address && !its.root) {
      const root = await first(repo.top);
      if (root === undefined) return null;
      its.root = root;
    }
    const place = relative(repo.top, cwd).split(sep).join("/").toLowerCase();
    const key = its.address ?? (its.root && `${its.root}/${basename(repo.top).toLowerCase()}`);
    const whole = key && place ? `${key}#${place}` : key;
    return its.address ? { git: whole, root: null } : { git: null, root: whole };
  };
  /** @param {string} cwd */
  const readOnce = (cwd) => {
    if (!isAbsolute(cwd) || networkShare(cwd) || (away.get(cwd) ?? 0) > now()) return null;
    away.delete(cwd);
    const p = reading.get(cwd) ?? read(cwd).catch(() => null).finally(() => reading.delete(cwd));
    reading.set(cwd, p);
    return p;
  };
  return {
    /**
     * What each of these projects is known by; none for one that cannot be read now.
     * @param {{ id: string, cwd: string }[]} projects @param {(id: string) => string[]} named  what a move named one
     * @returns {Promise<Map<string, ProjectNames>>}
     */
    async of(projects, named) {
      /** @type {Map<string, Named>} */
      const got = new Map();
      const left = [...projects];
      const lane = async () => {
        for (let p = left.shift(); p; p = left.shift()) {
          const is = await readOnce(p.cwd);
          if (is) got.set(p.id, is);
        }
      };
      await Promise.all(Array.from({ length: LANES }, lane));
      // In the projects' order, whichever answered first: what they are known by is compared with what it was.
      return new Map(projects.flatMap((p) => (got.has(p.id) ? [[p.id, { .../** @type {Named} */ (got.get(p.id)), names: named(p.id) }]] : [])));
    },
  };
}
