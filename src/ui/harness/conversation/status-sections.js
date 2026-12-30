// @ts-check
// The sections of the chat's status (conversation/status-panel.js draws them in the capsule's popover and in the panel
// that floats over the chat): what goes on now, what waits for the person, the goal, the plan around where it stands,
// the agents at work, the coding agent's own tasks, the commands and terminals that run, Filament's check-in, its try
// again and the agent's come-back, the folders. Each is drawn only when it has something to say, one row like another:
// a dot, a name on a line of its own, how long, its buttons; what it does under it. Their words are
// lib/status-words.js'.
//
// Each press that acts on the chat — a Stop, Run in background, Cancel, Don't try again, the goal's — carries
// `data-writes`, which a view-only device's page hides (harness.css); a window that follows the chat has them all, its
// press taking the chat over (lib/tab.js `takeNow`).
import { goalPreviewEl } from "./cards.js";
import { h, same } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { rowWords, statusTone, statusWord, tookOf } from "../lib/subagents.js";
import { agentTaskRows } from "../lib/agent-tasks.js";
import { commandRows } from "../lib/commands.js";
import { DROP_AGAIN_TITLE, cancelTitle, comeBackIn, comeBackRow, idleWakeRow, wakeAgainLeft, wakeAgainTitle, wakeAgainWhen } from "../lib/come-back.js";
import { branchWords, placeName } from "../lib/labels.js";
import { yourAsk } from "../lib/agent-words.js";
import { agentRow, elapsed } from "../lib/status-words.js";

/** @typedef {import("./status-panel.js").StatusIO} StatusIO */
/** @typedef {import("../lib/status-words.js").StatusModel} StatusModel */

/** Sub-agent rows the floating panel lists: every running one, then the newest ended ones up to this many in all. */
const SUBAGENT_ROWS = 5;
/** Agents at work the popover lists, those that ask first; the rest are in the Agents tab. */
const WORKING_ROWS = 6;
/** The agent's own tasks listed, the oldest first; the rest are counted under them. */
const AGENT_TASK_ROWS = 6;
/** The running commands listed; the rest are counted under them. */
const COMMAND_ROWS = 5;
/** How often their newest lines are read while their rows show (E38-D4). */
export const COMMANDS_TICK_MS = 2000;
/** The most parts a plan's strip draws one by one; a longer plan is drawn as how much of it stands where. */
const MARKS_MOST = 28;

// ---- parts ----------------------------------------------------------------------------------------------------

/** How long something has run, said again each second while it shows (`clockTicker`). @param {number | null | undefined} since */
const clock = (since) => (since ? h("span", { class: "sp-agent-time", "data-since": String(since) }, elapsed(Date.now() - since)) : null);
/**
 * A row's small button: its picture, and its word for who does not see it.
 * @param {string} icon @param {string} word @param {string} title @param {() => void} onclick @param {Record<string, any>} [attrs]
 */
const iconButton = (icon, word, title, onclick, attrs = {}) =>
  h("button", { class: "sp-ib", type: "button", title, onclick, ...attrs }, h("span", { class: "sp-ib-ic", "aria-hidden": "true", html: icon }), h("span", { class: "sp-said" }, word));
/** @param {string} title @param {() => void} onclick */
const stopButton = (title, onclick) => iconButton(ICONS.square, "Stop", title, onclick, { "data-key": "stop", "data-writes": "" });
/** A row's Stop once it was pressed, until the row goes. */
const stopping = () => h("span", { class: "sp-agent-time", "data-key": "stopping" }, "stopping…");
/**
 * A section's head: its name and its count; a button where it opens the whole of it.
 * @param {string} name @param {any} count @param {{ title: string, press: () => void } | null} [opens]
 */
const head = (name, count, opens = null) => {
  const parts = [name, h("span", { class: "sp-count" }, count)];
  return opens ? h("button", { class: "sp-section-head is-link", type: "button", "data-key": "open", title: opens.title, onclick: opens.press }, ...parts, h("span", { class: "sp-head-ic", "aria-hidden": "true", html: ICONS.chevronRight })) : h("div", { class: "sp-section-head" }, ...parts);
};

/**
 * A timer that says again how long each row shown has run, in place. @param {() => Element | null} host
 */
export function clockTicker(host) {
  /** @type {ReturnType<typeof setInterval> | null} */
  let t = null;
  const tick = () => {
    for (const el of Array.from(host()?.querySelectorAll("[data-since]") || [])) {
      const words = elapsed(Date.now() - Number(el.getAttribute("data-since")));
      if (el.textContent !== words) el.textContent = words;
    }
  };
  return {
    /** @param {boolean} on */
    set(on) {
      if (on && !t) {
        t = setInterval(tick, 1000);
        /** @type {any} */ (t).unref?.();
      } else if (!on && t) {
        clearInterval(t);
        t = null;
      }
    },
  };
}

/** The end of a running agent's row: how long it has worked, and its Stop. @param {StatusIO} cb @param {string} id @param {number} since */
const agentEnd = (cb, id, since) => (cb.stopping?.has(id) ? [stopping()] : [clock(since), stopButton("Stop it now — what it finished is kept as its report", () => cb.onStopSubagent?.(id))]);

// ---- now ------------------------------------------------------------------------------------------------------

/** What goes on now, the popover's first lines (`nowWords`). @param {StatusIO} cb @param {NonNullable<ReturnType<typeof import("../lib/status-words.js").nowWords>>} w */
export function nowSection(cb, w) {
  return h("section", { class: `sp-section sp-now${w.tone ? ` is-${w.tone}` : ""}`, "data-key": "now" },
    h("div", { class: "sp-now-line" },
      h("span", { class: `sp-now-ic${w.still ? "" : " is-live"}`, "aria-hidden": "true" }),
      h("span", { class: "sp-now-title", title: w.title }, w.title),
      clock(w.since),
      w.tone === "warn" && cb.onShowAsk ? h("button", { class: "ghost sm", type: "button", "data-key": "ask", title: "Show it in the chat", onclick: () => cb.onShowAsk?.() }, "Show it") : null),
    w.facts ? h("div", { class: "sp-now-facts" }, w.facts) : null);
}

/** The agents that ask the person, each with its question; its name opens its thread, where it is answered. @param {StatusIO} cb @param {{ id: string, name: string, since: number, asks: string }[]} asking */
export function asksSection(cb, asking) {
  return h("section", { class: "sp-section", "data-key": "asks" },
    head("Waits for you", String(asking.length)),
    ...asking.map((a) => h("div", { class: "sp-task", "data-key": a.id },
      h("div", { class: "sp-agent sp-sub tone-warn" },
        h("span", { class: "sp-sub-dot" }),
        h("button", { class: "sp-agent-name ghost", type: "button", "data-key": "name", title: "Open its conversation to answer", onclick: () => cb.onOpenSubagent?.(a.id) }, a.name),
        ...agentEnd(cb, a.id, a.since)),
      h("div", { class: "sp-task-meta" }, a.asks))));
}

/**
 * What is still open in the chat (`stillOpenRows`): a row each — who, what waits or how it failed — whose name opens its
 * thread, where its change is applied or its Retry is.
 * @param {StatusIO} cb @param {{ row: any, fact: string, tone: "warn" | "error" }[]} open
 */
export function stillOpenSection(cb, open) {
  return h("section", { class: "sp-section", "data-key": "open" },
    head("Still open", String(open.length)),
    ...open.map((o) => {
      const w = rowWords(o.row);
      return h("div", { class: "sp-task", "data-key": String(o.row.id) },
        h("div", { class: `sp-agent sp-sub tone-${o.tone}` },
          h("span", { class: "sp-sub-dot" }),
          h("button", { class: "sp-agent-name ghost", type: "button", "data-key": "name", title: w.title, onclick: () => cb.onOpenSubagent?.(o.row.id) }, w.name)),
        h("div", { class: "sp-task-meta" }, o.fact));
    }));
}

// ---- the goal, the plan ---------------------------------------------------------------------------------------

/** @param {StatusIO} cb @param {any} goal @param {any} body */
export function goalSection(cb, goal, body) {
  const proposed = goal.status === "proposed";
  const active = goal.status === "active";
  const revision = goal.revision;
  const action = (word) => cb.onGoal(`/goal ${word} @${revision}`);
  const prior = body.querySelector(".goal-preview");
  const preview = goal.instructions && prior?.querySelector(".goal-instructions")?.textContent === goal.instructions
    ? same(prior) : goal.instructions ? goalPreviewEl(h, goal.instructions) : null;
  return h("section", { class: "sp-section", "data-key": "goal" },
    h("div", { class: "sp-section-head" }, "Goal", h("span", { class: `sp-pill ${goal.status || "active"}` }, goal.status || "Active")),
    h("div", { class: "sp-goal-text" }, goal.slice || goal.text || ""),
    goal.sizeClass ? h("div", { class: "sp-spend" }, `Estimate for the original request · ${goal.sizeClass}`) : null,
    goal.assumptions?.length ? h("div", { class: "sp-spend goal-assumptions" }, `Assumes ${goal.assumptions.join(" · ")}`) : null,
    goal.warning ? h("div", { class: "sp-spend" }, goal.warning) : null,
    preview,
    goal.drive?.words ? h("div", { class: "sp-spend", "data-key": "drive" }, goal.drive.words) : null,
    proposed || active ? h("div", { class: "sp-actions", "data-writes": "" },
      !revision || !preview ? h("button", { class: "ghost sm", type: "button", "data-key": "review", onclick: () => cb.onGoal("/goal status") }, "Review goal") : null,
      proposed && revision && preview ? h("button", { class: "primary sm", type: "button", "data-key": "accept", onclick: () => action("accept") }, "Accept") : null,
      active && revision && preview && goal.drive?.halted ? h("button", { class: "primary sm", type: "button", "data-key": "go", title: "Drive the goal on", onclick: () => action("go") }, "Go on") : null,
      active && revision && goal.drive && !goal.drive.halted ? h("button", { class: "ghost sm", type: "button", "data-key": "hold", title: "Hold the goal after this round", onclick: () => (cb.onGoalHold ? cb.onGoalHold(revision) : action("hold")) }, "Hold") : null,
      revision ? h("button", { class: "ghost sm", type: "button", "data-key": "clear", title: "Clear goal", onclick: () => action("abandon") }, "Clear") : null) : null);
}

/** The plan's item as its row's class and picture say it. */
const PLAN_LOOK = Object.freeze({ done: { cls: "done", icon: ICONS.circleCheck }, doing: { cls: "doing", icon: ICONS.loader }, next: { cls: "pending", icon: ICONS.circle } });
/** A plan as a strip: a part for each of it, or, past `MARKS_MOST`, how much of it stands where. @param {("done" | "doing" | "next")[]} marks */
function strip(marks) {
  const parts = marks.length <= MARKS_MOST
    ? marks.map((m) => h("span", { class: `is-${m}` }))
    : /** @type {const} */ (["done", "doing", "next"]).map((m) => [m, marks.filter((x) => x === m).length]).filter(([, n]) => n).map(([m, n]) => h("span", { class: `is-${m}`, style: `flex-grow:${n}` }));
  return h("div", { class: "sp-marks", "aria-hidden": "true" }, ...parts);
}
/**
 * The plan around where it stands (`planAround`): its count, its strip, and the items about the one in progress, whose
 * mark turns while the turn runs (`live`, the owner's of 11-10). Its head opens the Plan; a task of the graph, the Plan
 * on it.
 * @param {StatusIO} cb @param {NonNullable<ReturnType<typeof import("../lib/status-words.js").planAround>>} p @param {boolean} live
 */
export function planSection(cb, p, live) {
  return h("section", { class: "sp-section", "data-key": "plan" },
    head("Progress", `${p.done} of ${p.all}`, { title: "Open the plan", press: () => cb.onOpenPlan() }),
    strip(p.marks),
    h("div", { class: "sp-plan" },
      ...p.items.map((x) => {
        const look = PLAN_LOOK[x.state];
        const id = x.id;
        const words = [h("span", { class: "sp-plan-text" }, x.text), x.step ? h("span", { class: "sp-plan-step" }, x.step) : null];
        return h("div", { class: `sp-plan-item ${look.cls}`, "data-key": id || x.text },
          h("span", { class: `sp-plan-ic${x.state === "doing" ? ` doing${live ? " is-live" : ""}` : ""}`, "aria-hidden": "true", html: look.icon }),
          id ? h("button", { class: "sp-plan-words", type: "button", title: "Show it in the plan", onclick: () => cb.onOpenPlan(id) }, ...words) : h("span", { class: "sp-plan-words" }, ...words),
          clock(x.since));
      })),
    p.more ? h("div", { class: "sp-more" }, `${p.more} more to come`) : null);
}

// ---- who and what works ---------------------------------------------------------------------------------------

/**
 * The agents at work: each its task on a line of its own and how long it has worked, what it runs as and does now under
 * it (`agentRow`); its name opens its conversation. Those that ask the person stand above them all (`asksSection`); in
 * the floating panel (`ended`), first among them, and the newest ended ones follow, their conversations opened again
 * from there. `queued` counts the reports (and launch notices) waiting for the next message, when no turn runs to take
 * them.
 * @param {StatusIO} cb @param {import("../lib/subagents.js").SubagentRow[]} rows @param {number} queued @param {boolean} [ended]
 */
export function agentsSection(cb, rows, queued, ended = false) {
  const at = rows.filter((r) => r.status === "running");
  const quiet = at.filter((r) => !yourAsk(r.progress));
  const running = ended ? [...at.filter((r) => yourAsk(r.progress)), ...quiet] : quiet;
  const shown = ended ? running : running.slice(0, WORKING_ROWS);
  const over = ended ? rows.filter((r) => r.status !== "running").slice(0, Math.max(0, SUBAGENT_ROWS - running.length)) : [];
  const more = (ended ? rows.length : running.length) - shown.length - over.length;
  return h("section", { class: "sp-section", "data-key": "agents" },
    head(ended ? "Sub-agents" : "Agents", running.length ? `${running.length} running` : ended ? String(rows.length) : "", cb.onOpenSide ? { title: "Open the Agents tab", press: () => cb.onOpenSide?.() } : null),
    ...shown.map((r) => {
      const w = agentRow(r);
      return h("div", { class: "sp-task", "data-key": r.id },
        h("div", { class: `sp-agent sp-sub tone-${w.tone}` },
          h("span", { class: "sp-sub-dot" }),
          h("button", { class: "sp-agent-name ghost", type: "button", "data-key": "name", title: w.title, onclick: () => cb.onOpenSubagent?.(r.id) }, w.name),
          ...agentEnd(cb, r.id, w.since)),
        h("div", { class: "sp-task-meta is-line", title: w.does }, h("span", { class: "sp-does" }, w.does),
          // A launch the main agent waits on can be let go from here, not only from its window (the UI/UX review,
          // 2026-09-30): the row the developer watches is where the friction was.
          !r.background && r.origin === "agent" && cb.onDetachSubagent && !cb.stopping?.has(r.id)
            ? h("button", { class: "sp-link", type: "button", "data-key": "detach", "data-writes": "", title: "Free the main agent now — it keeps running in the background; its report reaches the main agent when it finishes. To take its report yourself, open its thread and choose Run in background — report to me.", onclick: () => cb.onDetachSubagent?.(r.id) }, "Run in background")
            : null));
    }),
    ...over.map((r) => {
      const w = rowWords(r);
      return h("div", { class: `sp-agent sp-sub tone-${statusTone(r.status)}`, "data-key": r.id },
        h("span", { class: "sp-sub-dot", title: statusWord(r.status) }),
        h("button", { class: "sp-agent-name ghost", type: "button", "data-key": "name", title: w.title, onclick: () => cb.onOpenSubagent?.(r.id) }, w.name),
        h("span", { class: "sp-agent-time" }, [statusWord(r.status), tookOf(r)].filter(Boolean).join(" · ")));
    }),
    more > 0 ? h("div", { class: "sp-more" }, ended ? `${more} earlier — see the Agents tab` : `${more} more in the Agents tab`) : null,
    queued ? h("div", { class: "sp-more" }, `${queued} message${queued === 1 ? "" : "s"} from agents open${queued === 1 ? "s" : ""} your next turn`) : null);
}

/**
 * The coding agent's own tasks while they run (HarnessV4_Tasks U1): a row each — what it is and how long it has run; its
 * kind, whether it runs in the background, what it has used and its last tool; and its own word on how it goes. A
 * sub-agent its agent lets Filament stop alone has its Stop (HarnessV4_Tasks E6): that one ends, and the agent and its
 * other work go on. The rest are the agent's to stop: its shells, its workflows.
 * @param {StatusIO} cb @param {{ who: string, tasks: import("../lib/agent-tasks.js").AgentTask[] }} a
 */
export function agentTasksSection(cb, a) {
  const rows = agentTaskRows(a.tasks);
  const shown = rows.slice(0, AGENT_TASK_ROWS);
  return h("section", { class: "sp-section", "data-key": "tasks" },
    head(`${a.who}'s tasks`, `${rows.length} running`),
    ...shown.map((r) => {
      const halting = cb.stopping?.has(r.id);
      return h("div", { class: "sp-task", "data-key": String(r.id), title: [r.name, r.meta, r.said].filter(Boolean).join("\n") },
        h("div", { class: `sp-agent sp-sub tone-${statusTone("running")}` },
          h("span", { class: "sp-sub-dot" }),
          h("span", { class: "sp-agent-name" }, r.name),
          halting ? stopping() : clock(r.since),
          r.stop && cb.onStopAgentTask && !halting ? stopButton(`Stop this agent now — ${a.who} and its other work go on`, () => cb.onStopAgentTask?.(r.id)) : null),
        h("div", { class: "sp-task-meta" }, r.meta),
        r.said ? h("div", { class: "sp-task-said" }, r.said) : null);
    }),
    rows.length > shown.length ? h("div", { class: "sp-more" }, `${rows.length - shown.length} more`) : null);
}

/**
 * The commands the chat's agents run in the background (HarnessV4_Background_Plan E38-D2): a row each, the oldest
 * first — the command and how long it has run, with Stop and, where a file keeps all of its output, its path to copy;
 * the machine it runs on where that is another (the remote-agents plan's c-tools), who started it and where, where
 * that is not the chat's; its newest line.
 * @param {StatusIO} cb @param {StatusModel} m
 */
export function commandsSection(cb, m) {
  const rows = commandRows(m.commands, { cwd: m.cwd, nameOf: m.nameOf });
  const shown = rows.slice(0, COMMAND_ROWS);
  return h("section", { class: "sp-section sp-commands", "data-key": "commands" },
    head("Commands", `${rows.length} running`),
    ...shown.map((r) => h("div", { class: "sp-task sp-command", "data-key": r.id, "data-command": r.id, title: r.title },
      h("div", { class: `sp-agent sp-sub tone-${statusTone("running")}` },
        h("span", { class: "sp-sub-dot" }),
        h("span", { class: "sp-agent-name sp-command-name" }, r.command),
        clock(r.since),
        r.logPath && cb.onCopyCommandOutput ? h("button", { class: "sp-ib sp-command-file", type: "button", "data-key": "file", title: `Copy the path of its output: ${r.logPath}`, onclick: () => cb.onCopyCommandOutput?.(/** @type {string} */ (r.logPath)) }, h("span", { class: "sp-ib-ic", "aria-hidden": "true", html: ICONS.copy }), h("span", { class: "sp-said" }, "Copy its output's path")) : null,
        cb.onStopCommand ? stopButton(r.machine ? `Stop this command on ${r.machine}, with what it started there; its agent is told with its next turn` : "Stop this command, with what it started; its agent is told with its next turn", () => cb.onStopCommand?.(r.id, r.command)) : null),
      r.facts ? h("div", { class: "sp-task-meta" }, r.facts) : null,
      h("div", { class: `sp-command-line${r.quiet ? " is-quiet" : ""}` }, r.line))),
    rows.length > shown.length ? h("div", { class: "sp-more" }, `and ${rows.length - shown.length} more`) : null);
}

/** The terminals open in the chat's folder, alive in the background (§5.6/B4): one row each, Stop ends the process. @param {StatusIO} cb @param {any[]} terms */
export function terminalsSection(cb, terms) {
  return h("section", { class: "sp-section", "data-key": "terminals" },
    head("Terminals", `${terms.length} running`, cb.onOpenTerminal ? { title: "Open the terminal", press: () => cb.onOpenTerminal?.() } : null),
    ...terms.map((t) => h("div", { class: "sp-agent", "data-key": String(t.id) },
      h("button", { class: "sp-agent-name ghost", type: "button", onclick: () => cb.onOpenTerminal?.() }, placeName(t.cwd || "") || "terminal"),
      clock(Number(t.createdAt) || null),
      stopButton("Stop this terminal", () => cb.onStopTerminal?.(t.id)))));
}

/**
 * A timer that reads the commands again while their rows show (E38-D4), and none while they do not.
 * @param {StatusIO} cb
 */
export function commandsTicker(cb) {
  /** @type {ReturnType<typeof setInterval> | null} */
  let t = null;
  return {
    /** @param {boolean} on */
    set(on) {
      if (on && !t && cb.onCommandsTick) t = setInterval(() => cb.onCommandsTick?.(), COMMANDS_TICK_MS);
      else if (!on && t) {
        clearInterval(t);
        t = null;
      }
    },
  };
}

// ---- what comes later ------------------------------------------------------------------------------------------

/**
 * The come-back the chat's agent set (the Designer's of 10-27): when, its note cut to the row's room — whole on hover —
 * with Cancel, one press and no question, its title saying what the press does; under it how long until it.
 * @param {StatusIO} cb @param {import("../lib/come-back.js").ComeBack} c
 */
export function comeBackSection(cb, c) {
  const r = comeBackRow(c, Date.now());
  return h("section", { class: "sp-section sp-comeback", "data-key": "comeback" },
    h("div", { class: "sp-section-head" }, "Comes back", h("span", { class: "sp-count" }, r.at)),
    h("div", { class: "sp-task" },
      h("div", { class: "sp-agent" },
        h("span", { class: "sp-agent-name sp-comeback-note", title: r.title }, r.note),
        cb.onCancelComeBack ? h("button", { class: "ghost sm", type: "button", "data-writes": "", title: cancelTitle(c), onclick: () => cb.onCancelComeBack?.() }, "Cancel") : null),
      h("div", { class: "sp-task-meta sp-comeback-in" }, r.left)));
}

/**
 * Filament's try again at a turn of its own in the chat that failed before its agent did anything (app/sessions/wake.js
 * `ended`): when, in the rows' words; what goes with it and what carries it on hover; Don't try again — the chat's Stop,
 * which drops it, one press and no question, its title saying what the press does — where a come-back has its Cancel;
 * under it how long until it.
 * @param {StatusIO} cb @param {import("../lib/come-back.js").WakeAgain} w
 */
export function wakeAgainSection(cb, w) {
  const now = Date.now();
  return h("section", { class: "sp-section sp-wakeagain", "data-key": "wakeagain" },
    h("div", { class: "sp-section-head" }, "Tries again", h("span", { class: "sp-count" }, wakeAgainWhen(w, now))),
    h("div", { class: "sp-task" },
      h("div", { class: "sp-agent" },
        h("span", { class: "sp-agent-name sp-wakeagain-words", title: wakeAgainTitle(w, now) }, "Filament sends its turn again"),
        cb.onDropWakeAgain ? h("button", { class: "ghost sm", type: "button", "data-key": "drop", "data-writes": "", title: DROP_AGAIN_TITLE, onclick: () => cb.onDropWakeAgain?.() }, "Don't try again") : null),
      h("div", { class: "sp-task-meta sp-wakeagain-in" }, wakeAgainLeft(w, now))));
}

/**
 * Filament's check-in on the chat's agent idle while its command runs (app/sessions/idle-wake.js, the owner's of 11-08):
 * when, what happens then, and how long until it — nothing to press: any turn drops it, and Settings › Agent loop sets
 * its minutes. @param {import("../lib/come-back.js").IdleWake} w
 */
export function idleWakeSection(w) {
  const r = idleWakeRow(w, Date.now());
  return h("section", { class: "sp-section sp-idlewake", "data-key": "idlewake" },
    h("div", { class: "sp-section-head" }, "Checks in", h("span", { class: "sp-count" }, r.at)),
    h("div", { class: "sp-task", title: r.title },
      h("div", { class: "sp-agent" }, h("span", { class: "sp-agent-name" }, r.words)),
      h("div", { class: "sp-task-meta" }, r.left)));
}

/** How often the come-back's "in 18 min" is said again while its row shows. */
export const COME_BACK_TICK_MS = 15_000;

/**
 * A timer that says again how long until the come-back while its row shows — in place, nothing else drawn, so a press on
 * Cancel never lands on a row just replaced — and none while it does not. So for Filament's try again, its line and
 * words given (`sel`, `words`).
 * @param {() => Element | null} host  where the row is drawn, while it is
 * @param {string} [sel] @param {(c: any, now: number) => string} [words]
 */
export function comeBackTicker(host, sel = ".sp-comeback-in", words = comeBackIn) {
  /** @type {ReturnType<typeof setInterval> | null} */
  let t = null;
  /** @type {{ at: number } | null} */
  let shown = null;
  return {
    /** @param {{ at: number } | null} c  the come-back whose row shows, null for none */
    set(c) {
      shown = c;
      if (c && !t) {
        t = setInterval(() => {
          const el = host()?.querySelector(sel);
          if (el && shown) el.textContent = words(shown, Date.now());
        }, COME_BACK_TICK_MS);
      } else if (!c && t) {
        clearInterval(t);
        t = null;
      }
    },
  };
}

// ---- where it works --------------------------------------------------------------------------------------------

/**
 * @typedef {{ name: string, branch: string, files: number | null, home: boolean }} GitRow  one place the Git section
 *   names: its folder's name, its branch, how many files git status lists (null where git could not tell), and
 *   whether it is the chat's own folder
 */

/**
 * The places the Git section names, from a `/git/place` answer: the chat's folder first, then each place its agents
 * also wrote in (HarnessV4_Git_Plan GW-D55). A place git could not read is left out, as the sidebar's line leaves it
 * (GWC-55, GWC-56); the header's card says why.
 * @param {any} p @returns {GitRow[]}
 */
export function gitRows(p) {
  if (!p) return [];
  return [{ ...p, home: true }, ...(p.also || []).map((/** @type {any} */ a) => ({ ...a, home: false }))]
    .filter((x) => x.ok)
    .map((x) => ({ name: placeName(x.place || x.cwd), branch: branchWords(x), files: x.uncommitted ? x.uncommitted.files : null, home: x.home }));
}

/** The capsule's word for where the chat works: the first place's branch, `+N` for the others (GW-D55). @param {GitRow[]} rows */
export function gitWord(rows) {
  if (!rows.length) return "";
  return `${rows[0].branch || "git"}${rows.length > 1 ? ` +${rows.length - 1}` : ""}`;
}

/**
 * Where the chat works, read-only, counts only. Its own folder alone keeps the short form, the branch in the head;
 * any other place lists each by its folder's name, so a chat whose agent works in a worktree says so (GW-D55). The
 * floating panel's: beside the capsule stands the git pill, whose popover says this and more.
 * @param {StatusIO} cb @param {GitRow[]} rows
 */
export function gitSection(cb, rows) {
  const changed = (/** @type {GitRow} */ r, clean = "clean") =>
    r.files === null ? "git could not tell what is uncommitted" : r.files ? `${r.files} file${r.files === 1 ? "" : "s"} changed` : clean;
  const open = h("button", { class: "ghost sm", type: "button", "data-key": "open", onclick: cb.onOpenChanges }, "Open changes");
  if (rows.length === 1 && rows[0].home)
    return h("section", { class: "sp-section", "data-key": "git" },
      h("div", { class: "sp-section-head" }, "Git", h("span", { class: "sp-count" }, rows[0].branch)),
      h("div", { class: "sp-goal-text" }, changed(rows[0], "Clean working tree")),
      open);
  return h("section", { class: "sp-section", "data-key": "git" },
    h("div", { class: "sp-section-head" }, "Git", h("span", { class: "sp-count" }, `${rows.length} folder${rows.length === 1 ? "" : "s"}`)),
    ...rows.map((r) => h("div", { class: "sp-git-place", "data-key": r.name, title: r.home ? "This chat's folder" : "Its agents also wrote here" },
      h("span", { class: "sp-git-name" }, r.name),
      r.branch ? h("span", { class: "sp-git-branch" }, h("span", { class: "sp-git-ic", html: ICONS.gitBranch }), r.branch) : null,
      h("span", { class: "sp-git-state" }, changed(r)))),
    open);
}
