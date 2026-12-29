// @ts-check
// The card for sub-agents that change files (the owner's of 11-14): while Settings › Experimental › Parallelize tasks is
// off, a launch of one waits on it for the person's yes — "anytime the agent is suppose to spawn a sub agent that can
// edit files in parallel then it is suppose to show a card that asks for permission". It names each launch held, the
// model it runs on and where it would work, and counts down to the server's own answer: Accept, wherever each would
// work, where a model is known — else the work stays with the agent (the card says why). Accept starts them; Always
// accept in this chat starts them and switches Parallelize tasks on for that chat alone, so no card asks in it again
// (the owner's of 11-16); One at a time keeps the work with the agent for the rest of its turn. Its agent never waits on it: its call answered at once,
// and it hears the answer as a notice. Drawn from the transcript's read and the feed's `held` events, the newest word
// of either standing; once answered, one line says what happened.
import { h } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { followWhileDrawn } from "../lib/follow-drawn.js";
import { allInCopies, heldAnsweredWords, heldClockWords, heldLaunchSub, heldTitle } from "../lib/held-words.js";
export { ALWAYS_LINE, clockWords, heldAnsweredWords, heldClockWords, heldLaunchSub, heldTitle, heldWhereWords } from "../lib/held-words.js";

/** @typedef {import("../lib/held-words.js").HoldView} HoldView */
/** The card's row between turns, as the transcript's read carries it. @typedef {HoldView & { type: "held", afterTurn: number }} HeldMark */

/**
 * What a card reads and does — the app's; null on a page that offers none (a test, a card drawn alone).
 * `view`: the card as the page last heard it, with when it heard it (`heard`, the page's clock), or null;
 * `watch`: a card heard again; `answer`: the route; `said`: a toast; `refresh`: the chat's cards read again from the
 * server, one it no longer has standing answered.
 * @type {{ view: ((chainId: string, id: string) => { hold: HoldView, heard: number } | null) | null, watch: ((fn: () => void) => () => void) | null,
 *   answer: ((chainId: string, id: string, said: "accept" | "decline" | "always") => Promise<any>) | null, said: ((words: string) => void) | null,
 *   refresh?: ((chainId: string) => Promise<void>) | null }}
 */
export const heldActions = { view: null, watch: null, answer: null, said: null, refresh: null };

/** How long past its deadline a card the page heard no answer of is read again from the server, and again after. */
const LATE_MS = 5_000;

/**
 * The cards of a chat the page holds waiting that its read, asked at `asked`, no longer has (`has`, the ids the server
 * answered with) — a restart forgot them, their turn with them —: each standing answered, nothing started, as of `at`.
 * One heard since the read was asked is newer than its answer, and stands.
 * @param {Map<string, { hold: HoldView, heard: number }>} heard @param {string} chainId @param {ReadonlySet<string>} has
 * @param {number} asked @param {number} at @returns {[string, { hold: HoldView, heard: number }][]} the keys and words to keep
 */
export const heldGone = (heard, chainId, has, asked, at) =>
  [...heard]
    .filter(([, was]) => was.hold.chainId === chainId && was.hold.state === "waiting" && !has.has(was.hold.id) && was.heard < asked)
    .map(([key, was]) => [key, { hold: { ...was.hold, state: "declined", by: "stop", left: 0, paused: false, answeredAt: at }, heard: at }]);

/**
 * The card as it stands: the page's newest word of it, else its mark — an answered card is never taken back to waiting.
 * @param {HeldMark | HoldView} m @param {string} chainId @returns {{ hold: HoldView, heard: number } | null} null: the mark's word stands
 */
const heardOf = (m, chainId) => {
  const heard = heldActions.view?.(chainId, m.id);
  return heard && (heard.hold.state !== "waiting" || m.state === "waiting") ? heard : null;
};

/** Whether the card was answered, by the page's newest word of it. @param {HeldMark | HoldView} m @param {string} chainId */
export const heldAnswered = (m, chainId) => (heardOf(m, chainId)?.hold || m).state !== "waiting";

/**
 * The card's row: drawn from the mark, painted again as the page hears it, its clock moving each second while it waits
 * and is in the document. A press answers it once: an answer from elsewhere (another tab, its own clock) stands.
 * @param {HeldMark} m @param {string} chainId
 * @returns {HTMLElement}
 */
export function heldLaunchRow(m, chainId) {
  const body = h("div", { class: "so-body" });
  const card = h("div", { class: "tool-note so-card hl-card", "data-held": m.id }, body);
  const row = h("div", { class: "boundary-row is-subagent is-side is-held" }, card);
  const drawnAt = Date.now();
  /**
   * `clock`: the line the tick moves, alone — the presses stay as they are, a focus on one kept; `seen`: the row was in
   * the document once.
   * `sig`: what it was drawn from last. `asked`: when its chat's cards were last read again for it (the page's clock).
   * @type {{ busy: boolean, said: string, gone: boolean, seen: boolean, tick: ReturnType<typeof setInterval> | null, clock: HTMLElement | null, sig: string, asked: number }}
   */
  const st = { busy: false, said: "", gone: false, seen: false, tick: null, clock: null, sig: "", asked: 0 };
  /** The card as it stands, and when it was said, by the page's clock. */
  const now = () => heardOf(m, chainId) || { hold: /** @type {HoldView} */ (m), heard: drawnAt };
  const stopTick = () => {
    if (st.tick) clearInterval(st.tick);
    st.tick = null;
  };
  /** How long the card has to go, by the page's clock. @param {HoldView} v @param {number} heard */
  const left = (v, heard) => (Number(v.left) || 0) - (Date.now() - heard);
  const paint = () => {
    const { hold: v, heard } = now();
    // Drawn as it stands already — another card's word heard, say —: nothing is drawn again, a focus on a press kept.
    const sig = JSON.stringify([{ ...v, left: 0, until: 0 }, st.busy, st.said]);
    if (sig === st.sig) return;
    st.sig = sig;
    const waiting = v.state === "waiting";
    const may = waiting && !st.busy && !!heldActions.answer;
    row.classList.toggle("is-answered", !waiting);
    // Answered, it is one line (the owner's of 11-16: the cards "stuck at the end of the chat pushing the work above"):
    // what it held, each started one's id, and what happened — it stands where its agent asked (timeline.js `placeCards`).
    if (!waiting) {
      body.replaceChildren(
        h("span", { class: "so-ic", "aria-hidden": "true", html: ICONS.layers }),
        h("p", { class: "so-line hl-done" },
          h("span", { class: "hl-names", title: v.launches.map((l) => `${l.description}: ${heldLaunchSub(l)}`).join("\n") },
            v.launches.map((l) => (l.agent ? `${l.description} (${l.agent})` : l.description)).join(" · ")),
          " — ", heldAnsweredWords(v)),
        ...(st.said ? [h("p", { class: "so-line is-warn" }, st.said)] : []),
      );
      st.clock = null;
      return void stopTick();
    }
    // Its clock keeps work from a sub-agent, or starts one in the folder itself: said in the warning tone.
    st.clock = h("p", { class: `so-line hl-clock${v.onTimeout !== "accept" || !allInCopies(v) ? " is-warn" : ""}`, role: "timer" }, heldClockWords(v, left(v, heard)));
    body.replaceChildren(
      h("span", { class: "so-ic", "aria-hidden": "true", html: ICONS.layers }),
      h("div", { class: "so-main" },
        h("div", { class: "so-head" }, h("strong", {}, heldTitle(v))),
        h("ul", { class: "so-list", "aria-label": "The sub-agents" },
          ...v.launches.map((l) => h("li", { class: "so-task" },
            h("span", { class: "so-name", title: l.description }, l.description),
            h("span", { class: "so-sub" }, heldLaunchSub(l))))),
        st.clock,
        st.said ? h("p", { class: "so-line is-warn" }, st.said) : null,
        h("div", { class: "so-acts", "data-writes": "" },
          h("button", { class: "inst-btn is-primary", type: "button", ...(may ? {} : { disabled: "" }), title: "Each starts as a sub-agent; its report comes to your agent", onclick: () => void answer("accept") }, st.busy ? "Answering…" : "Accept"),
          h("button", { class: "inst-btn", type: "button", ...(may ? {} : { disabled: "" }), title: "Accept, and Parallelize tasks is on for this chat from now on: sub-agents start without this card. The gear on its Agents tab turns that off.", onclick: () => void answer("always") }, "Always accept in this chat"),
          h("button", { class: "inst-btn", type: "button", ...(may ? {} : { disabled: "" }), title: "Nothing starts: your agent does the work itself, in order", onclick: () => void answer("decline") }, v.launches.length > 1 ? "One at a time" : "Keep it with the agent"))),
    );
    if (st.gone) stopTick();
    else if (!st.tick) st.tick = setInterval(tick, 1000);
  };
  /**
   * Each second while it waits: its clock line moves; an answer heard meanwhile draws the card again. Its deadline
   * passed by `LATE_MS` with no word — the feed missed it, or Filament restarted and forgot the card —, the chat's
   * cards are read again, every `LATE_MS` at most.
   */
  const tick = () => {
    if (!row.isConnected) return void ((st.seen || st.gone) && stopTick());
    st.seen = true;
    const { hold: v, heard } = now();
    if (v.state !== "waiting" || !st.clock) return paint();
    const ms = left(v, heard);
    st.clock.textContent = heldClockWords(v, ms);
    if (!v.paused && ms <= -LATE_MS && Date.now() - st.asked >= LATE_MS && heldActions.refresh) {
      st.asked = Date.now();
      void heldActions.refresh(chainId).catch(() => {});
    }
  };
  /** @param {"accept" | "decline" | "always"} said */
  const answer = async (said) => {
    if (st.busy || !heldActions.answer || now().hold.state !== "waiting") return;
    st.busy = true;
    st.said = "";
    paint();
    try {
      await heldActions.answer(chainId, m.id, said);
    } catch (/** @type {any} */ e) {
      // Answered already — in another tab, or by its own clock as the press went —: the card says what stands as the
      // page hears it, and the refusal once.
      // The server's word is read again: one it no longer has stands answered.
      if (e?.status === 409) {
        heldActions.said?.(String(e?.body?.error || e?.message || e));
        void heldActions.refresh?.(chainId)?.catch(() => {});
      } else st.said = `Not answered: ${String(e?.message || e)}`;
    } finally {
      st.busy = false;
      paint();
    }
  };
  paint();
  if (heldActions.watch)
    followWhileDrawn(row, heldActions.watch, paint, () => {
      st.gone = true;
      stopTick();
    });
  return row;
}
