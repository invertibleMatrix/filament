// @ts-check
// The card for sub-agents that change files, in words: what it asks, where each would work, its clock, and what an
// answered one says. The desktop's card (conversation/held-launch.js) and the phone's say the same. Pure.
import { attachedWords } from "./agent-words.js";
import { prettyModel } from "./families.js";

/**
 * A launch on a card (app/agent/held-launch.js `HeldLaunch`): `kept`, its card's clock left it with the agent; `queued`,
 * accepted, it waits to start — a free slot, the chat's turn; `attached`, what the agent attached to it, by name.
 * @typedef {{ n: number, description: string, kind: string, model: string, where: "copy" | "folder" | "machine", machine?: string, attached?: { files: string[], pictures: string[] }, declines: string, agent?: string, kept?: boolean, queued?: boolean }} HeldLaunch
 */
/**
 * A card as the server says it (app/agent/held-launch.js `HoldView`): `left`, how long it had to go as it was said.
 * @typedef {{ id: string, chainId: string, at: number, until: number, left: number, turn: number | null, onTimeout: "accept" | "decline" | "some",
 *   why: string, launches: HeldLaunch[], state: "waiting" | "accepted" | "declined", by: "person" | "timeout" | "stop" | null,
 *   answeredAt: number | null, started: string[], failed: string[], paused?: boolean, always?: boolean }} HoldView
 * `always`: the person's Accept was Always accept in this chat — no card asks in it from then (the owner's of 11-16).
 */

/** A count of launches in words, as the head says it. @param {number} n */
const count = (n) => (n === 2 ? "two" : n === 3 ? "three" : String(n));

/** The card's head. @param {HoldView} v */
export const heldTitle = (v) =>
  v.launches.length > 1 ? `Your agent asks to run ${count(v.launches.length)} sub-agents in parallel` : "Your agent asks to hand this to a sub-agent";

/** Where a launch would work, in words. @param {HeldLaunch} l */
export const heldWhereWords = (l) =>
  l.where === "copy" ? "in its own copy of the folder" : l.where === "machine" ? `on ${l.machine || "another machine"}` : "in your folder itself";

/** A launch's line under its name. @param {HeldLaunch} l */
export const heldLaunchSub = (l) => [l.model ? `on ${prettyModel(l.model)}` : "no model named", heldWhereWords(l), attachedWords(l.attached), l.agent ? `started as ${l.agent}` : l.kept ? "stayed with your agent" : l.queued ? "waits to start" : ""].filter(Boolean).join(" · ");

/** Whether every launch of the card works in a copy of its own, so nothing reaches the person's folder unapplied. @param {HoldView} v */
export const allInCopies = (v) => v.launches.every((l) => l.where === "copy");

/** Seconds as m:ss. @param {number} ms */
export const clockWords = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * What a waiting card says of its clock, `ms` left. @param {HoldView} v @param {number} ms
 */
export function heldClockWords(v, ms) {
  // Its turn waits on you: no clock runs until it goes on.
  if (v.paused) return "Waits for your answer: your agent waits on you meanwhile, and the 60 seconds start again as it goes on.";
  if (ms <= 0) return v.onTimeout === "accept" ? `Starting ${v.launches.length > 1 ? "them" : "it"}…` : v.onTimeout === "some" ? "Starting those with a model…" : "Keeping the work with your agent…";
  const many = v.launches.length > 1;
  if (v.onTimeout === "accept")
    return `${many ? "They start by themselves" : "It starts by itself"} in ${clockWords(ms)}${
      allInCopies(v) ? `: ${many ? "each works" : "it works"} in its own copy, and nothing reaches your folder until it is applied.` : `, ${many ? "each where its line says" : "where its line says"}.`
    }`;
  if (v.onTimeout === "some") return `With no answer in ${clockWords(ms)}, those with a model start by themselves, and the rest stay with your agent: ${v.why}.`;
  return `With no answer in ${clockWords(ms)}, the work stays with your agent: ${v.why}.`;
}

/** What a card answered Always accept in this chat says besides. */
export const ALWAYS_LINE = "From now on in this chat, sub-agents start without this card; the gear on its Agents tab turns that off.";

/** What an answered card says. @param {HoldView} v */
export function heldAnsweredWords(v) {
  const all = v.launches.length;
  const failed = v.failed.length ? ` Not started: ${v.failed.join("; ")}.` : "";
  if (v.state === "accepted") {
    const ran = v.started.length;
    const kept = v.launches.filter((l) => l.kept).length;
    const stayed = kept ? ` ${kept === 1 ? "One" : `${count(kept)[0].toUpperCase()}${count(kept).slice(1)}`} stayed with your agent: ${v.why}.` : "";
    const queued = v.launches.filter((l) => l.queued).length;
    // Accepted for this chat from now on: said once, under what it started.
    const always = v.always ? ` ${ALWAYS_LINE}` : "";
    const accepted = v.always ? "Always accepted in this chat" : "Accepted";
    // Accepted, a graph's task that cannot start yet starts once a slot is free and the chat's turn runs: none started
    // yet, or some.
    if (!ran && queued) return `${v.by === "timeout" ? "No answer in time" : accepted}: ${queued === all ? (all === 1 ? "it starts" : "they start") : `${queued} of ${all} start`} once a slot is free and your agent's turn runs, ${queued === 1 ? "its report coming" : "each report coming"} to your agent.${failed}${stayed}${always}`;
    const how = v.by === "timeout" ? "No answer in time, so Filament started" : `${accepted}: started`;
    const waits = queued ? ` ${queued === 1 ? "One more starts" : `${queued} more start`} once a slot is free.` : "";
    return `${how} ${ran === all ? (all === 1 ? "it" : all === 2 ? "both" : `all ${count(all)}`) : `${ran} of ${all}`}; ${ran === 1 ? "its report comes" : "each report comes"} to your agent.${waits}${failed}${stayed}${always}`;
  }
  if (v.by === "stop") return "The turn ended before an answer: nothing started.";
  if (v.by === "timeout") return `No answer in time, and ${v.why}: the work stayed with your agent.`;
  return "One at a time: your agent does the work itself, and starts no sub-agent that changes files for the rest of this turn.";
}
