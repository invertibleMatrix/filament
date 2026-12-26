// @ts-check
// One request whole, in a panel at the side (Settings › Requests; the old console's drawer): how it stands, what it
// asked and where it went, how its time and its tokens divide, the providers tried before the one that answered, what
// Filament changed on the way, what came in beside what went out, and its headers and bodies where they are kept.
import { h } from "../../lib/dom.js";
import { api } from "../lib/api.js";
import { copyText } from "../lib/clipboard.js";
import { fmt } from "../../lib/format.js";
import { bodyText, comparedOf, factsOf, isRunning, standingOf, triedOf, whoseOf } from "../lib/request-view.js";
import { routeFor } from "../lib/router.js";
import { button, sheet } from "../lib/ui.js";
import { tookWords } from "../lib/usage-view.js";

/** How many of the changes show before the rest are asked for. */
const CHANGES = 6;

/** @typedef {{ nameOf: (id: string) => string, titleOf: (chain: string) => string, toast: (msg: string, kind?: string) => void, stop: () => Promise<void> }} RequestIo */

/** Parts of a whole beside one another, each named under it. @param {string} label @param {{ cls: string, n: number, words: string }[]} parts */
function bar(label, parts) {
  const all = parts.reduce((n, p) => n + p.n, 0);
  if (!all) return null;
  const shown = parts.filter((p) => p.n > 0);
  return h("div", { class: "rqd-bar" },
    h("div", { class: "rqd-track", role: "img", "aria-label": `${label}: ${shown.map((p) => p.words).join(", ")}` }, ...shown.map((p) => h("i", { class: `is-${p.cls}`, style: `width:${(p.n / all) * 100}%` }))),
    h("div", { class: "rqd-key" }, ...shown.map((p) => h("span", {}, h("i", { class: `is-${p.cls}` }), p.words))));
}

/** A part that opens; its words are made on the first opening, a body runs to megabytes. @param {string} title @param {() => string} text @param {string} what  what a copy of it is called */
function fold(title, text, what) {
  const pre = h("pre", {});
  const box = /** @type {HTMLDetailsElement} */ (h("details", { class: "rqd-fold", ontoggle: () => { if (box.open && !pre.textContent) pre.textContent = text(); } },
    h("summary", {}, title),
    h("div", { class: "rqd-pre" }, h("button", { class: "ghost sm rqd-copy", type: "button", onclick: (/** @type {any} */ e) => void copyText(text(), { what, el: e.currentTarget }) }, "Copy"), pre)));
  return box;
}

const section = (/** @type {string} */ title, /** @type {any[]} */ ...kids) => h("section", { class: "rqd-sec" }, h("h3", {}, title), ...kids);

/** What a request says that the log kept in brief. */
const BRIEF = "What Filament did on its way was not kept: developer mode was off as it ran.";

/** @param {any} d @param {RequestIo} io */
function detailsOf(d, io) {
  const standing = standingOf(d);
  const tried = triedOf(d, io.nameOf);
  const t = d.tokens || {};
  const compared = comparedOf(d.translation);
  const changes = d.changes || [];
  const list = h("ul", { class: "rqd-list" }, ...changes.slice(0, CHANGES).map((/** @type {string} */ c) => h("li", {}, c)));
  const more = changes.length > CHANGES ? h("button", { class: "ghost sm", type: "button", onclick: () => { list.append(...changes.slice(CHANGES).map((/** @type {string} */ c) => h("li", {}, c))); more?.remove(); } }, `Show ${changes.length - CHANGES} more`) : null;
  const steps = (d.memoryTrace?.steps || []).filter((/** @type {any} */ s) => s.name);
  return h("div", { class: "rqd" },
    standing.tone === "bad" ? h("div", { class: "rqd-error" }, h("b", {}, standing.title || "It failed"), d.error && fmt.errorGist(d.error) !== standing.title ? h("p", {}, fmt.errorGist(d.error)) : null) : null,
    h("dl", { class: "rqd-facts" }, ...factsOf(d, io).flatMap((f) => [h("dt", {}, f.k), h("dd", { ...(f.title && { title: f.title }) }, f.code ? h("code", {}, f.v) : f.v)])),
    isRunning(d) ? null : bar("Its time", [
      { cls: "wait", n: d.ttftBuffered ? 0 : d.ttftMs || 0, words: `${tookWords(d.ttftMs ?? null)} to the first byte` },
      { cls: "out", n: Math.max(0, (d.totalMs || 0) - (d.ttftBuffered ? 0 : d.ttftMs || 0)), words: `${tookWords(Math.max(0, (d.totalMs || 0) - (d.ttftBuffered ? 0 : d.ttftMs || 0)))} ${d.ttftBuffered || d.ttftMs == null ? "in all" : "of reply"}` },
    ]),
    bar("Its tokens", [
      { cls: "cached", n: t.cacheRead || 0, words: `${fmt.k(t.cacheRead)} from the cache` },
      { cls: "in", n: t.input || 0, words: `${fmt.k(t.input)} new` },
      { cls: "wrote", n: t.cacheWrite || 0, words: `${fmt.k(t.cacheWrite)} written to the cache` },
      { cls: "out", n: t.output || 0, words: `${fmt.k(t.output)} answered` },
    ]),
    tried ? section("Providers tried", h("ol", { class: "rqd-list" }, ...tried.steps.map((s) => h("li", {}, s.name ? h("b", {}, s.name) : null, s.name ? `: ${s.why}` : s.why)), h("li", {}, tried.by ? [h("b", {}, tried.by), ": answered"] : "None of them answered"))) : null,
    changes.length ? section("What Filament did on the way", list, more) : d.brief ? h("p", { class: "rqd-note" }, BRIEF) : null,
    steps.length ? h("details", { class: "rqd-fold" }, h("summary", {}, "What memory did"),
      h("ul", { class: "rqd-list" }, ...steps.map((/** @type {any} */ s) => h("li", { class: s.depth ? "is-under" : "" }, h("b", {}, s.name), s.note || s.why ? `: ${s.note || s.why}` : "", s.ms ? h("span", { class: "rqd-ms" }, tookWords(s.ms)) : null)))) : null,
    compared.length ? h("details", { class: "rqd-fold", ...(compared.some((f) => f.moved) && { open: "" }) }, h("summary", {}, "What came in, and what went out"),
      h("table", { class: "rqd-table" }, h("thead", {}, h("tr", {}, h("th", {}, ""), h("th", {}, "Came in"), h("th", {}, "Went out"))),
        h("tbody", {}, ...compared.map((f) => h("tr", { class: f.moved ? "is-moved" : "" }, h("th", { scope: "row" }, f.label), h("td", {}, f.got), h("td", {}, f.sent)))))) : null,
    d.providerMeta ? fold("What the provider said of it", () => JSON.stringify(d.providerMeta, null, 2), "the provider's words") : null,
    d.shapedHeaders ? fold("Headers sent", () => JSON.stringify(d.shapedHeaders, null, 2), "the headers") : null,
    d.shapedBody ? fold("Body sent", () => bodyText(d.shapedBody), "the body sent") : null,
    d.inboundBody ? fold("Body received", () => bodyText(d.inboundBody), "the body received") : null,
    d.shapedBody || isRunning(d) ? null : h("p", { class: "rqd-note" }, d.bodyWithheld || "Its body was not kept. Settings › Data and privacy says what Filament keeps of a request."));
}

/**
 * @param {string} id @param {RequestIo} io
 * @param {{ api?: typeof api, sheet?: typeof sheet }} [with_]  a test's stand-ins
 */
export async function openRequest(id, io, with_ = {}) {
  /** @type {any} */
  let d;
  try {
    d = await (with_.api || api)(`/requests/${encodeURIComponent(id)}`);
  } catch (/** @type {any} */ e) {
    return void io.toast(`The request could not be read: ${e?.message || e}`, "err");
  }
  const standing = standingOf(d);
  const own = whoseOf(d, new Map());
  const chain = own.whose === "chats" ? own.chain : "";
  const at = (with_.sheet || sheet)({
    label: `Request ${d.id}`,
    class: "rq-sheet",
    head: h("div", { class: "rqd-head" }, h("h2", {}, String(d.model || "Request")), h("span", { class: `rqd-word is-${standing.tone}`, title: standing.title }, h("i", { class: "rq-dot", "aria-hidden": "true" }), standing.word)),
    body: detailsOf(d, io),
    foot: chain || isRunning(d) ? h("div", { class: "rqd-foot" },
      chain ? button({ label: "Open its chat", variant: "outline", size: "sm", onClick: () => { at.close(); location.hash = routeFor("task", { id: chain }); } }) : null,
      isRunning(d) ? button({ label: chain ? "Stop its turn" : "Stop the request", variant: "outline", size: "sm", writes: true, onClick: () => { at.close(); void io.stop(); } }) : null) : null,
  });
}
