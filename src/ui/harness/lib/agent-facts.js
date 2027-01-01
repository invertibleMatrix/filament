// @ts-check
// What a thread of Filament's agents says of itself, wherever it is read: the page's viewer and the phone's app. Who started
// it, what it may do and was shown, where its answer went and may go, why it has no box. Without a document or a request.
import { teamWords } from "./agent-words.js";
import { LEVELS, prettyModel } from "./families.js";
import { formatWorkedFor } from "./labels.js";

/** @typedef {import("./subagents.js").SubagentRow} SubagentRow */
/** @typedef {import("./subagents.js").SubagentExchange} SubagentExchange */

/**
 * A block of the context an agent's first message opened with (lib/subagents.js `Opening`) named in a line, for its fold in
 * its conversation.
 * @param {{ kind: string, count: number }} b
 */
export function openingWords(b) {
  const n = (/** @type {string} */ one) => `${b.count} ${one}${b.count === 1 ? "" : "s"}`;
  switch (b.kind) {
    case "view": return `Conversation · ${n("turn")}`;
    case "running": return `The running turn · ${n("round")}`;
    case "waiting": return "The question waiting for your answer";
    case "changes": return `What changed · ${n("file")}`;
    case "fork": return `The main agent's conversation · ${n("message")}, as sent`;
    case "review": return `The change it reviews · ${n("file")}`;
    case "folder": return "Why it reads the folder itself";
    default: return `Memory brief · ${n("line")}`;
  }
}

/**
 * What a thread says at the message a fresh agent took it up with (HarnessV4_Tasks E15 step 5, BW-10): why the
 * agent's own conversation was gone, and what it reads instead.
 * @param {"restart" | "let-go"} why
 */
export const freshWords = (why) =>
  `${why === "restart" ? "Filament restarted since." : "Filament no longer holds this agent's own conversation."} This thread goes on from what was said here: the agent starts fresh and reads it.`;

/** Who launched a thread, by its origin. */
const ORIGIN_WORDS = Object.freeze({ agent: "launched by the agent", owner: "launched by you", command: "launched by /subagent", self: "started by itself" });

/**
 * Who started a thread, first among its head's facts (HarnessV4_Tasks U12-D8): a team's worker by its team, one asked
 * by its tag by who asked it, any other by who launched it.
 * @param {Pick<SubagentRow, "team" | "asked" | "origin">} sa
 */
export function startedWords(sa) {
  const team = String(sa.team?.name || "").trim();
  if (team) return `${teamWords(team)}'s worker`;
  if (sa.asked) return sa.origin === "owner" ? "asked by you" : sa.origin === "agent" ? "asked by the main agent" : sa.origin === "self" ? "started by itself" : "";
  return ORIGIN_WORDS[sa.origin] || "";
}

/** The level a thread thinks at, after its model in its head: " at max"; nothing where none applies (U12-D8). @param {string | null | undefined} effort */
export const effortAt = (effort) => (effort && Object.hasOwn(LEVELS, effort) ? ` at ${LEVELS[/** @type {keyof typeof LEVELS} */ (effort)].words.toLowerCase()}` : "");

/** The line "Now" starts the main agent's turn with while it is idle, yours to change (BW-8). */
export const ACT_ON_REPORT = "Act on this report";

/**
 * What "Send to main agent" offers under an answer (HarnessV4_Tasks E15 step 5, BW-8), by what the main agent does
 * now. At work: into its turn, or kept for your next message. Idle: a turn that starts with the report and a line of
 * yours (`line`), or kept. Asking you: only with your answer — a line of yours would be read as that answer.
 * @param {"works" | "asks" | "idle"} state
 * @returns {{ when: "now" | "next", line: boolean, label: string, desc: string }[]}
 */
export function sendChoices(state) {
  if (state === "asks") return [{ when: "next", line: false, label: "With my answer", desc: "The main agent waits for your answer: it reads this when you give it" }];
  const next = { when: /** @type {"next"} */ ("next"), line: false, label: "With my next message", desc: state === "works" ? "It waits: the turn running now does not read it by itself" : "It waits, and opens the turn your next message starts" };
  return state === "works"
    ? [{ when: "now", line: false, label: "Now", desc: "It reads it at its next step" }, next]
    : [{ when: "now", line: true, label: "Now", desc: "Its turn starts with this and a line of yours" }, next];
}

/**
 * What an agent's surfaces say where another model answered than the one it was launched on (its exchange's
 * `otherModel`), or "": the model that answered named first, the one launched on beside it.
 * @param {SubagentRow | null | undefined} row
 * @param {unknown} [exchange]  the exchange a card is of; omitted: its newest that ended
 */
export function answeredOther(row, exchange) {
  const all = row?.exchanges || [];
  const x = exchange == null ? [...all].reverse().find((e) => e.status !== "running") : all[Number(exchange) || 0];
  const o = x?.otherModel;
  return o?.answered && o?.chosen ? `answered by ${prettyModel(o.answered)}, not ${prettyModel(o.chosen)}` : "";
}

/**
 * Where an answer stands with the main agent once it left your hands, or nothing while it is yours to send — and a
 * worker's report Filament sent back to it, its check having failed (HarnessV3-TaskGraph-v2 TG2-D45).
 * @param {SubagentExchange["delivery"]} delivery
 */
export const deliveryFact = (delivery) =>
  delivery === "sent"
    ? "Sent to the main agent"
    : delivery === "auto"
      ? "It went to the main agent"
      : delivery === "tool"
        ? "It answered the main agent's call"
        : delivery === "back"
          ? "Filament's check of it failed, and it went back to the worker"
          : delivery === "weighed"
            ? "It weighed your message — what it made of it is under your message"
            : "";

/**
 * What the page says once an answer was sent on. @param {"now" | "next"} when @param {"turn" | "queue"} into
 */
export const sentWords = (when, into) =>
  when === "next" ? "It goes with your next message" : into === "turn" ? "Sent — the running turn reads it at its next step" : "Sent — it opens the main agent's next turn";

/**
 * Why a thread has no box to ask its agent more (HarnessV4_Tasks E15 AG-105), or null where you can: a saved agent the
 * main agent asked is the main agent's thread, which asks it again by itself — you ask that agent yourself, by its tag
 * (`ask`) — and one that does a task of the task graph ends with its report.
 * @param {SubagentRow} sa @returns {{ words: string, ask?: string } | null}
 */
export function noBoxWhy(sa) {
  if (sa.asked && sa.origin === "agent") return { words: `The main agent asked this, and asks ${sa.card.name} again by itself. To ask ${sa.card.name} yourself, open a new thread:`, ask: sa.card.tag };
  if (sa.task) return { words: `It does task ${sa.task} of the task graph, and its report ends it. To try the task again, send it back from the Plan tab.` };
  return null;
}

/** A refused apply for a toast: nothing went in, unless the error says it went in only in part. @param {unknown} e */
export const applyFailure = (e) => {
  const m = String(/** @type {any} */ (e)?.message || e);
  return m.startsWith("Applied only in part") ? m : `Nothing applied: ${m}`;
};

/** A refused Send back to rebase, in its own words: it applies nothing, and says no apply (the Hunter's of 10-28). @param {unknown} e */
export const rebaseFailure = (e) => String(/** @type {any} */ (e)?.message || e);

/** How long a sub-agent's newest exchange has run, or took once it ended ("" before it starts). @param {SubagentRow} r @param {number} [now] */
export function tookOf(r, now = Date.now()) {
  const last = r.exchanges.at(-1);
  if (!last) return "";
  return formatWorkedFor((last.endedAt ?? (r.status === "running" ? now : last.startedAt)) - last.startedAt);
}

/**
 * What a running or ended agent may do, as a fact after its name. One that edits says where: its own copy of the
 * project, or the session's folder. @param {{ may?: string, work?: unknown } | null | undefined} sa
 */
export const mayFact = (sa) =>
  sa?.may === "read" ? "read only" : sa?.may === "copy" ? "runs in its own copy, nothing kept" : sa?.work ? "edits in its own copy" : "edits in the session's folder";

/**
 * Where an agent's own copy is, for its header (the owner's words of 10-26: "What copy?"): the fact says it is a git
 * worktree, and its title the folder and why the Changes pane and the branch button do not list it. Null for an agent
 * with no copy open. @param {{ may?: string, work?: { folder?: string | null } | null } | null | undefined} sa
 * @returns {{ words: string, title: string } | null}
 */
export function copyFact(sa) {
  const folder = sa?.may === "edit" || sa?.may == null ? sa?.work?.folder : null;
  if (!folder) return null;
  return {
    words: "edits in its own copy, a git worktree",
    title: `Its copy: ${folder}\nA second checkout of the project with no branch of its own. The Changes pane and the branch button show this chat's folder, so they do not list it; what it changes reaches your folder when you apply it.`,
  };
}

/**
 * The model an agent runs on, its effort, and the provider that runs it (the owner's words of 10-26: "which provider
 * this agent is from"): "Opus at max on Anthropic". @param {string} model  as shown @param {string} effort  " at max", or ""
 * @param {string | null | undefined} provider
 */
export const modelFact = (model, effort, provider) => `${model}${effort}${provider ? ` on ${provider}` : ""}`;

/** How much of the session each view shows, as the start of a sentence. @type {Readonly<Record<string, string>>} */
const VIEW_SEES = Object.freeze({
  none: "Your question alone",
  folded: "This session folded",
  window: "The main agent's context window, the turn running now in it",
});

/** What a card is shown when it is asked, in a line. @param {{ view?: string, running?: boolean, changes?: string | null } | null | undefined} sees */
export function seesWords(sees) {
  const base = VIEW_SEES[String(sees?.view || "none")] || VIEW_SEES.none;
  const changes = String(sees?.changes || "");
  const change = changes === "running" ? "what this turn changed so far" : changes === "turn" ? "the last turn's change" : changes === "uncommitted" ? "the uncommitted change" : changes.startsWith("since:") ? `the changes since ${changes.slice(6)}` : "";
  // The context window holds the turn running now already.
  const more = [sees?.running && sees.view !== "window" ? "the turn running now" : "", change].filter(Boolean);
  return more.length ? `${base}, and ${more.join(" and ")}` : base;
}

/** The same, as a fact said after an agent's name: "sees this session folded, …". @param {{ view?: string, running?: boolean, changes?: string | null } | null | undefined} sees */
export const seesFact = (sees) => `sees ${seesWords(sees).replace(/^./, (c) => c.toLowerCase())}`;

/**
 * The words over a question in an agent's thread: a saved agent was asked — by you, or by the main agent itself
 * (HarnessV4_Tasks E15 step 3) — and any other agent was given a task. A start by itself (step 7) says so; why it
 * started is the line under these words (`exchangeView`), which are drawn in capitals.
 * @param {{ asked?: boolean, origin?: string } | null | undefined} sa  the thread's agent
 * @param {number} index  the exchange's place in the thread
 * @param {{ by?: string, why?: string } | null} [ex]  the exchange
 */
export const askedWords = (sa, index, ex = null) =>
  ex?.by === "self"
    ? ex.why ? "Started by itself on" : "By itself"
    : sa?.asked ? `${sa.origin === "agent" ? "The main agent asked" : "You asked"}${index && sa.origin !== "self" ? " again" : ""}` : index ? "Follow-up" : "Task";

/**
 * Where a saved agent's newest answer is, as a fact after its name: with the person, or sent on to the main agent.
 * @param {readonly { delivery?: string | null }[]} exchanges
 */
export const answerFact = (exchanges) => (exchanges.at(-1)?.delivery === "sent" ? "its answer went to the main agent" : "its answer stays with you");
