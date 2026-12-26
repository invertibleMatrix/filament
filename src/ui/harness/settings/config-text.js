// @ts-check
// Settings › All settings › Edit as text (the owner's of 12-26): the settings file as Filament keeps it — only what
// differs from its defaults, each credential as a word that stands for it — with what a save would change said as the
// person types: the changes line by line, why it cannot be saved, and the names Filament has no setting for, which a
// save would leave out (deep-online-research, 12-26). Nothing is kept until Save.
import { h } from "../../lib/dom.js";
import { api } from "../lib/api.js";
import { pill } from "../lib/parts.js";
import { ICONS } from "../lib/icons.js";

/** How long after the last letter the text is weighed. */
const PAUSE_MS = 450;
/** How many of its changes are listed. */
const LISTED = 12;

/** @typedef {{ kind: "same" | "wait" | "ok" | "bad", words: string, list: string[], unknown: string[], restart: boolean, stale?: boolean }} Verdict */

/**
 * What the server's answer to a text means for the person. @param {any} r @returns {Verdict}
 */
export function verdictOf(r) {
  const list = r.changes || [];
  const unknown = r.unknown || [];
  const words = list.length ? (list.length === 1 ? "One change" : `${list.length} changes`) : unknown.length ? "Nothing Filament knows changed" : "No changes";
  return { kind: list.length ? "ok" : "same", words, list, unknown, restart: !!r.restartNeeded };
}

/**
 * @param {HTMLElement} body
 * @param {{ onToast?: (msg: string, kind?: string) => void, onChanged?: () => void, onBack: () => void }} cb
 * @param {{ h?: typeof h, api?: (path: string, o?: any) => Promise<any>, after?: (fn: () => void, ms: number) => () => void }} [io]
 */
export function drawConfigText(body, cb, io = {}) {
  const m = io.h || h;
  const call = io.api || api;
  const after = io.after || ((fn, ms) => {
    const t = setTimeout(fn, ms);
    return () => clearTimeout(t);
  });
  let kept = "";
  let base = 0;
  let asks = 0;
  let saving = false;
  let stop = () => {};
  /** @type {Verdict} */
  let verdict = { kind: "same", words: "", list: [], unknown: [], restart: false };

  const area = /** @type {HTMLTextAreaElement} */ (m("textarea", {
    class: "zc-input cft-area", spellcheck: "false", autocapitalize: "off", "aria-label": "Filament's settings as text",
    oninput: () => { stop(); verdict = { ...verdict, kind: "wait" }; say(); stop = after(() => void weigh(), PAUSE_MS); },
    onkeydown: (/** @type {KeyboardEvent} */ e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (verdict.kind === "ok") void save(); }
    },
  }));
  const said = m("div", { class: "cft-said", role: "status" });
  const keep = /** @type {HTMLButtonElement} */ (pill(m, "Save", () => void save(), { class: "is-blue", attrs: { "data-writes": "" } }));
  const undo = /** @type {HTMLButtonElement} */ (pill(m, "Discard changes", () => { area.value = kept; stop(); void weigh(); }));

  /** @param {any} e @returns {Verdict} */
  const refusal = (e) => {
    const b = e?.body || {};
    const errors = Array.isArray(b.errors) ? b.errors.map((/** @type {any} */ x) => (typeof x === "string" ? x : [x.path, x.message || x.error].filter(Boolean).join(": "))) : [];
    return { kind: "bad", words: errors.length ? "It can't be saved as it is" : String(b.error || e?.message || e), list: [...errors, ...(b.stale ? b.changes || [] : [])], unknown: [], restart: false, stale: !!b.stale };
  };

  async function weigh() {
    const mine = ++asks;
    if (area.value === kept) verdict = verdictOf({});
    else {
      /** @type {Verdict} */
      let next;
      try {
        next = verdictOf(await call("/config/text", { method: "PUT", body: { text: area.value, base, check: true } }));
      } catch (/** @type {any} */ e) {
        next = refusal(e);
      }
      if (mine !== asks) return;
      verdict = next;
    }
    say();
  }

  async function save() {
    if (saving) return;
    saving = true;
    say();
    try {
      const r = await call("/config/text", { method: "PUT", body: { text: area.value, base } });
      kept = area.value = r.text;
      base = r.version;
      verdict = verdictOf({});
      cb.onToast?.(`Saved ${r.changes?.length === 1 ? "one change" : `${r.changes?.length || 0} changes`}${r.restartNeeded ? " — Filament listens there after a restart" : ""}`);
      cb.onChanged?.();
    } catch (/** @type {any} */ e) {
      verdict = refusal(e);
    } finally {
      saving = false;
      say();
    }
  }

  function say() {
    keep.disabled = saving || verdict.kind !== "ok";
    undo.hidden = area.value === kept;
    const more = verdict.list.length - LISTED;
    said.className = `cft-said is-${verdict.kind}`;
    said.replaceChildren(...[
      verdict.words ? m("p", { class: "cft-head" }, verdict.kind === "wait" ? "Checking…" : verdict.words, verdict.restart ? " · takes a restart" : "") : null,
      verdict.list.length ? m("ul", {}, ...verdict.list.slice(0, LISTED).map((l) => m("li", {}, l)), more > 0 ? m("li", {}, `and ${more} more`) : null) : null,
      verdict.unknown.length ? m("p", { class: "cft-warn" }, `Filament has no setting by ${verdict.unknown.length === 1 ? "this name, and leaves it" : "these names, and leaves them"} out: `, m("code", {}, verdict.unknown.join(", "))) : null,
      verdict.stale ? pill(m, "Read the settings again", () => void read(), { title: "Your edits here are let go" }) : null,
    ].filter(Boolean));
  }

  async function read() {
    try {
      const r = await call("/config/text");
      kept = area.value = r.text;
      base = r.version;
      area.disabled = false;
      verdict = verdictOf({});
    } catch (/** @type {any} */ e) {
      verdict = refusal(e);
    }
    say();
  }

  area.disabled = true;
  body.replaceChildren(m("div", { class: "nset ctx" },
    m("div", { class: "all-bar" },
      m("button", { class: "ghost sm cft-back", type: "button", onclick: cb.onBack }, m("span", { class: "all-chev", html: ICONS.arrowLeft }), "All settings"),
      m("span", { class: "rq-grow" }), undo, keep),
    m("p", { class: "nset-note" }, "What you set, as ", m("code", {}, "config.json"), " keeps it; what is not here is at Filament's default. A ", m("code", {}, "__SECRET__"), " stands for a key that is kept: type another over it to change it. Routes, a provider's own ", m("code", {}, "rules"), " and how a coding agent is started are set here. The keys other apps use are in Connect other apps."),
    area, said));
  void read();
}
