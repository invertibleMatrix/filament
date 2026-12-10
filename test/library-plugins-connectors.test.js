// @ts-check
// Library › Plugins and Library › Connectors are one page, Plugins & Connectors (the owner's of 11-09: "both are
// essentially the same. Plugins can contain scripts + connectors and connectors are just mcp servers without
// scripts"): one row in the left bar counting both, its page key `plugins`, and Connectors' address — with every door
// that opened it, a Space's or a project's with its place chosen — landing on that page at its connectors part.
// (fails before: yes — `#/library/connectors` was a page of its own, and the left bar had a row for each)
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { stubDocument } from "./helpers/dom-stub.js";
import { LIBRARY_PAGES, libraryOf, parseRoute, routeFor } from "../src/ui/harness/lib/router.js";

const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };

/** @param {any} el @param {string} cls @returns {any[]} */
const allOf = (el, cls) => [...(el.classList?.contains(cls) ? [el] : []), ...[...(el.children || [])].flatMap((c) => allOf(c, cls))];
/** @param {any} el @param {(e: any) => boolean} pick @returns {any[]} */
const allWhere = (el, pick) => [...(pick(el) ? [el] : []), ...[...(el.children || [])].flatMap((c) => allWhere(c, pick))];

/** The plugins installed, as `/plugins/installed?place=` answers them for each place a test asks of. @type {Record<string, any[]>} */
let installed = {};

/** What Filament answers the page's reads with: no connectors, the plugins of `installed` (none), one project. @param {string} url */
const answer = (url) => {
  const path = url.replace(/^\/api/, "");
  if (path.startsWith("/mcp-servers?scope=")) {
    const project = path === "/mcp-servers?scope=project%3Aw1";
    return { scope: project ? "project:w1" : "all", at: project ? "project" : "global", label: project ? "northwind" : "all chats", held: false, unread: [], servers: [] };
  }
  if (path === "/memory/projects") return { projects: [{ id: "w1", name: "northwind" }] };
  if (path === "/spaces/own") return { spaces: [] };
  if (path === "/plugins/sources") return { line: "Found on this computer — nothing from Claude Code or Codex.", claude: { installed: [], marketplaces: [] }, codex: { installed: [], marketplaces: [] } };
  if (path === "/plugins/installed") return { plugins: [] };
  if (path.startsWith("/plugins/installed?place=")) return { plugins: installed[decodeURIComponent(path.slice("/plugins/installed?place=".length))] || [] };
  return {};
};

/**
 * The Library drawn at an address, on the stub document, Filament's reads answered and the page's own moves in the
 * address heard; `again` draws another address on the same frame, as the app does when the address changes; `close`
 * puts the globals back.
 * @param {string} hash @param {(page: any) => void} [before]  what happens before it is drawn (a door holds its place)
 */
async function libraryAt(hash, before) {
  const doc = stubDocument();
  const g = /** @type {any} */ (globalThis);
  // What a plugin's sheet (lib/ui.js `sheet`) reaches for on the stub document.
  const STUBS = {
    requestAnimationFrame: (/** @type {(t: number) => void} */ f) => setTimeout(() => f(0), 0),
    cancelAnimationFrame: (/** @type {any} */ id) => clearTimeout(id),
    HTMLElement: class {},
    addEventListener: () => {},
  };
  const had = { fetch: g.fetch, location: g.location, history: g.history, ...Object.fromEntries(Object.keys(STUBS).map((k) => [k, g[k]])) };
  Object.assign(g, STUBS);
  /** @type {string[]} */
  const read = [];
  /** The page's own moves in the address: "push <hash>" or "replace <hash>". @type {string[]} */
  const moved = [];
  g.fetch = async (/** @type {string} */ url) => { read.push(url); return { ok: true, status: 200, json: async () => answer(url) }; };
  g.location = { hash, protocol: "http:", hostname: "127.0.0.1", port: "1" };
  g.history = {
    pushState: (/** @type {any} */ _s, /** @type {string} */ _t, /** @type {string} */ to) => { moved.push(`push ${to}`); g.location.hash = to; },
    replaceState: (/** @type {any} */ _s, /** @type {string} */ _t, /** @type {string} */ to) => { moved.push(`replace ${to}`); g.location.hash = to; },
  };
  const proto = Object.getPrototypeOf(document.createElement("div"));
  const wasScroll = proto.scrollIntoView;
  /** @type {string[]} */
  const scrolled = [];
  proto.scrollIntoView = function () { scrolled.push(this.className); };
  const close = () => {
    proto.scrollIntoView = wasScroll;
    for (const [k, v] of Object.entries(had)) {
      if (v === undefined) delete g[k];
      else g[k] = v;
    }
    doc.restore();
  };
  try {
    const page = await import("../src/ui/harness/library/page.js");
    const search = await import("../src/ui/harness/settings/search.js");
    before?.(search);
    const host = /** @type {any} */ (document.createElement("div"));
    document.body.append(host);
    /** @param {string} at */
    const draw = (at) => page.renderLibrary(host, /** @type {any} */ (parseRoute(at)), { onClose() {}, onToast() {} });
    draw(hash);
    await flush();
    const lib = () => allOf(host, "library")[0];
    return {
      host, read, scrolled, moved, close, lib,
      /** @param {string} at */
      again: async (at) => { g.location.hash = at; draw(at); await flush(); },
      /** The tabs' words, the one shown marked. */
      tabs: () => allOf(lib(), "lib-tab").map((b) => `${b.getAttribute("aria-selected") === "true" ? "*" : ""}${b.textContent}`),
      /** The panes shown. */
      shown: () => allOf(lib(), "plg-pane").filter((p) => !p.hasAttribute("hidden")).map((p) => p.getAttribute("data-pane")),
      /** The title row's buttons. */
      acts: () => allOf(allOf(lib(), "lib-title-acts")[0], "zc-btn").map((b) => b.textContent),
      /** @param {string} words */
      press: async (words) => {
        const b = allOf(lib(), "lib-tab").find((x) => x.textContent.startsWith(words)) || allOf(allOf(lib(), "lib-title-acts")[0], "zc-btn").find((x) => x.textContent === words);
        assert.ok(b, `"${words}" on the page`);
        b.dispatch("click");
        await flush();
      },
    };
  } catch (e) {
    close();
    throw e;
  }
}

describe("the address", () => {
  // (changed with the owner's of 12-10: Library redesign — the page's tabs, Plugins and Get plugins, have addresses of
  // their own beside Connectors')
  test("Plugins & Connectors is the page `plugins`; each of its tabs has an address of its own, Connectors' as before", () => {
    assert.deepEqual(LIBRARY_PAGES, ["agents", "skills", "memory", "plugins", "accounts"]);
    assert.deepEqual(parseRoute("#/library/connectors"), { kind: "library", page: "plugins", scope: "", part: "connectors" });
    assert.deepEqual(parseRoute("#/library/installed-plugins"), { kind: "library", page: "plugins", scope: "", part: "installed-plugins" });
    assert.deepEqual(parseRoute("#/library/get-plugins"), { kind: "library", page: "plugins", scope: "", part: "get-plugins" });
    assert.deepEqual(parseRoute("#/library/plugins"), { kind: "library", page: "plugins", scope: "" });
    assert.deepEqual(parseRoute("#/library/plugins/linear%40m"), { kind: "library", page: "plugins", scope: "linear@m" }, "a plugin's sheet still opens from its address");
    // Every door that asks for a tab by name keeps its address, which reads back to the same tab.
    for (const part of ["connectors", "installed-plugins", "get-plugins"]) {
      assert.equal(routeFor("library", { page: part }), `#/library/${part}`);
      assert.equal(routeFor(parseRoute(`#/library/${part}`)), `#/library/${part}`);
    }
    assert.equal(routeFor("library", { page: "plugins", scope: "linear@m" }), "#/library/plugins/linear%40m");
    // Settings › MCP servers' old address and its search results lead there too (app.js, settings/page.js).
    assert.deepEqual(parseRoute(routeFor("library", { page: /** @type {any} */ (libraryOf("mcp-servers")).page })), { kind: "library", page: "plugins", scope: "", part: "connectors" });
  });

  test("the tab each address opens: its own; a plugin's, Plugins under its sheet; the page's own and the left bar's, Connectors", async () => {
    const { tabOf, PLUGIN_TABS } = await import("../src/ui/harness/library/plugins.js");
    assert.deepEqual(PLUGIN_TABS.map((t) => t.label), ["Connectors", "Plugins", "Get plugins"]);
    assert.deepEqual(
      ["#/library/connectors", "#/library/installed-plugins", "#/library/get-plugins", "#/library/plugins/linear%40m", "#/library/plugins"].map((x) => tabOf(/** @type {any} */ (parseRoute(x)))),
      ["connectors", "plugins", "store", "plugins", "connectors"]);
  });
});

describe("the page", () => {
  // (changed with the owner's of 12-10: Library redesign — the page's four sections became three tabs, Add and Import
  // by the title; nothing scrolls, the tab asked for is shown)
  test("opened from `#/library/connectors`: Plugins & Connectors on its Connectors tab, on All chats, Import and Add by the title", async () => {
    const v = await libraryAt("#/library/connectors");
    try {
      const lib = v.lib();
      assert.equal(lib.getAttribute("data-page"), "plugins");
      assert.equal(allOf(lib, "lib-crumb-at")[0].textContent, "Plugins & Connectors");
      assert.equal(allOf(lib, "lib-title")[0].textContent, "Plugins & Connectors");
      assert.deepEqual(v.tabs(), ["*Connectors0", "Plugins0", "Get plugins"], "each list's count once read: none yet here");
      assert.deepEqual(v.shown(), ["connectors"]);
      // Library › Connectors' Show for and list; its Add and Import are the page's, by the title, not under the rows.
      // (changed with the owner's of 12-10: Library redesign — Show for in place of Applies to)
      const pane = allOf(lib, "plg-connectors")[0];
      assert.deepEqual(allOf(pane, "lib-lens-btn").map((b) => b.textContent), ["All chats"]);
      assert.deepEqual(v.acts(), ["Import from other apps…", "Add connector"]);
      assert.ok(!pane.textContent.includes("Import from other apps…"), pane.textContent);
      assert.ok(v.read.includes("/api/mcp-servers?scope=all"), v.read.join("\n"));
      assert.ok(!v.read.includes("/api/plugins/sources"), "Get plugins reads what it lists once it is shown");
      assert.deepEqual([v.scrolled, v.moved], [[], []]);
    } finally { v.close(); }
  });

  // (changed with the owner's of 12-10: Library redesign — Show for names the place shown)
  test("a Space's or a project's door — its place held, then Settings › MCP servers' address — lands on Connectors on that place, Add for it alone", async () => {
    const hash = routeFor("library", { page: /** @type {any} */ (libraryOf("mcp-servers")).page });
    const v = await libraryAt(hash, (search) => search.holdJump({ section: "mcp-servers", start: "project:w1" }));
    try {
      assert.equal(v.lib().getAttribute("data-page"), "plugins");
      assert.ok(v.read.includes("/api/mcp-servers?scope=project%3Aw1"), v.read.join("\n"));
      const picked = allOf(allOf(v.lib(), "plg-connectors")[0], "lib-lens-btn").map((b) => b.textContent);
      assert.deepEqual(picked, ["northwind"]);
      assert.deepEqual(v.shown(), ["connectors"]);
      assert.deepEqual(v.acts(), ["Import from other apps…", "Add for northwind only"]);
    } finally { v.close(); }
  });

  test("its own address and the left bar's open Connectors; a tab pressed shows at once, its address pushed; Get plugins reads its sources then, once", async () => {
    const v = await libraryAt("#/library/plugins");
    try {
      assert.deepEqual([v.tabs()[0], v.shown(), v.scrolled], ["*Connectors0", ["connectors"], []]);
      await v.press("Plugins");
      assert.deepEqual([v.shown(), v.acts(), v.moved], [["plugins"], ["Get plugins"], ["push #/library/installed-plugins"]]);
      assert.ok(allOf(v.lib(), "plg-installed")[0].textContent.includes("No plugins yet."));
      // Get plugins by the title is the tab's.
      await v.press("Get plugins");
      assert.deepEqual([v.shown(), v.acts(), v.moved.at(-1)], [["store"], [], "push #/library/get-plugins"]);
      assert.equal(v.read.filter((u) => u === "/api/plugins/sources").length, 1);
      await v.press("Connectors");
      await v.press("Get plugins");
      assert.equal(v.read.filter((u) => u === "/api/plugins/sources").length, 1, "read once");
    } finally { v.close(); }
  });

  test("another tab's address — Back to the tab before, a connector's plugin — shows it in place on the page on screen: nothing drawn or read again", async () => {
    const v = await libraryAt("#/library/get-plugins");
    try {
      const was = v.lib();
      assert.deepEqual(v.shown(), ["store"]);
      const reads = v.read.length;
      await v.again("#/library/connectors");
      assert.equal(v.lib(), was, "the same page");
      assert.deepEqual([v.shown(), v.acts()], [["connectors"], ["Import from other apps…", "Add connector"]]);
      assert.equal(v.read.length, reads, "nothing read again");
      // A plugin's own address: Plugins, its sheet over it.
      await v.again("#/library/plugins/linear%40m");
      assert.equal(v.lib(), was);
      assert.deepEqual(v.shown(), ["plugins"]);
      assert.ok(v.read.includes("/api/plugins/installed/linear%40m"), v.read.join("\n"));
      // Another Library page is drawn anew; Plugins & Connectors after it is too.
      await v.again("#/library/skills");
      await v.again("#/library/installed-plugins");
      assert.notEqual(v.lib(), was);
      assert.deepEqual(v.shown(), ["plugins"]);
    } finally { v.close(); }
  });
});

describe("the Plugins tab (Product's redesign of 12-10, mock 19)", () => {
  /** Words as a person reads them. @param {any} el */
  const said = (el) => String(el.textContent).replace(/\s+/g, " ").trim();
  const hook = { event: "Stop", matcher: "", type: "command", command: "node n.js" };
  /** An installed plugin as the list answers it, what a test leaves out empty. @param {Record<string, any>} o @returns {any} */
  const plugin = (o) => ({ name: o.id.split("@")[0], description: "", on: [], chats: { on: 0, off: 0 }, here: { on: false, hooks: false }, ...o, parts: { servers: [], lsp: [], hooks: [], skills: [], commands: [], agents: [], ...o.parts } });
  const ALL = [
    plugin({ id: "sentry@m", title: "Sentry tools", version: "1.4.0", description: "Errors and releases from Sentry.", parts: { servers: [{ name: "sentry" }], hooks: [hook], skills: ["a", "b"], commands: ["c.md"] },
      pending: { version: "1.5.0", sha: "9c1d", words: "a new MCP server, alerts" }, on: [{ place: "all", label: "all chats", kind: "all", on: true, hooks: false }], here: { on: true, hooks: false } }),
    plugin({ id: "review@m", title: "Code review kit", version: "0.9.2", parts: { hooks: [hook], skills: ["r"], commands: ["x.md"] }, on: [{ place: "project:w1", label: "northwind", kind: "project", on: true, hooks: true }] }),
    plugin({ id: "tf@m", title: "Terraform helper", parts: { lsp: [{ name: "tf" }], skills: ["a", "b"] }, chats: { on: 2, off: 0 } }),
    plugin({ id: "github@m", title: "GitHub", parts: { servers: [{ name: "github" }] }, here: { on: true, hooks: false } }),
    plugin({ id: "stripe@m", title: "Stripe", parts: { servers: [{ name: "stripe" }] }, pending: { version: "2", words: "x" } }),
  ];

  // (fails before: yes — the installed plugins were bare rows that said where each was on in words, nothing of what
  // each brings, no Where button, every plugin listed whether its connectors stood for it under Connectors or not)
  test("a row per plugin — what it brings with whether its hooks run, an update that waits, its Where button —; those that bring only connectors named under them", async () => {
    installed = { all: ALL };
    const v = await libraryAt("#/library/installed-plugins");
    try {
      const pane = allOf(v.lib(), "plg-plugins")[0];
      assert.ok(v.read.includes("/api/plugins/installed?place=all"), v.read.join("\n"));
      const rows = allOf(pane, "plg-item");
      assert.deepEqual(rows.map((r) => r.getAttribute("data-plugin")), ["sentry@m", "review@m", "tf@m"]);
      assert.deepEqual(rows.map((r) => allOf(r, "plg-brings-chip").map(said)), [
        ["Connector", "2 skills", "1 command", "1 hook, off"],
        ["1 skill", "1 command", "1 hook, runs"],
        ["Language server", "2 skills"],
      ], "a hook runs, or is off, where the row says it is on");
      assert.deepEqual(rows.map((r) => allOf(r, "lib-where").map(said)[0]), ["On", "On in northwind", "On in 2 chats"]);
      assert.deepEqual(rows.map((r) => allOf(r, "plg-badge").map(said)), [["Update waiting"], [], []]);
      assert.equal(said(allOf(rows[0], "plg-item-desc")[0]), "Errors and releases from Sentry.");
      assert.deepEqual(allOf(pane, "plg-only").map(said), [
        "GitHub brings only a connector, so it's under Connectors.",
        "Stripe (an update waits) brings only a connector, off for All chats: open it to turn it on.",
      ]);
      assert.deepEqual(v.tabs()[1], "*Plugins3", "the plugins listed here");
      // Its name opens its sheet; so does a name under the rows.
      allWhere(rows[0], (e) => e.classList?.contains("plg-item-name"))[0].dispatch("click");
      await flush();
      assert.ok(v.read.includes("/api/plugins/installed/sentry%40m"), v.read.join("\n"));
      allWhere(allOf(pane, "plg-only")[1], (e) => e.tagName === "BUTTON")[0].dispatch("click");
      await flush();
      assert.ok(v.read.includes("/api/plugins/installed/stripe%40m"), v.read.join("\n"));
    } finally { v.close(); installed = {}; }
  });

  test("Show for a project: its plugins as its chats get them, each Where button saying here; the strip says what was changed for it", async () => {
    installed = {
      all: ALL,
      "project:w1": ALL.map((p) => (p.id === "review@m" ? { ...p, here: { on: true, hooks: true } } : p.id === "sentry@m" ? { ...p, here: { on: true, hooks: false } } : p)),
    };
    const v = await libraryAt("#/library/installed-plugins");
    try {
      const pane = allOf(v.lib(), "plg-plugins")[0];
      allOf(pane, "lib-lens-btn")[0].dispatch("click");
      await flush();
      const item = allOf(document.body, "zc-menu-item").find((b) => said(b).startsWith("northwind"));
      assert.ok(item, said(document.body));
      item.dispatch("click");
      await flush();
      assert.ok(v.read.includes("/api/plugins/installed?place=project%3Aw1"), v.read.join("\n"));
      const rows = allOf(pane, "plg-item");
      assert.deepEqual(rows.map((r) => allOf(r, "lib-where").map(said)[0]), ["On here", "On here", "Off here"]);
      assert.deepEqual(allOf(rows[1], "lib-where").map((b) => b.classList.contains("here")), [true], "said by northwind itself");
      assert.equal(said(allOf(pane, "lib-strip")[0]).includes("1 change: Code review kit is on here."), true, said(allOf(pane, "lib-strip")[0]));
    } finally { v.close(); installed = {}; }
  });
});

describe("the left bar", () => {
  test("Plugins & Connectors counts each thing once: the plugins installed, and the connectors that are no plugin's", async () => {
    const { pluginsCount } = await import("../src/ui/harness/sidebar.js");
    const plugins = { plugins: [{ id: "linear@m" }, { id: "guard@m" }] };
    // linear's server comes with its plugin; a switch left for a server that is gone is no connector.
    const servers = { servers: [{ name: "github" }, { name: "linear", plugin: "linear@m" }, { name: "fs" }, { name: "old", orphan: true }] };
    assert.equal(pluginsCount(plugins, servers), 4);
    assert.deepEqual([pluginsCount(null, servers), pluginsCount(plugins, null), pluginsCount({}, {})], [null, null, 0], "a list not read leaves it blank");
  });

  test("one row, Plugins & Connectors, its count drawn with the bar and again when the feed says a connector or a plugin moved; it opens the page `plugins`", async () => {
    const doc = stubDocument();
    const g = /** @type {any} */ (globalThis);
    const had = { EventSource: g.EventSource, fetch: g.fetch, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener, localStorage: g.localStorage };
    const d = /** @type {any} */ (document);
    d.addEventListener = () => {};
    d.removeEventListener = () => {};
    /** The feed's streams the page opened. @type {any[]} */
    const feeds = [];
    g.EventSource = class { constructor() { feeds.push(this); } addEventListener() {} close() {} };
    g.addEventListener = () => {};
    g.removeEventListener = () => {};
    g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    let plugins = [{ id: "linear@m" }, { id: "guard@m" }];
    /** @type {any[]} */
    let servers = [{ name: "github" }, { name: "linear", plugin: "linear@m" }, { name: "fs" }];
    g.fetch = async (/** @type {string} */ url) => ({
      ok: true, status: 200,
      json: async () => (url === "/api/plugins/installed" ? { plugins }
        : url === "/api/mcp-servers?scope=all" ? { servers }
          : { sessions: [], projects: [], runs: [] }),
    });
    try {
      const { createSidebar } = await import("../src/ui/harness/sidebar.js");
      const host = /** @type {any} */ (document.createElement("div"));
      /** @type {string[]} */
      const opened = [];
      const sb = createSidebar(host, { onNew() {}, onSettings() {}, onHide() {}, onSelectChat() {}, onOpen() {}, onChanged() {}, onLibrary: (page) => { opened.push(page); } });
      // The counts are read once the chats are in (the app loads the bar as it starts).
      await sb.load();
      await flush();
      const rows = allOf(host, "lib-row");
      assert.deepEqual(rows.map((r) => allOf(r, "lib-label")[0].textContent), ["Agents", "Skills", "Memory", "Plugins & Connectors", "Artifacts", "Accounts & limits"], "Settings › Experimental's Teams switch off, as it ships");
      const count = () => allOf(rows[3], "lib-count")[0].textContent;
      assert.equal(count(), "4", "two plugins, and github and fs: linear's server comes with its plugin");
      /** What the feed says, heard by the page. @param {any} msg */
      const say = async (msg) => {
        for (const f of feeds) f.onmessage?.({ data: JSON.stringify(msg) });
        await flush();
      };
      // A connector of yours added for all chats saves the config, as the feed says.
      servers = [...servers, { name: "playwright" }];
      await say({ type: "config-changed", version: 2 });
      assert.equal(count(), "5", "drawn again at once, not two minutes later");
      // A plugin uninstalled is no config change: the plugin routes say it.
      plugins = [{ id: "linear@m" }];
      await say({ type: "plugins-changed", id: "guard@m" });
      assert.equal(count(), "4");
      rows[3].dispatch("click");
      assert.deepEqual(opened, ["plugins"]);
    } finally {
      for (const [k, v] of Object.entries(had)) {
        if (v === undefined) delete g[k];
        else g[k] = v;
      }
      doc.restore();
    }
  });
});
