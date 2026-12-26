// @ts-check
// The settings of the chat shown: read once, written one after another, its window's size, and read again as another page
// moves them.
import { api, VIEW_ONLY_REFUSED } from "../lib/api.js";
import { state, chatOf, applySessionView, onSessionView, ledgerOnly } from "../state.js";
import { viewSettingsOf } from "../view-settings.js";
import { VIEW_ONLY_WORDS } from "../composer/composer.js";
import { repaintContextHow } from "../how-sheet.js";

/** @param {import("../app.js").Page} page */
export function createSessionSettings(page) {
  const { composer, followsStill, meterFollows, paintDock, readOnlyWords, settingsWrites, subagentStore, toast,
    viewOnlyPage, views, widgets } = page;

  // ---------------------------------------------------------------------------------------------------
  // Chats
  // ---------------------------------------------------------------------------------------------------
  /**
   * The session view's arming, shared by the hydrate and a session's birth (D7): the settings document into the
   * view, and the per-chat subscription that repaints the composer.
   * @param {any} chat
   */
  function armSessionView(chat) {
    if (!chat.chainId) return;
    // The views draw from the view too — the Plan view who plans the graph — so a change made elsewhere reaches them.
    // A booking moves the ledger alone, at each model call of the chat's and of its agents' (`spend`): the widgets that
    // read it and the views' pulse repaint, the composer's controls and the dock stand.
    if (!chat._viewSub) {
      chat._viewSub = onSessionView(chat, (_view, part) => {
        if (chatOf(state.currentId) !== chat) return;
        if (ledgerOnly(part)) {
          widgets.paintLedger();
          views.pulse();
          return;
        }
        composer.setSessionView(chat.view, !!chat.chainId); widgets.paint(); views.pulse(); paintDock(); repaintContextHow(); meterFollows(chat); page.paintThreadHead(chat);
      });
    }
    refreshSessionDoc(chat);
  }

  // The settings document's fields the session view holds — view-settings.js, pure and pinned by a test. A write
  // answers with the same fields (the sessions service's `writeAnswer`), so reading the document and writing it
  // update the view the same way; the knob catalogue rides the full read only — a write never changes it.

  /**
   * The one writer behind the composer's controls and the widgets (Facade D6): a change goes to the settings
   * route at once — the inspector, `/settings` and any other client in the session see it on their next read.
   * The answer is the document after the write, and it becomes the session view. `signal`: the write's stop — a Stop of
   * the person's, never a clock; one stopped says nothing, and answers that nothing was written.
   * @param {any} chat @param {{ patch?: any, unset?: string[] }} change @param {{ signal?: AbortSignal }} [o]
   */
  async function writeSessionSettings(chat, change, { signal } = {}) {
    if (!chat.chainId) return false;
    // A view-only device's page: its words, never the server's refusal (p4-view-ui).
    if (followsStill() || viewOnlyPage()) {
      toast(viewOnlyPage() ? VIEW_ONLY_WORDS : readOnlyWords(), "err");
      applySessionView(chat, { settings: {} }); // the chip moved before the write: paint it back
      return false;
    }
    try {
      const sent = api(`/sessions/${encodeURIComponent(String(chat.chainId))}/settings`, { method: "PATCH", body: change, ...(signal ? { signal } : {}) });
      settingsWrites.set(String(chat.chainId), sent.catch(() => null));
      const doc = await sent;
      applySessionView(chat, { settings: viewSettingsOf(doc) });
      // The list says how many agents the pool runs at once and which seat a launch takes next: a pool that changed is
      // read again, and so is one whose Workers changed — set or cleared, they count apart or with it (E23-D6).
      if (change.patch?.subagents?.pool || change.unset?.some((p) => p === "subagents.pool" || p === "model.meta") || change.patch?.model?.meta !== undefined) void subagentStore.refresh();
      return true;
    } catch (e) {
      if (!signal?.aborted) toast(String(/** @type {any} */ (e)?.message || e), "err");
      // The chip moved before the write (a pick paints at once): the unchanged view paints it back.
      applySessionView(chat, { settings: {} });
      return false;
    }
  }

  /**
   * The window of the session's model as the person says it (HarnessV4_Tasks C33), or taken back with null: kept on the
   * model's own row, so the answer is the session's settings with the window in force.
   * @param {any} chat @param {number | null} tokens
   */
  async function writeSessionWindow(chat, tokens) {
    if (!chat.chainId) return;
    if (followsStill() || viewOnlyPage()) return toast(viewOnlyPage() ? VIEW_ONLY_REFUSED : readOnlyWords(), "err");
    try {
      const doc = await api(`/sessions/${encodeURIComponent(String(chat.chainId))}/window`, { method: "PUT", body: { tokens } });
      applySessionView(chat, { settings: viewSettingsOf(doc) });
      toast(tokens == null ? "The window you said was taken back" : `Window saved: ${tokens.toLocaleString()} tokens, for every chat on this model`);
    } catch (e) {
      toast(String(/** @type {any} */ (e)?.message || e), "err");
    }
  }

  /** The settings document, fetched fresh into the session view (D7: one place loads; the widgets only read). */
  async function refreshSessionDoc(chat) {
    if (!chat.chainId) return;
    try {
      const doc = await api(`/sessions/${encodeURIComponent(String(chat.chainId))}/settings`);
      applySessionView(chat, { settings: viewSettingsOf(doc) });
    } catch {}
  }

  return { refreshSessionDoc, writeSessionSettings, writeSessionWindow, armSessionView };
}
