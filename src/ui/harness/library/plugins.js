// @ts-check
// Library › Plugins & Connectors (HarnessV4_SpacesPlugins_Plan B5, the Designer's §6 D; Library › Plugins and Library ›
// Connectors until the owner's of 11-09: a plugin brings connectors with its skills, commands and scripts, and a
// connector is an MCP server alone). Three tabs since Product's Library redesign of 12-10, each with its own address
// (router.js LIBRARY_PARTS) and its own buttons by the title. Connectors: yours and your plugins', with Show for
// (settings/mcp-servers.js) — a plugin's own among them, opening its sheet —, Import from other apps… and Add connector
// by the title. Plugins: Show for a place, and the plugins installed here at it, each with what it brings, an update
// that waits for you and its Where button; those that bring only connectors named under them, their connectors standing
// for them under Connectors; then On this computer, the plugins your other apps have that you could add, its See
// them a way to them; Get plugins by the title. Get plugins (library/get-plugins.js), drawn when first shown: where
// plugins come from, each source's plugins as cards with Add…. A tab picked shows at once and is written in the address
// as the page's own move (a press pushes it, so Back returns to the tab before; a setup moving to Connectors replaces
// it), never through the router, which would close a sheet over it; an address that names another tab of the page on
// screen shows it in place (`show`, library/page.js). No Settings page: a plugin is turned on from its Where button or
// its sheet, for all chats, a Space or a project.
import { h, morphChildren } from "../../lib/dom.js";
import { api } from "../lib/api.js";
import { ICONS } from "../lib/icons.js";
import { button } from "../lib/ui.js";
import { parseRoute, routeFor } from "../lib/router.js";
import { countWords } from "../lib/mcp-list.js";
import { tileLetters } from "../lib/connector-pick.js";
import { changeWords, showFor } from "../lib/show-for.js";
import { pluginItem, whereButton, whereButtonWords } from "../lib/where.js";
import { renderMcpServers } from "../settings/mcp-servers.js";
import { tablistKeys } from "../widgets/kit.js";
import { LOCAL, addableWords, renderGetPlugins } from "./get-plugins.js";
import { bringsChips, connectorOnly, pluginSheet, runnableHooks } from "./plugin-sheet.js";

/** @typedef {"connectors" | "plugins" | "store"} PluginTab */
/** The page's tabs, in order, each with the part of the address that names it (router.js LIBRARY_PARTS). */
export const PLUGIN_TABS = Object.freeze(/** @type {{ id: PluginTab, label: string, part: string }[]} */ ([
  { id: "connectors", label: "Connectors", part: "connectors" },
  { id: "plugins", label: "Plugins", part: "installed-plugins" },
  { id: "store", label: "Get plugins", part: "get-plugins" },
]));

/**
 * The tab an address opens: its part's; a plugin's own (`#/library/plugins/<id>`), Plugins, its sheet over it; the
 * page's own and the left bar's, Connectors.
 * @param {{ part?: string, scope?: string }} at @returns {PluginTab}
 */
export function tabOf(at) {
  const named = PLUGIN_TABS.find((t) => t.part === at.part);
  return named ? named.id : at.scope ? "plugins" : "connectors";
}

/**
 * @param {HTMLElement} body
 * @param {{ onToast?: (msg: string, kind?: string) => void, open?: string | null, onSetUp?: (place: string, plugin: string, title: string) => void,
 *   tab?: PluginTab, acts?: HTMLElement, connectors?: { start?: string | null, finish?: { plugin: string, title: string } | null } }} [cb]
 *   `open`: an installed plugin whose sheet opens with the page (`#/library/plugins/<id>`: a connector's row's Open
 *   <plugin>); `onSetUp`: where a plugin's setup goes on — by default the Connectors tab on its place; `tab`: the tab
 *   the page opens on (`tabOf`); `acts`: the title row, where each tab's buttons go; `connectors`: the Connectors tab
 *   on a place (`start`: "project:<id>", a Space's or a project's door), with a plugin's setup open (`finish`)
 * @returns {{ show: (tab: PluginTab, o?: { open?: string | null }) => void }}  another tab of the page on screen, shown
 *   in place, a plugin's sheet opened over it (an address of the page's own, read by library/page.js)
 */
export function renderPlugins(body, cb = {}) {
  const toast = cb.onToast || (() => {});
  const serversEl = h("div", { class: "plg-servers" });
  const installedEl = h("div", { class: "plg-installed" });
  /** The Plugins tab's On this computer card (mock 19), drawn once what is found is read. */
  const localEl = h("div", { class: "plg-local" });
  /** The place the Plugins tab shows: "all", or `project:<id>` (Show for, the owner's call 2 of 12-10). */
  let shownAt = "all";
  const lens = showFor({ gets: "your plugins", onToast: toast, onPick: (at) => { shownAt = at; void readInstalled(); } });
  const panes = /** @type {Record<PluginTab, HTMLElement>} */ ({
    connectors: h("div", { class: "plg-pane plg-connectors", role: "tabpanel", "aria-label": "Connectors", "data-pane": "connectors" }, serversEl),
    plugins: h("div", { class: "plg-pane plg-plugins", role: "tabpanel", "aria-label": "Plugins", "data-pane": "plugins" }, h("div", { class: "plg-toolbar" }, lens.el), lens.strip, installedEl, localEl),
    store: h("div", { class: "plg-pane plg-store", role: "tabpanel", "aria-label": "Get plugins", "data-pane": "store" }),
  });
  const store = renderGetPlugins(panes.store, { open: (o) => open(o), onToast: toast, onFound: (f) => paintLocal(f) });
  /** Each tab's count, blank until its list is read: the connectors here, the plugins installed. */
  const counts = /** @type {Record<PluginTab, HTMLElement>} */ ({
    connectors: h("span", { class: "lib-tab-n", hidden: "" }),
    plugins: h("span", { class: "lib-tab-n", hidden: "" }),
    store: h("span", { class: "lib-tab-n", hidden: "" }),
  });
  /** The Connectors tab's mark where connectors in the list shown do not work, its words on hover. */
  const broken = h("span", { class: "lib-tab-dot", hidden: "" });
  const tabBtns = PLUGIN_TABS.map((t) => h("button", { class: "lib-tab", type: "button", role: "tab", "data-tab": t.id, "aria-selected": "false", tabindex: "-1", onclick: () => go(t.id) }, t.label, counts[t.id], t.id === "connectors" ? broken : null));
  /** A tab moved to by its keys: shown as a press shows it, the focus on it (the review of 12-10). @param {string} id */
  const keyTo = (id) => { go(/** @type {PluginTab} */ (id)); tabBtns[PLUGIN_TABS.findIndex((t) => t.id === id)]?.focus(); };
  body.replaceChildren(h("div", { class: "lib-tabs plg-tabs", role: "tablist", "aria-label": "Plugins & Connectors", onkeydown: tablistKeys(() => PLUGIN_TABS, () => shown, keyTo) }, ...tabBtns), panes.connectors, panes.plugins, panes.store);
  /** The tab shown. @type {PluginTab} */
  let shown = "connectors";

  /** @param {PluginTab} tab @param {number | null} n */
  const count = (tab, n) => {
    counts[tab].toggleAttribute("hidden", n == null);
    counts[tab].replaceChildren(...(n == null ? [] : [String(n)]));
  };
  /**
   * The Plugins tab's list is behind the Connectors tab's: that list was drawn again since this one was read — a
   * plugin's connector switched off there is the plugin off at that place (the review of 12-10: each tab kept what it had
   * read). It is read again as it shows; a tab shown with nothing new reads nothing.
   */
  let pluginsBehind = false;
  /**
   * A tab shown, its buttons by the title, a plugin's sheet opened over it.
   * @param {PluginTab} tab @param {{ open?: string | null }} [o]
   */
  function show(tab, o = {}) {
    if (tab === "plugins" && pluginsBehind) void readInstalled();
    shown = tab;
    PLUGIN_TABS.forEach((t, i) => {
      tabBtns[i].classList.toggle("on", t.id === tab);
      tabBtns[i].setAttribute("aria-selected", t.id === tab ? "true" : "false");
      tabBtns[i].setAttribute("tabindex", t.id === tab ? "0" : "-1");
      panes[t.id].toggleAttribute("hidden", t.id !== tab);
    });
    paintActs();
    // What is found on this computer is read once, when Plugins or Get plugins is first shown.
    if (tab === "store") store.show();
    if (tab === "plugins") store.found().catch(() => {});
    if (o.open) open({ id: o.open });
  }
  /**
   * A tab the person or the page moves to: shown at once, and written in the address while the address is this page's —
   * a press pushed (Back returns to the tab before), the page's own move replaced.
   * @param {PluginTab} tab @param {{ replace?: boolean }} [o]
   */
  function go(tab, o = {}) {
    show(tab);
    const loc = /** @type {any} */ (globalThis).location;
    const here = loc ? parseRoute(loc.hash) : null;
    const want = routeFor("library", { page: /** @type {any} */ (PLUGIN_TABS.find((t) => t.id === tab)).part });
    if (here?.kind !== "library" || here.page !== "plugins" || loc.hash === want) return;
    const hist = /** @type {any} */ (globalThis).history;
    if (o.replace) hist?.replaceState?.(null, "", want);
    else hist?.pushState?.(null, "", want);
  }
  /** The title row's buttons for the tab shown: Import and Add on Connectors, for the place its list shows; Get plugins on Plugins. */
  function paintActs() {
    if (!cb.acts) return;
    const list = servers?.list() || null;
    cb.acts.replaceChildren(...(shown === "connectors"
      ? [
          button({ label: "Import from other apps…", variant: "outline", size: "sm", icon: "download", writes: true, onClick: () => servers?.list()?.importApps() }),
          button({ label: list?.addWords() || "Add connector", variant: "default", size: "sm", icon: "plus", writes: true, onClick: () => servers?.list()?.add() }),
        ]
      : shown === "plugins" ? [button({ label: "Get plugins", variant: "default", size: "sm", icon: "shoppingBag", onClick: () => go("store") })] : []));
  }

  /**
   * The plugins' rows the connectors' list drew last, null before its first draw: where they move — a plugin removed
   * from a place there, another place picked — the plugins installed here are read again, where each is on with them;
   * any other draw while Plugins is not shown leaves it behind (`pluginsBehind`).
   * @type {string | null}
   */
  let pluginRows = null;
  /** @type {ReturnType<typeof renderMcpServers> | null} */
  let servers = null;
  /** Which connectors part is the page's now, by the count of those made: one made before it, still reading, draws nothing here. */
  let made = 0;
  /**
   * The connectors part, on a place (`start`: "project:<id>", else All chats), with a plugin's setup open there.
   * @param {string | null} start @param {{ plugin: string, title: string } | null} finish
   */
  const paintServers = (start, finish) => {
    pluginRows = null;
    const mine = ++made;
    servers = renderMcpServers(serversEl, {
      onToast: toast, start, finish,
      // Add and Import are by the title, for the place the list shows.
      onList: () => { if (mine === made) paintActs(); },
      // A plugin installed from Add connector's Add… goes on to its setup here, as one installed from its own sheet.
      setUp: (place, plugin, title) => (cb.onSetUp || setUp)(place, plugin, title),
      // A plugin's connector opens its sheet here, over this page.
      openPlugin: (id) => open({ id }),
      onRows: (rows, held) => {
        // A part made over it — a plugin's setup on another place — answers for the tab now (the review of 12-10: a late
        // answer of the one before set the tab's count for the place it had left).
        if (mine !== made) return;
        const now = rows.filter((r) => r.plugin).map((r) => `${r.plugin} ${r.name}`).join("\n");
        if (pluginRows !== null && now !== pluginRows) void readInstalled();
        else if (pluginRows !== null && shown !== "plugins") pluginsBehind = true;
        pluginRows = now;
        // A switch left for a server that is gone is no connector.
        count("connectors", rows.filter((r) => !r.orphan).length + held.length);
        const bad = countWords(rows, null, Date.now()).find((p) => p.cls === "bad");
        broken.toggleAttribute("hidden", !bad);
        broken.setAttribute("title", bad?.text || "");
        paintActs();
      },
    });
    paintActs();
  };
  /**
   * A plugin with a server over the web, installed or turned on at a place: the Connectors tab on that place, its setup
   * open — a sign-in, a test — (the Designer's of 10-26).
   * @param {string} place @param {string} plugin @param {string} title
   */
  const setUp = (place, plugin, title) => {
    go("connectors", { replace: true });
    paintServers(place === "all" ? null : place, { plugin, title });
  };
  /** @param {{ from?: string, name?: string, id?: string }} o */
  const open = (o) => pluginSheet({ ...o, onToast: toast, onDone: () => { void readInstalled(); servers?.refresh(); store.refresh(); }, onSetUp: cb.onSetUp || setUp, onConnectors: () => go("connectors") });

  /**
   * The Plugins tab's On this computer card (mock 19): the plugins your other apps have that you could add here,
   * See them a way to them under Get plugins; none where there are none.
   * @param {any} f  what was found
   */
  function paintLocal(f) {
    const words = addableWords(f);
    localEl.replaceChildren(...(words
      ? [h("div", { class: "plg-local-card" },
          h("span", { class: "plg-tile", "aria-hidden": "true", html: ICONS.monitor }),
          h("div", { class: "plg-local-words" }, h("b", {}, "On this computer"), h("p", {}, words)),
          button({ label: "See them", variant: "outline", size: "sm", onClick: () => { go("store"); store.pick(LOCAL); } }))]
      : []));
  }

  /**
   * The Plugins tab at the place Show for shows (mock 19): a row per plugin — its letter tile, name, version, an update
   * that waits for you, its words, what it brings with whether its hooks run, its Where button and the way to its sheet
   * —, drawn in place, so a Where popover stays open over the draw its own write asks for. A plugin that brings only
   * connectors is named under the rows, not listed: its connectors stand for it under Connectors, on or off.
   */
  async function readInstalled() {
    pluginsBehind = false;
    const want = shownAt;
    /** @type {any[]} */
    let list;
    try {
      list = (await api(`/plugins/installed?place=${encodeURIComponent(want)}`))?.plugins || [];
    } catch (/** @type {any} */ e) {
      if (want === shownAt) morphChildren(installedEl, [h("p", { class: "spc-missing", "data-key": "failed" }, String(e?.message || e))]);
      return;
    }
    if (want !== shownAt) return;
    const rows = list.filter((p) => !connectorOnly(p));
    const only = list.filter((p) => connectorOnly(p));
    count("plugins", rows.length);
    if (want !== "all") lens.say(changeWords(list.flatMap((p) => (p.on || []).filter((/** @type {any} */ x) => x.place === want).map((/** @type {any} */ x) => ({ name: p.title || p.name, on: !!x.on, plugin: true })))));
    /** A plugin named by its connectors: its sheet a press away, an update that waits said. @param {any} p */
    const named = (p) => h("span", { class: "plg-only-name" }, h("button", { class: "plg-link", type: "button", title: `Open ${p.title || p.name}'s sheet`, onclick: () => open({ id: p.id }) }, p.title || p.name), ...(p.pending ? [" (an update waits)"] : []));
    /** @param {any[]} ps @param {(many: boolean) => any[]} rest */
    const line = (ps, rest) => h("p", { class: "plg-hint plg-only" }, ...ps.flatMap((p, i) => [...(i ? [i === ps.length - 1 ? " and " : ", "] : []), named(p)]), ...rest(ps.length > 1));
    morphChildren(installedEl, [
      ...(rows.length
        ? [h("div", { class: "plg-items", "data-key": "rows" }, ...rows.map(rowEl))]
        : [h("p", { class: "plg-quiet", "data-key": "none" }, list.length ? "No plugin here brings more than connectors." : "No plugins yet. Get plugins finds them on this computer and in the marketplaces.")]),
      ...(only.length
        ? [line(only, (many) => [` bring${many ? "" : "s"} only a connector, so ${many ? "they're" : "it's"} under `, h("button", { class: "plg-link", type: "button", onclick: () => go("connectors") }, "Connectors"), "."])]
        : []),
    ]);
  }

  /** An installed plugin's row (mock 19). @param {any} p */
  function rowEl(p) {
    const title = String(p.title || p.name);
    const own = (p.on || []).find((/** @type {any} */ x) => x.place === shownAt);
    const look = whereButtonWords("plugin", { on: !!p.here?.on, set: own ? !!own.on : null, others: (p.on || []).filter((/** @type {any} */ x) => x.place !== "all"), chats: Number(p.chats?.on) || 0 }, shownAt);
    // Its hooks as they run where the row shows it on; where it is not on there, whether they run anywhere it is.
    const hooks = !runnableHooks(p.parts?.hooks).length ? null : p.here?.on ? !!p.here.hooks : (p.on || []).some((/** @type {any} */ x) => x.on && x.hooks);
    const chips = bringsChips(p, hooks);
    const openIt = () => open({ id: p.id });
    return h("div", {
      class: "plg-item", "data-key": `plugin:${p.id}`, "data-plugin": p.id,
      // A press on the row opens its sheet, as its name does; not one on its buttons.
      onclick: (/** @type {any} */ e) => { if (!e?.target?.closest?.("button, .plg-ctl")) openIt(); },
    },
      h("span", { class: "plg-tile", "aria-hidden": "true" }, tileLetters(title)),
      h("div", { class: "plg-item-main" },
        h("div", { class: "plg-item-head" },
          h("button", { class: "plg-item-name", type: "button", onclick: openIt }, title),
          ...(p.version ? [h("span", { class: "plg-version" }, p.version)] : []),
          ...(p.pending ? [h("span", { class: "plg-badge", title: `Version ${p.pending.version || p.pending.sha} changes what runs: ${p.pending.words}` }, "Update waiting")] : [])),
        ...(p.description ? [h("div", { class: "plg-item-desc", title: p.description }, p.description)] : []),
        ...(chips.length ? [h("div", { class: "plg-brings" }, ...chips.map((c) => h("span", { class: "plg-brings-chip" }, c)))] : [])),
      h("div", { class: "plg-ctl", "data-key": "ctl" },
        // Its connectors go on or off with it: the Connectors tab, its count and its mark too (the review of 12-10).
        whereButton(pluginItem(p.id, title), look, { shown: shownAt, onChange: () => { void readInstalled(); servers?.refresh(); }, onToast: toast }),
        button({ icon: "chevronRight", size: "icon-sm", variant: "ghost", title: `Open ${title}`, key: "open", onClick: openIt })));
  }

  paintServers(cb.connectors?.start || null, cb.connectors?.finish || null);
  // All chats at once; the places behind it, for Show for's menu.
  lens.start(null);
  // Opened at a plugin from a connector's row: its sheet, over the page.
  show(cb.tab || "connectors", { open: cb.open || null });
  return { show };
}
