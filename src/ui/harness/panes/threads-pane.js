// @ts-check
// The Threads pane (the owner's design of 11-30, "Left bar, limits and threads", screen 6; the owner's answers of 12-02):
// a lead chat's threads, a card each — every one its agent started, and theirs under each, those that need you first —
// with its maker's tile and name, the model it runs on and who runs it, its branch and whether that is merged, its
// state, and either the request it waits on you for, answered here with Allow once or Deny, or its last letter to its
// lead; how many agents it runs, Open, and Archive for a done one with nothing left to merge, which asks first where
// that thread has threads of its own, as every Archive does (archive-chat.js). Not the Sub Agents tab
// (subagent-viewer.js) nor one sub-agent's thread beside the chat (thread.js): a thread here is a chat of its own. What
// each card says is lib/threads-pane.js's; what the page knows of each chat comes in its context (sidebar.js `chatNow`),
// and the pane reads the rest itself: the starters' letters and start cards (`/sessions/:id/thread-cards`), read again
// as the feed says one moved (`threadCardsHeard`), and the asks of a thread while it needs you (`/sessions/:id/asks`).
// Each read is drawn in place (dom.js `morphChildren`): the cards and buttons that stood stay, with the newest words.
import { h, morphChildren } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { button } from "../lib/ui.js";
import { makerMark, makerNamed, makerTile } from "../lib/makers.js";
import { runnerWords } from "../lib/thread-letters.js";
import { ALLOW_ONCE, DENY, NO_THREADS, OPEN_ON_NEEDS, THREADS_FOOT, broughtWords, lastLetterFrom, threadCardFacts, threadsUnder } from "../lib/threads-pane.js";
import { archivedWords } from "../lib/thread-archive.js";
import { archiveAsking } from "../archive-chat.js";
import { AGAIN_MS, RETRY_MS, readAsks } from "../lib/read-asks.js";

/**
 * What the pane is handed beside the host's own: the admin API; what the page knows of a chat now (sidebar.js
 * `chatNow`); what names who runs a thread (lib/thread-letters.js `runnerWords`); Open, which shows a thread's chat;
 * Open on <machine>, which shows a thread on another machine's chat there, named by its title where it does not open —
 * the desktop app's alone, null in a browser (app.js `chipActions.openOnMachine`) —; what the page does once chats are archived here (its list read
 * again); its toasts; and the chat's own threads that are archived (`away`), which stand folded under the cards.
 * `later`: the page's timer, a test's own.
 * @typedef {{ chat: any, setBadge?: (n: number) => void, api: (path: string, init?: any) => Promise<any>,
 *   now: (chain: string) => import("../lib/threads-pane.js").ChatNow, known: () => Parameters<typeof runnerWords>[1],
 *   open: (chain: string) => void, openOn?: ((machine: { id: string, name: string }, chat: string, title?: string) => void) | null,
 *   watch?: ((id: string, there: {machine: {id: string, name: string}, chat: string}) => void) | null,
 *   archived: (chains: readonly string[]) => void, onToast?: (msg: string, kind?: string) => void,
 *   away?: () => { id: string, title: string }[],
 *   later?: (fn: () => void, ms: number) => unknown }} ThreadsCtx
 */

/** A path's part as the address takes it. @param {string} s */
const part = (s) => encodeURIComponent(String(s));
/** A refusal's words as the server said them. @param {any} e */
const refusal = (e) => String(e?.body?.error || e?.message || e || "it was refused");
/** Whether a read failed by the server's answer (a 4xx): one asked again is refused again. @param {any} e */
const refusedBy = (e) => Number(e?.status) >= 400 && Number(e?.status) < 500;

/**
 * The pane on screen, which the run's pulse and Now's moves refresh in place.
 * @type {{ chat: any, root: HTMLElement, update: (ctx: ThreadsCtx) => void, heard: (chains: readonly string[]) => void } | null}
 */
let drawn = null;

/** @param {HTMLElement} body @param {ThreadsCtx} ctx */
export function renderThreadsPane(body, ctx) {
  drawn = createPane(body, ctx);
}

/**
 * The pane drawn again in place, with what the page knows now; drawn anew for another chat.
 * @param {HTMLElement} body @param {ThreadsCtx} ctx
 */
export function refreshThreadsPane(body, ctx) {
  if (!drawn || drawn.chat !== ctx.chat || !body.contains(drawn.root)) {
    body.replaceChildren();
    renderThreadsPane(body, ctx);
    return;
  }
  drawn.update(ctx);
}

/**
 * The feed said a letter was kept between these chats, or one of them started a thread (the `turns` topic's
 * `thread-cards`): the pane on screen reads their cards again.
 * @param {readonly string[]} chains
 */
export function threadCardsHeard(chains) {
  drawn?.heard(chains);
}

/** @param {HTMLElement} body @param {ThreadsCtx} first */
function createPane(body, first) {
  let ctx = first;
  const chat = first.chat;
  const later = first.later || ((fn, ms) => setTimeout(fn, ms));
  const list = h("div", { class: "thp-list" });
  const root = h("div", { class: "thp" }, list, h("div", { class: "thp-foot" }, THREADS_FOOT));
  body.append(root);
  const alive = () => drawn?.root === root;

  /** Each starter's letters and start rows as last read, by its chat. @type {Map<string, { letters: any[], started: any[] }>} */
  const cards = new Map();
  /** Those being read, and those the feed said moved since their read began. */
  const cardsReading = new Set();
  const cardsStale = new Set();
  /**
   * Each thread's asks while it needs you, by its chat, with the words of Now it was read on (a new request moves
   * them) and when a read failed short of the server's answer (read again `RETRY_MS` on). A refusal is its answer — a
   * view-only device's, a chat gone —: it stands until those words move.
   * @type {Map<string, { said: string, asks: import("../lib/read-asks.js").AskRead[], failedAt: number }>}
   */
  const asked = new Map();
  const asksReading = new Set();
  /** The answers pressed here, by `chain/ask`: the press, until the thread's asks no longer hold it. @type {Map<string, boolean>} */
  const sent = new Map();
  /** A refusal's words, by `chain/ask` for an answer, by chain for Archive. @type {Map<string, string>} */
  const said = new Map();
  /** Whether the archived threads' names show, under their own line. */
  let awayOpen = false;
  /** The chat's archived threads: one line that says how many, their names under it once pressed, each opening its chat. */
  function awayEl() {
    const list = ctx.away?.() || [];
    if (!list.length) return [];
    return [h("div", { class: "thp-away", "data-key": "away" },
      h("button", { class: "thp-away-head", type: "button", "aria-expanded": awayOpen ? "true" : "false", onclick: () => { awayOpen = !awayOpen; paint(); } },
        h("span", { class: "thp-away-chev", html: ICONS[awayOpen ? "chevronDown" : "chevronRight"] }), `${list.length} archived`),
      ...(awayOpen ? list.map((t) => h("button", { class: "thp-away-row", type: "button", "data-key": `away-${t.id}`, title: `Open ${t.title}`, onclick: () => ctx.open(t.id) },
        h("span", { class: "thp-away-ic", html: ICONS.archive }), h("span", { class: "thp-away-name" }, t.title))) : []))];
  }
  /**
   * Archive on its way, and the threads archived here, which leave the pane before the page's reads say so (`heldOut`).
   */
  const archiving = new Set();
  const gone = new Set();
  /** Bring back on its way, by thread, and what the last one came to (`broughtWords`). @type {Set<string>} */
  const bringing = new Set();
  /** @type {Map<string, { words: string, ok: boolean }>} */
  const brought = new Map();

  /**
   * A chat as the page knows it: one archived here so; one whose Archive here is on its way not yet — its card stands,
   * saying Archiving…, until the server answers, though the feed says it is archived as the write goes.
   * @param {string} id
   */
  const nowOf = (id) => {
    const f = ctx.now(id);
    return gone.has(id) ? { ...f, archived: true } : archiving.has(id) && f.archived ? { ...f, archived: false } : f;
  };
  /** The lead's threads as its transcript named them, one whose Archive here is on its way not archived yet (`nowOf`). */
  const readOf = () => {
    const r = chat?.threads;
    if (!r || !archiving.size) return r;
    return { ...r, started: (r.started || []).map((/** @type {any} */ t) => (archiving.has(String(t?.id)) ? { ...t, archived: false } : t)) };
  };
  /**
   * Whether the page's own reads leave a thread out now: the lead's transcript marks it archived, where it names it,
   * and the list holds it archived, or not at all. A thread archived here is left out by the pane alone (`gone`) until
   * they do, then by them alone — so one brought back after, however it is, comes back to the pane as they say so.
   * @param {string} id
   */
  const heldOut = (id) => {
    const t = (chat?.threads?.started || []).find((/** @type {any} */ x) => String(x?.id) === id);
    const f = ctx.now(id);
    return (!t || !!t.archived) && (f.archived || !f.listed);
  };

  /** A starter's cards read, once and again as the feed says they moved. @param {string} chain */
  function readCards(chain) {
    if (cardsReading.has(chain) || (cards.has(chain) && !cardsStale.has(chain))) return;
    cardsReading.add(chain);
    cardsStale.delete(chain);
    ctx.api(`/sessions/${part(chain)}/thread-cards`).then(
      (j) => ({ letters: Array.isArray(j?.letters) ? j.letters : [], started: Array.isArray(j?.started) ? j.started : [] }),
      // Not read: what was read stands, and the feed's next word on it reads it again.
      () => cards.get(chain) || { letters: [], started: [] },
    ).then((v) => {
      cardsReading.delete(chain);
      cards.set(chain, v);
      if (alive()) paint();
    });
  }

  /**
   * A thread's asks read while it needs you: again when Now's words on it move — another request —, a moment after an
   * answer went, and `RETRY_MS` after a read that failed short of the server's answer; a refusal never on the clock.
   * @param {string} id @param {string} words
   */
  function readAsksOf(id, words) {
    const had = asked.get(id);
    if (asksReading.has(id) || (had && had.said === words && !(had.failedAt && Date.now() - had.failedAt >= RETRY_MS))) return;
    asksReading.add(id);
    ctx.api(`/sessions/${part(id)}/asks`).then(
      (j) => ({ said: words, asks: readAsks(j), failedAt: 0 }),
      (e) => ({ said: words, asks: had?.asks || [], failedAt: refusedBy(e) ? 0 : Date.now() }),
    ).then((v) => {
      asksReading.delete(id);
      asked.set(id, v);
      // An answer pressed here for an ask no longer listed is settled.
      const listed = new Set(v.asks.map((a) => `${id}/${a.id}`));
      for (const m of [sent, said]) for (const k of [...m.keys()]) if (k.startsWith(`${id}/`) && !listed.has(k)) m.delete(k);
      if (alive()) paint();
    });
  }

  /**
   * Allow once or Deny pressed on a thread's request. A thread's own turn goes on inside its answer's reply
   * (http/admin/sessions.js, POST /sessions/:id/asks/:ask/answer), however long it runs: the answer is sent and let be —
   * the thread's turn is the server's, not this request's —, its card says it went, and the feed's word on the thread
   * draws what follows. A refusal comes back to the card in the server's words: a thread written in another window
   * (409), an ask answered there already.
   * @param {string} id @param {string} ask @param {boolean} allow
   */
  function answer(id, ask, allow) {
    const k = `${id}/${ask}`;
    if (sent.has(k)) return;
    sent.set(k, allow);
    said.delete(k);
    paint();
    ctx.api(`/sessions/${part(id)}/asks/${part(ask)}/answer`, { method: "POST", body: { allow }, take: false }).catch((e) => {
      sent.delete(k);
      said.set(k, `Not answered: ${refusal(e)}`);
      asked.delete(id);
      if (alive()) paint();
    });
    // Its asks read again a moment on: a sub-agent's next request, or none.
    later(() => {
      asked.delete(id);
      if (alive()) paint();
    }, AGAIN_MS);
  }

  /**
   * Archive pressed on a done thread with nothing left to merge (the owner's of 12-02), as every Archive archives a chat
   * (archive-chat.js `archiveAsking`): a thread with threads of its own not archived asks first — Archive all, or Only
   * this chat, which leaves them as they are, under the chat above it —; one with none is archived at once. Each folder
   * Filament made is put away and its branch kept, unless git would lose what it holds. Its card says Archiving… until
   * the server answers, the folders put away by then; archived, it leaves the pane, and those archived with it — the
   * transcript's and the list's next reads leave them out too —, the page reads its list again, and the toast says what
   * stayed (lib/thread-archive.js `archivedWords`); the dialog closed, it stands as it was; refused, the card says why.
   * @param {string} id @param {string} name  the thread's, as its card names it
   */
  function archive(id, name) {
    if (archiving.has(id)) return;
    archiving.add(id);
    said.delete(id);
    paint();
    archiveAsking({ id, name }, ctx.api).then((r) => {
      archiving.delete(id);
      if (r) {
        const went = [...new Set([id, ...(Array.isArray(r.done?.archived) ? r.done.archived.map(String) : [])])];
        for (const x of went) gone.add(x);
        ctx.archived(went);
        ctx.onToast?.(archivedWords(r.done, r.plan));
      }
      if (alive()) paint();
    }, (e) => {
      archiving.delete(id);
      said.set(id, `Not archived: ${refusal(e)}`);
      if (alive()) paint();
    });
  }

  /**
   * Bring back pressed on a thread on another machine at rest (POST /sessions/:id/bring-back): what it changed in its
   * copy there since its work last came, brought onto its branch here now, never into this chat's folder. Its card says
   * Bringing back… until the server answers — after a bring back already under way, which a turn's end there began —,
   * then what came, or why not.
   * @param {string} id
   */
  function bring(id) {
    if (bringing.has(id)) return;
    bringing.add(id);
    brought.delete(id);
    paint();
    ctx.api(`/sessions/${part(id)}/bring-back`, { method: "POST", body: {} }).then(
      (r) => broughtWords(r),
      (e) => broughtWords({ ok: false, error: refusal(e), again: e?.body?.again === true }),
    ).then((w) => {
      bringing.delete(id);
      brought.set(id, w);
      if (alive()) paint();
    });
  }

  /** A card's request: what it asks, its command, and Allow once and Deny — or what went, or why it is answered there. @param {import("../lib/threads-pane.js").ThreadCard} f */
  function askEl(f) {
    const a = /** @type {import("../lib/threads-pane.js").CardAsk} */ (f.ask);
    const k = `${f.id}/${a.id}`;
    const went = sent.get(k);
    return h("div", { class: "thp-ask", "data-key": `ask:${a.id}` },
      h("div", { class: "thp-ask-head" }, a.head),
      a.command ? h("pre", { class: "thp-cmd", tabindex: "0", "aria-label": "Its command" }, a.command) : null,
      went !== undefined ? h("div", { class: "thp-went", role: "status" }, went ? "Allowed once: it goes on." : "Denied: it is told so.") : null,
      went === undefined && !a.answerable ? h("div", { class: "thp-apart" }, a.apart) : null,
      said.has(k) ? h("div", { class: "thp-said", role: "status" }, said.get(k)) : null);
  }

  /**
   * Open on <machine>: its chat there shown, in the desktop app (`ctx.openOn`, the page's way there); in a browser
   * greyed, saying why on hover and on a press, as the desktop app's own buttons are.
   * @param {import("../lib/threads-pane.js").CardThere} there @param {string} title
   */
  function openOnEl(there, title) {
    const name = there.machine.name;
    const openOn = there.machine.id ? ctx.openOn : null;
    const off = `Open on ${name} ${OPEN_ON_NEEDS}`;
    const b = button({ size: "sm", variant: "outline", label: `Open on ${name}`, key: "open-on", title: openOn ? `Open its chat on ${name}, where it runs` : off, class: openOn ? "" : "is-off", onClick: () => (openOn ? openOn(there.machine, there.chat, title) : ctx.onToast?.(off)) });
    if (!openOn) b.setAttribute("aria-disabled", "true");
    return b;
  }

  /** A card. @param {import("../lib/threads-pane.js").ThreadCard} f */
  function cardEl(f) {
    const a = f.ask;
    const pressable = !!a && a.answerable && !sent.has(`${f.id}/${a.id}`);
    const lead = makerNamed(f.maker) ? makerTile(h, f.maker) : h("span", { class: "now-tile t-lead", html: ICONS.messagesSquare });
    const head = h("div", { class: "thp-head" }, lead,
      h("div", { class: "thp-who" },
        h("div", { class: "thp-name", title: f.title }, f.title),
        f.of ? h("div", { class: "thp-line thp-of" }, h("span", { class: "thp-of-ic", html: ICONS.messagesSquare }), h("span", { class: "thp-of-words" }, f.of)) : null,
        f.sub ? h("div", { class: "thp-line" }, f.sub) : null,
        f.there
          ? h("div", { class: "thp-line thp-there", title: f.there.line }, h("span", { class: "thp-there-ic", html: ICONS.monitor }), h("span", { class: "thp-there-words" }, f.there.line))
          : null,
        f.branch
          ? h("div", { class: "thp-line thp-branch" }, h("span", { class: "thp-branch-ic", html: ICONS.gitBranch }), h("span", { class: "thp-branch-name" }, f.branch), f.merged ? h("span", { class: "thp-merged" }, " · merged") : null)
          : null),
      h("span", { class: `thp-state is-${f.there && ["away", "ended", "archived"].includes(f.there.state) ? "off" : f.state}` }, f.state === "works" ? h("span", { class: "thp-ring", "aria-hidden": "true" }) : null, f.stateWords));
    const there = f.there;
    const backWent = brought.get(f.id);
    const body = a
      ? askEl(f)
      : f.letter || f.letterNote
        ? h("div", { class: "thp-letter", "data-key": "letter" }, f.letter ? h("div", { class: "thp-letter-text" }, f.letter) : null, f.letterNote ? h("div", { class: "thp-note" }, f.letterNote) : null)
        : null;
    const acts = h("div", { class: "thp-acts" },
      ...(pressable && a
        ? [
            button({ size: "sm", variant: "default", label: ALLOW_ONCE, key: "allow", title: "Allow this once: the thread goes on", writes: true, onClick: () => answer(f.id, a.id, true) }),
            button({ size: "sm", variant: "outline", label: DENY, key: "deny", title: "Deny it: the thread is told no", writes: true, onClick: () => answer(f.id, a.id, false) }),
          ]
        : []),
      f.agentsWords
        ? h("span", { class: "thp-agents", "data-key": "agents", title: `Its agents at work: ${f.agentsWords}` }, ...f.agents.slice(0, 3).map((m) => makerMark(h, m, { small: true, run: true, tip: false })), h("span", { class: "thp-agents-n" }, f.agentsWords))
        : null,
      h("span", { class: "grow" }),
      there?.bring || bringing.has(f.id)
        ? button({ size: "sm", variant: "outline", label: bringing.has(f.id) ? "Bringing back…" : "Bring back", key: "bring", title: `Bring what it changed on ${there?.machine.name || "its machine"} onto its branch here now: never into this chat's folder`, disabled: bringing.has(f.id), writes: true, onClick: () => bring(f.id) })
        : null,
      f.archivable
        ? button({ size: "sm", variant: "outline", label: archiving.has(f.id) ? "Archiving…" : "Archive", key: "archive", title: there ? `Archive this thread: it is done, with nothing come onto its branch; its chat on ${there.machine.name} is archived too` : "Archive this thread: it is done, with nothing left to merge", disabled: archiving.has(f.id), writes: true, onClick: () => archive(f.id, f.title) })
        : null,
      there && ctx.watch ? button({ size: "sm", variant: "outline", label: "Watch", key: "watch", title: "Request a read-only view of this thread", onClick: () => ctx.watch?.(f.id, there) }) : null,
      there ? openOnEl(there, f.title) : null,
      button({ size: "sm", variant: "outline", label: "Open", key: "open", title: there ? "Open its stand-in here: its letters and what came of it" : "Open this thread's chat", onClick: () => ctx.open(f.id) }));
    return h("section", { class: `thp-card is-${f.state}${f.step > 1 ? " is-under" : ""}`, "data-key": `thread:${f.id}`, "aria-label": `${f.title}: ${f.stateWords}` },
      head, body, acts,
      backWent ? h("div", { class: backWent.ok ? "thp-brought" : "thp-said", role: "status", "data-key": "brought" }, backWent.words) : null,
      said.has(f.id) ? h("div", { class: "thp-said", role: "status" }, said.get(f.id)) : null);
  }

  /** The cards as the page knows the chat's threads now; the reads they want started. */
  function paint() {
    const leadId = String(chat?.chainId || "");
    for (const id of [...gone]) if (heldOut(id)) gone.delete(id);
    // What the last Bring back came to stands until a turn of that thread runs there again: what comes of that turn is
    // its card's own line (rt5's second read: both stood at once).
    for (const id of [...brought.keys()]) if (["works", "asks"].includes(String(nowOf(id)?.there?.state))) brought.delete(id);
    const at = leadId ? threadsUnder(leadId, readOf(), nowOf) : [];
    for (const p of new Set(at.map((t) => t.parent))) readCards(p);
    const known = ctx.known();
    const facts = at.map((t) => {
      const f = nowOf(t.id);
      // A thread on another machine's questions are answered there: none read here.
      if (f.state === "needs" && !f.there) readAsksOf(t.id, f.fact);
      else if (asked.delete(t.id)) for (const m of [sent, said]) for (const k of [...m.keys()]) if (k.startsWith(`${t.id}/`)) m.delete(k);
      const starter = cards.get(t.parent);
      const started = starter?.started.flatMap((r) => (Array.isArray(r?.threads) ? r.threads : [])).find((x) => String(x?.id) === t.id) || null;
      return threadCardFacts({
        at: t,
        now: f,
        lead: nowOf(t.parent),
        started,
        letter: lastLetterFrom(starter?.letters || [], t.id),
        asks: asked.get(t.id)?.asks || [],
        runner: runnerWords(f.on || started?.on || null, known),
      });
    });
    ctx.setBadge?.(facts.length);
    morphChildren(list, [...(facts.length ? facts.map(cardEl) : [h("div", { class: "pane-empty thp-empty", "data-key": "empty" }, NO_THREADS)]), ...awayEl()]);
  }

  paint();
  return {
    chat,
    root,
    /** @param {ThreadsCtx} next */
    update(next) {
      ctx = next;
      paint();
    },
    /**
     * The feed's word on these chats' cards: each one read, or being read — its first read too, which the server may
     * have answered from before the word —, is read again (`readCards`).
     * @param {readonly string[]} chains
     */
    heard(chains) {
      let any = false;
      for (const c of chains) if (cards.has(String(c)) || cardsReading.has(String(c))) { cardsStale.add(String(c)); any = true; }
      if (any) paint();
    },
  };
}
