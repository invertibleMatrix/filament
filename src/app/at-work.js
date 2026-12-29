// @ts-check
// What is at work for each chat now: the runs list (GET /runs), and what works beside it (GET /sessions/holders) — the
// page's resync, whose five seconds correct a start or an end its events feed dropped —, both read by the feed of this
// machine's chats too (app/feed-reads.js), whose Now is made of the same.
import { comeBacksNow } from "../adapters/tools/hands.js";
import { allCommands } from "./agent/commands.js";

/**
 * @typedef {{ holders: any[], compacting: any[], commands: ReturnType<typeof allCommands>, comeBacks: { chainId: string, comeBack: any }[],
 *   idleWakes: any[], wakesAgain: any[], stretches: any[], flows: import("./flow-runner.js").FlowAtWork[], appRuns: any[] }} AtWork
 *   `holders`: who holds each chat's turn; `compacting`: the compactions running (HarnessV4_Tasks U3-5); `commands`: each
 *   chat's commands running in the background (HarnessV4_Background_Plan E38-D4); `comeBacks`: each chat's come-back while
 *   one waits (agent/come-back.js; the Designer's of 10-27); `idleWakes`: each chat's check-in on its agent idle while its
 *   command runs (sessions/idle-wake.js); `wakesAgain`: each chat whose woken turn failed, while Filament waits to try it
 *   again (sessions/wake.js `waiting`); `stretches`: each chat's work stretch going on (sessions/stretch.js; the owner's
 *   of 11-03), from whose start Now counts its time; `flows`: the flows at work, every chat's (the owner's of 10-28);
 *   `appRuns`: the Spaces' buttons running now, an app's long build among them (the owner's of 10-29), Now's own rows
 */

/**
 * The runs list (GET /runs): the turns that wait for the person first, however many ran since — one from before Filament
 * started is on the disk's list as a run that ended, its log maybe past its retention, or without its start —, then
 * those that run and the newest.
 * @param {{ runs: import("../services/runs.js").RunLog, memory?: any, sessions?: any }} o @param {{ limit: number, kind?: string | null }} q
 */
export function runsListed({ runs, memory = null, sessions = null }, { limit, kind = null }) {
  const waiting = (memory?.archive ? sessions?.waitingRuns?.() || [] : [])
    .filter((/** @type {any} */ w) => !kind || w.kind === kind)
    .slice(0, limit)
    .map((/** @type {any} */ { chat, run, kind, at }) => {
      const got = runs.getRun(run);
      return { id: run, title: null, parentId: null, startedAt: at, endedAt: at, summary: null, events: 0, firstAvailable: 0, persisted: false, ...got, kind, meta: { ...got?.meta, chain: chat }, status: "paused" };
    });
  const asks = new Set(waiting.map((/** @type {any} */ run) => run.id));
  return [...waiting, ...runs.listRuns({ limit, kind }).filter((run) => !asks.has(run.id))].slice(0, limit);
}

/**
 * @param {{ memory: any, sessions?: any, sessionTurns?: any, flows?: any, dashboards?: any, wakesAgain?: { now: () => any[] } | null }} o
 * @returns {() => AtWork}
 */
export function createAtWork({ memory, sessions = null, sessionTurns = null, flows = null, dashboards = null, wakesAgain = null }) {
  /** What one of them says, none where it cannot. @template T @param {() => T[] | null | undefined} read @returns {T[]} */
  const orNone = (read) => {
    try {
      return read() || [];
    } catch {
      return [];
    }
  };
  /** A Space's button running, with its project's name. @param {any} x */
  const appRun = (x) => {
    const p = memory.archive?.getProject?.(x.project);
    return { ...x, projectName: String(p?.name || p?.cwd || "").split(/[\\/]/).filter(Boolean).pop() || "" };
  };
  return () => ({
    // The lock knows the chain keys; the archive maps key → id, and a key that names no chain yet is left out (its
    // session isn't in the sidebar either — D11).
    holders: (sessionTurns?.holders() || []).flatMap((/** @type {any} */ { key, ...h }) => {
      const chainId = memory.archive?.chainIdForKey?.(key);
      return chainId ? [{ chainId, ...h }] : [];
    }),
    compacting: sessions?.compactionsNow() || [],
    commands: allCommands(),
    comeBacks: [...comeBacksNow()].map(([chainId, comeBack]) => ({ chainId, comeBack })),
    idleWakes: sessions?.idleWakesNow?.() || [],
    wakesAgain: wakesAgain?.now() || [],
    stretches: sessions?.stretchesNow?.() || [],
    flows: orNone(() => flows?.live?.()),
    appRuns: orNone(() => dashboards?.running?.().map(appRun)),
  });
}
