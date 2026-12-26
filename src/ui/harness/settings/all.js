// @ts-check
// Settings › All settings (the owner's of 12-26: the old console's Settings and Rules, in the app): every setting
// Filament has, under what it is about, found by its words, its value or its name in config.json, and the same settings
// as text (settings/config-text.js) for what no row draws — routes, a provider's own rules. The rows are the pages' own
// (lib/config-rows.js): each kept at once, put back by Reset. The groups stand folded, so the page opens at a glance
// and draws only what is looked at.
import { h } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { getDotted, isLeaf, leafControlKind, mountConfigPage, valueWords, walkGroup } from "../lib/config-rows.js";
import { keepingPlace } from "../lib/keep-focus.js";
import { pill, segments } from "../lib/parts.js";
import { drawConfigText } from "./config-text.js";

/** The page's groups: the schema's sections by what a person calls them, or a few settings picked out of others (`paths`).
 *  `skip`: what may hold keys under any name, set as text alone. */
export const GROUPS = Object.freeze(/** @type {{ id: string, label: string, about: string, paths?: string[], skip?: string[] }[]} */ ([
  { id: "agentLoop", label: "Agent loop", about: "Filament's own agent: its folders, tools, sub-agents and the web" },
  { id: "chats", label: "Chats and coding agents", about: "What a chat does after a restart, and the coding agents' updates", paths: ["sessions.resumeAfterRestart", "sessions.idleWakeMinutes", "sessions.commitTrailer", "codingAgents.autoUpdate", "codingAgents.newest"] },
  { id: "memory", label: "Memory", about: "What is learned, how it is searched, its engine and its backups" },
  { id: "rules", label: "Request rules", about: "What Filament changes in a request on its way: effort, caching, limits, retries, backups", skip: ["rules.headers.set"] },
  { id: "observability", label: "The request log", about: "What is kept of each request, and for how long" },
  { id: "alerts", label: "Alerts", about: "What Filament comes to find you about" },
  { id: "server", label: "Server", about: "Where Filament listens, and who may ask" },
  { id: "ui", label: "The page", about: "Choices that hold in the app and the browser alike" },
  { id: "telemetry", label: "Anonymous usage statistics", about: "Whether counts are sent" },
  { id: "experimental", label: "Experimental", about: "Features still being tried" },
]));

/** Settings search's words for this page (search.js): every section whole; a setting another page draws is found there. */
export const SEARCH_ROWS = Object.freeze(/** @type {import("./search.js").SearchRow[]} */ ([
  { label: "Edit as text", words: "config.json json raw file routes aliases patterns upstream rules headers" },
  ...GROUPS.flatMap((g) => /** @type {import("./search.js").SearchRow[]} */ (g.paths ? g.paths.map((path) => ({ path, rest: true })) : [{ group: g.id, rest: true, ...(g.skip && { skip: g.skip }) }])),
]));

/** @param {unknown} s */
const norm = (s) => String(s ?? "").toLowerCase();

/**
 * A group's settings that the page can draw, by their paths, and which of them are the person's own.
 * @param {any} schema @param {any} cfg @param {typeof GROUPS[number]} g
 */
export function settingsOf(schema, cfg, g) {
  const leaves = g.paths ? g.paths.map((p) => /** @type {[string, any]} */ ([p, getDotted(schema?.config, p)])).filter(([, l]) => isLeaf(l)) : walkGroup(getDotted(schema?.config, g.id), g.id);
  return leaves
    .filter(([p, l]) => !g.skip?.includes(p) && (l.type === "secret" || leafControlKind(l) !== "none"))
    .map(([path, leaf]) => {
      const v = getDotted(cfg, path);
      const own = leaf.type === "secret" ? !!v : JSON.stringify(v ?? null) !== JSON.stringify(leaf.default ?? null);
      return { path, own, hay: norm(`${path} ${path.split(".").pop()?.replace(/([A-Z])/g, " $1")} ${leaf.description} ${leaf.effect || ""} ${(leaf.options || []).join(" ")} ${leaf.type === "secret" ? "key token" : valueWords(v)}`) };
    });
}

/**
 * @param {HTMLElement} body
 * @param {{ onToast?: (msg: string, kind?: string) => void, onChanged?: () => void, start?: string | null }} [cb]  `start`: "text", its settings as text; "at:<path>", that setting's group open
 * @param {{ h?: typeof h, api?: (path: string, o?: any) => Promise<any> }} [io]
 */
export function renderAllSettings(body, cb = {}, io = {}) {
  const m = io.h || h;
  let text = "";
  let mine = false;
  const at = cb.start?.startsWith("at:") ? cb.start.slice(3) : "";
  /** The groups opened. @type {Set<string>} */
  const open = new Set(GROUPS.filter((g) => at && (g.paths ? g.paths.includes(at) : at.startsWith(`${g.id}.`))).map((g) => g.id));
  /** @type {import("../lib/config-rows.js").ConfigKit | null} */
  let kit = null;

  const list = m("div", { class: "all-list" });
  const count = m("span", { class: "all-count", role: "status" });
  const field = m("input", {
    class: "zc-input all-search", type: "search", placeholder: "Search every setting", "aria-label": "Search every setting by its name, its words or its value", spellcheck: "false",
    oninput: (/** @type {any} */ e) => { text = String(e.target.value || ""); again(); },
  });
  const picks = m("span", {});
  const drawPicks = () => picks.replaceChildren(segments(m, {
    label: "Which settings", value: mine ? "mine" : "all", options: [{ id: "all", label: "All" }, { id: "mine", label: "Set by you", title: "Only those that are not at Filament's default" }],
    onChange: (id) => { mine = id === "mine"; drawPicks(); again(); },
  }));

  /** @param {import("../lib/config-rows.js").ConfigKit} k */
  function rows(k) {
    kit = k;
    const terms = norm(text).split(/\s+/).filter(Boolean);
    const narrowed = mine || terms.length > 0;
    let found = 0;
    const out = GROUPS.flatMap((g) => {
      const all = settingsOf(k.schema, k.cfg, g);
      const shown = all.filter((s) => (!mine || s.own) && terms.every((t) => s.hay.includes(t) || norm(g.label).includes(t)));
      if (!shown.length) return [];
      found += shown.length;
      const own = all.filter((s) => s.own).length;
      const isOpen = narrowed || open.has(g.id);
      return [m("section", { class: "all-group", "data-group": g.id },
        m("button", { class: "all-head", type: "button", "aria-expanded": String(isOpen), ...(narrowed && { disabled: "" }), onclick: () => { if (!open.delete(g.id)) open.add(g.id); again(); } },
          m("span", { class: "all-chev", html: ICONS.chevronRight }),
          m("span", { class: "all-name" }, m("b", {}, g.label), m("span", {}, g.about)),
          m("span", { class: "all-n" }, narrowed ? `${shown.length} of ${all.length}` : own ? `${all.length} · ${own} set by you` : String(all.length))),
        isOpen ? m("div", { class: "all-rows" }, ...shown.map((s) => k.field(s.path, { named: true })).filter(Boolean)) : null)];
    });
    count.textContent = narrowed ? (found === 1 ? "1 setting" : `${found} settings`) : "";
    return out.length ? out : [m("p", { class: "nset-note" }, mine && !terms.length ? "Every setting is at Filament's default." : `No setting matches “${text.trim()}”.`)];
  }
  const again = () => {
    const host = /** @type {any} */ (list).querySelector(".cset");
    const k = kit;
    if (k && host) keepingPlace(host, () => host.replaceChildren(...rows(k)));
  };

  const drawList = () => {
    drawPicks();
    body.replaceChildren(m("div", { class: "nset all" }, m("div", { class: "all-bar" }, field, picks, count, m("span", { class: "rq-grow" }), pill(m, "Edit as text", drawText, { class: "all-text" })), list));
    mountConfigPage(list, cb, io, { rows });
  };
  const drawText = () => drawConfigText(body, { ...cb, onBack: drawList }, io);
  if (cb.start === "text") drawText();
  else drawList();
}
