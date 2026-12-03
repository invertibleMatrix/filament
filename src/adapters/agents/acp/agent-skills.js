// @ts-check
// The skills a coding agent's own program reads by itself, where they share its budget for its servers' tools
// (Antigravity: probed offline on agy 1.5.15, scripts/parity-probe.mjs `budget` — it fills one budget with its servers'
// tools and its skills, its own built-in ones among them, the lightest first; a tool past it is left out unseen, a skill
// listed by its name alone). Read from the folders its limits name (core/tool-limits.js `budget.skills`), each as its
// prompt lists it (the probe's line: `- <name> (<path>): <description>`) and weighed as it weighs it: what the session's split of the
// budget leaves its tools is the budget less these (http/mcp.js `splitFor`, s6 g-agy), so every tool and every skill
// reaches its model whole.

import { closeSync, openSync, readFileSync, readSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { listedLine, parseSkillFile } from "../../../core/skill-file.js";

/** How near a read a file's last change may be and its stat still stand for it (past FAT's 2 s coarse clock). */
const RACY_MS = 3_000;
/** @param {import("node:fs").Stats} st */
const statKey = (st) => `${st.size}:${st.mtimeMs}:${st.ctimeMs}:${st.ino}`;
/** @param {import("node:fs").Stats} st @param {number} at */
const statStands = (st, at) => Math.max(st.mtimeMs, st.ctimeMs) <= at - RACY_MS;

/** The first bytes of a SKILL.md read for its front matter; the whole file where its front matter runs past them. */
const HEAD_BYTES = 16_384;
const DIR_CACHE_MAX = 128;
const SKILL_CACHE_MAX = 512;

/** Cached sorted folder listings, keyed by folder path and directory stat while it stands. @type {Map<string, { key: string, names: string[] }>} */
const dirCache = new Map();
/** Cached parsed SKILL.md front-matter fields, keyed by file path and stat while it stands. @type {Map<string, { key: string, parsed: { name: string, description: string } | null }>} */
const skillCache = new Map();

/** @template V @param {Map<string, V>} map @param {string} k @param {V} v @param {number} max */
function cachePut(map, k, v, max) {
  map.delete(k);
  map.set(k, v);
  if (map.size > max) map.delete(/** @type {string} */ (map.keys().next().value));
}

/** A file's front matter, from its first bytes, or the whole file where it runs past them. @param {string} path */
function frontOf(path) {
  const fd = openSync(path, "r");
  let head = "";
  let whole = false;
  try {
    const buf = Buffer.alloc(HEAD_BYTES);
    const got = readSync(fd, buf, 0, HEAD_BYTES, 0);
    head = buf.subarray(0, got).toString("utf8");
    whole = got < HEAD_BYTES;
  } finally {
    closeSync(fd);
  }
  const start = head.replace(/^\uFEFF/, "");
  return !whole && /^---\r?\n/.test(start) && !/^---\r?\n[\s\S]*?\r?\n---/.test(start) ? readFileSync(path, "utf8") : head;
}

/** Sorted entry names of `folder`, stat-cached while the folder stands. @param {string} folder @returns {string[] | null} */
function folderNames(folder) {
  let st;
  try {
    st = statSync(folder);
  } catch {
    return null;
  }
  if (!st.isDirectory()) return null;
  const key = statKey(st);
  const hit = dirCache.get(folder);
  if (hit && hit.key === key) {
    cachePut(dirCache, folder, hit, DIR_CACHE_MAX);
    return hit.names;
  }
  let names;
  try {
    names = readdirSync(folder).sort();
  } catch {
    return null;
  }
  if (statStands(st, Date.now())) cachePut(dirCache, folder, { key, names }, DIR_CACHE_MAX);
  else dirCache.delete(folder);
  return names;
}

/** Front-matter name and description of a SKILL.md, stat-cached while the file stands; null if missing or lacking front matter. @param {string} path @param {string} entry */
function parsedSkill(path, entry) {
  let st;
  try {
    st = statSync(path);
  } catch {
    return null;
  }
  if (!st.isFile()) return null;
  const key = statKey(st);
  const hit = skillCache.get(path);
  if (hit && hit.key === key) {
    cachePut(skillCache, path, hit, SKILL_CACHE_MAX);
    return hit.parsed;
  }
  let text = "";
  try {
    text = frontOf(path);
  } catch {
    return null;
  }
  let parsed = null;
  if (/^\uFEFF?---\r?\n/.test(text)) {
    const { meta } = parseSkillFile(text);
    const named = Array.isArray(meta.name) ? meta.name[0] : meta.name;
    const said = Array.isArray(meta.description) ? meta.description.join(", ") : meta.description;
    parsed = { name: String(named || entry).trim(), description: String(said ?? "").trim() };
  }
  if (statStands(st, Date.now())) cachePut(skillCache, path, { key, parsed }, SKILL_CACHE_MAX);
  else skillCache.delete(path);
  return parsed;
}

/**
 * The folders a session's agent reads its skills from, its limits' patterns made the session's: `<workspace>` its
 * folder, `<added folder>` each of its added folders, `<gemini-dir>` and `<app-data-dir>` its program's. A pattern
 * whose place the session does not name is none.
 * @param {readonly string[]} patterns
 * @param {{ cwd: string, added?: readonly string[], geminiDir?: string | null, appDataDir?: string | null }} at
 */
export function skillFolders(patterns, { cwd, added = [], geminiDir = null, appDataDir = null }) {
  /** @type {string[]} */
  const out = [];
  for (const p of patterns) {
    if (p.includes("<app-data-dir>") && !appDataDir) continue;
    const rest = (/** @type {string} */ s) => s.replace("<app-data-dir>", String(appDataDir)).split("/").filter(Boolean);
    if (p.startsWith("<workspace>/")) out.push(resolve(cwd, ...rest(p.slice("<workspace>/".length))));
    else if (p.startsWith("<added folder>/")) for (const a of added) out.push(resolve(a, ...rest(p.slice("<added folder>/".length))));
    else if (p.startsWith("<gemini-dir>/") && geminiDir) out.push(resolve(geminiDir, ...rest(p.slice("<gemini-dir>/".length))));
  }
  return [...new Set(out)];
}

/**
 * Each skill a session's agent reads by itself, where they share its budget for its servers' tools: in each of its
 * folders (`skillFolders`), each folder of it that holds a SKILL.md with front matter (one without is left out, as agy
 * does), by the name its front matter gives, else its folder's; its line as its program's prompt lists it, and what it
 * weighs of the budget (`bytes`: its line's and `perLine` more). `bytes`: all of them. Null where its program's skills
 * take none of its budget, or no probe said where it reads them.
 * @param {import("../../../core/tool-limits.js").ToolLimits | null | undefined} limits
 * @param {{ cwd: string, added?: readonly string[], geminiDir?: string | null, appDataDir?: string | null }} at
 * @returns {{ skills: { name: string, path: string, bytes: number }[], bytes: number } | null}
 */
export function agentSkills(limits, at) {
  const kept = limits?.budget?.sharedWithSkills ? limits.budget.skills : null;
  if (!kept) return null;
  /** @type {{ name: string, path: string, bytes: number }[]} */
  const skills = [];
  for (const folder of skillFolders(kept.folders, at)) {
    const names = folderNames(folder);
    if (!names) continue;
    for (const entry of names) {
      const path = join(folder, entry, "SKILL.md");
      const parsed = parsedSkill(path, entry);
      if (!parsed) continue;
      const { name, description } = parsed;
      skills.push({ name, path, bytes: Buffer.byteLength(listedLine(kept.line, { name, path, description })) + kept.perLine });
    }
  }
  return { skills, bytes: skills.reduce((n, s) => n + s.bytes, 0) };
}
