// @ts-check
// The shell Grok Build runs its commands in on Windows (t-grok-shell). Its run_terminal_command and its monitor run in the
// shell its GROK_SHELL names — pwsh, powershell, bash (Git Bash) or cmd, in any case — and, where none is named, in one
// it finds itself: pwsh where it is on the PATH, else Windows PowerShell, with Git Bash among what it may fall to (probed
// offline on 1.0.96, its debug log's "Windows shell" line). The chat's switch reads a command by the shell that runs it,
// so Filament starts Grok Build with GROK_SHELL naming the PowerShell it would find — the one Filament's own `powershell`
// hand runs (tools/shell.js `resolvePowerShell`) — wherever nothing names one; a shell the person named that is no
// PowerShell, Filament reads none of. Elsewhere GROK_SHELL is not read, and its commands are bash's.
import { resolvePowerShell } from "../../tools/shell.js";

/** The variable Grok Build reads its Windows shell from. */
export const GROK_SHELL = "GROK_SHELL";
/** The values of GROK_SHELL Grok Build runs a PowerShell for, in any case (probed offline on 1.0.96). */
const POWERSHELLS = /^(pwsh|powershell)$/i;

/**
 * How Grok Build runs its commands, started with `env` (the environment its process starts with, agent-process.js
 * `agentEnv`): `env`, what Filament adds to its variables — GROK_SHELL naming a PowerShell, where nothing names a shell —;
 * `reads`, the reader of its commands: `powershell`, `bash` off Windows, or null where its shell is one the switch reads
 * none of — another the person named, or none on a Windows without a PowerShell; `named`, the person's own GROK_SHELL,
 * where it names a shell.
 * @param {Record<string, string | undefined>} env
 * @param {{ platform?: string, isFile?: (path: string) => boolean }} [o]
 * @returns {{ env: Record<string, string>, reads: "powershell" | "bash" | null, named: string | null }}
 */
export function grokShell(env, { platform = process.platform, isFile } = {}) {
  if (platform !== "win32") return { env: {}, reads: "bash", named: null };
  // Windows reads a variable's name in any case: every spelling of it the environment holds counts, as any of them may be
  // the one Grok Build sees. One left empty names nothing, and where it is the one seen Grok finds a shell itself.
  const keys = Object.keys(env).filter((k) => k.toUpperCase() === GROK_SHELL);
  const values = keys.map((k) => String(env[k] ?? ""));
  const named = values.filter((v) => v.trim());
  if (named.length) return { env: {}, reads: named.length === values.length && named.every((v) => POWERSHELLS.test(v)) ? "powershell" : null, named: named.join(", ") };
  const ps = resolvePowerShell({ platform, env, isFile });
  return { env: ps ? Object.fromEntries((keys.length ? keys : [GROK_SHELL]).map((k) => [k, ps.kind])) : {}, reads: ps ? "powershell" : null, named: null };
}
