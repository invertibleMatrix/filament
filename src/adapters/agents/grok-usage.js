// @ts-check
// Grok Build's plan's usage (HarnessV3-ACP AC3-6), as grok reports it itself. Grok Build says nothing of its plan over
// ACP; from 2.0 (its unified build) its own `grok usage --json` prints the plan's window, its share and its reset, and
// its pay-as-you-go spend (read live on 2.0.15, 12-10, signed in with a Cursor account), which Filament runs and reads
// (core/agent-limits.js `grokUsage`): the unmodified program through a command it offers. Grok's docs say it reads the
// plan "from Grok's background service": each run starts its own and stops it as it ends, as a headless run does, so
// nothing stays running for it (a person who keeps Grok's shared leader on, `[cli] use_leader`, has it asked there, as
// their own `grok usage` is). It runs with the account's launch environment, so an account with a folder of its own
// (GROK_HOME) reports its own sign-in. Filament reads nothing of grok's sign-in and asks xAI or Cursor nothing itself.

import { mkdir } from "node:fs/promises";
import { grokUsage, printedJson } from "../../core/agent-limits.js";
import { agentEnv, resolveAgentCommand } from "./agent-process.js";
import { firstLine, runReport } from "./program-report.js";

/** What grok is run with: its report of the plan's usage, as JSON. */
export const GROK_USAGE_ARGS = Object.freeze(["usage", "--json"]);
/** The longest a report is waited for: grok starts its background service for it, which takes a few seconds. */
export const GROK_USAGE_WAIT_MS = 30_000;
/** grok's words where nobody is signed in: "Error: Not signed in. To authenticate without a browser, run: …" (2.0.15). */
const SIGN_IN = /\bnot signed in\b/i;
/** grok's words, exiting 0, for a deployment that meters its own turns: "Usage limits are managed by your team." */
const BY_TEAM = /\bmanaged by your team\b/i;

/**
 * grok's report of its plan: the plan's name, its windows and its pay-as-you-go spend; nobody signed in; or an account
 * it reports no plan's usage for, by its status (`grokUsage`'s `none`).
 * @typedef {{ signedIn: true, plan: string | null, windows: import("../../core/agent-limits.js").PlanWindow[],
 *   extra: import("../../core/agent-limits.js").ExtraUsage | null } | { signedIn: false }
 *   | { signedIn: true, none: import("../../core/agent-limits.js").GrokNoPlan }} GrokUsage
 */

/**
 * Grok Build's report of its plan's usage, read by running grok's `usage --json` (`read`) in `dir` (`<data dir>/agents
 * /usage`), a folder of Filament's that holds nothing of the person's.
 * @param {{ dir: string }} o
 */
export function createGrokUsage({ dir }) {
  return {
    /**
     * grok's report of its plan's usage (`<program> usage --json`) for an upstream, run as its command is, with its
     * launch environment. `waitMs` at most; its stop (`signal`) ends it with what it started. Its answer is never
     * logged; the first line of its errors is a failure's reason, which Check now says and the debug log keeps. → the
     * plan, nobody signed in (it exits 1 in its sign-in words), or no plan's usage for the account (a team's: its words,
     * exiting 0, or its JSON's status); throws, in a short reason, where it failed — a grok older than its report among
     * them ("can't report usage yet") — or answered with a status none of these knows, which says nothing of its plan.
     * @param {{ command: string, env?: Record<string, unknown>, envRemove?: unknown, waitMs?: number, signal?: AbortSignal }} o
     * @returns {Promise<GrokUsage>}
     */
    async read({ command, env = {}, envRemove = [], waitMs = GROK_USAGE_WAIT_MS, signal }) {
      const launch = agentEnv(env, envRemove).env;
      await mkdir(dir, { recursive: true });
      const run = resolveAgentCommand(command, [...GROK_USAGE_ARGS], launch);
      const { code, out, err } = await runReport(run.file, run.args, { env: launch, cwd: dir, waitMs, signal, program: "grok", what: "grok usage" }).done;
      if (code === 0) {
        const answer = printedJson(out);
        if (!answer) {
          if (BY_TEAM.test(out)) return { signedIn: true, none: "managedByTeam" };
          throw new Error("grok usage's answer wasn't JSON");
        }
        const read = grokUsage(answer);
        if (!read) throw new Error(`grok usage's answer named no plan's usage (${String(answer.status ?? "no status").slice(0, 40)})`);
        return "none" in read ? { signedIn: true, none: read.none } : { signedIn: true, ...read };
      }
      if (code === 1 && SIGN_IN.test(err)) return { signedIn: false };
      const said = firstLine(err.replace(/^Error:\s*/i, ""));
      throw new Error(`grok usage failed (${code == null ? "it was ended" : `exit code ${code}`})${said ? `: ${said}` : ""}`);
    },
  };
}

/** @typedef {ReturnType<typeof createGrokUsage>} GrokUsageReader */
