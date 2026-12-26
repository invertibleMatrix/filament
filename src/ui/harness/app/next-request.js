// @ts-check
// What the next request of the chat shown would carry: composed on the server as the box is typed in, kept until what it is
// made of moves; with the turn's memory, the changes, and the window's fill beside it.
import { api } from "../lib/api.js";
import { applySessionView } from "../state.js";
import { agentWindowOf } from "../lib/agent-window.js";
import { openSetupSheet, OLD_TABS } from "../setup-sheet.js";
import { keyedRead } from "../lib/chat-reads.js";
import { onBus } from "../lib/bus.js";
import { followTurnMemory } from "../../lib/claims.js";

/** @param {import("../app.js").Page} page */
export function createNextRequest(page) {
  const { POPPED, composer, mcpRecovery, openPaneAt, overview, sessionChat, toast, views } = page;

  /**
   * The conversation state a compose preview answers for: the chain, the settings hash, the turns that have ended and the
   * epoch a compaction moves. A running turn is in the chat's list from its start and counts at its end, when what the
   * next request holds has moved: counted from its start, a preview read while it ran was served again after it, a turn
   * behind (the open Context section read "sends 55.4K now" after a turn that left 76K, live drive of 2026-10-11).
   * @param {any} c
   */
  const previewKeyOf = (c) => `${c.chainId}|${c.view?.settings?.hash || ""}|${(c.turns || []).length - (c.live ? 1 : 0)}|${page.previewEpoch}`;
  /**
   * The compose preview, one cached answer per conversation state (Step 6 §2.2 Context/Strategies/Compaction;
   * `previewKeyOf`), so a settings write or a turn's end serves a fresh compose while an open popover keeps its figure
   * until the host repaints it. A widget never fetches (D17) — the host does, once per state, and every widget reads
   * the same answer.
   * @returns {Promise<any | null>}
   */
  function composePreview(c = sessionChat()) {
    if (!c) return Promise.resolve(null);
    const key = previewKeyOf(c);
    const prior = previewCache.get(c);
    if (prior?.key === key) return prior.promise;
    // A slow fetch that outlives its state (a turn ended, a setting moved) must not land its answer under the
    // newer key — the guard holds the cache to the state it was asked for.
    // The compactor's plan rides the one preview (HarnessV3-Compaction §6): every way of making room, weighed.
    const promise = api(`/sessions/${encodeURIComponent(String(c.chainId))}/compose?dry=1&compaction=1`)
      .catch((e) => { if (previewCache.get(c)?.promise === promise) previewCache.delete(c); throw e; });
    previewCache.set(c, { key, promise });
    return promise;
  }
  /** @type {WeakMap<object, { key: string, promise: Promise<any> }>} */
  const previewCache = new WeakMap();

  /**
   * The compose preview without the compactor's plan, one per conversation state (`previewKeyOf`): what the Next request
   * pane weighs — the parts, the window, the line and the turns. Share the card's request if it has already started.
   * @returns {Promise<any | null>}
   */
  function plainPreview() {
    const c = sessionChat();
    if (!c) return Promise.resolve(null);
    const key = previewKeyOf(c);
    const full = previewCache.get(c);
    if (full?.key === key) return full.promise;
    if (plainCache.key === key && plainCache.promise) return plainCache.promise;
    plainCache.key = key;
    plainCache.promise = /** @type {Promise<any>} */ (api(`/sessions/${encodeURIComponent(String(c.chainId))}/compose?dry=1`))
      .catch((e) => { if (plainCache.key === key) plainCache.promise = null; throw e; });
    return plainCache.promise;
  }
  /** @type {{ key: string, promise: Promise<any> | null }} */
  const plainCache = { key: "", promise: null };

  /**
   * The compose preview weighed with a side model picked for one compaction — the card that asks — fetched each time,
   * never cached; without one, the one cached preview (`composePreview`).
   * @param {any} chat @param {{ model?: string } | null} once
   * @returns {Promise<any | null>}
   */
  function onceWeighed(chat, once) {
    return once?.model ? api(`/sessions/${encodeURIComponent(String(chat.chainId))}/compose?dry=1&compaction=1&onceModel=${encodeURIComponent(once.model)}`) : composePreview(chat);
  }

  /**
   * What memory did for the session's newest finished model turn (HarnessV3-Memory M6-1), read into the session view
   * (M6-D1: the app reads, the memory widget draws): after each turn and when a session opens. A read overtaken by a
   * newer one is dropped; memory closed, or a turn it does not hold, leaves the view's `memory` empty and the widget says
   * the turn's figures.
   * @param {any} chat
   */
  async function readTurnMemory(chat) {
    // A popped pane's window shows no widget, the memory widget's reader among them.
    if (POPPED) return;
    const n = [...(chat.turns || [])].reverse().find((t) => t && !t.command && t.facts)?.n;
    const mine = (chat.memoryRead = (chat.memoryRead || 0) + 1);
    if (!chat.chainId || !n) return applySessionView(chat, { memory: null });
    let mem = null;
    try {
      mem = await api(`/memory/sessions/${encodeURIComponent(chat.chainId)}/turns/${n}/memory`);
    } catch {}
    if (mine === chat.memoryRead) applySessionView(chat, { memory: mem });
  }
  // What memory changes after the turn (the learner files from it, the curator retires what it showed, a question is
  // asked) is read into the open session's turn memory when it touches what that shows (HarnessV3-Memory M7-D37).
  followTurnMemory(onBus, {
    shown: () => sessionChat()?.view?.memory ?? null,
    read: () => {
      const c = sessionChat();
      if (c) void readTurnMemory(c);
    },
  });
  /**
   * The owner's word through a memory route, as the open session's (M6-D2): its answer, then the turn read again. A
   * refusal in words (a 4xx with `error`) is the answer too; anything else throws.
   * @param {string} path @param {any} body
   */
  async function memoryWord(path, body) {
    const c = sessionChat();
    let out;
    try {
      out = await api(path, { method: "POST", body: { ...body, ...(c?.chainId ? { session: c.chainId } : {}) } });
    } catch (/** @type {any} */ e) {
      if (!e?.body?.error) throw e;
      out = { ok: false, ...e.body };
    }
    if (c) await readTurnMemory(c);
    return out;
  }

  /**
   * A compaction changed the conversation without moving the cache's key (no settings write, no new turn — the
   * boundary row is the only trace), so the epoch moves it: the next preview() composes fresh. Compact now and a
   * client compaction that lands as a boundary event both come through here.
   */
  /** What the chat's agents changed, as git says it (Overview's Files changed), read again as turns start and end. */
  const changesRead = keyedRead(
    (chain) => api(`/memory/sessions/${encodeURIComponent(chain)}/changes?scope=chat`),
    () => overview.paint(),
    (e) => ({ files: [], totals: { files: 0, added: 0, removed: 0 }, unread: true, note: `What this chat changed could not be read: ${String(/** @type {any} */ (e)?.message || e)}` }),
  );
  /** What fills the window of the chat's coding agent (Overview's What the agent is told), read again as turns start and end. */
  const windowRead = keyedRead((chain) => agentWindowOf(chain).read(), () => overview.paint(), () => null);
  /**
   * One of Overview's setup sheets over the chat (setup-sheet.js): a write there reads the chat's settings again, and the
   * sheet that points to another opens it.
   * @param {string} id @param {{server: string, plugin?: string}} [connector]
   */
  function openSetup(id, connector) {
    const c = sessionChat();
    if (!c) return;
    openSetupSheet(id, {
      chainId: String(c.chainId),
      connector,
      onToast: toast,
      draft: () => composer.draft(),
      onChanged: () => void page.refreshSessionDoc(c),
      open: (other) => openSetup(other),
      onClose: () => { if (id === "may" && sessionChat() === c) void mcpRecovery.refresh(); },
    });
  }
  /**
   * Overview, at what one of the Session inspector's tabs held (R1): its setup sheet, or — the Context Map — the Next
   * request pane; a tab it never had opens Overview alone.
   * @param {string} [tab]
   */
  function openOverviewAt(tab) {
    views.show("overview");
    const at = tab ? /** @type {Record<string, string>} */ (OLD_TABS)[tab] || "" : "";
    if (at === "next-request") openPaneAt("next-request");
    else if (at) openSetup(at);
  }

  return { plainPreview, openSetup, composePreview, onceWeighed, openOverviewAt, windowRead, previewKeyOf, memoryWord,
    changesRead, readTurnMemory };
}
