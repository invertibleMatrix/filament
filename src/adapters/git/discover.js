// @ts-check
// The repository picker, on demand. A suggestion can be a path written by someone else.
// Do not run git, follow a link, or even stat a path from a workspace file here.
import { lstat, open, opendir, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fewAtOnce } from "../../core/at-once.js";

const SKIP = new Set(["node_modules", "vendor", "target", "dist", "build", "obj", "bin"]);
const ENTRIES = 4096, FOLDERS = 256, WORKSPACES = 8, FILE_BYTES = 256 * 1024;

/** @param {string} folder */
export const folderKey = (folder) => process.platform === "win32" ? resolve(folder).toLowerCase() : resolve(folder);

/** Read only a small regular file, never an unbounded stream. @param {string} path @param {number} limit */
export async function smallFile(path, limit) {
  const st = await lstat(path);
  if (!st.isFile() || st.size > limit) throw new Error("not a small regular file");
  const f = await open(path, "r");
  try {
    const opened = await f.stat();
    if (opened.dev !== st.dev || opened.ino !== st.ino || !opened.isFile()) throw new Error("file changed");
    const data = Buffer.alloc(limit + 1);
    let at = 0;
    while (at <= limit) {
      const { bytesRead } = await f.read(data, at, data.length - at, at);
      if (!bytesRead) return data.toString("utf8", 0, at);
      at += bytesRead;
    }
    throw new Error("file too large");
  } finally {
    await f.close();
  }
}

/** JSON with comments and trailing commas. Leave strings to JSON.parse. @param {string} text */
function workspaceFolders(text) {
  let json = "", comma = -1;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n" && text[i] !== "\r") i++;
      json += " ";
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) throw new Error("unfinished comment");
      i = end + 1;
      json += " ";
    } else if (c === '"') {
      const start = i;
      while (++i < text.length && text[i] !== '"') if (text[i] === "\\") i++;
      json += text.slice(start, i + 1);
      comma = -1;
    } else {
      if ((c === "}" || c === "]") && comma >= 0) json = json.slice(0, comma);
      if (!/\s/.test(c)) comma = c === "," ? json.length : -1;
      json += c;
    }
  }
  const { folders } = JSON.parse(json);
  if (!Array.isArray(folders)) throw new Error("no folders");
  return folders;
}

/** A git marker, including a linked worktree or a submodule. @param {string} dir */
async function marked(dir) {
  const st = await lstat(join(dir, ".git")).catch((/** @type {any} */ e) => {
    if (e.code !== "ENOENT") throw e;
    return null;
  });
  return !!st && (st.isDirectory() || st.isFile());
}

/**
 * The folder and its children, one step further inside plain directories. The caller has fenced and resolved root.
 * @param {string} root @param {string[]} omit
 */
export async function discoverRepositories(root, omit = []) {
  const seen = new Set(omit.map(folderKey));
  /** @type {{ folder: string, workspace: string | null }[]} */
  const suggestions = [];
  /** @type {string[]} */
  const warnings = [];
  /** @type {string[]} */
  const files = [];
  let left = ENTRIES, remaining = FOLDERS, truncated = false;
  /** @param {string} folder @param {string | null} [workspace] */
  function add(folder, workspace = null) {
    if (seen.has(folderKey(folder))) return;
    if (suggestions.length >= FOLDERS) { truncated = true; return; }
    seen.add(folderKey(folder));
    suggestions.push({ folder, workspace });
  }
  /** @param {string} dir @param {boolean} scan */
  async function children(dir, scan) {
    /** @type {string[]} */
    const dirs = [];
    for await (const entry of await opendir(dir)) {
      if (left-- <= 0) { truncated = true; break; }
      const name = entry.name;
      if (entry.isSymbolicLink() || /[\0\r\n]/.test(name)) continue;
      if (dir === root && entry.isFile() && name.toLowerCase().endsWith(".code-workspace")) {
        if (files.length < WORKSPACES) files.push(name);
        else truncated = true;
      }
      if (!scan || !entry.isDirectory() || name.startsWith(".") || SKIP.has(name.toLowerCase())) continue;
      if (remaining-- <= 0) { truncated = true; continue; }
      dirs.push(join(dir, name));
    }
    return dirs.sort();
  }
  const top = await marked(root);
  if (top) add(root);
  let dirs = await children(root, !top);
  for (let depth = 1; depth <= 2 && dirs.length; depth++) {
    const markers = await fewAtOnce(dirs, async (dir) => {
      try {
        if (folderKey(await realpath(dir)) !== folderKey(dir)) return null;
        return await marked(dir);
      } catch {
        return null;
      }
    });
    const next = [];
    for (const [i, dir] of dirs.entries()) {
      if (markers[i]) add(dir);
      else if (markers[i] === false && depth === 1 && left > 0 && remaining > 0) {
        try { next.push(...await children(dir, true)); } catch { warnings.push("Could not list " + dir); }
      }
    }
    dirs = next;
  }
  for (const name of files.sort()) {
    try {
      const entries = workspaceFolders(await smallFile(join(root, name), FILE_BYTES));
      if (entries.length > FOLDERS) truncated = true;
      for (const entry of entries.slice(0, FOLDERS)) {
        const p = entry?.path;
        if (typeof p !== "string" || !p.trim() || /[\0\r\n]/.test(p) || p.length > 4096) continue;
        const folder = resolve(root, p);
        if (folderKey(folder) !== folderKey(root)) add(folder, name);
      }
    } catch {
      warnings.push("Could not read folders in " + name);
    }
  }
  return { suggestions, warnings, truncated };
}
