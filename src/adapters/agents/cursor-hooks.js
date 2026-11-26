// @ts-check
// Cursor's own hooks (cursor.com/docs/agent/hooks): a hooks.json of the person's (~/.cursor/hooks.json) or of the
// project's (.cursor/hooks.json) runs a command before each of Cursor's calls of a kind, whose answer may refuse it —
// and Cursor then ends the call by itself, asking its client nothing (an MCP call's end is `{ permissionDenied: true }`,
// updates.js `CURSOR_REFUSED_ITSELF`). Another program may put them there for its own sessions: Orca's, on the owner's
// computer since 11-24, answered `{}`, which Cursor 2026.09.10 reads as a refusal — every call of every Cursor session
// outside Orca, Filament's among them, was refused (cu1). Filament never writes them: it names them where they stand.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** The hook events that stand before a call of Cursor's, whose answer may refuse it. */
export const CURSOR_BEFORE_EVENTS = Object.freeze(["preToolUse", "beforeShellExecution", "beforeMCPExecution", "beforeReadFile"]);

/**
 * A hook's command as it would run: PowerShell's `-EncodedCommand` (UTF-16 in base64, as Orca writes its hooks) read
 * out, beside the command itself.
 * @param {string} command
 */
const runs = (command) => {
  const enc = /-EncodedCommand\s+([A-Za-z0-9+/=]+)/i.exec(command)?.[1];
  return enc ? `${command}\n${Buffer.from(enc, "base64").toString("utf16le")}` : command;
};

/**
 * Cursor's hooks files that hold hooks before its calls: the person's own, then the project's where `cwd` is given.
 * `by`: the program that put them there, where its commands say it (Orca's run from ~/.orca); null where none does. A
 * file that cannot be read or parsed holds none (its `//` lines, which Cursor's allow, are read past).
 * @param {{ cwd?: string | null, home?: string, read?: (file: string) => string }} [o]
 * @returns {{ file: string, events: string[], by: string | null }[]}
 */
export function cursorHooksBefore({ cwd = null, home = homedir(), read = (file) => readFileSync(file, "utf8") } = {}) {
  const files = [join(home, ".cursor", "hooks.json"), ...(cwd ? [join(cwd, ".cursor", "hooks.json")] : [])];
  /** @type {{ file: string, events: string[], by: string | null }[]} */
  const found = [];
  for (const file of files) {
    /** @type {any} */
    let j;
    try {
      j = JSON.parse(read(file).replace(/^\s*\/\/.*$/gm, ""));
    } catch {
      continue;
    }
    const hooks = j?.hooks && typeof j.hooks === "object" ? j.hooks : {};
    const events = CURSOR_BEFORE_EVENTS.filter((e) => Array.isArray(hooks[e]) && hooks[e].length > 0);
    if (!events.length) continue;
    const commands = events.flatMap((e) => hooks[e].map((/** @type {any} */ h) => runs(String(h?.command || ""))));
    found.push({ file, events, by: commands.some((c) => /[\\/]\.orca[\\/]|\bORCA_/i.test(c)) ? "Orca" : null });
  }
  return found;
}
