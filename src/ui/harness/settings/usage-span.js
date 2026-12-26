// @ts-check
// Settings › Usage stats' own range (the owner's of 12-26: "filter by custom date and time so that i can track my usage
// from a certain time"): a span typed in words, "since tuesday 14:30", with what it is read as said under it as it is
// typed; its two ends as date and time fields, the second left empty for now; and the beginnings a person tracks from —
// the last hours, the start of an account's weekly window. Every moment is on the clock of the computer Filament runs
// on, whose zone is said, and `lib/span.js` reads the words.
import { h } from "../../lib/dom.js";
import { button } from "../lib/ui.js";
import { checked, fieldOf, later, momentIn, readSpan, wordOfField, zoneWords } from "../lib/span.js";
import { momentWords } from "../lib/usage-view.js";

const MINUTE = 60_000;
/** How long a field is left alone before what stands in it counts: Chromium says each part of a time as it is typed. */
const SETTLED_MS = 900;

/** A span in words, its open end as now. @param {import("../lib/span.js").Span} s @param {string} today */
const readsAs = (s, today) => (s.to === s.from ? `All of ${momentWords(s.from, today)}` : `${momentWords(s.from, today)} → ${s.to ? momentWords(s.to, today) : "now"}`);

/**
 * When each account's weekly window began, by what its agent reported of it, the newest first: an account whose window
 * has no end said, or no length, has none to say.
 * @param {any[]} accounts  `GET /agent-accounts`' @param {number} now
 * @returns {{ name: string, at: number }[]}
 */
export function weeklyStarts(accounts, now) {
  /** @type {{ name: string, at: number }[]} */
  const out = [];
  for (const a of accounts || []) {
    const w = (a?.account?.windows || []).find((/** @type {any} */ x) => x.kind === "weekly" && !x.models?.length && x.resetsAt > 0 && x.windowMins > 0);
    if (!w) continue;
    const mins = w.windowMins * MINUTE;
    // A window whose end has passed: a new one began there, and at each window's length since.
    out.push({ name: String(a.title || a.name || a.upstream || "its account"), at: w.resetsAt + Math.floor((now - w.resetsAt) / mins) * mins });
  }
  return out.sort((a, b) => b.at - a.at);
}

/**
 * @param {{ call: (path: string) => Promise<any>, onSpan: (span: import("../lib/span.js").Span) => void }} o  `onSpan`: a
 *   span the person chose
 */
export function spanPanel({ call, onSpan }) {
  /** The server's clock as an answer last said it, when that was here, and its zone. */
  let heard = "";
  let heardAt = 0;
  let zone = "";
  /** What that clock says now; nothing before the first answer. */
  const clock = () => heard && later(heard, Date.now() - heardAt);
  /** The span that is chosen, null where a range of the page's own is. @type {import("../lib/span.js").Span | null} */
  let chosen = null;
  /** @type {{ name: string, at: number }[]} */
  let starts = [];
  let asked = false;

  const typed = /** @type {HTMLInputElement} */ (h("input", { class: "zc-input", type: "text", placeholder: "since tuesday 14:30", spellcheck: "false", autocomplete: "off", "aria-label": "The range in words", "aria-describedby": "uset-span-reads" }));
  const reads = h("p", { class: "uset-reads", id: "uset-span-reads", "aria-live": "polite" });
  const from = /** @type {HTMLInputElement} */ (h("input", { class: "zc-input", type: "datetime-local", "aria-label": "From" }));
  const to = /** @type {HTMLInputElement} */ (h("input", { class: "zc-input", type: "datetime-local", "aria-label": "To, empty for now" }));
  const live = button({ variant: "outline", size: "sm", label: "Now", title: "Run on to now", onClick: () => {
    to.value = "";
    ofFields(true);
  } });
  const quick = h("div", { class: "uset-quick" });

  /** @param {string} words @param {string} [kind] */
  const say = (words, kind = "") => {
    reads.textContent = words;
    reads.classList.toggle("is-bad", kind === "bad");
  };
  const today = () => clock().slice(0, 10);
  const zoned = () => (zone ? ` · ${zoneWords(zone)}` : "");
  const HINT = "Type a range — since tuesday 14:30, last 5 hours, dec 20 to dec 22 — and press Enter.";

  const sayChosen = () => (chosen ? say(readsAs(chosen, today()) + zoned()) : say(HINT + (zone ? ` Times are ${zoneWords(zone)}.` : "")));
  /** Set the two fields to a span and say it. @param {import("../lib/span.js").Span} s */
  const show = (s) => {
    chosen = s;
    // A field is written to only where it says something else: writing puts its caret back to its first part.
    if (from.value !== fieldOf(s.from)) from.value = fieldOf(s.from);
    if (to.value !== fieldOf(s.to, true)) to.value = fieldOf(s.to, true);
    live.classList.toggle("is-on", !s.to);
    sayChosen();
  };
  /** @param {import("../lib/span.js").Span} s */
  const choose = (s) => {
    show(s);
    onSpan(s);
  };
  /** @type {any} */
  let settling;
  /** The span the two fields say, where it is another than the one chosen; `said`: what is wrong with them is said too. @param {boolean} [said] */
  const ofFields = (said = false) => {
    clearTimeout(settling);
    // A field half written holds nothing yet, as an empty one does: the browser tells the two apart.
    if (!clock() || from.validity?.badInput || to.validity?.badInput) return;
    if (!from.value) return said ? say("Say where it begins.", "bad") : undefined;
    if (chosen && from.value === fieldOf(chosen.from) && to.value === fieldOf(chosen.to, true)) return;
    const s = checked({ from: wordOfField(from.value), to: to.value ? wordOfField(to.value, true) : null }, clock());
    if ("error" in s) return say(s.error, "bad");
    typed.value = "";
    choose(s);
  };
  typed.addEventListener("input", () => {
    if (!typed.value.trim() || !clock()) return sayChosen();
    const s = readSpan(typed.value, clock(), zone);
    // Half a word is no mistake yet: what is wrong with it is said on Enter.
    if ("error" in s) say(HINT);
    else say(`${readsAs(s, today())}${zoned()} · press Enter`);
  });
  typed.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
    if (e.key !== "Enter" || !typed.value.trim() || !clock()) return;
    e.preventDefault();
    const s = readSpan(typed.value, clock(), zone);
    if ("error" in s) say(s.error, "bad");
    else choose(s);
  });
  for (const field of [from, to]) {
    field.addEventListener("change", () => {
      clearTimeout(settling);
      settling = setTimeout(ofFields, SETTLED_MS);
    });
    field.addEventListener("blur", () => ofFields());
    field.addEventListener("keydown", (/** @type {KeyboardEvent} */ e) => {
      if (e.key === "Enter") ofFields(true);
    });
  }

  /** @param {string} label @param {string} title @param {() => import("../lib/span.js").Span} span */
  const beginning = (label, title, span) => button({ variant: "outline", size: "sm", label, title, onClick: () => {
    typed.value = "";
    choose(span());
  } });
  const paintQuick = () => {
    const words = (/** @type {string} */ text) => /** @type {import("../lib/span.js").Span} */ (readSpan(text, clock(), zone));
    quick.replaceChildren(
      beginning("Last hour", "From an hour ago, on to now", () => words("last hour")),
      beginning("Last 5 hours", "From 5 hours ago, on to now", () => words("last 5 hours")),
      beginning("Since yesterday", "From the start of yesterday, on to now", () => words("since yesterday")),
      ...starts.map((s) => {
        const at = momentIn(s.at, zone || "UTC");
        return beginning(`${s.name}'s week`, `Since its weekly limit last reset: ${momentWords(at, today())}`, () => ({ from: at, to: null }));
      }));
  };

  const el = h("div", { class: "uset-span" },
    h("div", { class: "uset-span-row" }, typed, h("span", { class: "uset-ends" }, from, h("span", { class: "uset-to", "aria-hidden": "true" }, "→"), to, live)),
    reads,
    quick);

  return {
    el,
    /** An answer landed: the server's clock and zone as it says them. The fields a hand may be on stay. @param {any} answer */
    heard(answer) {
      const first = !heard;
      if (answer?.now) [heard, heardAt] = [String(answer.now), Date.now()];
      zone = String(answer?.zone || zone);
      if (!first || !heard) return;
      if (!typed.value.trim()) sayChosen();
      paintQuick();
    },
    /** The panel, shown on the span that is drawn, or on none yet. @param {string | import("../lib/span.js").Span} range */
    open(range) {
      if (typeof range !== "string") show(range);
      else {
        chosen = null;
        from.value = to.value = "";
        live.classList.remove("is-on");
        sayChosen();
        typed.focus();
      }
      if (asked) return;
      asked = true;
      call("/agent-accounts").then((r) => {
        starts = weeklyStarts(r?.agents, Date.now()).slice(0, 4);
        if (starts.length && heard) paintQuick();
      }, () => { asked = false; });
    },
  };
}
