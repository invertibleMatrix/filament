// @ts-check
// A chat's letters with its threads and its lead, and the threads its agent started, as the transcript's cards say them
// (the owner's design of 11-30, "Left bar, limits and threads", screens 6 and 7): a letter's card says which way it went
// and with whom ("From Owner gate", "To the lead") and when, its text plain under it, a long one held to a few lines
// until Show all; a turn that started threads says how many and the permissions they took, each by its name and what it
// runs on; and while the chat rests on threads at work, the line after its last turn says it waits for them. DOM-free:
// conversation/thread-cards.js draws them.
import { makerOf } from "./makers.js";
import { LEVELS, levelWords } from "./families.js";
import { modeWord } from "./thread-head.js";

/**
 * A letter as the transcript's row of it (sessions/service.js `letterRows`): which way it went ("in" to the chat shown),
 * the other chat (`lead`: the one whose agent started the chat shown; `machine`, `machineId`: a lead on another machine,
 * its machine's name and its Filament's id where known), its subject and text as kept — "" where its kept words could
 * not be opened (`words` false) — and its text's whole length (`chars`).
 * @typedef {{ type: "letter", id: string, at: number, afterTurn: number, way: "in" | "out",
 *   with: { id: string, title: string, lead: boolean, machine?: string, machineId?: string }, subject: string, text: string, chars: number, words: boolean }} LetterRow
 */
/**
 * The threads one turn started, as the transcript's row of them (sessions/service.js `threadsStartedRows`): `mode` the
 * permission mode they share, null where they differ; each thread by its id, its name, what it runs on, its effort.
 * @typedef {{ type: "threads", afterTurn: number, at: number, mode: string | null,
 *   threads: { id: string, title: string, on: import("./makers.js").RanOn | null, effort: string | null, mode: string | null }[] }} ThreadsRow
 */

/** How many lines of a letter its card shows before its Show all (the owner's of 12-02: about six). */
export const LETTER_LINES = 6;
/** Who runs a thread no coding agent runs. */
export const OWN_AGENT = "Filament's agent";

/** @param {number} n */
const counted = (n) => n.toLocaleString("en-US");

/** The other chat as a letter's card names it: "the lead", else the thread by its name. @param {LetterRow} l */
export const letterNamed = (l) => (l.with?.lead ? "the lead" : l.with?.title || "a thread");

/** A moment as a hover says it: "Dec 2, 14:05". @param {number} at */
export const exactWords = (at) => new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/**
 * A letter's card's head: which way it went ("From", "To"), the other chat by its name, and its subject, for the head's
 * hover ("" where its words could not be read). When it went is said at its end (`agoWords`). A lead on another
 * machine says that machine (`machine`, labels.js `ThereMachine`) after its name, which opens it there; null for any
 * other chat.
 * @param {LetterRow} l
 * @returns {{ way: string, name: string, subject: string, machine: import("./labels.js").ThereMachine | null }}
 */
export function letterHead(l) {
  const far = l.with?.lead && typeof l.with.machine === "string" ? { id: String(l.with.machineId || "").toLowerCase(), name: l.with.machine || "another machine" } : null;
  return { way: l.way === "out" ? "To" : "From", name: letterNamed(l), subject: l.words ? l.subject : "", machine: far };
}

/**
 * What a letter's card says under its text, where its text is not all of it: that its kept words could not be read
 * here (sealed under another key than the archive's now), and how much of a long one is kept ("Its first 2,000 of
 * 12,345 characters are kept here."); "" for a whole one.
 * @param {LetterRow} l
 */
export function letterNote(l) {
  if (!l.words) return "Its words could not be read here.";
  const kept = String(l.text || "").length;
  return l.chars > kept ? `Its first ${counted(kept)} of ${counted(l.chars)} characters are kept here.` : "";
}

/**
 * The card of the threads a turn started, its head: how many ("Started 3 threads") and the permissions they took where
 * they share one ("with this chat's permissions: Edit"; "" where they differ or it is not known).
 * @param {ThreadsRow} r
 */
export function startedHead(r) {
  const n = r.threads.length;
  const mode = modeWord(r.mode);
  return { lead: `Started ${n} thread${n === 1 ? "" : "s"}`, mode: mode ? `with this chat's permissions: ${mode}` : "" };
}

/**
 * Who runs a thread: where a coding agent does — the one its turn ran on, or the one its model is a coding agent's —
 * that agent by its account's name (the Library's accounts), else its upstream's; Filament's own agent where none does;
 * "" where nothing says.
 * @param {import("./makers.js").RanOn | null} on
 * @param {{ accounts?: readonly { upstream: string, agentName?: string }[], models?: readonly { id: string, codingAgent?: unknown, upstream?: string }[],
 *   upstreams?: readonly { id: string, name?: string }[] }} known
 */
export function runnerWords(on, known) {
  if (!on) return "";
  const row = (known.models || []).find((m) => m?.id === on.model) || null;
  const upstream = on.agent ? String(on.upstream || "") : row?.codingAgent ? String(row.upstream || "") : null;
  if (upstream == null) return OWN_AGENT;
  return (known.accounts || []).find((r) => r.upstream === upstream)?.agentName || (known.upstreams || []).find((u) => u.id === upstream)?.name || "";
}

/**
 * A thread's row on that card: its maker (the mark's), its name, and what it runs on in words — the model, its effort,
 * who runs it ("GPT-5.5 · high · Codex", "GLM-5.3 · Filament's agent"), the runner left out where the model's name says
 * it.
 * @param {ThreadsRow["threads"][number]} t @param {string} runner  `runnerWords`
 */
export function startedRowWords(t, runner) {
  const maker = makerOf(t.on);
  const effort = t.effort && Object.hasOwn(LEVELS, t.effort) ? levelWords(t.effort).toLowerCase() : "";
  const who = runner && !maker.model.toLowerCase().includes(runner.toLowerCase()) ? runner : "";
  return { maker, title: t.title || "untitled", sub: [maker.model, effort, who].filter(Boolean).join(" · ") };
}

/**
 * How many threads the line after the chat's last turn says it waits for: those the server says are at work while the
 * chat rests (sessions/service.js `threadsWaited`), while its newest turn is over — none runs, none asks, no compaction
 * runs — and the person did not stop it; 0 for no line.
 * @param {{ phase: string, compacting: boolean, stopped: boolean, waits: readonly string[] | null | undefined }} s
 *   `phase`: the turn's (lib/overview.js `turnNow`)
 */
export function threadsWaiting(s) {
  if (s.phase !== "ended" && s.phase !== "failed") return 0;
  if (s.compacting || s.stopped) return 0;
  return (s.waits || []).length;
}

/** The waiting line's words. @param {number} n */
export const threadsWaitWords = (n) =>
  n === 1 ? "Waiting for 1 thread. It continues when the thread writes." : `Waiting for ${n} threads. It continues when one of them writes.`;
