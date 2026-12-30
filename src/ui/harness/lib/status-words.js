// @ts-check
// What the chat's status says, in words, pure, for the page (conversation/status-panel.js, status-sections.js) and the
// phone's app: the capsule's few words (`capsuleWords`), and its popover's: what goes on now and since when, what waits
// for the person, the plan around where it stands, and the agents at work with what each does.
import { agoShort } from "../../lib/format.js";
import { contextGauge, liveLine, machineWords, rowWords, waitLine, yourAsk } from "./agent-words.js";
import { comeBackClock, comeBackFact, comeBackTitle, idleWakeFact, wakeAgainClock, wakeAgainFact, wakeAgainTitle } from "./come-back.js";
import { ranFor } from "./compacting-words.js";
import { prettyModel } from "./families.js";
import { agentFailure } from "./now.js";
import { TURN_STATES } from "./overview.js";
import { drawnView, pageOf } from "./plan-state.js";

/**
 * What the status reads of the chat, as the page hands it: the floating panel's model, and the capsule's facts.
 * @typedef {{ plan?: any[], graph?: any, planned?: "plan" | "graph" | null, subagents?: any[], subagentsQueued?: number, agentTasks?: { who: string, tasks: any[] } | null,
 *   goal?: any, git?: any, terminals?: any[],
 *   turn?: { phase: string, startedAt: number | null, round: number, error: string, doing?: string, state?: string | null, asks?: string } | null,
 *   compacting?: { since?: number, percent?: number | null, stoppable?: boolean } | null,
 *   coder?: { name: string, sentAt: number | null } | null,
 *   commands?: import("./commands.js").CommandRow[], cwd?: string, nameOf?: (agent: string) => string,
 *   comeBack?: import("./come-back.js").ComeBack | null, idleWake?: import("./come-back.js").IdleWake | null,
 *   wakeAgain?: import("./come-back.js").WakeAgain | null }} StatusModel
 *   `plan`, `graph`, `planned`: its checklist, its task graph and which it planned on last (views/plan.js `planOf`);
 *   `turn`: what the chat's turn does now (lib/overview.js `turnNow`); `compacting`: the compaction running for it, as
 *   the server last said; `coder`: the coding agent that runs it, and when the running turn reached it; `commands`: the
 *   commands its agents run in the background (HarnessV4_Background_Plan E38), `cwd` the chat's folder and `nameOf` a
 *   sub-agent's name, for their rows; `comeBack`: the come-back its agent set, while it waits (the Designer's of 10-27);
 *   `idleWake`: Filament's check-in on its agent idle while its command runs (app/sessions/idle-wake.js, 11-08);
 *   `wakeAgain`: when Filament tries again a turn of its own in the chat that failed before its agent did anything
 *   (app/sessions/wake.js).
 */

/** A span of time in a capsule's few words: "45s", "17m", "1h 05m". @param {number} ms */
const spanWords = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
};

/** An error's first words, as the capsule has room for: its first line, cut at 40. @param {string} text */
const errorWords = (text) => {
  const line = String(text || "").split("\n")[0].replace(/^(error|upstream error)\s*:\s*/i, "").trim();
  return line.length > 40 ? `${line.slice(0, 39)}…` : line;
};

/** @param {number} n @param {string} one */
const counted = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * What the capsule says (proposal_ux §4.2): what waits for you first — the turn's question and the agents' — then a
 * compaction making room, the work, Filament's try again at a turn of its own that failed (Tries again | 15:40, grey,
 * its error and what carries the try on hover), an error the newest turn stopped on, the come-back its agent set (the
 * Designer's of 10-27: Comes back | 14:32, grey), and what is still open (Still open | 2, grey); hidden while nothing
 * runs or waits. A come-back beside any other state keeps that state's capsule, and its title says when it comes back;
 * so does the try again beside work still running. `lead` and `more` are its two parts, a rule between them.
 * @param {{ turn: { phase: string, startedAt: number | null, round: number, error: string } | null,
 *   compacting: { since?: number, percent?: number | null, stoppable?: boolean } | null, working: number, asking: number, tasks: number, commands?: number,
 *   comeBack?: import("./come-back.js").ComeBack | null, idleWake?: import("./come-back.js").IdleWake | null,
 *   wakeAgain?: import("./come-back.js").WakeAgain | null, open?: { waits: number, failed: number }, now: number }} s
 *   `working`, `asking`: the chat's agents at work and those of them that ask you; `tasks`: its coding agent's own
 *   tasks running; `commands`: the commands its agents run in the background (HarnessV4_Background_Plan E38-D1);
 *   `comeBack`: the come-back its agent set, while it waits; `idleWake`: Filament's check-in on the idle agent, said on
 *   the title while its commands run; `wakeAgain`: when Filament tries again its turn that failed (app/sessions/wake.js);
 *   `open`: its sub-agents' changes that wait for its agent, and its failed ones you have not opened (`openCounts`)
 * @returns {{ state: "idle" | "working" | "asks" | "room" | "stopped" | "later", lead: string, more: string, title: string }}
 */
export function capsuleWords(s) {
  const phase = s.turn?.phase || "none";
  const commands = s.commands || 0;
  const busy = s.working + s.tasks + commands;
  const asks = (phase === "asks" ? 1 : 0) + s.asking;
  const back = s.comeBack ? ` · ${comeBackFact(s.comeBack)}` : "";
  if (asks)
    return { state: "asks", lead: `Needs you · ${asks}`, more: busy ? `${busy} working` : "", title: `${counted(asks, "question")} for you${busy ? `, ${busy} at work` : ""}${back}` };
  if (s.compacting) {
    const p = s.compacting.percent;
    const how = p != null && Number.isFinite(Number(p)) ? `${Math.round(Number(p))}%` : ranFor(s.now - (Number(s.compacting.since) || s.now));
    return { state: "room", lead: "Making room", more: how, title: `A compaction makes room in the context window${back}` };
  }
  // The turn's clock is the live line's under it, alone (the Designer's review of 10-24: four "Working"s, their clocks
  // a second apart): the capsule says its step, and how long on hover.
  if (phase === "running") {
    const took = s.turn?.startedAt ? spanWords(s.now - s.turn.startedAt) : "";
    const step = s.turn?.round ? `step ${s.turn.round}` : "";
    return { state: "working", lead: "Working", more: step, title: `${["The agent works on your message", step, took ? `${took} so far` : "", busy ? `${busy} at work beside it` : ""].filter(Boolean).join(" · ")}${back}` };
  }
  if (busy) {
    const more = [s.working ? counted(s.working, "agent") : "", s.tasks ? counted(s.tasks, "task") : "", commands ? counted(commands, "command") : ""].filter(Boolean).join(" · ");
    const idle = s.idleWake ? ` · Filament ${idleWakeFact(s.idleWake)} if nothing else comes` : "";
    const again = s.wakeAgain ? ` · Filament ${wakeAgainFact(s.wakeAgain, s.now)}` : "";
    return { state: "working", lead: "Working", more, title: `The turn is over; ${more} still at work${idle}${again}${back}` };
  }
  if (s.wakeAgain) {
    const failed = phase === "failed" && s.turn?.error ? `The turn failed: ${String(s.turn.error).trim().replace(/\.+$/, "")}. ` : "";
    return { state: "later", lead: "Tries again", more: wakeAgainClock(s.wakeAgain, s.now), title: `${failed}${wakeAgainTitle(s.wakeAgain, s.now)}${back}` };
  }
  if (phase === "failed") return { state: "stopped", lead: "Stopped", more: errorWords(s.turn?.error || ""), title: `${s.turn?.error || "The newest turn stopped with an error"}${back}` };
  if (s.comeBack) return { state: "later", lead: "Comes back", more: comeBackClock(s.comeBack), title: comeBackTitle(s.comeBack) };
  const open = (s.open?.waits || 0) + (s.open?.failed || 0);
  if (open) {
    const w = s.open?.waits || 0;
    const f = s.open?.failed || 0;
    const said = [
      w ? (w === 1 ? "A sub-agent's change waits for the agent to apply it" : `${w} sub-agents' changes wait for the agent to apply them`) : "",
      f ? (f === 1 ? "a sub-agent failed, and you have not opened its thread yet" : `${f} sub-agents failed, and you have not opened their threads yet`) : "",
    ].filter(Boolean);
    const title = said.join("; ");
    return { state: "later", lead: "Still open", more: String(open), title: `${title.charAt(0).toUpperCase()}${title.slice(1)}` };
  }
  return { state: "idle", lead: "", more: "", title: "" };
}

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
 * @param {StatusModel} m @param {number} now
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
 * @param {readonly any[]} rows  the chat's sub-agents, as the page lists them
 * @returns {{ row: any, fact: string, tone: "warn" | "error", kind: "waits" | "failed" }[]}
 */
export function stillOpenRows(rows) {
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
    if (failed) out.push({ row: r, fact: `${failed} — open its thread to try again`, tone: "error", kind: "failed" });
  }
  return out;
}
/**
 * How many of each are still open (`stillOpenRows`), as the capsule counts them.
 * @param {readonly { kind: "waits" | "failed" }[]} open @returns {{ waits: number, failed: number }}
 */
export const openCounts = (open) => ({ waits: open.filter((o) => o.kind === "waits").length, failed: open.filter((o) => o.kind === "failed").length });
