// @ts-check
// The files by which git and gh, in any program Filament started, find the person's accounts (core/git-logins.js), in
// `git-logins` in Filament's data folder while it runs: git's settings, named to it by its environment, so an account
// added later reaches a program that runs already; where git's helper asks for a login; and for gh a configuration
// folder an account, with the person's own `config.yml` beside the logins; and the name an account commits under, for a
// folder where git has none. gh takes a token from its environment or
// from this file alone, and an environment keeps the one a program started with, which runs out. Removed as Filament
// stops: gh's logins are plain in them, as gh itself keeps them where no keychain is.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RUNTIME } from "../../core/runtime.js";
import { configText, ghHosts, loginSettings, nameText } from "../../core/git-logins.js";
import { removeTreeSync, tryRemoveFileSync } from "../../files/remove-tree.js";
import { replaceFileSync } from "../../files/replace-file.js";

/** The helper git runs. */
export const LOGIN_HELPER = fileURLToPath(new URL("./login-helper.js", import.meta.url));

/** A word as sh takes it whole; git runs a helper's command through sh, on Windows too. @param {string} p */
const shQuoted = (p) => `'${p.replace(/'/g, `'\\''`)}'`;

/** Where the person's own gh keeps its configuration. @param {Record<string, string | undefined>} env @param {string} platform */
export const ghConfigDir = (env, platform) => env.GH_CONFIG_DIR || (env.XDG_CONFIG_HOME ? join(env.XDG_CONFIG_HOME, "gh") : platform === "win32" && env.APPDATA ? join(env.APPDATA, "GitHub CLI") : join(homedir(), ".config", "gh"));

/** The folder gh works by as one account (`id`): the login it has at each host. @typedef {{ id: string, hosts: readonly { host: string, login: string, token: string }[] }} GhLogin */

/**
 * @param {{ dir: string, runtime?: import("../../core/runtime.js").Runtime, helper?: string, platform?: string, env?: Record<string, string | undefined> }} o
 *   `env`: Filament's own, which says where the person's gh keeps its configuration
 */
export function createLoginFiles({ dir, runtime = RUNTIME, helper = LOGIN_HELPER, platform = process.platform, env = process.env }) {
  const at = { settings: join(dir, "logins.gitconfig"), door: join(dir, "door.json"), gh: join(dir, "gh"), names: join(dir, "names") };
  const slashed = (/** @type {string} */ p) => (platform === "win32" ? p.replaceAll("\\", "/") : p);
  const command = `!${runtime.electron ? "ELECTRON_RUN_AS_NODE=1 " : ""}${[runtime.execPath, helper, at.door].map((p) => shQuoted(slashed(p))).join(" ")}`;
  /** The files written, that go once they are not wanted. @type {Set<string>} */
  const held = new Set();

  /** A file as it should stand: read, as a program may have written its own word in it (`gh auth logout`). @param {string} file @param {string} text */
  function keep(file, text) {
    held.add(file);
    try {
      if (readFileSync(file, "utf8") === text) return;
    } catch {}
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      writeFileSync(tmp, text, { mode: 0o600, flush: true });
      replaceFileSync(tmp, file);
    } catch (e) {
      tryRemoveFileSync(tmp);
      throw e;
    }
  }
  const fileName = (/** @type {string} */ id) => id.replace(/[^\w.-]/g, "_");
  /** An account's configuration folder for gh. @param {string} id */
  const ghDir = (id) => join(at.gh, fileName(id));
  /** The file with the name an account commits under. @param {string} id */
  const nameFile = (id) => slashed(join(at.names, fileName(id)));
  /** A file of the person's own gh. @param {string} name */
  const ghOwn = (name) => {
    try {
      return readFileSync(join(ghConfigDir(env, platform), name), "utf8");
    } catch {
      return "";
    }
  };
  /** The person's own gh settings, their aliases among them, said to be of gh's newest form so it moves nothing. */
  function ghSettings() {
    const own = ghOwn("config.yml");
    return /^version\s*:/m.test(own) ? own : `version: "1"\n${own}`;
  }

  return {
    /** git's settings file, slashes forward: git reads a `\` in one as an escape's start. */
    settingsFile: slashed(at.settings),
    ghDir,
    nameFile,
    /** What git is told, as settings of its own, for a program that may not read the file. @param {readonly string[]} hosts @param {readonly { host: string, path: string, from: readonly string[] }[]} https */
    settings: (hosts, https) => loginSettings({ hosts, helper: command, https }),
    /**
     * The files as they should stand now. `door`: where the helper asks. `gh`: gh's folders.
     * `names`: the accounts whose name git may commit under, and `system` git's own system settings, read with one.
     * @param {{ door: string, hosts: readonly string[], https: readonly { host: string, path: string, from: readonly string[] }[], gh: readonly GhLogin[],
     *   names?: readonly { id: string, name: string, email: string }[], system?: readonly string[] }} o
     */
    write({ door, hosts, https, gh, names = [], system = [] }) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      keep(at.door, JSON.stringify({ at: door }));
      keep(at.settings, configText(loginSettings({ hosts, helper: command, https })));
      const [settings, own] = gh.length ? [ghSettings(), ghOwn("hosts.yml")] : ["", ""];
      const wanted = new Set([at.door, at.settings]);
      const put = (/** @type {string} */ file, /** @type {string} */ text) => (wanted.add(file), keep(file, text));
      for (const a of gh) {
        const d = ghDir(a.id);
        mkdirSync(d, { recursive: true, mode: 0o700 });
        put(join(d, "config.yml"), settings);
        put(join(d, "hosts.yml"), ghHosts(a.hosts, own));
      }
      if (names.length) mkdirSync(at.names, { recursive: true, mode: 0o700 });
      for (const a of names) put(join(at.names, fileName(a.id)), nameText(a, system));
      for (const file of held) if (!wanted.has(file)) (tryRemoveFileSync(file), held.delete(file));
    },
    /** All of it gone: Filament stops, or no account is left. */
    remove() {
      held.clear();
      try {
        removeTreeSync(dir);
      } catch {}
    },
  };
}
