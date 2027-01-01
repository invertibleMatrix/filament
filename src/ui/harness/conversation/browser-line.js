// @ts-check
// The browser's line over the box (the owner's of 11-02: "when a browser is being used by the chat then it should show
// an indicator above composer about it and clicking on it should open the browser where user can see a live view"):
// while the chat's agent — or one of its agents — drives the chat's browser, a quiet line says who and what it does
// there, and its button opens the Browser pane, where the page shows live. A call under way always shows it; between
// calls it stands while the chat is at work and its agents drove the browser since the chat was last seen resting,
// within DRIVE_MS (lib/browser-words.js `browserLineOf`; the pane's veil) — so the steps of one piece of work read as one use, never a line
// that comes and goes with each call, and a turn that never touches the browser is not said to use it. Filament tells
// the page each move on the events feed (`browser`: app/browser/registry.js `moved`; lib/browser-use.js keeps it).
// While the Browser pane is in sight beside the chat, the line says who and what without its button: the page it would
// open shows there already (the owner's of 11-05).
import { h } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";

/** @typedef {import("../lib/browser-words.js").BrowserLine} BrowserLine */

/** What the button does, on hover. */
export const WATCH_DOES = "Open the Browser pane: the page the agent works on, live";

/**
 * @param {{ onOpen: () => void, mk?: typeof h }} o  `onOpen`: the Browser pane opened beside the chat
 * @returns {{ el: HTMLElement, paint: (line: BrowserLine | null) => void, inSight: (on: boolean) => void }}
 */
export function createBrowserLine({ onOpen, mk = h }) {
  const who = mk("span", { class: "browser-line-who" });
  const what = mk("span", { class: "browser-line-what" });
  const go = mk("button", { class: "browser-line-go", type: "button", title: WATCH_DOES, onclick: () => onOpen() },
    mk("span", { class: "browser-line-icon", html: ICONS.globe, "aria-hidden": "true" }), "Watch live");
  const el = mk("div", { class: "browser-line hidden", role: "status" },
    mk("span", { class: "browser-line-dot", "aria-hidden": "true" }), mk("span", { class: "browser-line-words" }, who, what), go);
  /** What it says, as last painted: painted again only when that moves — it is asked at each frame of a turn. */
  let said = "";
  return {
    el,
    // Its words in place, its button the one element it was (the owner's of 11-01: buttons blinking under a resting
    // pointer, clicks lost).
    paint(line) {
      const key = line ? `${line.who}\u0000${line.words}` : "";
      if (key === said) return;
      said = key;
      el.classList.toggle("hidden", !line);
      if (!line) return;
      who.textContent = `${line.who} is using the browser`;
      what.textContent = line.words ? `: ${line.words}` : "";
      what.setAttribute("title", line.words);
    },
    /**
     * The Browser pane in front beside the chat, or not: in sight, the button goes, whatever the line says meanwhile
     * ("when the browser is opened on the right side then Watch live button chip should not be shown").
     * @param {boolean} on
     */
    inSight(on) {
      go.classList.toggle("hidden", on);
    },
  };
}
