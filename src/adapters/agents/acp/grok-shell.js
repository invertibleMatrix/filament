// @ts-check
// The shell Grok Build runs its commands in on Windows (t-grok-shell). Its run_terminal_command and its monitor run in the
// shell its GROK_SHELL names — pwsh, powershell, bash (Git Bash) or cmd, in any case — and, where none is named, in one
// it finds itself: pwsh where it is on the PATH, else Windows PowerShell, with Git Bash among what it may fall to (probed
// offline on 1.0.96, its debug log's "Windows shell" line). The chat's switch reads a command by the shell that runs it,
// so Filament starts Grok Build with GROK_SHELL naming the PowerShell it would find — the one Filament's own `powershell`
// hand runs (tools/shell.js `resolvePowerShell`) — wherever nothing names one; a shell the person named is kept, its
// commands read as that shell's. Elsewhere GROK_SHELL is not read, and its commands are bash's.
import { findGitBash, resolvePowerShell } from "../../tools/shell.js";

/** The variable Grok Build reads its Windows shell from. */
export const GROK_SHELL = "GROK_SHELL";
/** The values of GROK_SHELL Grok Build runs a PowerShell for, in any case (probed offline on 1.0.96). */
const POWERSHELLS = /^(pwsh|powershell)$/i;

/**
 * How Grok Build runs its commands, started with `env` (the environment its process starts with, agent-process.js
 * `agentEnv`): `env`, what Filament adds to its variables — GROK_SHELL naming a PowerShell, where nothing names a shell —;
 * `reads`, the shell its commands are read as: `powershell`, `bash` off Windows, `git-bash` or `cmd` where the person
 * named one (Git Bash only where this Windows has it), or null where it may be any of them — another name, spellings
 * that differ, or none named on a Windows without a PowerShell; `named`, the person's own GROK_SHELL, where it names one.
 * @param {Record<string, string | undefined>} env
 * @param {{ platform?: string, isFile?: (path: string) => boolean }} [o]
 * @returns {{ env: Record<string, string>, reads: "powershell" | "bash" | "git-bash" | "cmd" | null, named: string | null }}
 */
export function grokShell(env, { platform = process.platform, isFile } = {}) {
  if (platform !== "win32") return { env: {}, reads: "bash", named: null };
  // Windows reads a variable's name in any case: every spelling of it the environment holds counts, as any of them may be
  // the one Grok Build sees. One left empty names nothing, and where it is the one seen Grok finds a shell itself.
  const keys = Object.keys(env).filter((k) => k.toUpperCase() === GROK_SHELL);
  const values = keys.map((k) => String(env[k] ?? ""));
  const named = values.filter((v) => v.trim());
  if (named.length) {
    const every = (/** @type {RegExp} */ re) => named.length === values.length && named.every((v) => re.test(v));
    const reads = every(POWERSHELLS) ? "powershell" : every(/^bash$/i) && findGitBash({ env, isFile }) ? "git-bash" : every(/^cmd$/i) ? "cmd" : null;
    return { env: {}, reads, named: named.join(", ") };
  }
  const ps = resolvePowerShell({ platform, env, isFile });
  return { env: ps ? Object.fromEntries((keys.length ? keys : [GROK_SHELL]).map((k) => [k, ps.kind])) : {}, reads: ps ? "powershell" : null, named: null };
}
