// @ts-check
// How long a coding agent's own program lets one MCP call run, as Filament serves it (s6 g-time). A probe measured each
// program's clock on a call (core/tool-limits.js `calls`): Claude Code ends a call silent for 60 s, and progress holds
// that off; Codex ends one at 300 s, progress or not, unless the server's entry says otherwise, as Filament's do;
// Antigravity ends one at 180 s whatever comes. From that: how often Filament says a quiet call's progress, so a clock
// that progress holds off never comes (`beatMs`); how long the agent lets a call run with that (`patienceMs`), which a
// wait of Filament's answers within; and when a chat server's call is handed back to the agent before its clock ends
// it, the call running on for the agent to wait on (`handBackMs`). And Filament's own clock on a call in a turn nobody
// watches (`unwatchedClock`). Pure.
import { TURN_BY } from "./turn-by.js";
import { durationWords } from "./text.js";

/** How often a quiet call hears Filament's progress, at most: Claude Code's clock is 60 s. */
export const BEAT_MS = 15_000;
/** How long before an agent's clock ends a call Filament hands it back, at least. */
export const HAND_BACK_MARGIN_MS = 10_000;
/** How long an agent no probe measured lets a call run, as Filament has held one of its calls: the MCP SDKs' clock is 60 s. */
export const UNMEASURED_PATIENCE_MS = 50_000;

/**
 * @typedef {{ beatMs: number | null, patienceMs: number, handBackMs: number | null }} CallClock
 *   `beatMs`: how often a quiet call hears progress, null where it would hold nothing off; `patienceMs`: how long the
 *   agent lets the call run (Infinity: until it answers); `handBackMs`: when a call still running is handed back, null
 *   where it never need be
 */

/**
 * The clock an agent's program keeps on one call, as Filament serves it. `liftedMs`: the clock Filament set on the
 * server's entry, where it set one (Codex's `tool_timeout_sec`), which counts only where the agent's probe saw an entry
 * lift its clock. `beats`: whether Filament can say progress on this call (the agent streams its answer and asked for
 * progress), which counts only where the probe saw progress hold the clock off.
 * @param {import("./tool-limits.js").ToolLimits | null | undefined} limits
 * @param {{ liftedMs?: number | null, beats?: boolean }} [o]
 * @returns {CallClock}
 */
export function callClock(limits, { liftedMs = null, beats = true } = {}) {
  const c = limits?.calls;
  if (!c) return { beatMs: beats ? BEAT_MS : null, patienceMs: UNMEASURED_PATIENCE_MS, handBackMs: UNMEASURED_PATIENCE_MS - HAND_BACK_MARGIN_MS };
  if (c.progressHolds && beats) return { beatMs: Math.max(1_000, Math.min(BEAT_MS, Math.floor((c.silentMs ?? 4 * BEAT_MS) / 4))), patienceMs: Infinity, handBackMs: null };
  // An entry's clock counts where the entry alone lifts the agent's (`server`, not one joined with another way).
  const lifted = typeof liftedMs === "number" && liftedMs > 0 && Array.isArray(c.liftedBy) && c.liftedBy.includes("server") ? liftedMs : null;
  const clock = lifted ?? c.silentMs ?? c.progressMs;
  if (clock == null) return { beatMs: null, patienceMs: Infinity, handBackMs: null };
  return { beatMs: null, patienceMs: clock, handBackMs: Math.max(1_000, clock - Math.max(HAND_BACK_MARGIN_MS, Math.floor(clock / 20))) };
}

/**
 * How long Filament waits on a call, or a wait on one, before answering the agent: the clock's hand-back less what the
 * agent's request spent before it (`spentMs`: the server's start, the person's card), at least a moment; none where the
 * clock never comes. The person's own clock on the server is no part of it: it waits out silence, starting again at
 * each progress and held while a question is open, so it may come long after the agent's; where it comes first, the
 * call ends with it, and that end is the call's answer.
 * @param {number | null} handBackMs @param {{ spentMs?: number }} [o] @returns {number | null}
 */
export function handBackAfter(handBackMs, { spentMs = 0 } = {}) {
  if (handBackMs == null || !Number.isFinite(handBackMs)) return null;
  return Math.max(1, handBackMs - Math.max(0, spentMs));
}

/** How long a call in a turn nobody watches may go without its server's answer or progress, where it has no clock of its own. */
export const UNWATCHED_SILENT_MS = 15 * 60_000;

/**
 * Filament's clock on an MCP call in a turn nobody watches (t-unattended-deadline): a turn the person did not begin
 * (core/turn-by.js: a routine's run, a watcher's turn, a wake, a goal's round, …), one sent unattended, a sub-agent's
 * run or a request of Filament's own to a coding agent (a summary's writer, `own`) goes on by itself, and a call whose
 * server never answers would hold it for good. Such a call that has no clock of its own (the server's sheet sets none)
 * ends once its server has said nothing for `ms`, each progress it sends winding the clock back, in words that say it
 * was ended and why. Null for the person's own turn: their stop is its clock.
 * @param {{ by?: import("./turn-by.js").TurnBy | null, unattended?: boolean, sub?: boolean, own?: boolean }} turn
 * @param {number} [ms]
 * @returns {{ ms: number, words: string } | null}  `words`: what the call's end says after its name
 */
export function unwatchedClock({ by = null, unattended = false, sub = false, own = false }, ms = UNWATCHED_SILENT_MS) {
  const whose = sub
    ? "a sub-agent's run"
    : own
      ? "a request of Filament's own"
      : by && by !== "person" && Object.hasOwn(TURN_BY, by)
        ? TURN_BY[by].what
        : unattended
          ? "a turn sent unattended"
          : null;
  if (!whose || !(ms > 0) || !Number.isFinite(ms)) return null;
  return {
    ms,
    words: `was ended after ${durationWords(ms)} with no answer or progress from its server: ${whose} goes on by itself, so a call that falls silent that long is ended rather than left to hold it. A time limit on the server's sheet holds in its place.`,
  };
}

/** A span of time in words: seconds, or minutes and seconds. @param {number} ms */
const spanOf = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 120 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
};

/** The door's call that waits on a call handed back. @param {string} id */
export const waitCall = (id) => `mcp({ action: "wait", call: "c:${id}" })`;

/**
 * What the agent's model reads in place of a call's answer where the call was handed back before its program's clock:
 * that it runs on — or, `asks`, that its permission card still waits on the person, the tool run once they allow it —,
 * and how to wait for its answer. @param {string} server @param {string} tool @param {string} id @param {number} ms
 * @param {{ asks?: boolean }} [o]
 */
export const handedBackWords = (server, tool, id, ms, { asks = false } = {}) =>
  asks
    ? `[Filament: ${server}'s ${tool} has waited ${spanOf(ms)} on the person's answer to its permission card, longer than your program lets one call run. The card stays up; the tool runs once they allow it, and Filament keeps its answer for you: ${waitCall(id)} waits for it.]`
    : `[Filament: ${server}'s ${tool} is still running after ${spanOf(ms)}, longer than your program lets one call run. It runs on, and Filament keeps its answer for you: ${waitCall(id)} waits for it.]`;

/**
 * A wait's words where the call has ended and another of the agent's waits is handing its answer over now.
 * @param {string} server @param {string} tool @param {string} id
 */
export const handingWords = (server, tool, id) => `[Filament: ${server}'s ${tool} has ended, and its answer is being handed to you on another of your calls now. ${waitCall(id)} takes it where that one did not reach you.]`;

/**
 * A wait's words where the call it waits on still runs, or (`asks`) its card still waits on the person.
 * @param {string} server @param {string} tool @param {string} id @param {number} ms @param {{ asks?: boolean }} [o]
 */
export const stillRunningWords = (server, tool, id, ms, { asks = false } = {}) =>
  asks
    ? `[Filament: ${server}'s ${tool} still waits on the person's answer to its permission card, ${spanOf(ms)} so far. ${waitCall(id)} waits on.]`
    : `[Filament: ${server}'s ${tool} is still running, ${spanOf(ms)} so far. ${waitCall(id)} waits on.]`;

/**
 * A call's progress as the agent hears it: strictly rising, as MCP asks, whether the server said it or Filament says
 * the call is still running between (`beat`). The server's own values go as they are while they rise; one that does not
 * is said a little past the last.
 */
export function createProgress() {
  let last = 0;
  /** @param {number} v */
  const past = (v) => (v > last ? v : last + Math.max(1e-6, Math.abs(last) * 1e-9));
  return {
    /** The server's progress, as the agent hears it. @param {{ progress?: any, total?: any, message?: any }} p */
    said(p) {
      last = past(Number(p?.progress) || 0);
      return { ...p, progress: last };
    },
    /** Filament's word that the call still runs, `ms` into it. @param {number} ms */
    beat(ms) {
      last = past(last);
      return { progress: last, message: `still running (${Math.round(ms / 1000)} s)` };
    },
  };
}
