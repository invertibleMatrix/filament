// @ts-check
// A chat's hover card (ui-polish, the owner's design of 12-01 and answers): one card says what a chat is in place of a
// tooltip on each of its row's parts — its maker's tile, its name, its project, how long ago and how many turns; the
// model its newest turn ran on and what ran it; the account that turn spent, with that plan's fullest window; where it
// works and what its place holds not on main yet; what it does now (works, waits for you, failed, new since you
// looked); and what it ended with, as memory summed it up. A line nothing says is left out. DOM-free: built with the
// page's `h`, as makers.js builds marks.
import { glanceOf, planTag } from "../../lib/accounts.js";
import { ago } from "../widgets/kit.js";
import { makerOf, makerTile, makerNamed } from "./makers.js";
import { ICONS } from "./icons.js";

/**
 * What a chat does now, as its card says it: its words and the tone of its mark's badge.
 * @typedef {{ words: string, tone: "" | "run" | "needs" | "err" | "unr" }} CardState
 */
/**
 * What a card is drawn from: the chat as the sessions list has it, what its newest turn ran on, the name of what ran
 * it (an upstream's, a coding agent's), the account that turn spent, its place and what that holds apart, its state.
 * @typedef {{ name: string, project: string, at: number | null, turns: number, on: import("./makers.js").RanOn | null,
 *   runner: string, account: import("../../lib/accounts.js").AgentRow | null, where: { text: string, title: string } | null,
 *   apart: { text: string, title: string } | null, from: string, state: CardState | null, last: string | null }} CardInput
 */
/**
 * A card's words: its maker, head and sub-line, its rows (label and words), its state, its last line.
 * @typedef {{ maker: import("./makers.js").Maker, name: string, sub: string, rows: [string, string][], state: CardState | null, last: string }} CardFacts
 */

/** A count with its noun. @param {number} n @param {string} one */
const count = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * What a chat's card says. The Model row is the model in words and what ran it ("Claude Fable 5.2 · Claude Code"); the
 * Account row its account's name, plan and fullest window as its pill says them ("Default (Max) · 5h 64%"), only for
 * an account whose agent said who it runs as; Where its place, then what that holds not on main yet in words.
 * @param {CardInput} x @param {number} now
 * @returns {CardFacts}
 */
export function chatCardFacts(x, now) {
  const maker = makerOf(x.on);
  /** @type {[string, string][]} */
  const rows = [];
  const runner = x.runner && !maker.model.toLowerCase().includes(x.runner.toLowerCase()) ? x.runner : "";
  const model = [maker.model, runner].filter(Boolean).join(" · ");
  if (model) rows.push(["Model", model]);
  const a = x.account?.account;
  if (x.account && a?.identity && !a.signedOut && a.identity.kind !== "none") {
    const plan = planTag(a.identity);
    const g = glanceOf(a);
    const glance = [g.tag, g.figure].filter(Boolean).join(" ");
    rows.push(["Account", `${x.account.label || "Default"}${plan ? ` (${plan})` : ""}${glance ? ` · ${glance}` : ""}`]);
  }
  const where = [x.where?.text, x.apart?.title].filter(Boolean).join(" · ");
  if (where) rows.push(["Where", where]);
  if (x.from) rows.push(["From", x.from]);
  return {
    maker,
    name: x.name,
    sub: [x.project, x.at ? ago(x.at, now) : "", x.turns > 0 ? count(x.turns, "turn") : ""].filter(Boolean).join(" · "),
    rows,
    state: x.state?.words ? x.state : null,
    last: String(x.last || "").trim(),
  };
}

/**
 * A chat's card as the page draws it: its maker's tile (the chat's glyph where nothing names a model), its name and
 * sub-line, its rows, its state in its badge's colour, its last line under a rule.
 * @param {(tag: string, attrs?: any, ...kids: any[]) => any} m @param {CardFacts} f
 */
export function chatCard(m, f) {
  const tile = makerNamed(f.maker) ? makerTile(m, f.maker, { tip: false }) : m("span", { class: "now-tile t-done", html: ICONS.messageSquare });
  return m("div", { class: "chat-card", role: "tooltip" },
    m("div", { class: "chc-head" }, tile,
      m("div", { class: "chc-who" }, m("div", { class: "chc-name" }, f.name), f.sub ? m("div", { class: "chc-sub" }, f.sub) : null)),
    ...f.rows.map(([k, v]) => m("div", { class: "chc-row" }, m("span", { class: "chc-k" }, k), m("span", { class: "chc-v" }, v))),
    f.state ? m("div", { class: `chc-state${f.state.tone ? ` is-${f.state.tone}` : ""}` }, f.state.words) : null,
    f.last ? m("div", { class: "chc-last" }, f.last) : null);
}
