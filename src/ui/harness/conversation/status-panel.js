// @ts-check
// The chat's status, in one of two places (Appearance › Chat status, the pref `statusPanel`; proposal_ux D3, M4).
//
// The status capsule under the message box (§4.2; in the header until the owner's word of 10-29, where it was easy to
// miss), the default: the chat's state in words, always in the same spot, first in the composer's strip — Working ·
// 17m | round 75 in blue, Needs you · 1 | 3 working in orange, Making room · 62% in teal, Stopped · 529 overloaded in
// red — and hidden while nothing runs or waits (`capsuleWords`). A press opens its popover, what goes on first (the
// owner's of 12-26): the running call and since when; what waits for the person — an agent's question, a sub-agent's
// change or failure still open, Filament's try again at a turn of its own (with Don't try again, the chat's Stop) —; the
// goal; the plan around where it stands; the agents at work, each its task on a line of its own with what it does now
// under it and its Stop; the coding agent's own tasks; the commands its agents run in the background (HarnessV4_
// Background_Plan E38); the terminals; Filament's check-in and the come-back its agent set (with Cancel: the Designer's
// of 10-27); and at its foot Open Agents ›, where no section above opens them. What opens elsewhere closes it. Nothing floats over the transcript. A
// come-back alone keeps the capsule, grey: Comes back | 14:32; so does the try again — Tries again | 15:40 — and what is
// still open: Still open | 2.
//
// The floating status panel, kept as Appearance's other choice: a 34px capsule over the chat that expands to a 320px
// card, opening as agents start, always open or always folded, of the same sections (conversation/status-sections.js)
// and the folders. A section with no data is absent, never faked. The agent's tasks are the ones Claude runs beside its
// work — its sub-agents, its shells — while they run, a turn or none (HarnessV4_Tasks U1; lib/agent-tasks.js): the chat
// looks idle while a background one works on, and this is where it shows. The session's sub-agents stay listed after
// they end (the registry keeps them), so the panel is where a finished one's conversation is opened again: a worker of a
// team, before teams became orchestrators, among them.
import { h, morphChildren } from "../../lib/dom.js";
import { prefs } from "../prefs.js";
import { ICONS } from "../lib/icons.js";
import { menu, popover } from "../lib/ui.js";
import { keepingFocus } from "../lib/keep-focus.js";
import { agentTasksWord } from "../lib/agent-tasks.js";
import { commandsWord } from "../lib/commands.js";
import { comeBackClock, comeBackFact, comeBackTitle, comeBackWord, idleWakeFact, wakeAgainClock, wakeAgainFact, wakeAgainLeft, wakeAgainTitle } from "../lib/come-back.js";
import { yourAsk } from "../lib/agent-words.js";
import { failureOwner } from "../lib/now.js";
import { ranFor } from "../lib/compacting-words.js";
import { agentTasksSection, agentsSection, asksSection, clockTicker, comeBackSection, comeBackTicker, commandsSection, commandsTicker, gitRows, gitSection, gitWord, goalSection, idleWakeSection, nowSection, planSection, stillOpenSection, terminalsSection, wakeAgainSection } from "./status-sections.js";
import { askingRows, nowWords, openCounts, planAround, stillOpenRows } from "./working.js";

/** Where the capsule's popover opens: above it, from its left edge, as it stands first in the strip under the box. */
export const CAPSULE_POP = Object.freeze({ side: "top", align: "start", width: 384 });
/** How long a pressed Stop says so before its row offers it again, where the row did not go. */
const STOPPING_MS = 10_000;
/** How often the agents' live words are drawn again at most, while the popover shows them. */
const LIVE_MS = 700;

/**
 * Where the chat's status shows, as Appearance offers it: the capsule under the message box (the default), or the
 * panel floating over the chat in one of its three modes.
 */
export const STATUS_PLACES = Object.freeze([
  { value: "composer", label: "Under the message box" },
  { value: "auto", label: "Floating over the chat, opening as agents start" },
  { value: "expanded", label: "Floating over the chat, always open" },
  { value: "collapsed", label: "Floating over the chat, always folded" },
]);

/** Whether the status floats over the chat, else the capsule under the box says it. @param {unknown} mode the pref */
export const floats = (mode) => mode === "auto" || mode === "expanded" || mode === "collapsed";

/**
 * What the status reads of the chat, as the page hands it: the floating panel's model, and the capsule's facts.
 * @typedef {{ plan?: any[], graph?: any, planned?: "plan" | "graph" | null, subagents?: any[], subagentsQueued?: number, agentTasks?: { who: string, tasks: any[] } | null,
 *   goal?: any, git?: any, terminals?: any[],
 *   turn?: { phase: string, startedAt: number | null, round: number, error: string, doing?: string, state?: string | null, asks?: string } | null,
 *   compacting?: { since?: number, percent?: number | null } | null,
 *   coder?: { name: string, sentAt: number | null } | null,
 *   commands?: import("../lib/commands.js").CommandRow[], cwd?: string, nameOf?: (agent: string) => string,
 *   comeBack?: import("../lib/come-back.js").ComeBack | null, idleWake?: import("../lib/come-back.js").IdleWake | null,
 *   wakeAgain?: import("../lib/come-back.js").WakeAgain | null }} StatusModel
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
 *   compacting: { since?: number, percent?: number | null } | null, working: number, asking: number, tasks: number, commands?: number,
 *   comeBack?: import("../lib/come-back.js").ComeBack | null, idleWake?: import("../lib/come-back.js").IdleWake | null,
 *   wakeAgain?: import("../lib/come-back.js").WakeAgain | null, open?: { waits: number, failed: number }, now: number }} s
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

/**
 * What the status's sections do: open the plan (on a task of the graph, where one is named), the changes, a terminal,
 * an agent's thread, the turn's question; write the goal command into the box; stop a terminal, an agent or a coding
 * agent's task; let a launch go.
 * @typedef {{ onOpenPlan: (task?: string) => void, onShowAsk?: () => void, stopping?: ReadonlySet<string>, onOpenChanges?: () => void, onGoal: (command: string) => void, onGoalHold?: (revision: string) => void, onOpenTerminal?: () => void, onStopTerminal?: (id: string) => void,
 *   onOpenSubagent?: (id: string) => void, onStopSubagent?: (id: string) => void, onDetachSubagent?: (id: string) => void,
 *   onStopAgentTask?: (id: string) => void, onOpenSide?: () => void,
 *   onStopCommand?: (id: string, command: string) => void, onCopyCommandOutput?: (path: string) => void, onCommandsTick?: () => void,
 *   onCancelComeBack?: () => void, onDropWakeAgain?: () => void }} StatusIO
 *   `stopping`: the agents and tasks whose Stop was just pressed; `onOpenSide`: the Agents tab, the capsule's foot; `onStopCommand`, `onCopyCommandOutput`: a running command's
 *   Stop and its output's file (HarnessV4_Background_Plan E38-D2, D3); `onCommandsTick`: read the commands' newest lines
 *   again, every 2 s while their rows show (E38-D4); `onCancelComeBack`: the come-back's Cancel (the Designer's of 10-27);
 *   `onDropWakeAgain`: Don't try again, on Filament's try again at its failed turn — the chat's Stop
 */

/** @typedef {import("../lib/commands.js").CommandRow} CommandRow */

/** What is asked for often, done once every `ms` at most, the last time asked for with it. @param {number} ms @param {() => unknown} what */
function atMost(ms, what) {
  /** @type {any} */
  let t = null;
  return () => {
    if (t) return;
    t = setTimeout(() => { t = null; what(); }, ms);
    t.unref?.();
  };
}

/**
 * The presses as a host of the sections hands them on: a Stop pressed says so in its row (`stopping`) until the row goes,
 * or for `STOPPING_MS` where it does not, and what opens elsewhere calls `leave` first.
 * @param {StatusIO} cb @param {{ paint: () => void, leave?: () => void }} o @returns {StatusIO}
 */
function hosted(cb, { paint, leave }) {
  /** @type {Set<string>} */
  const stopping = new Set();
  /** @param {((id: string) => void) | undefined} stop */
  const says = (stop) => stop && ((/** @type {string} */ id) => {
    stopping.add(id);
    stop(id);
    paint();
    const t = /** @type {any} */ (setTimeout(() => stopping.delete(id) && paint(), STOPPING_MS));
    t.unref?.();
  });
  /** @template {(...a: any[]) => void} F @param {F | undefined} open @returns {F | undefined} */
  const leaves = (open) => (open && leave ? /** @type {F} */ ((...a) => (leave(), open(...a))) : open);
  return {
    ...cb,
    stopping,
    onStopSubagent: says(cb.onStopSubagent),
    onStopAgentTask: says(cb.onStopAgentTask),
    onOpenPlan: /** @type {StatusIO["onOpenPlan"]} */ (leaves(cb.onOpenPlan)),
    onOpenChanges: leaves(cb.onOpenChanges),
    onOpenTerminal: leaves(cb.onOpenTerminal),
    onOpenSubagent: leaves(cb.onOpenSubagent),
    onOpenSide: leaves(cb.onOpenSide),
    onShowAsk: leaves(cb.onShowAsk),
  };
}

/**
 * The status capsule under the message box (proposal_ux §4.2): the chat's state in words (`capsuleWords`), hidden
 * while nothing runs or waits, and while the status floats over the chat instead (Appearance). A press opens its
 * popover above it (`CAPSULE_POP`); it follows the chat while it is open.
 * @param {StatusIO} io
 * @returns {{ el: HTMLElement, set: (model: StatusModel) => void, commands: (list: CommandRow[]) => void, live: (rows: any[]) => void }}
 */
export function createStatusCapsule(io) {
  /** @type {StatusModel} */
  let model = {};
  const dot = h("span", { class: "sc-dot", "aria-hidden": "true" });
  const lead = h("span", { class: "sc-lead" });
  const rule = h("span", { class: "sc-rule", "aria-hidden": "true" });
  const more = h("span", { class: "sc-more" });
  const el = h("button", { class: "status-capsule hidden", type: "button", "aria-haspopup": "dialog" }, dot, lead, rule, more);
  /** The popover while it is open, and its body. @type {{ close: () => void, place?: () => void } | null} */
  let pop = null;
  const body = h("div", { class: "sc-pop" });
  // What the popover says aloud: that the chat's state changed, never its clocks.
  const aloud = h("div", { class: "sp-said", role: "status" });
  const card = h("div", {}, body, aloud);
  const cb = hosted(io, { paint: () => pop && paintBody(), leave: () => pop?.close() });

  /** The popover's sections, in the order they matter: what goes on, what waits for the person, the work, what comes later. */
  const sections = () => {
    const m = model;
    const agents = m.subagents || [];
    const now = nowWords(m, Date.now());
    const asking = askingRows(agents);
    const open = stillOpenRows(agents);
    const plan = planAround(m, { atWork: m.turn?.phase === "running" });
    return [
      now ? nowSection(cb, now) : null,
      asking.length ? asksSection(cb, asking) : null,
      open.length ? stillOpenSection(cb, open) : null,
      m.wakeAgain ? wakeAgainSection(cb, m.wakeAgain) : null,
      m.goal ? goalSection(cb, m.goal, body) : null,
      plan && plan.done < plan.all ? planSection(cb, plan, m.turn?.phase === "running") : null,
      agents.filter((r) => r.status === "running").length > asking.length || m.subagentsQueued ? agentsSection(cb, agents, m.subagentsQueued || 0) : null,
      m.agentTasks?.tasks.length ? agentTasksSection(cb, m.agentTasks) : null,
      m.commands?.length ? commandsSection(cb, m) : null,
      m.terminals?.length ? terminalsSection(cb, m.terminals) : null,
      m.idleWake ? idleWakeSection(m.idleWake) : null,
      m.comeBack ? comeBackSection(cb, m.comeBack) : null,
    ].filter((x) => x != null);
  };
  /** Its foot: the way to every agent, where no head above is it. @param {any[]} drawn */
  const foot = (drawn) => (cb.onOpenSide && !drawn.some((s) => s.getAttribute("data-key") === "agents") ? h("div", { class: "sc-foot", "data-key": "foot" }, h("button", { class: "sc-side", type: "button", onclick: () => cb.onOpenSide?.() }, "Open Agents", h("span", { class: "sc-caret", html: ICONS.chevronRight }))) : null);
  // Drawn again in place at each word of the chat's state while it shows — its Stops and the agents' names under a
  // resting pointer stay the elements they were (the owner's of 11-01: buttons blinking, clicks lost).
  const paintBody = () => keepingFocus(body, () => {
    const s = sections();
    morphChildren(body, [...(s.length ? s : [h("p", { class: "sc-none", "data-key": "none" }, "Nothing else runs for this chat now.")]), foot(s)].filter((x) => x != null));
  });

  // While the popover shows: how long each row has run, each second; the commands' newest lines (E38-D4); and how long
  // until the come-back and Filament's try again.
  const clocks = clockTicker(() => body);
  const ticker = commandsTicker(cb);
  const backTicker = comeBackTicker(() => body);
  const againTicker = comeBackTicker(() => body, ".sp-wakeagain-in", wakeAgainLeft);
  const tick = () => {
    clocks.set(!!pop);
    ticker.set(!!pop && !!model.commands?.length);
    backTicker.set(pop ? model.comeBack || null : null);
    againTicker.set(pop ? model.wakeAgain || null : null);
  };
  const living = atMost(LIVE_MS, () => pop && paintBody());
  el.addEventListener("click", () => {
    if (pop) return pop.close();
    aloud.textContent = "";
    paintBody();
    pop = popover(el, card, { ...CAPSULE_POP, label: "What this chat is doing", onClose: () => { pop = null; tick(); } });
    tick();
  });

  const capsule = {
    el,
    /** @param {StatusModel} m */
    set(m) {
      model = m || {};
      const rows = model.subagents || [];
      const running = rows.filter((r) => r.status === "running");
      const w = capsuleWords({
        turn: model.turn || null,
        compacting: model.compacting || null,
        working: running.length,
        asking: running.filter((r) => yourAsk(r.progress)).length,
        tasks: model.agentTasks?.tasks.length || 0,
        commands: model.commands?.length || 0,
        comeBack: model.comeBack || null,
        idleWake: model.idleWake || null,
        wakeAgain: model.wakeAgain || null,
        open: openCounts(stillOpenRows(rows)),
        now: Date.now(),
      });
      const hide = w.state === "idle" || floats(prefs.get("statusPanel"));
      const moved = lead.textContent !== w.lead;
      el.classList.toggle("hidden", hide);
      for (const s of ["working", "asks", "room", "stopped", "later"]) el.classList.toggle(`is-${s}`, w.state === s);
      lead.textContent = w.lead;
      more.textContent = w.more;
      rule.classList.toggle("hidden", !w.more);
      more.classList.toggle("hidden", !w.more);
      el.setAttribute("title", w.title);
      el.setAttribute("aria-label", [w.lead, w.more].filter(Boolean).join(", ") || "Status");
      if (hide) pop?.close();
      else if (pop) {
        paintBody();
        pop.place?.();
        if (moved) aloud.textContent = w.lead;
      }
      tick();
    },
    /** The commands read again (E38-D4), drawn in place. @param {CommandRow[]} list */
    commands(list) {
      capsule.set({ ...model, commands: list });
    },
    /** The agents' live lines moved, nothing else: drawn where they show. @param {any[]} rows */
    live(rows) {
      model = { ...model, subagents: rows };
      if (pop) living();
    },
  };
  // Appearance moves the status between here and over the chat: the capsule follows at once.
  prefs.onChange((key) => { if (key === "statusPanel") capsule.set(model); });
  return capsule;
}

/**
 * The floating status panel (Appearance's "Floating over the chat"): hidden while the capsule under the message box
 * says the status.
 * @param {StatusIO} io
 * @returns {{ el: HTMLElement, set: (model: StatusModel) => void, commands: (list: CommandRow[]) => void, live: (rows: any[]) => void }}
 */
export function createStatusPanel(io) {
  const cb = hosted(io, { paint: () => paint() });
  /** @type {string} */
  let mode = prefs.get("statusPanel") || "composer";
  let expanded = mode === "expanded";
  /** @type {StatusModel} */
  let model = {};
  /** Running sub-agents — and the agent's own tasks — at the last look: Auto expand opens the card when one more
   *  starts, not on every repaint. */
  let subRunning = 0;
  /** Auto expand opened the card (not a click): it folds back to the capsule once the sub-agents it opened for end. */
  let autoOpened = false;

  const capsule = h("button", { class: "sp-capsule", type: "button" });
  const body = h("div", { class: "sp-body" });
  // The commands' newest lines are read again while the card shows them (E38-D4), and how long until the come-back and
  // Filament's try again is said again.
  const clocks = clockTicker(() => body);
  const ticker = commandsTicker(cb);
  const backTicker = comeBackTicker(() => body);
  const againTicker = comeBackTicker(() => body, ".sp-wakeagain-in", wakeAgainLeft);
  const el = h("div", { class: "status-panel hidden" }, capsule, body);

  capsule.addEventListener("click", () => { expanded = true; autoOpened = false; paint(); });

  const setMode = (m) => { mode = m; prefs.set("statusPanel", m); expanded = m === "expanded"; paint(); };

  // The Appearance row and the panel's own menu change the same pref; either repaints the other.
  prefs.onChange((key, value) => {
    if (key !== "statusPanel") return;
    mode = value;
    expanded = mode === "expanded";
    paint();
  });

  function paint() {
    // The branch alone is the header's to name (beside the folder); the capsule opens for work in flight, and for a
    // come-back or Filament's try again that waits.
    const floating = floats(mode);
    const rows = floating && model.subagents || [];
    const agents = rows.filter((r) => failureOwner(r) !== "agent");
    const open = stillOpenRows(rows);
    const plan = floating ? planAround(model, { atWork: model.turn?.phase === "running" }) : null;
    const has = floating && !!(model.goal || plan || agents.length || open.length || model.agentTasks?.tasks.length || model.commands?.length || model.terminals?.length || model.comeBack || model.wakeAgain);
    el.classList.toggle("hidden", !has);
    el.classList.toggle("expanded", expanded && mode !== "collapsed");
    const shows = has && expanded && mode !== "collapsed";
    clocks.set(shows);
    ticker.set(shows && !!model.commands?.length);
    backTicker.set(shows ? model.comeBack || null : null);
    againTicker.set(shows ? model.wakeAgain || null : null);
    if (!has) return;

    const bits = [];
    if (model.goal) bits.push("Goal");
    if (plan) bits.push(`${plan.done}/${plan.all}`);
    if (agents.length) {
      const running = agents.filter((r) => r.status === "running").length;
      const n = running || agents.length;
      bits.push(`${n} agent${n === 1 ? "" : "s"}${running ? " running" : ""}`);
    }
    if (model.agentTasks?.tasks.length) bits.push(agentTasksWord(model.agentTasks.tasks));
    if (model.commands?.length) bits.push(commandsWord(model.commands));
    if (open.length) bits.push(`${open.length} still open`);
    if (model.wakeAgain) bits.push(wakeAgainFact(model.wakeAgain));
    if (model.comeBack) bits.push(comeBackWord(model.comeBack));
    const git = gitRows(model.git);
    if (git.length) bits.push(gitWord(git));
    if (model.terminals?.length) bits.push(`${model.terminals.length} term${model.terminals.length === 1 ? "" : "s"}`);
    capsule.textContent = bits.join(" · ") || "status";

    if (!(expanded && mode !== "collapsed")) { morphChildren(body, []); return; }

    const sections = [];
    if (model.goal) sections.push(goalSection(cb, model.goal, body));
    if (plan) sections.push(planSection(cb, plan, model.turn?.phase === "running"));
    if (agents.length) sections.push(agentsSection(cb, agents, model.subagentsQueued || 0, true));
    if (model.agentTasks?.tasks.length) sections.push(agentTasksSection(cb, model.agentTasks));
    if (model.commands?.length) sections.push(commandsSection(cb, model));
    if (model.idleWake) sections.push(idleWakeSection(model.idleWake));
    if (open.length) sections.push(stillOpenSection(cb, open));
    if (model.wakeAgain) sections.push(wakeAgainSection(cb, model.wakeAgain));
    if (model.comeBack) sections.push(comeBackSection(cb, model.comeBack));
    if (git.length) sections.push(gitSection(cb, git));
    if (model.terminals?.length) sections.push(terminalsSection(cb, model.terminals));

    const modeBtn = h("button", {
      class: "ghost icon sp-mode", type: "button", "data-key": "mode", title: "Display mode", html: ICONS.ellipsis,
      onclick: (/** @type {MouseEvent} */ e) => {
        e.stopPropagation();
        menu([
          { type: "radio", label: "Auto expand", checked: mode === "auto", onClick: () => setMode("auto") },
          { type: "radio", label: "Always expanded", checked: mode === "expanded", onClick: () => setMode("expanded") },
          { type: "radio", label: "Always collapsed", checked: mode === "collapsed", onClick: () => setMode("collapsed") },
          { type: "separator" },
          { type: "radio", label: "Under the message box", desc: "The status capsule under the box; nothing over the chat", checked: mode === "composer", onClick: () => setMode("composer") },
        ], { anchor: /** @type {HTMLElement} */ (e.currentTarget), side: "bottom", align: "end", width: 220 });
      },
    });
    const collapse = h("button", { class: "ghost sm", type: "button", "data-key": "collapse", onclick: () => { expanded = false; autoOpened = false; paint(); } }, "Collapse");
    // In place, as the capsule's popover (`paintBody`).
    morphChildren(body, [
      h("div", { class: "sp-top", "data-key": "top" }, modeBtn, collapse),
      ...sections,
    ]);
  }

  const living = atMost(LIVE_MS, () => paint());
  const panel = {
    el,
    /** @param {StatusModel} m */
    set(m) {
      model = m || {};
      const running = (model.subagents || []).filter((/** @type {any} */ r) => r.status === "running").length + (model.agentTasks?.tasks.length || 0) + (model.commands?.length || 0);
      if (mode === "auto" && (model.goal || running > subRunning)) { if (!expanded) autoOpened = true; expanded = true; }
      else if (mode === "auto" && autoOpened && !running && subRunning > 0) { expanded = false; autoOpened = false; }
      subRunning = running;
      paint();
    },
    /** The commands read again (E38-D4), drawn in place. @param {CommandRow[]} list */
    commands(list) {
      panel.set({ ...model, commands: list });
    },
    /** The agents' live lines moved, nothing else: drawn where they show. @param {any[]} rows */
    live(rows) {
      model = { ...model, subagents: rows };
      if (expanded && floats(mode)) living();
    },
  };
  return panel;
}
