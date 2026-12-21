// @ts-check
// The local desktop's view of its paired machines. A selection prepares a review only.
// Each press still goes through the same Agents switch as the machine's own card.
import { h } from "../../lib/dom.js";
import { dialog } from "../lib/ui.js";
import { ICONS } from "../lib/icons.js";

/**
 * The map and the list share one selection. A link only starts pairing. The grant
 * controls belong to the Filament that issued the device, never to a map snapshot.
 * @param {typeof h} m
 * @param {{ here: string, cards: any[], snapshot: any, selected: string, list: boolean, busy: boolean,
 *   layout: (list: boolean) => void, select: (key: string) => void, refresh: () => void,
 *   link?: (target: string) => void, change?: (id: string) => void, incoming: (card: any) => { controls: HTMLElement, unlink: HTMLElement | null } | null }} io
 */
export function machinePanel(m, io) {
  const { here, snapshot, selected, list, link, change } = io;
  const cards = io.cards.slice();
  for (const node of snapshot?.nodes || []) {
    if (node.outgoing && !cards.some((c) => (c.row?.id || c.key) === node.id))
      cards.push({ key: node.id, name: node.name, row: { id: node.id }, app: null, agents: null });
  }
  /** @param {string} label @param {() => void} click @param {any} [attrs] */
  const button = (label, click, attrs = {}) => m("button", { type: "button", class: "ghost sm", onclick: click, ...attrs }, label);
  /** @param {any} c */
  const unique = (c) => cards.some((other) => c !== other && c.name === other.name) ? `${c.name} · ${c.key.slice(-8)}` : c.name;
  /** @param {any} c */
  const outgoing = (c) => snapshot?.nodes?.find((/** @type {any} */ n) => n.id === (c.row?.id || c.key))?.outgoing;
  /** @param {any} c */
  const direction = (c) => c.row ? (c.app || c.agents ? "↔" : "→") : "←";
  /** @param {string} key */
  const keyboard = (key) => (/** @type {KeyboardEvent} */ e) => {
    if (link && !e.altKey && !e.ctrlKey && !e.metaKey && !e.repeat && e.key.toLowerCase() === "l") {
      e.preventDefault();
      link(key);
    }
  };
  /** @param {string} key @param {string} name */
  const add = (key, name) => link && button("+", () => link(key), {
    class: "mnet-add", draggable: "true", "aria-label": `Link ${name}`,
    ondragstart: (/** @type {DragEvent} */ e) => e.dataTransfer?.setData("application/x-filament-link", key || "here"),
  });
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
  /** @param {string} name */
  const avatar = (name) => m("span", { class: "mnet-avatar", "aria-hidden": "true" }, Array.from(name)[0]?.toUpperCase());
  const nodes = cards.map((c) => {
    const o = outgoing(c);
    const name = unique(c);
    const state = o ? STATES[o.state] : c.row ? (c.row.ready ? "Online" : "Not checked") : c.app?.revokedAt != null ? "Revoked" : "Connects in only";
    return m("div", { class: `mnet-node${state === "Offline" || state === "Disconnected" ? " is-offline" : ""}`, ...drop(c.key) },
      m("span", { class: "mnet-edge", "aria-hidden": "true" }, direction(c)),
      m("button", { type: "button", class: "mnet-pick", "aria-label": `Inspect ${name}`, "aria-expanded": String(selected === c.key),
        onkeydown: keyboard(c.key), onclick: () => io.select(c.key === selected ? "" : c.key) },
      avatar(name), m("strong", {}, name), m("span", { class: `mmap-state${state === "Online" ? " is-up" : ""}` },
        [state, ROUTES[o?.via], details(o)].filter(Boolean).join(" · "))),
      add(c.key, name));
  });
  const c = cards.find((v) => v.key === selected);
  const o = c && outgoing(c);
  const x = c?.row;
  const grants = x?.ready ? [x.on && "Agents", x.models && "Models", x.full && "Full control"].filter(Boolean).join(", ") : "";
  const incoming = c && io.incoming(c);
  const panel = c ? m("section", { class: "mnet-inspector", tabindex: "-1", "aria-label": `Link with ${unique(c)}`,
    onkeydown: (/** @type {KeyboardEvent} */ e) => { if (e.key === "Escape") { e.stopPropagation(); io.select(""); } } },
    m("div", { class: "mmap-bar" }, m("strong", {}, `${here} ${direction(c)} ${unique(c)}`), button("×", () => io.select(""), { "aria-label": "Close inspector" })),
    incoming?.controls,
    m("div", { class: "mnet-out" },
      m("strong", {}, `${c.name} lets this machine`),
      m("div", { class: "mnet-access" },
        m("div", {}, o?.access ? access(o) : !x ? "No connection from this machine." : grants || "Permissions unknown."),
        change && x && o?.access !== "view" ? button(`Change on ${c.name}`, () => change(x.id), { disabled: o && o.state !== "online" ? "" : null }) : null)),
    incoming?.unlink) : null;
  return m("div", { class: "mnet" },
    m("div", { class: "mmap-bar" },
      m("div", { class: "rset-start" }, button("Map", () => io.layout(false), { "aria-pressed": String(!list) }), button("List", () => io.layout(true), { "aria-pressed": String(list) })),
      snapshot?.at ? m("span", { class: "mmap-state" }, `Checked ${new Date(snapshot.at).toLocaleTimeString()}`) : null,
      button(io.busy ? "Refreshing…" : "Refresh", io.refresh, { disabled: io.busy ? "" : null }),
      link ? button("Add a machine…", () => link(""), { class: "primary sm" }) : null),
    m("div", { class: "mnet-body" },
      m("div", { class: "mnet-canvas" },
        link ? m("div", { class: "mmap-note" }, "Drag + between machines, or press L on a focused machine to link.") : null,
        m("div", { class: `mnet-grid${list ? " is-list" : ""}` },
          m("div", { class: "mnet-local", ...drop("") },
            m("div", { class: "mnet-here", tabindex: link ? "0" : null, onkeydown: keyboard("") }, avatar(here), m("strong", {}, here),
              m("div", { class: "mmap-state is-up" }, ["This machine", details(snapshot?.here)].filter(Boolean).join(" · "))),
            add("", here)),
          m("div", { class: "mnet-peers" }, ...(nodes.length ? nodes : [m("div", { class: "mmap-note" }, "No other machines to show.")])))),
      panel));
}

/** @type {Record<string, string>} */
const ROUTES = { here: "Loopback", lan: "LAN", ssh: "SSH", tailnet: "Tailnet", internet: "Internet" };
/** @type {Record<string, string>} */
const STATES = { online: "Online", disconnected: "Disconnected", offline: "Offline", refused: "Sign in again", update: "Update needed", unknown: "Not checked" };
/** @type {Record<string, string>} */
const GRANTS = { agents: "Agents", copies: "Run on", models: "Models", browser: "Browser", unasked: "Without asking", codingAgents: "Coding agents", full: "Full control" };

/** @param {any} link */
function access(link) {
  const scope = link.access === "view" ? "View only" : link.access === "expired" ? "App expired" : "Full app access";
  const grants = Array.isArray(link.grants) ? link.grants.map((/** @type {string} */ k) => GRANTS[k]).filter(Boolean) : null;
  return [scope, grants ? grants.join(", ") : "Agent grants unknown"].filter(Boolean).join(" · ");
}

/** @param {any} summary */
function details(summary) {
  const a = summary?.activity;
  const r = summary?.resources;
  const info = [];
  if (a) info.push(`${a.works} working`, `${a.needs} waiting for you`);
  if (summary?.models != null) info.push(`${summary.models} model${summary.models === 1 ? "" : "s"}`);
  if (r?.cpus) info.push(`${r.cpus} CPUs${r.busyPercent != null ? ` at ${Math.round(r.busyPercent)}%` : r.load1 != null ? `, load ${r.load1}` : ""}`);
  if (r?.freeBytes != null) info.push(`${(r.freeBytes / 2 ** 30).toFixed(1)} GiB free`);
  if (r?.gpus != null) info.push(`${r.gpus} GPU${r.gpus === 1 ? "" : "s"}`);
  return info.join(" · ");
}

/** @param {any} node */
const eligible = ({ outgoing: o }) => o?.state === "online" && o.access === "full" && Array.isArray(o.grants) && !o.grants.includes("agents");

/**
 * @param {{ read: () => Promise<any>, allow?: (id: string) => Promise<boolean>, add?: () => void,
 *   h?: typeof h, dialog?: typeof dialog }} io
 */
export function openMachineMap(io) {
  const m = io.h || h;
  const body = m("div", { class: "mmap", tabindex: "-1" });
  let closed = false;
  const sheet = (io.dialog || dialog)({ title: "Machine map", body, wide: true, onClose: () => { closed = true; } });
  /** @param {string} words @param {() => void} press */
  const button = (words, press) => m("button", { type: "button", class: "ghost sm", onclick: press }, words);
  /** @param {string} words */
  const note = (words) => m("div", { class: "mmap-note" }, words);
  /** @param {string} name @param {boolean} [here] */
  const title = (name, here = false) => m("div", { class: "mmap-name" },
    m("span", { "aria-hidden": "true", html: here ? ICONS.monitor : ICONS.laptop }), name);

  /** @param {any} node */
  const label = (node) => node.sameName ? `${node.name} (${node.id})` : node.name;

  /** @param {any[]} nodes */
  function review(nodes) {
    let pending = 0;
    const back = button("Back to map", () => { if (!pending) void load(); });
    const rows = nodes.map((node) => {
      const existing = node.outgoing.grants.map((/** @type {string} */ key) => GRANTS[key]).filter(Boolean);
      const result = m("div", { role: "status", tabindex: "-1", class: "mmap-note" }, "Awaiting your approval");
      let busy = false;
      const approve = button("Allow agents", () => void send());
      approve.setAttribute("aria-label", `Allow agents on ${label(node)}`);
      async function send() {
        if (busy || closed || !io.allow) return;
        busy = true;
        pending++;
        back.disabled = true;
        approve.setAttribute("aria-disabled", "true");
        result.replaceChildren("Checking access…");
        const ok = await io.allow(node.id).catch(() => false);
        if (closed) return;
        result.replaceChildren(ok ? "Agents allowed" : "Could not confirm access. Check the machine and retry.");
        back.disabled = --pending > 0;
        busy = ok;
        if (ok && approve.ownerDocument?.activeElement === approve) result.focus();
        approve.removeAttribute("aria-disabled");
        approve.disabled = ok;
        approve.replaceChildren(ok ? "Allowed" : "Retry");
        approve.setAttribute("aria-label", `${ok ? "Allowed" : "Retry"} on ${label(node)}`);
      }
      return m("li", { class: "mmap-node" }, m("div", { class: "mmap-bar" }, title(label(node)), approve),
        note(`This computer → ${node.name} · ${ROUTES[node.outgoing.via] || "Paired"}`),
        existing.length ? note(`Existing permissions · ${existing.join(", ")}`) : null, result);
    });
    body.replaceChildren(m("div", { class: "mmap-bar" }, m("strong", {}, "Review agent access"), back),
      note("On each machine you approve, agents from this computer can start chats and run commands as you. Run on can send project copies and bring changes back. Existing permissions still apply."),
      m("ul", { class: "mmap-review" }, rows));
    body.focus();
  }

  /** @param {any} data */
  function draw(data) {
    /** @type {any[]} */
    const nodes = data.nodes.map((/** @type {any} */ node) => ({
      ...node, sameName: data.nodes.some((/** @type {any} */ other) => node.id !== other.id && node.name === other.name),
    }));
    const selected = new Set();
    const preview = button("Review links", () => {
      const choices = nodes.filter((n) => selected.has(n.id) && eligible(n));
      if (choices.length) review(choices);
    });
    preview.disabled = true;

    const choices = !!io.allow && nodes.some(eligible);
    const rows = nodes.map((node) => {
      const o = node.outgoing;
      const both = o && node.incoming.length;
      const state = o ? STATES[o.state] || "Not checked" : "Incoming only";
      const route = o?.via ? ROUTES[o.via] : null;
      const check = choices && eligible(node) ? m("input", {
        type: "checkbox", "aria-label": `Select ${label(node)} for agent access`,
        onchange: (/** @type {Event} */ e) => {
          if (/** @type {HTMLInputElement} */ (e.currentTarget).checked) selected.add(node.id);
          else selected.delete(node.id);
          preview.disabled = !selected.size;
          preview.replaceChildren(selected.size ? `Review links (${selected.size})` : "Review links");
        },
      }) : null;
      const info = details(o);
      return m("li", { class: "mmap-node" },
        m("span", { class: "mmap-arrow", "aria-hidden": "true" }, both ? "↔" : o ? "→" : "←"),
        m("div", { class: "mmap-bar" }, title(label(node)),
          m("span", { class: `mmap-state${o?.state === "online" ? " is-up" : ""}` }, [state, route, o?.connectMs != null ? `${o.connectMs} ms` : null].filter(Boolean).join(" · ")),
          check),
        o ? note(`To ${node.name} · ${o.access ? access(o) : "Access unknown"}`) : null,
        node.incoming.map((/** @type {any} */ link) => note(`From ${node.name} · ${access(link)}`)),
        info ? note(info) : null);
    });
    const stamp = new Date(data.at).toLocaleTimeString();
    const summary = details(data.here);
    const add = io.add;
    body.replaceChildren(
      m("div", { class: "mmap-bar" }, note(`Checked at ${stamp}`), button("Refresh", () => void load())),
      m("div", { class: "mmap-here" }, title(`${data.here.name} · This computer`, true), summary ? note(summary) : null),
      ...(data.incomingKnown ? [] : [note("Incoming connections could not be read.")]),
      ...(choices ? [note("Select machines to review where your agents can work. Each link needs your approval.")] : []),
      rows.length ? m("ul", { class: "mmap-tree" }, rows) : note("No machines to map. Older devices without a machine ID stay in the list."),
      m("div", { class: "mmap-bar mmap-actions" }, add ? button("Add a machine…", () => { sheet.close(); add(); }) : null, choices ? preview : null));
  }

  async function load() {
    body.replaceChildren(note("Checking connections…"));
    const data = await io.read().catch(() => null);
    if (closed) return;
    if (Array.isArray(data?.nodes) && data.here) draw(data);
    else body.replaceChildren(note("The machine map could not be read."), button("Retry", () => void load()));
    body.focus();
  }
  void load();
  return sheet;
}
