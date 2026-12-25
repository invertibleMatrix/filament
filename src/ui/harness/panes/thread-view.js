// @ts-check
import { h, morphChildren } from "../../lib/dom.js";
import { button, dialog } from "../lib/ui.js";
import { threadView } from "../lib/thread-view.js";

/** @typedef {ReturnType<typeof import("../../lib/api.js").createApi>} Api */
/** @param {number} at */
const time = (at) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** @param {Api} api @param {string} via @param {string} id
 * @param {{machine: {id: string, name: string}, chat: string}} there
 * @param {import("../lib/chat-open.js").ThereWay | null} direct */
export function watchThread(api, via, id, there, direct) {
  const name = there.machine.name;
  const pair = `In the desktop app, use Add a machine to connect to ${name} directly. Then open this thread there to interact.`;
  const note = h("div", { class: "thp-went", role: "status" }, direct ? "" : pair);
  const status = h("div", { role: "status" });
  const actions = h("div", { class: "tv-actions" });
  const turns = h("div", { class: "tv-turns", role: "region", "aria-label": "Thread history", tabindex: "0" });
  const view = threadView({ api, id, show });
  const open = button({ label: "Open directly", title: `Open on ${name}`, size: "sm", variant: "outline", onClick: async () => {
    if (!direct || open.disabled) return;
    open.disabled = true;
    try {
      if (await direct(there.machine, there.chat)) return sheet.close();
    } catch {}
    open.disabled = false;
    note.textContent = pair;
  } });
  const sheet = dialog({
    title: "Watch thread", wide: true, cls: "tv-dialog", description: `Read only · ${name} via ${via}`,
    body: h("div", { class: "tv-body" }, status, actions, note, turns),
    aside: direct ? open : null, onClose: () => view.close(),
  });
  show({ state: "opening" });
  void view.refresh();
  return sheet;

  /** @param {import("../lib/thread-view.js").ThreadPage} page */
  function show(page) {
    if (page.state !== "watching") {
      turns.replaceChildren();
      turns.hidden = true;
      const ask = ["lost", "expired", "full"].includes(page.state);
      status.textContent = {
        opening: "Checking access…",
        pending: `Waiting for approval on ${name} in Settings › Machines › Chats others may watch. Requests expire after five minutes.`,
        lost: `Access requires approval on ${name}. Request a 15-minute view of this thread’s messages and replies.`,
        expired: "The 15-minute view has ended.",
        disconnected: `Reconnect to ${via} to watch this thread.`,
        offline: "Connection lost. Trying to reconnect…",
        unsupported: "Both machines need a version of Filament that supports thread views.",
        full: "The host has too many requests. Try again later.",
      }[page.state];
      morphChildren(actions, [ask ? button({ size: "sm", label: "Request view", onClick: () => void view.request() }) : null]);
      return;
    }
    const follow = turns.hidden || turns.scrollHeight - turns.scrollTop - turns.clientHeight < 24;
    turns.hidden = false;
    const activity = page.asking ? "Waiting for a decision on the host" : page.busy || page.goesOn ? "Working" : "Idle";
    status.textContent = `${page.history ? "Earlier turns" : "Latest turns"} · ${activity} · View ends at ${time(page.expiresAt)}`;
    morphChildren(actions, [
      page.older ? button({ size: "sm", variant: "outline", key: "older", label: "Older", onClick: () => void view.older() }) : null,
      page.newer ? button({ size: "sm", variant: "outline", key: "newer", label: "Newer", onClick: () => void view.newer() }) : null,
      page.history ? button({ size: "sm", variant: "outline", key: "latest", label: "Latest", onClick: () => void view.latest() }) : null,
    ]);
    morphChildren(turns, page.turns.length ? page.turns.map((t) =>
      h("section", { "data-key": String(t.n) },
        h("strong", {}, "Turn " + t.n),
        t.user ? h("div", { class: "tv-message" }, t.user) : null,
        t.answer ? h("div", { class: "tv-message tv-reply" }, t.answer) : null,
        t.truncated ? h("div", { class: "thp-went" }, "Message shortened") : null))
      : ["No messages on this page."]);
    if (follow && !page.history) turns.scrollTop = turns.scrollHeight;
  }
}

/** Only the owner on the machine that runs the thread can approve requests.
 * @param {Api} api */
export function manageThreadViews(api) {
  const status = h("div", { role: "status" });
  const rows = h("div", { class: "tv-turns" });
  let closed = false;
  let saving = false;
  let version = 0;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let poll;
  const sheet = dialog({
    title: "Thread views", description: "Allow one device to read the messages and replies of one thread for 15 minutes. Check the device and the machine it connects through before allowing.",
    wide: true, body: h("div", { class: "tv-body" }, status, rows),
    onClose: () => { closed = true; clearTimeout(poll); },
  });
  void refresh();
  return sheet;

  /** @param {string} id @param {boolean} approve */
  async function decide(id, approve) {
    if (closed || saving) return;
    saving = true;
    for (const b of rows.querySelectorAll("button")) b.disabled = true;
    version++;
    clearTimeout(poll);
    status.textContent = "Saving…";
    try {
      await api("/thread-views/" + encodeURIComponent(id), { method: approve ? "POST" : "DELETE", body: {}, take: false });
      status.textContent = approve ? "View allowed for 15 minutes." : "View ended.";
    } catch (/** @type {any} */ e) {
      status.textContent = e?.body?.press ? e.message : "Could not change this view. Check the list again.";
    } finally {
      if (!closed) await refresh();
      for (const b of rows.querySelectorAll("button")) b.disabled = false;
      saving = false;
    }
  }

  async function refresh() {
    const current = ++version;
    try {
      const { views } = await api("/thread-views");
      if (closed || current !== version) return;
      morphChildren(rows, views.length ? views.map((/** @type {any} */ v) => {
        const pending = v.state === "pending";
        return h("section", { "data-key": v.id },
          h("strong", {}, v.title), h("div", { class: "thp-went" }, `Chat ${v.chat} · ${pending ? "Request expires" : "View ends"} at ${time(v.expiresAt)}`),
          h("div", {}, `Device ${v.name} (${v.viewer})`), h("div", {}, `Through ${v.from || "machine"} (${v.via})`),
          h("div", { class: "tv-actions" },
            pending ? button({ key: "allow", label: "Allow 15 minutes", size: "sm", writes: true, onClick: () => void decide(v.id, true) }) : null,
            button({ key: "end", label: pending ? "Deny" : "End view", size: "sm", variant: "outline", writes: true, onClick: () => void decide(v.id, false) })));
      }) : ["No pending or active views."]);
    } catch {
      if (!closed && current === version) rows.replaceChildren("Could not read views. Open this page as the owner on the host.");
    }
    if (!closed && current === version) poll = setTimeout(refresh, 4000);
  }
}
