// @ts-check
// The orchestrator or saved agent a chat is led by: the one picked, its model and effort for a start, one taken up or let
// go in a chat that runs, and a bug hunt started.
import { api } from "../lib/api.js";
import { state, chatOf } from "../state.js";
import { huntBrief } from "../views/task-graph.js";
import { offeredId, prettyModel } from "../lib/families.js";
import { subagentRoutes } from "../lib/subagents.js";
import { tagOf } from "../lib/agent-cards.js";
import { clearChange, pickChange } from "../lib/meta-switch.js";

/** @param {import("../app.js").Page} page */
export function createOrchestrators(page) {
  const { agentCards, composer, errText, shell, subagentStore, toast, transcript } = page;

  /**
   * The card `chat` runs as (`model.meta`), if any — an orchestrator, or a worker card as a Custom agent (the owner's of
   * 12-11) — from the session's resolved settings once started, else the new chat's held choice.
   * @param {any} chat
   */
  function activeMetaCard(chat) {
    const tag = metaTagOf(chat);
    return tag ? agentCards.find(tag) : null;
  }

  /** The orchestrator `chat` runs as, if it runs as one: its workers' rows and lists are an orchestrator's alone. @param {any} chat */
  function activeOrchestrator(chat) {
    const c = activeMetaCard(chat);
    return c?.meta ? c : null;
  }

  /**
   * The effort a new chat's held orchestrator names for the model it shows, and the orchestrator's name, or null.
   * @param {any} chat @returns {{ level: string, by: string } | null}
   */
  function heldMetaEffort(chat) {
    if (!chat || chat.chainId) return null;
    const card = activeMetaCard(chat);
    if (!card || !chat.model) return null;
    const level = card.efforts?.[chat.model];
    return level ? { level: String(level), by: String(card.name || card.tag) } : null;
  }

  /**
   * The held choice a create call carries (`sessionStartBody`), read at send time: the effort said in the model's name
   * (`effortSaid`), and whether the held orchestrator names backing models of its own as Library holds it now, not as it
   * did when it was picked: one emptied since sends the model the chip shows.
   * @param {any} chat
   */
  function startChoiceOf(chat) {
    const card = activeMetaCard(chat);
    return { ...page.effortSaid(chat), metaPinsModel: Array.isArray(card?.models) && card.models.length > 0, metaCleared: chat.meta === null && !!state.pack?.agent };
  }

  /** The model a chat runs on as a card with models of its own: the first the picker offers, else its first; "" where it names none. @param {any} card */
  const cardModel = (card) => (card?.models?.length ? card.models.find((/** @type {string} */ m) => offeredId(state.models, m)) || card.models[0] : "");

  /**
   * A chat not started yet, put on the agent of the pack Filament started with, as its pick in the model picker would: one
   * whose agent nobody chose or took off, and whose model nobody picked — or, under the pack's lock, any. One an earlier
   * pack was put on (`packPut`) leaves it once Filament runs with another, or with none. → whether it moved.
   * @param {any} chat
   */
  function startOnPack(chat) {
    if (!chat || chat.chainId || chat.making) return false;
    const { pack } = state;
    const tag = tagOf(pack?.agent);
    const left = !!chat.packPut && chat.packPut !== tag && chat.meta === chat.packPut;
    if (left) {
      delete chat.meta;
      delete chat.packPut;
      if (!chat.backingTouched) chat.model = page.newChatModel();
    }
    if (!tag || (!pack?.lock && ((chat.meta !== undefined && chat.meta !== tag) || (chat.backingTouched && chat.meta !== tag)))) return left;
    const card = agentCards.find(tag);
    const keeps = chat.backingTouched && (pack?.lock !== true || !card?.models?.length || card.models.includes(chat.model));
    const first = keeps ? "" : cardModel(card);
    const moved = left || chat.meta !== tag || (!!first && chat.model !== first);
    chat.meta = tag;
    chat.packPut = tag;
    if (first) {
      chat.model = first;
      chat.backingTouched = false;
    }
    return moved;
  }

  /** The pack a restarted Filament runs with, and its agents as they stand now, read again. */
  async function packAgain() {
    const was = state.pack;
    const st = await api("/state").catch(() => null);
    if (!st) return;
    state.pack = st.pack || null;
    if (!was && !state.pack) return;
    packMoved();
    agentCards.load();
  }

  /** What the pack says painted: what the message box and the chat show, the picker kept to its agent, and to that agent's models, as its lock says, and the chat on screen on its agent (the pack, the cards or the models were read). */
  function packMoved() {
    const { pack } = state;
    const kept = pack?.lock && pack.agent ? agentCards.find(pack.agent) : null;
    composer.setPack(pack?.composer || null);
    shell.convFrame.classList.toggle("no-place", !!pack?.composer?.hides?.includes("place"));
    composer.lockModel(pack?.lock && pack.agent ? `The pack ${pack.name} keeps every chat on ${kept?.name || `@${pack.agent}`}` : null, pack?.lock === "agent" ? null : kept?.models || []);
    const chat = chatOf(state.currentId);
    if (!startOnPack(chat)) return;
    composer.setMeta(chat?.meta ?? null);
    if (chat?.model) composer.setModel(chat.model);
    composer.newChatDefaultsRead();
    page.paintDock();
    transcript.startChanged();
  }

  /**
   * The tag of the card `chat` runs as (`model.meta`), or "": the session's resolved settings once started, else the
   * new chat's held choice.
   * @param {any} chat
   */
  function metaTagOf(chat) {
    if (!chat) return "";
    return tagOf(chat.chainId ? chat.view?.settings?.effective?.model?.meta : chat.meta);
  }

  /**
   * Pick the card the chat runs as from the model picker's Orchestrators or Custom tab: an orchestrator, or a worker card
   * as a Custom agent, alike.
   * - On an unborn chat: holds `model.meta`; its backing models, where it names any, resolve on the server at the first
   *   send (`withMetaBacking`) unless the person picks a backing model over them.
   * - On a live session: writes `model.meta`, the backing model handed to its list or kept (lib/meta-switch.js
   *   `pickChange`).
   * @param {any} card
   */
  async function pickOrchestrator(card) {
    const chat = chatOf(state.currentId);
    if (!chat || !card?.tag) return;
    const tag = tagOf(card.tag);
    if (metaTagOf(chat) === tag) return;
    if (!chat.chainId) {
      chat.meta = tag;
      composer.setMeta(tag);
      const first = cardModel(card);
      if (first) {
        chat.backingTouched = false;
        chat.model = first;
        page.startPicked = null;
        composer.setModel(first);
      }
      composer.newChatDefaultsRead();
      page.paintDock();
      transcript.startChanged();
      return;
    }
    await page.writeSessionSettings(chat, pickChange(card, chat.view?.settings));
  }

  /**
   * Leave the card the chat runs as and return to a standard agent, keeping the backing model and the effort the chat runs
   * at (lib/meta-switch.js `clearChange`) so the session and its prompt cache stay warm.
   */
  async function clearOrchestrator() {
    const chat = chatOf(state.currentId);
    if (!chat) return;
    if (!chat.chainId) {
      chat.meta = null;
      chat.backingTouched = false;
      composer.setMeta(null);
      composer.newChatDefaultsRead();
      page.paintDock();
      transcript.startChanged();
      return;
    }
    await page.writeSessionSettings(chat, clearChange(chat.view?.settings));
  }

  /**
   * A bug hunt on a done task of the Plan tab's graph (HarnessV4_DesignPass_Plan UX9), the Reviewer's: briefed on what the task did
   * (`huntBrief`), on the model picked — else its own — and its report delivered to the chat's agent, as any delivered
   * report goes: sealed while it works, with its next turn while it is stopped (UX-D8). Who started, or null where it did
   * not, said in a toast.
   * @param {any} t @param {string} model
   * @returns {Promise<{ agent: string, name: string, model: string } | null>}
   */
  async function huntTask(t, model) {
    const chat = page.sessionChat();
    if (!chat?.chainId) return null;
    if (page.followsStill()) {
      toast(page.readOnlyWords(), "err");
      return null;
    }
    const brief = huntBrief(t);
    try {
      // Its range is its task's files (the plan's p6): the server reads each one's lines from git into the brief's head.
      const row = await subagentRoutes(String(chat.chainId)).spawn({ prompt: brief.prompt, description: brief.description, as: "reviewer", deliver: true, hunts: String(t.id), ...(brief.range.length ? { range: brief.range } : {}), ...(model ? { model } : {}) });
      void subagentStore.refresh();
      const name = row.card?.name || "Reviewer";
      toast(`${name} started on ${prettyModel(row.model)}: its findings come back to this chat`);
      return { agent: row.id, name, model: row.model };
    } catch (e) {
      toast(errText(e), "err");
      return null;
    }
  }

  return { metaTagOf, activeMetaCard, activeOrchestrator, startChoiceOf, huntTask, heldMetaEffort, cardModel,
    pickOrchestrator, clearOrchestrator, packMoved, packAgain, startOnPack };
}
