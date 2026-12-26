// @ts-check
// The person's answers to what a chat asks: a question, a permission, a worker's choice, a plan, a secret, an offer kept in
// the chat; and the dock over the box drawn as they come and go.
import { api } from "../lib/api.js";
import { state, chatOf } from "../state.js";
import { GUEST } from "../lib/visit.js";
import { switchWords } from "../composer/mode.js";
import { yourAsk } from "../lib/agent-words.js";
import { keptToast } from "../lib/labels.js";
import { newestOnRecord } from "../conversation/history.js";
import { subagentRoutes } from "../lib/subagents.js";

/** @param {import("../app.js").Page} page */
export function createAnswers(page) {
  const { activeMetaCard, coderNameOf, composer, decisions, errText, metaTagOf, sayToSite, sendOrQueue, setPath,
    subagentStore, toast, transcript } = page;

  /**
   * The agent another agent or a workflow started the chat as, where that holds it to reading whatever its mode, as the
   * server says it (core/meta-words.js `cardHold`), or null. The mode chip and Overview's What it may do say it alike.
   * @param {any} chat @returns {{ name: string } | null}
   */
  const readingOf = (chat) => (chat?.view?.settings?.readOnlyPinned ? { name: activeMetaCard(chat)?.name || metaTagOf(chat) } : null);

  /** The dock painted for the chat on screen, and the composer's mode chip for what holds the chat to reading. */
  function paintDock() {
    const chat = chatOf(state.currentId);
    // A coding agent the chat's model: the loop's question waits for Filament's agent, and nothing answers it here.
    const coder = coderNameOf(chat);
    decisions.paint({ chat, rows: chat?.chainId ? subagentStore.rows() : [], coder });
    sayToSite();
    // The turn's pointer to the dock says what the dock does, as the chat's model changes.
    transcript.paintPointers();
    // A chat another agent started to read only reads whatever its mode: the mode chip says the mode in force.
    composer.setReading(readingOf(chat));
  }

  /**
   * Always allow in this project, chosen where the agent asks: the call's shape runs without asking in this project from
   * now on, and the permission switch lists it, with its Forget (HarnessV3-AtHome AH-D7). The memory item waiting for
   * the shape is confirmed; at a shape's first ask, none waits yet, and the session's route makes the rule
   * (HarnessV4_Tasks E3). True once the rule stands.
   * @param {any} chat @param {import("../lib/labels.js").Offer | null | undefined} offer @returns {Promise<boolean>}
   */
  async function confirmOffer(chat, offer) {
    if (!offer?.shape || (!offer.itemId && !chat?.chainId)) return false;
    try {
      if (offer.itemId) await api(`/memory/items/${offer.itemId}`, { method: "POST", body: { status: "confirmed" } });
      else await api(`/sessions/${encodeURIComponent(String(chat.chainId))}/rules/always`, { method: "POST", body: { tool: offer.tool, shape: offer.shape } });
      const what = offer.tool === "bash" ? offer.shape : `${offer.tool === "write" ? "writing" : "editing"} ${offer.shape === "(no extension)" ? "files without an extension" : `${offer.shape} files`}`;
      toast(`Always allowed in this project: ${what}. The permission switch lists it, with Forget`);
      page.refreshSessionDoc(chat);
      return true;
    } catch (e) {
      toast(errText(e), "err");
      return false;
    }
  }

  /**
   * Always allow in this chat, chosen where the agent asks (d-allow): the commands the card offered to keep run without
   * asking in this chat from now on — the server reads each again before it keeps it —, and the permission switch lists
   * them, each with its Forget. True once they are kept; a refusal is said, and the command's Allow still runs it once.
   * @param {any} chat @param {import("../lib/labels.js").Keeps | null | undefined} keeps @returns {Promise<boolean>}
   */
  async function keepInChat(chat, keeps) {
    if (!keeps?.commands?.length || !chat?.chainId) return false;
    try {
      const said = await api(`/sessions/${encodeURIComponent(String(chat.chainId))}/rules/always`, { method: "POST", body: { keeps } });
      toast(keptToast(Array.isArray(said?.kept) && said.kept.length ? said.kept : keeps.commands));
      page.refreshSessionDoc(chat);
      return true;
    } catch (e) {
      toast(errText(e), "err");
      return false;
    }
  }

  /**
   * A permission's answer as the words that go with it: Deny's own, else "yes" or "no" for the transcript. The press
   * (`allow`) decides; nothing reads these for a yes.
   * @param {import("../conversation/interaction.js").PermissionAnswer} a
   */
  function answerWords(a) {
    return a.words || (a.allow ? "yes" : "no");
  }

  /**
   * A worker's waiting call answered, from its card or its line in the dock: Allow runs it, Deny answers it Not run in
   * its words; a question another machine's chat asks, by its choice (`a.choice`) or the person's words. True once the
   * server took the answer; a refusal is said, and the controls come back. `a.ask`: the number of the ask its card drew,
   * which the answer settles alone.
   * @param {string} id @param {import("../conversation/decisions.js").WorkerAnswer} a
   * @returns {Promise<boolean>}
   */
  async function answerWorker(id, a) {
    const chainId = subagentStore.chainId();
    if (!chainId) return false;
    try {
      if (GUEST) await api(askPath(chainId, id, a.ask), { method: "POST", body: { ...(a.words ? { words: a.words } : {}), allow: !!a.allow } });
      else await subagentRoutes(chainId).answer(id, answerWords(a), { allow: a.allow, ask: a.ask, choice: a.choice ?? null });
      await subagentStore.refresh();
      return true;
    } catch (e) {
      toast(errText(e), "err");
      return false;
    }
  }

  /** A worker's Always allow: the rule for its call's shape made, then the call answered yes — the ask its card drew.
   *  @param {string} id @param {import("../lib/labels.js").Offer} offer @param {number | null} ask @returns {Promise<boolean>} */
  async function alwaysWorker(id, offer, ask) {
    const chat = page.sessionChat();
    return !!chat && (await confirmOffer(chat, offer)) && (await answerWorker(id, { allow: true, words: "", ask }));
  }

  /** Where a website's visitor answers an ask of their chat's: `of`, the run or the sub-agent that asks. @param {string} chainId @param {string} of @param {any} n */
  const askPath = (chainId, of, n) => `/sessions/${encodeURIComponent(chainId)}/asks/${encodeURIComponent(`${of}.${n}`)}/answer`;

  /**
   * A coding agent's question answered on its run (HarnessV3-ACP AC2-4): "" once the run took the answer, else why not —
   * an answer that doesn't fit the question, a question no longer waiting, a tab that only follows the session.
   * @param {any} chat @param {any} ask  the run's `ask` event @param {any} a @returns {Promise<string>}
   */
  async function answerAgent(chat, ask, a) {
    const runId = String(ask.runId || chat?.live?.runId || "");
    if (!runId) return "This turn's run is gone, so its question can't be answered";
    try {
      if (GUEST) await api(askPath(String(chat?.chainId), runId, ask.id), { method: "POST", body: a });
      else await api(`/runs/${encodeURIComponent(runId)}/answer`, { method: "POST", body: { ask: ask.id, ...a } });
      return "";
    } catch (e) {
      return errText(e);
    }
  }

  /**
   * What the person typed on an agent's secret's card, sent to its run's keeper (t-secret-card) in this one request and
   * kept nowhere on the page: "" once it is kept, else why not — the keeper's words (a key its provider refused, one that
   * is not one word), a card no longer waiting, a tab that only follows the session.
   * @param {any} chat @param {any} ask  the run's `ask` event @param {string} value @returns {Promise<string>}
   */
  async function keepSecret(chat, ask, value) {
    const runId = String(ask.runId || chat?.live?.runId || "");
    if (!runId) return "This turn's run is gone, so its card can't be answered";
    try {
      const r = await api(`/runs/${encodeURIComponent(runId)}/asks/${encodeURIComponent(String(ask.id))}/secret`, { method: "POST", body: { value } });
      return r?.kept ? "" : String(r?.said || "It was not kept");
    } catch (e) {
      return errText(e);
    }
  }

  /**
   * A coding agent's request the session's switch asked about, answered (HarnessV3-ACP AC3-2): Allow runs it once, Deny
   * keeps it from running. An agent's permission takes no words, so Deny's go to the agent as the person's message too —
   * into its running turn where it takes one, else queued for the turn's end —, but where the agent hears them with its
   * refusal: its hook before the call held the card (`judged.hears`, k2).
   * @param {any} chat @param {any} ask  the run's `ask` event @param {{ allow: boolean, words: string }} x
   */
  async function permitAgent(chat, ask, { allow, words }) {
    const why = await answerAgent(chat, ask, { outcome: "answered", answers: { permission: { chosen: [allow ? "allow" : "deny"], ...(words ? { words } : {}) } } });
    if (why) {
      toast(why, "err");
      return;
    }
    if (!allow && words && !ask.form?.judged?.hears) await sendOrQueue(words);
  }

  /**
   * A coding agent's plan answered with one of its own ways on (HarnessV3-ACP AC3-3): "" once the run took it, else why
   * not. A yes under Read-only first moves the switch to Ask before changes, as the card says: Read-only would refuse
   * every edit the plan needs. The person's words with a way that sends the plan back go with the answer where its
   * agent reads them there (the way's `hears`: Grok Build 2.0's CreatePlan), else as their next message once its turn
   * has ended.
   * @param {any} chat @param {any} ask  the run's `ask` event @param {{ choice: string, words: string }} x
   * @returns {Promise<string>}
   */
  async function planAgent(chat, ask, { choice, words }) {
    const way = (ask.form?.questions?.[0]?.choices || []).find((/** @type {any} */ c) => c.id === choice);
    const back = /^reject/i.test(String(way?.kind || ""));
    if (!back && chat.view?.settings?.effective?.loop?.permissions === "read-only" && !(await page.writeSessionSettings(chat, { patch: setPath("loop.permissions", "ask") })))
      return "The switch stayed at Read-only, so the plan wasn't answered";
    const heard = !!way?.hears && !!words;
    const why = await answerAgent(chat, ask, { outcome: "answered", answers: { permission: { chosen: [choice], ...(heard ? { words } : {}) } } });
    if (!why && words && !heard) page.queueNext(chat, [words], `${way?.label || "Your answer"} — your words go to ${ask.form?.agent || "the agent"} next`);
    return why;
  }

  /**
   * The permission switch moved while a coding agent's requests wait on it (HarnessV3-ACP AC3-2, AH-F1): each is judged
   * again under the mode now in force — one it settles ends, one it still asks about waits on. A switch to Ask settles
   * none; a request answered meanwhile is not waiting any more, and the server's refusal of it is no news.
   * @param {any} chat @param {string | null | undefined} mode
   */
  function switchAgent(chat, mode) {
    if (!switchWords(mode)) return;
    for (const a of newestOnRecord(chat.turns)?.waiting || []) if (a.form?.judged) void answerAgent(chat, a, { outcome: "switched" });
  }

  /**
   * The permission switch moved: each worker's waiting call is judged again under the mode now in force (AH-F1, V3) —
   * a call answered meanwhile is not waiting any more, and the server's refusal of it is no news.
   * @param {string | null | undefined} mode
   */
  function switchWorkers(mode) {
    const words = switchWords(mode);
    const chainId = subagentStore.chainId();
    const asking = subagentStore.rows().filter((/** @type {any} */ r) => r.status === "running" && yourAsk(r.progress));
    if (!words || !chainId || !asking.length) return;
    const routes = subagentRoutes(chainId);
    Promise.allSettled(asking.map((/** @type {any} */ r) => routes.answer(r.id, words, { modeSwitch: true }))).then((out) => {
      const failed = out.find((x) => x.status === "rejected" && !/409/.test(errText(x.reason)));
      if (failed?.status === "rejected") toast(errText(failed.reason), "err");
      subagentStore.refresh();
    });
  }

  return { answerWorker, alwaysWorker, paintDock, switchWorkers, switchAgent, answerWords, confirmOffer, keepInChat,
    answerAgent, planAgent, permitAgent, keepSecret, readingOf };
}
