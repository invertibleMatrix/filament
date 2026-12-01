// @ts-check
// Filament's hook before Grok Build's tool calls (t-grok-hooks). Grok Build runs its read-only tools, its fixed list of
// read-only commands and a bare `mkdir` or `touch` without asking (its built-in auto-approvals), so over ACP a chat's
// switch never met them. A hook before a call that answers `ask` sends the call to Grok's permission prompt whatever would
// approve it otherwise — those auto-approvals, an always-approve or auto mode, a grant the person saved —, and over ACP
// that prompt is `session/request_permission`, which the chat's switch judges as it judges every other call (Grok Build's
// own docs, read in its program; probed offline on 1.0.96: a read, `echo` and `mkdir` each asked). Its hooks come from a
// plugin folder its session is opened with (`_meta.pluginDirs`: trusted for that session alone, kept nowhere), so the
// person's own config is never written: Filament's holds `hooks/hooks.json`, an HTTP hook at Filament's own server
// (`GROK_ASK_PATH`, http/front-door.js), which answers `ask` to every call at once. A hook that fails, or outlives its
// time, leaves the call to Grok's own rules, as Grok runs them.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** Where on Filament's server Grok Build's hook asks: outside any session's door, as its answer names no session. */
export const GROK_ASK_PATH = "/mcp/ask";
/** The hook's answer to every call: to Grok's prompt, which is the chat's switch. Its reason ends the prompt's title. */
export const GROK_ASK_ANSWER = Object.freeze({ decision: "ask", reason: "Filament's switch decides" });
/** Seconds Grok gives the hook: Filament's server answers at once, from this machine. */
const GROK_ASK_TIMEOUT_S = 10;

/** The plugin folder of Filament's hooks for Grok Build, under `root` (the bridge's `hooksDir`). @param {string} root */
export const grokAskFolder = (root) => join(root, "grok-ask");
/** Where the hook posts, at Filament's server `base` (`http://127.0.0.1:<port>`). @param {string} base */
export const grokAskAddress = (base) => `${String(base).replace(/\/+$/, "")}${GROK_ASK_PATH}`;

/**
 * What the plugin folder holds, by its path in the folder: its hooks, one before every call.
 * @param {string} address @returns {Record<string, string>}
 */
export function grokAskFiles(address) {
  const hooks = { hooks: { PreToolUse: [{ hooks: [{ type: "http", url: address, timeout: GROK_ASK_TIMEOUT_S }] }] } };
  return { [join("hooks", "hooks.json")]: `${JSON.stringify(hooks, null, 2)}\n` };
}

/**
 * What Grok Build adds to the title of a call Filament's hook sent to its prompt: ` — hook '<the hook's name>' asks:
 * <its reason>`, the hook's name its plugin folder's (probed offline on 1.0.96). Filament's own words, never the call's.
 */
const OWN_ASK = new RegExp(` — hook 'plugin/grok-ask/[^']*' asks: ${GROK_ASK_ANSWER.reason.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);

/**
 * A permission request as Grok Build would have asked it without Filament's hook: its call's title without the words
 * the hook's ask added to it (`OWN_ASK`). Any other request as it came.
 * @template {any} T @param {T} params @returns {T}
 */
export function withoutOwnAsk(params) {
  const p = /** @type {any} */ (params);
  const title = p?.toolCall?.title;
  if (typeof title !== "string" || !OWN_ASK.test(title)) return params;
  return /** @type {T} */ ({ ...p, toolCall: { ...p.toolCall, title: title.replace(OWN_ASK, "") } });
}

/**
 * The plugin folder written as it should stand for Filament's server at `address` (`grokAskAddress`): a file already so
 * is left as it is. Throws where it cannot be written.
 * @param {string} folder @param {string} address
 */
export function writeGrokAsk(folder, address) {
  for (const [name, text] of Object.entries(grokAskFiles(address))) {
    const file = join(folder, name);
    if (existsSync(file) && readFileSync(file, "utf8") === text) continue;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}
