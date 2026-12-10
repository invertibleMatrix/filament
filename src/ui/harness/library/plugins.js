// @ts-check
// Library › Plugins & Connectors (HarnessV4_SpacesPlugins_Plan B5, the Designer's §6 D; Library › Plugins and Library ›
// Connectors until the owner's of 11-09: a plugin brings connectors with its skills, commands and scripts, and a
// connector is an MCP server alone). Three tabs since Product's Library redesign of 12-10, each with its own address
// (router.js LIBRARY_PARTS) and its own buttons by the title. Connectors: yours and your plugins', with Show for
// (settings/mcp-servers.js) — a plugin's own among them, opening its sheet —, Import from other apps… and Add connector
// by the title. Plugins: Show for a place, and the plugins installed here at it, each with what it brings, an update
// that waits for you and its Where button; those that bring only connectors named under them, their connectors standing
// for them under Connectors; Get plugins by the title. Get plugins, read when first shown: what Claude Code and Codex
// have on this computer, each with Add…, which opens the install sheet and installs nothing on the press; then where
// more come from: Claude Code's marketplaces, Anthropic's directory, Codex's, and the marketplaces you add, searched,
// each plugin with Add…. A tab picked shows at once and is written in the address as the page's own move (a press
// pushes it, so Back returns to the tab before; a setup moving to Connectors replaces it), never through the router,
// which would close a sheet over it; an address that names another tab of the page on screen shows it in place
// (`show`, library/page.js). No Settings page: a plugin is turned on from its Where button or its sheet, for all chats,
// a Space or a project.
import { h, morphChildren } from "../../lib/dom.js";
import { api } from "../lib/api.js";
import { button, confirmDialog } from "../lib/ui.js";
import { parseRoute, routeFor } from "../lib/router.js";
import { countWords } from "../lib/mcp-list.js";
import { tileLetters } from "../lib/connector-pick.js";
import { changeWords, showFor } from "../lib/show-for.js";
import { pluginItem, whereButton, whereButtonWords } from "../lib/where.js";
import { renderMcpServers } from "../settings/mcp-servers.js";
import { bringsChips, connectorOnly, pluginSheet, runnableHooks } from "./plugin-sheet.js";

/** How many of a source's plugins a page shows at once. */
const PAGE = 30;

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

/** A source's plugins, its name as the picker says it. @param {any} m @param {string} app */
const marketLabel = (m, app) => `${m.title || m.name} · ${app}${m.count != null ? ` · ${Number(m.count).toLocaleString("en-US")}` : ""}`;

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
  const foundEl = h("div", { class: "plg-found" }, h("p", { class: "set-note" }, "Looking on this computer…"));
  const installedEl = h("div", { class: "plg-installed" });
  const browseEl = h("div", { class: "plg-browse" });
  /** The place the Plugins tab shows: "all", or `project:<id>` (Show for, the owner's call 2 of 12-10). */
  let shownAt = "all";
  const lens = showFor({ gets: "your plugins", onToast: toast, onPick: (at) => { shownAt = at; void readInstalled(); } });
  const panes = /** @type {Record<PluginTab, HTMLElement>} */ ({
    connectors: h("div", { class: "plg-pane plg-connectors", role: "tabpanel", "aria-label": "Connectors", "data-pane": "connectors" }, serversEl),
    plugins: h("div", { class: "plg-pane plg-plugins", role: "tabpanel", "aria-label": "Plugins", "data-pane": "plugins" }, h("div", { class: "plg-toolbar" }, lens.el), lens.strip, installedEl),
    store: h("div", { class: "plg-pane", role: "tabpanel", "aria-label": "Get plugins", "data-pane": "store" },
      h("section", { class: "plg-sec" }, h("h3", { class: "plg-h" }, "Add from this computer"), foundEl),
      h("section", { class: "plg-sec" }, h("h3", { class: "plg-h" }, "Find more plugins"), browseEl)),
  });
  /** Each tab's count, blank until its list is read: the connectors here, the plugins installed. */
  const counts = /** @type {Record<PluginTab, HTMLElement>} */ ({
    connectors: h("span", { class: "lib-tab-n", hidden: "" }),
    plugins: h("span", { class: "lib-tab-n", hidden: "" }),
    store: h("span", { class: "lib-tab-n", hidden: "" }),
  });
  /** The Connectors tab's mark where connectors in the list shown do not work, its words on hover. */
  const broken = h("span", { class: "lib-tab-dot", hidden: "" });
  const tabBtns = PLUGIN_TABS.map((t) => h("button", { class: "lib-tab", type: "button", role: "tab", "data-tab": t.id, "aria-selected": "false", onclick: () => go(t.id) }, t.label, counts[t.id], t.id === "connectors" ? broken : null));
  body.replaceChildren(h("div", { class: "lib-tabs plg-tabs", role: "tablist", "aria-label": "Plugins & Connectors" }, ...tabBtns), panes.connectors, panes.plugins, panes.store);
  /** The tab shown. @type {PluginTab} */
  let shown = "connectors";
  /** Get plugins reads what it lists once, when it is first shown. */
  let storeRead = false;

  /** @param {PluginTab} tab @param {number | null} n */
  const count = (tab, n) => {
    counts[tab].toggleAttribute("hidden", n == null);
    counts[tab].replaceChildren(...(n == null ? [] : [String(n)]));
  };
  /**
   * A tab shown, its buttons by the title, a plugin's sheet opened over it.
   * @param {PluginTab} tab @param {{ open?: string | null }} [o]
   */
  function show(tab, o = {}) {
    shown = tab;
    PLUGIN_TABS.forEach((t, i) => {
      tabBtns[i].classList.toggle("on", t.id === tab);
      tabBtns[i].setAttribute("aria-selected", t.id === tab ? "true" : "false");
      panes[t.id].toggleAttribute("hidden", t.id !== tab);
    });
    paintActs();
    if (tab === "store" && !storeRead) {
      storeRead = true;
      void readSources();
    }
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
          button({ label: "Import from other apps…", variant: "outline", size: "sm", icon: "download", onClick: () => servers?.list()?.importApps() }),
          button({ label: list?.addWords() || "Add connector", variant: "default", size: "sm", icon: "plus", onClick: () => servers?.list()?.add() }),
        ]
      : shown === "plugins" ? [button({ label: "Get plugins", variant: "default", size: "sm", icon: "shoppingBag", onClick: () => go("store") })] : []));
  }

  /** @type {any} */
  let sources = null;
  /**
   * The plugins' rows the connectors' list drew last, null before its first draw: where they move — a plugin removed
   * from a place there, another place picked — the plugins installed here are read again, where each is on with them.
   * @type {string | null}
   */
  let pluginRows = null;
  /** @type {ReturnType<typeof renderMcpServers> | null} */
  let servers = null;
  /**
   * The connectors part, on a place (`start`: "project:<id>", else All chats), with a plugin's setup open there.
   * @param {string | null} start @param {{ plugin: string, title: string } | null} finish
   */
  const paintServers = (start, finish) => {
    pluginRows = null;
    servers = renderMcpServers(serversEl, {
      onToast: toast, start, finish,
      // Add and Import are by the title, for the place the list shows.
      onList: () => paintActs(),
      // A plugin installed from Add connector's Add… goes on to its setup here, as one installed from its own sheet.
      setUp: (place, plugin, title) => (cb.onSetUp || setUp)(place, plugin, title),
      // A plugin's connector opens its sheet here, over this page.
      openPlugin: (id) => open({ id }),
      onRows: (rows) => {
        const now = rows.filter((r) => r.plugin).map((r) => `${r.plugin} ${r.name}`).join("\n");
        if (pluginRows !== null && now !== pluginRows) void readInstalled();
        pluginRows = now;
        // A switch left for a server that is gone is no connector.
        count("connectors", rows.filter((r) => !r.orphan).length);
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
  const open = (o) => pluginSheet({ ...o, onToast: toast, onDone: () => { void readInstalled(); servers?.refresh(); }, onSetUp: cb.onSetUp || setUp, onConnectors: () => go("connectors") });

  /**
   * The Plugins tab at the place Show for shows (mock 19): a row per plugin — its letter tile, name, version, an update
   * that waits for you, its words, what it brings with whether its hooks run, its Where button and the way to its sheet
   * —, drawn in place, so a Where popover stays open over the draw its own write asks for. A plugin that brings only
   * connectors is named under the rows, not listed: its connectors stand for it under Connectors, where it is on.
   */
  async function readInstalled() {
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
    const placeName = lens.picked()?.name || "All chats";
    const rows = list.filter((p) => !connectorOnly(p));
    const only = list.filter((p) => connectorOnly(p));
    count("plugins", rows.length);
    if (want !== "all") lens.say(changeWords(list.flatMap((p) => (p.on || []).filter((/** @type {any} */ x) => x.place === want).map((/** @type {any} */ x) => ({ name: p.title || p.name, on: !!x.on, plugin: true })))));
    /** A plugin named by its connectors: its sheet a press away, an update that waits said. @param {any} p */
    const named = (p) => h("span", { class: "plg-only-name" }, h("button", { class: "plg-link", type: "button", title: `Open ${p.title || p.name}'s sheet`, onclick: () => open({ id: p.id }) }, p.title || p.name), ...(p.pending ? [" (an update waits)"] : []));
    /** @param {any[]} ps @param {(many: boolean) => any[]} rest */
    const line = (ps, rest) => h("p", { class: "plg-hint plg-only" }, ...ps.flatMap((p, i) => [...(i ? [i === ps.length - 1 ? " and " : ", "] : []), named(p)]), ...rest(ps.length > 1));
    const under = only.filter((p) => p.here?.on);
    const offHere = only.filter((p) => !p.here?.on);
    morphChildren(installedEl, [
      ...(rows.length
        ? [h("div", { class: "plg-items", "data-key": "rows" }, ...rows.map(rowEl))]
        : [h("p", { class: "plg-quiet", "data-key": "none" }, list.length ? "No plugin here brings more than connectors." : "No plugins yet. Get plugins finds them on this computer and in the marketplaces.")]),
      ...(under.length
        ? [line(under, (many) => [` bring${many ? "" : "s"} only a connector, so ${many ? "they're" : "it's"} under `, h("button", { class: "plg-link", type: "button", onclick: () => go("connectors") }, "Connectors"), "."])]
        : []),
      ...(offHere.length ? [line(offHere, (many) => [` bring${many ? "" : "s"} only a connector, off for ${placeName}: open ${many ? "one" : "it"} to turn it on.`])] : []),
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
        whereButton(pluginItem(p.id, title), look, { shown: shownAt, onChange: () => void readInstalled(), onToast: toast }),
        button({ icon: "chevronRight", size: "icon-sm", variant: "ghost", title: `Open ${title}`, key: "open", onClick: openIt })));
  }

  /** What Claude Code and Codex have on this computer, each with Add…. @param {any} f */
  function paintFound(f) {
    const found = [...(f.claude?.installed || []).map((/** @type {any} */ p) => ({ ...p, app: p.from === "claude-desktop" ? "Claude Desktop" : "Claude Code" })), ...(f.codex?.installed || []).filter((/** @type {any} */ p) => p.enabled !== false).map((/** @type {any} */ p) => ({ ...p, app: "Codex" }))];
    const seen = new Set();
    const chips = found.filter((p) => {
      const k = `${p.name}@${p.marketplace}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).map((p) => h("span", { class: "plg-chip", title: p.description || "" },
      h("b", {}, p.title || p.name), h("span", { class: "sp-quiet" }, ` ${p.app}`),
      p.addFrom
        ? h("button", { class: "ghost sm plg-add", type: "button", onclick: () => open({ from: p.addFrom, name: p.name }) }, "Add…")
        : h("span", { class: "sp-quiet plg-noadd", title: "Its marketplace is not on this computer" }, " · its marketplace is not here")));
    const errors = [f.claude?.error, f.codex?.error, f.directory?.error].filter(Boolean);
    foundEl.replaceChildren(
      h("p", { class: "plg-found-line" }, f.line || "Found on this computer — nothing from Claude Code or Codex."),
      ...(chips.length ? [h("div", { class: "plg-chips" }, ...chips)] : []),
      ...errors.map((e) => h("p", { class: "sp-quiet plg-src-err" }, e)));
  }

  /** Where more come from: a source picked, searched, a page at a time; your marketplaces added and removed. @param {any} f */
  function paintBrowse(f) {
    const options = [
      ...(f.claude?.marketplaces || []).map((/** @type {any} */ m) => ({ id: m.id, label: marketLabel(m, "Claude Code"), m })),
      ...(f.directory?.there && !f.directory.error ? [{ id: "directory", label: `Anthropic's directory · ${Number(f.directory.count).toLocaleString("en-US")}`, m: null }] : []),
      ...(f.codex?.marketplaces || []).map((/** @type {any} */ m) => ({ id: m.id, label: marketLabel(m, "Codex"), m })),
      ...(f.added || []).map((/** @type {any} */ m) => ({ id: m.id, label: marketLabel(m, "yours"), m })),
    ];
    const pick = /** @type {HTMLSelectElement} */ (h("select", { class: "zc-input plg-source", "aria-label": "Where to look" }, ...options.map((o) => h("option", { value: o.id }, o.label))));
    const q = /** @type {HTMLInputElement} */ (h("input", { class: "zc-input plg-q", type: "search", placeholder: "Search by name or words", spellcheck: "false" }));
    const list = h("div", { class: "plg-list" });
    const more = h("button", { class: "ghost sm", type: "button", hidden: "" }, "More");
    const srcActs = h("span", { class: "plg-src-acts" });
    let offset = 0;
    let ask = 0;
    /** @param {boolean} [again] */
    async function read(again = false) {
      if (!pick.value) return void list.replaceChildren(h("p", { class: "sp-quiet" }, "No marketplace is on this computer yet. Add one."));
      const mine = ++ask;
      if (!again) offset = 0;
      try {
        const r = await api(`/plugins/entries?id=${encodeURIComponent(pick.value)}&q=${encodeURIComponent(q.value.trim())}&limit=${PAGE}&offset=${offset}`);
        if (mine !== ask) return;
        const rows = (r?.plugins || []).map((/** @type {any} */ p) => {
          const desc = String(p.description || p.summary || "");
          const from = [p.where, ...(p.installedIn?.length ? [`in ${p.installedIn.join(" and ")}`] : [])].filter(Boolean).join(" · ");
          // Its words two lines at most and where it comes from on one (library.css), each whole on hover.
          return h("div", { class: "plg-entry", "data-name": p.name },
            h("span", { class: "plg-row-words" },
              h("b", {}, p.title || p.name, p.version ? h("span", { class: "sp-quiet plg-version" }, ` ${p.version}`) : null),
              desc ? h("span", { class: "plg-entry-desc", title: desc }, desc) : null,
              from ? h("span", { class: "sp-quiet plg-entry-from", title: from }, from) : null),
            h("button", { class: "ghost sm plg-add", type: "button", onclick: () => open({ from: pick.value, name: p.name }) }, "Add…"));
        });
        if (again) list.append(...rows);
        else list.replaceChildren(...(rows.length ? rows : [h("p", { class: "sp-quiet" }, q.value.trim() ? "Nothing matches." : "It lists no plugin.")]));
        offset += rows.length;
        more.hidden = offset >= Number(r?.total || 0);
      } catch (/** @type {any} */ e) {
        if (mine === ask) list.replaceChildren(h("p", { class: "spc-missing" }, String(e?.message || e)));
      }
    }
    const paintActs = () => {
      const o = options.find((x) => x.id === pick.value);
      srcActs.replaceChildren(...(o?.id.startsWith("added/")
        ? [
            h("button", { class: "ghost sm", type: "button", onclick: async () => {
              try {
                await api(`/plugins/marketplaces/${encodeURIComponent(o.id)}/refresh`, { method: "POST", body: {} });
                toast(`${o.m?.title || "It"} is up to date.`);
                void read();
              } catch (/** @type {any} */ e) { toast(String(e?.message || e), "err"); }
            } }, "Refresh"),
            h("button", { class: "ghost sm", type: "button", onclick: async () => {
              if (!(await confirmDialog({ title: `Remove ${o.m?.title || "this marketplace"}?`, description: "Filament's copy of its list goes. Plugins installed from it stay installed.", confirmLabel: "Remove", destructive: true }))) return;
              try {
                await api(`/plugins/marketplaces/${encodeURIComponent(o.id)}`, { method: "DELETE" });
                await readSources();
              } catch (/** @type {any} */ e) { toast(String(e?.message || e), "err"); }
            } }, "Remove"),
          ]
        : []));
    };
    pick.addEventListener("change", () => { paintActs(); void read(); });
    let typing = /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined);
    q.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(() => void read(), 250); });
    more.addEventListener("click", () => void read(true));
    // A marketplace of yours: owner/repo, a git or marketplace.json address, or a folder.
    const addInput = /** @type {HTMLInputElement} */ (h("input", { class: "zc-input", type: "text", placeholder: "owner/repo, a git or marketplace.json address, or a folder", spellcheck: "false" }));
    const addGo = h("button", { class: "sm", type: "button" }, "Add marketplace");
    const addErr = h("p", { class: "spc-missing", hidden: "" });
    addGo.addEventListener("click", async () => {
      const source = addInput.value.trim();
      if (!source) return addInput.focus();
      addGo.setAttribute("disabled", "");
      addErr.hidden = true;
      try {
        const r = await api("/plugins/marketplaces", { method: "POST", body: { source } });
        toast(`${r?.marketplace?.title || "The marketplace"} is added.`);
        addInput.value = "";
        await readSources(String(r?.marketplace?.id || ""));
      } catch (/** @type {any} */ e) {
        addErr.textContent = String(e?.message || e);
        addErr.hidden = false;
      } finally { addGo.removeAttribute("disabled"); }
    });
    browseEl.replaceChildren(
      h("div", { class: "plg-browse-bar" }, pick, q, srcActs),
      list,
      more,
      h("details", { class: "plg-add-market" }, h("summary", {}, "Add a marketplace…"), h("div", { class: "set-list-row" }, addInput, addGo), addErr));
    paintActs();
    void read();
    return pick;
  }

  /** @param {string} [select]  a marketplace to show once read */
  async function readSources(select = "") {
    try {
      sources = await api("/plugins/sources");
      paintFound(sources);
      const pick = paintBrowse(sources);
      if (select && Array.from(pick.options).some((o) => o.value === select)) {
        pick.value = select;
        pick.dispatchEvent(new Event("change"));
      }
    } catch (/** @type {any} */ e) {
      foundEl.replaceChildren(h("p", { class: "spc-missing" }, String(e?.message || e)));
    }
  }

  paintServers(cb.connectors?.start || null, cb.connectors?.finish || null);
  // All chats at once; the places behind it, for Show for's menu.
  lens.start(null);
  // Opened at a plugin from a connector's row: its sheet, over the page.
  show(cb.tab || "connectors", { open: cb.open || null });
  return { show };
}
