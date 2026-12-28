// @ts-check
// The Compacting row (HarnessV4_Tasks U3-5, UX-8): a compaction under way, said at the transcript's end while it
// runs — who writes, what has been written so far, how long it has run, how long since the last byte — with its Stop.
// Its figures are the server's (`compaction-progress` on the events feed, `app/sessions/service.js`): the step in the
// compactor's own words, the calls as the request log sees them stream (lib/compacting-words.js).
import { h as pageH } from "../../lib/dom.js";
import { compactingParts } from "../lib/compacting-words.js";

/** @typedef {import("../lib/compacting-words.js").CompactionProgress} CompactionProgress */

/**
 * The row. `set` draws what the server last said, with its stop where there is one; `tick` moves its clocks between
 * the server's words. A stop pressed is asked once, and can be pressed again if the compaction goes on after it.
 * `bar`: a progress bar under the words (the card's progress, proposal_ux §4.12) — filled to the percent where the
 * server knows one, else moving, with no figure made up.
 * @param {{ h?: typeof pageH, bar?: boolean }} [o]
 */
export function compactingRow({ h = pageH, bar = false } = {}) {
  /** @type {CompactionProgress | null} */
  let said = null;
  /** @type {(() => any) | null} */
  let stopIt = null;
  const words = h("span", { class: "compacting-words" });
  const stop = h("button", {
    class: "boundary-toggle compacting-stop hidden", type: "button", "data-writes": "",
    onclick: () => {
      if (stop.disabled || !stopIt) return;
      stop.disabled = true;
      Promise.resolve(stopIt()).catch(() => {}).then(() => {
        stop.disabled = false;
      });
    },
  }, "Stop");
  const fill = bar ? h("span", { class: "compacting-fill" }) : null;
  const track = fill ? h("span", { class: "compacting-bar is-busy" }, fill) : null;
  const el = h("div", { class: `compacting-row${track ? " has-bar" : ""}` }, h("span", { class: "compacting-label" }, h("span", { class: "work-state gradient" }, "⌁ Compacting"), words), stop, track);
  /** @param {number} [now] */
  const tick = (now = Date.now()) => {
    if (said) words.replaceChildren(` · ${compactingParts(said, now).join(" · ")}`);
  };
  return {
    el,
    /** @param {CompactionProgress} progress @param {{ onStop?: (() => any) | null, stopTitle?: string }} [o] @param {number} [now] */
    set(progress, { onStop = null, stopTitle = "" } = {}, now = Date.now()) {
      said = progress;
      stopIt = onStop;
      if (track && fill) {
        const pct = progress.percent != null && Number.isFinite(Number(progress.percent)) ? Math.max(0, Math.min(100, Number(progress.percent))) : null;
        track.classList.toggle("is-busy", pct == null);
        fill.setAttribute("style", pct == null ? "" : `width:${pct}%`);
      }
      stop.classList.toggle("hidden", !onStop);
      stop.setAttribute("title", stopTitle);
      tick(now);
    },
    tick,
  };
}
