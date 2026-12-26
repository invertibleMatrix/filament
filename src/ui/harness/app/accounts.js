// @ts-check
// Whose account a chat's runs are on: the agents' accounts as they are read, the model a first chat starts with, the
// line that says which account answers, one kept or picked, and an agent looked at before it is used.
import { api, VIEW_ONLY_REFUSED } from "../lib/api.js";
import { state, chatOf, rememberModel, startPickNow } from "../state.js";
import { switchRunsLine } from "../conversation/interaction.js";
import { firstModel } from "../composer/model.js";
import { locate } from "../lib/families.js";
import { onBus } from "../lib/bus.js";
import { accountName, followAccounts, noticeOf, othersOf } from "../../lib/accounts.js";
import { listenerSet } from "../../lib/listeners.js";

/** @param {import("../app.js").Page} page */
export function createAccounts(page) {
  const { baseModelOf, errText, sayToSite, toast, viewOnlyPage } = page;

  /** Whether the page is putting its own pick in the box, which lets nothing go. */
  let pickingStart = false;
  /** The page's own pick on the chat it opened on: put in the box, and kept as the page's. @param {string} name */
  const pageSets = (name) => {
    pickingStart = true;
    try {
      page.composer.setModel(name);
    } finally {
      pickingStart = false;
    }
    page.startPicked = page.composer.modelName();
  };
  /** The box's model moved: by anything but the page's own pick, the chat it opened on is the page's no more. @param {string} name */
  const startMoved = (name) => {
    if (!pickingStart && page.startPicked !== null && name !== page.startPicked) page.startPicked = null;
  };
  // The coding agents' accounts and their plans' windows (HarnessV3-ACP AC3-6), read again whenever one moves.
  followAccounts(onBus, { read: () => api("/agent-accounts"), onSaid: (rows) => { state.accounts = rows; page.accountsRead = true; accountsMoved(); pickFirstModel(); } });
  /**
   * A fresh install has no remembered model: the first the picker offers is selected (`firstModel`), so the very first
   * send works — a plain route, which in the harness runs the agent loop (the pipeline wraps it). Once both the catalogue
   * and the accounts are read, so the choice is never a coding agent the picker hides (the owner's of 10-30).
   */
  function pickFirstModel() {
    pickStart();
    if (page.composer.modelName() || !page.accountsRead || !state.models.length) return;
    const name = firstModel(state.models, state.accounts);
    if (!name) return;
    if (page.startPicked !== null && !chatOf(state.currentId)?.chainId) pageSets(name);
    else page.composer.setModel(name);
    rememberModel(baseModelOf(name));
  }
  /**
   * The unborn chat the page opened on, its model still the page's own pick, starts on "New chats start on" as the
   * configuration and the catalogue say it now: a chosen model the picker turns out not to offer is let go, for the one
   * used last or else the first the picker offers (`pickFirstModel`).
   */
  function pickStart() {
    const chat = chatOf(state.currentId);
    if (page.startPicked === null || chat?.chainId || chat?.held?.["model.fallbackOrder"] !== undefined || page.composer.modelName() !== page.startPicked) {
      page.startPicked = null;
      return;
    }
    const now = startPickNow(state.models, page.startPicked);
    if (now != null) pageSets(now);
  }

  /**
   * The coding agent a model runs on, and its account as the page keeps it (HarnessV3-ACP AC3-6): the catalogue's row
   * names its upstream, the agent's own row for a name it lists under another (`locate`); a name neither carries is the
   * session's model in force, whose agent the session's view names (`engine.coder`). Null for any other model.
   * @param {string} name
   */
  const agentOf = (name) => {
    const row = state.models.find((/** @type {any} */ m) => m?.id === name) || locate(state.families, name)?.family;
    const upstream = row ? (row.codingAgent ? row.upstream : null) : chatOf(state.currentId)?.view?.settings?.engine?.coder || null;
    return upstream ? state.accounts.find((r) => r.upstream === upstream) || null : null;
  };
  /** The coding agent the composer's model runs on, and its account. */
  const chosenAgent = () => agentOf(page.composer.modelName());
  /**
   * The coding agent whose plan the shown chat spends now, and its account: while a turn runs whose run is known, the one
   * it runs on, none for Filament's loop — what is sent goes into that turn (the owner's of 12-05: a change of the chat's
   * model made meanwhile moves the picker at once, the turn at its next step or its end); else the composer's model's.
   */
  const spendsAgent = () => {
    const live = chatOf(state.currentId)?.live;
    return live?.runKind ? page.runAgentOf(live) : chosenAgent();
  };
  /** Who hears each new read of the accounts besides the composer and the widgets: the sign-in sheet, Settings' section. */
  const accountsHeard = listenerSet();
  const catalogueHeard = listenerSet();
  /** The accounts or the model moved: the Account instrument, the plan's notice over the box and the picker's tabs follow. */
  const accountsMoved = () => {
    page.widgets.paint();
    page.views.draw();
    page.composer.setPlanNotice(noticeOf(spendsAgent()));
    page.composer.setAccounts(state.accounts);
    page.transcript.namesMoved(chatOf(state.currentId));
    accountsHeard.hand(undefined);
  };
  /**
   * The shown chat's running turn moved — it started, ended or became known, or what it runs on did (the composer's
   * `onRunMoved`; the owner's of 12-05): whose plan the chat spends now and the widgets that name its agent follow it, and
   * the pickers say what it runs on.
   */
  function runMoved() {
    page.composer.setPlanNotice(noticeOf(spendsAgent()));
    page.widgets.paint();
    paintRunsLine(chatOf(state.currentId));
    sayToSite();
  }
  /**
   * The pickers' line while the shown chat's turn runs (interaction.js `switchRunsLine`): when a change picked reaches
   * it; none with no change made, no turn running, its run not known yet, or on a view-only device's page, which changes
   * nothing. @param {any} chat
   */
  function paintRunsLine(chat) {
    if (!chat || chat !== chatOf(state.currentId)) return;
    const live = chat.live;
    page.composer.setRunsLine(live?.runKind && !viewOnlyPage() ? switchRunsLine({ runs: runningModelOf(chat) || null, sw: chat.switching || null }) : null);
  }
  /**
   * The model a chat's running turn runs on, as Filament names it ("" with no turn running or its run not known yet; the
   * owner's of 12-05: a change made while it runs moves the setting at once, the turn at its next step or its end). Filament's
   * loop: the model its rounds go to as its run says it (its start's, then each `switched`). A coding agent, whose run
   * names the agent's own id for it: what the server said it runs on since a change was made in it, else the chat's setting,
   * which no change has moved yet. @param {any} chat
   */
  function runningModelOf(chat) {
    const live = chat?.live;
    if (!live?.runKind) return "";
    if (live.runKind !== "coding-agent") return live.model || chat.switching?.on?.name || "";
    return chat.switching?.on?.name || (chat === chatOf(state.currentId) ? page.composer.modelName() : "") || chat.model || "";
  }
  /** One agent's account as a route answered it, in place of the page's copy. @param {any} row */
  const keepAccount = (row) => {
    if (!row?.upstream) return;
    state.accounts = state.accounts.some((r) => r.upstream === row.upstream) ? state.accounts.map((r) => (r.upstream === row.upstream ? row : r)) : [...state.accounts, row];
    accountsMoved();
  };
  /**
   * Ask of one agent's account through its route: the account as it then stands replaces the page's copy at once (a
   * check that changed nothing announces nothing on the feed), what a check found is said — the plan as it was, or why
   * none was read — and a refusal is said in a toast. The route's answer, or null. `beside`: an account checked beside
   * the session's (`checkAgent`), which says only a check that came to nothing, by its name.
   * @param {string} upstream @param {"check" | "reset-credit"} what @param {import("../../lib/accounts.js").AgentRow | null} [beside]
   */
  async function accountWord(upstream, what, beside = null) {
    if (viewOnlyPage()) {
      toast(VIEW_ONLY_REFUSED, "err");
      return null;
    }
    try {
      const r = await api(`/agent-accounts/${encodeURIComponent(upstream)}/${what}`, { method: "POST" });
      keepAccount(r?.agent);
      if (beside) {
        if (r?.checked?.said && !r.checked.read) toast(`${accountName(beside)}: ${r.checked.said}`);
      } else if (r?.checked?.said) toast(r.checked.said);
      return r;
    } catch (e) {
      keepAccount(/** @type {any} */ (e)?.body?.agent);
      toast(`${what === "check" ? `Couldn't check ${beside ? accountName(beside) : "the account"}` : "Couldn't use a reset credit"}: ${errText(e)}`, "err");
      return null;
    }
  }
  /**
   * Check now on the Account instrument (the owner's words of 10-18: "it only refreshes the current active account but
   * does not refresh the limits of other available accounts on that coding agent"): the session's account and each other
   * account of its agent asked at once. The session's says what its check found, as one asked alone does; another's
   * gauge under Switch account shows what it found, and only a check that came to nothing says so, by its name.
   * @param {string} upstream
   */
  async function checkAgent(upstream) {
    const r = state.accounts.find((x) => x.upstream === upstream);
    await Promise.all([accountWord(upstream, "check"), ...(r ? othersOf(state.accounts, r) : []).map((x) => accountWord(x.upstream, "check", x))]);
  }
  /**
   * The model a session goes on with on another agent upstream: the same model there (`<its prefix>/<the same model>`),
   * else its first; null, said in a toast, where it offers none.
   * @param {string} upstream
   */
  function modelOn(upstream) {
    const tail = (/** @type {string} */ id) => id.slice(id.indexOf("/") + 1);
    const offered = state.models.filter((/** @type {any} */ m) => m?.upstream === upstream && m.codingAgent && m.source !== "effort-variant");
    const model = offered.find((/** @type {any} */ m) => tail(String(m.id)) === tail(page.composer.modelName())) || offered[0];
    if (!model) toast("That agent offers no model right now — its models are read again once it starts", "err");
    return model ? String(model.id) : null;
  }

  return { agentOf, chosenAgent, modelOn, accountsHeard, accountWord, keepAccount, catalogueHeard, startMoved,
    accountsMoved, runMoved, runningModelOf, spendsAgent, checkAgent, pageSets, pickStart, pickFirstModel };
}
