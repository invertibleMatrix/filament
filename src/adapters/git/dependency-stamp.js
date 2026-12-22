// @ts-check
// The installed packages a check's copy links, their names and times as one hash: the same hash, the same packages.
import { createHash } from "node:crypto";
import { readFile, readdir, realpath, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { DEPENDENCY_DIRS, dependencySources } from "./worktree.js";

/** The files a package manager writes at each install; what else starts with a dot in node_modules is a tool's cache. */
const INSTALL_RECORDS = new Set([".package-lock.json", ".modules.yaml", ".yarn-state.yml", ".yarn-integrity"]);

/** Whether a path lies in an installed packages' folder. @param {string} path */
const installed = (path) => path.split(/[\\/]/).some((p) => DEPENDENCY_DIRS.includes(p) || p === "site-packages");

/**
 * A folder's packages, each with its time; null where one is a link to a project's own folder, whose files can change
 * with nothing here to show it.
 * @param {string} dir @param {(name: string) => boolean} [reads]
 * @returns {Promise<[string, number][] | null>}
 */
async function entriesOf(dir, reads = () => true) {
  const entries = (await readdir(dir, { withFileTypes: true })).filter((e) => reads(e.name));
  const read = await Promise.all(
    entries.map(async (e) => {
      const path = join(dir, e.name);
      if (e.isSymbolicLink() && !installed(await realpath(path))) return null;
      return /** @type {[string, number]} */ ([e.name, (await stat(path)).mtimeMs]);
    }),
  );
  const out = read.filter((x) => x !== null);
  return out.length === read.length ? out.sort((a, b) => (a[0] < b[0] ? -1 : 1)) : null;
}

/** node_modules' packages, those of each scope with them. @param {string} dir */
async function nodePackages(dir) {
  const top = await entriesOf(dir, (name) => !name.startsWith(".") || INSTALL_RECORDS.has(name));
  if (!top) return null;
  const scopes = await Promise.all(top.filter(([name]) => name.startsWith("@")).map(([name]) => entriesOf(join(dir, name))));
  return scopes.includes(null) ? null : [...top, ...scopes];
}

/** A virtualenv's packages; null where one is installed from a folder in place. @param {string} dir */
async function pythonPackages(dir) {
  const libs = [join(dir, "Lib"), ...(await readdir(join(dir, "lib")).catch(() => /** @type {string[]} */ ([]))).map((name) => join(dir, "lib", name))];
  const out = [];
  for (const lib of libs) {
    const site = join(lib, "site-packages");
    const packages = await entriesOf(site, (name) => name !== "__pycache__").catch((e) => {
      if (e?.code === "ENOENT" || e?.code === "ENOTDIR") return [];
      throw e;
    });
    if (!packages) return null;
    for (const [name] of packages) {
      if (name.endsWith(".egg-link") || name.startsWith("__editable__")) return null;
      if (name.endsWith(".pth") && (await readFile(join(site, name), "utf8")).split(/\r?\n/).some((line) => isAbsolute(line.trim()))) return null;
    }
    out.push(packages);
  }
  return out;
}

/**
 * The packages a check's copy of `folder` links (worktree.js `linkDependencies`), as one hash; null where it cannot be
 * told whether they changed.
 * @param {string} repo @param {string} folder @returns {Promise<string | null>}
 */
export async function dependencyStamp(repo, folder) {
  try {
    const hash = createHash("sha256");
    for (const { at, src } of await dependencySources(repo, folder)) {
      const packages = await (at.endsWith("node_modules") ? nodePackages(src) : pythonPackages(src));
      if (!packages) return null;
      hash.update(JSON.stringify([at, src, packages]));
    }
    return hash.digest("hex");
  } catch {
    return null;
  }
}
