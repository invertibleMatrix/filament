// @ts-check
// The chat view and the full view (lib/page-view.js): what a window opens on, the two commands, and the real shell laid
// out by each on the stub document. app.js's wiring is read from its source.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stubDocument } from "./helpers/dom-stub.js";
import { chooseView, chosenView, openingView, settledView, viewCommandOf, viewInAddress } from "../src/ui/harness/lib/page-view.js";
import { createNarrowNav } from "../src/ui/harness/lib/narrow-nav.js";
import { commandCatalog } from "../src/app/commands/registry.js";
import { CONFIG_SCHEMA, defaultsOf } from "../src/core/schema.js";
import { appSource } from "./helpers/page-source.js";

const g = /** @type {any} */ (globalThis);
/** @type {ReturnType<typeof stubDocument>} */
let doc;
/** @type {Record<string, any>} */
const had = {};
const shelf = () => {
  /** @type {Map<string, string>} */
  const m = new Map();
  return { m, getItem: (/** @type {string} */ k) => m.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => void m.set(k, String(v)), removeItem: (/** @type {string} */ k) => void m.delete(k) };
};
const STUBS = { localStorage: shelf(), sessionStorage: shelf(), addEventListener: () => {}, removeEventListener: () => {} };
before(() => {
  doc = stubDocument();
  for (const [k, v] of Object.entries(STUBS)) {
    had[k] = Object.getOwnPropertyDescriptor(g, k);
    Object.defineProperty(g, k, { value: v, configurable: true, writable: true });
  }
  g.window.matchMedia = () => ({ matches: false, addEventListener() {} });
  const d = /** @type {any} */ (doc.document);
  d.addEventListener ||= () => {};
  d.removeEventListener ||= () => {};
});
after(() => {
  for (const k of Object.keys(STUBS)) {
    if (had[k]) Object.defineProperty(g, k, had[k]);
    else delete g[k];
  }
  delete g.window.matchMedia;
  doc.restore();
});
beforeEach(() => {
  STUBS.localStorage.m.clear();
  STUBS.sessionStorage.m.clear();
});

/** @param {Record<string, any>} [o] @param {Record<string, any>} [header] */
const drawn = async (o = {}, header = {}) => {
  const { createShell } = await import("../src/ui/harness/shell.js");
  const noop = () => {};
  const root = document.createElement("div");
  const shell = /** @type {any} */ (createShell(/** @type {any} */ (root), { ...o, onHeader: { onFork: noop, onReload: noop, onRenamed: noop, onArchived: noop, onToast: noop, getChat: () => null, ...header } }));
  doc.document.body.append(root);
  return { shell, root };
};

test("/full and /chat are commands alone, in any case, and nothing else is", () => {
  for (const [text, view] of [["/full", "full"], ["/chat", "chat"], [" /FULL  ", "full"], ["/Chat\n", "chat"]]) assert.equal(viewCommandOf(text), view, text);
  for (const text of ["", "full", "/fuller", "/full view please", "/chats", "say /full", "/ full"]) assert.equal(viewCommandOf(text), null, text);
});

test("a window opens on its own choice, then its address's, then the setting; the setting waits for the next window", () => {
  assert.equal(openingView(""), "full");
  assert.equal(settledView("chat", ""), "chat");
  assert.equal(openingView(""), "chat", "the next page is drawn right before it reads the setting");
  assert.equal(openingView("?view=full"), "full");
  assert.equal(settledView("chat", "?view=full"), "full");
  chooseView("chat");
  assert.equal(chosenView(), "chat");
  assert.equal(openingView("?view=full"), "chat");
  assert.equal(settledView("full", "?view=full"), "chat", "a reload keeps what the person typed");
  assert.equal(viewInAddress("?view=wide"), null);
  STUBS.sessionStorage.m.clear();
  assert.equal(settledView(undefined, ""), "full", "an older configuration");
});

test("a browser that refuses its storage still opens a page", () => {
  const was = Object.getOwnPropertyDescriptor(g, "sessionStorage");
  Object.defineProperty(g, "sessionStorage", { configurable: true, get() { throw new Error("denied"); } });
  try {
    chooseView("chat");
    assert.equal(chosenView(), null);
    assert.equal(openingView("?view=chat"), "chat");
  } finally {
    Object.defineProperty(g, "sessionStorage", /** @type {any} */ (was));
  }
});

test("the chat view has no left bar and no rail, and its panes cover the chat; the full view brings them back", async () => {
  const { shell, root } = await drawn();
  // The stub document measures nothing: a row wide enough for the left bar to stand beside.
  /** @type {any} */ (root.querySelector(".split-row")).clientWidth = 1400;
  shell.setSidebar(true);
  const wide = shell.sidebarHost.style.width;
  assert.notEqual(wide, "0px");
  assert.equal(shell.room().full, false);
  let moved = 0;
  shell.onRoom(() => void moved++);
  shell.setView("chat");
  assert.equal(shell.view(), "chat");
  assert.equal(root.classList.contains("chat-view"), true);
  assert.equal(shell.sidebarHost.style.width, "0px");
  assert.equal(shell.collapsedRail.style.width, "0px");
  assert.equal(shell.sidebarOpen, false);
  assert.equal(shell.room().full, true);
  assert.equal(shell.widthClass(), "medium");
  assert.ok(moved > 0, "the panes are fitted again");
  shell.setSidebar(true);
  assert.equal(shell.sidebarHost.style.width, "0px");
  shell.setView("full");
  assert.equal(root.classList.contains("chat-view"), false);
  assert.equal(shell.sidebarHost.style.width, wide);
  assert.equal(shell.room().full, false);
  assert.equal(shell.widthClass(), "expanded");
});

test("a pane opened in the chat view has a way back to the chat, beside no header", async () => {
  let back = 0;
  const { shell, root } = await drawn({ view: "chat" }, { onBack: () => void back++ });
  assert.equal(shell.view(), "chat");
  const rail = { shown: false, setOpen: (/** @type {boolean} */ on) => void (rail.shown = on), openTab() {}, panes: () => [] };
  const nav = createNarrowNav({ shell, rail, views: { shows: (/** @type {string} */ id) => id === "chat", show() {} }, chat: () => null });
  nav.paint();
  assert.equal(root.classList.contains("can-back"), false, "the chat itself leads nowhere back");
  rail.shown = true;
  nav.paint();
  assert.equal(root.classList.contains("can-back"), true);
  const btn = /** @type {any} */ (root.querySelector(".view-bar")).querySelector("button");
  assert.equal(btn.getAttribute("aria-label"), "Back to the chat");
  btn.dispatch("click");
  assert.equal(back, 1);
  nav.back();
  assert.equal(rail.shown, false);
  const css = readFileSync("src/ui/harness.css", "utf8");
  assert.match(css, /\.app-shell\.chat-view > :is\(\.side-frame, \.side-gutter, \.collapsed-rail\), \.app-shell\.chat-view :is\(\.c-bar, \.drag-strip\) \{ display: none; \}/);
});

test("the chat another machine's desk shows keeps its header, whatever view it is told", async () => {
  const { shell, root } = await drawn({ chatOnly: true, view: "chat" });
  assert.equal(shell.view(), "full");
  assert.equal(root.classList.contains("chat-view"), false);
  shell.setView("chat");
  assert.equal(root.classList.contains("chat-view"), false);
});

test("the setting, the commands and the page say the same thing", () => {
  assert.equal(/** @type {any} */ (defaultsOf(CONFIG_SCHEMA)).ui.view, "full");
  const group = commandCatalog({}).groups.find((/** @type {any} */ x) => x.id === "window");
  assert.deepEqual(group?.commands.map((/** @type {any} */ c) => c.command), ["/chat", "/full"]);
  const app = appSource();
  assert.match(app, /onView: \(v\) => switchView\(v\)/);
  assert.match(app, /if \(!POPPED && !ALONE\) showView\(settledView\(state\.config\?\.ui\?\.view\)\);/);
});
