// @ts-check
// What the chat's status popover says, in words (conversation/status-panel.js): what goes on now and since when, what
// waits for the person, the plan around where it stands, and the agents at work with what each does. Pure: drawn by
// conversation/status-sections.js.
import { agentFailure } from "../lib/now.js";
import { failureSeen } from "../lib/failures-seen.js";
import { waitLine, yourAsk } from "../lib/agent-words.js";
import { TURN_STATES } from "../lib/overview.js";
import { prettyModel } from "../lib/families.js";
import { agoShort } from "../../lib/format.js";
import { contextGauge, machineWords, rowWords, statusWord } from "../lib/subagents.js";
import { pageOf } from "../views/plan.js";
import { drawnView } from "../views/task-graph.js";
import { liveLine } from "./agent-card.js";

/** How long something has run: whole seconds, minutes with their seconds at first, minutes alone once it is long. @param {number} ms */
export function elapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 10) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

/** @param {string} s */
const opened = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/**
 * What goes on in the chat now, the popover's first lines: the running call in words, else the turn's state; how long
 * the turn has run; its step and its coding agent. A compaction says itself; a turn that is over says what goes on
 * without it. Null where there is nothing of the turn to say.
 * @param {import("./status-panel.js").StatusModel} m @param {number} now
 * @returns {{ title: string, since: number | null, facts: string, tone: "" | "warn" | "error" | "room", still: boolean } | null}  `still`:
 *   nothing of it moves
 */
export function nowWords(m, now) {
  const t = m.turn;
  const step = t?.round ? `step ${t.round}` : "";
  if (m.compacting) {
    const p = Number(m.compacting.percent);
    return { title: "Making room in the context window", since: Number(m.compacting.since) || null, facts: m.compacting.percent != null && Number.isFinite(p) ? `${Math.round(p)}% there` : "", tone: "room", still: false };
  }
  if (t?.phase === "running" || t?.phase === "asks") {
    const c = m.coder;
    const reached = c?.name && c.sentAt ? `${c.name} got the message ${agoShort(c.sentAt, now).replace(/^now$/, "just now")}` : c?.name || "";
    const facts = opened([step, reached].filter(Boolean).join(" · "));
    if (t.phase === "asks") return { title: t.asks || "Waiting for your answer", since: t.startedAt, facts, tone: "warn", still: true };
    const state = TURN_STATES.find((s) => s.id === t.state)?.words;
    return { title: opened(t.doing || (state && state !== "waiting" ? state : "") || "Thinking"), since: t.startedAt, facts, tone: "", still: false };
  }
  const goesOn = !!((m.subagents || []).some((r) => r.status === "running") || m.agentTasks?.tasks.length || m.commands?.length);
  if (t?.phase === "failed") return { title: "The turn stopped on an error", since: null, facts: t.error || "", tone: "error", still: true };
  return goesOn ? { title: "The turn is over; what it started goes on", since: null, facts: "", tone: "", still: true } : null;
}

/** Since when an agent works on what it was asked last. @param {any} r */
const sinceOf = (r) => Number(r.exchanges.at(-1)?.startedAt || r.startedAt) || 0;
/** The agents that ask the person, and what each asks. @param {readonly any[]} rows @returns {{ id: string, name: string, since: number, asks: string }[]} */
export const askingRows = (rows) =>
  (rows || []).flatMap((r) => {
    const ask = r.status === "running" ? yourAsk(r.progress) : null;
    return ask ? [{ id: String(r.id), name: rowWords(r).name, since: sinceOf(r), asks: String(ask.question || ask.tool || "Waits for your answer") }] : [];
  });

/**
 * A running agent's row: its task whole on its own line, how long it has worked, and what it runs as and does now under
 * it — or that it waits its turn, or on the person.
 * @param {any} r  a row of the page's list
 * @returns {{ name: string, since: number, does: string, tone: "running" | "warn", title: string }}
 */
export function agentRow(r) {
  const last = r.exchanges.at(-1);
  const task = String((r.exchanges.length > 1 ? last?.description : r.description) || r.description || "");
  const waits = waitLine(r);
  const asks = !!yourAsk(r.progress);
  const model = prettyModel(r.model) || r.model;
  const card = r.card && !r.team ? r.card.name : "";
  const held = contextGauge(r.progress)?.held;
  return {
    name: task,
    since: sinceOf(r),
    does: [card, model, machineWords(r), asks ? "asks you" : waits ? "waits its turn" : liveLine(r.progress).replace(/\s+/g, " ")].filter(Boolean).join(" · "),
    tone: asks ? "warn" : "running",
    title: [task, [r.model, r.effort].filter(Boolean).join(" · "), r.progress?.round ? `Step ${r.progress.round}` : "", held ? `Its context holds ${held}` : "", waits, r.exchanges.length > 1 ? `A follow-up: it began as “${r.description}”` : "", "Open its conversation"].filter(Boolean).join("\n"),
  };
}

/** @typedef {{ text: string, state: "done" | "doing" | "next", since?: number | null, step?: string, id?: string }} PlanItem */
/** The items in progress a plan's part names, and those to come. */
const DOING_SHOWN = 3;
const NEXT_SHOWN = 2;

/**
 * The plan around where it stands: what was done last, what is in progress, what comes next, and how many more wait —
 * of the task graph where the Plan page shows it, else of the agent's checklist, so the two always say one plan.
 * `marks`: each of its parts' state, in its order. Null without one.
 * @param {{ plan?: any[], graph?: any, planned?: "plan" | "graph" | null }} m @param {{ atWork: boolean }} o  `atWork`: its turn runs
 * @returns {{ done: number, all: number, items: PlanItem[], more: number, marks: PlanItem["state"][] } | null}
 */
export function planAround({ plan = [], graph = null, planned = null }, { atWork }) {
  const shows = pageOf({ plan, graph, planned }, false).shows;
  /** @type {(PlanItem & { at?: number })[]} */
  let all = [];
  if (shows === "graph" && !graph.closed) {
    const view = drawnView(graph, { atWork });
    const next = (/** @type {any} */ t) => (t.ready ? 0 : 1);
    all = view.tasks
      .filter((/** @type {any} */ t) => t.state !== "dropped" && !t.subtasks?.length)
      .map((/** @type {any} */ t) => {
        const steps = t.list?.length ? t.list : null;
        const at = steps ? steps.findIndex((/** @type {any} */ s) => s.status === "doing") : -1;
        const open = !["done", "waiting", "paused", "failed"].includes(t.state);
        return { text: String(t.name || t.id), id: String(t.id), at: Number(t.endedAt) || 0, order: next(t), state: t.state === "done" ? "done" : open ? "doing" : "next", since: open ? Number(t.startedAt) || null : null, step: open && at >= 0 ? `${at + 1} of ${steps.length}: ${steps[at].text}` : "" };
      });
    all = [...all.filter((x) => x.state !== "next"), ...all.filter((x) => x.state === "next").sort((/** @type {any} */ a, /** @type {any} */ b) => a.order - b.order)];
  } else if (shows === "checklist") all = plan.map((p, i) => ({ text: String(p.text || ""), at: i, state: p.status === "done" ? "done" : p.status === "doing" ? "doing" : "next" }));
  if (!all.length) return null;
  const doing = all.filter((x) => x.state === "doing");
  const next = all.filter((x) => x.state === "next");
  const done = all.filter((x) => x.state === "done");
  // The one done before where it stands: a list worked out of its order still reads downward.
  const here = shows === "checklist" ? all.findIndex((x) => x.state !== "done") : -1;
  const last = (here > 0 ? done.filter((x) => /** @type {number} */ (x.at) < here) : done).reduce((/** @type {any} */ a, x) => (!a || (x.at || 0) >= (a.at || 0) ? x : a), null);
  // Nothing in progress: what comes next says where it stands.
  const items = [...(last ? [last] : []), ...doing.slice(0, DOING_SHOWN), ...next.slice(0, doing.length ? NEXT_SHOWN : NEXT_SHOWN + 1)];
  return {
    done: done.length,
    all: all.length,
    items: items.map(({ text, state, since, step, id }) => ({ text, state, ...(since ? { since } : {}), ...(step ? { step } : {}), ...(id ? { id } : {}) })),
    more: doing.length + next.length - items.filter((x) => x.state !== "done").length,
    marks: all.map((x) => x.state),
  };
}

/**
 * Changes waiting for the agent to apply (`waits`) and unseen failures of your own attempts (`failed`).
 * Results kept aside, graph tasks, self-started agents and team workers have their own destinations.
 * @param {readonly any[]} rows  the chat's sub-agents, as the page lists them @param {(r: any) => boolean} [seen]
 * @returns {{ row: any, fact: string, tone: "warn" | "error", kind: "waits" | "failed" }[]}
 */
export function stillOpenRows(rows, seen = failureSeen) {
  /** @type {{ row: any, fact: string, tone: "warn" | "error", kind: "waits" | "failed" }[]} */
  const out = [];
  for (const r of rows) {
    if (r.status === "running" || r.origin === "self" || r.aside || r.task || r.team) continue;
    const files = Number(r.work?.pending) || 0;
    if (files > 0) {
      out.push({ row: r, fact: `its change waits for the agent to apply it — ${files} file${files === 1 ? "" : "s"}`, tone: "warn", kind: "waits" });
      continue;
    }
    const failed = agentFailure(r);
    if (failed && !seen(r)) out.push({ row: r, fact: `${failed} — open its thread to try again`, tone: "error", kind: "failed" });
  }
  return out;
}
/**
 * How many of each are still open (`stillOpenRows`), as the capsule counts them.
 * @param {readonly { kind: "waits" | "failed" }[]} open @returns {{ waits: number, failed: number }}
 */
export const openCounts = (open) => ({ waits: open.filter((o) => o.kind === "waits").length, failed: open.filter((o) => o.kind === "failed").length });
