// @ts-check
// Library › Plugins and Library › Connectors are one page, Plugins & Connectors (the owner's of 11-09: "both are
// essentially the same. Plugins can contain scripts + connectors and connectors are just mcp servers without
// scripts"): one row in the left bar counting both, its page key `plugins`, and Connectors' address — with every door
// that opened it, a Space's or a project's with its place chosen — landing on that page at its connectors part.
// (fails before: yes — `#/library/connectors` was a page of its own, and the left bar had a row for each)
import { test, describe, mock } from "node:test";
import assert from "node:assert/strict";
import { stubDocument, stubFocus } from "./helpers/dom-stub.js";
import { mockTimers } from "./helpers/clock.js";
import { LIBRARY_PAGES, libraryOf, parseRoute, routeFor } from "../src/ui/harness/lib/router.js";

const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };

/** @param {any} el @param {string} cls @returns {any[]} */
const allOf = (el, cls) => [...(el.classList?.contains(cls) ? [el] : []), ...[...(el.children || [])].flatMap((c) => allOf(c, cls))];
/** @param {any} el @param {(e: any) => boolean} pick @returns {any[]} */
const allWhere = (el, pick) => [...(pick(el) ? [el] : []), ...[...(el.children || [])].flatMap((c) => allWhere(c, pick))];

/** The plugins installed, as `/plugins/installed?place=` answers them for each place a test asks of. @type {Record<string, any[]>} */
let installed = {};
/**
 * Get plugins' reads and writes as a test answers them: what is found (`/plugins/sources`), a page of a source by its
 * params, and the writes by "METHOD path".
 * @type {{ found?: any, page?: (q: URLSearchParams) => any, writes?: Record<string, any> }}
 */
let shop = {};
/** Reads a test answers itself, by path: an answer, or a function that makes it (a promise the test lands). @type {Record<string, any>} */
let reads = {};

/** What Filament answers the page's reads with: no connectors, the plugins of `installed` (none), one project. @param {string} url @param {string} [method] */
const answer = (url, method = "GET") => {
  const path = url.replace(/^\/api/, "");
  if (method === "GET" && Object.hasOwn(reads, path)) return typeof reads[path] === "function" ? reads[path]() : reads[path];
  if (method !== "GET") return shop.writes?.[`${method} ${path}`] ?? { ok: true };
  if (path === "/plugins/sources" && shop.found) return typeof shop.found === "function" ? shop.found() : shop.found;
  if (path.startsWith("/plugins/entries?") && shop.page) return shop.page(new URLSearchParams(path.slice("/plugins/entries?".length)));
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
  /** What the page wrote: [method, path, body]. @type {[string, string, any][]} */
  const sent = [];
  /** The page's own moves in the address: "push <hash>" or "replace <hash>". @type {string[]} */
  const moved = [];
  g.fetch = async (/** @type {string} */ url, /** @type {any} */ init = {}) => {
    const method = String(init.method || "GET").toUpperCase();
    if (method === "GET") read.push(url);
    else sent.push([method, url.replace(/^\/api/, ""), init.body ? JSON.parse(init.body) : undefined]);
    const got = answer(url, method);
    // An answer that is an Error is Filament's refusal, in its words.
    if (got instanceof Error) return { ok: false, status: 500, json: async () => ({ error: got.message }) };
    return { ok: true, status: 200, json: async () => got };
  };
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
      host, read, sent, scrolled, moved, close, lib,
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
      // (fails before: yes — the review of 12-10: neither carried the mark, so a view-only device's page offered both)
      assert.deepEqual(allOf(allOf(lib, "lib-title-acts")[0], "zc-btn").map((b) => b.hasAttribute("data-writes")), [true, true], "each a write: a view-only device's page offers neither");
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
      assert.equal(allOf(allOf(v.lib(), "lib-title-acts")[0], "zc-btn")[0].hasAttribute("data-writes"), false, "Get plugins only shows its tab");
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

  // (fails before: yes — the review of 12-10: each tab took a Tab stop of its own, and the arrow keys moved nothing)
  test("the tabs as the keyboard has them: one Tab stop, the tab shown's; the arrows, Home and End show their tab and take the focus to it", async () => {
    const v = await libraryAt("#/library/plugins");
    const unfocus = stubFocus();
    try {
      const tabs = () => allOf(v.lib(), "lib-tab");
      const stops = () => tabs().map((b) => b.getAttribute("tabindex"));
      assert.deepEqual(stops(), ["0", "-1", "-1"]);
      const list = allOf(v.lib(), "plg-tabs")[0];
      assert.equal(list.getAttribute("role"), "tablist");
      const key = async (/** @type {string} */ k) => { list.dispatch("keydown", { key: k }); await flush(); };
      await key("ArrowRight");
      assert.deepEqual([v.shown(), stops(), document.activeElement === tabs()[1], v.moved.at(-1)], [["plugins"], ["-1", "0", "-1"], true, "push #/library/installed-plugins"], "shown as a press shows it");
      await key("End");
      assert.deepEqual([v.shown(), document.activeElement === tabs()[2]], [["store"], true]);
      await key("ArrowRight");
      assert.deepEqual([v.shown(), document.activeElement === tabs()[0]], [["connectors"], true], "past the last, the first");
      await key("ArrowLeft");
      assert.deepEqual([v.shown(), document.activeElement === tabs()[2]], [["store"], true]);
      await key("Home");
      assert.deepEqual([v.shown(), stops(), document.activeElement === tabs()[0]], [["connectors"], ["0", "-1", "-1"], true]);
      await key("a");
      assert.deepEqual(v.shown(), ["connectors"], "another key moves nothing");
    } finally { unfocus(); v.close(); }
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
      // (changed with the owner's of 12-10: one off here stands under Connectors too, off, its row switching it on)
      assert.deepEqual(allOf(pane, "plg-only").map(said), ["GitHub and Stripe (an update waits) bring only a connector, so they're under Connectors."]);
      assert.deepEqual(v.tabs()[1], "*Plugins3", "the plugins listed here");
      // Its name opens its sheet; so does a name under the rows.
      allWhere(rows[0], (e) => e.classList?.contains("plg-item-name"))[0].dispatch("click");
      await flush();
      assert.ok(v.read.includes("/api/plugins/installed/sentry%40m"), v.read.join("\n"));
      allWhere(allOf(pane, "plg-only")[0], (e) => e.tagName === "BUTTON")[1].dispatch("click");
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

  // (fails before: yes — the review of 12-10: a plugin switched under Plugins left the Connectors tab — its rows, its count,
  // its mark — as it was read, and Connectors drawn again left Plugins as it was)
  test("the tabs keep up with each other: a plugin switched here reads Connectors again; Connectors drawn again since Plugins was read reads it as it shows, else nothing", async () => {
    installed = { all: ALL };
    reads = { "/plugins/installed/sentry%40m/where": { places: [{ place: "all", label: "all chats", kind: "all" }], at: { all: { on: true, set: true, from: null } }, chats: { on: 0, off: 0 } } };
    const v = await libraryAt("#/library/installed-plugins");
    try {
      const lists = () => v.read.filter((u) => u.startsWith("/api/mcp-servers?scope=")).length;
      const plugins = () => v.read.filter((u) => u.startsWith("/api/plugins/installed?place=")).length;
      const was = lists();
      allOf(allOf(v.lib(), "plg-item")[0], "lib-where")[0].dispatch("click");
      await flush();
      const sw = allWhere(document.body, (e) => e.getAttribute?.("role") === "switch")[0];
      assert.ok(sw, said(document.body));
      sw.dispatch("click");
      await flush();
      assert.deepEqual(v.sent.find((s) => s[1] === "/plugins/installed/sentry%40m/on"), ["POST", "/plugins/installed/sentry%40m/on", { place: "all", on: false }]);
      assert.equal(lists(), was + 1, "Connectors read again");
      // Shown with nothing new there: nothing read.
      const p0 = plugins();
      await v.press("Connectors");
      await v.press("Plugins");
      assert.equal(plugins(), p0);
      // Connectors drawn again — another place shown there —: Plugins is read as it shows, once.
      await v.press("Connectors");
      allOf(allOf(v.lib(), "plg-connectors")[0], "lib-lens-btn")[0].dispatch("click");
      await flush();
      const item = allOf(document.body, "zc-menu-item").find((b) => said(b).startsWith("northwind"));
      assert.ok(item, said(document.body));
      item.dispatch("click");
      await flush();
      await v.press("Plugins");
      assert.equal(plugins(), p0 + 1);
      await v.press("Connectors");
      await v.press("Plugins");
      assert.equal(plugins(), p0 + 1, "once");
    } finally { v.close(); installed = {}; reads = {}; }
  });
});

describe("Get plugins (Product's redesign of 12-10, mock 20)", () => {
  /** Words as a person reads them, each element's apart from the next. @param {any} el @returns {string} */
  const said = (el) => (el.nodeType === 3 ? String(el.textContent) : [...(el.childNodes || [])].map(said).join(" ")).replace(/\s+/g, " ").trim();
  /** @param {Record<string, number>} o */
  const brings = (o) => ({ servers: 0, lsp: 0, skills: 0, hooks: 0, commands: 0, agents: 0, ...o });
  /** A marketplace as the sources list it. @param {Record<string, any>} o */
  const market = (o) => ({ from: "claude", description: "", owner: "", root: "", origin: "", updated: "", count: 0, error: "", ...o });
  const FOUND = {
    line: "",
    claude: {
      there: true, error: "",
      marketplaces: [
        market({ id: "claude/claude-plugins-official", name: "claude-plugins-official", title: "official", count: 309, origin: "github.com/anthropics/claude-plugins-official" }),
        market({ id: "claude/gone", name: "gone", title: "gone", origin: "github.com/someone/gone", error: "its folder C:\\cc\\gone is not there" }),
      ],
      installed: [
        { name: "playwright", title: "Playwright runner", description: "Drive a browser to test pages.", version: "2.3.0", marketplace: "claude-plugins-official", from: "claude", addFrom: "claude/claude-plugins-official", installed: "", brings: brings({ servers: 1, skills: 2 }) },
        { name: "sentry", title: "Sentry tools", description: "Errors and releases.", version: "1.4.0", marketplace: "claude-plugins-official", from: "claude", addFrom: "claude/claude-plugins-official", installed: "sentry@claude-plugins-official", brings: null },
        { name: "ux-copy", title: "ux-copy", description: "", version: "1", marketplace: "elsewhere", from: "claude-desktop", addFrom: "", installed: "", brings: null },
      ],
    },
    directory: { there: true, count: 1240, fetchedAt: "", error: "" },
    codex: { there: true, error: "", marketplaces: [], installed: [{ name: "docker", title: "Docker helper", description: "Containers here.", version: "0.9.0", marketplace: "openai-curated", from: "codex", enabled: true, addFrom: "codex/openai-curated", installed: "", brings: brings({ servers: 1, commands: 1 }) }] },
    added: [market({ id: "added/abc", from: "added", name: "acme-internal", title: "acme-internal", count: 12, origin: "github.com/acme/internal", updated: "2026-11-30T10:00:00.000Z" })],
  };
  /** The official marketplace's plugins, 31 of them: Sentry installed, Playwright in Claude Code, Datadog with a connector and a hook. */
  const OFFICIAL = Array.from({ length: 31 }, (_, i) =>
    i === 0 ? { name: "sentry", title: "Sentry tools", version: "1.4.0", description: "Errors and releases.", where: "", installedIn: [], installed: "sentry@claude-plugins-official", brings: brings({ servers: 1, skills: 2 }) }
      : i === 1 ? { name: "playwright", title: "Playwright runner", version: "2.3.0", description: "", where: "", installedIn: ["Claude Code"], installed: "", brings: null }
        : i === 2 ? { name: "datadog", title: "Datadog", version: "1.2.0", description: "Logs and monitors.", where: "github.com/datadog/plugin", installedIn: [], installed: "", brings: brings({ servers: 1, hooks: 1 }) }
          : { name: `p${i}`, title: `P${i}`, version: "", description: "", where: "", installedIn: [], installed: "", brings: null });
  const page = (/** @type {URLSearchParams} */ q) => {
    const from = Number(q.get("offset") || 0);
    const limit = Number(q.get("limit") || 30);
    return { market: { id: q.get("id"), name: "claude-plugins-official" }, total: OFFICIAL.length, plugins: OFFICIAL.slice(from, from + limit) };
  };
  /** The page's source buttons: picked marked, then the name, the line under it and the count, as read. @param {any} lib */
  const sources = (lib) => allOf(lib, "gp-src").map((b) => `${b.getAttribute("aria-current") === "true" ? "*" : ""}${said(b)}`);
  /** @param {any} lib */
  const cards = (lib) => allOf(lib, "gp-card");
  /** A card's name, its chips, and its foot. @param {any} c */
  const cardSaid = (c) => [said(allOf(c, "gp-card-t")[0]), allOf(c, "plg-brings-chip").map(said), said(allOf(c, "gp-card-foot")[0])];
  /** A button of the page by its words. @param {any} el @param {string} words */
  const pressIn = async (el, words) => {
    const b = allWhere(el, (e) => e.tagName === "BUTTON" && said(e) === words).at(-1);
    assert.ok(b, `"${words}" in ${said(el)}`);
    b.dispatch("click");
    await flush();
  };

  // (fails before: yes — Get plugins was a dropdown of sources over rows that said nothing of what each plugin brings,
  // nor that one was installed here, and a marketplace that can't be read said "It lists no plugin.")
  test("where plugins come from, each with its count or why it can't be read; a source's cards, Installed and Open or Add…, Show 30 more", async () => {
    const preview = { id: "", name: "datadog", title: "Datadog", version: "1.2.0", parts: { servers: [], lsp: [], hooks: [], skills: [], commands: [], agents: [], asks: [], notHere: [] }, weight: 0 };
    shop = { found: FOUND, page, writes: { "POST /plugins/preview": preview, "POST /plugins/install": { ok: true, plugin: { id: "datadog@claude-plugins-official" } } } };
    const v = await libraryAt("#/library/get-plugins");
    try {
      const lib = v.lib();
      assert.deepEqual(sources(lib), [
        "On this computer what your other apps have 4",
        "*Claude Code · official a marketplace Claude Code uses 309",
        "Claude Code · gone can't be read",
        "Anthropic's directory plugins reviewed by Anthropic 1,240",
        "acme-internal yours · updated Nov 30 12",
        "Add a marketplace…",
      ], "the first marketplace that can be read, shown");
      assert.ok(v.read.includes("/api/plugins/entries?id=claude%2Fclaude-plugins-official&q=&limit=30&offset=0"), v.read.join("\n"));
      assert.equal(said(allOf(lib, "gp-head-t")[0]), "Claude Code · official 309 plugins");
      assert.deepEqual(cards(lib).slice(0, 3).map(cardSaid), [
        ["Sentry tools 1.4.0", ["Connector", "2 skills"], "Installed Open"],
        ["Playwright runner 2.3.0", [], "In Claude Code Add…"],
        ["Datadog 1.2.0", ["Connector", "1 hook"], "Add…"],
      ]);
      assert.equal(allOf(cards(lib)[2], "gp-card-t")[0].getAttribute("title"), "From github.com/datadog/plugin");
      assert.equal(said(allOf(lib, "gp-foot")[0]), "Show 30 more 30 of 31");
      await pressIn(lib, "Show 30 more");
      assert.ok(v.read.includes("/api/plugins/entries?id=claude%2Fclaude-plugins-official&q=&limit=30&offset=30"), v.read.join("\n"));
      assert.equal(cards(lib).length, 31);
      assert.equal(allOf(lib, "gp-foot")[0].hasAttribute("hidden"), true, "all shown");
      // Installed: Open is its sheet; Add… opens the install sheet, which installs nothing on the press.
      await pressIn(cards(lib)[0], "Open");
      assert.ok(v.read.includes("/api/plugins/installed/sentry%40claude-plugins-official"), v.read.join("\n"));
      await pressIn(cards(lib)[2], "Add…");
      assert.deepEqual(v.sent.map((s) => s.slice(0, 2)), [["POST", "/plugins/preview"]]);
      assert.deepEqual(v.sent[0][2], { from: "claude/claude-plugins-official", name: "datadog" });
      // Installed from its card: what is found is read again, and the source shows as many cards as it did.
      const sheet = allOf(document.body, "plg-sheet")[0];
      const all = allOf(sheet, "plg-place").find((r) => r.getAttribute("data-at") === "all").querySelector("input");
      all.checked = true;
      all.dispatch("change");
      await pressIn(sheet, "Install for All chats");
      assert.deepEqual(v.sent.map((s) => s.slice(0, 2)).slice(1), [["POST", "/plugins/install"], ["POST", "/plugins/installed/datadog%40claude-plugins-official/on"]]);
      assert.equal(v.read.filter((u) => u === "/api/plugins/sources").length, 2);
      assert.equal(v.read.at(-1), "/api/plugins/entries?id=claude%2Fclaude-plugins-official&q=&limit=31&offset=0");
      assert.equal(cards(lib).length, 31);
      // A marketplace that can't be read says why, in its own words, and nothing is read of it.
      await pressIn(allOf(lib, "gp-sources")[0], "Claude Code · gone can't be read");
      assert.equal(said(allOf(lib, "gp-bad")[0]), "Filament can't read this marketplace. Its folder C:\\cc\\gone is not there.");
      assert.ok(!v.read.some((u) => u.includes("id=claude%2Fgone")), v.read.join("\n"));
      assert.equal(v.read.filter((u) => u === "/api/plugins/sources").length, 2, "a source picked reads nothing found again");
    } finally { v.close(); shop = {}; }
  });

  // (fails before: yes — the review of 12-10, with the owner's word: Anthropic's directory's cards said nothing of what
  // they bring, as nothing looked at their repositories, and a card looked at later stayed as first drawn)
  test("a card whose repository is still looked at says so; asked again in a while, its chips are put in place and nothing else is drawn again; once all are in, nothing more is asked", async () => {
    // Linear's look comes in at the first ask again; Notion's could not be read, at the second.
    const plugin = (/** @type {string} */ name, /** @type {any} */ o = {}) => ({ name, title: name, version: "", description: "", where: "", installedIn: [], installed: "", brings: null, ...o });
    const answers = [
      [plugin("sentry", { brings: brings({ skills: 2 }) }), plugin("linear", { reading: true }), plugin("notion", { reading: true })],
      [plugin("sentry", { brings: brings({ skills: 2 }) }), plugin("linear", { brings: brings({ servers: 1 }) }), plugin("notion", { reading: true })],
      [plugin("sentry", { brings: brings({ skills: 2 }) }), plugin("linear", { brings: brings({ servers: 1 }) }), plugin("notion")],
    ];
    let asked = 0;
    shop = { found: FOUND, page: () => { const plugins = answers[Math.min(asked++, answers.length - 1)]; return { market: { id: "directory" }, total: 3, reading: plugins.filter((p) => p.reading).length, plugins }; } };
    mockTimers(mock.timers, { apis: ["setTimeout"] });
    const v = await libraryAt("#/library/get-plugins");
    try {
      const lib = v.lib();
      const brought = () => cards(lib).map((c) => [said(allOf(c, "gp-card-t")[0]), said(allOf(c, "plg-brings")[0] || { textContent: "" })]);
      assert.deepEqual(brought(), [["sentry", "2 skills"], ["linear", "Reading what it brings…"], ["notion", "Reading what it brings…"]]);
      const drawn = cards(lib);
      const reads = () => v.read.filter((u) => u.startsWith("/api/plugins/entries?")).length;
      assert.equal(reads(), 1);
      mock.timers.tick(3000);
      await flush();
      assert.equal(v.read.at(-1), "/api/plugins/entries?id=claude%2Fclaude-plugins-official&q=&limit=30&offset=0");
      assert.deepEqual(brought(), [["sentry", "2 skills"], ["linear", "Connector"], ["notion", "Reading what it brings…"]]);
      assert.ok(cards(lib).every((c, i) => c === drawn[i]), "the cards are those drawn first: the focus and the scroll stay");
      mock.timers.tick(3000);
      await flush();
      assert.deepEqual(brought(), [["sentry", "2 skills"], ["linear", "Connector"], ["notion", ""]], "one that could not be read says nothing it does not know");
      assert.equal(reads(), 3);
      mock.timers.tick(30_000);
      await flush();
      assert.equal(reads(), 3, "all in: nothing more asked");
    } finally { mock.timers.reset(); v.close(); shop = {}; }
  });

  // (fails before: yes — the review of 12-10: installed with a connector over the web, it went on to its setup on the
  // place picked, and the list that setup replaced, read again as the sheet closed, answered late and set the Connectors
  // tab's count for All chats)
  test("installed for a project with a connector over the web: its setup there; the list it replaced, answering late, says nothing on the tab", async () => {
    const preview = { id: "", name: "datadog", title: "Datadog", version: "1.2.0", parts: { servers: [{ name: "datadog", as: "datadog", runs: "https://mcp.datadoghq.com/mcp", remote: true }], lsp: [], hooks: [], skills: [], commands: [], agents: [], asks: [], notHere: [] }, weight: 0 };
    shop = { found: FOUND, page, writes: { "POST /plugins/preview": preview, "POST /plugins/install": { ok: true, plugin: { id: "datadog@claude-plugins-official" } } } };
    const v = await libraryAt("#/library/get-plugins");
    try {
      const lib = v.lib();
      /** @type {(a: any) => void} */
      let land = () => {};
      // All chats' list, read again as the sheet closes, answers once the project's is drawn.
      reads = {
        "/mcp-servers?scope=all": () => new Promise((r) => { land = r; }),
        "/plugins/connectors/setup?id=datadog%40claude-plugins-official&place=project%3Aw1": {
          plugin: "datadog@claude-plugins-official", title: "Datadog", place: "project:w1", label: "northwind", on: true,
          servers: [{ name: "datadog", remote: true, host: "mcp.datadoghq.com", runs: "https://mcp.datadoghq.com/mcp", program: "", missing: false }], needs: [],
        },
      };
      await pressIn(cards(lib)[2], "Add…");
      const sheet = allOf(document.body, "plg-sheet")[0];
      const at = allOf(sheet, "plg-place").find((r) => r.getAttribute("data-at") === "project:w1").querySelector("input");
      at.checked = true;
      at.dispatch("change");
      await pressIn(sheet, "Install for northwind");
      assert.deepEqual(v.shown(), ["connectors"]);
      assert.ok(v.read.includes("/api/mcp-servers?scope=project%3Aw1"), v.read.join("\n"));
      assert.equal(v.tabs()[0], "*Connectors0");
      const row = (/** @type {string} */ name) => ({ name, kind: "http", spec: { name, url: `https://${name}.dev/mcp` }, from: "global", on: true, own: true, orphan: false, test: null, signIn: null });
      land({ scope: "all", at: "global", label: "all chats", held: false, unread: [], servers: [row("a"), row("b"), row("c")] });
      await flush();
      assert.equal(v.tabs()[0], "*Connectors0", "northwind's count stands");
    } finally { v.close(); shop = {}; reads = {}; }
  });

  // (fails before: yes — what the apps here have were chips that said nothing of what each brings, nor that one was
  // installed here already; and its heading named Claude Code and Codex alone, over a Claude Desktop plugin)
  test("On this computer: what the apps here have, Installed, Add… where its marketplace is here, dimmed where it is not", async () => {
    shop = { found: FOUND, page };
    const v = await libraryAt("#/library/get-plugins");
    try {
      const lib = v.lib();
      await pressIn(allOf(lib, "gp-sources")[0], "On this computer what your other apps have 4");
      assert.equal(said(allOf(lib, "gp-head-t")[0]), "On this computer plugins Claude Code, Claude Desktop and Codex have installed for themselves");
      assert.deepEqual(cards(lib).map(cardSaid), [
        ["Playwright runner 2.3.0", ["Connector", "2 skills"], "In Claude Code Add…"],
        ["Sentry tools 1.4.0", [], "Installed Open"],
        ["ux-copy Claude Desktop", [], "Add…"],
        ["Docker helper 0.9.0", ["Connector", "1 command"], "In Codex Add…"],
      ]);
      const ux = cards(lib)[2];
      assert.deepEqual([ux.classList.contains("is-dim"), said(allOf(ux, "gp-card-desc")[0]), allWhere(ux, (e) => e.tagName === "BUTTON")[0].hasAttribute("disabled")], [true, "Its marketplace is not on this computer, so Filament has nowhere to add it from.", true]);
      await pressIn(cards(lib)[3], "Add…");
      assert.deepEqual(v.sent.at(-1), ["POST", "/plugins/preview", { from: "codex/openai-curated", name: "docker" }]);
    } finally { v.close(); shop = {}; }
  });

  // (fails before: yes — Refresh and Remove stood by the dropdown for the source picked, Add a marketplace… folded under
  // the list)
  test("yours: ⋯ refreshes its list or removes it; Add a marketplace… adds one by what you type and shows it", async () => {
    shop = {
      found: FOUND, page,
      writes: { "POST /plugins/marketplaces": { ok: true, marketplace: { id: "added/abc", title: "acme-internal" } } },
    };
    const v = await libraryAt("#/library/get-plugins");
    try {
      const lib = v.lib();
      const more = allWhere(lib, (e) => e.tagName === "BUTTON" && e.getAttribute("title") === "More for acme-internal")[0];
      assert.ok(more, "⋯ on yours alone");
      assert.equal(allWhere(lib, (e) => e.tagName === "BUTTON" && String(e.getAttribute("title") || "").startsWith("More for")).length, 1);
      more.dispatch("click");
      await flush();
      assert.deepEqual(allOf(document.body, "zc-menu-item").map(said), ["Refresh its list", "Remove…"]);
      allOf(document.body, "zc-menu-item")[0].dispatch("click");
      await flush();
      assert.deepEqual(v.sent.at(-1)?.slice(0, 2), ["POST", "/plugins/marketplaces/added%2Fabc/refresh"]);
      assert.equal(v.read.filter((u) => u === "/api/plugins/sources").length, 2, "read again, its count with it");
      assert.ok(sources(lib).includes("*acme-internal yours · updated Nov 30 12"), sources(lib).join("\n"));
      // Add a marketplace…: its field opens under the list; what you type is added, and it is shown.
      await pressIn(allOf(lib, "gp-sources")[0], "Add a marketplace…");
      const form = allOf(lib, "gp-add-form")[0];
      assert.equal(form.hasAttribute("hidden"), false);
      // What it takes, under the field (a placeholder that long was cut off at the column's width).
      const hint = allOf(form, "plg-quiet")[0];
      assert.deepEqual([said(hint), form.querySelector("input").getAttribute("aria-describedby")], ["A GitHub owner/repo, a git or marketplace.json address, or a folder on this computer.", hint.getAttribute("id")]);
      form.querySelector("input").value = "acme/internal";
      await pressIn(form, "Add marketplace");
      assert.deepEqual(v.sent.at(-1), ["POST", "/plugins/marketplaces", { source: "acme/internal" }]);
      assert.equal(v.read.filter((u) => u === "/api/plugins/sources").length, 3);
      assert.ok(sources(lib)[4].startsWith("*acme-internal"), sources(lib).join("\n"));
    } finally { v.close(); shop = {}; }
  });

  // (fails before: yes — with no marketplace here, Get plugins offered no way but typing a marketplace's address)
  test("with no marketplace on this computer: it says so, and one press adds Anthropic's", async () => {
    shop = {
      found: { line: "", claude: { there: false, error: "", marketplaces: [], installed: [] }, directory: { there: false, count: 0, fetchedAt: "", error: "" }, codex: { there: false, error: "", marketplaces: [], installed: [] }, added: [] },
      page,
    };
    const v = await libraryAt("#/library/get-plugins");
    try {
      const lib = v.lib();
      assert.deepEqual(sources(lib), ["*On this computer what your other apps have 0", "Add a marketplace…"]);
      assert.ok(said(allOf(lib, "gp-none")[0]).startsWith("No marketplace is on this computer yet."), said(lib));
      assert.equal(said(allOf(lib, "gp-main")[0]).endsWith("Claude Code, Claude Desktop and Codex have no plugins installed on this computer."), true, said(lib));
      await pressIn(lib, "Add Anthropic's marketplace");
      assert.deepEqual(v.sent.at(-1)?.slice(0, 2), ["POST", "/plugins/connectors/anthropic"]);
    } finally { v.close(); shop = {}; }
  });

  // (fails before: yes — the column drawn anew dropped the keyboard's place: a source picked with Enter left the focus on
  // the page's body)
  test("the keyboard stays where it was: on the source picked, and in the field Add a marketplace… opens", async () => {
    shop = { found: FOUND, page };
    const v = await libraryAt("#/library/get-plugins");
    const unfocus = stubFocus();
    try {
      const lib = v.lib();
      const src = (/** @type {string} */ id) => allOf(lib, "gp-src").find((b) => b.getAttribute("data-src") === id);
      const dir = src("directory");
      dir.focus();
      dir.dispatch("click");
      await flush();
      const now = /** @type {any} */ (document.activeElement);
      assert.deepEqual([now.getAttribute("data-src"), now === dir, now.getAttribute("aria-current")], ["directory", false, "true"], "the source drawn anew has it");
      src("add-marketplace").focus();
      src("add-marketplace").dispatch("click");
      await flush();
      const form = allOf(lib, "gp-add-form")[0];
      assert.equal(document.activeElement, form.querySelector("input"));
      // (fails before: yes — the review of 12-10: a refusal was said where nothing announced it, and a marketplace added
      // left the focus in the field its form hid)
      shop.writes = { "POST /plugins/marketplaces": new Error("Not a marketplace: acme/nothing") };
      form.querySelector("input").value = "acme/nothing";
      await pressIn(form, "Add marketplace");
      const err = allOf(form, "gp-add-err")[0];
      assert.deepEqual([err.getAttribute("role"), err.hasAttribute("hidden"), said(err)], ["alert", false, "Not a marketplace: acme/nothing"], "announced as it is said");
      shop.writes = { "POST /plugins/marketplaces": { ok: true, marketplace: { id: "added/abc", title: "acme-internal" } } };
      form.querySelector("input").value = "acme/internal";
      await pressIn(form, "Add marketplace");
      assert.equal(form.hasAttribute("hidden"), true);
      const at = /** @type {any} */ (document.activeElement);
      assert.deepEqual([at.getAttribute("data-src"), at.getAttribute("aria-current")], ["added/abc", "true"], "on the marketplace added, shown");
    } finally { unfocus(); v.close(); shop = {}; }
  });

  // (fails before: yes — the review of 12-10: a search typed, then another source picked within its wait: the search read
  // for the source left, and the first page of the one picked, answering after it, was dropped)
  test("a search typed, then another source picked before it reads: the one picked shows its first page; the search reads nothing", async () => {
    shop = { found: FOUND, page };
    const v = await libraryAt("#/library/get-plugins");
    try {
      const lib = v.lib();
      const q = allOf(lib, "gp-q")[0];
      q.value = "sentry";
      q.dispatch("input");
      /** @type {(a: any) => void} */
      let land = () => {};
      reads = { "/plugins/entries?id=added%2Fabc&q=&limit=30&offset=0": () => new Promise((r) => { land = r; }) };
      await pressIn(allOf(lib, "gp-sources")[0], "acme-internal yours · updated Nov 30 12");
      await new Promise((r) => setTimeout(r, 300));
      land({ market: { id: "added/abc", name: "acme-internal" }, total: 1, plugins: [{ name: "acme-lint", title: "Acme lint", version: "1.0.0", description: "", where: "", installedIn: [], installed: "", brings: null }] });
      await flush();
      assert.deepEqual(cards(lib).map((c) => said(allOf(c, "gp-card-t")[0])), ["Acme lint 1.0.0"]);
      assert.ok(!v.read.some((u) => u.includes("q=sentry")), v.read.join("\n"));
    } finally { v.close(); shop = {}; reads = {}; }
  });

  // (fails before: yes — the review of 12-10: what is found read again — a plugin installed — put back the source shown as
  // the read began over one picked meanwhile)
  test("what is found read again while another source is picked: the one picked stays", async () => {
    const preview = { id: "", name: "datadog", title: "Datadog", version: "1.2.0", parts: { servers: [], lsp: [], hooks: [], skills: [], commands: [], agents: [], asks: [], notHere: [] }, weight: 0 };
    /** @type {((a: any) => void) | null} */
    let hold = null;
    /** @type {Promise<any> | null} */
    let held = null;
    shop = { found: () => held || FOUND, page, writes: { "POST /plugins/preview": preview, "POST /plugins/install": { ok: true, plugin: { id: "datadog@claude-plugins-official" } } } };
    const v = await libraryAt("#/library/get-plugins");
    try {
      const lib = v.lib();
      await pressIn(cards(lib)[2], "Add…");
      const sheet = allOf(document.body, "plg-sheet")[0];
      const all = allOf(sheet, "plg-place").find((r) => r.getAttribute("data-at") === "all").querySelector("input");
      all.checked = true;
      all.dispatch("change");
      held = new Promise((r) => { hold = r; });
      await pressIn(sheet, "Install for All chats");
      await pressIn(allOf(lib, "gp-sources")[0], "acme-internal yours · updated Nov 30 12");
      held = null;
      /** @type {any} */ (hold)(FOUND);
      await flush();
      assert.equal(sources(lib).find((s) => s.startsWith("*")), "*acme-internal yours · updated Nov 30 12");
      assert.equal(said(allOf(lib, "gp-head-t")[0]).startsWith("acme-internal"), true, said(allOf(lib, "gp-head-t")[0]));
    } finally { v.close(); shop = {}; }
  });

  // (fails before: yes — what is found, failing once, said so until the page was opened again)
  test("what is found failing to read says why, and the tab shown again reads it again", async () => {
    let failing = true;
    shop = { found: () => (failing ? ((failing = false), new Error("Claude Code's folder could not be read")) : FOUND), page };
    const v = await libraryAt("#/library/get-plugins");
    try {
      assert.equal(said(allOf(allOf(v.lib(), "gp-main")[0], "spc-missing")[0]), "Claude Code's folder could not be read");
      await v.press("Plugins");
      await v.press("Get plugins");
      assert.equal(v.read.filter((u) => u === "/api/plugins/sources").length, 2);
      assert.equal(sources(v.lib())[1], "*Claude Code · official a marketplace Claude Code uses 309");
    } finally { v.close(); shop = {}; }
  });

  // (fails before: yes — the Plugins tab said nothing of what the apps here have that could be added)
  test("the Plugins tab's On this computer card names what you could add here, and See them shows them", async () => {
    shop = { found: FOUND, page };
    const v = await libraryAt("#/library/installed-plugins");
    try {
      const lib = v.lib();
      assert.equal(said(allOf(lib, "plg-local-card")[0]), "On this computer Claude Code and Codex have 2 plugins you could add here: Playwright runner and Docker helper. See them");
      await pressIn(allOf(lib, "plg-local-card")[0], "See them");
      assert.deepEqual([v.shown(), v.moved.at(-1)], [["store"], "push #/library/get-plugins"]);
      assert.equal(sources(lib)[0], "*On this computer what your other apps have 4");
      assert.equal(v.read.filter((u) => u === "/api/plugins/sources").length, 1, "what is found is read once for both tabs");
    } finally { v.close(); shop = {}; }
  });
});

describe("the left bar", () => {
  /** The feed's streams the pages opened: lib/bus.js opens one for the module, which every bar made here hears. @type {any[]} */
  const feeds = [];
  test("Plugins & Connectors counts each thing once: the plugins installed, and the connectors that are no plugin's", async () => {
    const { pluginsCount } = await import("../src/ui/harness/lib/library-rows.js");
    const plugins = { plugins: [{ id: "linear@m" }, { id: "guard@m" }] };
    // linear's server comes with its plugin; a switch left for a server that is gone is no connector.
    const servers = { servers: [{ name: "github" }, { name: "linear", plugin: "linear@m" }, { name: "fs" }, { name: "old", orphan: true }] };
    assert.equal(pluginsCount(plugins, servers, {}), 4);
    // (fails before: yes — the owner's of 12-29: an IDE's connector, kept by its projects, counted nowhere)
    assert.equal(pluginsCount(plugins, servers, { held: [{ name: "clion", places: ["project:a", "project:b"] }] }), 5, "one only some projects hold, as its page lists it");
    assert.deepEqual([pluginsCount(null, servers, {}), pluginsCount(plugins, null, {}), pluginsCount(plugins, servers, null), pluginsCount({}, {}, {})], [null, null, null, 0], "a list not read leaves it blank");
  });

  test("one row, Plugins & Connectors, its count drawn with the bar and again when the feed says a connector or a plugin moved; it opens the page `plugins`", async () => {
    const doc = stubDocument();
    const g = /** @type {any} */ (globalThis);
    const had = { EventSource: g.EventSource, fetch: g.fetch, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener, localStorage: g.localStorage };
    const d = /** @type {any} */ (document);
    d.addEventListener = () => {};
    d.removeEventListener = () => {};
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

  // (fails before: yes — the drive of 12-10: a skill made on its page left Skills at its old count until the bar's next
  // read, minutes later)
  test("Skills counts again when the feed says the list of skills moved", async () => {
    const doc = stubDocument();
    const g = /** @type {any} */ (globalThis);
    const had = { EventSource: g.EventSource, fetch: g.fetch, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener, localStorage: g.localStorage };
    const d = /** @type {any} */ (document);
    d.addEventListener = () => {};
    d.removeEventListener = () => {};
    g.EventSource = class { constructor() { feeds.push(this); } addEventListener() {} close() {} };
    g.addEventListener = () => {};
    g.removeEventListener = () => {};
    g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    let skills = [{ name: "filament-skill" }, { name: "filament-tools" }];
    g.fetch = async (/** @type {string} */ url) => ({
      ok: true, status: 200,
      json: async () => (url === "/api/skills?place=all" ? { skills } : { sessions: [], projects: [], runs: [] }),
    });
    try {
      const { createSidebar } = await import("../src/ui/harness/sidebar.js");
      const host = /** @type {any} */ (document.createElement("div"));
      const sb = createSidebar(host, { onNew() {}, onSettings() {}, onHide() {}, onSelectChat() {}, onOpen() {}, onChanged() {}, onLibrary() {} });
      await sb.load();
      await flush();
      const row = allOf(host, "lib-row").find((r) => allOf(r, "lib-label")[0].textContent === "Skills");
      const count = () => allOf(row, "lib-count")[0].textContent;
      assert.equal(count(), "2");
      skills = [...skills, { name: "release-checks" }];
      for (const f of feeds) f.onmessage?.({ data: JSON.stringify({ type: "skills-changed" }) });
      await flush();
      assert.equal(count(), "3", "drawn again at once, not two minutes later");
    } finally {
      for (const [k, v] of Object.entries(had)) {
        if (v === undefined) delete g[k];
        else g[k] = v;
      }
      doc.restore();
    }
  });

  // (fails before: yes — the owner's of 12-10: Memory and Artifacts kept their old counts until the bar's next read,
  // minutes later, after a memory was kept or an artifact published or deleted)
  test("Memory counts again once a burst of the feed's claims is over; Artifacts when one is published or deleted, not renamed or its data", async () => {
    const doc = stubDocument();
    const g = /** @type {any} */ (globalThis);
    const had = { EventSource: g.EventSource, fetch: g.fetch, addEventListener: g.addEventListener, removeEventListener: g.removeEventListener, localStorage: g.localStorage };
    const d = /** @type {any} */ (document);
    d.addEventListener = () => {};
    d.removeEventListener = () => {};
    g.EventSource = class { constructor() { feeds.push(this); } addEventListener() {} close() {} };
    g.addEventListener = () => {};
    g.removeEventListener = () => {};
    g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    let scopes = [{ scope: "global", claims: 3 }, { scope: "p1", claims: 2 }];
    let artifacts = [{ name: "tracker" }];
    /** @type {string[]} */
    const read = [];
    g.fetch = async (/** @type {string} */ url) => {
      read.push(url);
      return { ok: true, status: 200, json: async () => (url === "/api/memory/claims/scopes" ? { scopes } : url === "/api/artifacts" ? { artifacts } : { sessions: [], projects: [], runs: [] }) };
    };
    try {
      const { createSidebar } = await import("../src/ui/harness/sidebar.js");
      const host = /** @type {any} */ (document.createElement("div"));
      const sb = createSidebar(host, { onNew() {}, onSettings() {}, onHide() {}, onSelectChat() {}, onOpen() {}, onChanged() {}, onLibrary() {} });
      await sb.load();
      await flush();
      const countOf = (/** @type {string} */ label) => allOf(allOf(host, "lib-row").find((r) => allOf(r, "lib-label")[0].textContent === label), "lib-count")[0].textContent;
      assert.deepEqual([countOf("Memory"), countOf("Artifacts")], ["5", "1"]);
      mockTimers(mock.timers, { apis: ["setTimeout"] });
      /** What the feed says, heard by the page. @param {any} msg */
      const say = async (msg) => {
        for (const f of feeds) f.onmessage?.({ data: JSON.stringify(msg) });
        await flush();
      };
      // Memory writes its claims a page at a time: a burst of them is read once, after it, as one alone is. (The bars the
      // tests before made hear the feed too: each reads its own.)
      const scopesRead = () => read.filter((u) => u === "/api/memory/claims/scopes").length;
      scopes = [{ scope: "global", claims: 4 }, { scope: "p1", claims: 2 }];
      let before = scopesRead();
      await say({ type: "claims", prev: "1:10", last: "1:11", changes: [{}] });
      assert.equal(countOf("Memory"), "5", "not yet: a burst may go on");
      mock.timers.tick(750);
      await flush();
      assert.equal(countOf("Memory"), "6", "drawn again, not two minutes later");
      const alone = scopesRead() - before;
      scopes = [{ scope: "global", claims: 4 }, { scope: "p1", claims: 3 }];
      before = scopesRead();
      await say({ type: "claims", prev: "1:11", last: "1:12", changes: [{}] });
      await say({ type: "claims", prev: "1:12", last: "1:13", changes: [{}] });
      mock.timers.tick(750);
      await flush();
      assert.equal(countOf("Memory"), "7");
      assert.equal(scopesRead() - before, alone, "two pages read once, as one is");
      // An artifact published, then one deleted: Artifacts counts again; a rename or its page's data does not ask.
      artifacts = [{ name: "tracker" }, { name: "report" }];
      await say({ type: "artifact", name: "report", v: 1, title: "Report" });
      mock.timers.tick(750);
      await flush();
      assert.equal(countOf("Artifacts"), "2");
      const asked = read.filter((u) => u === "/api/artifacts").length;
      await say({ type: "artifact", name: "report", change: "renamed" });
      await say({ type: "artifact", name: "report", change: "data", collection: "rows" });
      mock.timers.tick(750);
      await flush();
      assert.equal(read.filter((u) => u === "/api/artifacts").length, asked, "nothing read for a rename or its data");
      artifacts = [{ name: "report" }];
      await say({ type: "artifact", name: "tracker", change: "deleted" });
      mock.timers.tick(750);
      await flush();
      assert.equal(countOf("Artifacts"), "1");
    } finally {
      mock.timers.reset();
      for (const [k, v] of Object.entries(had)) {
        if (v === undefined) delete g[k];
        else g[k] = v;
      }
      doc.restore();
    }
  });
});
