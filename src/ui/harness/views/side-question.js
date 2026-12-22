// @ts-check
import { h } from "../../lib/dom.js";
import { fmt } from "../../lib/format.js";
import { ICONS } from "../lib/icons.js";
import { prettyModel } from "../lib/families.js";
import { mdChat } from "../lib/md-stream.js";
import { kbd, pill } from "../lib/parts.js";

/** @typedef {import("./side.js").SideQuestion} Question */

/** @param {string} chain @returns {Question[]} */
export function readQuestions(chain) {
  if (!chain) return [];
  try {
    const saved = JSON.parse(sessionStorage.getItem("filament.btw." + chain) || "[]");
    return saved.filter((/** @type {any} */ q) => typeof q?.id === "string" && q.id.startsWith("btw:") &&
      typeof q.question === "string" && typeof q.answer?.text === "string")
      .map((/** @type {any} */ q) => ({ ...q, stop: null }));
  } catch { return []; }
}

/** Only answered questions, in this tab. No attached files or request data. @param {string} chain @param {Question[]} questions */
export function saveQuestions(chain, questions) {
  try {
    const rows = questions.flatMap(q => {
      if (!q.answer) return [];
      const { text, model, upstream, effort, usage } = q.answer;
      return [{ id: q.id, question: q.question, folded: q.folded, dismissed: q.dismissed,
        answer: { text, model, upstream, effort, usage: usage && { input: usage.input, output: usage.output, cacheRead: usage.cacheRead, cacheWrite: usage.cacheWrite } } }];
    });
    sessionStorage.setItem("filament.btw." + chain, JSON.stringify(rows));
  } catch { /* Storage unavailable. The chat keeps the answers in memory. */ }
}

/** @param {{ quote: (text: string) => void, ask: () => void, open: (id: string) => void, focus: () => void }} io */
export function sideQuestionCard(io) {
  const el = h("div", { class: "btw-slot" });
  /** @type {Question | null} */
  let shown = null;
  let signature = "";
  let chain = "";
  /** @type {Question[]} */
  let rows = [];
  /** @param {boolean} folded @param {boolean} [dismiss] */
  function fold(folded, dismiss = false) {
    if (!shown || (folded && shown.folded)) return false;
    shown.folded = folded;
    shown.dismissed = dismiss;
    saveQuestions(chain, rows);
    draw();
    io.focus();
    return true;
  }
  el.addEventListener("keydown", e => {
    if (e.key === "Escape" && fold(true)) { e.preventDefault(); e.stopPropagation(); }
  });
  function draw() {
    const q = rows[0];
    const sig = q && !q.dismissed ? JSON.stringify([chain, q.id, !!q.answer, !!q.folded]) : "";
    if (sig === signature) return;
    signature = sig;
    shown = sig ? q : null;
    if (!shown) return el.replaceChildren();
    const a = q.answer;
    if (q.folded) return el.replaceChildren(h("button", { type: "button", class: "pt-chip is-line btw-chip", onclick: () => fold(false) }, h("b", {}, "btw"), h("span", { class: "btw-q" }, `${a ? "" : "Asking… · "}${q.question}`)));
    const facts = a ? [prettyModel(a.model) || a.model, a.usage && `${fmt.k(a.usage.input)} in · ${fmt.k(a.usage.output)} out`].filter(Boolean).join(" · ") : "Asking…";
    const quiet = { class: "is-ghost" };
    el.replaceChildren(h("section", { class: "btw-card pt-strip is-block", "aria-label": "Side question" },
      h("div", { class: "btw-row" }, h("span", { class: "pt-chip" }, "btw"), h("b", { class: "btw-q", title: q.question }, q.question),
        h("span", { class: "btw-facts", role: "status" }, facts),
        h("button", { type: "button", class: "pt-x", "aria-label": "Dismiss side question", html: ICONS.x, onclick: () => fold(false, true) })),
      a ? h("div", { class: "md btw-body", tabindex: "0", html: mdChat(a.text, null).out }) : null,
      h("div", { class: "btw-row btw-acts" },
        ...(a ? [pill(h, "Quote in message", () => io.quote(a.text.replace(/^/gm, "> ") + "\n\n")), pill(h, "Ask another", io.ask, quiet)]
          : [pill(h, "Stop", () => q.stop?.abort())]),
        pill(h, "Open in Agents", () => io.open(q.id), quiet),
        h("button", { type: "button", class: "btw-fold", "aria-label": "Fold", onclick: () => fold(true) }, kbd(h, "Esc"), " folds"))));
  }
  return {
    el,
    fold: () => fold(true),
    /** @param {any} chat */
    paint(chat) {
      chain = chat?.chainId || "";
      rows = chain ? (chat.side || chat.sideQuestions)?.questions || [] : [];
      draw();
    },
  };
}
