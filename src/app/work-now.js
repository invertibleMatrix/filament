// @ts-check
// What Filament is at now, read from everything that can be at work (core/running-state.js says it): the turns and those
// about to begin, the requests outside one, the compactions, the sub-agents, the coding agents' own background tasks, the
// commands no turn runs, the workflows, the apps' buttons and Filament's own jobs; what waits for the person; and what
// comes by itself at a time.
import { AGENT_WORK } from "../adapters/agents/acp/bridge.js";
import { runningState } from "../core/running-state.js";
import { waitingPause } from "./sessions/mcp-events.js";

/** @typedef {import("../core/running-state.js").Hold} Hold */
/** @typedef {import("../core/running-state.js").Wait} Wait */
/** @typedef {import("../core/running-state.js").Timer} Timer */

/** What the events bus says as work goes on or ends, beside a run's own events. */
const WORKS = new Set(["turn", "commands", "ask", "compaction", "compaction-progress", "compaction-landed", "finish", "flow", "worktree-copy"]);

/** A time as a number, null for none. @param {unknown} v */
const at = (v) => (Number(v) > 0 ? Number(v) : null);

/**
 * @param {{
 *   memory: any, usage: any, runs: Pick<import("../services/runs.js").RunLog, "waitingAsks" | "besideAsks" | "runningIn">,
 *   sessionTurns: any, sessions: any, subagents: any, agentTasks: ReadonlyMap<string, readonly any[]>,
 *   commands: () => { chainId: string, commands: readonly any[] }[], others: () => number,
 *   flows: any, graphs: Pick<ReturnType<typeof import("./agent/graph-runner.js").createGraphRunner>, "atWork">, apps: any,
 *   routines: () => { beginning: () => number, nextAt: () => number | null } | null,
 *   starts: () => { chat: string | null, since: number | null }[], jobs: () => { chat: string | null, since: number | null }[], signIns: () => number,
 *   comeBacks: () => Map<string, { at: number }>, wakesAgain: () => Map<string, number>,
 *   events: { subscribe: (topic: string, fn: (p: any, entry: { topic: string }) => void) => () => void }, now?: () => number,
 * }} o  `others`: how many commands run here that `commands` names no chat for; `starts`: the chats a turn is about to
 *   begin in, or null for one Filament has not chosen yet; `jobs`: Filament's own work under way
 */
export function createWorkNow({ memory, usage, runs, sessionTurns, sessions, subagents, agentTasks, commands, others, flows, graphs, apps, routines, starts, jobs, signIns, comeBacks, wakesAgain, events, now = Date.now }) {
  let lastWork = now();
  /** @type {(() => void) | null} */
  let stopHearing = null;

  return {
    /** Hears when work ends, from now on: an answer's `since` where nothing works. */
    start() {
      stopHearing ||= events.subscribe("*", (p, { topic }) => {
        if (topic.startsWith("run:") || WORKS.has(String(p?.type))) lastWork = now();
      });
    },
    stop() {
      stopHearing?.();
      stopHearing = null;
    },
    /** @returns {import("../core/running-state.js").RunningState} */
    look() {
      /** @type {Hold[]} */
      const holds = [];
      /** @type {Wait[]} */
      const waits = [];
      /** @type {Timer[]} */
      const timers = [];
      const archive = memory?.archive || null;
      /** The runs of the turns, and of those the ones that only wait for the person. @type {Set<string>} */
      const ofTurns = new Set();
      /** @type {Set<string>} */
      const asking = new Set();
      /** The chats a turn holds, and then those one is about to begin in. @type {Set<string | null>} */
      const taken = new Set();
      for (const h of sessionTurns.holders()) {
        const chat = archive?.chainIdForKey?.(h.key) ?? null;
        if (chat) taken.add(chat);
        const running = chat ? runs.runningIn(chat).filter((r) => r.kind === "coding-agent" || r.kind === "agent-turn") : [];
        const asks = running.flatMap((r) => runs.waitingAsks(String(r.id)));
        waits.push(...asks.map((/** @type {any} */ a) => ({ kind: (a.form?.kind || a.kind) === "permission" ? /** @type {const} */ ("permission") : /** @type {const} */ ("question"), chat, since: at(a.ts) })));
        // A turn that waits for the person works at nothing but what runs beside its question.
        const beside = asks.length ? running.map((r) => runs.besideAsks(String(r.id))).find((x) => x) : null;
        for (const id of [h.requestId, ...running.map((r) => r.id)]) if (id) (beside ? asking : ofTurns).add(String(id));
        if (!beside) holds.push({ kind: "turn", chat, since: at(h.since) });
        else for (const c of beside) holds.push({ kind: "turn", chat, since: at(c.at) });
      }
      for (const s of starts()) {
        if (taken.has(s.chat)) continue;
        if (s.chat) taken.add(s.chat);
        holds.push({ kind: "start", ...s });
      }
      for (let n = routines()?.beginning() || 0; n > 0; n--) holds.push({ kind: "start", chat: null, since: null });
      // A turn's calls and a sub-agent's are of what is said beside them; one of a turn that waits for the person works on.
      const live = usage.live();
      const inFlight = new Set(live.map((/** @type {any} */ r) => String(r.id)));
      for (const r of live) {
        const id = String(r.id);
        const under = [r.agentOf, r.subagentOf].some((p) => p && inFlight.has(String(p)) && !asking.has(String(p)));
        if (!ofTurns.has(id) && !asking.has(id) && !under && r.source !== "subagent") holds.push({ kind: "request", chat: null, since: now() - (Number(r.elapsedMs) || 0) });
      }
      for (const c of sessions.compactionsNow()) holds.push({ kind: "compaction", chat: c.chainId ?? null, since: at(c.progress?.since) });
      for (const chat of subagents.atWork())
        for (const s of subagents.list(chat, { head: true }) || []) {
          if (s.status !== "running") continue;
          const ask = s.progress?.asking;
          if (ask) waits.push({ kind: ask.kind === "question" ? "question" : "permission", chat, since: null });
          else holds.push({ kind: "sub-agent", chat, since: at(s.startedAt) });
        }
      for (const [chat, tasks] of agentTasks) for (const t of tasks) if (AGENT_WORK.has(t.kind) || t.kind === "local_bash") holds.push({ kind: t.kind === "local_bash" ? "command" : "agent-task", chat, since: at(t.since) });
      for (const { chainId, commands: list } of commands()) for (const c of list) holds.push({ kind: "command", chat: chainId, since: at(c.startedAt) });
      for (let n = others(); n > 0; n--) holds.push({ kind: "command", chat: null, since: null });
      for (const w of graphs.atWork()) holds.push({ ...w, since: null });
      for (const f of flows.live())
        if (f.asks) waits.push({ kind: "review", chat: f.chainId, since: at(f.at) });
        else holds.push({ kind: "workflow", chat: f.chainId, since: at(f.at) });
      for (const x of apps.running()) holds.push({ kind: "app", chat: null, since: at(x.startedAt) });
      for (const j of jobs()) holds.push({ kind: "job", ...j });
      for (const chat of memory?.learner?.holding || []) holds.push({ kind: "learning", chat, since: null });
      for (let n = signIns(); n > 0; n--) waits.push({ kind: "sign-in", chat: null, since: null });
      for (const chat of archive?.pausedChats?.() || []) {
        // Nobody is asked in a chat the person archived.
        const p = sessions.notByItself(chat) ? null : waitingPause(chat, memory, sessionTurns, usage);
        if (p) waits.push({ kind: p.kind === "permission" ? "permission" : "question", chat, since: at(p.at) });
      }
      for (const [chat, c] of comeBacks()) if (at(c.at)) timers.push({ kind: "come-back", chat, at: Number(c.at) });
      for (const w of sessions.idleWakesNow()) if (at(w.idleWake?.at)) timers.push({ kind: "idle-check", chat: w.chainId, at: Number(w.idleWake.at) });
      for (const [chat, when] of wakesAgain()) if (at(when)) timers.push({ kind: "try-again", chat, at: when });
      const routine = at(routines()?.nextAt());
      if (routine) timers.push({ kind: "routine", chat: null, at: routine });
      for (const c of sessions.cardWaitsNow()) timers.push({ kind: "card", ...c });
      if (holds.length) lastWork = now();
      return runningState({ holds, waits, timers, lastWork });
    },
  };
}
/** @typedef {ReturnType<typeof createWorkNow>} WorkNow */
