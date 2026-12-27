// @ts-check
// The turns a restart cut off, kept (HarnessV4_Tasks A2). A turn's work reaches the archive at its end. One whose
// process died has no end: only its message stood in the archive, so the model's history, a compaction's summary, what
// memory learns and a fresh agent session's seed never saw what it did — and what its coding agent's context holds was
// read off the turn before it. Its run log has all of that. At start, as memory opens and before any request reads a
// session, each turn's run the last process left open gives its turn the work it logged (core/run-work.js) and a `cut`
// mark, then has its end written, so a later start finds nothing to do. Where its coding agent compacted its own
// context in it, the copy follows that as at any end of the turn (sessions/agent-copy.js `followOwnCompaction`).
import { rulesKept, rulesThrough } from "../../core/kept-rules.js";
import { newestCompaction, ownSummariesIn, workOfRun } from "../../core/run-work.js";
import { byOfTurn } from "../../core/turn-by.js";
import { typedByDeveloper } from "../../services/runs.js";
import { tellLater } from "../../adapters/tools/hands.js";
import { followOwnCompaction } from "./agent-copy.js";
import { compactionsInForce } from "./compaction.js";
import { rulesBlock } from "./reattach.js";

/** How a run the last process left open ends: a turn's here, a sub-agent's in server.js. */
export const LEFT_OPEN = "Filament stopped before it finished (found open at the next start)";

/** The kinds of run a session's turn makes: Filament's loop's, a coding agent's. */
export const TURN_RUNS = Object.freeze(["agent-turn", "coding-agent"]);
/** The run log hands out a run's events this many at a time. */
const PAGE = 50_000;

/**
 * Every event of a run, oldest first, or those of `types` alone.
 * @param {import("../../services/runs.js").RunLog} runs @param {string} id @param {string[] | null} [types]
 */
export function eventsOf(runs, id, types = null) {
  /** @type {any[]} */
  const all = [];
  for (let since = 0; ; ) {
    const page = runs.events(id, { since, limit: PAGE, types })?.events || [];
    all.push(...page);
    if (page.length < PAGE) return all;
    since = page[page.length - 1].n;
  }
}

/** A resume that ran longer before it was cut got on with its work: what it does is not what stops the machine. */
const DIED_SOON_MS = 30 * 60_000;

/**
 * What a turn's `meta.cut` says (the archive keeps it; `app/sessions/shapes.js` and `agent-line.js` read it).
 * @typedef {object} CutMark
 * @property {string} run  the run whose log the work came from: the newest, where a retried turn was cut again
 * @property {number} at  that run's newest event: when the turn was last alive
 * @property {number} rounds  the rounds its log shows
 * @property {number} tools  its calls
 * @property {number} logged  the messages of the turn's work rebuilt from run logs; where any, the turn never rides raw
 * @property {{ upstream: string | null, tokens: number, window: number | null, exact: boolean }} [held]  a coding
 *   agent's newest count of what its context held, and whose agent it was; an earlier cut's where this run said none
 * @property {number} [died]  how many resumes in a row were cut soon after they went on, this one the last
 */

/**
 * Give each turn a restart cut off the work its run log holds, and write the end of every turn's run left open.
 *
 * A turn is one of them when the archive has it under the run's session (`meta.chain`) and request, the harness ran it
 * (an outside client's conversation is the client's own), a request still ran it when the process died (its
 * `running` mark, which makes it cut off: `cutOffBefore`), and it has no reply and no failure. Its rebuilt work
 * follows whatever the archive already holds of it: an earlier leg's, or an earlier cut's where the turn was retried
 * and cut again. A turn the archive could not be written for keeps its run open: the next start tries again, and a
 * message it had already written is not written twice (`addWork`).
 * @param {{ runs: import("../../services/runs.js").RunLog, archive: any, log?: (level: string, msg: string) => void, onKept?: ((k: KeptTurn) => void) | null, stop?: () => boolean, diedAt?: number | null, endsLater?: (() => Promise<boolean>)[] | null, redactOf?: ((chainId: string) => ((text: string) => string) | null) | null }} deps
 *   `archive`: null where there is none — the runs are still ended. `onKept` hears each turn given its work: the turns
 *   Filament may go on with once memory has opened (resume-cut.js, HarnessV3-TaskGraph-v2 TG2-D83). `stop`: asked
 *   before each turn, true once no turn may be kept any more (the server's stop closing memory): the turns not kept
 *   stay open on disk, for the next start. `diedAt`: when the machine that ran them died, where the data folder moves
 *   between machines: there, how often a turn dies soon after it went on is counted (resume-cut.js `mostDeaths`).
 *   `endsLater`: takes what writes each run's end, for the caller to do once what the turns go on with is kept: a machine
 *   that dies before that finds the runs open again. `redactOf`: a chat's own redaction, for what comes back after a summary
 * @returns {Promise<{ kept: number, closed: number }>}  the turns given their work; the runs whose end was written
 */
export async function keepCutTurns({ runs, archive, log = () => {}, onKept = null, stop = () => false, diedAt = null, endsLater = null, redactOf = null }) {
  let kept = 0;
  let closed = 0;
  for (const kind of TURN_RUNS)
    for (const o of await runs.openOnDisk(kind)) {
      if (stop()) return { kept, closed };
      /** @type {string[] | undefined} */
      let rides;
      try {
        const k = archive ? keep(runs, archive, o, diedAt, redactOf) : null;
        if (k) {
          kept++;
          rides = k.unread?.map((n) => n.id);
          onKept?.({ ...k, kind });
        }
      } catch (e) {
        log("warn", `sessions: the work of the turn a restart cut off (run ${o.id}) could not be kept: ${/** @type {any} */ (e)?.message || e}`);
        continue;
      }
      const end = () => runs.closeOnDisk(o.id, { status: "aborted", summary: { error: LEFT_OPEN, ...(rides?.length ? { notesRide: rides } : {}) } });
      if (endsLater) endsLater.push(end);
      else if (await end()) closed++;
    }
  return { kept, closed };
}

/**
 * A turn given its work: its chat, its row, and the calls its run's log shows (a resumed turn cut again before it ran
 * one does not go on a second time, resume-cut.js). `kind`: its run's. `unread`: what the person typed into it that it
 * never read.
 * @typedef {{ chainId: string, turnId: number, run: string, tools: number, kind?: string, unread?: import("../../core/run-work.js").LoggedNote[] }} KeptTurn
 */

/**
 * How many resumes in a row, this one the last, were cut soon after they went on; 0 for a turn that is none, or that
 * got on with its work. One that brings nothing new lands on the row of the resume it goes on with, else on the next.
 * @param {any} archive @param {string} chain @param {any} turn @param {number} at  when it was cut
 */
function diedSoon(archive, chain, turn, at) {
  if (byOfTurn(turn) !== "resume" || at - Number(turn.meta.running) >= DIED_SOON_MS) return 0;
  const before = turn.meta.cut ? turn : archive.getTurns(chain, { to: turn.n - 1, last: 1 })[0];
  return 1 + (byOfTurn(before) === "resume" ? Number(before.meta?.cut?.died) || 0 : 0);
}

/**
 * One open run's turn, given its work and its mark; null where the run's turn is not one a restart cut off.
 * @param {import("../../services/runs.js").RunLog} runs @param {any} archive @param {import("../../services/runs.js").OpenRun} o @param {number | null} diedAt
 * @param {((chainId: string) => ((text: string) => string) | null) | null} redactOf @returns {KeptTurn | null}
 */
function keep(runs, archive, o, diedAt, redactOf) {
  const turnId = archive.turnOfRequest(String(o.meta?.chain ?? ""), o.id);
  const turn = turnId == null ? null : archive.getTurn(turnId);
  const meta = turn?.meta || {};
  if (!turn || turn.final_hash || meta.window !== "harness" || !(Number(meta.running) > 0) || meta.failed) return null;
  const events = eventsOf(runs, o.id);
  const w = workOfRun(events);
  // Whose it is: the run of a coding agent's turn names its account, one of Filament's own loop none.
  archive.addWork(turnId, w.work, { by: String(o.meta?.upstream || "agent-loop") });
  const held = w.held ? { upstream: o.meta?.upstream ? String(o.meta.upstream) : null, ...w.held } : meta.cut?.held;
  const died = diedAt === null ? 0 : meta.cut?.run === o.id ? Number(meta.cut.died) || 0 : diedSoon(archive, String(o.meta?.chain ?? ""), turn, Math.max(o.lastAt, diedAt));
  /** @type {CutMark} */
  const cut = { run: o.id, at: o.lastAt, rounds: w.rounds, tools: w.tools, logged: meta.cut?.run === o.id ? Number(meta.cut.logged) || 0 : (Number(meta.cut?.logged) || 0) + w.work.length, ...(died ? { died } : {}), ...(held ? { held } : {}) };
  archive.mergeTurnMeta(turnId, { cut });
  // Its agent compacted its own context in it (the lead's X12 A3): the copy starts from the summary where the log kept it
  // whole, else at its cut with a pointer — never for one only inferred from a drop in what the agent held, nor from a
  // session that held less than the chat, nor where the log names no cut (`cutAfter` absent: a compaction still under
  // way, or a log written before compactions kept their cut, which says neither). The block after it is the next turn's
  // to say: no session is here to read it, but for the person's rules its earlier summaries in the turn wrote.
  const own = newestCompaction(events);
  if (own?.own && own.cutAfter !== undefined && !own.inferred && !own.partial) {
    const whole = !!own.summary && !own.summaryCut;
    const by = own.by || "The agent";
    // Its own id, where the agent named one, keeps it one row when a start that failed after it comes again; the session
    // it was made in, where the log names it, holds what it compacted (a move asks that session for its summary).
    const chainId = String(o.meta?.chain ?? "");
    const blockAfter = () => {
      const { held, said } = rulesThrough(rulesKept(compactionsInForce(archive, chainId)).held, ownSummariesIn(events));
      return rulesBlock(whole ? said : held, { redact: redactOf?.(chainId) ?? null, pointer: !whole });
    };
    followOwnCompaction({ archive, chainId, turnId, by, blockAfter, upstream: o.meta?.upstream ? String(o.meta.upstream) : null, ...(whole ? {} : { pointer: true }), session: own.session ?? null, compacted: { summary: whole ? own.summary : "", cutAfter: own.cutAfter ?? null, ...(own.compactionId ? { compactionId: own.compactionId } : {}) } });
    if (!whole) archive.mergeTurnMeta(turnId, { ownCompaction: { by, left: "unsaid", cutAfter: own.cutAfter ?? null } });
  }
  // One held for another model, or returned, is the person's to send again (the page says so on it).
  const unread = w.unread.filter((n) => typedByDeveloper(n) && !n.held);
  return { chainId: String(o.meta?.chain ?? ""), turnId, run: o.id, tools: w.tools, ...(unread.length ? { unread } : {}) };
}

/**
 * Tell each cut turn's chat, with its next turn and never woken for it, what the person typed into the turn that its
 * agent never read. Called once the chats have what they were owed (sessions/owed-wakes.js), which keeps it for a
 * later start too. → how many messages
 * @param {readonly KeptTurn[]} kept
 */
export function tellUnreadNotes(kept) {
  let n = 0;
  for (const k of kept)
    for (const note of k.unread || []) {
      const had = note.handed ? "you may have it already" : "you did not get it";
      const pictures = note.pictures?.length ? ` Its pictures (${note.pictures.join(", ")}) are not here: ask for them if you need them.` : "";
      const text = `[Filament: the person sent this message while your last turn ran, and Filament stopped before you answered it — ${had}.${pictures} Their words:]\n${note.text}`;
      tellLater({ session: k.chainId, agent: null }, { id: `${k.run}:${note.id}`, command: "", code: null, kind: "note", text }, { wake: false, capped: false });
      n++;
    }
  return n;
}
