// @ts-check
// The chat's title line, and a chat that is elsewhere: its threads and where it was imported from, the machine it runs on
// while that is away, and one kept here for a chat on another machine.
import { api } from "../lib/api.js";
import { state, chatOf } from "../state.js";
import { deskRoute } from "../lib/desk.js";
import { setTabTitle } from "../notify.js";
import { watchThread } from "../panes/thread-view.js";
import { OPEN_ON_NEEDS, broughtWords, threadsChip } from "../lib/threads-pane.js";
import { button } from "../lib/ui.js";
import { standInWords, threadHeadOf } from "../lib/thread-head.js";
import { branchWords, fromAgentsWords, threadsLinked } from "../lib/labels.js";
import { lastBringWords } from "../lib/bring-back.js";
import { awayHint, awayWords, cameFromWords, isUnderWay, onwardWords, refusedWords, silentWords } from "../lib/move-on.js";
import { chipActions } from "../conversation/tools/layout.js";
import { WORDS } from "../lib/words.js";

/** @param {import("../app.js").Page} page */
export function createStandIns(page) {
  const { baseModelOf, bringAct, brings, composer, dayClock, headerModule, machineToAsk, moveWith, openBringBack,
    openMoveOn, paintMove, readBrings, sameMachine, sidebar, thereWay, threadsSoon, titleEl, toast } = page;

  function setTitle(chat) {
    const title = chat.forkedFrom
      ? `Forked from ${chat.forkedFrom.fromTitle || "a chat"} · turn ${chat.forkedFrom.atTurn}${chat.forkedFrom.worktree ? ` · ${chat.forkedFrom.worktree}` : ""}`
      : chat.kind === "open"
        ? (page.chatTitle(chat) === "untitled" ? "opened chat" : page.chatTitle(chat))
        : chat.load && page.chatTitle(chat) === "untitled"
          ? "new chat with a past chat loaded"
        : page.chatTitle(chat) === "untitled" && !chat.turns.filter((t) => !t.past).length
          ? WORDS.newChat
          : page.chatTitle(chat);
    titleEl.textContent = title;
    paintImportedFrom(chat);
    paintFromAgents(chat);
    setTabTitle(title, !!chat.live);
  }
  /**
   * Where an imported chat came from, said once, on the title's hover (HarnessV4_Import_Plan IM-59), from the sessions
   * list's row: painted with the title, and again when the list arrives.
   * @param {any} chat
   */
  function paintImportedFrom(chat) {
    const from = chat?.chainId ? (state.sessions || []).find((/** @type {any} */ s) => s.id === chat.chainId)?.importedFrom : null;
    if (from) titleEl.setAttribute("title", `Imported from ${from}`);
    else titleEl.removeAttribute("title");
  }
  /**
   * A chat another machine's agents started here says whose after its name — "From MacBook's agents" — from the sessions
   * list's row (the remote-agents plan's s-ui): painted with the title, and again when the list arrives. One that came
   * here from another machine says that one's name the same way.
   * @param {any} chat
   */
  function paintFromAgents(chat) {
    const came = cameFromWords(chat?.cameFrom);
    headerModule.cameEl.title = came;
    headerModule.cameEl.setAttribute("aria-label", came);
    headerModule.cameEl.classList.toggle("hidden", !came);
    const words = fromAgentsWords(chat?.chainId ? (state.sessions || []).find((/** @type {any} */ s) => s.id === chat.chainId) : null);
    headerModule.fromEl.title = words;
    headerModule.fromEl.setAttribute("aria-label", words);
    headerModule.fromEl.classList.toggle("hidden", !words);
    paintThreads(chat);
  }
  /** The chats linked to a chat, as the header's chip and the Threads pane's archived ones name them. @param {any} chat */
  function linkedOf(chat) {
    const linked = threadsLinked(chat?.chainId, chat?.threads, state.sessions || []);
    return threadsChip(String(chat?.chainId || ""), chat?.threads, (c) => sidebar.chatNow(c), linked);
  }
  /**
   * The chats linked to this one by a thread (core/threads.js): the one whose agent started it, the threads the Threads
   * pane lists — counted as it counts them, archived ones apart (lib/threads-pane.js `threadsChip`) — and its own
   * archived ones; the header's chip after the views opens each. Read from the transcript (`chat.threads`, every one,
   * whatever the list holds), and from the sessions list's `threadOf`, which hears of a thread started since and of a
   * chat named since.
   * @param {any} chat
   */
  function paintThreads(chat) {
    headerModule.setThreads(linkedOf(chat));
    paintThreadHead(chat);
    threadsSoon();
  }
  /**
   * A thread's own words (lib/thread-head.js; the owner's design of 12-01, screen 7): the header's tag, its brief's foot —
   * its mode beside its lead's (the transcript's `threads.from.permissions`), the branch the header read its folder on —,
   * and its box's words. Its model and account are the box's own to say (the owner's of 12-16). Painted with the linked
   * chats, and again as the chat's settings move and as its place is read; none of it for a chat that is no thread.
   * @param {any} chat
   */
  function paintThreadHead(chat) {
    const from = threadsLinked(chat?.chainId, chat?.threads, state.sessions || []).from;
    const p = from ? headerModule.placeOf(chat) : null;
    const head = threadHeadOf({
      from,
      mode: chat?.view?.settings?.effective?.loop?.permissions ?? null,
      lead: chat?.threads?.from?.permissions ?? null,
      branch: p?.ok ? branchWords(p) : "",
      there: chat?.remote || null,
    });
    headerModule.setThreadHead(head);
    composer.setThread(!!head && !chat?.remote);
    paintStandIn(chat);
    paintKept(chat);
    paintMove(chat);
  }
  /**
   * A chat that continues on another machine, or is on its way there: its box here takes no words, and its bar says where
   * it is, with Continue here, Bring back changes and Open on <machine> once it is that machine's, and what the last of
   * the changes brought came to.
   * @param {any} chat
   */
  function paintAway(chat) {
    const { away, chainId, title, cwd } = chat;
    const open = chipActions.openOnMachine;
    const given = away.standing === "given";
    if (given) readBrings(away.transfer);
    const last = given ? lastBringWords(brings.get(away.transfer), dayClock) : null;
    const there = given ? sidebar.deskEvery().find((m) => m.id === String(away.to.id).toLowerCase()) : null;
    const silent = !!there && (there.status !== "online" || there.refused);
    // Moved on from there since, to a machine this window may not know: what comes back comes from that one.
    const onward = given ? sidebar.liveOf(String(chainId))?.away || null : null;
    const words = [awayWords(away, dayClock), onward ? onwardWords(onward) : "", silent ? (there?.refused ? refusedWords(away) : silentWords(away)) : "", last?.words].filter(Boolean).join(" ");
    // One on its way here says so on its card, and brings what changed with it. A thread comes with its lead.
    const rests = given && !onward && !isUnderWay(moveWith(chat));
    const comes = rests && !sidebar.listActs(String(chainId))?.thread;
    const on = machineToAsk(String(chainId), away.to);
    const shown = JSON.stringify([chainId, words, !!open, last, rests, comes, silent, on.name]);
    if (shown === standInShown) return;
    standInShown = shown;
    const needs = `Open on ${away.to.name} ${OPEN_ON_NEEDS}`;
    const go = silent ? tryAgain(away.to, String(chainId)) : given
      ? button({ size: "sm", variant: "outline", label: `Open on ${away.to.name}`, title: open ? `Open the chat on ${away.to.name}, where it continues` : needs, class: open ? "" : "is-off", onClick: () => (open ? open(away.to, String(chainId), String(title || "the chat")) : toast(needs)) })
      : null;
    if (!open) go?.setAttribute("aria-disabled", "true");
    const press = (/** @type {string} */ label, /** @type {string} */ about, /** @type {() => void} */ onClick) => button({ size: "sm", variant: "outline", label, title: about, writes: true, onClick });
    composer.setThere({
      machine: away.to.name, hint: awayHint(away), words,
      acts: [
        ...(last?.again ? [press("Go on", "Put the rest of them in place", () => void bringAct("put", away.transfer, last.again))] : []),
        ...(last?.undo ? [press("Undo", "Take them back: what stood here before stands again", () => void bringAct("undo", away.transfer, last.undo))] : []),
        ...(comes ? [press(page.viewerHost ? `Continue on ${page.viewerHost}…` : "Continue here…", `The chat comes back from ${on.name}, with what changed in its project there`, () => openMoveOn({ id: String(chainId), title: page.chatTitle(chat), model: baseModelOf(chat.model || ""), live: false }, on))] : []),
        ...(rests && sameMachine(on, away.to) ? [press("Bring back changes", `See what changed in the project on ${away.to.name}, and bring it into the one here`, () => openBringBack(away, String(cwd || "")))] : []),
        ...(go ? [go] : []),
      ],
    });
  }
  /**
   * Try again, for a chat whose machine does not answer: it is asked now, and its chat opened there where it does.
   * @param {{ id: string, name: string }} machine @param {string} chain
   */
  function tryAgain(machine, chain) {
    const el = button({ size: "sm", variant: "outline", label: "Try again", title: `Ask ${machine.name} again, and open the chat there`, onClick: async () => {
      el.setAttribute("disabled", "");
      const id = String(machine.id).toLowerCase();
      const a = await /** @type {any} */ (globalThis).filamentMachines?.call?.({ op: "holders", machine: id }).catch(() => null);
      el.removeAttribute("disabled");
      if (a?.ok) sidebar.openOnMachine({ id, name: machine.name }, deskRoute({ chain, thread: null }));
      else toast(typeof a?.words === "string" && a.words ? a.words : `${machine.name} still does not answer`, "err");
    } });
    return el;
  }
  /** Bring back on its way from a stand-in's own page, by its chat. @type {Set<string>} */
  const standInBringing = new Set();
  /**
   * What a stand-in's bar last showed: a paint that would show the same leaves its presses as they are, the keyboard's
   * place on them and a press under way with them (rt5's second read: rebuilt at every paint, both were lost).
   */
  let standInShown = "";
  /**
   * A thread on another machine's stand-in's own page (the remote threads plan's rt3a): its box takes no words, and its
   * bar says where it runs and its state there (lib/thread-head.js `standInWords`), with Open on <machine> — by the page's
   * way there (`chipActions.openOnMachine`), greyed with why in a browser — and Bring back where it rests with a branch
   * here. Whether or not it still has a lead: a detached one runs there all the same. A chat that is another machine's
   * now says so the same way (`paintAway`). Nothing for any other chat.
   * @param {any} chat
   */
  function paintStandIn(chat) {
    if (chat?.away) return paintAway(chat);
    const t = chat?.remote || null;
    if (!t?.machine) {
      standInShown = "";
      return composer.setThere(null);
    }
    const name = String(t.machine.name);
    const openOn = t.machine.id ? chipActions.openOnMachine : null;
    const chain = String(chat.chainId);
    const bringing = standInBringing.has(chain);
    const bringable = !!t.branch && (t.state === "rests" || bringing);
    const words = standInWords(t);
    const shown = JSON.stringify([chain, name, words, !!openOn, bringable && t.branch, bringing, page.viewerHost, t.machine.id, t.chat]);
    if (shown === standInShown) return;
    standInShown = shown;
    const off = `Open on ${name} ${OPEN_ON_NEEDS}`;
    const open = button({ size: "sm", variant: "outline", label: `Open on ${name}`, title: openOn ? `Open its chat on ${name}, where it runs` : off, class: openOn ? "" : "is-off", onClick: () => (openOn ? openOn(t.machine, String(t.chat), String(chat.title || "its chat")) : toast(off)) });
    if (!openOn) open.setAttribute("aria-disabled", "true");
    const bring = bringable
      ? button({ size: "sm", variant: "outline", label: bringing ? "Bringing back…" : "Bring back", title: `Bring what it changed on ${name} onto ${t.branch} here now: never into its lead's folder`, disabled: bringing, writes: true, onClick: () => void bringStandIn(chain) })
      : null;
    const acts = [];
    if (page.viewerHost && t.machine.id && t.chat)
      acts.push(button({ size: "sm", variant: "outline", label: "Watch", title: "Request a read-only view through " + page.viewerHost, onClick: () => watchThread(api, page.viewerHost, chain, t, thereWay) }));
    acts.push(open);
    if (bring) acts.push(bring);
    composer.setThere({ machine: name, words, acts });
  }
  /** What a kept chat's bar last showed: a paint that would show the same leaves its press as it is, the keyboard's place on it too. */
  let keptShown = "";
  /**
   * A team's own chat (Teams became orchestrators, 12-07): kept to read, it runs no turn (the server refuses one), so its
   * box takes no words, and its bar says so, with Open the chat it worked for where that chat is known. Nothing for any
   * other chat.
   * @param {any} chat
   */
  function paintKept(chat) {
    const past = chat?.pastTeam || null;
    const main = past?.main ? String(past.main) : "";
    const shown = past ? JSON.stringify([String(chat.chainId), main]) : "";
    if (shown === keptShown) return;
    keptShown = shown;
    if (!past) return composer.setKept(null);
    const open = main ? button({ size: "sm", variant: "outline", label: "Open the chat it worked for", title: "Its work goes on there, where an orchestrator can lead", onClick: () => page.openChain(main) }) : null;
    composer.setKept({ words: "A team's own chat, kept to read: Teams became orchestrators, which lead in the chat they work for.", acts: open ? [open] : [] });
  }
  /**
   * Bring back pressed on a stand-in's own page (POST /sessions/:id/bring-back): what came, or why not, in a toast — the
   * Threads pane's card says it in its own line.
   * @param {string} chain
   */
  async function bringStandIn(chain) {
    if (standInBringing.has(chain)) return;
    standInBringing.add(chain);
    paintStandIn(chatOf(state.currentId));
    /** @type {{ words: string, ok: boolean }} */
    let said;
    try {
      said = broughtWords(await api(`/sessions/${encodeURIComponent(chain)}/bring-back`, { method: "POST", body: {} }));
    } catch (/** @type {any} */ e) {
      said = broughtWords({ ok: false, error: e?.body?.error || e?.message || String(e), again: e?.body?.again === true });
    }
    standInBringing.delete(chain);
    toast(said.words, said.ok ? undefined : "err");
    paintStandIn(chatOf(state.currentId));
  }
  /**
   * A thread on another machine moved there (the feed's `there`, app/remote-threads.js `standIn`): the page's chat of its
   * stand-in holds it now, its own page draws it where it shows, and the Threads button and pane read it from the left
   * bar's row, which the sidebar wrote it into.
   * @param {string} chain @param {any} there
   */
  function thereHeard(chain, there) {
    const chat = page.chatByChain(chain);
    if (chat) chat.remote = there;
    if (chat && chat === chatOf(state.currentId)) paintThreadHead(chat);
    threadsSoon();
  }

  return { paintThreadHead, linkedOf, paintThreads, setTitle, paintImportedFrom, paintFromAgents, paintAway,
    thereHeard, paintStandIn };
}
