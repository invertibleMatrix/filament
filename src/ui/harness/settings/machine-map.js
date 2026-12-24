// @ts-check
// Settings › Machines: this computer and the machines linked with it, as a map or a list, and an inspector of one link.
import { h } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { kbd, pill, segments, switchRow, words } from "../lib/parts.js";
import { gaugePlace } from "./machine-gauges.js";

/**
 * A thing a linked machine may do here, as the inspector switches it.
 * @typedef {{ id: string, label: string, sub?: string, on: boolean, title: string, name: string, disabled?: boolean, onChange: (on: boolean) => void }} Lets
 * @typedef {{ key: string, name: string, app: any, agents: any, row: any }} Card
 * @typedef {{ lets: Lets[], notes: any[], unlink: HTMLElement | null, you?: boolean }} Incoming
 */

/**
 * The map and the list share one selection. A link only starts pairing. The switches belong to the Filament that issued
 * the device, never to a map snapshot. `enter` opens where another machine's code is typed. `loads`: how loaded each
 * machine is now, by its id, this one's under `local`; null where no app is there to read them.
 * @param {typeof h} m
 * @param {{ here: string, elsewhere?: boolean, cards: Card[], snapshot: any, selected: string, list: boolean, busy: boolean, now?: () => number,
 *   layout: (list: boolean) => void, select: (key: string) => void, refresh: () => void, notes?: any[], remote?: string,
 *   tailnet?: { shown: boolean, name: string, toggle: () => void } | null,
 *   loads?: Record<string, import("./machine-gauges.js").LoadView> | null,
 *   link?: (target: string) => void, enter?: () => void, change?: (id: string) => void, incoming: (card: Card) => Incoming | null }} io
 */
export function machinePanel(m, io) {
  const { here, snapshot, selected, list, link, change, enter } = io;
  const cards = io.cards.slice();
  for (const node of snapshot?.nodes || []) {
    if (node.outgoing && !cards.some((c) => (c.row?.id || c.key) === node.id))
      cards.push({ key: node.id, name: node.name, row: { id: node.id }, app: null, agents: null });
  }
  /** @param {Card} c */
  const unique = (c) => cards.some((other) => c !== other && c.name === other.name) ? `${c.name} · ${c.key.slice(-8)}` : c.name;
  /** @param {Card} c */
  const nodeOf = (c) => snapshot?.nodes?.find((/** @type {any} */ n) => n.id === (c.row?.id || c.key));
  /** @param {Card} c */
  const arrow = (c) => c.row ? (c.app || c.agents ? "↔" : "→") : "←";
  /** @param {Card} c */
  const stateOf = (c) => {
    const o = nodeOf(c)?.outgoing;
    if (o) return STATES[o.state];
    if (c.row) return c.row.ready ? "Online" : "Not checked";
    return c.app?.revokedAt != null ? "Revoked" : "";
  };
  /** @param {Card} c */
  const seenAt = (c) => Math.max(0, Number(c.app?.lastSeenAt) || 0, Number(c.agents?.lastSeenAt) || 0);
  /** @param {Card} c */
  const status = (c) => {
    const state = stateOf(c);
    const a = nodeOf(c)?.outgoing?.activity;
    if (state === "Online") return a ? `Online · ${a.needs ? `${a.needs} need${a.needs === 1 ? "s" : ""} you` : a.works ? `${a.works} running` : "idle"}` : "Online";
    const at = seenAt(c);
    const seen = at ? `seen ${agoWords((io.now || Date.now)() - at)}` : "";
    return state ? [state, state === "Offline" && seen].filter(Boolean).join(" · ") : at ? `Last ${seen}` : "Not seen yet";
  };
  /** What a link lets either side do, shortest first said. @param {Card} c */
  const linkWords = (c) => {
    const o = nodeOf(c)?.outgoing;
    const held = new Set([...(o?.grants || []), ...Object.entries(c.agents?.grants || {}).filter(([, on]) => on === true).map(([k]) => k)]);
    if (c.row?.on) held.add("agents");
    if (c.row?.models) held.add("models");
    if (c.row?.full) held.add("full");
    if (!c.row) return "connects in only";
    if (held.has("full")) return "Full control";
    return LINK_WORDS.filter(([k]) => held.has(k) || (k === "agents" && held.has("copies"))).map(([, w]) => w).join(" · ") || (o?.access === "view" ? "View only" : "Opens it here");
  };
  /** @param {string} key */
  const keyboard = (key) => (/** @type {KeyboardEvent} */ e) => {
    if (link && !e.altKey && !e.ctrlKey && !e.metaKey && !e.repeat && e.key.toLowerCase() === "l") {
      e.preventDefault();
      link(key);
    }
  };
  /** @param {string} key @param {string} name */
  const add = (key, name) => link && m("button", {
    type: "button", class: "mnet-add", draggable: "true", "aria-label": `Link ${name}`, title: `Link ${name}: press, or drag to another machine`, onclick: () => link(key),
    ondragstart: (/** @type {DragEvent} */ e) => e.dataTransfer?.setData("application/x-filament-link", key || "here"),
  }, "+");
  /** @param {string} key */
  const drop = (key) => ({
    ondragover: (/** @type {DragEvent} */ e) => {
      if (link && e.dataTransfer?.types.includes("application/x-filament-link")) e.preventDefault();
    },
    ondrop: (/** @type {DragEvent} */ e) => {
      const from = e.dataTransfer?.getData("application/x-filament-link");
      if (!link || !from) return;
      e.preventDefault();
      if (from === "here" && key) link(key);
      else if (!key && cards.some((c) => c.key === from)) link(from);
    },
  });
  /** @param {string} name @param {string} hue */
  const mark = (name, hue) => m("span", { class: "pt-tile", style: `--tile:${hue}`, "aria-hidden": "true" }, Array.from(name)[0]?.toUpperCase());
  /** @param {string} name @param {string} hue @param {string} state @param {string} dot */
  const head = (name, hue, state, dot) => m("span", { class: "mnet-head" }, mark(name, hue),
    m("span", { class: "mnet-names" }, m("strong", {}, name),
      m("span", { class: "mnet-state" }, m("i", { class: `mnet-dot${dot}`, "aria-hidden": "true" }), state)));
  /** @param {any} summary @param {boolean} [own] */
  const facts = (summary, own) => {
    const said = [SYSTEMS[summary?.system] || "", (summary?.agents || []).join(", "), own && summary?.activity?.works ? `${summary.activity.works} chat${summary.activity.works === 1 ? "" : "s"} running` : ""].filter(Boolean).join(" · ");
    return said ? m("span", { class: "mnet-facts", title: measures(summary) || null }, said) : null;
  };
  /** How loaded a machine is, on its card, while it answers. @param {string} id @param {boolean} up */
  const gauges = (id, up) => (io.loads && up ? gaugePlace(m, id, io.loads[id]) : null);
  const hereState = io.elsewhere ? "The machine you view" : "This machine";
  const order = cards.slice().sort((a, b) => Number(!a.row) - Number(!b.row));
  const quiet = (/** @type {Card} */ c) => !c.row || ["Offline", "Disconnected"].includes(stateOf(c));
  const map = m("div", { class: "mnet-stage" },
    svgLinks(order.map((c) => ({ key: c.key, on: c.key === selected, quiet: quiet(c) }))),
    m("div", { class: "mnet-grid" },
      m("div", { class: "mnet-local", tabindex: link ? "0" : null, onkeydown: keyboard(""), ...drop("") },
        head(here, "var(--color-sys-indigo)", hereState, " is-up"), facts(snapshot?.here, true), gauges("local", true), add("", here)),
      m("div", { class: "mnet-peers" }, ...order.map((c) => {
        const name = unique(c);
        const off = quiet(c) && stateOf(c) !== "Online";
        return m("div", { class: `mnet-node${off ? " is-offline" : ""}${selected === c.key ? " is-selected" : ""}`, "data-key": c.key, ...drop(c.key) },
          m("button", { type: "button", class: "mnet-pick", "data-pick": c.key, "aria-label": `Inspect ${name}`, "aria-expanded": String(selected === c.key),
            onkeydown: keyboard(c.key), onclick: () => io.select(c.key === selected ? "" : c.key) },
          head(name, off ? "var(--color-sys-gray)" : "var(--color-sys-purple)", status(c), stateOf(c) === "Online" ? " is-up" : ""), facts(nodeOf(c)?.outgoing)),
          gauges(c.row?.id || c.key, stateOf(c) === "Online"), add(c.key, name));
      }))),
    ...order.map((c) => m("span", { class: `mnet-pill${c.key === selected ? " is-selected" : ""}`, "data-link": c.key }, linkWords(c))));
  followLinks(map);

  const rows = order.map((c) => m("button", { type: "button", class: "mnet-row", "data-pick": c.key, "aria-label": `Inspect ${unique(c)}`, "aria-expanded": String(selected === c.key),
    onclick: () => io.select(c.key === selected ? "" : c.key), onkeydown: keyboard(c.key) },
  m("span", { "aria-hidden": "true" }, arrow(c)), m("span", { class: "pt-grow" }, m("b", {}, unique(c)), ` · ${linkWords(c).toLowerCase()}`), m("span", { class: "mnet-row-state" }, status(c)), m("span", { "aria-hidden": "true" }, "›")));
  const asList = m("div", { class: "mnet-list" },
    m("div", { class: "mnet-card" }, m("div", { class: "mnet-card-head", tabindex: link ? "0" : null, onkeydown: keyboard("") }, head(here, "var(--color-sys-indigo)", hereState, " is-up")), ...rows));

  const c = cards.find((v) => v.key === selected);
  const tail = io.tailnet;
  return m("div", { class: `mnet${list ? " is-list" : ""}` },
    m("div", { class: "mnet-bar" },
      m("h2", { class: "mnet-title" }, "Machines"),
      segments(m, { label: "Show machines as", value: list ? "list" : "map", options: [{ id: "map", label: "Map" }, { id: "list", label: "List" }], onChange: (id) => io.layout(id === "list") }),
      m("span", { class: "pt-grow" }),
      snapshot?.at ? m("span", { class: "mnet-checked" }, `Checked ${new Date(snapshot.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`) : null,
      pill(m, io.busy ? "Refreshing…" : "Refresh", io.refresh, { class: "is-ghost mnet-refresh", disabled: io.busy }),
      link ? pill(m, [m("span", { "aria-hidden": "true" }, "+"), m("span", {}, "Add", m("span", { class: "mnet-long" }, " a machine…"))], () => link(""), { class: "mnet-link-new", label: "Add a machine…" }) : null),
    m("div", { class: "mnet-body" },
      m("div", { class: "mnet-canvas" },
        m("div", { class: "mnet-chips" },
          tail ? m("span", { class: "pt-chip is-line" }, tail.shown ? tail.name : "Tailnet name hidden", " · ",
            m("button", { type: "button", class: "mnet-word", "aria-label": tail.shown ? "Hide tailnet" : "Show tailnet", "aria-expanded": String(tail.shown), onclick: tail.toggle }, tail.shown ? "Hide" : "Show")) : null,
          link ? m("span", { class: "pt-chip is-line mnet-hint" }, "Drag + to link · ", kbd(m, "L"), " links from the focused machine") : null,
          ...(io.notes || [])),
        order.length ? map : m("div", { class: "mnet-alone" }, head(here, "var(--color-sys-indigo)", hereState, " is-up"), m("p", {}, "No other machine is linked yet.")),
        order.length ? asList : null,
        io.remote ? m("a", { class: "mnet-remote", href: io.remote }, "Remote access and network settings") : null),
      c ? inspector(c) : null));

  /** @param {Card} c */
  function inspector(c) {
    const o = nodeOf(c)?.outgoing;
    const x = c.row;
    const own = io.incoming(c);
    const name = unique(c);
    const there = io.elsewhere ? here : "this machine";
    const mine = io.elsewhere ? here : "This machine";
    const grants = new Set(o?.grants || (x?.ready ? [x.on && "agents", x.models && "models", x.full && "full"].filter(Boolean) : []));
    const known = o ? Array.isArray(o.grants) : !!x?.ready;
    /** @param {boolean} on */
    const saying = (on) => THERE_WORDS.filter(([k]) => (grants.has(k) || (k === "agents" && grants.has("copies")) || (grants.has("full") && k !== "models")) === on).map(([, w]) => w).join(" · ");
    const may = saying(true);
    const mayNot = saying(false);
    return m("section", { class: "mnet-inspector", tabindex: "-1", "aria-label": `Link with ${name}`,
      onkeydown: (/** @type {KeyboardEvent} */ e) => { if (e.key === "Escape") { e.stopPropagation(); io.select(""); } } },
    m("div", { class: "mnet-inspector-head" }, m("h3", {}, `${here} ${arrow(c)} ${name}`),
      m("button", { type: "button", class: "pt-x", "aria-label": "Close inspector", html: ICONS.x, onclick: () => io.select("") })),
    own ? m("div", { class: "pt-h" }, `${mine} lets ${name}${own.you ? " (this device)" : ""}`) : null,
    own && (own.lets.length || own.notes.length) ? m("div", { class: "pt-grp" },
      ...own.lets.map((r) => switchRow(m, { label: r.label, sub: r.sub, on: r.on, disabled: r.disabled, onChange: r.onChange, name: r.name, title: r.title, attrs: { "data-grant": r.id } })),
      ...own.notes.map((n) => m("div", { class: "pt-r" }, ...n))) : null,
    m("div", { class: "pt-h" }, `${c.name} lets ${there}`),
    m("div", { class: "pt-grp" },
      !x ? m("div", { class: "pt-r" }, m("span", { class: "pt-faint", "aria-hidden": "true" }, "—"), words(m, m("span", { class: "mnet-none" }, `Nothing: ${there} has no link to it`)))
        : o?.access === "view" ? m("div", { class: "pt-r" }, m("span", { class: "mnet-yes", "aria-hidden": "true" }, "✓"), words(m, "View it, read-only"))
          : o?.state === "refused" ? m("div", { class: "pt-r" }, words(m, m("span", { class: "mnet-none" }, `${c.name} signed ${there} out. Make a code there, then enter it here.`)),
            enter ? pill(m, "Pair again…", enter, { label: `Pair again with ${c.name}` }) : null)
          : !known ? m("div", { class: "pt-r" }, words(m, m("span", { class: "mnet-none" }, `Not known until ${c.name} answers`)))
            : [may ? m("div", { class: "pt-r" }, m("span", { class: "mnet-yes", "aria-label": "Allowed:" }, "✓"), words(m, sentence(may))) : null,
              mayNot ? m("div", { class: "pt-r" }, m("span", { class: "pt-faint", "aria-label": "Not allowed:" }, "—"), words(m, m("span", { class: "mnet-none" }, sentence(mayNot)))) : null],
      change && x && o?.access !== "view" && o?.state !== "refused" ? m("div", { class: "pt-r" }, m("span", { class: "pt-grow pt-d" }, `Set on ${c.name}`),
        pill(m, `Change on ${c.name} ↗`, () => change(x.id), { class: "is-ghost", label: `Change on ${c.name}`, disabled: !!o && o.state !== "online" })) : null),
    own?.unlink ? m("div", { class: "mnet-unlink" }, own.unlink) : null);
  }
}

/** @type {Record<string, string>} */
const ROUTES = { here: "Loopback", lan: "LAN", ssh: "SSH", tailnet: "Tailnet", internet: "Internet" };
/** @type {Record<string, string>} */
const STATES = { online: "Online", disconnected: "Disconnected", offline: "Offline", refused: "Sign in again", update: "Update needed", unknown: "Not checked" };
/** @type {Record<string, string>} */
const SYSTEMS = { win32: "Windows", darwin: "macOS", linux: "Linux" };
/** A link's label: each grant in two words. */
const LINK_WORDS = [["agents", "Run chats"], ["codingAgents", "Coding agents"], ["models", "Models"], ["unasked", "Without asking"]];
/** What another machine lets this one do, as its inspector says it. */
const THERE_WORDS = [["agents", "run chats there"], ["codingAgents", "use its coding agents"], ["models", "models and keys"], ["unasked", "without asking"], ["full", "full control"]];
/** @param {string} s */
const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Whether the left bar says a machine is overloaded (lib/overload-card.js): under them all. @param {import("../lib/config-rows.js").ConfigKit} kit */
export const overloadRow = (kit) => kit.field("ui.desk.overload", { label: "Say when a machine is overloaded", desc: "A card in the left bar when memory, CPUs or a disk run out while chats work there, with the chats to move away." });

/** How long ago, in a few words. @param {number} ms */
export const agoWords = (ms) => {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const hrs = Math.floor(m / 60);
  return hrs < 48 ? `${hrs} h ago` : `${Math.floor(hrs / 24)} days ago`;
};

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

/** The links' lines, their places set by `followLinks`. @param {{ key: string, on: boolean, quiet: boolean }[]} links */
function svgLinks(links) {
  const doc = /** @type {any} */ (globalThis).document;
  if (!doc?.createElementNS) return null;
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "mnet-links");
  svg.setAttribute("aria-hidden", "true");
  for (const l of links.slice().sort((a, b) => Number(a.on) - Number(b.on))) {
    const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("data-link", l.key);
    path.setAttribute("class", `${l.on ? "is-selected" : ""}${l.quiet ? " is-quiet" : ""}`.trim());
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
