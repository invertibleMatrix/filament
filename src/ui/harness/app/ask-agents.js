// @ts-check
// Asking agents beside the main one: what each would read and cost, who of the pool may be asked, how many run where, and
// the sheet that asks them.
import { api } from "../lib/api.js";
import { state, chatOf, lastModel, applySessionView } from "../state.js";
import { settingsRead } from "../view-settings.js";
import { pdfRefused } from "../composer/attachments.js";
import { rowsAhead } from "../widgets/runs-on.js";
import { asksYou } from "../lib/agent-words.js";
import { prettyModel } from "../lib/families.js";
import { SIDE_EFFORTS } from "../lib/side.js";
import { newestOnRecord } from "../conversation/history.js";
import { poolSeatsNow, subagentRoutes } from "../lib/subagents.js";
import { poolFamilies, poolLine, poolNext, poolPatch, poolRows } from "../lib/pool.js";

/** @param {import("../app.js").Page} page */
export function createAskAgents(page) {
  const { activeOrchestrator, agentCards, agentOf, baseModelOf, composer, errText, folderIn, showBeside,
    subagentStore, toast, views } = page;

  // ---------------------------------------------------------------------------------------------------
  // A message that starts with a saved agent's tag (HarnessV4_Tasks E15 step 2): the line over the box says who gets it
  // and what they are shown, and the send is one launch per tag — never the session's own send, its queue or the
  // running turn's mailbox (L-94).
  // ---------------------------------------------------------------------------------------------------
  /** What each view would hand an agent in the open session, and the running turn's size: read when a draft becomes the
   *  agents', kept a short while. @type {{ chain: string, at: number, tokens: Record<string, number> | null, running: number }} */
  let askSizes = { chain: "", at: 0, tokens: null, running: 0 };
  const ASK_SIZES_MS = 20_000;
  function readAskSizes() {
    const chain = String(chatOf(state.currentId)?.chainId || "");
    if (!chain || (askSizes.chain === chain && Date.now() - askSizes.at < ASK_SIZES_MS)) return;
    askSizes = { chain, at: Date.now(), tokens: askSizes.chain === chain ? askSizes.tokens : null, running: askSizes.chain === chain ? askSizes.running : 0 };
    // The line shows the views' sizes and the running turn's, never a change's: it waits for no patch.
    subagentRoutes(chain).views({ changes: false }).then((v) => {
      if (askSizes.chain !== chain) return;
      askSizes = { chain, at: Date.now(), tokens: v.tokens, running: Number(v.running?.tokens) || 0 };
      composer.meter();
    }, () => {});
  }
  // ---------------------------------------------------------------------------------------------------
  // The Sub Agents tab's new thread (HarnessV4_Tasks E15 step 5): what a thread about to start would be shown, sized — the
  // views and the running turn when the box shows, the two changes behind them, which git is read for — and the three
  // shortcuts' rows, the server's table. Kept a short while, per session.
  // ---------------------------------------------------------------------------------------------------
  /** The browser's note that the offer to pick another model for a thread was used once. */
  const SIDE_OFFERED = "harness.sideModelOffered";
  /** @type {{ chain: string, at: number, patchesAt: number, tokens: Record<string, number> | null, forkable: boolean, running: number, rounds: number,
   *   patches: { turn: import("../lib/subagents.js").PatchSize, uncommitted: import("../lib/subagents.js").PatchSize } | null }} */
  let sideSizes = { chain: "", at: 0, patchesAt: 0, tokens: null, forkable: false, running: 0, rounds: 0, patches: null };
  const SIDE_SIZES_MS = 20_000;
  /** @param {boolean} patches  the two changes' sizes too */
  function readSideSizes(patches) {
    const chain = String(chatOf(state.currentId)?.chainId || "");
    if (!chain) return;
    if (sideSizes.chain !== chain) sideSizes = { chain, at: 0, patchesAt: 0, tokens: null, forkable: false, running: 0, rounds: 0, patches: null };
    const now = Date.now();
    if (now - (patches ? sideSizes.patchesAt : sideSizes.at) < SIDE_SIZES_MS) return;
    sideSizes = { ...sideSizes, ...(patches ? { patchesAt: now } : { at: now }) };
    subagentRoutes(chain).views({ changes: patches }).then((v) => {
      if (v.starts?.length) page.sideStarts = v.starts;
      if (sideSizes.chain === chain)
        sideSizes = { ...sideSizes, tokens: v.tokens, forkable: !!v.fork?.available, running: Number(v.running?.tokens) || 0, rounds: Number(v.running?.rounds) || 0, ...(patches && v.changes ? { patches: v.changes } : {}) };
      views.side.paint();
    }, () => {});
  }
  /**
   * A pool's rows as a launch would read them now, for the pool's editor (step 8): over the chat's running agents
   * where it is a session, with its main agent's model for the nameless row.
   * @param {any} chat @param {import("../lib/pool.js").PoolRow[]} rows
   */
  function poolFactsOf(chat, rows) {
    return poolSeatsNow({ pool: rows, session: String(chat?.chainId || ""), main: baseModelOf(chat?.model || composer.modelName() || "") });
  }

  /**
   * The session's Agents on the side (AG-143, step 8; HarnessV4_Tasks E23-D6) — the value of `subagents.pool`, its
   * layer and the main agent's model — for the Agents tab's seats; null for a task
   * not started, whose Start board's card sets it.
   * @returns {{ rows: unknown, source: string, main: string, meta?: { tag: string, name: string, models: string[] } | null } | null}
   */
  function sidePoolOf() {
    const c = page.sessionChat();
    const s = c?.view?.settings;
    // Its settings not read yet (a turn's mark gave their hash alone): no seat, rather than the main agent's model.
    if (!c?.chainId || !settingsRead(s)) return null;
    const metaCard = activeOrchestrator(c);
    return {
      rows: s.flat?.["subagents.pool"],
      source: String(s.sources?.["subagents.pool"] || "default"),
      main: baseModelOf(s.effective?.model?.name || c.model || composer.modelName() || ""),
      meta: metaCard ? { tag: metaCard.tag, name: metaCard.name, models: Array.isArray(metaCard.workers?.models) ? metaCard.workers.models.map(String) : [] } : null,
    };
  }

  /**
   * The session's Agents on the side as an editor left them, or null to clear its own list.
   * @param {import("../lib/pool.js").PoolRow[] | null} rows
   */
  async function writeSidePool(rows) {
    const c = page.sessionChat();
    if (!c?.chainId) return;
    const own = String(c.view?.settings?.sources?.["subagents.pool"] || "") === "session";
    if (!rows && !own) return void toast("This chat has no list of its own to drop: it already uses the default");
    // An order (U13-D15): each model's limit, on its row under its provider, holds how many run on it.
    if (!(await page.writeSessionSettings(c, rows ? { patch: poolPatch(c.view?.settings?.flat || {}, rows) } : { unset: ["subagents.pool"] }))) return;
    toast(`Agents in this chat run on ${poolLine(poolRows(c.view?.settings?.flat?.["subagents.pool"]), baseModelOf(c.model || composer.modelName() || ""))}`);
  }

  /**
   * This chat's own rows for its agents as Who runs on what left them (the owner's plan of 11-05), or null where none is
   * left: the whole map, written at once.
   * @param {Record<string, any> | null} next
   */
  async function writeChatRows(next) {
    const c = page.sessionChat();
    if (!c?.chainId) return;
    const path = "subagents.byCard";
    let wrote = false;
    await chatRowsAhead.write(`${c.chainId} ${path}`, next, async () => {
      wrote = await page.writeSessionSettings(c, next ? { patch: { subagents: { byCard: next } } } : { unset: [path] });
    });
    if (wrote) toast(next ? "This chat's agents run on its rows for them from their next start" : "Library's rows hold again in this chat");
    // Refused: painted again once its rows are no longer read ahead, as the server holds them (the review of 1cf449e2f).
    else applySessionView(c, { settings: {} });
  }
  /** This chat's rows for its agents written and not answered yet: a second edit builds on the first. */
  const chatRowsAhead = rowsAhead();
  /** This chat's rows for its agents: the newest written, else as its settings say. @param {string} path */
  const chatRowsOf = (path) => {
    const c = page.sessionChat();
    return chatRowsAhead.read(`${c?.chainId} ${path}`, c?.view?.settings?.flat?.[path] ?? null);
  };

  /**
   * Who runs on what, on the Agents tab (widgets/runs-on.js): the chat's agents, this chat's rows for them, the active
   * orchestrator's, Library's, and its list for everyone else. Null for a chat whose settings are not read yet.
   * @returns {import("../widgets/runs-on.js").RunsOnIO | null}
   */
  function runsOnOf() {
    const c = page.sessionChat();
    const s = c?.view?.settings;
    if (!c?.chainId || !settingsRead(s)) return null;
    return {
      cards: () => agentCards.all(),
      meta: () => activeOrchestrator(page.sessionChat()),
      byCard: () => chatRowsOf("subagents.byCard"),
      setByCard: (next) => { void writeChatRows(next); },
      ownList: () => String(page.sessionChat()?.view?.settings?.sources?.["subagents.pool"] || "") === "session",
      everyone: () => sidePoolOf()?.rows,
      main: () => sidePoolOf()?.main || "",
      models: () => state.models || [],
      families: () => state.families || [],
      accounts: () => state.accounts || [],
      facts: (rows) => poolFactsOf(page.sessionChat(), rows),
      inherit: () => ({ level: sideFacts().defaultEffort, desc: "The main agent's effort, as this chat sets it" }),
    };
  }

  /** @returns {import("../lib/side.js").SideFacts} */
  function sideFacts() {
    const chat = chatOf(state.currentId);
    const eff = chat?.view?.settings?.effective;
    const mine = !!chat?.chainId && sideSizes.chain === chat.chainId;
    const cache = subagentStore.cache();
    const main = String(composer.modelName() || chat?.model || lastModel() || "");
    return {
      // What a card that names no model runs on here: the seat of the session's pool a launch would take now, the
      // main agent's for its nameless row (AG-11, AG-233, AG-260).
      defaultModel: poolNext(poolRows(eff?.subagents?.pool), main, chat?.chainId ? subagentStore.nextSeat() : null),
      // How hard an agent launched with no effort thinks here (HarnessV4_Tasks U12-D7): as hard as the main agent (the
      // owner's word of 11-05).
      defaultEffort: SIDE_EFFORTS.includes(String(eff?.model?.effort)) ? String(eff.model.effort) : "model",
      // A live copy runs on the model of the request it copies.
      mainModel: String(cache.model || main),
      turnRuns: !!chat?.live || !!chat?.view?.holder,
      forkable: !!cache.forkable || (mine && sideSizes.forkable),
      warm: cache.state === "warm",
      tokens: mine ? sideSizes.tokens : null,
      runningTokens: mine ? sideSizes.running : 0,
      runningRounds: mine ? sideSizes.rounds : 0,
      patches: mine ? sideSizes.patches : null,
      limit: chat?.chainId ? subagentStore.limit() || null : null,
      seats: chat?.chainId ? subagentStore.seats() : null,
    };
  }
  /**
   * Whether the main agent works now, or waits for your answer: what a thread's "Send to main agent" reads.
   * @returns {{ live: boolean, paused: boolean }}
   */
  function mainNow() {
    const chat = chatOf(state.currentId);
    return { live: !!chat?.live, paused: asksYou(newestOnRecord(chat?.turns)) };
  }

  /** @returns {import("../composer/ask-line.js").AskFacts} */
  function askFacts() {
    const chat = chatOf(state.currentId);
    const mine = !!chat?.chainId && askSizes.chain === chat.chainId;
    return {
      // What a card that names no model runs on here: the seat of the session's pool a launch would take now, the
      // main agent's for its nameless row (AG-11, AG-233, AG-260).
      defaultModel: poolNext(poolRows(chat?.view?.settings?.effective?.subagents?.pool), String(composer.modelName() || chat?.model || lastModel() || ""), chat?.chainId ? subagentStore.nextSeat() : null),
      // A chat with no session yet has nothing to show an agent.
      tokens: chat?.chainId ? (mine ? askSizes.tokens : null) : {},
      running: !!chat?.live || !!chat?.view?.holder,
      runningTokens: mine ? askSizes.running : 0,
      limit: chat?.chainId ? subagentStore.limit() : null,
      refusedPictures: (model) => subagentStore.refusedPictures(model),
      families: poolFamilies(poolRows(chat?.view?.settings?.effective?.subagents?.pool), String(composer.modelName() || chat?.model || lastModel() || ""), (model) => agentOf(model)?.agent || null),
    };
  }
  /** Whether a word names a file of the open chat's project exactly: its path, or its name. @param {string} word */
  async function projectFileNamed(word) {
    const cwd = chatOf(state.currentId)?.cwd || folderIn.value.trim();
    if (!cwd) return false;
    const r = await api(`/files/search?cwd=${encodeURIComponent(cwd)}&q=${encodeURIComponent(word)}&limit=20`);
    const want = word.toLowerCase();
    return (Array.isArray(r?.files) ? r.files : []).some((/** @type {any} */ f) => {
      const path = String(f?.path ?? f ?? "").replace(/\\/g, "/").toLowerCase();
      return path === want || path.split("/").at(-1) === want;
    });
  }
  /**
   * Ask saved agents: one launch per tag, each blind to the others — all start, or none does (AG-3). The question's text
   * files go into it as a normal message's do, its pictures beside it; `changes` is the range the draft named
   * (`since:v1.2`), handed to each as a patch. False puts the draft back in the box; a text is what is left to ask (an
   * agent refused as the others started). `models`: one agent asked once on each of these (step 8, AG-241) — one
   * launch per model, all or none.
   * @param {{ tags: string[], question: string, changes?: string | null, files: any[], models?: string[] }} ask @returns {Promise<boolean | string | void>}
   */
  async function askAgents({ tags, question, changes = null, files, models }) {
    let chat = chatOf(state.currentId);
    // A send goes where the field it was typed under says.
    if (!chat) chat = page.newChat({ cwd: folderIn.value.trim() });
    if (page.followsStill()) return page.refuse(page.readOnlyWords());
    // An agent asked is handed pictures and text: a PDF goes with a message to the chat.
    const pdf = files.find((a) => a.kind === "pdf");
    if (pdf) return page.refuse(pdfRefused(pdf.name));
    // A chat to run on another machine starts there with a message: agents are asked in it once it opens.
    if (!chat.chainId && (chat.runOn || chat.runOnBusy)) return page.refuse("Run on starts the chat there with a message: send your first message, then ask your agents in the chat there");
    // A chat with no session yet: the session is made as a first message makes it (AG-24). No message of it reaches the
    // main agent, so the question's first line is its name — and the page's list of its agents follows it from here.
    if (!chat.chainId) {
      const ready = await page.readySession(chat, { title: question.split("\n")[0].trim(), opens: true });
      if (!ready) return false;
      chat = ready.chat;
      if (chat.id === state.currentId) page.setTitle(chat);
      page.refreshStatus(chat);
      page.sidebar.load();
    }
    const texts = files.filter((a) => a.kind !== "image").map((a) => `\n\nFile: ${a.name}\n\`\`\`\n${a.text}\n\`\`\``).join("");
    const images = files.filter((a) => a.kind === "image").map((a) => ({ name: String(a.name || "picture"), mediaType: String(a.type || "image/png"), data: a.data }));
    const chain = String(chat.chainId);
    try {
      const out = await subagentRoutes(chain).ask({ prompt: `${question}${texts}`, as: tags, ...(models ? { models } : {}), ...(images.length ? { images } : {}), ...(changes ? { changes } : {}) });
      // The first agent asked shows beside the chat, where there is room: a send never opens the sheet over the chat.
      if (chatOf(state.currentId)?.chainId === chain) {
        await subagentStore.refresh();
        if (out.subagents[0]) showBeside(out.subagents[0].id);
      }
      if (!out.refused.length) return;
      toast(out.refused.map((r) => `@${r.tag}${r.model ? ` on ${prettyModel(r.model)}` : ""}: ${r.error}`).join(" · "), "err");
      // What is left to ask: the agents that did not start — one asked on several models is asked again as written.
      return `${[...new Set(out.refused.map((r) => `@${r.tag}`))].join(" ")} ${changes ? `${changes} ` : ""}${question}`;
    } catch (e) {
      subagentStore.refresh();
      return page.refuse(errText(e));
    }
  }

  return { mainNow, poolFactsOf, sideFacts, readSideSizes, sidePoolOf, writeSidePool, runsOnOf, SIDE_OFFERED,
    askFacts, askAgents, projectFileNamed, readAskSizes };
}
