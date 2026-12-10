// @ts-check
// A narrow page's navigation (shell.js width class, only where a host asks for it: the JetBrains panel, lib/host-profile.js;
// the owner's of 12-10): one page at a time — compact, the chats or a chat; on either narrow class, a pane over the
// chat, a view in its place — and the header's ← goes back a step, nearest first. Its ⋮ holds what the wide header
// shows as tabs and buttons: the chat's views and every pane. Menus, pickers and asks stay over the page as everywhere.
import { menu as openMenu } from "./ui.js";

/** The chat's views as the ⋮ names them: their id (views/host.js), words and glyph. */
const VIEW_ROWS = /** @type {const} */ ([["chat", "Chat", "messageSquare"], ["plan", "Plan", "listTodo"], ["side", "Agents", "users"], ["overview", "Overview", "layoutDashboard"]]);

/**
 * @param {{ shell: { root: HTMLElement, widthClass: () => string, listUp: () => boolean, showList: (on: boolean) => void },
 *   rail: { shown: boolean, setOpen: (on: boolean) => void, openTab: (id: string) => void, panes: () => { id: string, label: string, icon: string }[] },
 *   views: { shows: (id: string) => boolean, show: (id: string) => void }, chat: () => any, menu?: typeof openMenu }} o
 *   `chat`: the chat shown; `menu`: the tests' seam
 */
export function createNarrowNav(o) {
  const menu = o.menu || openMenu;
  /** What ← goes back from now: a pane over the chat, a view other than Chat, compact the chat itself; null for none. */
  const step = () => {
    const cls = o.shell.widthClass();
    if (cls === "expanded" || o.shell.listUp()) return null;
    if (o.rail.shown) return "pane";
    if (!o.views.shows("chat")) return "view";
    return cls === "compact" ? "chat" : null;
  };
  /** ← where there is a page to go back to. */
  const paint = () => o.shell.root.classList.toggle("can-back", step() !== null);
  return {
    step,
    paint,
    /** The header's ←: the pane closed, Chat shown, or compact the chats. */
    back() {
      const s = step();
      if (s === "pane") o.rail.setOpen(false);
      else if (s === "view") o.views.show("chat");
      else if (s === "chat") o.shell.showList(true);
      paint();
    },
    /** Compact, a chat chosen — from the chats, Now, New chat — is the page shown next. */
    toChat() {
      o.shell.showList(false);
      paint();
    },
    /** The header's ⋮: the chat's views — a chat with no session yet has its conversation alone —, then every pane. @param {HTMLElement} anchor */
    menu(anchor) {
      const views = o.chat()?.chainId
        ? [{ type: "label", label: "Views" }, ...VIEW_ROWS.map(([id, label, icon]) => ({ type: "radio", label, icon, checked: !o.rail.shown && o.views.shows(id), onClick: () => { o.rail.setOpen(false); o.views.show(id); } })), { type: "separator" }]
        : [];
      menu([...views, { type: "label", label: "Panes" }, ...o.rail.panes().map((p) => ({ label: p.label, icon: p.icon, onClick: () => o.rail.openTab(p.id) }))], { anchor, side: "bottom", align: "end", width: 220 });
    },
  };
}
