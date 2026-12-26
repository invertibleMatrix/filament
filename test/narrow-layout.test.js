// @ts-check
// The narrow layouts of 12-10 (src/ui/harness/lib/layout.js `widthClassOf`, lib/narrow-nav.js, shell.js, harness.css):
// where a host asks for them — the JetBrains panel —, and on a phone or a tablet, a page under 600 px shows one page at
// a time (the chats, a chat, a pane over it) and one under 1000 px shows a pane as a page over the chat; the header's ←
// goes back a step and its ⋮ holds the views and panes. The desktop app and a computer's browser lay out as they always
// have, at every width.
// (fails before: yes — the width classes and the narrow navigation are new)
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { widthClassOf, touchPage, COMPACT_MAX, MEDIUM_MAX } from "../src/ui/harness/lib/layout.js";
import { createNarrowNav, showsChat } from "../src/ui/harness/lib/narrow-nav.js";
import { appSource, harnessCss } from "./helpers/page-source.js";

const src = (/** @type {string} */ p) => readFileSync(new URL(`../src/ui/${p}`, import.meta.url), "utf8");

test("the width class: narrow only where a host asks for it", () => {
  for (const w of [320, 599, 800, 1400]) assert.equal(widthClassOf(w, false), "expanded", `no host at ${w}`);
  assert.equal(widthClassOf(COMPACT_MAX - 1, true), "compact");
  assert.equal(widthClassOf(COMPACT_MAX, true), "medium");
  assert.equal(widthClassOf(MEDIUM_MAX - 1, true), "medium");
  assert.equal(widthClassOf(MEDIUM_MAX, true), "expanded");
  assert.match(appSource(), /narrow: HOST\.host !== "" \|\| touchPage\(\),/, "the page asks for them with a host's profile, or on a phone or a tablet");
  assert.match(src("harness/shell.js"), /const narrow = cb\.narrow === true && !chatOnly;/);
});

// (fails before: yes — a phone's browser showed the desktop's layout, its chat a column beside the rail)
test("a phone or a tablet asks for them by its first pointer; a computer with a touch screen and the desktop app do not", () => {
  const page = (/** @type {string} */ first, more = {}) => ({ matchMedia: (/** @type {string} */ q) => ({ matches: q === `(pointer: ${first})` }), ...more });
  assert.equal(touchPage(page("coarse")), true);
  assert.equal(touchPage(page("fine")), false);
  assert.equal(touchPage(page("coarse", { filamentApp: {} })), false);
  assert.equal(touchPage({}), false);
});

/**
 * A page's parts as the navigation reads them, and what it did to them; `tabs`, the views whose tab the wide header
 * shows, every one where none is named. @param {Partial<{ cls: string, listUp: boolean, pane: boolean, view: string, chainId: string, tabs: string[], planPane: boolean }>} at
 */
function page(at) {
  const s = { cls: "compact", listUp: false, pane: false, view: "chat", chainId: "c1", ...at };
  /** @type {Set<string>} */
  const classes = new Set();
  /** @type {any[]} */
  const menus = [];
  const nav = createNarrowNav({
    shell: { root: /** @type {any} */ ({ classList: { toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => (on ? classes.add(c) : classes.delete(c)) } }), widthClass: () => s.cls, listUp: () => s.listUp, showList: (on) => { s.listUp = on; } },
    rail: { get shown() { return s.pane; }, setOpen: (on) => { s.pane = on; }, openTab: (id) => { s.pane = true; s.view = `pane:${id}`; }, panes: () => [...(at.planPane ? [{ id: "plan", label: "Plan", icon: "listTodo" }] : []), { id: "changes", label: "Changes", icon: "diff" }, { id: "terminal", label: "Terminal", icon: "terminal" }] },
    views: { shows: (id) => s.view === id, show: (id) => { s.view = id; }, ...(at.tabs ? { offers: (/** @type {string} */ id) => !!at.tabs?.includes(id) } : {}) },
    chat: () => (s.chainId ? { chainId: s.chainId } : null),
    menu: /** @type {any} */ ((/** @type {any[]} */ items, /** @type {any} */ opts) => menus.push({ items, opts })),
  });
  return { s, classes, menus, nav };
}

describe("the narrow page's ←", () => {
  test("compact: a pane, then a view other than Chat, then the chat itself go back a step each, to the chats", () => {
    const { s, classes, nav } = page({ pane: true, view: "plan" });
    nav.paint();
    assert.ok(classes.has("can-back"));
    nav.back();
    assert.equal(s.pane, false, "the pane closed first");
    assert.equal(s.view, "plan");
    nav.back();
    assert.equal(s.view, "chat", "then Chat shown");
    assert.equal(s.listUp, false);
    nav.back();
    assert.equal(s.listUp, true, "then the chats");
    assert.equal(classes.has("can-back"), false, "and nothing behind them");
    nav.toChat();
    assert.equal(s.listUp, false, "a chat chosen is the page shown next");
    assert.ok(classes.has("can-back"));
  });

  test("medium: the chats stand beside the chat, so ← stops at it", () => {
    const { s, classes, nav } = page({ cls: "medium", pane: true });
    nav.back();
    assert.equal(s.pane, false);
    assert.equal(nav.step(), null);
    assert.equal(classes.has("can-back"), false);
    nav.back();
    assert.equal(s.listUp, false, "no step back: nothing moves");
  });

  test("expanded: no ← at all, whatever shows", () => {
    const { classes, nav } = page({ cls: "expanded", pane: true, view: "plan" });
    nav.paint();
    assert.equal(nav.step(), null);
    assert.equal(classes.has("can-back"), false);
  });
});

describe("the narrow page's ⋮", () => {
  test("the chat's views, the one shown checked, then every pane; a view closes the pane over it", () => {
    const { s, menus, nav } = page({ view: "plan" });
    nav.menu(/** @type {any} */ ({}));
    const { items, opts } = menus[0];
    assert.deepEqual(items.map((/** @type {any} */ i) => i.label ?? i.type), ["Views", "Chat", "Plan", "Agents", "Overview", "separator", "Panes", "Changes", "Terminal"]);
    assert.deepEqual(items.filter((/** @type {any} */ i) => i.checked).map((/** @type {any} */ i) => i.label), ["Plan"]);
    assert.equal(opts.align, "end");
    items.find((/** @type {any} */ i) => i.label === "Terminal").onClick();
    assert.equal(s.pane, true);
    items.find((/** @type {any} */ i) => i.label === "Agents").onClick();
    assert.equal(s.pane, false, "the pane closed");
    assert.equal(s.view, "side");
  });

  test("a chat with no session yet has its conversation alone: the panes", () => {
    const { menus, nav } = page({ chainId: "" });
    nav.menu(/** @type {any} */ ({}));
    assert.deepEqual(menus[0].items.map((/** @type {any} */ i) => i.label ?? i.type), ["Panes", "Changes", "Terminal"]);
  });

  // (fails before: yes — the walk of 12-11: the ⋮ listed the Plan and Agents views of a chat whose header shows neither
  // tab, and the Plan twice where the right bar offers its pane)
  test("the views whose tab the wide header shows, Overview always; the Plan once", () => {
    const { menus, nav } = page({ tabs: ["chat", "side"] });
    nav.menu(/** @type {any} */ ({}));
    assert.deepEqual(menus[0].items.map((/** @type {any} */ i) => i.label ?? i.type).slice(0, 4), ["Views", "Chat", "Agents", "Overview"]);
    const labels = (/** @type {string[]} */ tabs) => {
      const { menus: m, nav: n } = page({ tabs, planPane: true });
      n.menu(/** @type {any} */ ({}));
      return m[0].items.map((/** @type {any} */ i) => i.label ?? i.type);
    };
    assert.deepEqual(labels(["chat", "plan", "side"]), ["Views", "Chat", "Plan", "Agents", "Overview", "separator", "Panes", "Changes", "Terminal"], "its view");
    assert.deepEqual(labels(["chat", "side"]), ["Views", "Chat", "Agents", "Overview", "separator", "Panes", "Plan", "Changes", "Terminal"], "else its pane");
  });
});

describe("compact's chats page and what is asked from it", () => {
  // (fails before: yes — the walk of 12-11: from the chats, Ctrl+K's Terminal or a view's shortcut opened it unseen)
  test("a shortcut or a Ctrl+K action that shows a part of the chat brings the chat; any other leaves the chats", () => {
    assert.ok(["view-plan", "terminal", "pane-changes", "reopen-files", "find", "model"].every(showsChat));
    assert.ok(!["settings", "library", "new-chat", "toggle-sidebar"].some(showsChat));
    const { s, nav } = page({ listUp: true });
    nav.asked("settings");
    assert.equal(s.listUp, true);
    nav.asked("terminal");
    assert.equal(s.listUp, false);
  });

  // (fails before: yes — the review of 12-11: Ask Filament from the IDE's editor wrote its words into a box under the
  // chats, or under a pane over the chat)
  test("words going to the message box bring it: the pane over the chat goes, and compact's chats", () => {
    const compact = page({ listUp: true, pane: true });
    compact.nav.toBox();
    assert.deepEqual([compact.s.listUp, compact.s.pane], [false, false]);
    const medium = page({ cls: "medium", pane: true });
    medium.nav.toBox();
    assert.equal(medium.s.pane, false);
    const wide = page({ cls: "expanded", pane: true });
    wide.nav.toBox();
    assert.equal(wide.s.pane, true, "a wide page's panes stand beside the chat");
  });

  // (fails before: yes — the review of 12-11: a window narrowed into compact swapped the chat for the chats)
  test("a window narrowed into compact keeps its chat; the page starts on the chats", () => {
    const shell = src("harness/shell.js");
    assert.match(shell, /let listUp = true;/);
    assert.match(shell, /if \(moved && cls === "compact"\) listUp = false;/);
  });
});

// (fails before: yes — `.hdr-back, .hdr-more { display: none; }` lost to the header's `.c-bar .ghost.icon { display:
// grid }`, later in the file and as specific: ← and ⋮ stood in the desktop app's header, and Help stayed on a narrow one)
test("← and ⋮ hidden on a wide page and the wide header's buttons on a narrow one, by selectors that outrank the header's own", () => {
  const css = harnessCss();
  assert.match(css, /\n\.c-bar \.ghost\.icon \{ [^}]*display: grid;/, "the header's own rule these must outrank");
  assert.match(css, /\n\.c-bar \.ghost\.icon:is\(\.hdr-back, \.hdr-more\) \{ display: none; \}\n/);
  assert.match(css, /\n\.app-shell:is\(\.w-compact, \.w-medium\) \.c-bar \.hdr-more \{ display: grid; \}\n/);
  assert.match(css, /\n\.app-shell:is\(\.w-compact, \.w-medium\)\.can-back \.c-bar \.hdr-back \{ display: grid; \}\n/);
  assert.match(css, /\n\.app-shell:is\(\.w-compact, \.w-medium\) \.c-bar :is\([^)]*\.hdr-help[^)]*\) \{ display: none; \}\n/);
  assert.doesNotMatch(css, /\n\.hdr-back, \.hdr-more \{/);
});
