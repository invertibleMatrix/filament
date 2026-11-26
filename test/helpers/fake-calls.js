// @ts-check
// What the fake coding agent's program logged (fixtures/fake-acp-agent.mjs, FAKE_ACP_CALLS): a call a line.
import { existsSync, readFileSync } from "node:fs";

/** Each call the fake logged to `file`, in order. @param {string} file @returns {any[]} */
export const callsIn = (file) => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

/** The words sent to Claude queued while a turn of its ran (`queued prompt`), in order. @param {string} file */
export const queuedIn = (file) => callsIn(file).filter((c) => c.method === "queued prompt").map((c) => String(c.words));

/**
 * What Filament's answers to Claude's hooks after a call and as its turn would end carried to its model (k3), in order:
 * a PostToolUse answer's `additionalContext`, a Stop answer's `reason` where it blocks. @param {string} file
 */
export const hookedIn = (file) =>
  callsIn(file)
    .filter((c) => c.method === "hook" && (c.event === "PostToolUse" || c.event === "Stop") && c.answer)
    .map((c) => {
      const a = JSON.parse(c.answer);
      return String(c.event === "Stop" ? (a?.decision === "block" ? a.reason : "") : (a?.hookSpecificOutput?.additionalContext ?? ""));
    })
    .filter(Boolean);
