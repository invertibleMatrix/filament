// @ts-check
// A chat shown inside a website (lib/visit.js): the ticket its page asks the site for and how long it holds, what the
// visitor is told once it is over, and what the site hears of the chat and may lay in its box.
import { api, whenVisitOver } from "../lib/api.js";
import { state, chatOf, saveDraft, flushDraft } from "../state.js";
import { createSiteTalk, whoWorks } from "../lib/site-talk.js";
import { GUEST, SITE_TAB, VISIT, withSent } from "../lib/visit.js";
import { SITE_PANE } from "../panes/host-pane.js";
import { routeFor } from "../lib/router.js";
import { leaving } from "../lib/leave-guard.js";

/** @param {import("../app.js").Page} page */
export function createSiteVisit(page) {
  const { heardDevice, offerSiteTab, shell, switchView, toast } = page;

  /** How long the website has to answer an ask for a ticket before the page says none came. */
  const TICKET_WAIT_MS = 10_000;
  /** A visit is made longer this long before it ends. */
  const VISIT_ENDS_MS = 5 * 60_000;
  const VISIT_OVER_WORDS = "This visit is over: open the chat from its website again";
  const VISIT_OTHER_WORDS = "Someone else came in by this browser: open the chat from its website again";
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let visitTimer;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let ticketTimer;
  /**
   * Asks the website for a ticket of a view: to open the whole of Filament (`full`), before the visit ends (`ending`), or
   * once it is over (`over`). @param {"chat" | "full"} view @param {"full" | "ending" | "over"} why
   */
  function wantTicket(view, why) {
    clearTimeout(ticketTimer);
    if (why === "full") ticketTimer = setTimeout(() => toast("The full view did not open: this website gave no ticket for it", "err"), page.siteTalk?.framed ? TICKET_WAIT_MS : 0);
    page.siteTalk?.tell("ticket-wanted", { view, why });
  }
  /**
   * The visit is over: the box is shut and says so, and the website is asked for another. Where another visitor came in by
   * this browser (`other`), it is told that alone: a ticket taken here would end theirs. @param {boolean} [other]
   */
  function visitOver(other = false) {
    if (page.visit?.until === 0) return;
    page.visit = { site: "", full: false, ...page.visit, until: 0 };
    clearTimeout(visitTimer);
    page.composer.setOver(other ? VISIT_OTHER_WORDS : VISIT_OVER_WORDS);
    if (other) page.siteTalk?.tell("replaced");
    else wantTicket(GUEST ? "chat" : "full", "over");
  }
  /**
   * The website's ticket, taken by the door (http/embed-door.js): the same visit goes on and is longer, or another begins
   * and the page opens as that one says, on the chat it shows. @param {string} ticket
   */
  async function takeTicket(ticket) {
    clearTimeout(ticketTimer);
    flushDraft();
    try {
      const r = await fetch("/embed/enter", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ticket, chat: chatOf(state.currentId)?.chainId || "" }) });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `Filament answered ${r.status}`);
      if (j.goesOn) return void heardDevice(await api("/state"));
      const to = withSent(j.to, new URLSearchParams(location.search));
      const same = new URL(to, location.href).search === location.search;
      location.replace(to);
      if (same) location.reload();
    } catch (e) {
      page.siteTalk?.tell("ticket-refused", { error: page.errText(e) });
      if (page.visit?.until) toast(`The website's ticket was not taken: ${page.errText(e)}`, "err");
    }
  }
  /** The visit's end as the page's own clock has it: the website asked for a ticket ahead of it, the box shut at it. @param {number} until */
  function visitUntil(until) {
    clearTimeout(visitTimer);
    const left = until - Date.now();
    visitTimer = setTimeout(() => {
      wantTicket(GUEST ? "chat" : "full", "ending");
      visitTimer = setTimeout(() => visitOver(), Math.min(left, VISIT_ENDS_MS));
    }, Math.max(0, left - VISIT_ENDS_MS));
  }
  /** What /api/state says of the visit, its talk with the website begun with the first. @param {any} st */
  function heardVisit(st) {
    const v = VISIT ? st.guest || st.visit : null;
    if (!v) return;
    const until = Number(v.until) || 0;
    if (until !== page.visit?.until) visitUntil(until);
    page.visit = { site: String(v.site || ""), until, full: v.full === true };
    page.composer.setOver("");
    if (GUEST) document.documentElement.classList.toggle("approves", v.approves === true);
    if (page.siteTalk) return;
    page.siteTalk = createSiteTalk({
      site: page.visit.site,
      hears: {
        ticket: (m) => void takeTicket(String(m.ticket || "")),
        view: (m) => { if (!GUEST && (m.view === "chat" || m.view === "full")) switchView(m.view); },
        open: (m) => void leaving(() => {
          if (typeof m.chat === "string" && m.chat) location.hash = routeFor("task", { id: m.chat });
          else if (m.chat === null) { page.newChat(); page.leaveScreen(); }
        }),
        // Kept by the website over a load where the browser keeps nothing for a framed page (Safari's).
        draft: (m) => {
          const chat = chatOf(state.currentId);
          if (typeof m.text !== "string" || !m.text || !chat || String(m.chat || "") !== String(chat.chainId || "") || page.composer.draft()) return;
          saveDraft(chat, m.text);
          page.composer.setDraft(m.text);
        },
        // Its tab put before the person, or closed: what a person's press of the tab's button does.
        tab: (m) => {
          if (!SITE_TAB || shell.view() !== "full") return;
          if (m.open === false) page.rail.close(SITE_PANE);
          else page.rail.openTab(SITE_PANE);
        },
        look: (m) => window.dispatchEvent(new CustomEvent("filamenthost", { detail: { look: m.look } })),
        focus: () => page.composer.focus(),
      },
    });
    siteReady();
  }
  /** Tells the website the page stands, once it does and the website is known; then each thing as it moves. */
  function siteReady() {
    if (!page.booted || !page.siteTalk) return;
    page.siteTalk.tell("ready", { visit: VISIT, view: shell.view(), chat: chatOf(state.currentId)?.chainId || null });
    page.sitePane?.again();
    sayToSite();
  }
  /** The chat shown, and whether its turn runs or waits for the person, told as either moves. */
  function sayToSite() {
    const chat = page.booted && page.siteTalk ? chatOf(state.currentId) : null;
    if (!chat || !page.siteTalk) return;
    offerSiteTab();
    const id = chat.chainId || null;
    const title = page.chatTitle(chat);
    page.siteTalk.says("chat", { chat: id, title: title === "untitled" ? "" : title });
    page.siteTalk.says("turn", { chat: id, running: !!chat.live && !chat.live.turn?.paused, asks: !page.decisions.el.classList.contains("is-empty") });
    const rows = id && page.subagentStore.chainId() === String(id) ? page.subagentStore.rows() : [];
    page.siteTalk.says("work", { chat: id, agents: whoWorks({ turn: chat.live?.turn, tag: page.metaTagOf(chat) || null, name: page.activeMetaCard(chat)?.name || "", rows }) });
  }
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let siteDraftTimer;
  /** The box's words, for the website to keep over a load: told once the typing rests. */
  function draftToSite() {
    if (!page.siteTalk?.framed) return;
    clearTimeout(siteDraftTimer);
    siteDraftTimer = setTimeout(() => page.siteTalk?.says("draft", { chat: chatOf(state.currentId)?.chainId || null, text: page.composer.draft() }), 400);
  }
  whenVisitOver((other) => visitOver(other));

  return { wantTicket, sayToSite, draftToSite, heardVisit, siteReady };
}
