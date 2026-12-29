// @ts-check
// What waits for the person's answer in a chat (the remote-agents plan's f-answer), read as one list: its own turn's
// question or permission, its coding agent's, a command's card for another machine, its sub-agents'. Its asks route
// lists and answers them (http/admin/sessions.js), and the feed of this machine's chats tells them (services/chat-feed.js).
import { askOf, shownCommand } from "./agent/tools.js";
import { waitingPause } from "./sessions/mcp-events.js";

/**
 * An ask waiting in a chat (the remote-agents plan's f-answer), as GET /sessions/:id/asks lists it and
 * POST /sessions/:id/asks/:ask/answer answers it. Its id is made of what its event already carries — the run log puts
 * its run's `runId` on every event: the chat's own turn's pause is its run's id (the turn that paused, `paused.requestId`);
 * a coding agent's question is `<runId>.<id>`, its run's and its own (`q1`), and so is the card the chat's own turn
 * waits on for a command on another machine (`there-1`); a sub-agent's is `<agentId>.<ask>`, its number among the
 * sub-agent's questions. So an id names one ask once: a later turn's `q1`, or a sub-agent's next ask, is another.
 * `from`: "chat", "coding-agent", or the sub-agent's id. `options`: the answers it is answered by, each by its id
 * (`choice`); `words`: whether words may answer it — alone, for a question of the chat's or a sub-agent's, whose choice
 * is its answer; beside a choice in a form, a permission's press or a plan's go. `form`: a coding agent's form whole,
 * or a command card's for another machine, which `outcome` and `answers` answer as its run's own route does.
 * @typedef {{ id: string, kind: string, from: string, runId: string | null, tool: string, question: string, command?: string,
 *   options: { id: string, label: string, description?: string }[], words: boolean, at: number | null, form?: any }} Ask
 */
/** A permission's answers: the press of Allow or of Deny (`choice`, or `allow` as a boolean) — never its words. */
export const PERMIT_OPTIONS = Object.freeze([
  { id: "allow", label: "Allow" },
  { id: "deny", label: "Deny" },
]);
/** A coding agent's plan with no ways on of its own, and a link it asks the person to open: their outcomes. */
export const FORM_OPTIONS = Object.freeze({
  plan: [
    { id: "accepted", label: "Accept the plan" },
    { id: "rejected", label: "Reject it" },
  ],
  link: [
    { id: "accepted", label: "Opened it" },
    { id: "declined", label: "Decline" },
  ],
  // An agent's secret's card (t-secret-card): its Not now alone. What is typed on it goes only through its run's own
  // route (POST /runs/:id/asks/:ask/secret), which keeps it where it belongs.
  secret: [{ id: "declined", label: "Not now" }],
});
/**
 * How far back a run is read for the asks it waits on where its run log lists none of its own (services/runs.js
 * `waitingAsks`, which every running turn here has): a stand-in's. One past it is listed nowhere and answered here 409,
 * as one that waits no more; its run's own route (POST /runs/:id/answer) reads no window.
 */
const ASK_EVENTS = 5000;
/** A coding agent's form's one question, where it asks one that takes one choice: its choices answer it. @param {any} f */
export const oneQuestion = (f) => (Array.isArray(f?.questions) && f.questions.length === 1 && !f.questions[0].several ? f.questions[0] : null);

/**
 * @param {{ memory: any, usage: any, sessionTurns?: any, runs?: any, subagents?: any }} o
 */
export function createAsksWaiting({ memory, usage, sessionTurns = null, runs = null, subagents = null }) {
  /**
   * The chat's own turn's pause while it waits for the person (`meta.paused`, as the transcript's `paused` says it): not
   * once it lapsed, nor while a turn begun after it runs — its answer's — or the turn that answers it is in flight
   * (`answeredBy`). The turn that paused may hold the chat a moment past its reply's end: the pause waits all the same.
   * A client's chat is its client's to answer, in its own next message.
   * @param {string} chainId @returns {Ask | null}
   */
  const ownAsk = (chainId) => {
    const p = waitingPause(chainId, memory, sessionTurns, usage);
    if (!p) return null;
    const at = Number(p.at) || 0;
    const id = String(p.requestId);
    if (p.kind === "ask") {
      const q = askOf(p.pending?.input);
      const options = q.options.map((o, i) => ({ id: String(i + 1), label: o.fullLabel ?? o.label, ...(o.description ? { description: o.description } : {}) }));
      return { id, kind: "question", from: "chat", runId: id, tool: "ask", question: q.question, options, words: true, at: at || null };
    }
    const tool = String(p.pending?.name || "");
    const command = shownCommand(tool, p.pending?.input);
    return { id, kind: "permission", from: "chat", runId: id, tool, question: String(p.question || ""), ...(command ? { command } : {}), options: PERMIT_OPTIONS.map((o) => ({ ...o })), words: true, at: at || null };
  };
  /**
   * The questions the chat's coding agent's turn waits on (HarnessV3-ACP AC2-4), and the cards its own agent's turn waits
   * on for a command on another machine (agent/loop.js `askThere`, `there-N`, the chat's: `from` "chat"): asked on its run
   * (`ask` that `waits`, by its id) and not ended there (`ask-end`). A worker's question to its lead is its sub-agent's,
   * listed with it. Each carries its form, which answers it.
   * @param {any} run  the run's meta, as `runningIn` lists it @returns {Ask[]}
   */
  const agentAsks = (run) => {
    const from = run.kind === "coding-agent" ? "coding-agent" : "chat";
    const id = String(run.id);
    // The run's own list where it keeps one (services/runs.js `waitingAsks`): a card waits inside a turn whose other
    // calls may stream thousands of events meanwhile. Else its newest events.
    const evts = runs?.waitingAsks ? runs.waitingAsks(id) : runs?.events(id, { since: Math.max(0, (Number(run.events) || 0) - ASK_EVENTS), limit: ASK_EVENTS, types: ["ask", "ask-end"] })?.events || [];
    const ended = new Set(evts.filter((e) => e.type === "ask-end").map((e) => String(e.id)));
    return evts
      .filter((e) => e.type === "ask" && e.waits === true && typeof e.id === "string" && e.id && !ended.has(e.id))
      .map((e) => {
        const f = e.form || {};
        const one = oneQuestion(f);
        const options = one
          ? one.choices.map((/** @type {any} */ c) => ({ id: String(c.id), label: String(c.label || c.id), ...(c.description ? { description: String(c.description) } : {}) }))
          : !f.questions?.length && f.kind in FORM_OPTIONS ? /** @type {any} */ (FORM_OPTIONS)[f.kind].map((/** @type {any} */ o) => ({ ...o })) : [];
        const command = String(f.judged?.command || "");
        return { id: `${id}.${e.id}`, kind: String(e.kind || f.kind || "question"), from, runId: id, tool: String(e.tool || "ask"), question: String(e.question || ""), ...(command ? { command } : {}), options, words: !!one?.words, at: Number(e.ts) || null, form: f };
      });
  };
  /**
   * A sub-agent's call or question that waits for the person (`progress.asking`, registry `ask`): its call's
   * permission, or a question its chat on another machine asks there (the remote-agents plan's s-asks).
   * @param {any} s  its row @param {any} q  its `progress.asking` @returns {Ask}
   */
  const subagentAsk = (s, q) => {
    const question = q.kind === "question";
    const command = question ? "" : String(q.command || q.args || "");
    const options = !question ? PERMIT_OPTIONS.map((o) => ({ ...o })) : (Array.isArray(q.options) ? q.options : []).map((/** @type {any} */ label, /** @type {number} */ i) => ({ id: String(i + 1), label: String(label) }));
    return { id: `${s.id}.${q.n}`, kind: question ? "question" : "permission", from: String(s.id), runId: s.runId || null, tool: String(q.tool || ""), question: String(q.question || ""), ...(command ? { command } : {}), options, words: true, at: Number(q.at) || null };
  };
  /**
   * Every ask waiting in the chat now: its own turn's, its coding agent's, its sub-agents'. A caller that joins late —
   * another machine following a chat it started here — finds them here, as the page finds them in the transcript.
   * @param {string} chainId @returns {Ask[]}
   */
  const asksIn = (chainId) => {
    /** @type {Ask[]} */
    const out = [];
    const own = ownAsk(chainId);
    if (own) out.push(own);
    for (const run of runs?.runningIn?.(chainId) || []) if (run.kind === "coding-agent" || run.kind === "agent-turn") out.push(...agentAsks(run));
    for (const s of subagents?.list(chainId) || []) if (s.status === "running" && s.progress?.asking) out.push(subagentAsk(s, s.progress.asking));
    return out;
  };
  return { asksIn };
}
