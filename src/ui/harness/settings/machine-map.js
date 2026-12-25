// @ts-check
// Settings › Machines as a map: this computer and the machines linked with it, a line for each link with what it lets on
// its middle, and how loaded each is. A press on one opens its details; dragged onto another, or L, starts a link.
import { h } from "../../lib/dom.js";
import { kbd } from "../lib/parts.js";
import { ICONS } from "../lib/icons.js";
import { gaugePlace } from "./machine-gauges.js";
import { THERE_GRANTS } from "./machine-words.js";

/** @typedef {import("./machine-cards.js").Entry} Entry */

/**
 * A link only starts pairing: what a machine may do is its details' to say, never the map's. `loads`: how loaded each
 * machine is now, by its id, this one's under `local`; null where no app is there to read them. `held`: what each lets this
 * one do; `notes`: what is to be known over the map; `known`: the machines are read, so none is none.
 * @param {typeof h} m
 * @param {{ here: string, elsewhere?: boolean, facts?: any, entries: Entry[], asked: (c: import("./machine-cards.js").Card) => any,
 *   loads?: Record<string, import("./machine-gauges.js").LoadView> | null, pick: (key: string) => void, link?: (target: string) => void,
 *   held: (c: import("./machine-cards.js").Card) => Iterable<string>, notes?: any[], known?: boolean }} io
 */
export function machineMap(m, io) {
  const { here, link, pick, asked } = io;
  const nodes = io.entries.map((e) => ({ e, c: /** @type {import("./machine-cards.js").Card} */ (e.card) }));
  /** What a link lets either side do, shortest first said. @param {import("./machine-cards.js").Card} c */
  const linkWords = (c) => {
    if (!c.row) return isPhone(c) ? "Opens this computer" : "Connects in only";
    const o = asked(c);
    const held = new Set([...io.held(c), ...Object.entries(c.agents?.grants || {}).filter(([, on]) => on === true).map(([k]) => k)]);
    if (held.has("full")) return "Full control";
    return THERE_GRANTS.filter((g) => held.has(g.grant) || (g.grant === "agents" && held.has("copies"))).map((g) => g.short).join(" · ") || (o?.access === "view" ? "View only" : "Opens it here");
  };
  /** A phone opens the others and none opens it: it is linked by its own code, never from the map. @param {import("./machine-cards.js").Card} c */
  const isPhone = (c) => c.yours?.kind === "phone";
  /** @param {string} name  "" for this computer */
  const keyed = (name) => (/** @type {KeyboardEvent} */ e) => {
    if (link && !e.altKey && !e.ctrlKey && !e.metaKey && !e.repeat && e.key.toLowerCase() === "l") {
      e.preventDefault();
      link(name);
    }
  };
  /** @param {string} key @param {string} name */
  const add = (key, name) => link && m("button", {
    type: "button", class: "mnet-add", draggable: "true", "aria-label": `Link ${name}`, title: `Link ${name}: press, or drag to another machine`, onclick: () => link(key ? name : ""),
    ondragstart: (/** @type {DragEvent} */ e) => e.dataTransfer?.setData("application/x-filament-link", key || "here"),
  }, "+");
  /** @param {string} key @param {string} name */
  const drop = (key, name) => ({
    ondragover: (/** @type {DragEvent} */ e) => {
      if (link && e.dataTransfer?.types.includes("application/x-filament-link")) e.preventDefault();
    },
    ondrop: (/** @type {DragEvent} */ e) => {
      const from = e.dataTransfer?.getData("application/x-filament-link");
      if (!link || !from) return;
      e.preventDefault();
      const other = nodes.find((n) => n.e.key === from);
      if (from === "here" && key) link(name);
      else if (!key && other) link(other.e.name);
    },
  });
  /** @param {Entry["icon"]} icon @param {string} name @param {string} state @param {string} dot @param {boolean} [me] */
  const head = (icon, name, state, dot, me = false) => m("span", { class: "mnet-head" }, m("span", { class: `mch-tile${me ? " is-me" : ""}`, "aria-hidden": "true", html: ICONS[icon] }),
    m("span", { class: "mnet-names" }, m("strong", {}, name), m("span", { class: "mnet-state" }, m("i", { class: `mch-dot is-${dot}`, "aria-hidden": "true" }), state)));
  /** What a machine is and has. @param {any} summary @param {boolean} [own] */
  const facts = (summary, own) => {
    const works = own && summary?.activity?.works;
    const said = [SYSTEMS[summary?.system] || "", (summary?.agents || []).join(", "), works ? `${works} chat${works === 1 ? "" : "s"} running` : ""].filter(Boolean).join(" · ");
    return said ? m("span", { class: "mnet-facts", title: measures(summary) || null }, said) : null;
  };
  /** @param {string} id @param {boolean} up */
  const gauges = (id, up) => (io.loads && up ? gaugePlace(m, id, io.loads[id]) : null);
  const mine = io.elsewhere ? "The machine you view" : "This computer";
  const notes = io.notes?.length ? m("div", { class: "mnet-notes" }, ...io.notes) : null;
  if (!nodes.length) return m("div", { class: "mch-map" }, notes, m("div", { class: "mnet-alone" }, head("monitor", here, mine, "up", true), io.known ? m("p", {}, "No other machine is linked yet.") : null));
  const stage = m("div", { class: "mnet-stage" },
    svgLinks(nodes.map(({ e, c }) => ({ key: e.key, quiet: e.dot !== "up" || !c.row }))),
    m("div", { class: "mnet-grid" },
      m("div", { class: "mnet-local", ...drop("", here) }, m("button", { type: "button", class: "mnet-pick", "aria-label": `Open ${here}`, onkeydown: keyed(""), onclick: () => pick("here") }, head("monitor", here, mine, "up", true), facts(io.facts, true)), gauges("local", true), add("", here)),
      m("div", { class: "mnet-peers" }, ...nodes.map(({ e, c }) =>
        m("div", { class: `mnet-node${e.dot === "up" ? "" : " is-offline"}`, "data-key": e.key, ...(isPhone(c) ? {} : drop(e.key, e.name)) },
          m("button", { type: "button", class: "mnet-pick", "data-pick": e.key, "aria-label": `Open ${e.name}`, onkeydown: isPhone(c) ? null : keyed(e.name), onclick: () => pick(e.key) }, head(e.icon, e.name, e.words, e.dot || "off"), facts(asked(c))),
          gauges(c.row?.id || c.key, e.dot === "up"), isPhone(c) ? null : add(e.key, e.name))))),
    // A label that takes two lines breaks between two things, never within one.
    ...nodes.map(({ e, c }) => m("span", { class: "mnet-pill", "data-link": e.key }, ...linkWords(c).split(" · ").flatMap((w, i, all) => [...(i ? [" "] : []), m("span", {}, i < all.length - 1 ? `${w} ·` : w)]))));
  followLinks(stage);
  return m("div", { class: "mch-map" }, notes, link ? m("div", { class: "mnet-chips" }, m("span", { class: "pt-chip is-line mnet-hint" }, "Drag + to link · ", kbd(m, "L"), " links from the focused machine")) : null, stage);
}

/** @type {Record<string, string>} */
const ROUTES = { here: "Loopback", lan: "LAN", ssh: "SSH", tailnet: "Tailnet", internet: "Internet", line: "From anywhere" };
/** @type {Record<string, string>} */
const SYSTEMS = { win32: "Windows", darwin: "macOS", linux: "Linux" };

/** What a machine has to work with: its line's title. How loaded it is, its gauges say. @param {any} summary */
function measures(summary) {
  const r = summary?.resources;
  const info = [];
  if (ROUTES[summary?.via]) info.push(`${ROUTES[summary.via]}${summary.connectMs != null ? `, ${summary.connectMs} ms` : ""}`);
  if (summary?.models != null) info.push(`${summary.models} model${summary.models === 1 ? "" : "s"}`);
  if (r?.cpus) info.push(`${r.cpus} CPUs`);
  if (r?.gpus) info.push(`${r.gpus} GPU${r.gpus === 1 ? "" : "s"}`);
  return info.join(" · ");
}

/** The links' lines, their places set by `followLinks`. @param {{ key: string, quiet: boolean }[]} links */
function svgLinks(links) {
  const doc = /** @type {any} */ (globalThis).document;
  if (!doc?.createElementNS) return null;
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "mnet-links");
  svg.setAttribute("aria-hidden", "true");
  for (const l of links) {
    const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("data-link", l.key);
    if (l.quiet) path.setAttribute("class", "is-quiet");
    svg.append(path);
  }
  return svg;
}

/** Each link drawn from this machine's card to the other's, its label on its middle, as the cards take their places. @param {HTMLElement} stage */
function followLinks(stage) {
  if (typeof globalThis.ResizeObserver !== "function" || !stage.querySelector) return;
  const local = /** @type {HTMLElement} */ (stage.querySelector(".mnet-local"));
  const nodes = /** @type {HTMLElement[]} */ (Array.from(stage.querySelectorAll(".mnet-node")));
  const watch = new ResizeObserver(() => {
    if (!stage.isConnected) return watch.disconnect();
    const at = stage.getBoundingClientRect();
    const from = local.getBoundingClientRect();
    if (!at.width || !from.width) return;
    const step = Math.min(40, (from.height - 30) / Math.max(1, nodes.length - 1));
    nodes.forEach((node, i) => {
      const to = node.getBoundingClientRect();
      const x1 = from.right - at.left;
      const y1 = from.top - at.top + from.height / 2 + (i - (nodes.length - 1) / 2) * step;
      const x2 = to.left - at.left;
      const y2 = to.top - at.top + to.height / 2;
      const mid = (x1 + x2) / 2;
      const key = CSS.escape(String(node.dataset.key));
      stage.querySelector(`path[data-link="${key}"]`)?.setAttribute("d", `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`);
      const label = /** @type {HTMLElement | null} */ (stage.querySelector(`.mnet-pill[data-link="${key}"]`));
      if (label) Object.assign(label.style, { left: `${mid}px`, top: `${(y1 + y2) / 2}px`, maxWidth: `${Math.max(0, x2 - x1 - 20)}px` });
    });
  });
  for (const el of [stage, local, ...nodes]) watch.observe(el);
}
