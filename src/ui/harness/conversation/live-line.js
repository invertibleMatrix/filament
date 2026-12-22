// @ts-check
// The live line under the running turn (proposal_ux §4.3, Phase 5): what the turn does now — waiting, thinking, running
// tools, reading results, or the step before its request (compacting first, starting the agent) —, and its time, and for a coding agent when the turn reached it (the run's "sent"): the owner's 10-09 "no way for me to know" whether
// a turn reached the agent. It sits after the last turn, where the eye is while the work streams; the fold's header
// over the work says the same in its own words. The clocks tick on the fold's shared timer (turn.js `ticking`). What
// the turn made so far is its Made chip at the line's end (made-chip.js), so a page that went up the page is a press
// away.
import { h } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { formatWorkedFor, placeName, turnPhaseWords, turnStateWords, waitingWords } from "../lib/labels.js";
import { agoShort } from "../../lib/format.js";
import { ticking } from "./turn.js";
import { madeChip, paintMadeChip } from "./made-chip.js";

/** @typedef {import("./made-chip.js").MadeItem} MadeItem */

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

/** When the turn reached its agent, as the line says it: "just now", "17m ago". @param {number} ms */
const reachedWords = (ms) => {
  const w = agoShort(0, Math.max(0, ms));
  return w === "now" ? "just now" : w;
};

/**
 * The line: painted in place from the turn as it moves, its clocks ticking between the run's events; `clear` takes it
 * away once the turn ends. `made`: what a turn made so far, which its Made chip says and lists; `onMade`: one of them
 * picked from that list, for the turn the line said as the list opened.
 * @param {{ made?: (turn: any) => MadeItem[], onMade?: (turn: any, item: MadeItem) => void }} [o]
 * @returns {{ el: HTMLElement, paint: (turn: any, coder: string) => void, clear: () => void }}
 */
export function createLiveLine({ made = () => [], onMade = () => {} } = {}) {
  /** The running turn the line says, null once cleared. @type {any} */
  let shown = null;
  const lead = h("b", { class: "turn-live-lead" });
  const state = h("span", { class: "turn-live-state" });
  const took = h("span", { class: "turn-live-took" });
  const reached = h("span", { class: "turn-live-reached" });
  // A list opened picks for the turn it was opened on, though that turn ends or another is said while it is open.
  const chip = madeChip(() => {
    const turn = shown;
    return { items: turn ? made(turn) : [], pick: (item) => onMade(turn, item) };
  });
  const el = h("div", { class: "turn-live hidden", role: "status" },
    h("span", { class: "turn-live-spin", "aria-hidden": "true", html: ICONS.loader }), lead, state, took, reached, chip);
  /** The clocks' starts as last set: a clock is set again only when its start moves. */
  let tookFrom = 0;
  let sentFrom = 0;
  let sentBy = "";
  return {
    el,
    paint(turn, coder) {
      shown = turn;
      paintMadeChip(chip, made(turn));
      const s = liveLineOf(turn);
      el.classList.remove("hidden");
      el.classList.toggle("is-asks", s.asks);
      lead.textContent = s.asks ? "Waiting" : "Working";
      state.textContent = s.state ? ` · ${s.state}` : "";
      if (s.startedAt !== tookFrom) {
        tookFrom = s.startedAt;
        ticking(took, s.startedAt, (ms) => ` · ${formatWorkedFor(ms)}`);
      }
      const at = coder && s.sentAt ? s.sentAt : 0;
      if (at !== sentFrom || coder !== sentBy) {
        sentFrom = at;
        sentBy = coder;
        // Before its run says so, nothing: the state says the step it is on ("starting Claude Code").
        if (at) ticking(reached, at, (ms) => ` · the turn reached ${coder} ${reachedWords(ms)}`);
        else {
          delete reached.dataset.t0;
          reached.textContent = "";
        }
      }
    },
    // The clocks go with their words: a turn painted next that reaches no agent changes neither start, and kept, the
    // words were the turn's before — another chat's "the turn reached Claude Code 7m ago", frozen, under a turn
    // Filament's loop ran (the owner's of 11-02).
    clear() {
      shown = null;
      paintMadeChip(chip, []);
      el.classList.add("hidden");
      tookFrom = 0;
      sentFrom = 0;
      sentBy = "";
      delete took.dataset.t0;
      delete reached.dataset.t0;
      took.textContent = "";
      reached.textContent = "";
    },
  };
}
