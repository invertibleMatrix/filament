// @ts-check
// Codex keeps a login, its settings and every thread in one folder (its CODEX_HOME), and the Codex app lists the threads
// of the person's own. Filament's Codex runs in a folder of its own (app/codex-moved.js), so its threads stay out of
// the app; here is what goes from the person's folder to that one. A thread, as it is next opened there: its rollout
// file, byte for byte, by which Codex goes on in the same thread with its whole history; the person's own stays as it
// is, and is theirs to go on with in the app. And, at each start, what the person set Codex up with. Never a login:
// Codex's tokens change as they are used, so a copy would sign one of the two out.
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { copyFile, mkdir, open, readdir, rm, stat, utimes } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { mayWrite } from "./write-fence.js";
import { replaceFile, replaceFileSync } from "./replace-file.js";

/** The person's own CODEX_HOME. @param {Record<string, string | undefined>} [env] */
export const personalCodexHome = (env = process.env) => String(env.CODEX_HOME || "").trim() || join(homedir(), ".codex");

/** Whether Codex run from this folder shows its threads in the person's app: none given, or the app's own by its path. @param {string | null | undefined} folder */
export const isAppsFolder = (folder) => !folder || [personalCodexHome(), join(homedir(), ".codex")].some((dir) => !relative(resolve(dir), resolve(folder)));

/**
 * The rollout of a thread under the root, by the id its name ends with: the newest dated folders looked in first, four
 * levels at most. Null where none is there; a folder that cannot be read is passed over, and its error thrown only where
 * the rollout is found nowhere else. @param {string} root @param {string} id
 * @returns {Promise<string | null>}
 */
export async function rolloutOf(root, id) {
  const end = `-${id}.jsonl`;
  /** @type {any} */
  let failed = null;
  /** @param {string} dir @param {number} depth @returns {Promise<string | null>} */
  const walk = async (dir, depth) => {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (/** @type {any} */ e) {
      if (e?.code !== "ENOENT") failed ??= e;
      return null;
    }
    const file = entries.find((e) => e.isFile() && e.name.endsWith(end));
    if (file) return join(dir, file.name);
    if (depth >= 4) return null;
    for (const d of entries.filter((e) => e.isDirectory()).sort((a, b) => b.name.localeCompare(a.name))) {
      const found = await walk(join(dir, d.name), depth + 1);
      if (found) return found;
    }
    return null;
  };
  const found = await walk(root, 0);
  if (!found && failed) throw failed;
  return found;
}

/** The most of a rollout's first line read for the thread it was forked from: it holds Codex's own instructions too. */
const HEAD_BYTES = 4 << 20;
/** The thread a rollout was forked from, whose own rollout it reads its first turns from; null for none. @param {string} file */
async function forkedFrom(file) {
  let head = "";
  for await (const part of createReadStream(file, { encoding: "utf8", end: HEAD_BYTES })) {
    const at = part.indexOf("\n");
    head += at < 0 ? part : part.slice(0, at);
    if (at >= 0) break;
  }
  try {
    const from = JSON.parse(head)?.payload?.forked_from_id;
    return typeof from === "string" && from ? from : null;
  } catch {
    return null;
  }
}

/** A copied rollout cut after its last whole line, as the app may be writing the next one, and on the disk. @param {string} file */
async function wholeLines(file) {
  const f = await open(file, "r+");
  try {
    const { size } = await f.stat();
    const buf = Buffer.alloc(64 << 10);
    for (let end = size; end > 0; ) {
      const from = Math.max(0, end - buf.length);
      const { bytesRead } = await f.read(buf, 0, end - from, from);
      const at = buf.subarray(0, bytesRead).lastIndexOf(10);
      if (at >= 0) {
        if (from + at + 1 < size) await f.truncate(from + at + 1);
        break;
      }
      end = from;
    }
    // Before it is put in place: one there is never copied again, so a crash must not leave it empty.
    await f.sync();
  } finally {
    await f.close();
  }
}

/** Where a rollout stands under a `sessions` folder: by the day its name begins with, as Codex files them. @param {string} name */
const datedPath = (name) => join(.../** @type {string[]} */ (/^rollout-(\d{4})-(\d\d)-(\d\d)T/.exec(name)?.slice(1) ?? []), name);

/** The copies being made, by their files. @type {Map<string, Promise<void>>} */
const copying = new Map();
/**
 * A rollout copied to its place, once however many ask for it at the same time: a chat and a fork of its may both open.
 * One there by then stands: the thread may have gone on in it. @param {string} source @param {string} file
 */
function copied(source, file) {
  const place = async () => {
    if (existsSync(file)) return;
    mayWrite();
    await mkdir(dirname(file), { recursive: true });
    const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
    try {
      await copyFile(source, tmp);
      await wholeLines(tmp);
      const { atime, mtime } = await stat(source);
      await utimes(tmp, atime, mtime);
      await replaceFile(tmp, file);
    } catch (e) {
      await rm(tmp, { force: true }).catch(() => {});
      throw e;
    }
  };
  const at = resolve(file);
  const now = copying.get(at) ?? place().finally(() => copying.delete(at));
  copying.set(at, now);
  return now;
}

/**
 * A thread's rollout brought into a CODEX_HOME that has none of it, from the first of the others that does, and those of
 * the threads it was forked from. One that is there is never touched: the thread has gone on there.
 * @param {{ id: string, home: string, from: readonly string[] }} o  each a CODEX_HOME
 * @returns {Promise<string[]>}  the threads brought
 */
export async function bringRollout({ id, home, from }) {
  /** @type {string[]} */
  const brought = [];
  const seen = new Set();
  for (let at = /** @type {string | null} */ (id); at && !seen.has(at); ) {
    seen.add(at);
    let file = await rolloutOf(join(home, "sessions"), at);
    if (!file) {
      let source = null;
      for (const dir of from) {
        if (!relative(resolve(home), resolve(dir))) continue;
        source = (await rolloutOf(join(dir, "sessions"), at)) || (await rolloutOf(join(dir, "archived_sessions"), at));
        if (source) break;
      }
      if (!source) break;
      file = join(home, "sessions", datedPath(basename(source)));
      await copied(source, file);
      brought.push(at);
    }
    at = await forkedFrom(file);
  }
  return brought;
}

/** What the person sets Codex up with, carried as files: its config, their variables for it, their instructions and their hooks. */
const FILES = Object.freeze(["config.toml", ".env", "AGENTS.md", "AGENTS.override.md", "hooks.json"]);
/** …and as folders, what stands in each: a folder linked, so a change there is a change here, and a file copied. */
const FOLDERS = Object.freeze(["skills", "prompts", "rules", "agents", join("plugins", "cache")]);
/** The record of what was carried, in the folder it was carried to. */
const RECORD = "filament-carried.json";

/** @param {string | Buffer} data */
const hashOf = (data) => createHash("sha256").update(data).digest("hex");
/** @param {string} path */
const linkAt = (path) => {
  try {
    return lstatSync(path).isSymbolicLink() ? readlinkSync(path) : null;
  } catch {
    return null;
  }
};
/** @param {string} dir */
const namesIn = (dir) => {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};

/**
 * Codex's config as it goes into another folder. The trust the person gave their own hooks names the file they are in by
 * its path (`[hooks.state."<folder>/hooks.json:…"]`), so it is said of the copy. A file it names from its own folder is
 * named whole: Codex does not start where one is missing. And where this folder's login is kept in a file, a config that
 * has Codex look for logins in the system's keyring alone has it look in both, or it would find nobody signed in.
 * @param {string} text @param {string} from @param {string} home
 */
function configFor(text, from, home) {
  const esc = (/** @type {string} */ s) => s.replace(/\\/g, "\\\\");
  const win = process.platform === "win32";
  const logins = existsSync(join(home, "auth.json")) ? text.replace(/^([ \t]*cli_auth_credentials_store[ \t]*=[ \t]*)(["'])keyring\2/m, '$1"auto"') : text;
  const files = logins.replace(/\b(\w+_(?:file|json)[ \t]*=[ \t]*)(?:"([^"\n]+)"|'([^'\n]+)')/g, (said, key, basic, literal) => {
    const path = literal ?? basic.replace(/\\\\/g, "\\");
    return isAbsolute(path) || !existsSync(join(from, path)) ? said : key + JSON.stringify(join(from, path));
  });
  return files.replace(/^[ \t]*\[hooks\.state\.[^\n]*/gm, (line) => {
    for (const [was, now] of [[esc(from), esc(home)], [from, home]]) {
      const at = (win ? line.toLowerCase() : line).indexOf(win ? was.toLowerCase() : was);
      if (at >= 0) return line.slice(0, at) + now + line.slice(at + was.length);
    }
    return line;
  });
}

/**
 * What the person set their Codex up with, carried into Filament's own folder for it before Codex starts there: each file
 * copied where theirs changed since it last was (Codex writes in its config too: its own words there stand until then),
 * and taken away once theirs is gone; each skill, prompt, rule, agent and plugin linked, or copied where it is a file,
 * where the folder has none of that name. What could not be carried is said, and Codex starts without it.
 * @param {{ from: string, home: string }} o  the person's CODEX_HOME, and Filament's @returns {{ problems: string[] }}
 */
export function carryCodexHome({ from, home }) {
  /** @type {string[]} */
  const problems = [];
  if (!relative(resolve(from), resolve(home))) return { problems };
  const record = join(home, RECORD);
  /** @type {Record<string, string>} */
  let had = {};
  try {
    const j = JSON.parse(readFileSync(record, "utf8"));
    if (j?.files && typeof j.files === "object") had = j.files;
  } catch {}
  /** @type {Record<string, string>} */
  const has = {};
  /** @param {string} name @param {() => void} act */
  const trying = (name, act) => {
    try {
      act();
    } catch (/** @type {any} */ e) {
      problems.push(`${name}: ${String(e?.message || e).slice(0, 160)}`);
      if (had[name]) has[name] = had[name];
    }
  };
  /** @param {string} name  a file under both folders */
  const file = (name) =>
    trying(name, () => {
      /** @type {Buffer | null} */
      let theirs = null;
      try {
        theirs = readFileSync(join(from, name));
      } catch (/** @type {any} */ e) {
        if (e?.code !== "ENOENT") throw e;
      }
      const ours = join(home, name);
      if (!theirs) {
        if (had[name]) unlinkIfThere(ours);
        return;
      }
      const hash = hashOf(theirs);
      if (had[name] !== hash || !existsSync(ours)) {
        const tmp = `${ours}.${randomBytes(4).toString("hex")}.tmp`;
        writeFileSync(tmp, name === "config.toml" ? configFor(theirs.toString("utf8"), from, home) : theirs, { mode: 0o600, flush: true });
        replaceFileSync(tmp, ours);
      }
      has[name] = hash;
    });
  mkdirSync(home, { recursive: true });
  for (const name of FILES) file(name);
  for (const folder of FOLDERS) {
    const theirs = join(from, folder), ours = join(home, folder);
    for (const e of namesIn(ours)) {
      const to = linkAt(join(ours, e.name));
      // A link of ours to one of theirs that is gone.
      if (to && !relative(resolve(theirs), dirname(resolve(ours, to))) && !existsSync(join(theirs, e.name))) trying(join(folder, e.name), () => unlinkSync(join(ours, e.name)));
    }
    for (const name of Object.keys(had)) if (dirname(name) === folder && !existsSync(join(from, name))) file(name);
    for (const e of namesIn(theirs)) {
      // Codex writes its own skills there itself, in each folder it runs in.
      if (e.name.startsWith(".")) continue;
      const name = join(folder, e.name);
      const there = existsSync(join(home, name));
      if (e.isFile() ? there && !had[name] : there || linkAt(join(home, name))) continue;
      trying(folder, () => mkdirSync(ours, { recursive: true }));
      if (e.isFile()) file(name);
      else trying(name, () => symlinkSync(join(theirs, e.name), join(home, name), "junction"));
    }
  }
  if (JSON.stringify(has) !== JSON.stringify(had)) trying(RECORD, () => {
    const tmp = `${record}.${randomBytes(4).toString("hex")}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, files: has }, null, 1), { flush: true });
    replaceFileSync(tmp, record);
  });
  return { problems };
}
/** @param {string} path */
function unlinkIfThere(path) {
  try {
    unlinkSync(path);
  } catch (/** @type {any} */ e) {
    if (e?.code !== "ENOENT") throw e;
  }
}
