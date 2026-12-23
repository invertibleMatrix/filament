// @ts-check
// A chat's move to another machine as its card over the box says it (lib/move-on.js `moveCardOf`): the steps, how much
// of the files is there, what it does or waits for now, and Cancel; where it failed, why, and Try again. The page paints
// it with the chat shown and at each word of the move.
import { h } from "../../lib/dom.js";
import { icon } from "../lib/icons.js";
import { button } from "../lib/ui.js";

const LABELS = Object.freeze({ cancel: "Cancel", again: "Try again", dismiss: "Dismiss" });

/** @param {{ onAct: (act: "cancel" | "again" | "dismiss") => void }} o */
export function createMoveCard({ onAct }) {
  const title = h("b", {});
  const steps = h("ol", { class: "move-card-steps" });
  const bar = h("span", {});
  const track = h("div", { class: "move-card-bar", role: "progressbar", "aria-label": "Files sent", "aria-valuemin": "0", "aria-valuemax": "100" }, bar);
  const words = h("div", { class: "move-card-words" });
  const acts = h("span", { class: "move-card-acts" });
  const el = h("section", { class: "move-card hidden", role: "status", "aria-label": "Continue on another machine" },
    h("div", { class: "move-card-head" }, h("span", { class: "move-card-ic", html: icon("laptop") }), title, steps, acts), track, words);
  /** What it shows, but for its figures: its presses stay as they are, the keyboard's place on them too, while that is the same. */
  let shown = "";
  return {
    el,
    /** @param {ReturnType<typeof import("../lib/move-on.js").moveCardOf>} card @param {boolean} [busy]  a press of it under way */
    paint(card, busy = false) {
      el.classList.toggle("hidden", !card);
      if (!card) return void (shown = "");
      const share = card.share === null ? null : Math.round(card.share * 100);
      track.hidden = share === null;
      if (share !== null) {
        track.setAttribute("aria-valuenow", String(share));
        bar.style.width = `${share}%`;
      }
      if (words.textContent !== card.words) words.textContent = card.words;
      const now = JSON.stringify([card.title, card.steps, card.tone, card.acts, busy]);
      if (now === shown) return;
      shown = now;
      title.textContent = card.title;
      el.classList.toggle("is-err", card.tone === "err");
      steps.replaceChildren(...card.steps.map((s) => h("li", { class: `is-${s.at}`, ...(s.at === "now" ? { "aria-current": "step" } : {}) }, s.at === "done" ? h("span", { class: "move-card-done", html: icon("check"), "aria-label": "done" }) : null, s.name)));
      acts.replaceChildren(...card.acts.map((act) => button({ label: LABELS[act], size: "sm", variant: "outline", disabled: busy, writes: true, onClick: () => onAct(act) })));
    },
  };
}
