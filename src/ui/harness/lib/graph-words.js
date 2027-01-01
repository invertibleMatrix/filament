// @ts-check
// The task graph in words, pure, for the Plan page (views/task-graph.js) and the phone's Plan: who does a task, what it
// does now or waits for, when it moved and how long it took, what its check, its review and its merge came to, the
// task the eye should go to, and the head's figures.
import { ago, usd } from "../../lib/figures.js";
import { askWords, listWords, stoppedWords, whoOfTask } from "./agent-words.js";
import { askingOf, drawnState, drawnView } from "./plan-state.js";

/** @typedef {import("./plan-state.js").TaskProgress} TaskProgress */

/** The states that call for you, and their word on the box: the only boxes that carry one. */
// A change ready in its copy calls for an apply too — the planner's, or yours (the owner's of 11-02).
export const CALLS = Object.freeze({ asking: "Asks you", failed: "Failed", yours: "Ready to apply" });

/** Who does one of the agent's own tasks, in words (G2-1, G3-1) — and a command task, under any planner (V2-3). */
export const WHO = Object.freeze({ you: "the agent", "sub-agent": "an agent", explorer: "an explorer", command: "Filament runs its commands — no model" });

/** A run's time as Filament's words say it: "4 s", "3 min". @param {number} ms */
export const runTime = (ms) => (ms < 120_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`);

/**
 * How many of a command task's runs go side by side, in the page's words: never "lanes", the field's name, which the
 * Space's page keeps for a folder or worktree a chat works in (the owner's of 11-12). @param {number} n
 */
export const atATime = (n) => (n === 1 ? "one at a time" : `${n} at a time`);

/** A command task's runs so far, in a line (V2-3). @param {{ ran: number, passed: number, of: number, lanes: number }} p */
export const goingWords = (p) => `${p.ran} of ${p.of} so far, ${p.passed} passed, ${atATime(p.lanes)}`;

/** Whoever plans the graph, in the page's words: the agent, and the agents it launches. */
export const PLANNER_WORDS = Object.freeze({ planner: "the agent", Planner: "The agent", worker: "agent", workers: "agents" });
/** @typedef {typeof PLANNER_WORDS} PlannerWords */

/** Who does a task, in words: the agent's own by what they are, a past team's member by its tag. @param {string} as */
export const whoWords = (as) => (Object.hasOwn(WHO, as) ? WHO[/** @type {keyof typeof WHO} */ (as)] : whoOfTask(as).word);

/** Who reads a change before it merges. */
export const REVIEWER = "Reviewer";

/** Who does a task: a started one's worker as it ran (G3-2), else as it was planned. @param {any} t */
export const doerOf = (t) => (t.state === "waiting" ? t.by : t.ranAs || t.by);

/**
 * What runs at once among some tasks (the owner's of 11-09: "Step 1 · 2 in parallel" over two tasks of the agent's
 * own, which does one thing at a time): each sub-agent's, explorer's or worker's task that runs — not one whose worker
 * waits for a slot, nor one whose call waits for your answer — each reviewer reading, each command task's runs, each
 * check of Filament's, a merge under way — one: Filament applies one change at a time — and the planner's own running
 * tasks as one lane whatever their number, none between its turns. A step with sub-tasks runs as they do: not counted.
 * @typedef {{ own: number, sub: number, explorer: number, worker: number, reviewer: number, command: number, check: number, merge: number }} Lanes
 * @param {readonly any[]} ts  graphView's tasks, as drawn @param {Map<string, TaskProgress> | null | undefined} progress
 * @returns {Lanes}
 */
export const lanesOf = (ts, progress) => {
  const n = { own: 0, sub: 0, explorer: 0, worker: 0, reviewer: 0, command: 0, check: 0, merge: 0 };
  for (const t of ts) {
    if (t.subtasks?.length) continue;
    const st = drawnState(t, progress);
    if (st === "checking") n.check++;
    else if (st === "merging" && t.step !== "back") n.merge = 1;
    else if (st === "review" && t.step === "reading" && t.slot?.agent !== t.reviewer) n.reviewer++;
    else if (st !== "running" || t.between || (t.slot && t.slot.agent === t.agent)) continue;
    else if (t.by === "you") n.own = 1;
    else if (t.by === "command") n.command++;
    else {
      const as = doerOf(t);
      if (as === "sub-agent") n.sub++;
      else if (as === "explorer") n.explorer++;
      else n.worker++;
    }
  }
  return n;
};

/** How many lanes run at once: the head's figure. @param {Lanes} n */
export const laneCount = (n) => n.own + n.sub + n.explorer + n.worker + n.reviewer + n.command + n.check + n.merge;

/**
 * The task the card shows (D17): the one chosen while it is still there; else the one that needs you — the first whose
 * worker asks you, then the first failed one, which waits on whoever plans — else the first running or paused,
 * checking, in review, merging, step under way at rest (`restingSteps`), ready or waiting one, else the newest.
 * @param {any} view @param {string | null | undefined} chosen @param {Map<string, TaskProgress> | null} [progress]
 */
export function chosenTask(view, chosen, progress = null) {
  /** @type {any[]} */
  const tasks = view.tasks;
  return (
    tasks.find((t) => t.id === chosen) ||
    tasks.find((t) => drawnState(t, progress) === "asking") ||
    tasks.find((t) => t.state === "failed") ||
    tasks.find((t) => (t.state === "running" && !t.resting) || t.state === "paused") ||
    tasks.find((t) => t.state === "checking") ||
    tasks.find((t) => t.state === "review") ||
    tasks.find((t) => t.state === "merging") ||
    tasks.find((t) => t.resting) ||
    tasks.find((t) => t.ready) ||
    tasks.find((t) => t.state === "waiting") ||
    tasks.at(-1)
  );
}

/**
 * What runs of a graph now, as its head counts it ("2 running", `lanesOf`): none of the agent's own between its turns
 * (`betweenTurns`, as `drawGraph` draws it) — the header's Plan button says work is under way by it (the owner's of
 * 11-10, panes/pane-buttons.js).
 * @param {any} view  graphView's answer
 * @param {{ atWork?: boolean, progress?: Map<string, TaskProgress> | null }} [o]  as `drawGraph`'s
 */
export function runningNow(view, o = {}) {
  if (!view?.tasks?.length) return 0;
  return laneCount(lanesOf(drawnView(view, o).tasks.filter((/** @type {any} */ t) => !t.subtasks?.length), o.progress));
}

/** A span of time in whole minutes, in words: "under a minute", "8 min", "1 h 05 min". @param {number} ms */
export function minutesWords(ms) {
  const min = Math.floor(Math.max(0, Number(ms) || 0) / 60000);
  if (min < 1) return "under a minute";
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min`;
}

/**
 * How long the graph has run: from its start to its close, to its last task's end once nothing is open, or to now — a
 * failed task is open: it waits on whoever plans.
 * @param {any} view @param {number} now
 */
export function graphSpan(view, now) {
  /** @type {any[]} */
  const tasks = view.tasks;
  const open = tasks.some((t) => t.state === "waiting" || t.state === "running" || t.state === "paused" || t.state === "checking" || t.state === "review" || t.state === "merging" || t.state === "failed");
  const end = view.closed?.at || (open ? now : Math.max(...tasks.map((t) => t.endedAt)));
  return Math.max(0, end - view.startedAt);
}

/** The needs of a task not done yet. @param {any} t @param {Map<string, any>} byId @returns {string[]} */
export const openNeeds = (t, byId) => t.needs.filter((/** @type {string} */ n) => byId.has(n) && byId.get(n).state !== "done");

/** What a merge brought into the folder: "2 files (+14 −3)". @param {{ files: number, added: number, removed: number }} m */
export const mergedWords = (m) => `${m.files} file${m.files === 1 ? "" : "s"} (+${m.added} −${m.removed})`;

/** A task's worker, or its reviewer, that waits for a slot, in a line's words (SUB-3). */
export const SLOT_WAITS = "waits for a slot";

/**
 * The agent's own task's line while its checklist is its steps (the owner's of 11-11): the step it is on, else the one
 * blocked, else how many are done. @param {{ text: string, status: string }[]} list
 */
export function stepsLine(list) {
  const at = list.findIndex((s) => s.status === "doing");
  const stuck = at < 0 ? list.findIndex((s) => s.status === "blocked") : -1;
  const i = at >= 0 ? at : stuck;
  if (i >= 0) return `step ${i + 1} of ${list.length}${stuck >= 0 ? " blocked" : ""} · ${list[i].text}`;
  return `${list.filter((s) => s.status === "done").length} of ${list.length} steps done`;
}

/**
 * A task in review, on its card's line (G3-3): its reviewer reading — with its newest tool, from the feed — or to
 * start: stopped by the developer, by its lead or by the agent itself, held until the next tasks call of whoever plans,
 * or next; or the changes it asked on their way to the worker.
 * @param {any} t @param {any} view @param {Map<string, TaskProgress> | null | undefined} progress @param {PlannerWords} w
 */
export function reviewLine(t, view, progress, w) {
  if (t.step === "asked") return `changes asked · round ${t.reviews.length} of ${view.reviewRounds}`;
  const round = `${REVIEWER} · round ${t.reviews.length + 1} of ${view.reviewRounds}`;
  if (t.step !== "reading") return `${round} · ${t.stopped ? stoppedWords(t.stopped) : view.planning ? "waits for your Approve" : view.held ? `held until ${w.planner}'s next tasks call` : "starts next"}`;
  // Its reviewer waits for a slot (the bug hunt of 10-30, SUB-3): it starts by itself once one is free.
  if (t.slot && t.slot.agent === t.reviewer) return `${round} · ${SLOT_WAITS} · ${t.slot.why}`;
  const p = progress?.get(t.id);
  return p && p.agent === t.reviewer && p.tool ? `${round} · ${`${p.tool.name} ${p.tool.args}`.trim()}` : round;
}

/**
 * A task's newest line: what was done or merged, why it was dropped or failed, a merge
 * under way, a review's round, the call a worker asks you about, a running worker's round and newest tool — fixing its
 * review's changes — when the agent's own task started — under a lead, that it waits for a worker — who starts a ready
 * one, that the developer stopped it — it waits, its needs done, for the next tasks call — or the needs it waits on.
 * @param {any} t @param {Map<string, any>} byId @param {number} now @param {any} view
 * @param {Map<string, TaskProgress> | null | undefined} progress @param {PlannerWords} w
 */
export function nowLine(t, byId, now, view, progress, w) {
  const st = drawnState(t, progress);
  // Applied with git's conflict markers in some files: said, never read as clean (the Hunter's of 10-28). Its files
  // still uncommitted in the folder, said until they are committed (11-09).
  if (st === "done") return t.merged ? `${t.uncommitted?.length ? "applied, not committed" : "applied"} · ${mergedWords(t.merged)}${t.merged.marked?.length ? ` · markers in ${listWords(t.merged.marked.map((/** @type {string} */ p) => p.split("/").pop() || p))}` : ""}` : t.summary;
  if (st === "checking") return `Filament runs its check · ${(t.check || []).join(", then ")}`;
  // Its change did not merge (10-28): it waits in its copy for the developer to resolve it in Changes.
  if (st === "failed" && t.failures?.cause === "merge" && t.agent) return `didn't apply: ${/overlaps? yours/.test(t.why) ? "overlaps your edits" : "it can't come in as it stands"} · Resolve in Changes`;
  if (st === "dropped" || st === "failed") return t.why;
  if (st === "merging" && t.step === "back") return `sent back by Filament: the folder's check · ${t.agent} next`;
  if (st === "merging") return t.overruled || t.overruledBy ? `3-way apply · on ${t.overruledBy === "planner" ? `${w.planner}'s` : "the lead's"} word` : "3-way apply";
  // The developer's side run (10-28): its launch on its way, or waiting for the agent's turn.
  if (st === "starting") return t.side.starts === "turn" ? `when ${w.planner}'s turn ends · ${t.side.model}` : `${t.side.folder === "copy" ? "making its copy" : "in your folder"} · ${t.side.model}`;
  // Ready (the owner's of 11-02): its change waits in its copy for its apply — the planner's, or yours from Changes.
  if (st === "yours") return `${filesWords(t.report?.totals?.files ?? t.report?.files?.length ?? 0)} wait in its copy for its apply · Review in Changes`;
  if (st === "review") return reviewLine(t, view, progress, w);
  // A step's work is its sub-tasks', under a lead too.
  if (st === "underway") return restWords(t, byId, progress, w);
  // A command task's runs, as they go (V2-3).
  if (t.by === "command" && st === "running") return t.progress ? `${t.progress.ran} of ${t.progress.of} runs · ${t.progress.passed} passed` : `Filament runs it · started ${ago(t.startedAt, now)}`;
  const doer = whoOfTask(doerOf(t));
  const who = doer.worker ? doer.word : t.agent;
  if (st === "asking") {
    const a = askWords(/** @type {{ tool: string, args: string }} */ (askingOf(t, progress)));
    return `${t.state === "review" ? REVIEWER : who} · ${a.verb}${a.what ? ` ${a.what}` : ""}`;
  }
  // Left on purpose with its checkpoint (E36): which one, and when.
  if (st === "paused") return t.checkpoint ? `paused · ${String(t.checkpoint.title).replace(/^Checkpoint/, "checkpoint").replace(" · ", ", ")}` : "paused";
  if (st === "running") {
    if (t.between) return `between turns — goes on at ${w.planner}'s next turn`;
    // A coding agent's own task its launch named (10-28): who works on it, on which model, where.
    // In your folder beside another that writes its files (g1, `mergesWith`'s folder): the box says so.
    if (t.by === "you" && t.helper) return `${t.helper.model} · ${t.helper.copy ? "its copy" : "your folder"} · ${t.helper.agent}${(t.mergesWith || []).some((/** @type {any} */ m) => m.folder) ? ` · writes beside ${listWords(t.mergesWith.filter((/** @type {any} */ m) => m.folder).map((/** @type {any} */ m) => m.task))} there` : ""}`;
    if (t.by === "you") return t.list?.length ? stepsLine(t.list) : `started ${ago(t.startedAt, now)}`;
    const p = progress?.get(t.id);
    const mine = p && p.agent === t.agent ? p : null;
    const tool = mine?.tool ? `${mine.tool.name} ${mine.tool.args}`.trim() : "";
    // The developer's side run: its model and where it works say who it is (10-28); a worker, where its launch put it (11-09).
    const by = t.side ? `${t.side.model} · ${t.side.folder === "copy" ? "its copy" : "your folder"}` : t.workspace ? `${who} · ${WORKSPACE_WORDS[t.workspace] || t.workspace}` : who;
    // Its worker waits for a slot (the bug hunt of 10-30, SUB-3): it starts by itself once one is free.
    if (t.slot && t.slot.agent === t.agent) return `${by} · ${SLOT_WAITS} · ${t.slot.why}`;
    // Its merge undone, it fixes its change against the folder's check (V2-2).
    if (t.gate?.kind === "undone" && t.gate.back?.n) return `fixing the folder's check · ${t.gate.back.n} of ${GATE_RETURNS}${tool ? ` · ${tool}` : ""}`;
    if (t.reviews.length) return `fixing its review · round ${t.reviews.length} of ${view.reviewRounds}${tool ? ` · ${tool}` : ""}`;
    return mine ? `${by} · round ${mine.round}${tool ? ` · ${tool}` : ""}` : `${by} · started ${ago(t.startedAt, now)}`;
  }
  if (st === "ready") return t.by === "you" ? "ready to start" : view.planning ? "waits for your Approve" : view.held ? `held until ${w.planner}'s next tasks call` : t.resume ? `${t.resume} goes on with it` : "Filament starts it";
  if (t.stopped) return stoppedWords(t.stopped);
  // Planned from your message by the fork that weighed it (the owner's forked steer of 11-04): nothing starts it.
  if (t.proposed) return `proposed from your message · waits for ${w.planner} to take it on`;
  // A need whose change is ready and not applied yet holds it (the owner's of 11-02): its apply frees it.
  const open = openNeeds(t, byId);
  const unapplied = open.filter((n) => byId.get(n).state === "merging" && byId.get(n).step === "yours");
  return unapplied.length === open.length ? `waits for the apply of ${open.join(", ")}` : `waits for ${open.join(", ")}`;
}

/**
 * A step under way at rest (`restingSteps`), in its line's words: where its sub-tasks stand — failed, asking you, ready
 * to apply, paused, between the planner's turns, ready — else that none of them is at work.
 * @param {any} t @param {Map<string, any>} byId @param {Map<string, TaskProgress> | null | undefined} progress @param {PlannerWords} w
 */
export function restWords(t, byId, progress, w) {
  /** @type {any[]} */
  const kids = (t.subtasks || []).map((/** @type {string} */ id) => byId.get(id)).filter(Boolean);
  /** @param {string} st */
  const at = (st) => kids.filter((k) => (k.between ? "between" : drawnState(k, progress)) === st).map((k) => k.id);
  /** @type {[string, string, string][]} */
  const ways = [["failed", "failed", "failed"], ["asking", "asks you", "ask you"], ["yours", "ready to apply", "ready to apply"], ["paused", "paused", "paused"], ["between", `between ${w.planner}'s turns`, `between ${w.planner}'s turns`], ["ready", "ready", "ready"]];
  const said = ways.map(([st, one, many]) => ({ ids: at(st), one, many })).filter((x) => x.ids.length).map((x) => `${listWords(x.ids)} ${x.ids.length === 1 ? x.one : x.many}`);
  return said.length ? said.join(" · ") : "none of its sub-tasks at work";
}

/** How many files, in words. @param {number} n */
export const filesWords = (n) => `${n} ${n === 1 ? "file" : "files"}`;

/** Where a worker works, as its launch chose (11-09), in its box's line. @type {Record<string, string>} */
export const WORKSPACE_WORDS = { folder: "your folder", worktree: "its worktree", patch: "its patch" };

/**
 * When a task moved, in words: added, started — paused, and when; between its planner's turns — or ended, and how
 * long it took, once it had started.
 * @param {any} t @param {number} now @param {PlannerWords} w
 */
export function whenWords(t, now, w) {
  const st = drawnState(t);
  if (st === "checking") return `marked done ${ago(t.endedAt, now)} · Filament checks it now`;
  if (st === "done" || st === "dropped" || st === "failed") return `${st} ${ago(t.endedAt, now)}${t.startedAt ? ` · took ${minutesWords(t.endedAt - t.startedAt)}` : ""}`;
  if (st === "paused") return `started ${ago(t.startedAt, now)}${t.checkpoint ? ` · paused ${ago(t.checkpoint.at, now)}` : ""}`;
  if (t.between) return `started ${ago(t.startedAt, now)} · between ${w.planner}'s turns`;
  if (st === "starting") return `you ran it ${ago(t.side.at, now)}`;
  return st === "running" || st === "underway" || st === "review" || st === "merging" || st === "yours" ? `started ${ago(t.startedAt, now)}` : `added ${ago(t.addedAt, now)}`;
}

/** What a task took, in a line's few words: "<1 min", "8 min", "1 h 05 min". @param {number} ms */
export const tookWords = (ms) => (ms < 60_000 ? "<1 min" : minutesWords(ms));

/** A check that counted without running, as core/text.js says it. @param {number} ago */
export const countedWords = (ago) => `passed ${timeWords(ago)} earlier on the same files, so it was not run again`;

/** How many times the folder's check sends a change back before whoever plans decides (V2-2): the core's. */
export const GATE_RETURNS = 2;

/** A command's time in words: "6 s", "3 min". @param {number} ms */
export const timeWords = (ms) => (ms < 120_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`);

/**
 * The open thread of memory a task finishes (HarnessV4_GraphThreads E28), in its card's words: its id and words, then
 * how it stands — closed with the task's summary once it is done, the user's own asked about, closed when it was done,
 * closed already, or not closed and why. Null for a task that names none.
 * @param {any} t @returns {string | null}
 */
export function threadLine(t) {
  const th = t.thread;
  if (!th) return null;
  const end = th.end;
  const how = !end
    ? th.own ? "yours: once it is done, memory asks you to close it" : "Filament closes it with the task's summary once it is done"
    : end.how === "closed" ? "closed when it was done"
      : end.how === "asked" ? "yours: memory asks you to close it, on the Memory page"
        : end.how === "already" ? "it was closed already when the task was done"
          : `not closed: ${end.words}`;
  return `${th.id} · “${th.text}” — ${how}`;
}

/** What a review's round found (G3-3): it does what the task asks, the changes asked, or no review. @param {any} r */
export const roundWords = (r) =>
  r.status === null
    ? `no report${r.words ? ` — its last words: ${r.words}` : ""}`
    : r.status !== "done"
      ? `reported ${r.status}${r.left ? `: ${r.left}` : ""}`
      : r.met
        ? `it does what the task asks — ${r.evidence}`
        : `changes asked — ${r.left || r.evidence}`;

/**
 * What Filament's check of a task found, in the detail's words (V2-1): each command as it ran — a second run of a red
 * one said — then those not run; failed, with the end of its output; or not run, and why.
 * @param {any} v  the task's verdict @returns {{ words: string, output: string }}
 */
export function verdictWords(v) {
  if (v.kind === "not") return { words: `unchecked — ${v.words}`, output: "" };
  const exit = (/** @type {number | null} */ x) => (x === null ? "no exit code" : `exit ${x}`);
  const runs = [
    ...(v.runs || []).map((/** @type {any} */ r) => `${r.command}: ${r.ago !== undefined ? countedWords(r.ago) : r.first ? `${exit(r.first.exit)}, then ${exit(r.exit)} on a second run` : exit(r.exit)}`),
    ...(v.unrun || []).map((/** @type {string} */ c) => `${c}: not run`),
  ].join("; ");
  const back = v.back === 1 ? " after going back to its worker once" : v.back > 1 ? " after going back to its worker twice" : "";
  const word = v.kind === "passed" ? "passed" : v.kind === "flaky" ? "passed, flaky" : `failed${back}`;
  // A flaky one's is its first run's: what failed there (the hunt of check-wake).
  return { words: `${word} — ${runs}`, output: (v.kind === "failed" || v.kind === "flaky") && v.output ? v.output : "" };
}

/**
 * What Filament's check of the folder found as a task's change merged, in the detail's words (V2-2): passed, each
 * command; red already, so it stands; undone — sent back, which time, or not and why; not undone; on the word of
 * whoever asked it in as it stood (`asker`); or not checked, and why — with the end of a red command's output.
 * @param {any} g  the task's gate @param {string} asker  "the lead's", or its planner's
 */
export function gateWords(g, asker) {
  if (g.kind === "not") return { words: `not checked — ${g.words}`, output: "" };
  const exit = (/** @type {number | null} */ x) => (x === null ? "no exit code" : `exit ${x}`);
  /** @param {any} r */
  const ran = (r) => `\`${r.command}\` (${r.ago === undefined ? `${exit(r.exit)}, ${timeWords(r.ms)}` : countedWords(r.ago)})`;
  const reds = (g.runs || []).filter((/** @type {any} */ r) => r.exit !== 0).map(ran).join(", ");
  const b = g.broke;
  const broke = b ? (b.own ? `its own check \`${b.command}\` failed in the folder${b.before !== null && b.before !== 0 ? ", and without its change too" : ""}` : `\`${b.command}\` failed with its change and passed without`) : "";
  const back = g.back;
  const word =
    g.kind === "passed"
      ? `passed: ${(g.runs || []).map(ran).join(", ")}`
      : g.kind === "red"
        ? `red already: ${reds} failed before its change too — it stands`
        : g.kind === "reason"
          ? `red, on ${asker} word: ${reds}`
          : g.kind === "stuck"
            ? `not undone: ${broke}, and the undo did not come through cleanly — it stands, red`
            : back && "n" in back
              ? `undone, sent back (${back.n} of ${GATE_RETURNS}): ${broke}`
              : back && "twice" in back
                ? `undone, not sent back — it went back twice already: ${broke}`
                : `undone, not sent back${back?.why ? ` (${back.why})` : ""}: ${broke}`;
  return { words: word, output: g.output && g.kind !== "passed" ? g.output : "" };
}

/**
 * The head's figures: how much is done, then what runs at once (`lanesOf`: Filament's check, a reviewer reading and a
 * merge under way are work going on too; the agent's own tasks one lane, none between its turns — the owner's of 11-09)
 * and what waits paused, and in colour what asks you (orange) or failed (red, as its box, D11); then the time and the
 * spend. They count the work: a step with sub-tasks is counted in them (graphView's counts likewise). A graph still to
 * start has no time yet.
 * @param {any} view  graphView's answer, as drawn (`drawnView`) @param {Map<string, TaskProgress> | null | undefined} progress @param {number} now
 * @returns {{ text: string, call?: "asking" | "failed" }[]}
 */
export function headFigures(view, progress, now) {
  const c = view.counts;
  const work = view.tasks.filter((/** @type {any} */ t) => !t.subtasks?.length);
  const drawn = work.map((/** @type {any} */ t) => drawnState(t, progress));
  /** @param {string} st */
  const many = (st) => drawn.filter((/** @type {string} */ x) => x === st).length;
  const going = laneCount(lanesOf(work, progress));
  return [
    { text: `${c.done} of ${c.total - c.dropped} done` },
    ...(going ? [{ text: `${going} running` }] : []),
    ...(many("paused") ? [{ text: `${many("paused")} paused` }] : []),
    ...(many("asking") ? [{ text: `${many("asking")} ${many("asking") === 1 ? "asks" : "ask"} you`, call: /** @type {const} */ ("asking") }] : []),
    ...(many("failed") ? [{ text: `${many("failed")} failed`, call: /** @type {const} */ ("failed") }] : []),
    ...(view.startedAt ? [{ text: minutesWords(graphSpan(view, now)) }] : []),
    ...(Number(view.spentUsd) > 0 ? [{ text: `${usd(view.spentUsd)} by ${PLANNER_WORDS.workers}` }] : []),
  ];
}
