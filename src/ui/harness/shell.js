// @ts-check
// The window (proposal_ux §3.1): the sidebar, then one frame — the header across its top, and under it the chat beside
// the panes. The sidebar is a flex-none column (264 default/min, half the window max, its width in localStorage); its
// top bar's Hide button or Ctrl+B hides it behind a 48px collapsed rail whose button brings it back (the sidebar draws
// the rail's other buttons), and while it shows, its top bar holds the chat's crumb, the header's tabs at its left
// (`header.crumbIn`, the owner's of 11-01); it auto-collapses below 360 (checked on window-resize idle, never mid-interaction, and
// restored only when the restored state still clears its threshold — no oscillation). Dragged past WIDE_SIDE, or in a
// window WIDE_WINDOW or wider, it is wide (`.wide`): each of its rows gets a second line (§3.2). The panes are the tile host's (panes/pane-host.js): it fits them
// to the window and has the shell paint them — docked beside the chat, their width taken from it, or floating over it
// on a GPU transform, the chat's parts stepping aside by their width. The frame carries the 12px radius + border; 4px
// gaps carry the resize handles. The bottom dock (composer, later the interaction blocks and the queue panel) is a CSS
// grid inside the chat's column whose children stack, so a block appearing does not jump the composer.
// Where the page asks for the narrow layouts (`narrow`: the JetBrains panel, a phone, a tablet), the window's width picks
// its class (lib/layout.js `widthClassOf`), painted on the root: compact shows one page at a time — the chats (the
// sidebar, the whole width) or the chat — and the sidebar's Hide, its rail and Ctrl+B move between the two, kept
// nowhere; compact and medium both have the panes cover the chat as a page (`room().full`). Expanded is the layout above.
import { h } from "../lib/dom.js";
import { icon } from "./lib/icons.js";
import { resizeHandle, tooltip } from "./lib/ui.js";
import { rememberSidebar, lastSidebarOpen, lastSidebarWidth, rememberSidebarWidth } from "./state.js";
import { createHeader } from "./header.js";
import { SIDE_MIN_CONV, widthClassOf } from "./lib/layout.js";
import { comboOf } from "./shortcuts.js";
import { appFrame, startAppFrame, startLentFrame } from "./lib/app-frame.js";

const COLLAPSED_W = 48;
/** The left bar this wide, or a window this wide, gives each row its second line (proposal_ux §3.2). */
const WIDE_SIDE = 300;
const WIDE_WINDOW = 2200;

/**
 * @param {HTMLElement} root  the element the shell replaces the children of (#app)
 * @param {{ onSidebarReveal?: () => void, onHeader?: any, chatOnly?: boolean, onFullPage?: () => void, narrow?: boolean, view?: import("./lib/page-view.js").View }} [cb]
 *   `chatOnly`: the chat alone, as another machine's desk shows it (lib/chat-only.js) — no sidebar nor its rail, the
 *   crumb in the header, and no sidebar choice of this page's kept: this machine's own pages keep theirs;
 *   `onFullPage`: there, Open full page beside the header's layout menu — this machine's whole page at this chat;
 *   `narrow`: a host asks for the narrow layouts (lib/layout.js `widthClassOf`);
 *   `view`: how much of Filament the page opens on (lib/page-view.js; `setView` after)
 */
export function createShell(root, cb = {}) {
  root.classList.add("app-shell");
  const chatOnly = cb.chatOnly === true;
  if (chatOnly) root.classList.add("chat-only");
  const narrow = cb.narrow === true && !chatOnly;
  /** The chat view: the messages and the message box alone. */
  let bare = cb.view === "chat" && !chatOnly;

  // --- the frames ---
  const sidebarHost = h("aside", { class: "side-frame", id: "sessions" });
  const sideGutter = h("div", { class: "side-gutter" });
  const sidebarOpenBtn = h("button", {
    class: "ghost icon collapsed-mark",
    type: "button",
    "aria-label": "Show sidebar",
    html: icon("panelLeftOpen"),
    onclick: () => cb.onSidebarReveal?.(),
  });
  tooltip(sidebarOpenBtn, { title: "Show sidebar", kbd: () => comboOf("sidebar") });
  const collapsedRail = h("aside", { class: "collapsed-rail" },
    h("div", { class: "collapsed-strip" }, sidebarOpenBtn));

  const dragStrip = h("div", { class: "drag-strip", "aria-hidden": "true" });

  const header = createHeader(cb.onHeader || {});
  const { folderIn, folderLeaf, titleEl } = header;
  if (chatOnly && cb.onFullPage) {
    const onFull = cb.onFullPage;
    const fullBtn = h("button", { class: "ghost icon hdr-full", type: "button", "aria-label": "Open full page", html: icon("maximize2"), onclick: () => onFull() });
    tooltip(fullBtn, { title: "Open this machine's full page at this chat" });
    header.layoutSlot.after(fullBtn);
  }

  // The chat's column: the transcript, the views and the dock mount here (app.js appends them).
  const convFrame = h("section", { class: "conv-frame frame" });
  // The panes' frame: the tile host fills it.
  const paneHost = h("aside", { class: "pane-frame", id: "rail" });
  const splitRow = h("div", { class: "split-row" }, convFrame, paneHost);
  // The desktop app's window, its controls drawn over the page (lib/app-frame.js): the header is the window's title bar,
  // across the top over the frame, beside the sidebar's top row; a screen over the frame leaves the bar to the window.
  let titleBar = appFrame();
  // The one frame: the header over the chat and the panes; a full-frame screen (Settings, the Context page, a control
  // room, the artifacts) lies over all of it.
  const mainFrame = h("section", { class: "main-frame" }, titleBar ? null : header.el, splitRow);
  const dock = h("div", { class: "dock" });
  // The chat view's own bar, in the header's place: ← while a pane or a view covers the chat, and in the desktop app the
  // window's title bar.
  const viewBack = h("button", { class: "ghost icon", type: "button", "aria-label": "Back to the chat", html: icon("arrowLeft"), onclick: () => cb.onHeader?.onBack?.() });
  tooltip(viewBack, { title: "Back to the chat" });
  const viewBar = h("div", { class: "view-bar" }, viewBack);
  const contentCol = h("div", { class: "content-col" }, viewBar, titleBar ? header.el : dragStrip, mainFrame);

  root.replaceChildren(sidebarHost, sideGutter, collapsedRail, contentCol);

  // --- state ---
  let sidebarW = lastSidebarWidth();
  let preferredSidebarW = sidebarW;
  let userOpen = lastSidebarOpen();
  let autoCollapsed = false;
  /** The panes as the tile host last had them painted. @type {import("./panes/pane-host.js").Look} */
  let panes = { shown: false, float: false, width: 0 };
  /** The sidebar's top row's room between Hide and Settings, once the sidebar is made: the crumb stands there while the
   *  sidebar shows. @type {HTMLElement | null} */
  let crumbSlot = null;
  /** The width class (lib/layout.js `widthClassOf`), as the last window size gave it. */
  let widthClass = widthClassOf(window.innerWidth, narrow);
  /** The class the page is laid out by: the chat view has one page at a time at every width, as a medium page's. */
  const laidOut = () => (bare && widthClass === "expanded" ? "medium" : widthClass);
  /** Compact, the page shown is the chats (true) or the chat: the chats first, as a phone's app opens on its list; a
   *  window narrowed into compact, its chat (`applyAutoPolicy`). */
  let listUp = true;
  /** Who hears the page shown move — the width class, or compact's chats and chat (the header's ←, lib/narrow-nav.js). @type {(() => void)[]} */
  const pageHearers = [];

  /** One paint for every width and visibility class — the widths are inline styles, so hiding must also zero them
   * here, never fight them in CSS. Floating panes keep their width closed (the slide-out needs it) and hide
   * off-transform instead. */
  const paintLayout = () => {
    const compact = widthClass === "compact";
    // Compact, the sidebar is the chats' page: the whole width while it is up, none while the chat is.
    const sideHidden = chatOnly || bare || (compact ? !listUp : !userOpen || autoCollapsed);
    root.classList.toggle("chat-view", bare);
    root.classList.toggle("w-compact", compact);
    root.classList.toggle("w-medium", laidOut() === "medium");
    root.classList.toggle("list-up", compact && listUp && !bare);
    root.classList.toggle("sidebar-off", compact ? !listUp : !userOpen);
    root.classList.toggle("auto-side-off", !compact && autoCollapsed && userOpen);
    root.classList.toggle("pane-off", !panes.shown);
    root.classList.toggle("pane-float", panes.float);
    root.classList.toggle("pane-float-open", panes.float && panes.shown);
    root.classList.toggle("panes-docked", !panes.float && panes.shown);
    sidebarHost.style.width = sideHidden ? "0px" : compact ? "100%" : `${sidebarW}px`;
    sidebarHost.classList.toggle("wide", sidebarW >= WIDE_SIDE || window.innerWidth >= WIDE_WINDOW);
    // The chat's crumb in the sidebar's top row while it shows, the tabs then at the header's left — clear of a
    // MacBook's notch at the screen's top centre; folded or hidden, in the header as ever (the owner's of 11-01). Where
    // a Mac's close, minimize and zoom take that row's left end, in the header still: beside them the row left it a
    // letter of each name (the owner's of 11-08), and a window stands under the menu bar, its notch above it.
    header.crumbIn(sideHidden || compact || lightsAtLeft() ? null : crumbSlot);
    sideGutter.style.display = sideHidden || compact ? "none" : "";
    collapsedRail.style.width = sideHidden && !chatOnly && !bare && !compact ? `${COLLAPSED_W}px` : "0px";
    paneHost.style.width = panes.shown || panes.float ? `${panes.width}px` : "0px";
    // The panes' width: docked, the header's buttons over them take it; floating, the chat's parts step aside by it (the
    // transcript, the dock, the views), so nothing of theirs sits under the pane.
    root.style.setProperty("--pane-w", `${panes.width}px`);
  };

  /** Whether the crumb in the sidebar's row is off: a screen up, or another machine's chat over the column. */
  function crumbOff() {
    return root.classList.contains("screen-up") || root.classList.contains("guest-up");
  }

  /** Whether a Mac's window buttons stand at the top row's left end (lib/app-frame.js). */
  function lightsAtLeft() {
    return document.documentElement.classList.contains("app-frame-left");
  }

  const maxSidebar = () => Math.max(264, Math.floor(window.innerWidth / 2));
  /** Keep width transitions off during a drag. @param {boolean} on */
  const dragging = (on) => root.classList.toggle("dragging", on);
  const sideHandle = resizeHandle({
    axis: "x",
    min: 264,
    max: maxSidebar,
    get: () => sidebarW,
    set: (px) => { sidebarW = Math.round(px); paintLayout(); },
    onEnd: () => { preferredSidebarW = sidebarW; rememberSidebarWidth(sidebarW); },
    dragging,
    fold: { below: 264 - COLLAPSED_W, hide: () => { if (widthClass !== "compact") setSidebar(false); } },
  });
  sideHandle.el.setAttribute("aria-label", "Resize sidebar");
  sideGutter.append(sideHandle.el);

  /** Compact, the chats' page (true) or the chat's; elsewhere nothing. @param {boolean} on */
  const showList = (on) => {
    if (bare || widthClass !== "compact" || listUp === on) return;
    listUp = on;
    paintLayout();
    for (const f of pageHearers) f();
  };

  /** @param {boolean} on */
  const setSidebar = (on) => {
    // The chat alone and the chat view have no sidebar to show, and keep no choice of it.
    if (chatOnly || bare) return;
    // Compact, the sidebar is the chats' page: shown or left for the chat, the wider window's choice kept as it was.
    if (widthClass === "compact") return showList(on);
    if (on) sidebarW = Math.min(preferredSidebarW, maxSidebar());
    userOpen = on;
    autoCollapsed = false;
    rememberSidebar(on);
    paintLayout();
  };

  /** What the window's resize asks of the panes first (the tile host's fitting). @type {(() => void)[]} */
  const roomers = [];
  // The auto-collapse policy runs on window-resize idle (300ms), never on a chat resize — an opened pane must not yank
  // the sidebar. The panes are fitted first; the sidebar then goes by the chat they leave, and when it folds or comes
  // back the panes are fitted again to the row that made. Each restore happens only if the restored state still clears
  // its threshold, so the two states cannot oscillate.
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let resizeIdle;
  const applyAutoPolicy = () => {
    // The width class first: the panes fit by it (`room().full`), and compact has no sidebar beside the chat to fold.
    const cls = widthClassOf(window.innerWidth, narrow);
    const moved = cls !== widthClass;
    widthClass = cls;
    // A window narrowed into compact keeps the chat it showed: the chats come first only as the page starts.
    if (moved && cls === "compact") listUp = false;
    // At its new width at once: the panes are fitted to the row the sidebar leaves, not to one on its way.
    root.classList.toggle("refit", moved);
    if (moved) paintLayout();
    for (const f of roomers) f();
    if (moved) for (const f of pageHearers) f();
    const was = autoCollapsed;
    if (cls === "compact" || bare) autoCollapsed = false;
    else {
      const row = splitRow.clientWidth;
      const conv = panes.shown && !panes.float ? row - panes.width : row;
      const sideWouldLeave = autoCollapsed ? conv - sidebarW - 4 + COLLAPSED_W : conv;
      autoCollapsed = sideWouldLeave < SIDE_MIN_CONV;
    }
    paintLayout();
    if (autoCollapsed !== was) for (const f of roomers) f();
    if (moved) void splitRow.clientWidth;
    root.classList.remove("refit");
  };
  window.addEventListener("resize", () => {
    clearTimeout(resizeIdle);
    resizeIdle = setTimeout(applyAutoPolicy, 300);
  });
  paintLayout();
  applyAutoPolicy();
  // The window's controls wear the chrome's colours: the sidebar's ground and its buttons' ink. A page built while they
  // stood over nothing — loaded again in a minimized window, as Filament restarted under it — gives its header the bar's
  // place the moment they show, out of the frame as above.
  const frameOn = {
    colors: () => ({ color: getComputedStyle(sidebarHost).backgroundColor, symbolColor: getComputedStyle(sidebarOpenBtn).color }),
    onShown: () => {
      // Where the buttons stand decides where the crumb does.
      paintLayout();
      if (titleBar) return;
      titleBar = true;
      dragStrip.replaceWith(header.el);
    },
  };
  startAppFrame(frameOn);
  // Another machine's page in the desktop app's window: the room the controls take, lent by the app, as they stand over
  // it too (the owner's of 11-08).
  startLentFrame(frameOn);

  // Ctrl+B and Ctrl+Alt+B are registered shortcuts (app.js), so the shell does not listen for them.

  return {
    root,
    mainFrame,
    /** The column beside the sidebar — the header, the frame —, where another machine's chat shows in place (lib/desk-guest.js). */
    contentCol,
    sidebarHost,
    collapsedRail,
    header,
    titleEl,
    folderIn,
    folderLeaf,
    convFrame,
    dock,
    paneHost,
    setSidebar,
    /**
     * How much of Filament shows, switched in place: the chat, its draft and its scroll stay as they are, and the bars
     * and panes come back as they stood. @param {import("./lib/page-view.js").View} v
     */
    setView(v) {
      const on = v === "chat" && !chatOnly;
      if (on === bare) return;
      bare = on;
      listUp = false;
      paintLayout();
      for (const f of roomers) f();
      for (const f of pageHearers) f();
      applyAutoPolicy();
    },
    /** The view shown. @returns {import("./lib/page-view.js").View} */
    view: () => (bare ? "chat" : "full"),
    /** The panes painted as the tile host has them. @param {import("./panes/pane-host.js").Look} look */
    paintPanes(look) {
      panes = look;
      paintLayout();
    },
    /**
     * A full-frame screen over the frame, or gone: what it covers waits unseen and inert, as it was — no focus left in
     * it, so keys typed go to the screen and not to a field under it.
     * @param {boolean} on
     */
    setScreen: (on) => {
      mainFrame.classList.toggle("screen-on", on);
      // The header out of the frame, as the window's title bar: under a screen, the bar alone.
      root.classList.toggle("screen-up", on);
      header.el.inert = on;
      splitRow.inert = on;
      // The crumb in the sidebar's row is the chat's, as the header is: unseen and inert under the screen too.
      if (crumbSlot) crumbSlot.inert = crumbOff();
    },
    /**
     * Another machine's chat over the column (lib/desk-guest.js): in sight, out of sight a moment, or gone (null). In
     * sight, the column under it is inert — nothing typed lands in this computer's chat unseen there —, and while it
     * stands at all, that chat's crumb in the sidebar's row goes unseen and inert, its menu acting on no chat shown.
     * @param {"in" | "out" | null} s
     */
    setGuest: (s) => {
      root.classList.toggle("guest-up", !!s);
      contentCol.inert = s === "in";
      if (crumbSlot) crumbSlot.inert = crumbOff();
    },
    /** The sidebar's room for the crumb, once the sidebar is made (app.js). @param {HTMLElement} el */
    setCrumbSlot(el) {
      crumbSlot = el;
      crumbSlot.inert = crumbOff();
      paintLayout();
    },
    /**
     * The room the panes are fitted to: the split row's width, the window's, and the row's height; `full` where the
     * width class is narrow, the panes then a page over the whole chat.
     */
    room: () => ({ row: splitRow.clientWidth, win: window.innerWidth, height: splitRow.clientHeight, full: laidOut() !== "expanded" }),
    /** Asked on every window resize, before the sidebar's rule. @param {() => void} f */
    onRoom: (f) => { roomers.push(f); },
    dragging,
    get sidebarOpen() { return !bare && (widthClass === "compact" ? listUp : userOpen && !chatOnly); },
    /** The width class the page is laid out by now (lib/layout.js `widthClassOf`; the chat view's own). */
    widthClass: laidOut,
    /** Heard once the page shown moves: the width class (after the panes are fitted to it), or compact's chats and chat. @param {() => void} f */
    onPage: (f) => { pageHearers.push(f); },
    /** Compact: the chats' page (true) or the chat's. */
    showList,
    /** Compact, whether the chats' page is up. */
    listUp: () => widthClass === "compact" && listUp && !bare,
  };
}
