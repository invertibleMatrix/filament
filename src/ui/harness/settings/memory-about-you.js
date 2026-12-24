// @ts-check
// Settings › Memory › About you: the switch that lets memory know the person across projects
// (`memory.aboutUser.everywhere`, off at first), what it does said beside it, and what to look for first.
import { h } from "../../lib/dom.js";
import { mountConfigPage } from "../lib/config-rows.js";
import { toggle } from "../lib/fields.js";
import { routeFor } from "../lib/router.js";

const SWITCH = "memory.aboutUser.everywhere";

/** Settings search's words for these rows (search.js, HS-D68). */
export const SEARCH_ROWS = Object.freeze([
  { path: SWITCH, label: "Remember you across projects", words: "about me taste style preferences every project website visitor" },
  { path: "memory.aboutUser.lookFor", label: "Look first for", words: "about me taste learner" },
  { label: "What it knows of you", words: "about me library memories everywhere" },
]);

export const ABOUT_WORDS = "Off: each project learns about you on its own, and memory asks you before a thing holds everywhere. On: how you like to work, what you corrected and your taste in style hold in every project at once.";
/** What the switch does, for whoever weighs it. */
export const ABOUT_NOTES = Object.freeze([
  "What you say counts from your next chat. What only your choices show waits until a second chat shows it too.",
  "A new chat is given six short lines at most, as a hint for what you leave open. What you say there always wins, and memory is told to leave out what kind of thing you make.",
  "What you take away in Library › Memory comes back only if you say it yourself. Switched off again, what it learned stays there and is given to no chat.",
  "It is meant for a Filament one person uses, so leave it off where several people share one. A website that runs a Filament for each of its users can switch it on for them, and have memory finish reading a chat before the machine stops.",
]);

/**
 * @param {HTMLElement} body @param {import("../lib/config-rows.js").PageCallbacks} [cb] @param {import("../lib/config-rows.js").PageIo} [io]
 */
export function renderMemoryAboutYou(body, cb = {}, io = {}) {
  const m = io.h || h;
  mountConfigPage(body, cb, io, {
    rows: (kit) => {
      const on = kit.value(SWITCH) === true;
      const flip = (/** @type {string} */ label) => toggle(m, on, label, () => void kit.write({ set: { [SWITCH]: !on } }, () => (on ? "Each project keeps what it learns of you to itself" : "Memory remembers you across projects")));
      return [
        kit.head("About you"),
        kit.field("memory.aboutUser.everywhere", { label: "Remember you across projects", desc: ABOUT_WORDS, control: flip }),
        m("ul", { class: "mset-notes" }, ...ABOUT_NOTES.map((words) => m("li", {}, words))),
        kit.field("memory.aboutUser.lookFor", { label: "Look first for", desc: "With the switch on, what matters most, in your words: “my humour, the colours I keep choosing, how much I want to be asked”. Empty: memory decides." }),
        kit.row("What it knows of you", "What holds in every project: see it, put it right or take it away.", m("a", { class: "inst-link", href: routeFor("library", { page: "memory" }) }, "Library › Memory › Everywhere")),
      ];
    },
  });
}
