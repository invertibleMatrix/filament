// @ts-check
// How a chat's plan stands, pure, for the Plan page (views/plan.js, views/task-graph.js), the status's words and the
// phone's app: whether the graph or the checklist is the plan now (`pageOf`), and the graph's tasks in the states they
// are drawn in (`drawnView`, `drawnState`): between the agent's turns, a step at rest, a worker that asks you.
import { yourAsk } from "./agent-words.js";

/**
 * Whether the agent's checklist is the steps of a task on the open graph (the owner's of 11-11), as the graph says it
 * (core/task-graph.js `graphView`): a task of it holds the steps (`stepsOf`), and the checklist as last sent is those
 * steps (`stepsListed`) — not a later list that named the graph's tasks or became tasks of its own. Where a list goes is
 * the graph's to say (`applyPlan`): the page matches no text of its own, which a day of fixes could not keep in step
 * with the graph's rule. The graph is the plan then, its checklist inside it.
 * @param {any} graph
 */
export const stepsOnGraph = (graph) => !!graph && !graph.closed && !!graph.stepsOf && graph.stepsListed === true;

/**
 * What the Plan page shows (D19), by the tab badge's own rule (plan.js `planCount`): the graph while the agent planned on it
 * last, there is no checklist, or the checklist is the steps of a task on it (the owner's of 11-11: its box says them,
 * `stepsOnGraph`); else the checklist the agent keeps now, the session's older graph — closed, or left for the checklist — a
 * press away (`older`: the person's Show the graph). `other`: the page shows one of the two, and the other is there to
 * show.
 * @param {{ plan: any[], graph: any, planned: "plan" | "graph" | null }} d @param {boolean} older
 * @returns {{ shows: "graph" | "checklist" | "", other: boolean }}
 */
export function pageOf({ plan, graph, planned }, older) {
  if (graph && (planned !== "plan" || !plan.length || stepsOnGraph(graph))) return { shows: "graph", other: false };
  if (!plan.length) return { shows: "", other: false };
  return graph ? { shows: older ? "graph" : "checklist", other: true } : { shows: "checklist", other: false };
}

/**
 * What the view draws for a chat: the newest turn's checklist; the graph — the newest of the running turn's newest
 * `graph` event, the session's answer once it has landed for the chat as it stands (until then the newest one a turn's
 * events carried), and the one the page's feed brought (`graphLive`): each carries the graph's rev, so an older one
 * never draws over a newer one (HarnessV3-TaskGraph G2-10); and which way to plan the agent used last.
 * @param {any} chat @param {any} answer  the session's answer, or null while it is asked for
 * @returns {{ plan: any[], graph: any, planned: "plan" | "graph" | null }}
 */
export function planOf(chat, answer) {
  /** @type {any[]} the turns whose run events are aligned, newest first */
  const turns = [...(chat?.turns || [])].reverse().filter((t) => t?.aligned);
  const live = chat?.live?.turn?.aligned ? chat.live.turn : null;
  if (live && !turns.includes(live)) turns.unshift(live);
  /** @param {any} t @param {"plan" | "graph"} key */
  const newest = (t, key) => [...t.aligned.byRound.values()].map((x) => x[key]).filter((v) => v && (key === "graph" || v.length)).at(-1) || null;
  const ran = turns.map((t) => newest(t, "graph")).find(Boolean) || null;
  const rev = (/** @type {any} */ g) => Number(g.rev) || 0;
  const graph = [live ? newest(live, "graph") : null, answer ? answer.inForce?.graph || null : ran, chat?.graphLive || null].reduce((best, g) => (g && (!best || rev(g) > rev(best)) ? g : best), null);
  return { plan: turns.length ? newest(turns[0], "plan") || [] : [], graph, planned: turns.map((t) => t.aligned.planned).find(Boolean) || null };
}

/**
 * @typedef {{ agent: string, round: number, tool: { name: string, args: string } | null,
 *   asking?: { tool: string, args: string } | null }} TaskProgress  a running sub-agent's or worker's newest
 *   step, from its run: its round, its newest tool, and the call that waits for your answer
 */

/** The states in which work on a task goes on: its mark turns, its step's dot is blue and its bar slides. */
export const AT_WORK = new Set(["running", "checking", "review", "merging", "asking", "starting"]);
/** The drawn states whose mark turns (views.css `.tg-mark`): work going on in the task, none that asks you. */
const TURNS = new Set(["running", "checking", "review", "merging", "starting"]);

/**
 * Each state's word as a card draws it: the core's states, a ready task, a worker that asks you, the developer's side
 * run starting (10-28), its launch on its way or waiting for the agent's turn to end — and a worker's
 * change ready in its copy, waiting for its apply (the owner's of 11-02). A change going into your folder is applying:
 * one word for one act (the Designer's). A step under way that none of its sub-tasks works on (`restingSteps`).
 */
export const WORDS = Object.freeze({ done: "done", running: "running", paused: "paused", asking: "asks you", checking: "checking", review: "in review", merging: "applying", ready: "ready", waiting: "waiting", failed: "failed", dropped: "dropped", starting: "starting", yours: "ready to apply", underway: "under way" });

/**
 * Who works on a task now, by the id its feed comes from: its worker while it runs, its reviewer while it reads.
 * @param {any} t
 */
export const askerOf = (t) => (t.state === "review" ? t.reviewer : t.agent);
/**
 * The call a running task's worker, or its reading reviewer, asks you about, from the page's feed: null when it asks
 * nothing, or the step is another's — a send-back's.
 * @param {any} t @param {Map<string, TaskProgress> | null | undefined} progress
 */
export const askingOf = (t, progress) => {
  const p = progress?.get(t.id);
  return p && p.agent === askerOf(t) ? yourAsk(p) : null;
};

/**
 * A task's state as the view draws it: a waiting task whose needs are all done is ready, and a running one whose
 * worker's call waits for your answer asks you, as does one whose reviewer's call does; the developer's side run's
 * (10-28) is starting until its launch; a worker's change ready in its copy waits for its apply (the owner's of 11-02);
 * and a step that none of its sub-tasks works on is under way, at rest (`restingSteps`).
 * @param {any} t @param {Map<string, TaskProgress> | null} [progress] @returns {keyof typeof WORDS}
 */
export const drawnState = (t, progress = null) =>
  t.resting ? "underway" : t.side?.pending && t.state === "waiting" ? "starting" : t.state === "merging" && t.step === "yours" ? "yours" : t.state === "waiting" ? (t.ready ? "ready" : "waiting") : (t.state === "running" || (t.state === "review" && t.step === "reading")) && askingOf(t, progress) ? "asking" : t.state;

/** The agent's own task the graph holds running: never a step with sub-tasks (11-06), which runs as they do. @param {any} t */
const ownRunning = (t) => t.state === "running" && t.by === "you" && !t.subtasks?.length;
/**
 * The graph as it stands while the agent is not at work — its turn ended, no other runs for it: the graph keeps its
 * own running task running until its next turn, but nothing works on it, so it is drawn between turns — running, its
 * arc still (D1-1: *paused* is a pause's alone, a task left on purpose with its checkpoint; the owner's word of 10-23,
 * "it should also have been paused", drawn so that the two can be told apart). A sub-agent's, a worker's, a command's
 * and Filament's check go on without the agent's turn, and stay as they are.
 * @param {any} view  graphView's answer
 */
export const betweenTurns = (view) => (view?.tasks?.some(ownRunning) ? { ...view, tasks: view.tasks.map((/** @type {any} */ t) => (ownRunning(t) ? { ...t, between: true } : t)) } : view);

/**
 * The graph with each step under way that none of its sub-tasks works on drawn at rest (the owner's of 11-28: "top
 * level sub task container node should not spin unless any of it's sub task is in progress"): the core holds a step
 * running from its first sub-task begun until its last is done (core/task-graph.js `settleSteps`), and its arc turned
 * all that while — over sub-tasks done and ready, paused, failed, asking you or between the agent's turns. It turns
 * while the mark of one of them does; else it is under way, its arc still (`resting`). The same view where no step rests.
 * @param {any} view  graphView's answer, as drawn (`betweenTurns`) @param {Map<string, TaskProgress> | null} [progress]
 */
export function restingSteps(view, progress = null) {
  /** @type {any[] | undefined} */
  const tasks = view?.tasks;
  if (!tasks?.some((t) => t.subtasks?.length && t.state === "running")) return view;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  /** @param {any} k */
  const turns = (k) => !!k && !k.between && TURNS.has(drawnState(k, progress));
  let changed = false;
  const next = tasks.map((t) => {
    if (t.subtasks?.length && t.state === "running" && !t.subtasks.some((/** @type {string} */ id) => turns(byId.get(id)))) {
      changed = true;
      return { ...t, resting: true };
    }
    return t;
  });
  return changed ? { ...view, tasks: next } : view;
}

/**
 * The graph as `drawGraph` draws it, for whatever else reads its states — the pops (`stateChanges`), the head's count
 * (`runningNow`), the task the Plan goes to (plan.js `startedLast`): the agent's own task between its turns
 * (`betweenTurns`), and each step at rest (`restingSteps`). @param {any} view  graphView's answer
 * @param {{ atWork?: boolean, progress?: Map<string, TaskProgress> | null }} [o]  as `drawGraph`'s
 */
export const drawnView = (view, o = {}) => restingSteps(o.atWork === false ? betweenTurns(view) : view, o.progress || null);
