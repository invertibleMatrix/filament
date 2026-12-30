// @ts-check
// What a turn says around its work, in plain values: what the person sent and the marks under it, what began a turn
// Filament or an agent sent, its folds' words and counts, what its reply offers, and what it does while it runs. The conversation
// (conversation/turn.js) draws these on the desktop, the phone's app natively; neither says a word of its own. Pure.
import { listed } from "../../lib/format.js";
import { listOf } from "../../lib/lists.js";
import { comeBackNote } from "./come-back.js";
import { foldSaysStopped, FLOW_BACK_WORDS, FLOW_DRIVE_WORDS, FLOW_END_WORDS, FLOW_ON_WORDS, goalRoundWords, GONE_ON_TIP, GONE_ON_WORDS, GUIDED_WORDS, IDLE_TOLD, isPicture, movedOnWords, partSpans, partWords, placeName, RESUMED_WORDS, steerFromWords, SYNCED_WORDS, TEAM_RESULT_WORDS, tookOverWords, turnPhaseWords, turnStateWords, UNANSWERED_WORDS, waitingWords, WATCHED_WORDS, wokeWords } from "./labels.js";
import { overruleMark } from "./overrules.js";
import { PLAN_DEPTH_CHOICES, planReadyWords } from "./plan-ask.js";

/** The types a picture you send is drawn in from the page's own bytes (V4-D301, V4-D303), as a call's are kept (U9):
 *  the four raster ones, never an SVG. */
export const SENT_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

/** Whether a turn's words are the person's, and which: none for files sent alone. @param {{ userText?: string }} turn */
const typed = (turn) => (turn.userText && turn.userText !== "(attachments)" ? String(turn.userText) : "");

/**
 * The pictures a message carries (V4-D301), from its own content: the model got each whole, and the archive keeps it
 * so, so a turn read back after a reload has them too. Each is named by the file it came from while the page still
 * knows it (the live turn's attachments, in the order they were sent), else as a picture you sent.
 * @param {any} turn @returns {{ src: string, alt: string }[]}
 */
export function sentPictures(turn) {
  const names = (turn.attachments || []).filter((/** @type {any} */ a) => a?.kind === "image").map((/** @type {any} */ a) => String(a.name || ""));
  /** @type {{ src: string, alt: string }[]} */
  const out = [];
  let i = 0;
  for (const b of Array.isArray(turn.userContent) ? turn.userContent : []) {
    if (b?.type !== "image") continue;
    const name = names[i++] || "";
    const s = b.source;
    // A page of a chat carries each by its address, on the machine that keeps it (service.js `filesApart`).
    const src = s?.type === "kept" ? `/api${s.path}` : s?.type === "base64" && s.data ? `data:${s.media_type};base64,${s.data}` : "";
    if (!src || !SENT_TYPES.has(String(s.media_type))) continue;
    out.push({ src, alt: name || "A picture you sent" });
  }
  return out;
}

/**
 * The PDFs a message carries, by name, from its own content as `sentPictures` reads its pictures: the archive keeps
 * each whole, so a turn read back after a reload names them too.
 * @param {any} turn @returns {string[]}
 */
export function sentPdfs(turn) {
  return (Array.isArray(turn.userContent) ? turn.userContent : [])
    .filter((/** @type {any} */ b) => b?.type === "document" && b.source?.media_type === "application/pdf")
    .map((/** @type {any} */ b) => String(b.title || "A PDF you sent"));
}

/**
 * A message as it is drawn: its pictures (V4-D301), any other file named — a PDF by the name its content gives it, else
 * (a message whose content the page no longer holds) by its attachment's — and its words: none under pictures alone,
 * where files alone still say so.
 * @param {any} turn @returns {{ pics: { src: string, alt: string }[], files: string[], text: string, bubble: boolean }}
 *   `bubble`: its words are drawn; pictures sent alone need none
 */
export function sentOf(turn) {
  const pics = sentPictures(turn);
  const pdfs = sentPdfs(turn);
  const words = typed(turn);
  return {
    pics,
    files: [...(turn.attachments || []).filter((/** @type {any} */ a) => a?.kind !== "image" && (a?.kind !== "pdf" || !pdfs.length)).map((/** @type {any} */ a) => String(a.name)), ...pdfs],
    text: words || (pics.length ? "" : turn.attachments?.length || pdfs.length ? "(attachments)" : turn.userText || ""),
    bubble: !pics.length || !!words,
  };
}

/**
 * What rode ahead of a turn's message, said under it: sub-agents' reports, and background shells' exits (TL-D24),
 * that reached the session while no turn ran. The model read them with the message; they are not the developer's
 * words. "" when nothing did. What Filament said of an overrule rode there too (`overrules`): it is the message's own
 * mark (`overrulesEl`), not a sub-agent's message. Neither is the line that names whom the agent may ask (`asking`):
 * standing words, which the chat's "The main agent may ask" row already says. Nor is the line naming whom the
 * message named with an `@` for the main agent to use (`use`): the message's own mark says them (`useEl`). Nor a
 * /flow's line (`flow`, OA3): its mark is `flowEl`; nor a /parallel's (`parallel`, Phase 5): `parallelEl`; nor the box's
 * side by side line (`side`, 11-06): standing words its chip says. A flow's start, told to the main agent (`flowStarts`, OA-D8), is
 * Filament's word and said as the flow you started; so is the word of a flow it drives In place (`flowNews`, OA4).
 * Letters that rode open (`letters`: a wake's, or whole from the queue) are said as letters.
 * A rewind's line (`rewindNote`, the Designer's rewind in place) is said as word of your rewind; the line on why the
 * goal's drive halted (`goalHalt`, core/goal-drive.js `haltLine`), as word of why your goal halted. Of the shells' items,
 * a watch's lines (`shellWatch`), the agent's come-back note (`shellWake`), Filament's check-in on a command that runs
 * on with its agent idle (`shellIdle`, sessions/idle-wake.js) and word of your Cancel of a come-back (`shellCancel`,
 * the Designer's of 10-27) are no command's end, nor is what a restart kept for it — a message it had not read, the question it waited on — (`shellNote`), and said so. `deliveredCounts` counts each; this says them.
 * @param {DeliveredTurn} turn
 */
export function deliveredWords(turn) {
  const { rewind, goal, starts, news, letters, messages, ends, watched, wake, idle, cancelled, notes } = deliveredCounts(turn);
  const said = [
    rewind ? "word of your rewind" : "",
    goal ? "word of why your goal halted" : "",
    starts ? (starts === 1 ? "the workflow you started" : `the ${starts} workflows you started`) : "",
    news ? "word of the workflow it drives" : "",
    letters ? (letters === 1 ? "a letter" : `${letters} letters`) : "",
    messages ? `${messages} message${messages === 1 ? "" : "s"} from agents` : "",
    ends ? `${ends} background shell exit${ends === 1 ? "" : "s"}` : "",
    watched ? (watched === 1 ? "the lines a watch caught" : `the lines ${watched} watches caught`) : "",
    wake ? "the agent's come-back note" : "",
    idle ? "Filament's check-in on a running command" : "",
    cancelled ? "word of the come-back you cancelled" : "",
    notes ? "word of what the restart cut off" : "",
  ].filter(Boolean);
  return said.length ? `with ${said.join(" and ")}` : "";
}

/**
 * @typedef {{ deliveries?: number, shellExits?: number, shellWatch?: number, shellWake?: number, shellIdle?: number, shellCancel?: number, shellNote?: number, overrules?: readonly any[], asking?: number, use?: readonly any[], flow?: boolean, parallel?: boolean, plan?: boolean, side?: boolean, flowStarts?: number, flowNews?: number, letters?: number, rewindNote?: boolean, goalHalt?: boolean }} DeliveredTurn
 */

/**
 * How many of each kind rode ahead of a turn's message (`deliveredWords`): `letters` the letters open in it,
 * `messages` the agents' others — sub-agents' reports —, `ends` the commands' ends.
 * @param {DeliveredTurn} turn
 */
export function deliveredCounts(turn) {
  const exits = Math.min(Number(turn.shellExits) || 0, Number(turn.deliveries) || 0);
  const watched = Math.min(Number(turn.shellWatch) || 0, exits);
  const wake = Math.min(Number(turn.shellWake) || 0, exits - watched);
  const idle = Math.min(Number(turn.shellIdle) || 0, exits - watched - wake);
  const cancelled = Math.min(Number(turn.shellCancel) || 0, exits - watched - wake - idle);
  const notes = Math.min(Number(turn.shellNote) || 0, exits - watched - wake - idle - cancelled);
  const ends = exits - watched - wake - idle - cancelled - notes;
  const over = listOf(turn.overrules).length;
  const use = listOf(turn.use).length ? 1 : 0;
  const flow = turn.flow === true ? 1 : 0;
  const parallel = turn.parallel === true ? 1 : 0;
  const plan = turn.plan === true ? 1 : 0;
  const side = turn.side === true ? 1 : 0;
  const rewind = turn.rewindNote === true ? 1 : 0;
  const goal = turn.goalHalt === true ? 1 : 0;
  const rest = Math.max(0, (Number(turn.deliveries) || 0) - exits - over - use - flow - parallel - plan - side - rewind - goal - (Number(turn.asking) || 0));
  const starts = Math.min(Number(turn.flowStarts) || 0, rest);
  const news = Math.min(Number(turn.flowNews) || 0, rest - starts);
  const letters = Math.min(Number(turn.letters) || 0, rest - starts - news);
  return { rewind, goal, starts, news, letters, messages: rest - starts - news - letters, ends, watched, wake, idle, cancelled, notes };
}

/** A mark under a message: which, its words, and more on hover or a long press. @typedef {{ key: string, words: string, title: string }} MessageMark */
/**
 * Each mark a message can carry under it, by its key, "" where it carries none, in the order they stand:
 * whose answers it overrules (HarnessV4_Tasks E15 step 3); the agents or teams it named with an `@` for the main agent
 * to use (HarnessV4_OneAgent_Plan OA2, the owner's of 12-26: "for your agent: Reviewer" told them nothing), nothing
 * started at Send; a /workflow, whichever spelling was typed; a /parallel (Phase 5), where with Parallelize tasks on
 * (`parallelOn`, the owner's of 11-09) no card asks; a /plan (the owner's of 11-05); what rode ahead of it
 * (`deliveredWords`); and which window typed it (Step 3 D1): the harness's own turns say nothing.
 * @type {Record<string, (turn: any) => { words: string, title: string }>}
 */
const MARKS = {
  overrules: (turn) => ({
    words: listOf(turn.overrules).length ? overruleMark(listOf(turn.overrules)) : "",
    title: "Filament told the main agent whose answer your words stand over, ahead of your message",
  }),
  use: (turn) => {
    const names = listOf(turn.use).map((a) => {
      const name = String(a?.name || "");
      return name && a?.key ? `the ${name} team` : name;
    }).filter(Boolean);
    return { words: names.length ? `Your agent will use ${listed(names)}` : "", title: "You named them with @: Filament told your agent to use them, as sub-agents or in threads of their own where you ask for one. Nothing started at Send" };
  },
  flow: (turn) => ({ words: turn.flow === true ? "Workflow draft requested" : "", title: "You asked your agent to design a workflow. You can edit the draft above the message box before you press Start." }),
  parallel: (turn) => ({
    words: turn.parallel === true ? "/parallel · for your agent to re-plan" : "",
    title: turn.parallelOn === true ? "You typed /parallel with Parallelize tasks on: Filament asked your agent to re-plan the work so its independent tasks can run in parallel, and to start those on sub-agents itself — your consent. No card asks you first" : "You typed /parallel: Filament asked your agent to re-plan the work so its independent tasks can run in parallel. Where two or more can, a card after its reply offers them; nothing starts until you press Accept",
  }),
  plan: (turn) => ({
    words: turn.plan === true ? "/plan · for your agent to plan" : "",
    title: "You typed /plan: Filament asked your agent to plan the work whole before any of it starts — a short job on its checklist, complex work on its task graph — and to end its reply with the plan's summary. Nothing of it starts until you say go",
  }),
  delivered: (turn) => ({ words: deliveredWords(turn), title: "an agent's report or your launch notice, or a background shell that ended unread, delivered to the main agent with this message" }),
  from: (turn) => {
    const by = turn.history && turn.client && turn.client !== "harness" ? turn.clientLabel || turn.client : "";
    return { words: by ? `from ${by}` : "", title: `typed in ${by}` };
  },
};
/** The marks a live turn's head counts (the timeline's `drawDelivered`), after whose answers it overrules. */
export const HEAD_MARKS = Object.freeze(["use", "flow", "parallel", "plan", "delivered"]);

/**
 * The marks under a turn's message, in their order. @param {any} turn @param {readonly string[]} [keys]  these alone
 * @returns {MessageMark[]}
 */
export const messageMarks = (turn, keys = Object.keys(MARKS)) => keys.map((key) => ({ key, ...MARKS[key](turn) })).filter((m) => m.words);

/** How a background task ended, as its line's tone: the sub-agent marks' tones (subagent-marks.js). */
const TASK_TONES = Object.freeze({ completed: "ok", failed: "error", stopped: "warn" });

/** A thing the agent was told as a turn began, as its capsule lists it. @typedef {{ tone: string, glyph: string, words: string, title: string }} CapsuleLine */
/**
 * What began a turn no message of the person's did, in the message's place: Filament's words, so no Copy, no Edit.
 * `icon`: a key of ICONS; `words`: its words, or runs of them with the chats they name (a chat opened at a press);
 * `title`: more of it, on hover or a press; `kind`: whose look it takes; `lines`: what the agent was told, a line
 * each; `read`: the message whole, folded under its label; `guide`: a watcher's words, on a card.
 * @typedef {{ icon: string, words: string | (string | { chain: string, name: string })[], title: string, kind?: "sync" | "beside" | "watched" | "guided", lines?: CapsuleLine[], read?: { label: string, text: string } | null, guide?: Guidance | null }} Capsule
 */
/** A watcher's guidance as its turn says it. @typedef {{ title: string, text: string, chat: string, of: { id: string, project: string, paused: boolean } | null }} Guidance */

/** Filament's message without its brackets, for the person to read. @param {string} text */
const unbracketed = (text) => text.replace(/^\[Filament: /, "").replace(/\]$/, "");
/** @param {string} label @param {string} text */
const read = (label, text) => (text ? { label, text } : null);

/**
 * One thing the agent was told in a turn Filament sent by itself, as that turn's capsule lists it: green for a clean exit
 * or a time that came, amber for an exit that failed or lines watched. A command's end and a watch's lines are said in
 * the agent's own words, made a sentence; the time the agent set says its note instead (the Designer's of 10-27: "The
 * agent's note: Check the deploy…"), cut to a row's room, whole on hover (`title`).
 * @param {string} told  the line the agent read @returns {{ tone: "ok" | "warn", words: string, title: string }}
 */
export function wokeLine(told) {
  const note = /^\[Filament: the time you set has come\b[\s\S]*? Your note: ([\s\S]*)\]$/.exec(told);
  if (note) return { tone: "ok", words: `The agent's note: ${comeBackNote(note[1])}`, title: note[1] };
  // Filament's check-in on a command that runs on (sessions/idle-wake.js): said for the person, not to the agent.
  const idle = IDLE_TOLD.exec(told);
  if (idle) return { tone: "warn", words: `Idle ${idle[1]} min while ${idle[2]} ran on — the next check-in in ${idle[3]} min if it still runs`, title: "" };
  const words = told.replace(/^\[Filament: /, "").replace(/\]$/, "").replace(/^./, (c) => c.toUpperCase());
  return { tone: /exited with code 0\b|the time you set/.test(told) ? "ok" : "warn", words, title: "" };
}

/** A capsule's line past this many characters, or holding a line break, folds to one row: a command's end with its
 *  output's last lines (the owner's words of 11-03: "put this background command output as collapsible text on a single
 *  line"). */
const LINE_ROOM = 100;
/** @param {CapsuleLine} l */
export const lineFolds = (l) => l.words.includes("\n") || l.words.length > LINE_ROOM;

/**
 * What began each kind of turn that no message of the person's did, in the order a turn is asked.
 * @type {[(turn: any) => any, (turn: any) => Capsule][]}
 */
const BEGAN = [
  // A turn its coding agent took by itself (HarnessV3-ACP AC3-9): it went on, most often for a background task of its own
  // that ended. The capsule names the agent and why; each task's end follows as a line, in the task's tone.
  [(t) => t.own, (t) => {
    const { agent, tasks = [] } = t.own;
    const why = tasks.length > 1 ? `${tasks.length} background tasks ended` : tasks.length ? "a background task ended" : "";
    return {
      icon: "bot", words: why ? `${agent} · ${why}` : `${agent} went on by itself`, title: `${agent} went on by itself — no message from you began this turn`,
      lines: tasks.map((/** @type {any} */ x) => {
        const tone = TASK_TONES[/** @type {keyof typeof TASK_TONES} */ (String(x.status))] || "";
        return { tone, glyph: tone === "ok" ? "✓" : tone ? "!" : "•", words: x.summary || `The task ${x.status || "ended"}, with no summary`, title: x.status ? `The task ${x.status}` : "" };
      }),
    };
  }],
  // The turn Filament sent to go on with one a restart cut off (HarnessV3-TaskGraph-v2 TG2-D83).
  [(t) => t.resumed, () => ({ icon: "rotateCcw", words: RESUMED_WORDS, title: "Filament restarted while the turn above ran; at its start it told the agent so and asked it to go on — no message from you began this turn" })],
  // The turn Filament sent where nobody answered the permission card the turn above paused on in its wait
  // (core/card-wait.js): its no for the person. Its words say how long the card waited, on hover.
  [(t) => t.by === "unanswered", (t) => {
    const said = unbracketed(String(t.userText || ""));
    return { icon: "hourglass", words: UNANSWERED_WORDS, title: said ? `${said.charAt(0).toUpperCase()}${said.slice(1)}. The call it asked about was not run; Settings › Permissions says how long a card waits` : "The call the card asked about was not run; Settings › Permissions says how long a card waits" };
  }],
  // The turn Filament started where the person moved the chat to another engine, provider or account while the turn above
  // ran (core/turn-by.js `switch`; the owner's of 12-05): where it went on and where it came from.
  [(t) => t.by === "switch", (t) => {
    const count = t.receivedSteers?.length;
    const held = count ? `${count} held message${count === 1 ? "" : "s"}` : "";
    return { icon: "arrowRightLeft", ...(t.switchFrom
      ? { words: tookOverWords(t.switchFrom, t.tookOver, held), title: "Your original message and any attachments are shown above." }
      : count ? { words: `Continued with ${held}`, title: "The original messages are shown in the previous turn." } : movedOnWords(String(t.userText || ""))) };
  }],
  // The turn Filament sent as a driving goal's next round (core/goal-drive.js).
  [(t) => t.goalRound, (t) => ({ icon: "goal", words: goalRoundWords(t.goalRound.round, t.goalRound.cap), title: "The goal drives on: the turn above ended with no mark of done or blocked, so Filament sent the agent the goal's next round — no message from you began this turn. /goal hold holds it" })],
  // The turn Filament sent as a background command ended (HarnessV4_Four_Plan E21, FO-D49) — or as the lines a watch
  // caught or the time the agent set came (the owner's word of 10-27), sub-agents' reports reached the chat while no turn
  // ran, or letters came (`wakeLetter`). Each thing the agent was told of the commands follows as a line (`wokeLine`).
  [(t) => t.woke, (t) => {
    const exits = Array.isArray(t.wakeExits) ? t.wakeExits : [];
    const { letters, messages } = deliveredCounts(t);
    return {
      icon: "terminal", words: wokeWords(exits, messages, letters || (t.wakeLetter ? 1 : 0)),
      title: "What the agent waited on came after the turn above — a background command's end, the lines a watch caught, the time it set to come back, a sub-agent's report, a letter, or Filament's check-in on a command that ran on while the agent sat idle; Filament told the agent and it went on — no message from you began this turn",
      lines: exits.map((/** @type {string} */ x) => {
        const l = wokeLine(x);
        return { ...l, glyph: l.tone === "ok" ? "✓" : "!" };
      }),
    };
  }],
  // A sync's message from the project's Space (proposal_ux §4.14): the person ran the sync, but the words are Filament's.
  [(t) => t.synced, (t) => ({ icon: "refreshCw", kind: "sync", words: SYNCED_WORDS, title: "You ran a sync from the project's Space: Filament added this message to the chat, and the agent went on from it", read: read("What the agent read", unbracketed(String(t.syncText || ""))) })],
  // A team beside's result (team_v2_plan §5.4): the person pressed Notify main agent, or switched it on as the team was
  // fired. A flow's end (HarnessV4_Flow_Plan FL-D11) is drawn so too, in its own words, and so is the message that opened
  // the turn a flow started In place (`flowDrive`, HarnessV4_OneAgent_Plan OA4).
  [(t) => t.teamResult, (t) => {
    const drive = t.flowDrive === true;
    const flow = t.flowEnd === true || drive;
    return {
      icon: flow ? "waypoints" : "users", kind: "beside", words: drive ? FLOW_DRIVE_WORDS : flow ? FLOW_END_WORDS : TEAM_RESULT_WORDS, read: read("What the agent read", String(t.teamText || "")),
      title: drive
        ? "You started a workflow in place: Filament added this message to the chat, and the agent drives the workflow in this turn — it hears each box's result as it lands"
        : flow
          ? "A workflow you started beside this chat finished, and you had it tell the agent: Filament added this message to the chat, and the agent went on from it"
          : "A team that ran beside this chat finished, and its result was sent to the agent: Filament added this message to the chat, and the agent went on from it",
    };
  }],
  // A team box's turn the flow sent (HarnessV4_Flow_Plan F5): the person pressed Go on, Retry or Send back on its flow's
  // card; a send-back's message holds the gate's answer and the person's line.
  [(t) => t.flowSaid, (t) => {
    const back = t.flowSaid === "back";
    return {
      icon: back ? "rotateCcw" : "waypoints", kind: "beside", words: back ? FLOW_BACK_WORDS : FLOW_ON_WORDS, read: back ? read("What the lead read: the gate's answer and your line", String(t.flowText || "")) : null,
      title: back ? "The workflow's gate did not let this box's step go on, and you sent its part back: Filament added this message, and the lead went on from it" : "You pressed Go on or Retry on this box's workflow: Filament added this message, and the lead went on from where it stopped",
    };
  }],
  // A thread's first message, its brief (core/threads.js), is a card of its own (`briefOf`).
  [(t) => t.brief, () => /** @type {any} */ (null)],
  // A watcher that wakes this chat heard what it watches, and Filament sent it with what it gathered (the plan of 11-11,
  // its w5). The capsule says which watcher and what it heard in Filament's own words (`watch.words`, core/watchers.js
  // `wokeParts`), each chat they name a link to it; a turn that keeps none says a watcher woke the chat.
  [(t) => t.watched, (t) => ({
    icon: "eye", kind: "watched", words: Array.isArray(t.watch?.words) && t.watch.words.length ? t.watch.words : WATCHED_WORDS, read: read("What the agent read", String(t.watchText || "")),
    title: "A watcher that wakes this chat heard what it watches: Filament added this message to the chat with what it heard, and the agent went on from it — no message from you began this turn. Its row in the Space's Watchers pauses it",
  })],
  // A watcher's guidance (app/watchers/guidance.js): one the person let review this chat wrote to it, and Filament passed
  // it on while the chat was at rest. Its words stand on their card, from the parts Filament says of it (`guide`): parts
  // that name no watcher (its Space keeps that guidance no more) draw the words alone; a turn with no parts, the capsule
  // over its fold.
  [(t) => t.guided, (t) => {
    const g = t.guide || null;
    return {
      icon: "eye", kind: "guided", words: g ? steerFromWords({ from: "watcher", title: String(g.title || "") }) : GUIDED_WORDS, read: read("What the agent read", String(t.guideText || "")),
      title: "A watcher you let guide this chat wrote to it: Filament added this message to the chat, and the agent went on from it — no message from you began this turn. Your own words come before a watcher's. Its row in the Space's Watchers pauses it",
      guide: g ? { title: String(g.title || "A watcher"), text: String(g.text || ""), chat: String(g.chat || ""), of: g.watcher && g.project ? { id: g.watcher, project: g.project, paused: !!g.paused } : null } : null,
    };
  }],
];
/** What heads a Retry that went on in its failed turn's row (timeline.js `goesOnSaid`): no message, the work above going on. @type {Capsule} */
const GONE_ON = Object.freeze({ icon: "rotateCcw", words: GONE_ON_WORDS, title: GONE_ON_TIP });

/**
 * What began a turn that no message of the person's did; null where theirs did, for a thread's brief, and for a Retry
 * whose failed turn has not said yet where it goes on (`goesOn`, app.js `sendMessage`). @param {any} turn @returns {Capsule | null}
 */
export function capsuleOf(turn) {
  if (turn.goesOn && turn.goesOn.went !== false) return turn.goesOn.went ? GONE_ON : null;
  return BEGAN.find(([is]) => is(turn))?.[1](turn) ?? null;
}

/**
 * A run's work in figures, from its aligned events: the rounds that called tools (tool legs) and the calls.
 * @param {{ byRound: Map<number, { tools: Map<string, any> }> }} aligned
 */
export function tallyOf(aligned) {
  let legs = 0, calls = 0;
  for (const c of aligned?.byRound?.values?.() || []) if (c.tools?.size) { legs++; calls += c.tools.size; }
  return { legs, calls };
}

/**
 * A run's work in figures for the rounds after `from` up to `to`: the work after a coding agent's own compaction, to
 * the next (`afterFold`). @param {{ byRound: Map<number, { tools: Map<string, any> }> }} aligned @param {number} from
 * @param {number} [to]
 */
export function tallyBetween(aligned, from, to = Infinity) {
  let legs = 0, calls = 0;
  for (const [r, c] of aligned?.byRound?.entries?.() || []) if (r > from && r <= to && c.tools?.size) { legs++; calls += c.tools.size; }
  return { legs, calls };
}

/** A turn's work, or a part of it, in figures: the rounds that called tools, and the calls. @typedef {{ legs: number, calls: number }} Tally */
/**
 * A tally in the fold header's words: "7 tool calls", or "" — the rounds they came in (the session truth's tool legs)
 * on hover, in plain words (the Designer's review of 10-24: "tool leg" is the builder's word).
 * @param {Tally | null | undefined} t @returns {{ words: string, title: string }}
 */
export function tallySaid(t) {
  if (!t?.calls) return { words: "", title: "" };
  const words = `${t.calls} tool call${t.calls === 1 ? "" : "s"}`;
  return { words, title: `${words} in ${t.legs} step${t.legs === 1 ? "" : "s"}: a step is one go of the agent's — it calls one or more tools, then reads what they answer` };
}

/**
 * A fold of a turn's split work: its words, its work in figures, whether the stop ended it, and what it stands after —
 * a reply the agent ended its turn on before Filament woke it (the owner's of 11-05), a message the agent read as it
 * worked, else (null) its own compaction. @typedef {{ words: string | null, tally: Tally | null, stopped: boolean, of: "reply" | "message" | null }} FoldPart
 */
/**
 * What each fold of a settled turn's split work says (lib/turn-order.js `laidOut`): the turn's own its time and calls up
 * to its first line, each after a line its own ("Worked for 3m"), the last the stop where one ended the turn; split only
 * where its agent compacted, the turn's fold says the whole turn (`head` null) and each other "The work after it". A part
 * of pictures alone has nothing to fold: null, and they stand in view after its line. `rounds`: the round each part
 * begins after.
 * @param {any} turn @param {{ before: any[], after: { line: any, round?: number, heard?: number, segs: any[] }[] }} parts
 * @param {Map<any, number> | null} replies @returns {{ head: FoldPart | null, after: (FoldPart | null)[], rounds: number[] }}
 */
export function foldsSaid(turn, parts, replies) {
  const rounds = parts.after.map((p) => Number(p.round ?? p.line?.round) || 0);
  const above = parts.before.map((s) => replies?.get(s)).filter((r) => r != null).at(-1) ?? null;
  const spans = above != null || parts.after.some((p) => p.round != null) ? partSpans(turn, /** @type {any} */ (parts.after), turn.aligned?.byRound, above) : null;
  const works = (/** @type {{ segs: any[] }} */ p) => p.segs.some((s) => !isPicture(s));
  // The stop's word goes to the last fold, which the stop ended.
  const last = spans && foldSaysStopped(turn) ? parts.after.findLastIndex(works) : -2;
  /** @param {number} i  -1: the turn's own fold @param {number} from @param {"reply" | "message" | null} of @returns {FoldPart} */
  const said = (i, from, of) => ({
    words: spans ? partWords(spans[i + 1] ?? null, i === last) : null,
    tally: turn.aligned ? tallyBetween(turn.aligned, from, rounds[i + 1] ?? Infinity) : null, stopped: i === last, of,
  });
  return {
    head: spans ? said(-1, above ?? 0, null) : null,
    after: parts.after.map((p, i) => (works(p) ? said(i, rounds[i], p.heard != null ? "message" : p.round != null ? "reply" : null) : null)),
    rounds,
  };
}

/** A later fold's header: its words, its calls, and what they are on hover. @param {FoldPart} p @returns {{ words: string, counts: string, title: string }} */
export function afterSaid(p) {
  const t = tallySaid(p.tally);
  return { words: p.words || "The work after it", counts: t.words, title: t.title && `${p.of === "reply" ? "After its reply" : p.of === "message" ? "After the message" : "After the compaction"}: ${t.title}` };
}

/**
 * What a turn named with an `@` that its main agent did not use in it (HarnessV4_OneAgent_Plan OA-D12): "You named
 * @reviewer; it was not used". "" where it used them all, or named none.
 * @param {{ unused?: readonly { tag?: string, key?: string }[] }} turn
 */
export function unusedWords(turn) {
  const tags = listOf(turn.unused).map((n) => String(n?.tag || n?.key || "")).filter(Boolean).map((t) => `@${t}`);
  return tags.length ? `You named ${listed(tags)}; ${tags.length === 1 ? "it was" : "they were"} not used` : "";
}

/**
 * The words a message offered as a flow is sent again with (HarnessV4_OneAgent_Plan OA6, OA-D14): the press sends
 * `/flow` with them, and the agent drafts the flow then — the offer drew nothing. "" where the turn offered none, ended
 * without its reply, or has no words of the person's.
 * @param {{ flowOffer?: boolean, status?: string, stopped?: unknown, userText?: string }} turn
 */
export const flowOffered = (turn) => (turn.flowOffer === true && turn.status === "done" && !turn.stopped ? typed(turn).trim() : "");

/**
 * A plan offered under the reply (the owner's plan mode of 11-06): its agent weighed the message as complex work, and
 * asks whether to plan it first. It stands until the person's next message of their own (`stands`, history.js
 * `cardStands`, the owner's of 11-10): a turn they did not send leaves it; after their message its moment has passed.
 * The offer is written as it is made, so a turn that failed after it, or that a restart cut off, keeps its card. Null
 * where the turn offered none, was stopped, still runs, or has no words of the person's.
 * @param {{ planOffer?: { depth?: string, side?: boolean } | null, status?: string, stopped?: unknown, userText?: string, cutOff?: boolean }} turn
 * @param {boolean} stands @param {string} [kept]  the depth the person chose, else the agent's suggestion
 * @returns {{ words: string, depth: string } | null}  the message's words, and the depth chosen (PLAN_DEPTH_CHOICES)
 */
export function planOffered(turn, stands, kept) {
  const words = typed(turn).trim();
  const ended = turn.status === "done" || turn.status === "error" || (turn.status === "open" && turn.cutOff === true);
  if (!turn.planOffer || !stands || !ended || turn.stopped || !words) return null;
  return { words, depth: [kept, turn.planOffer.depth].find((x) => PLAN_DEPTH_CHOICES.some((d) => d.key === x)) || "standard" };
}

/**
 * What a /plan left (the owner's of 11-05: "a card asking that graph is ready to view which just opens the Plan tab"):
 * its tasks on the graph, its steps on the checklist, and its goal. "" where the turn is no /plan's, ended without its
 * reply, or its agent had nothing to plan on.
 * @param {{ planReady?: { tasks?: number, steps?: number, goal?: string } | null, status?: string, stopped?: unknown }} turn
 */
export function planLeft(turn) {
  const ready = turn.planReady;
  if (!ready || !(Number(ready.tasks) + Number(ready.steps) > 0) || turn.status !== "done" || turn.stopped) return "";
  const goal = String(ready.goal || "").trim();
  return `${planReadyWords(ready)}${goal ? ` — ${goal}` : ""}`;
}

/**
 * What the line says of a running turn: whether it waits for you, what it does now — a wait, what it waits for
 * (`waitingWords`); a call that runs, its own row above says —, the folder it works in where that is not the chat's,
 * when it started, and when it reached its coding agent (null before, or for
 * a turn Filament's loop runs).
 * While the page reads what a turn opened from elsewhere did so far (`loading`, lib/replay-hold.js), it says so: what
 * it holds aligned is still the replay's start.
 * @param {any} turn  the running turn: its `phase`, `aligned`, `startedAt`, `paused`, `loading`
 * @returns {{ asks: boolean, state: string, startedAt: number, sentAt: number | null }}
 */
export function liveLineOf(turn) {
  const al = turn?.loading ? null : turn?.aligned || null;
  const asks = !!turn?.paused || !!al?.waiting?.length;
  const st = al?.turnState;
  // That the turn reached its agent the line's end says, and a retry's or a queue's reason its own row.
  const now = st?.to === "sent" ? "" : waitingWords(st) || (st?.to === "waiting" ? "waiting" : turnStateWords(st));
  const doing = asks ? "for your answer" : turn?.loading ? "loading what it did so far" : turnPhaseWords(turn?.phase) || now;
  const state = [!asks && al?.place ? `in ${placeName(al.place.place)}` : "", doing].filter(Boolean).join(" · ");
  return {
    asks,
    state,
    startedAt: Number(turn?.startedAt) || Date.now(),
    sentAt: Number(al?.sentAt) > 0 ? Number(al.sentAt) : null,
  };
}
