// @ts-check
// A turn's events laid onto one another (`alignEvents`): the reply's words, the calls in the round they were made, what a
// sub-agent did under its own, and the notes between them, as they come and as a log is read again.
import { attachedOf } from "./places.js";
import { viaOf } from "./envelopes.js";
import { STEER_FROM } from "../labels.js";

/**
 * A tool-end event onto the stub its tool-start opened (or a fresh one when the start was never seen).
 * @param {Map<string, any>} tools @param {string[]} order @param {any} e
 * @returns {any} the stub
 */
/**
 * Which alignment made each call's record (and each sub-agent's), and how often its events moved it since: what a
 * row is kept by while the turn runs (render.js `keptCall`), in place of reading the whole record again at every
 * frame (the performance Hunter's find of 10-25). Kept beside the records, never in them.
 * @type {WeakMap<object, { a: number, rev: number }>}
 */
export const moved = new WeakMap();
let alignments = 0;
/** The alignment folding an event now: one at a time, as `add` runs. */
let aligning = 0;
/** @template {object} T @param {T} o @returns {T} */
const born = (o) => (moved.set(o, { a: aligning, rev: 0 }), o);
/**
 * The calls whose end an alignment folded (`endTool`), and the subs whose launch it folded (`subagent-start`): what an
 * ended turn leaves apart of its sub-agents' calls is told by them (`leaveCallsApart`). A call with no end ran on to its
 * run's end, which marked it where it stood; a sub whose launch its log lacks comes whole from a read of its run, which
 * has no launch to count its calls on. Kept beside the records, as `moved` is.
 * @type {WeakSet<object>}
 */
const endHeard = new WeakSet();
/** @type {WeakSet<object>} */
const launchHeard = new WeakSet();

/**
 * How long a sub-agent's call runs before its card's line names it (the owner's of 11-04: a reviewer's reads end in a
 * few milliseconds, and the line swapped "Read …" in and out of "33 tool uses" at every one, a frame or two each). A
 * call that ends sooner is never named; a longer one is, as long as it runs.
 */
export const CALL_NAMED_AFTER_MS = 1000;
/**
 * How long until a running call is named: 0 once it has run CALL_NAMED_AFTER_MS by its start's clock (`at`), and 0
 * where its start is not known — its age cannot be weighed, and it is named as it comes.
 * @param {{ at?: number } | null | undefined} call @param {number} [now]
 */
export const callNamedIn = (call, now = Date.now()) => (Number(call?.at) > 0 ? Math.max(0, CALL_NAMED_AFTER_MS - (now - Number(call?.at))) : 0);
/** @param {any} o */
const bump = (o) => {
  const m = o && moved.get(o);
  if (m) m.rev++;
};
/**
 * A call's record (or a sub-agent's) as its alignment counts its moves: `<alignment>:<moves>`, the same while nothing
 * its events said of it changed; null for one no alignment made (an archived turn's cards).
 * @param {any} o @returns {string | null}
 */
export const callRev = (o) => {
  const m = o && moved.get(o);
  return m ? `${m.a}:${m.rev}` : null;
};

function endTool(tools, order, e) {
  const t = tools.get(e.id) || born({ id: e.id, name: e.name, card: e.card || undefined });
  // A call the developer's stop cut is no failure (BUG-09): it ran, and its output so far is kept.
  t.state = e.refused ? "refused" : e.declined ? "declined" : e.vetoed ? "vetoed" : e.stopped ? "stopped" : e.ok === false ? "failed" : "done";
  t.ok = e.ok;
  t.ms = e.ms;
  t.chars = e.chars;
  t.requestId = e.requestId;
  // A refused, declined or vetoed call carries no preview; the absence is the truth, not an empty result.
  if (e.preview) t.preview = e.preview;
  if (e.exitCode != null) t.exitCode = e.exitCode;
  if (e.commandNote) t.commandNote = e.commandNote;
  // Sent to the background by the developer (HarnessV4_Four_Plan E21): the shell it runs on as.
  if (e.background) t.background = String(e.background);
  if (e.movedBy === "timeout") t.movedBy = "timeout";
  if (e.rule) t.rule = e.rule;
  if (e.hook) t.hook = e.hook;
  if (e.reason) t.reason = String(e.reason);
  if (e.notRun) t.notRun = true;
  if (e.file) t.file = String(e.file);
  // The pictures the call handed its model, as the run log kept them (HarnessV4_Tasks U9), and any it could not keep.
  if (Array.isArray(e.images) && e.images.length) t.images = e.images;
  if (e.imagesNotKept) t.imagesNotKept = e.imagesNotKept;
  if (e.lsp) t.lsp = e.lsp;
  endHeard.add(t);
  bump(t);
  if (!tools.has(e.id)) {
    tools.set(e.id, t);
    order.push(e.id);
  }
  return t;
}

/**
 * One of a sub-agent's own calls' events onto its record (`subagent-tool-start`, `-end`, `-errors`).
 * @param {{ tools: Map<string, any>, order: string[] }} s @param {any} e
 */
function subCall(s, e) {
  if (e.type === "subagent-tool-start") {
    if (s.tools.has(e.id)) return;
    // `at`, as a call of the turn's own: its card names it only once it has run a moment (CALL_NAMED_AFTER_MS).
    s.tools.set(e.id, born({ id: e.id, name: e.name, args: e.args, card: e.card || undefined, state: "running", ...(e.movable ? { movable: true } : {}), ...(Number(e.ts) > 0 ? { at: Number(e.ts) } : {}) }));
    s.order.push(e.id);
  } else if (e.type === "subagent-tool-end") endTool(s.tools, s.order, e);
  else if (e.type === "subagent-tool-errors") {
    const t = s.tools.get(e.id);
    if (t && e.lsp) {
      t.lsp = e.lsp;
      bump(t);
    }
  }
}

/**
 * An ended turn's alignment, made from its whole log, given the shape a read of its run gives it (services/runs.js
 * `calls: "apart"`, `ApartFacts`): its sub-agents' calls let go of, each row counting them still (`apart.calls`); its
 * thread reads them from its own run. A turn the page followed to its end kept every call of every sub-agent for as long
 * as the page kept its chat — they were 54 of one turn's 64 MB (the owner's of 11-17). Of each launching call, the calls
 * whose end was folded go; one with pictures stays (its turn's strip draws them), and so does one with no end, as its
 * run's end marked it. A sub whose launch the log lacks stays whole, as the read gives it.
 * @param {any} aligned @returns {number} how many subs it set apart
 */
export function leaveCallsApart(aligned) {
  let set = 0;
  for (const cell of aligned?.byRound?.values() || [])
    for (const t of cell.tools.values()) {
      const s = t.sub;
      if (!s || s.apart || !launchHeard.has(s)) continue;
      const stay = s.order.filter((/** @type {string} */ id) => {
        const c = s.tools.get(id);
        return !endHeard.has(c) || !!c.images || !!c.imagesNotKept;
      });
      if (stay.length === s.order.length) continue;
      s.apart = { calls: s.order.length };
      const stays = new Set(stay);
      for (const id of s.order) if (!stays.has(id)) s.tools.delete(id);
      s.order.length = 0;
      for (const id of stay) s.order.push(id);
      bump(s);
      set++;
    }
  return set;
}

/**
 * A background shell that ended unread, as its row says it (TL-D24): the shell, its command, its code, and that the
 * agent was told where the row stands.
 * @param {{ agentId: string, description?: string, code?: number | null }} r  `agentId` is the shell, `description` its command
 */
export function shellExitWords(r) {
  return `↳ Background shell ${r.agentId}${r.description ? ` (${r.description})` : ""} exited with code ${r.code ?? "?"} — the agent heard of it here`;
}

/**
 * Group one run's events by round for the transcript's card rows: the round's tool calls (start/end paired by id),
 * its asks, the latest plan and task graph, steering marks and snapshots. Round numbering is the loop's own (1-based); block n of
 * the reply is round n, so `cardsBeforeBlock` names where a round's card row belongs. A sub-agent's events land on
 * the stub of the `agent` call that launched it, as `sub`: its description, type, prompt — a team's worker's team and
 * role too (HarnessV3-Views V3) — its own calls (`tools` and `order`, the round's shape) and, once over, how it ended
 * with its report. The developer's own sub-agents sent off or
 * back while the turn ran are the round's `marks` (subagent-marks.js draws them). A message the sub-agent machinery
 * put into the conversation (a background sub-agent's report, the developer's launch announced) is the round's
 * `reports` — unless this run marked that sub-agent: then its dispatch says the main agent was told, and its arrival
 * where the main agent read the report, instead of a second row. A report the developer kept aside and sent on later
 * is a row of its own, where the main agent read it. The note the reply ends on is the newest `notice` (LD-D7).
 * `planned` is which of its two ways to plan the agent used last in this run — `plan` (the checklist) or `graph` (the
 * task graph, HarnessV3-TaskGraph) — the Plan view opens on it. A coding agent's questions (HarnessV3-ACP AC2-4) wait
 * on its run rather than pause it: `waiting` holds those not settled
 * yet, and the card that asked keeps the question's form, then its answer in words. The visuals the agent drew are
 * their round's `visuals`; one its model is still writing is in its round's `writing` until its call ends, the next
 * round starts or the run does (HarnessV4_Visuals_Plan VS-D11). `place` is where the agent works now, from the newest
 * `place` event: null while it has worked in the chat's folder alone (HarnessV4_Git_Plan §11). A change of the chat's
 * model or effort the turn took between two rounds is the earlier round's `switches` (the owner's of 12-05). A round
 * whose reply ended the agent's turn before Filament woke it within the turn is `woke`: when the reply ended and when it
 * went on.
 * `endedAt` is when the run ended, by its clock: null while it runs.
 * @param {any[]} events
 */
export function alignEvents(events) {
  const a = createAlignment();
  for (const e of events || []) a.add(e);
  return a.result();
}

/**
 * A run's log aligned onto what was aligned of it last (the performance Hunter's find of 10-25): a live turn aligned
 * its whole log again at every frame, so a frame's work grew with the turn. `cache` is the caller's, one per log it
 * follows: while it is handed the same array, grown, only the events since fold in; another array, one cut shorter or
 * whose newest folded event changed starts again from its head. The result is the one `alignEvents` gives the log.
 * Handed no log, it gives what it holds aligned and folds nothing: a log let go of (`letGoOfLog`) is read so.
 * @param {{ a?: ReturnType<typeof createAlignment>, list?: any[] | null, n?: number, last?: any, whole?: boolean }} cache @param {any[] | null} [events]
 */
export function alignOnto(cache, events) {
  if (!events && cache.a) return cache.a.result();
  const list = events || [];
  const n = cache.n || 0;
  if (!cache.a || cache.list !== list || n > list.length || (n > 0 && list[n - 1] !== cache.last)) Object.assign(cache, { a: createAlignment(), list, n: 0, last: null, whole: false });
  const a = /** @type {ReturnType<typeof createAlignment>} */ (cache.a);
  let at = cache.n || 0;
  while (at < list.length) a.add(list[at++]);
  cache.n = at;
  cache.last = at ? list[at - 1] : null;
  return a.result();
}

/**
 * A run's whole log, let go of once aligned (the owner's of 11-15, the page's process at 1.4 GB after three days: "have
 * some limit that is always available in memory"). A turn's cards are drawn from its log's alignment, which keeps of a
 * running command's output its last 4,000 characters; the log itself is up to 40 MB of JSON for one heavy turn, most of
 * it that output in pieces and its sub-agents' calls, and the page kept it for every ended turn it drew. Once `cache`
 * holds every event of `events` — the log of a run that is over, so nothing more comes — it keeps the alignment and no
 * reference to the events (`whole`): `alignOnto` handed no log reads it as it stands, and handed a log again, any array,
 * aligns that one from its head. A cache that holds less of `events` keeps it.
 * @param {{ a?: ReturnType<typeof createAlignment>, list?: any[] | null, n?: number, last?: any, whole?: boolean }} cache @param {any[]} events
 * @returns {boolean} whether the cache holds its log whole, let go of
 */
export function letGoOfLog(cache, events) {
  if (cache.a && cache.list === events && cache.n === events.length) Object.assign(cache, { list: null, last: null, whole: true });
  return cache.whole === true;
}

/**
 * An event a finished run took after its end, folded onto what was aligned of its log (`alignOnto`), which may be let go
 * of by then. → false where nothing was aligned yet: the log's own reading brings it.
 * @param {{ a?: ReturnType<typeof createAlignment> } | null | undefined} cache @param {any} event
 */
export function alignLate(cache, event) {
  if (!cache?.a) return false;
  cache.a.add(event);
  return true;
}

/** A woke turn-state's words before it said `woke`: a coding agent's next prompt, the loop's round for what woke it. */
const WOKE_STATES = new Set(["Filament's words to the agent", "sub-agent reports", "the developer's message", "errors the language server found late", "sealed envelopes", "the task's report", "turn-end hook"]);

/** The fold `alignEvents` runs, one event at a time (`add`), read as it stands at any point (`result`). */
function createAlignment() {
  const serial = ++alignments;
  /** @type {Map<number, any>} */
  const byRound = new Map();
  const roundOf = (e) => (Number.isInteger(e.round) ? e.round : 0);
  const cell = (r) => {
    if (!byRound.has(r)) byRound.set(r, { round: r, tools: new Map(), order: [], plan: null, graph: null, asks: [], steers: [], snapshots: [], hooks: [], reports: [], marks: [], compactions: [], rewrites: [], compacting: null, detaches: [], looks: [], vetoed: 0, learned: 0, visuals: [], writing: new Map(), artifacts: [], envelopes: [], opens: [], envelopeNotes: [], told: [], switches: [] });
    return byRound.get(r);
  };
  /** @type {Map<string, any>} */
  const steers = new Map();
  /** A sub-agent's words by its id, from the launches this run made. @type {Map<string, string>} */
  const launched = new Map();
  /** This run's newest mark of each developer's sub-agent sent off, and back, with the round it landed in. @type {Map<string, { mark: any, round: number }>} */
  const dispatched = new Map();
  /** @type {Map<string, { mark: any, round: number }>} */
  const arrived = new Map();
  /** The loop's newest turn-state (Step 4 D6): what the live turn is doing now. @type {{ to: string, why: string, retry?: any, queue?: any, tokens?: number } | null} */
  let turnState = null;
  /** When the turn reached its coding agent: the run's "sent" (proposal_ux §4.3, the live line). @type {number | null} */
  let sentAt = null;
  /** When the run ended, by its run-end's time. @type {number | null} */
  let endedAt = null;
  /** The note the reply ends on (LD-D7): said ahead of its words, so the copy never lands where the page draws its card.
   *  @type {{ kind: string, text: string, quoted?: boolean } | null} */
  let note = null;
  /** Which way to plan the run used last: the checklist or the task graph. @type {"plan" | "graph" | null} */
  let planned = null;
  /** The round whose plan card stands: the newest plan's. A run's plan is one card, its newest list. */
  let planIn = null;
  /** Where the agent works now, once it worked outside the chat's folder. @type {{ place: string, home: boolean } | null} */
  let place = null;
  /** The round running when an event lands: a steer carries no round, so where the loop read it is the round its
   *  results carried it in (BUG-13). */
  let curRound = 0;
  /** The newest round the turn waited in for what it was owed, and when it began to. @type {{ round: number, ts: number } | null} */
  let waitedIn = null;
  /** The round running woke the agent at `ts`: when its reply ended — its wait's start, if it waited — and when the
   *  work went on (wokeReplies). @param {number} ts */
  const woke = (ts) => {
    cell(curRound).woke = { ended: waitedIn?.round === curRound ? waitedIn.ts : ts, at: ts };
  };
  /** A coding agent's run (HarnessV3-ACP AC1-1): its `steer-read` says the agent took a note into its input, which its
   *  model reads at its next call — the next round's start. Taken earlier, a note read then: in the meantime the agent
   *  may be compacting its own context for minutes, and the note had read "steered" all that while (2026-10-09). */
  let agentRun = false;
  /** The agent a note is queued at, where the run says it queues them (`steer: "queued"`, HarnessV3-FailurePoints
   *  §7.2): the note waits in the agent's own queue, goes in at its next step, or runs next. @type {string | null} */
  let queuedAt = null;
  /** The agent whose next tool answer from Filament a note rides, where the run says its way in takes none of the
   *  person's words while it works but that (`steer: "tail"`). @type {string | null} */
  let tailAt = null;
  /** The run's coding agent by its name, as its run says it: whose commands a `/word` note waits on. */
  let agentName = "";
  /** What the developer types waits for the run to take it — the loop's next step, or a coding agent's next tool call
   *  where its run holds notes (`holds`, HarnessV4_Tasks C34) — and they may take it back until then. */
  let takesBack = false;
  /** A coding agent's run holds what the developer types in Filament until the agent's next tool call (C34). */
  let holds = false;
  /** The messages the developer took back: never sent. @type {Set<string>} */
  const dropped = new Set();
  /** @type {any[]} */
  let taken = [];
  /** The cell whose compaction is under way (`compacting`): its live row stands until the mark, or the next round. */
  let compactingIn = null;
  /** What the agent told the person beside its answer (HarnessV4_Tasks C21), in the order said: each its own line.
   *  @type {{ severity: string, title: string, description?: string, subagent?: boolean, over?: boolean, connector?: { server: string, plugin?: string } }[]} */
  const notices = [];
  /** A coding agent's questions by their id, as asked; the ids of those settled. @type {Map<string, any>} */
  const asked = new Map();
  /** @type {Set<string>} */
  const settled = new Set();
  /** The envelopes this run sealed, by number: each one's card, which its opening in the same run marks (EN5). @type {Map<number, any>} */
  const sealedHere = new Map();
  /** The envelopes this run opened, by number: where and how — a card of an earlier turn reads it (EN5). @type {Map<number, { round: number, by: "tool" | "wait" | "wake" }>} */
  const opened = new Map();
  /** The sub-agent behind an `agent` call's stub, opened on first sight. @param {any} c @param {any} parent */
  const subOf = (c, parent) => {
    const t = c.tools.get(parent);
    if (!t) return null;
    return (t.sub ||= born({ tools: new Map(), order: [], state: "running" }));
  };
  /** The rounds the last result made only to hold a message where it stands: made again by the next. @type {Set<number>} */
  let steerMade = new Set();
  /** @param {any} e */
  const add = (e) => {
    aligning = serial;
    const r0 = roundOf(e);
    steerMade.delete(r0);
    const c = cell(r0);
    // An event of a sub-agent's own moves its card (render.js `keptCall`).
    if (typeof e.type === "string" && e.type.startsWith("subagent-") && e.parent != null) bump(c.tools.get(e.parent)?.sub);
    switch (e.type) {
      case "run-start":
        agentRun = e.kind === "coding-agent";
        agentName = agentRun && e.meta?.agent ? String(e.meta.agent) : "";
        queuedAt = agentRun && e.meta?.steer === "queued" ? agentName || "the agent" : null;
        tailAt = agentRun && e.meta?.steer === "tail" ? agentName || "the agent" : null;
        holds = agentRun && e.meta?.holds === true;
        takesBack = !agentRun || holds;
        break;
      // The run is over. Both loops end each call they began before they end their run, so one still running here is
      // one a restart or a crash cut (the next start writes that run's end: app/sessions/cut-turns.js): it reads cut
      // off, never running (HarnessV4_Tasks U1). A paused run's open call is the one that asks, and stays. A
      // sub-agent of Filament's own (`agentId`) may work on past its turn — a background launch — and its events ride
      // the run no longer: it is `left`, its end the session's list's (lib/subagents.js `endFromList`), and the call
      // it was making is not followed here. A coding agent's sub-agent has no life past its run.
      case "run-end":
        endedAt = Number(e.ts) > 0 ? Number(e.ts) : null;
        for (const id of e.summary?.notesRide || []) if (steers.has(id)) Object.assign(steers.get(id), { unread: true, rides: true });
        for (const cl of byRound.values()) cl.writing.clear();
        for (const cl of byRound.values())
          for (const t of cl.tools.values()) {
            bump(t);
            bump(t.sub);
            for (const inner of t.sub?.tools.values() || []) bump(inner);
            const s = t.sub?.state === "running" ? t.sub : null;
            if (s?.agentId) s.left = true;
            if (e.status === "paused") continue;
            const background = !!s?.agentId && t.state !== "running";
            if (t.state === "running") t.state = "cut";
            for (const inner of t.sub?.tools.values() || []) if (inner.state === "running") inner.state = background ? "unfollowed" : "cut";
            if (s && !s.agentId) Object.assign(s, { state: "stopped", status: "cut" });
          }
        break;
      case "round-start":
        // Where this round's own output begins among the reply's blocks (the loop's placement anchor): the round's
        // cards land between its blocks and the next round's. A round whose start the log no longer holds has none —
        // the callers fall back to the block-counting rule.
        if (Number.isInteger(e.blocksBefore)) c.blocksBefore = e.blocksBefore;
        curRound = roundOf(e);
        // Every call the rounds before wrote has run or been refused by now: none of them is still being written.
        for (const cl of byRound.values()) if (cl !== c) cl.writing.clear();
        if (compactingIn) compactingIn.compacting = null;
        compactingIn = null;
        for (const s of taken) s.read = true;
        taken = [];
        break;
      case "tool-start":
        // `at`: when it started, by the run's clock — a running command's row counts the seconds and offers Run in
        // background once it has run a while (tools/render.js OFFER_AFTER_MS).
        c.tools.set(e.id, born({ id: e.id, name: e.name, args: e.args, card: e.card || undefined, state: "running", ...(e.movable ? { movable: true } : {}), ...(Number(e.ts) > 0 ? { at: Number(e.ts) } : {}) }));
        c.order.push(e.id);
        break;
      case "tool-output": {
        // The live tail of a running command: appended, capped — the finished card shows the result's head.
        const t = c.tools.get(e.id);
        if (t) t.live = ((t.live || "") + String(e.text || "")).slice(-4000);
        bump(t);
        break;
      }
      case "tool-end":
        endTool(c.tools, c.order, e);
        if (e.learned) c.learned++;
        // A visual's call that ended without its visual was refused (VC-50): its "Drawing…" goes; its row says why.
        c.writing.delete(String(e.id));
        break;
      // The errors the language server found in the file a write or an edit left, after its result was written.
      case "tool-errors": {
        const t = c.tools.get(e.id);
        if (t && e.lsp) {
          t.lsp = e.lsp;
          bump(t);
        }
        break;
      }
      // A version of a page the agent published (HarnessV4_Artifacts_Plan E18, AF-D34): its card stands where its
      // round's calls are, as a visual's does, one for each call that published; its mark and type, where its run says
      // them, name it in the turn's Made chip.
      case "artifact":
        if (!c.artifacts.some((/** @type {any} */ x) => x.id === String(e.id))) c.artifacts.push({ id: String(e.id || ""), name: String(e.name || ""), v: Number(e.v) || 0, title: String(e.title || ""), ...(e.icon ? { icon: String(e.icon) } : {}), ...(e.kind ? { type: String(e.kind) } : {}) });
        break;
      // A routine or a watcher the agent proposed or changed (the owner's of 11-12): kept on its call, whose row draws the
      // card that switches it on; the first said for each call.
      case "routine": {
        const made = { project: String(e.project || ""), routine: String(e.routine || ""), watcher: e.watcher === true, change: e.change === true, at: Number(e.at) || 0 };
        const t = e.id != null ? c.tools.get(String(e.id)) : null;
        if (t && !t.routine) {
          t.routine = made;
          bump(t);
        }
        break;
      }
      // A visual the agent drew (HarnessV4_Visuals_Plan E16): kept on its `turn` under its call's id — or on the session,
      // for a helper no turn launched (VS-D48) — and drawn where its round's calls are, in the order drawn (VC-48). While
      // the model writes the call, what it has written so far (VS-D11).
      case "visual":
        c.writing.delete(String(e.id));
        if (!c.visuals.some((/** @type {any} */ v) => v.id === String(e.id))) c.visuals.push({ id: String(e.id || ""), title: String(e.title || ""), bytes: Number(e.bytes) || 0, ...(Number.isInteger(e.turn) ? { turn: e.turn } : e.session === true ? { session: true } : {}) });
        break;
      case "visual-writing":
        if (e.gone) c.writing.delete(String(e.id));
        else if (!c.visuals.some((/** @type {any} */ v) => v.id === String(e.id))) c.writing.set(String(e.id), { id: String(e.id || ""), title: String(e.title || ""), loading: Array.isArray(e.loading) ? e.loading.map(String) : [], chars: Number(e.chars) || 0 });
        break;
      case "subagent-start": {
        const s = subOf(c, e.parent);
        if (s) Object.assign(s, { agentId: e.agentId, description: e.description, agent: e.agent, model: e.model, prompt: e.prompt, background: !!e.background, followUp: !!e.followUp, ...(Number.isInteger(e.exchange) ? { exchange: e.exchange } : {}), ...(e.role ? { team: e.team, role: e.role, ...(e.seat ? { seat: String(e.seat) } : {}) } : {}), ...(e.card ? { card: { tag: String(e.card.tag || ""), name: String(e.card.name || "") } } : {}), ...(e.asked ? { asked: true } : {}), ...(e.handed ? { handed: String(e.handed) } : {}), ...(e.attached ? { attached: attachedOf(e.attached) } : {}) });
        // An ended turn's read left some of its calls out (services/runs.js `calls: "apart"`): how many its row counts.
        if (s && Number.isInteger(e.callsApart) && !s.apart) s.apart = { calls: e.callsApart };
        if (s) launchHeard.add(s);
        if (e.agentId) launched.set(e.agentId, String(e.description || ""));
        break;
      }
      case "subagent-tool-start":
      case "subagent-tool-end":
      case "subagent-tool-errors": {
        const s = subOf(c, e.parent);
        if (s) subCall(s, e);
        break;
      }
      // Its own run, named once it exists (HarnessV4_Tasks U1): where its end is read when no one else can say.
      case "subagent-run": {
        const s = subOf(c, e.parent);
        if (s && e.run) s.run = String(e.run);
        break;
      }
      // A coding agent's sub-agent's own plan, whole (HarnessV3-ACP AC3-4): its card's checklist.
      case "subagent-plan": {
        const s = subOf(c, e.parent);
        if (s) s.plan = Array.isArray(e.items) ? e.items : [];
        break;
      }
      // A worker waits for the developer's answer (HarnessV3-AtHome P2) — in an older Filament's records, a team's worker
      // asked its lead (`to`, HarnessV3-TaskGraph-v2 TG2-D49), or sent it its plan (`plan`, TG2-D50): its row says so
      // until it is settled.
      case "subagent-ask": {
        const s = subOf(c, e.parent);
        if (s) s.asking = { tool: e.tool, args: e.args, ...(e.to === "lead" ? { to: "lead", ...(e.plan ? { plan: true } : {}) } : {}) };
        break;
      }
      case "subagent-ask-end": {
        const s = subOf(c, e.parent);
        if (s) s.asking = null;
        break;
      }
      // In an older Filament's records, before read-along went with Teams: a look at the lead's workers
      // (HarnessV3-TaskGraph-v2 TG2-D22), or at the agent's graph's sub-agents (V2-0c) — whom it showed, their rounds and
      // signs, and its size; a row in the round that read it.
      case "look":
        c.looks.push({ workers: (Array.isArray(e.workers) ? e.workers : []).map((/** @type {any} */ w) => ({ id: String(w?.id || ""), fromRound: Number(w?.fromRound) || 0, toRound: Number(w?.toRound) || 0, signs: Array.isArray(w?.signs) ? w.signs.map(String) : [] })), tokens: Number(e.tokens) || 0 });
        break;
      case "subagent-end": {
        const s = subOf(c, e.parent);
        // A sub-agent the stop ended is stopped, not failed — its card agrees with the parent call's soft "Stopped"
        // (the UI/UX review, 2026-09-30: it read a red "Failed" beside it).
        if (s) Object.assign(s, { state: e.ok ? "done" : e.status === "stopped" ? "stopped" : "failed", status: e.status, ms: e.ms, rounds: e.rounds, tokens: (Number(e.tokensIn) || 0) + (Number(e.tokensOut) || 0), report: e.report, error: e.error, failure: e.failure || null, usd: Number(e.spentUsd) || 0, ...(e.reportCut ? { reportCut: true } : {}), ...(e.model ? { model: e.model } : {}) });
        break;
      }
      case "subagent-dispatch":
      case "subagent-arrival": {
        const id = String(e.agentId || "");
        const { type, round, ...fields } = e;
        const mark = { ...fields, event: type === "subagent-dispatch" ? "dispatch" : "arrival", agentId: id, exchange: Number(e.exchange) || 0, description: String(e.description || "") };
        c.marks.push(mark);
        (type === "subagent-dispatch" ? dispatched : arrived).set(id, { mark, round: roundOf(e) });
        if (mark.description) launched.set(id, mark.description);
        break;
      }
      // The developer detached a sub-agent the main agent waited on: a row of its own at the round it happened, saying
      // where the report goes (it used to leave only a toast — the UI/UX review, 2026-09-30).
      case "subagent-detached": {
        const id = String(e.agentId || "");
        c.detaches.push({ agentId: id, report: e.report !== false, description: launched.get(id) || "" });
        break;
      }
      case "subagent-report": {
        const id = String(e.agentId || "");
        // The task graph's words (HarnessV3-TaskGraph G2-11): a task's end — how it stands now — or the tasks Filament
        // started, a row each.
        if (e.kind === "task") {
          c.reports.push({ agentId: id, kind: "task", description: String(e.description || ""), ...(e.task ? { task: String(e.task), state: String(e.state || "") } : {}) });
          break;
        }
        // The developer overruled a saved agent's answer (HarnessV4_Tasks E15 step 3): the agent read whose, here.
        if (e.kind === "overrule") {
          c.reports.push({ agentId: id, kind: "overrule", description: String(e.description || "") });
          break;
        }
        // The developer applied a sub-agent's changes (step 5, BW-8): the agent read here which files changed under it.
        // Or the lead read what came of Filament's check of the folder after its apply (HarnessV3-TaskGraph-v2 TG2-D55),
        // or what you told one of its workers past it (HarnessV4_Tasks decision 10).
        // Or a team's result beside the chat, or a flow's end, handed in as a sub-agent's report goes
        // (HarnessV4_Envelopes_Plan EN4): no agent of yours, so no arrival mark to tick.
        // A result opened from its envelope (EN5) draws no row of its own: its envelope's card says it opened, or the
        // row of the opening does, where its envelope was sealed in an earlier turn.
        const fromEnvelope = Number(e.envelope) > 0;
        if (e.kind === "applied" || e.kind === "check" || e.kind === "told" || e.kind === "result") {
          if (!fromEnvelope) c.reports.push({ agentId: id, kind: e.kind, description: String(e.description || "") });
          break;
        }
        const kind = e.kind === "notice" ? "notice" : "report";
        const marked = (kind === "notice" ? dispatched : arrived).get(id);
        if (marked && kind === "notice" && !marked.mark.told) {
          marked.mark.told = true;
          break;
        }
        if (marked && kind === "report" && !e.sent && marked.mark.delivery !== "held" && marked.mark.read == null) {
          marked.mark.read = marked.round === roundOf(e) ? "here" : roundOf(e) + 1;
          break;
        }
        if (!fromEnvelope) c.reports.push({ agentId: id, kind, description: String(e.description || "") || launched.get(id) || "", ...(e.sent ? { sent: true } : {}) });
        break;
      }
      // Another agent's result, sealed while the agent worked (HarnessV4_Envelopes_Plan EN5): a card at the step it
      // landed — who sent it, its subject — which its opening marks: in this run, at the step it opened and how; one
      // sealed in an earlier turn is said where it opened.
      case "envelope-sealed": {
        const n = Number(e.envelope) || 0;
        const card = { n, agentId: String(e.agentId || ""), description: String(e.description || ""), sender: String(e.sender || ""), subject: String(e.subject || ""), ...viaOf(e), opened: /** @type {{ round: number, by: "tool" | "wait" | "wake" } | null} */ (null) };
        c.envelopes.push(card);
        if (n) sealedHere.set(n, card);
        break;
      }
      case "envelope-opened": {
        const n = Number(e.envelope) || 0;
        const at = { round: roundOf(e), by: /** @type {"tool" | "wait" | "wake"} */ (e.by === "wake" ? "wake" : e.by === "tool" ? "tool" : "wait") };
        if (n) opened.set(n, at);
        const card = sealedHere.get(n);
        if (card) card.opened = at;
        else c.opens.push({ n, agentId: String(e.agentId || ""), description: String(e.description || ""), sender: String(e.sender || ""), ...viaOf(e), by: at.by });
        break;
      }
      // Filament's word on the envelopes still sealed: once, as the turn would end (EN-D5), and the list said again with
      // the developer's message or after a coding agent compacted (EN-D6).
      case "envelope-reminder":
      case "envelope-list": {
        const list = (Array.isArray(e.envelopes) ? e.envelopes : []).map(Number).filter((x) => x > 0);
        if (list.length) c.envelopeNotes.push(e.type === "envelope-reminder" ? { kind: "reminder", envelopes: list } : { kind: "list", at: e.at === "compaction" ? "compaction" : "start", envelopes: list });
        break;
      }
      // Background shells that ended unread: the agent heard of them after this round (TL-D24), drawn among its reports.
      case "shell-exit":
        for (const s of Array.isArray(e.shells) ? e.shells : []) c.reports.push({ kind: "shell", agentId: String(s?.id || ""), description: String(s?.command || ""), code: s?.code ?? null });
        break;
      // A folder's instruction files told as the agent first worked there: a quiet line each, opening to the text.
      case "instructions-told":
        for (const f of Array.isArray(e.files) ? e.files : []) c.told.push({ file: String(f?.file || ""), as: String(f?.as || ""), how: String(f?.how || "read"), text: String(f?.text || "") });
        break;
      // A change of the chat's model or effort the turn took between two rounds (the owner's of 12-05): said by the
      // round it reaches, a line after the round before it, whose work went to what the turn ran on until then. One taken
      // before the turn's first call has no round before it: the turn ran on it whole, as its footer says.
      case "switched": {
        const before = r0 - 1;
        if (before >= 1) cell(before).switches.push({ changed: Array.isArray(e.changed) ? e.changed.map(String) : [], model: String(e.model || ""), words: String(e.words || "") });
        break;
      }
      case "plan":
        // One card for the run's plan, at its newest list: a round whose plan a later one replaced draws none, and its
        // plan call's row stays out too (`planLater`, render.js `roundRows`) — the card says it.
        if (planIn && planIn !== c) Object.assign(planIn, { plan: null, planLater: true });
        c.plan = e.items || [];
        planIn = c;
        planned = "plan";
        break;
      case "graph":
        c.graph = e.graph || null;
        planned = "graph";
        break;
      case "ask": {
        if (!e.form && !e.waits) {
          c.asks.push(e);
          break;
        }
        asked.set(String(e.id), e);
        const t = c.tools.get(e.call || `ask:${e.id}`);
        // The newest on the card itself, and each a call asked in its order (`asked`): an MCP server may ask a question
        // and then that the chat's model write, in one call.
        if (t) {
          t.form = e.form;
          if (!(t.asked ||= []).some((/** @type {any} */ x) => x.id === String(e.id))) t.asked.push({ id: String(e.id), form: e.form, answer: "" });
        }
        bump(t);
        break;
      }
      case "ask-end": {
        settled.add(String(e.id));
        const t = c.tools.get(e.call || `ask:${e.id}`);
        if (t) {
          t.answer = (Array.isArray(e.words) ? e.words : []).join("\n");
          const x = t.asked?.find((/** @type {any} */ a) => a.id === String(e.id));
          if (x) x.answer = t.answer;
        }
        bump(t);
        break;
      }
      // The round said words, or thought (the run's copy of each): an archive that keeps a reply's words without its
      // thinking (a coding agent's, app/agent-run.js) holds a block for each round that said words (roundCardAnchor).
      case "round-text":
        c.said = true;
        break;
      case "round-thinking":
        c.thought = true;
        break;
      case "snapshot":
        c.snapshots.push(e);
        break;
      case "place":
        if (e.place) place = { place: String(e.place), home: e.home === true };
        break;
      case "hook":
        c.hooks.push(e);
        break;
      case "vetoed":
        c.vetoed = e.tasks || 0;
        break;
      case "turn-state": {
        turnState = { to: String(e.to || ""), why: String(e.why || ""), ...(e.retry ? { retry: e.retry } : {}), ...(e.queue ? { queue: e.queue } : {}), ...(Number(e.tokens) > 0 ? { tokens: Number(e.tokens) } : {}) };
        if (e.to === "sent" && sentAt == null && Number(e.ts) > 0) sentAt = Number(e.ts);
        const ts = Number(e.ts) || 0;
        // The round's first wait that is no model call's: its reply had ended, and the turn waited for what was owed.
        if (e.to === "waiting" && !e.retry && !e.queue && waitedIn?.round !== curRound) waitedIn = { round: curRound, ts };
        // Its turn had ended on the round's reply, and Filament woke it within the turn (`woke`, or a run from before it
        // said so, in its words).
        if (e.woke || (WOKE_STATES.has(String(e.why)) && (e.to === "planning" || e.to === "acting"))) woke(ts);
        break;
      }
      case "notice":
        note = { kind: String(e.kind || ""), text: String(e.text || ""), ...(e.quoted ? { quoted: true } : {}) };
        break;
      case "agent-notice":
        if (e.title) notices.push({ severity: String(e.severity || "info"), title: String(e.title), ...(e.description ? { description: String(e.description) } : {}), ...(e.connector?.server ? { connector: e.connector } : {}), ...(e.subagent ? { subagent: true } : {}) });
        break;
      // A connector a line said was down answers again, said after the turn's end mostly (app/connector-lines.js).
      case "agent-notice-over":
        for (const [i, n] of notices.entries()) if (n.connector?.server === e.server) notices[i] = { severity: "info", title: String(e.title), over: true };
        break;
      // The run's agent failed before its answer began, and the route's next agent takes the turn on: the next run-start
      // names it.
      case "handed-on":
        notices.push({ severity: "warning", title: `${String(e.agent || e.upstream || "The agent")} failed before its answer${e.error ? `: ${String(e.error)}` : ""}. The route's next agent takes the turn.` });
        break;
      case "steer": {
        // Its pictures by name, and those kept beside the run's log by their ref, one place per picture (V4-D303).
        // Whose answers a note overrules (HarnessV4_Tasks E15 step 3), by name: its bubble's mark.
        const pics = Array.isArray(e.images) ? e.images : [];
        const kept = pics.some((/** @type {any} */ p) => typeof p?.ref === "string");
        // What the developer typed (no one else's: `from`) can be taken back while it waits; a coding agent's run
        // holds it for its agent's next tool call, unless it interrupts (C34).
        const typed = !STEER_FROM.has(String(e.from)) && (e.kind === "note" || e.kind === "veto");
        const back = { ...(takesBack && typed ? { canTakeBack: true } : {}), ...(holds && typed && !e.interrupt ? { holds: true, agent: agentName } : {}) };
        steers.set(e.id, { ...back, ...(e.destination ? { destination: e.destination } : {}), id: e.id, kind: e.kind, text: e.text, at: e.at, read: false, unread: false, round: roundOf(e), ...(STEER_FROM.has(String(e.from)) ? { from: String(e.from), ...(typeof e.title === "string" && e.title ? { title: e.title } : {}) } : {}), ...(queuedAt && e.kind === "note" ? { queuedAt } : {}), ...(tailAt && e.kind === "note" ? { tailAt } : {}), ...(e.interrupt ? { interrupt: true } : {}), ...(e.aside ? { aside: "weighing" } : {}), ...(Array.isArray(e.overrules) && e.overrules.length ? { overrules: e.overrules.map((/** @type {any} */ o) => ({ name: String(o?.name || "") })) } : {}), ...(pics.length ? { files: pics.map((/** @type {any} */ p) => String(p?.name || "picture")) } : {}), ...(kept ? { shots: pics.map((/** @type {any} */ p) => (typeof p?.ref === "string" ? { ref: p.ref } : null)) } : {}) });
        break;
      }
      // The loop folded this turn's older rounds (the line, or the developer's Compact), or a coding agent compacted
      // its own context (HarnessV3-ACP AC2-1): the event carries the round that had just finished, so its row stands
      // after that round's work and before the next round's words — an agent's before its first model call, round 0,
      // ahead of all of them. It used to leave no trace in the transcript (the UI/UX review, 2026-09-30).
      case "compacting":
        // A summary's progress (`chars`) says it again: the row keeps when it began.
        c.compacting = compactingIn === c && c.compacting && Number(c.compacting.ts) > 0 ? { ...e, ts: c.compacting.ts } : e;
        compactingIn = c;
        break;
      case "thinking-refusal":
      case "prompt-rewrite":
        c.rewrites.push(e);
        break;
      case "compaction":
        // When it began, where its start was said: the line stands from then (partSpans).
        c.compactions.push(Number(compactingIn?.compacting?.ts) > 0 ? { ...e, began: Number(compactingIn.compacting.ts) } : e);
        if (compactingIn) compactingIn.compacting = null;
        compactingIn = null;
        break;
      case "steer-target":
        for (const id of e.ids || []) {
          const s = steers.get(id);
          if (!s || s.sent || s.read || s.delivery) continue;
          if (e.blocked) s.destination = { ...s.destination, blocked: true };
          else s.destination = e.destination || null;
        }
        break;
      case "steer-return":
        for (const id of e.ids || []) {
          const s = steers.get(id);
          if (!s || s.read) continue;
          s.unread = true;
          s.delivery = e.uncertain ? "uncertain" : "returned";
        }
        break;
      case "steer-read":
        // A note queued at a coding agent that ran as its next prompt, its turn having ended first: it woke the agent.
        if (agentRun && e.after) woke(Number(e.ts) || 0);
        for (const id of e.ids || []) {
          const s = steers.get(id);
          if (!s) continue;
          s.readRound = curRound;
          // When the agent had it: a settled turn's work folds apart there (partSpans).
          if (Number(e.ts) > 0) s.readAt = Number(e.ts);
          if (e.after) s.after = true;
          // The switch acknowledges the new prompt itself. Ordinary agent queues report intake first.
          if (agentRun && s.kind === "note" && !s.destination) {
            s.taken = true;
            taken.push(s);
          } else s.read = true;
        }
        break;
      case "steer-unread":
        for (const id of e.ids || []) if (steers.has(id)) steers.get(id).unread = true;
        break;
      // Handed to its agent, changed, or taken back while it waited (HarnessV4_Tasks C34): one taken back was never
      // sent, and leaves the chat.
      case "steer-sent":
        for (const id of e.ids || []) {
          const s = steers.get(id);
          if (!s) continue;
          s.sent = true;
        }
        break;
      case "steer-edit": {
        const s = steers.get(e.id);
        if (!s) break;
        s.text = String(e.text || "");
        // New words that are no longer weighed — the fork had passed the note on — wait as any note; one still held is
        // weighed again, which its next steer-aside says.
        if (s.aside === "correction" || s.aside === "straight") delete s.aside;
        break;
      }
      case "steer-drop":
        for (const id of e.ids || []) {
          steers.delete(id);
          dropped.add(String(id));
        }
        break;
      // The pictures these messages carried did not reach the model: its provider refused them, in these words.
      case "steer-pictures":
        for (const id of e.ids || []) if (steers.has(id)) steers.get(id).refused = String(e.refused || "refused");
        break;
      // How the fork that weighs a note aside goes (the owner's forked steer of 11-04): at work on it; a correction, which
      // waits for the loop as any note; straight in, unweighed; or answered for the person, or planned as tasks for the
      // agent — off the queue, drawn in the cell of the round it settled in, as a note the loop read is in its own.
      case "steer-aside": {
        const s = steers.get(e.id);
        if (!s) break;
        const as = String(e.as || "");
        s.aside = as;
        if (e.agent) s.fork = String(e.agent);
        if (as === "straight" && e.why) s.why = String(e.why);
        if (as === "question" || as === "work") {
          s.read = true;
          s.readRound = curRound;
          if (Number(e.ts) > 0) s.readAt = Number(e.ts);
          if (e.answer) s.answer = String(e.answer);
          if (e.letter) s.letter = true;
          const tasks = Array.isArray(e.tasks) ? e.tasks : [];
          if (tasks.length) s.tasks = tasks.map((/** @type {any} */ t) => `${String(t?.id || "")}${t?.name ? ` (${String(t.name)})` : ""}`).join(", ");
        }
        break;
      }
      // How a coding agent's run weighed a `/word` note (HarnessV4_Tasks U1): the agent's own command, which waits for
      // the turn's end; one that may be, which waits for the agent to say its commands; or, after that wait, words.
      case "steer-weighed":
        for (const id of e.ids || []) {
          const s = steers.get(id);
          if (!s) continue;
          s.waits = e.as === "command" ? "command" : e.as === "unsure" ? "commands" : null;
          if (e.word) s.word = String(e.word);
          s.agent = agentName;
        }
        break;
    }
  };
  const result = () => {
    // A message the loop read joins the round whose results carried it, drawn in the flow between that round's work
    // and the next round's words; one still waiting stays with its own round (0), for the box at the bottom
    // (boxSteers). Placed again at each result: a message moves as it is read.
    for (const r of steerMade) byRound.delete(r);
    steerMade = new Set();
    for (const cl of byRound.values()) cl.steers = [];
    for (const s of steers.values()) {
      const r = s.read && Number.isInteger(s.readRound) ? s.readRound : s.round;
      if (!byRound.has(r)) steerMade.add(r);
      cell(r).steers.push(s);
    }
    let maxRound = 0;
    for (const r of byRound.keys()) maxRound = Math.max(maxRound, r);
    const waiting = [...asked.values()].filter((a) => a.waits && !settled.has(String(a.id)));
    return { byRound, maxRound, steers, dropped, turnState, sentAt, endedAt, note, planned, waiting, place, notices, opened };
  };
  return { add, result };
}
