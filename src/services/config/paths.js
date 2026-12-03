// @ts-check
// Lightweight data-folder and port resolution with zero runtime/schema/adapter dependencies, so CLI commands
// (`--version`, `--help`, `where`, `print-key`) and the Electron main process boot without loading the config store,
// schema, pricing tables, or agent discovery modules.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Filament's own folder: the checkout, or the installed app's `resources/app`. */
const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/** Default port when running the installed app (`CONFIG_SCHEMA.server.port.default`). */
export const DEFAULT_PORT = 20300;

/** The port a checkout's data folder starts with, beside the installed app's 20300 (the owner's of 10-28). */
export const DEV_PORT = 20301;

/**
 * Whether this Filament runs from a git checkout: its own folder holds `.git` (a folder, or a worktree's file). The
 * installed app's holds none.
 * @param {string} [root]
 */
export const isCheckout = (root = ROOT) => existsSync(join(root, ".git"));

/**
 * Filament's folder in the user's application-data folder — `%APPDATA%\Filament` on Windows, the XDG config folder's
 * `filament` elsewhere: the installed app's. `dev`: `Filament-dev` (`filament-dev`) beside it, a checkout's.
 * @param {{ dev?: boolean }} [o]
 */
export function appDataDir({ dev = false } = {}) {
  const tail = dev ? "-dev" : "";
  return process.platform === "win32"
    ? join(process.env.APPDATA || process.env.USERPROFILE || ".", `Filament${tail}`)
    : join(process.env.XDG_CONFIG_HOME || join(process.env.HOME || ".", ".config"), `filament${tail}`);
}

/**
 * The data folder: the one given, `FILAMENT_DATA_DIR`, else Filament's in the user's application-data folder — the
 * dev one when run from a checkout, so a Filament being worked on never opens the installed app's chats, memory and
 * keys (see `appDataDir`).
 * @param {string | null} [explicit] @param {{ checkout?: boolean }} [o]
 */
export function resolveDataDir(explicit, { checkout = isCheckout() } = {}) {
  if (explicit) return explicit;
  if (process.env.FILAMENT_DATA_DIR) return process.env.FILAMENT_DATA_DIR;
  return appDataDir({ dev: checkout });
}

/**
 * The port a data folder's first config holds, and the one the desktop app looks at before there is a config:
 * `DEV_PORT` for the checkout's folder, so it runs beside the installed app, else the default.
 * @param {string} dataDir
 */
export function defaultPort(dataDir) {
  const f = (/** @type {string} */ p) => (process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p));
  return f(dataDir) === f(appDataDir({ dev: true })) ? DEV_PORT : DEFAULT_PORT;
}

/**
 * What `--port` was given, as a number. 0 asks the system for a free port, and the server says which it got; anything
 * that is not a port is refused in words, never swapped for the config's.
 * @param {string | undefined} text
 */
export function portOption(text) {
  const n = /^\d+$/.test(String(text ?? "").trim()) ? Number(text) : NaN;
  if (!(n <= 65535)) throw new Error(`--port takes a number from 0 to 65535 (0 picks a free port); it was given ${text === undefined ? "nothing" : JSON.stringify(text)}`);
  return n;
}

/**
 * Whether a listener's host is this machine's own: `localhost`, any address of 127.0.0.0/8, `::1`, or an IPv4 loopback
 * address written as IPv6 (`::ffff:127.0.0.1`), however each is spelled (`127.1`, `[::1]`). A wildcard (0.0.0.0, ::,
 * none), a name, or any other address reaches beyond this machine.
 * @param {unknown} host
 */
export function loopbackHost(host) {
  const h = String(host ?? "").trim().toLowerCase();
  if (h === "localhost") return true;
  let name = "";
  try {
    name = new URL(`http://${h.includes(":") && !h.startsWith("[") ? `[${h}]` : h}/`).hostname;
  } catch {
    return false;
  }
  return /^127\.\d+\.\d+\.\d+$/.test(name) || name === "[::1]" || /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(name);
}

/**
 * A host and its port as an address writes them: an IPv6 address in brackets (`[::1]:20300`), any other host as it is.
 * @param {string} host @param {number | string} port
 */
export function hostAndPort(host, port) {
  const h = String(host || "").trim();
  return `${h.includes(":") && !h.startsWith("[") ? `[${h}]` : h}:${port}`;
}
