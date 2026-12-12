// @ts-check
import { h } from "../../lib/dom.js";
import { api } from "../lib/api.js";
import { copyText } from "../lib/clipboard.js";
import { confirmDialog, dialog } from "../lib/ui.js";

/** @typedef {{name: string, arguments: {chatId?: string}, refreshBefore: string, abandoned: number, lastHttpStatus?: number,
 * deliveryStatus: {lastError: string | null, lastDeliveryAt?: string | null}}} Subscription */
/** @typedef {{id: string, projectId: string, chatId: string | null, events: string[], expiresAt: number,
 * webhook?: {origin: string, subscriptions?: Subscription[]}}} Grant */
/** @typedef {{name: string, description: string}} EventType */

/** @param {Subscription} sub */
function delivery(sub) {
  const { lastError, lastDeliveryAt } = sub.deliveryStatus;
  /** @type {Record<string, string>} */
  const failures = {
    timeout: "Delivery timed out", connection_refused: "Connection blocked or refused", tls_error: "TLS failed",
    http_4xx: "Receiver declined delivery", http_5xx: "Receiver failed",
  };
  const status = sub.lastHttpStatus && sub.lastHttpStatus < 400 ? "Redirect blocked"
    : lastError ? failures[lastError] || "Delivery failed"
    : lastDeliveryAt ? "Delivered " + new Date(lastDeliveryAt).toLocaleString() : "Waiting for events";
  return [sub.name, sub.arguments.chatId, status, sub.lastHttpStatus && "HTTP " + sub.lastHttpStatus, sub.abandoned ? sub.abandoned + " abandoned" : "",
    "Expires " + new Date(sub.refreshBefore).toLocaleTimeString()].filter(Boolean).join(" · ");
}

/**
 * @param {{id: string, name: string} | null} place
 * @param {{h?: typeof h, api?: (path: string, options?: any) => Promise<any>, dialog?: typeof dialog,
 *   copy?: typeof copyText, confirm?: typeof confirmDialog}} [io]
 */
export function openEventAccess(place, io = {}) {
  const m = io.h || h;
  const call = io.api || api;
  const ask = io.confirm || confirmDialog;
  const copy = io.copy || copyText;
  const body = m("div", { class: "mcps-sheet" }, "Loading event access…");
  const error = m("p", { class: "mcps-error", role: "alert" });
  const list = m("div", { class: "mcps-fields" });
  const create = m("div", { class: "mcps-fields" });
  let busy = false;
  let revision = 0;
  let closed = false;
  /** @type {{id: string, token: string, activateBy: number} | null} */
  let draft = null;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  let newId = "";
  /** @type {Grant[]} */
  let grants = [];

  (io.dialog || dialog)({
    title: "Event access",
    description: place ? `Share status changes in ${place.name} with an MCP client. Messages, questions and answers stay private.`
      : "Choose a project under Show for to grant access. You can revoke access for any project here.",
    body, guard: () => !busy,
    onClose() {
      closed = true;
      clearTimeout(timer);
      if (draft?.token) discard(draft.id);
      draft = null;
      body.replaceChildren();
    },
  });

  /** @param {string} label @param {() => void} fn @param {string} [variant] */
  const button = (label, fn, variant = "outline") => m("button", {
    type: "button", class: `zc-btn zc-btn-v-${variant} zc-btn-s-sm`, "data-writes": "", onclick: fn,
  }, label);
  /** @param {unknown} e */
  const failed = (e) => error.replaceChildren(e instanceof Error ? e.message : String(e));
  /** @param {unknown} e */
  const status = (e) => e instanceof Error && "status" in e ? e.status : undefined;

  /** @param {string} id */
  const pathFor = (id) => "/mcp-events/" + encodeURIComponent(id);
  /** @param {string} id */
  const remove = (id) => call(pathFor(id), { method: "DELETE", signal: AbortSignal.timeout(15000) });
  /** A lost cancellation still expires without granting access. @param {string} id */
  const discard = (id) => void remove(id).catch(() => {});

  function drawList(fresh = false) {
    if (closed) return;
    clearTimeout(timer);
    const now = Date.now();
    if (draft && draft.activateBy <= now && (!busy || draft.token)) {
      const copied = !draft.token;
      draft = null;
      if (copied) {
        void read();
        return;
      }
      create.replaceChildren(m("p", { role: "status" }, "The token expired before activation. Open Event access again to start over."));
    }
    grants = grants.filter((g) => g.expiresAt > now);
    if (newId && !grants.some((g) => g.id === newId)) {
      newId = "";
      create.replaceChildren(m("p", { role: "status" }, "Access expired."));
    }
    let next = draft?.activateBy ?? Infinity;
    let checkRenewal = false;
    list.replaceChildren(m("div", { class: "mcps-pair" }, m("strong", { class: "mcps-says" }, "Active grants"),
      button("Refresh", () => void read(true))));
    if (!grants.length) list.append(m("p", { class: "mcps-hint" }, "No active grants."));
    for (const grant of grants) {
      next = Math.min(next, grant.expiresAt);
      const who = grant.chatId ? `Chat ${grant.chatId}` : "Project chats";
      const info = m("div", { class: "mcps-says" },
        m("strong", {}, place ? who : `${grant.projectId} · ${who}`),
        m("div", {}, grant.events.join(", ")),
        m("div", {}, `Expires ${new Date(grant.expiresAt).toLocaleString()}`),
        m("code", { class: "mcps-mono" }, grant.id));
      if (grant.webhook) {
        info.append(m("div", { class: "mcps-mono" }, "Webhook · " + grant.webhook.origin));
        const live = grant.webhook.subscriptions?.filter((s) => Date.parse(s.refreshBefore) > now) || [];
        if (live.length < (grant.webhook.subscriptions?.length || 0)) {
          checkRenewal = true;
          info.append(m("div", {}, "Refresh to check subscription status."));
        } else if (!live.length) info.append(m("div", {}, "No active subscriptions."));
        for (const sub of live) {
          next = Math.min(next, Date.parse(sub.refreshBefore));
          info.append(m("div", {}, delivery(sub)));
        }
      }
      list.append(m("div", { class: "mcps-pair" }, info, button("Revoke", () => void revoke(grant))));
    }
    if (checkRenewal && !fresh && !busy) void read(true);
    if (Number.isFinite(next) && next > now) {
      timer = setTimeout(() => drawList(), next - now);
      timer.unref?.();
    }
  }

  /** @param {Grant} grant */
  async function revoke(grant) {
    if (busy || closed) return;
    if (!(await ask({ title: "Revoke event access?", description: `The reader for ${grant.chatId || grant.projectId} will disconnect and lose its event history.`, confirmLabel: "Revoke", destructive: true }))) return;
    if (busy || closed) return;
    busy = true;
    revision++;
    error.replaceChildren();
    try {
      await remove(grant.id);
    } catch (e) {
      if (status(e) !== 404) {
        busy = false;
        failed(e);
        return drawList();
      }
    }
    busy = false;
    grants = grants.filter((g) => g.id !== grant.id);
    if (grant.id === newId) {
      newId = "";
      create.replaceChildren(m("p", { role: "status" }, "Access revoked."));
    }
    drawList();
  }

  /** @param {Grant} grant */
  function confirmed(grant) {
    draft = null;
    grants = [grant, ...grants.filter((g) => g.id !== grant.id)];
    newId = grant.id;
    create.replaceChildren(m("p", { role: "status" }, "Access granted. Keep the token private. You cannot copy it again."));
  }

  async function activate() {
    if (!draft || busy || closed) return;
    if (draft.activateBy <= Date.now()) return drawList();
    busy = true;
    revision++;
    error.replaceChildren();
    try {
      if (draft.token) {
        if (!await copy(draft.token, { what: "the event token" }) || closed) return;
        if (!draft || draft.activateBy <= Date.now()) {
          draft = null;
          create.replaceChildren(m("p", { role: "alert" }, "Copy finished too late. Discard the copied token and open Event access again."));
          return;
        }
        draft.token = "";
      }
      clearTimeout(timer);
      create.replaceChildren(m("p", { role: "status" }, "Token copied. Activating access…"));
      const { grant } = await call(pathFor(draft.id) + "/activate", { method: "POST", body: {}, signal: AbortSignal.timeout(15000) });
      if (closed) return;
      confirmed(grant);
    } catch (e) {
      if (closed) return;
      failed(e);
      if (status(e) === 404 || status(e) === 403) {
        draft = null;
        create.replaceChildren(m("p", { role: "status" }, "Could not activate this token. Open Event access again to start over."));
      } else if (draft && !draft.token) {
        create.replaceChildren(m("p", { role: "status" }, "Token copied. Activation could not be confirmed."),
          button("Retry activation", () => void activate()));
      }
    } finally {
      busy = false;
      drawList();
    }
  }

  /** @param {string} projectId @param {EventType[]} types */
  function form(projectId, types) {
    const chat = m("input", { class: "zc-input mcps-input", type: "text", "aria-label": "Chat ID", autocomplete: "off", spellcheck: "false", placeholder: "Paste a session ID" });
    const hint = m("p", { class: "mcps-hint" });
    const audience = m("select", { class: "zc-input", "aria-label": "Audience", onchange: explain },
      m("option", { value: "chat" }, "One chat"), m("option", { value: "project" }, "Project chats"));
    audience.value = "chat";
    function explain() {
      chat.hidden = audience.value === "project";
      hint.replaceChildren(chat.hidden ? "Includes future chats in this project. Threads and forks need their own grant."
        : "Open the chat menu and choose Copy session ID.");
    }
    explain();
    const hours = m("select", { class: "zc-input", "aria-label": "Expires after" },
      m("option", { value: "1" }, "1 hour"), m("option", { value: "24" }, "1 day"), m("option", { value: "168" }, "1 week"));
    hours.value = "1";
    const address = m("input", { type: "url", class: "zc-input mcps-input", "aria-label": "Webhook URL",
      autocomplete: "off", spellcheck: "false", placeholder: "https://…" });
    const note = m("p", { class: "mcps-hint" }, "Use the exact public HTTPS URL of a receiver you control or have permission to use. Keep credentials out of the URL.");
    address.hidden = note.hidden = true;
    const allow = m("input", { type: "checkbox", "aria-label": "Allow webhooks", onchange() {
      address.hidden = note.hidden = !allow.checked;
      if (allow.checked) address.focus();
      else address.value = "";
    } });
    const picks = types.map(({ name, description }) => ({
      name, description, box: m("input", { type: "checkbox", "aria-label": name }),
    }));
    /** @param {string} label @param {...HTMLElement} controls */
    const field = (label, ...controls) => m("div", { class: "mcps-field" }, m("span", { class: "mcps-k" }, label), m("div", { class: "mcps-v" }, ...controls));
    const grant = button("Grant access", () => void issue(), "default");
    create.replaceChildren(
      field("Audience", audience, chat, hint),
      field("Events", ...picks.map(({ box, description }) => m("label", { class: "mcps-clock" }, box, description))),
      field("Expires after", hours),
      field("Delivery", m("label", { class: "mcps-clock" }, allow, "Allow webhooks"), address, note),
      m("div", { class: "mcps-sheet-foot" }, grant));

    async function issue() {
      if (busy || closed || draft || newId) return;
      const chatId = audience.value === "project" ? null : chat.value.trim();
      const events = picks.filter((p) => p.box.checked).map((p) => p.name);
      if (chatId !== null && !/^[a-z0-9]{8}$/.test(chatId)) {
        error.replaceChildren("Paste the eight-character ID of a chat in this project.");
        chat.focus();
        return;
      }
      if (!events.length) {
        error.replaceChildren("Choose at least one event.");
        picks[0]?.box.focus();
        return;
      }
      const callbackUrl = allow.checked ? address.value.trim() : undefined;
      if (callbackUrl !== undefined) {
        const url = URL.canParse(callbackUrl) ? new URL(callbackUrl) : null;
        if (!url || !/^https:\/\/[^/?#@]+(?:[/?]|$)/.test(callbackUrl) || /[\s\\#]/.test(callbackUrl) ||
            url.username || url.password || url.port === "0" || callbackUrl.length > 2048) {
          error.replaceChildren("Enter a public HTTPS URL without credentials or a fragment.");
          address.focus();
          return;
        }
      }
      busy = true;
      revision++;
      error.replaceChildren();
      const fields = [grant, chat, audience, hours, allow, address, ...picks.map((p) => p.box)];
      for (const el of fields) el.disabled = true;
      try {
        const selection = { projectId, chatId, events, hours: Number(hours.value), ...(callbackUrl ? { callbackUrl } : {}) };
        const made = await call("/mcp-events", { method: "POST", body: selection, signal: AbortSignal.timeout(15000) });
        if (closed) return discard(made.grant.id);
        draft = { token: made.token, id: made.grant.id, activateBy: made.activateBy };
        address.value = "";
        const copyButton = button("Copy token", () => void activate(), "default");
        create.replaceChildren(m("div", { class: "mcps-result", role: "status" },
          m("strong", {}, "Copy the token to activate access"),
          ...(made.grant.webhook ? [m("p", {}, "This client may send events to " + made.grant.webhook.origin + ".")] : []),
          m("p", {}, "Copy once within five minutes. Closing before you copy cancels access. Save the token in your MCP client for /mcp/events."),
          m("div", { class: "mcps-sheet-foot" }, copyButton)));
        if (draft) copyButton.focus();
      } catch (e) {
        failed(e);
      } finally {
        busy = false;
        for (const el of fields) el.disabled = false;
        drawList();
      }
    }
  }

  async function read(refresh = false) {
    if (busy || closed) return;
    // A refresh may overlap a revoke or copy. The later action owns the list.
    const mine = ++revision;
    try {
      const data = await call("/mcp-events", { signal: AbortSignal.timeout(15000) });
      if (closed || mine !== revision) return;
      grants = data.grants.filter((/** @type {Grant} */ g) => !place || g.projectId === place.id);
      error.replaceChildren();
      const active = draft && !draft.token && grants.find((g) => g.id === draft?.id);
      if (active) confirmed(active);
      if (!refresh && place) form(place.id, data.types);
      drawList(true);
      if (!refresh) body.replaceChildren(...(place ? [create] : []), error, list);
    } catch (e) {
      if (closed || mine !== revision) return;
      failed(e);
      if (!refresh) body.replaceChildren(error);
    }
  }
  void read();
}
