// @ts-check
// The card a turn its plan stopped ends with (HarnessV3-ACP AC3-6), in plain values, for the page
// (conversation/interaction.js `limitCard`) and for the phone's app: what it says and which of its ways on stand now.
import { alternativesOf, limitWords, summaryWords, whenWords } from "../../lib/accounts.js";

/** @typedef {import("../../lib/accounts.js").PlanLimit} PlanLimit */
/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */

/** The way taken: which, and what the card says of it. @typedef {{ by: "retry" | "continue" | "resume", said: string }} LimitTaken */

/**
 * Where the turn can go on now, each group behind one button: one account is named on it, several open a list of them.
 * `went` is the way said once it went.
 * @typedef {{ rows: AgentRow[], label: string, title: string, went: string, primary: boolean }} LimitGroup
 */

/**
 * The accounts and agents with room, as the card was drawn. @param {PlanLimit} limit @param {AgentRow[]} rows @param {number} at
 * @returns {LimitGroup[]}
 */
export function limitGroups(limit, rows, at) {
  const alt = alternativesOf(limit, rows);
  /** @param {AgentRow[]} list @param {string} verb @param {string} went @param {boolean} primary */
  const group = (list, verb, went, primary) => ({
    rows: list,
    label: list.length === 1 ? `${verb} ${list[0].name}` : `${verb}…`,
    title: list.length === 1 ? summaryWords(list[0], at) : `${list.length} of them have room`,
    went,
    primary,
  });
  return [group(alt.same, "Switch to", "Switched to", true), group(alt.other, "Continue with", "Continued with", !alt.same.length)].filter((g) => g.rows.length);
}

/**
 * What the card says and shows now. One way on per card: the first one taken stands the others down, lets go of a
 * countdown armed, and is said where the ways stood. The plan may have room again once its reset has passed — as the
 * card was drawn (`at`), or since —, where no reset was said (a workspace's credits), or once a reset credit has just
 * reset it (`credited`): Retry is the way on then, in the countdown's place.
 *
 * `resume`: the countdown, armed (`armed`, when it sends) or offered. Armed, it says when it sends and offers the cancel;
 * past the reset none is offered for a time gone, and one armed says itself until it fires or is let go. `stop`: the
 * Cancel of a Continue under way, where no countdown's own stands. `held`: the ways that cannot be pressed now —
 * all once one is taken or while one is under way, but the countdown's Cancel, which stays live while a Continue is.
 * @param {PlanLimit} limit
 * @param {{ rows: AgentRow[], at: number, now: number, armed: number | null, taken: LimitTaken | null, going: "continue" | "retry" | null, credited: boolean,
 *   can: { cancel?: boolean, resume?: boolean, credit?: boolean, retry?: boolean } }} o
 */
export function limitSaid(limit, { rows, at, now, armed, taken, going, credited, can }) {
  const freeAt = limit.freeAt;
  const freeThen = freeAt == null || freeAt <= at;
  const camePast = !freeThen && !credited && now >= Number(freeAt);
  const freed = freeThen || credited || camePast;
  const words = limitWords(limit, camePast ? now : at);
  const from = rows.find((r) => r.upstream === limit.upstream) || null;
  const credits = from?.type === "codex" ? from.account?.resetCredits?.available || 0 : 0;
  const offers = !!can.resume && !freeThen;
  // Where the turn can go on elsewhere, that leads; else the countdown does, and Retry once it takes its place.
  const leads = !limitGroups(limit, rows, at).length;
  const held = !!taken || going != null;
  return {
    title: words.title,
    line: [words.free, words.why].filter(Boolean).join(" "),
    resume: offers && freeAt != null && !credited && (!freed || armed != null)
      ? {
          label: armed != null ? `Resumes at ${whenWords(armed, now)} · Cancel` : `Resume at ${whenWords(freeAt, at)}`,
          title: armed != null ? "Cancel: nothing is sent at the reset" : "Send “continue” in this chat once the plan is free again — while this tab stays open",
          primary: leads,
          held: held && !(!taken && going === "continue" && armed != null),
        }
      : null,
    stop: !!can.cancel && going === "continue" && armed == null,
    // Offered while the plan's reset is still to come: past it the plan may have room again, whatever its account said
    // last, and Retry is the way on.
    credit: can.credit && credits > 0 && from?.account?.spent && !(freeAt != null && freeAt <= now) && !credited ? { upstream: from.upstream, title: `${credits} left: resets the plan's windows now` } : null,
    retry: can.retry && freed ? { primary: credited || (camePast && offers && leads) } : null,
    taken: taken?.said || "",
    held,
  };
}
