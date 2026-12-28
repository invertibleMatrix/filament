// @ts-check
// One turn's DOM: the user row (bubble, reference chips, the clamp, the steer status line, the
// hover actions), the assistant group's fold header with its live duration, the work body, the final text, and the
// footer (hover actions, the time label, the honest numbers). The timeline owns when these are built and laid out.
import { h, setHtml } from "../../lib/dom.js";
import { wentOnWords } from "../lib/fallback-words.js";
import { mdChat } from "../lib/md-stream.js";
import { ICONS } from "../lib/icons.js";
import { menu } from "../lib/ui.js";
import { foldWords, messageTimeLabel, turnPhaseWords, skipWaitWords, liveWords, GUIDE_SUB_WORDS, BRIEF_WORDS, BRIEF_TIP, outsideGitWords, reviewedWords } from "../lib/labels.js";
import { detailRows, footSaid, treeSaid } from "../lib/turn-foot.js";
import { afterSaid, capsuleOf, flowOffered, lineFolds, messageMarks, planLeft, planOffered, sentOf, tallyOf, tallySaid, unusedWords } from "../lib/turn-words.js";
import { PLAN_DEPTH_CHOICES } from "../lib/plan-ask.js";
import { cardEl } from "./cards.js";
import { engineTag } from "./past-teams.js";
import { pictureThumb } from "../lib/picture-view.js";
import { chatLinkEl, chatThereEl, openTaggedChat } from "../lib/chat-open.js";
import { messageChips, namedChip } from "../lib/message-chips.js";
import { followWhileDrawn } from "../lib/follow-drawn.js";
import { whenShown } from "../lib/when-shown.js";
import { WATCH_PRESS } from "./watch-line.js";
import { agoWords } from "../lib/your-space.js";
import { exactWords } from "../lib/thread-letters.js";
import { GUEST, VISIT } from "../lib/visit.js";
import { madeChip } from "./made-chip.js";

/** The working-timer idiom: mutate textContent on one shared interval, never re-render the row — each element its
 * words for the time since its start. Guarded so the module stays importable where the page does not run — the
 * DOM-free tests import commandAnswer from here. @type {Map<HTMLElement, (ms: number) => string>} */
const timers = new Map();
if (typeof window !== "undefined") {
  window.setInterval(() => {
    const now = Date.now();
    for (const [el, say] of timers) {
      if (!el.isConnected) { timers.delete(el); continue; }
      const t0 = Number(el.dataset.t0 || 0);
      if (t0) el.textContent = say(now - t0);
    }
  }, 1000);
}

/**
 * Words that move with the clock: `say` of the time since `t0`, said again each second while `el` is on the page.
 * @param {HTMLElement} el @param {number} t0 @param {(ms: number) => string} say @returns {HTMLElement}
 */
export function ticking(el, t0, say) {
  el.dataset.t0 = String(t0);
  el.textContent = say(Date.now() - t0);
  timers.set(el, say);
  return el;
}

/**
 * When something went, as a card's head says it ("12 min ago"; lib/your-space.js `agoWords`), said again as the clock
 * moves while it is on the page, the moment exactly in its hover. @param {number} at @param {string} cls
 */
export const agoEl = (at, cls) => ticking(h("span", { class: cls, title: exactWords(at) }), at, (ms) => agoWords(at, at + ms));

/**
 * The agents and teams a turn's message named with an `@` for the main agent to use (HarnessV4_OneAgent_Plan OA2), by
 * the word typed, lowered. @param {any} turn @returns {Map<string, { name: string, team: boolean }>}
 */
const namedOf = (turn) =>
  new Map((Array.isArray(turn?.use) ? turn.use : []).map((/** @type {any} */ n) => [String(n?.tag || n?.key || "").toLowerCase(), { name: String(n?.name || ""), team: !n?.tag }]));

/**
 * A live turn's head named whom its message named for the main agent to use (the timeline's `drawDelivered`): the
 * bubble's chips for those words become theirs, in place, the rest of the bubble as it is.
 * @param {any} root  the user row @param {any} turn
 */
export function markNamed(root, turn) {
  const named = namedOf(turn);
  if (!named.size) return;
  for (const chip of [...(root?.querySelectorAll?.(".u-bubble .ref-chip") || [])]) {
    const ref = String(chip.getAttribute?.("data-ref") || "");
    const who = ref.startsWith("@") && !chip.classList?.contains("is-named") ? named.get(ref.slice(1).toLowerCase()) : undefined;
    if (who) chip.replaceWith(namedChip(ref.slice(1), who));
  }
}

/** A mark under a message (lib/turn-words.js `messageMarks`). @param {import("../lib/turn-words.js").MessageMark} m */
export const markEl = (m) => h("span", { class: m.key === "from" ? "u-from" : `u-from u-${m.key}`, title: m.title }, m.words);

/**
 * A /plan's card under its reply (the owner's of 11-05): what the plan left (lib/turn-words.js `planLeft`), with View the
 * plan. On the chat's newest turn (`acts`, the owner's plan mode of 11-06), Approve — the go that lets the plan start —
 * and Amend, which puts /plan in the box for what to change.
 * @param {{ planReady?: { tasks?: number, steps?: number, goal?: string } | null, status?: string, stopped?: unknown }} turn
 * @param {() => void} onOpen @param {{ onApprove: () => void, onAmend: () => void } | null} [acts]
 */
export function planReadyEl(turn, onOpen, acts = null) {
  const left = planLeft(turn);
  if (!left) return null;
  return h("div", { class: "turn-offer turn-plan-ready" },
    h("button", { class: "zc-btn zc-btn-v-outline zc-btn-s-sm", type: "button", title: "Opens the Plan tab: the plan's tasks, what each needs and writes, and its summary kept behind the graph", onclick: () => onOpen() },
      h("span", { class: "zc-btn-ic", html: ICONS.listTodo }), "View the plan"),
    acts ? h("button", { class: "zc-btn zc-btn-v-default zc-btn-s-sm", type: "button", "data-writes": "", title: "Your agent goes on with the plan as it stands: its sub-agents' tasks start as their needs are done", onclick: () => acts.onApprove() }, "Approve") : null,
    acts ? h("button", { class: "zc-btn zc-btn-v-ghost zc-btn-s-sm", type: "button", "data-writes": "", title: "Puts /plan in the message box: say what to change, and your agent plans again — still changing nothing", onclick: () => acts.onAmend() }, "Amend") : null,
    h("span", { class: "turn-offer-why" }, left));
}

/**
 * A plan offered under the reply (lib/turn-words.js `planOffered`). The depth — Light, Standard or Deep, the agent's
 * suggestion chosen; Plan sends /plan with the words of the message and the depth, Just do it a plain go. Parallelize
 * tasks is no switch of the card's: Settings › Experimental's holds for every chat (the owner's of 11-08).
 * @param {{ planOffer?: { depth?: string, side?: boolean } | null, status?: string, stopped?: unknown, userText?: string, cutOff?: boolean }} turn
 * @param {boolean} stands
 * @param {{ onPlan: (o: { words: string, depth: string }) => void, onJustDo: () => void }} on
 * @param {{ depth?: string }} [kept]  the depth the person chose, kept on the turn: the offer drawn again says it
 */
export function planOfferEl(turn, stands, on, kept = {}) {
  const offered = planOffered(turn, stands, kept.depth);
  if (!offered) return null;
  const { words } = offered;
  let { depth } = offered;
  /** @type {any[]} */
  const chips = [];
  const what = h("span", { class: "turn-offer-why tpo-what", "data-writes": "" }, "");
  const paint = () => {
    for (const c of chips) {
      const on = c.key === depth;
      c.el.classList.toggle("is-on", on);
      c.el.setAttribute("aria-checked", on ? "true" : "false");
    }
    what.textContent = PLAN_DEPTH_CHOICES.find((d) => d.key === depth)?.what || "";
  };
  for (const d of PLAN_DEPTH_CHOICES) {
    const el = h("button", { class: "tpo-depth", type: "button", role: "radio", "aria-checked": "false", title: d.what, onclick: () => { depth = kept.depth = d.key; paint(); } }, d.label);
    chips.push({ key: d.key, el });
  }
  paint();
  // Its chips are painted by its own clicks: drawn again, another offer takes its place whole, from the depth kept. The
  // depth and the two presses send the chat's next message: a view-only device's page has the offer's words alone.
  return h("div", { class: "turn-offer turn-plan-offer", "data-self": "" },
    h("div", { class: "tpo-head" },
      h("span", { class: "zc-btn-ic", html: ICONS.listTodo }),
      h("span", { class: "tpo-title" }, "Your agent offers to plan this first")),
    h("span", { class: "turn-offer-why" }, "It changes nothing while it plans, and the plan waits for your Approve."),
    h("div", { class: "tpo-row", "data-writes": "" },
      h("div", { class: "tpo-depths", role: "radiogroup", "aria-label": "How deep" }, ...chips.map((c) => c.el))),
    what,
    h("div", { class: "tpo-row", "data-writes": "" },
      h("button", { class: "zc-btn zc-btn-v-default zc-btn-s-sm", type: "button", title: "Sends /plan with your words: your agent plans read-only, and the plan waits for your Approve", onclick: () => on.onPlan({ words, depth }) }, "Plan"),
      h("button", { class: "zc-btn zc-btn-v-ghost zc-btn-s-sm", type: "button", title: "Your agent goes on with the work, no plan first", onclick: () => on.onJustDo() }, "Just do it")));
}

/** A turn's line on whom its message or its notes named with an `@` and its main agent did not use (lib/turn-words.js `unusedWords`). @param {any} turn */
export function unusedEl(turn) {
  const words = unusedWords(turn);
  return words ? h("p", { class: "shim-note turn-unused", title: "Named with @ for your agent to use: it did not launch or send it in this turn" }, h("span", { class: "shim-mark" }, "Filament"), words) : null;
}

/** Run as a flow, under a reply whose main agent offered it (lib/turn-words.js `flowOffered`). @param {any} turn @param {(words: string) => void} onPress */
export function flowOfferEl(turn, onPress) {
  const words = flowOffered(turn);
  if (!words) return null;
  return h("div", { class: "turn-offer" },
    h("button", { class: "zc-btn zc-btn-v-outline zc-btn-s-sm", type: "button", "data-writes": "", title: `Sends /workflow with your words: your agent drafts a workflow of your agents over the message box, and nothing runs until you press Start`, onclick: () => onPress(words) },
      h("span", { class: "zc-btn-ic", html: ICONS.waypoints }), "Run as a workflow"),
    h("span", { class: "turn-offer-why" }, "Your agent offers to draw your message as a workflow"));
}

/**
 * The user row: the pictures you sent above your words, any other file named on a chip (lib/turn-words.js `sentOf`).
 * @param {any} turn
 * @param {{ onCopy: (e: MouseEvent) => void }} cb
 */
export function userRow(turn, cb) {
  const { pics, files, text, bubble: says } = sentOf(turn);
  const bubble = h("div", { class: "u-bubble" }, ...messageChips(text, namedOf(turn)));
  // Long bodies clamp at 12 lines; the chevron expands them. Measured, not guessed — wrapping decides.
  const clamp = h("button", {
    class: "u-clamp hidden", type: "button", title: "show the whole message", "aria-label": "expand message",
    html: ICONS.chevronDown,
    onclick: (e) => { e.stopPropagation(); bubble.classList.toggle("open"); },
  });
  const steerState = turn.steerState
    ? h("div", { class: `u-status ${turn.steerState}` }, turn.steerState === "steered" ? "Conversation steered" : "Waiting for the run's next step…")
    : null;
  return h("div", { class: "u" },
    pics.length
      ? h("div", { class: "u-shots" },
          h("div", { class: pics.length > 1 ? "tool-shots many" : "tool-shots" },
            ...pics.map((p) => pictureThumb(p.src, p.alt, (img) => img.classList.add("gone")))))
      : null,
    files.length
      ? h("div", { class: "u-atts" }, ...files.map((name) => h("span", { class: "att" }, name)))
      : null,
    // A history turn (an earlier turn of a continued session) shows its message like any other; only a turn running
    // elsewhere, which has no message of its own here, skips the bubble — and pictures sent alone, which need none.
    (turn.past && !turn.history) || !says ? null : h("div", { class: "u-bubble-wrap" }, bubble, clamp),
    steerState,
    // A team beside's lead's first message: the main chat's record it read, folded (team_v2_plan §5.3).
    turn.recordText ? h("details", { class: "sync-read u-record" }, h("summary", {}, "What the lead read: the main chat's record"), h("div", { class: "sync-text" }, turn.recordText)) : null,
    // A flow's team box: what the flow handed its lead — the person's words and every result before it (HarnessV4_Flow_Plan F5).
    turn.handoffText ? h("details", { class: "sync-read u-record" }, h("summary", {}, "What the workflow handed it: your words and every result before it"), h("div", { class: "sync-text" }, turn.handoffText)) : null,
    // The actions come first so the window's name keeps the bubble's right edge while they are hidden.
    h("div", { class: "u-meta" },
      h("div", { class: "u-actions" },
        h("button", { class: "u-act", type: "button", title: "Copy", "aria-label": "Copy", html: ICONS.copy, onclick: cb.onCopy })),
      ...messageMarks(turn).map(markEl)));
}

/** The classes of a capsule's turn by its kind (lib/turn-words.js `Capsule`). */
const CAPSULE_KINDS = Object.freeze({ sync: "is-sync", beside: "is-sync is-beside", watched: "is-sync is-watched", guided: "is-sync is-guided" });

/**
 * What began a turn that no message of the person's did, in the message's place (lib/turn-words.js `capsuleOf`): a
 * capsule on the hairline — no Copy, no Edit: the words are Filament's — with what the agent was told a line each, a
 * watcher's words on their card, and the message whole under its label, folded. Null for a turn a message began.
 * @param {any} turn
 */
export function capsuleRow(turn) {
  const c = capsuleOf(turn);
  if (!c) return null;
  // One run of words, the links among them: the capsule lays its glyph and its words out side by side.
  const words = typeof c.words === "string" ? c.words : h("span", { class: "boundary-words" }, ...c.words.map((p) => (typeof p === "string" ? p : chatLinkEl(p.name, p.chain, { title: `Open ${p.name}` }))));
  return h("div", { class: c.kind ? `own-turn ${CAPSULE_KINDS[c.kind]}` : "own-turn" },
    h("div", { class: c.kind ? "boundary-row is-own is-sync" : "boundary-row is-own", title: c.title },
      h("span", { class: "boundary-label" }, h("span", { class: "boundary-ic", html: ICONS[/** @type {keyof typeof ICONS} */ (c.icon)] }), words)),
    c.lines?.length ? h("div", { class: "own-tasks" }, ...c.lines.map((l, i) => ownLine(turn, i, l))) : null,
    c.guide ? guidanceCard(c.guide) : null,
    c.read ? h("details", { class: "sync-read" }, h("summary", {}, c.read.label), h("div", { class: "sync-text" }, c.read.text)) : null);
}

/** A watcher's guidance on its card (`guideCard`). @param {import("../lib/turn-words.js").Guidance} g */
const guidanceCard = ({ of, ...g }) =>
  guideCard({ ...g, find: (list) => (of && list.find((w) => w.id === of.id && w.project === of.project && w.state === "on")) || null, known: of });

/**
 * The line where a chat went on with another row of its Fallback order by itself: which, who ran out and how the chat
 * was handed over.
 * @param {any} turn @param {any} names  fallback-words.js `rowNames`
 */
export function wentOnRow(turn, names) {
  return h("div", { class: "went-on", role: "note" },
    h("span", { class: "went-on-ic", "aria-hidden": "true", html: ICONS.cornerUpRight }),
    h("span", { class: "went-on-words" }, wentOnWords(turn.fallbackMove, names, messageTimeLabel(turn.startedAt))));
}

/**
 * One line of the list under a turn's capsule — a thing the agent was told, or a background task's end — its glyph in
 * its tone. A long one (lib/turn-words.js `lineFolds`) stands folded to one row, its words cut with an ellipsis and a
 * chevron at its right. Pressed, or Enter or Space on it, it opens
 * whole, its line breaks kept, and folds again; a press that ends a selection of its words is not one, so a path being
 * copied stays. The turn keeps the lines that stand open by their place (`linesOpen`): drawn again, they are drawn open.
 * @param {{ linesOpen?: Set<number> }} turn @param {number} i  the line's place in the list
 * @param {import("../lib/turn-words.js").CapsuleLine} l
 */
function ownLine(turn, i, l) {
  const cls = `own-task${l.tone ? ` tone-${l.tone}` : ""}`;
  const ic = h("span", { class: "own-task-ic", "aria-hidden": "true" }, l.glyph);
  const words = h("span", { class: "own-task-words" }, l.words);
  if (!lineFolds(l)) return h("div", { class: cls, title: l.title || undefined }, ic, words);
  const open = turn.linesOpen?.has(i) === true;
  const flip = () => {
    const on = row.classList.toggle("open");
    row.setAttribute("aria-expanded", String(on));
    const kept = (turn.linesOpen ||= new Set());
    if (on) kept.add(i);
    else kept.delete(i);
  };
  const row = h("div", {
    class: `${cls} is-fold${open ? " open" : ""}`, role: "button", tabindex: "0", "aria-expanded": String(open), title: l.title || undefined,
    onclick: () => { if (!String(globalThis.getSelection?.() || "")) flip(); },
    onkeydown: (/** @type {KeyboardEvent} */ e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      flip();
    },
  }, ic, words, h("span", { class: "own-task-chev", "aria-hidden": "true", html: ICONS.chevronRight }));
  return row;
}

/**
 * A watcher of the chat shown, as much of it as a guidance card reads (core/routines.js `chatWatchers`).
 * @typedef {{ id: string, project: string, title: string, state: string, paused: boolean, role: string, chat?: string }} GuideWatcher
 */
/**
 * What a guidance card's presses need of the page, which app.js sets: the watchers of the chat shown as Filament says
 * them now (`watchers`; null before its list is read), each change of that list (`watch`, which returns its stop), and
 * the press the line over the box makes (`press`: Pause and Resume, the watcher's own write). Unset, a card is its
 * words.
 * @type {{ watchers: (() => GuideWatcher[] | null) | null, watch: ((fn: () => void) => () => void) | null,
 *   press: ((line: { press: "pause" | "resume", of: { id: string, project: string } }) => void) | null }}
 */
export const guideHands = { watchers: null, watch: null, press: null };

/**
 * A watcher's guidance on a card (the plan of 11-11, its w8), where it lands — under its turn's capsule, or among a
 * running turn's work as a note: the watcher's title and, quietly, whose it is and how its words weigh; the
 * reviewer's words read as a reply's, a dozen lines' height with Show all where they are more; and at its right Open its
 * chat — the chat whose agent wrote them — and Pause, the write its row's switch on the Watchers page makes: paused,
 * the card says so and offers Resume. Its watcher is read from the chat's list as it stands (`guideHands`), so the
 * card follows a pause made anywhere, its buttons the elements they were; where the list holds no such watcher —
 * removed, or the guidance is known by its words alone — there is nothing of it to press.
 * @param {{ title: string, text: string, chat?: string, state?: { text: string, tip: string } | null,
 *   find: (list: GuideWatcher[]) => GuideWatcher | null, known?: { id: string, project: string, paused: boolean } | null }} o
 *   `chat`: the chat that wrote it, where the guidance says; else its watcher's own (`GuideWatcher.chat`);
 *   `state`: a note's, where it stands in its turn; `find`: its watcher among the chat's; `known`: its watcher as
 *   the guidance itself says it, for a page that holds no list
 */
export function guideCard({ title, text, chat = "", state = null, find, known = null }) {
  // An agent wrote them, lists and code among them: they read as a reply's do, as a thread's brief does (`briefRow`).
  const words = h("div", { class: "guide-text a-md" });
  setHtml(words, mdChat(text || "", null).out);
  const more = h("button", { class: "guide-more hidden", type: "button", "aria-expanded": "false" }, "Show all");
  more.addEventListener("click", () => {
    const open = words.classList.toggle("open");
    more.textContent = open ? "Show less" : "Show all";
    more.setAttribute("aria-expanded", String(open));
  });
  // Show all only where its dozen lines hold less than it has: measured once it is laid out, near the screen.
  whenShown(words, () => { if (words.scrollHeight > words.clientHeight + 2) more.classList.remove("hidden"); });
  const paused = h("span", { class: "guide-paused hidden" }, "Paused");
  const open = h("button", { class: "ghost sm guide-open", type: "button", title: "The chat whose agent wrote this" }, "Open its chat");
  const pause = h("button", { class: "ghost sm guide-pause", type: "button", "data-writes": "" });
  const card = h("div", { class: "guide-card" },
    h("div", { class: "guide-head" },
      h("div", { class: "guide-who" }, h("span", { class: "guide-title" }, title), h("span", { class: "guide-sub" }, GUIDE_SUB_WORDS)),
      h("div", { class: "guide-acts" }, state ? h("span", { class: "guide-state", title: state.tip }, state.text) : null, paused, open, pause)),
    words, more);
  /** Its watcher now: among the chat's as the page holds them, else as the guidance says it. @returns {(GuideWatcher | { id: string, project: string, paused: boolean, chat?: string }) | null} */
  const watcher = () => {
    const list = guideHands.watchers?.() ?? null;
    return list ? find(list) : known;
  };
  /** The chat its Open opens. */
  const chatOf = () => chat || watcher()?.chat || "";
  open.addEventListener("click", () => { if (chatOf()) void openTaggedChat(chatOf(), open); });
  pause.addEventListener("click", () => {
    const w = watcher();
    if (w) guideHands.press?.({ press: w.paused ? "resume" : "pause", of: { id: w.id, project: w.project } });
  });
  const paint = () => {
    const w = guideHands.press ? watcher() : null;
    const says = WATCH_PRESS[w?.paused ? "resume" : "pause"];
    pause.textContent = says.label;
    pause.setAttribute("title", says.title);
    pause.classList.toggle("hidden", !w);
    paused.classList.toggle("hidden", !w?.paused);
    card.classList.toggle("is-paused", !!w?.paused);
    open.classList.toggle("hidden", !chatOf());
  };
  paint();
  if (guideHands.watch) followWhileDrawn(card, guideHands.watch, paint);
  return card;
}

/**
 * A thread's first message, its brief (core/threads.js), in the message's place: the words its starter's agent wrote for
 * this chat, as a card of their own across the column, under who wrote them and the way to that chat — never drawn as
 * the person's: Copy, no Rewind. Its words read as a reply's do (an agent writes them, lists and code among them), and
 * a long one clamps as a long message does, its chevron opening it. At the head's end, when it came ("22 min ago", the
 * owner's design of 11-30, screen 7), said again as the clock moves. `foot`: the thread's facts under it (header.js
 * `briefFoot`: how it asks, its branch, its letters), one element the header keeps current, which the newest drawing of
 * the row wears.
 * A brief from a chat on another machine names it with that machine, and opens it there (lib/chat-open.js `chatThereEl`).
 * @param {{ brief?: { from: string | null, title: string, text: string, machine?: import("../lib/labels.js").ThereMachine }, startedAt?: number | null }} turn
 * @param {{ onCopy: (e: MouseEvent) => void, foot?: HTMLElement | null }} cb
 */
export function briefRow(turn, cb) {
  const b = turn?.brief || { from: null, title: "", text: "" };
  const named = b.title || "another chat";
  const at = Number(turn?.startedAt) || 0;
  const text = h("div", { class: "brief-text a-md" });
  setHtml(text, mdChat(b.text || "", null).out);
  const clamp = h("button", {
    class: "u-clamp hidden", type: "button", title: "show the whole brief", "aria-label": "expand the brief",
    html: ICONS.chevronDown,
    onclick: (/** @type {MouseEvent} */ e) => { e.stopPropagation(); text.classList.toggle("open"); },
  });
  return h("div", { class: "u is-brief" },
    h("div", { class: "brief-card", title: BRIEF_TIP },
      h("div", { class: "brief-head" },
        h("span", { class: "brief-ic", html: ICONS.messagesSquare }),
        h("span", { class: "brief-who" }, BRIEF_WORDS),
        b.from && b.machine ? chatThereEl(named, b.from, b.machine) : b.from ? chatLinkEl(named, b.from) : h("span", { class: "brief-named" }, named),
        b.from && b.machine ? h("span", { class: "brief-on" }, `on ${b.machine.name}`) : null,
        at ? agoEl(at, "brief-time") : null),
      h("div", { class: "brief-wrap" }, text, clamp),
      cb.foot || null),
    h("div", { class: "u-meta" },
      h("div", { class: "u-actions" },
        h("button", { class: "u-act", type: "button", title: "Copy the brief", "aria-label": "Copy the brief", html: ICONS.copy, onclick: cb.onCopy }))));
}

/**
 * A turn's files written outside any repository, at its files card's foot (HarnessV4_Four_Plan FO-D27): counted, with
 * the way to Outputs, where they are listed. `alone`: the turn wrote nowhere else — the card's head counts them, the
 * line is the way alone.
 * @param {number} n @param {boolean} alone @param {(() => void) | undefined} onOpen  Outputs opened
 */
export function outsideLine(n, alone, onOpen) {
  return h("div", { class: "file-outside" },
    alone ? null : h("span", {}, outsideGitWords(n, false)),
    onOpen
      ? h("button", { class: "file-outputs", type: "button", onclick: (/** @type {MouseEvent} */ e) => { e.preventDefault(); e.stopPropagation(); onOpen(); } }, "Show in Outputs")
      : h("span", {}, "listed in Outputs"));
}

/**
 * The fold header (The work so far → Worked for … / Stopped after … → Worked; `foldWords`). Open while running; the timeline
 * auto-collapses it 300ms after the run ends unless the developer opened it by hand. While the turn runs, what the
 * loop is doing rides beside the timer ("· running 3 tool calls", from its turn-state events — `setState`). While the
 * turn waits on what it can be sent without — the summary Filament writes before its request, memory's recall or its
 * capture (`setSkip`, by the turn's phase) — `onSkip` is a button beside them: Send without it (the filament-agent
 * plan's D6), its tooltip saying what it lets go (`skipWaitWords`).
 * @param {any} turn @param {{ onSkip?: (() => void) | null }} [o]
 * @returns {{ el: HTMLElement, body: HTMLElement, setState: (words: string) => void, setSkip: (phase: any) => void, recount: () => void, part: (p: { words: string, tally: { legs: number, calls: number } | null, stopped?: boolean } | null) => void }}
 */
export function workFold(turn, { onSkip = null } = {}) {
  const live = turn.status === "streaming" || turn.status === "paused";
  const started = turn.startedAt || Date.now();
  turn.startedAt = started;
  const stateEl = h("span", { class: "work-state muted" });
  // What the turn does now shimmers, as a running call's verb does (AC1-6).
  /** @param {string} words */
  const setState = (words) => {
    stateEl.textContent = live && words ? ` · ${words}` : "";
    stateEl.classList.toggle("gradient", live && !!words);
  };
  // Inside the header: its click must not open or close the fold.
  const skipBtn = live && onSkip
    ? /** @type {HTMLButtonElement} */ (h("button", {
        class: "work-skip hidden", type: "button", "data-writes": "",
        title: skipWaitWords(turn.phase),
        onclick: (/** @type {MouseEvent} */ e) => {
          e.preventDefault();
          e.stopPropagation();
          /** @type {HTMLButtonElement} */ (e.currentTarget).disabled = true;
          onSkip();
        },
      }, "Send without it"))
    : null;
  /** @param {any} phase  the turn's phase: shown while it can be sent without (`skippable`) */
  const setSkip = (phase) => {
    if (!skipBtn) return;
    const on = !!phase?.skippable;
    skipBtn.classList.toggle("hidden", !on);
    if (on) skipBtn.title = skipWaitWords(phase);
    else skipBtn.disabled = false;
  };
  // A fold redrawn while the turn compacts before its request (decision 1 of the codebase pass) keeps saying so; one
  // redrawn mid-run says what the run does now.
  setState(turnPhaseWords(turn.phase) || (turn.aligned ? liveWords(turn.aligned) : ""));
  setSkip(turn.phase);
  /** @type {HTMLElement} */
  let label;
  let labelTitle = "";
  // While it runs, the live line under the turn says "Working" and keeps its clock, alone (the Designer's review of
  // 10-24: four "Working"s, their clocks a second apart); the header names the work.
  /** The whole turn's words, settled: what the fold says again once its work is no longer split. */
  let whole = "";
  if (live) {
    label = h("span", { class: "timer" }, "The work so far");
  } else {
    const w = foldWords(turn);
    whole = w.text;
    label = h("span", { class: "work-words" }, whole);
    labelTitle = w.title;
  }
  const body = h("div", { class: "work-body" });
  // The work counted as the session truth counts it: tool legs (rounds of the tool loop) and tool calls — an archived
  // turn's from the archive, a turn that just ran here from its run's events. An archived turn the archive never
  // counted is counted once its work is read (`recount`). A fold that holds one part of the work counts that part.
  const counts = h("span", { class: "work-counts muted" });
  /** @type {{ words: string, tally: { legs: number, calls: number } | null, stopped?: boolean } | null} */
  let held = null;
  const recount = () => {
    const tally = held ? held.tally : turn.history ? (typeof turn.toolLegs === "number" ? { legs: turn.toolLegs, calls: Number(turn.toolCalls) || 0 } : null)
      : !live && turn.aligned ? tallyOf(turn.aligned) : null;
    const said = tallySaid(tally);
    counts.textContent = said.words ? ` · ${said.words}` : "";
    counts.title = said.title;
  };
  recount();
  // The counts ride inside the label so one ordinary space separates them, not the row's gap.
  const labelEl = h("span", { class: "work-label", ...(labelTitle ? { title: labelTitle } : {}) }, label, live ? stateEl : null, counts);
  const summary = h("summary", {},
    labelEl,
    skipBtn,
    h("span", { class: "work-chev", html: ICONS.chevronRight }));
  summary.addEventListener("click", (e) => {
    // A bare header (a stopped turn that did no work, LD-D7) has nothing to open.
    if (det.classList.contains("bare")) return e.preventDefault();
    // Held the way the developer leaves it, open or closed: the click comes before the fold toggles.
    turn.foldHeld = true;
    turn.foldOpen = !det.open;
  });
  const det = h("details", { class: `work-fold${live ? " is-live" : ""}` }, summary, body);
  // Drawn again, a turn that just ended keeps its fold open until the chat's next turn starts (foldLeftOpen).
  if (turn.foldOpen ?? (live || turn.foldHeld || turn.foldLeftOpen)) det.open = true;
  /**
   * The settled fold holds the turn's work up to where it was split — a reply the agent ended on, or its own compaction
   * (timeline placeParts): it says that part, its time and its calls — who stopped the turn only where the stop ended
   * this part (`stopped`); null, the whole turn again.
   * @param {{ words: string, tally: { legs: number, calls: number } | null, stopped?: boolean } | null} p
   */
  const part = (p) => {
    // Every layout asks: a fold that says the same is left as it stands.
    if (live || (!p && !held) || (p && held && p.words === held.words && p.stopped === held.stopped && JSON.stringify(p.tally) === JSON.stringify(held.tally))) return;
    held = p;
    label.textContent = p ? p.words : whole;
    if (labelTitle) labelEl.title = !p || p.stopped ? labelTitle : "";
    recount();
  };
  return { el: det, body, setState, setSkip, recount, part };
}

/**
 * The work a settled turn did after its coding agent compacted its own context, folded under the line that says so (the
 * owner's words of 10-18: "it should sit where it happened"), or after a reply or a message that splits its work: it
 * says the part it holds (`says`, lib/turn-words.js `foldsSaid`). Open as the turn's fold is when it is made, and closed
 * with it. A click on its header holds the turn's folds as the developer leaves them, as one on the turn's does.
 * Its segments go in `a`.
 * @param {any} turn @param {boolean} open
 * @returns {{ el: HTMLDetailsElement, a: HTMLElement, says: (p: import("../lib/turn-words.js").FoldPart) => void }}
 */
export function afterFold(turn, open) {
  const counts = h("span", { class: "work-counts muted" });
  const words = h("span", { class: "work-words" }, "The work after it");
  const summary = h("summary", {},
    h("span", { class: "work-label" }, words, counts),
    h("span", { class: "work-chev", html: ICONS.chevronRight }));
  summary.addEventListener("click", () => {
    turn.foldHeld = true;
  });
  const a = h("div", { class: "a" });
  const det = /** @type {HTMLDetailsElement} */ (h("details", { class: "work-fold is-after" }, summary, h("div", { class: "work-body" }, a)));
  if (open) det.open = true;
  return {
    el: det,
    a,
    says: (p) => {
      const said = afterSaid(p);
      words.textContent = said.words;
      counts.textContent = said.counts ? ` · ${said.counts}` : "";
      counts.title = said.title;
    },
  };
}

/** What changed while commands ran, under a card of files (lib/turn-foot.js `uncertainSaid`). @param {ReturnType<typeof import("../lib/turn-foot.js").uncertainSaid>} u @param {string} [cls] */
export const uncertainFiles = (u, cls = "tree-note muted") =>
  h("div", { class: cls }, h("div", { class: "uncertain-label" }, u.words), ...u.names.map((path) => h("div", { class: "tree-path", title: path }, path)), u.more ? h("div", {}, u.more) : null);

/**
 * What this turn changed, as a card: one collapsed line that opens into the file rows (lib/turn-foot.js `treeSaid`), the
 * files written outside any repository counted at its foot, with the way to Outputs. Null when nothing was written.
 * @param {any} turn @param {{ onOutputs?: () => void }} [o]  `onOutputs`: Outputs opened
 */
export function treeCard(turn, { onOutputs } = {}) {
  const t = treeSaid(turn, { visit: !!VISIT });
  if (!t) return null;
  const rows = t.rows.map((f) => h("div", { class: "tree-file" },
    h("span", { class: `tree-status st-${f.status}`, title: f.status, "aria-label": f.label }, f.letter),
    h("span", { class: "tree-path", title: f.title }, f.path),
    f.place ? h("span", { class: "tree-place muted" }, f.place) : null,
    f.also ? h("span", { class: "tree-also muted", title: "someone else changed this file too while the turn ran: its diff holds both" }, f.also) : null,
    f.via ? h("span", { class: "tree-via muted", title: "Filament inferred this change from snapshots because only this chat works in this folder. Check for your own edits too." }, f.via) : null,
    h("span", { class: "tree-counts" }, f.binary ? h("span", { class: "muted" }, "binary") : [h("span", { class: "tree-add" }, f.added), h("span", { class: "tree-del" }, f.removed)])));
  return h("details", { class: "tree-card" },
    h("summary", {
      title: "the files this turn's agents wrote and edited, each net over the turn — the per-call cards inside the work fold count tool calls only",
    },
      h("span", { class: "tree-sum" }, t.head, ...(t.count ? [h("span", { class: "tree-add" }, ` ${t.added}`), h("span", { class: "tree-del" }, ` ${t.removed}`)] : [])),
      h("span", { class: "work-chev", html: ICONS.chevronRight })),
    h("div", { class: "tree-files" }, ...rows, t.more ? h("div", { class: "tree-more muted" }, t.more) : null, t.outside ? outsideLine(t.outside, !t.count, onOutputs) : null),
    t.during ? uncertainFiles(t.during) : null,
    t.note ? h("div", { class: "tree-note muted" }, t.note) : null);
}

/**
 * How a turn's work folds stand, for its footer's Collapse: `shown` where the turn has work in a fold, `open` while any
 * of its folds is.
 * @typedef {{ shown: boolean, open: boolean }} FoldLook
 */

/**
 * The footer's Collapse said as the turn's folds stand (the owner's of 12-07: "add a button to collapse the turn,
 * currently to collapse the turn we need to go to the top and press Worked for x time line"): Collapse while any fold of
 * its work is open, Expand once every one is closed, hidden where the turn has no work to fold.
 * @param {any} b  the button @param {FoldLook} look
 */
export function foldActLook(b, look) {
  b.classList.toggle("hidden", !look.shown);
  const open = look.open ? "true" : "false";
  if (b.getAttribute("aria-expanded") === open) return;
  const title = look.open ? "Collapse the turn's work" : "Expand the turn's work";
  b.setAttribute("aria-expanded", open);
  b.setAttribute("title", title);
  b.setAttribute("aria-label", title);
  setHtml(b, ICONS[look.open ? "chevronsDownUp" : "chevronsUpDown"]);
}

/** A status line's buttons, by what they press (lib/turn-foot.js `FootFlag`). */
const FLAG_BUTTONS = Object.freeze({ accounts: "zc-btn zc-btn-v-outline zc-btn-s-sm review-accounts", cancel: "ghost sm", "go-first": "ghost sm" });

/**
 * The footer under a finished reply (lib/turn-foot.js `footSaid`): its actions with the time and the short facts, shown
 * while the pointer is on the turn — the latest turn keeps it —, under the status line, which never hides. A turn its
 * watchers read has their chip at the row's far end, beside the actions and never among them, so it shows with no
 * pointer on the turn (`reviewedChip`); so has a turn that made artifacts or pictures its Made chip, before it
 * (made-chip.js).
 * @param {any} turn
 * @param {{ onCopy: (e: MouseEvent) => void, onFork: () => void, onRetry: () => void, onReviewed?: () => void, onReviewAccounts?: () => void, onFold?: () => void, folded?: () => FoldLook, made?: () => import("./made-chip.js").MadeItem[], onMade?: (item: import("./made-chip.js").MadeItem) => void }} cb
 *   `onReviewed`: a guided Reviewed chip's press; `onFold`: Collapse's press, which closes the turn's work or opens it,
 *   said as `folded` says the folds stand now (`foldActLook`, which the timeline says again as they move); `made`: what
 *   the turn made now, and `onMade` one of them picked from the Made chip's list
 * @param {string | false} [asked]  `footSaid`'s
 */
export function footerEl(turn, cb, asked = false) {
  const said = footSaid(turn, { asked, guest: GUEST, visit: !!VISIT, accounts: !!cb.onReviewAccounts, folds: !!cb.onFold });
  const { details, meta, when } = said;
  const openDetails = (/** @type {any} */ e) => {
    if (!details) return;
    const items = [
      { type: "node", node: detailsCard(details) },
      ...(details.changes.length ? [
        { type: "separator" },
        { type: "label", label: `What Filament did${details.more ? ` (+${details.more} more)` : ""}` },
        { type: "node", node: h("ul", { class: "turn-changes" }, ...details.changes.map((c) => h("li", {}, c))) },
      ] : []),
    ];
    // On the button pressed, the one that stands: a footer drawn again over the one on the page spent the one made
    // here, and the press holds none of what it made.
    menu(items, { anchor: e.currentTarget, side: "top", align: "start", width: 320 });
  };
  const presses = { copy: cb.onCopy, fork: cb.onFork, retry: cb.onRetry, details: openDetails, fold: cb.onFold };
  const looks = { copy: "", fork: "a-fork", retry: "a-retry", details: "", fold: "a-fold" };
  // Each kept by its key: a footer drawn again over the one on the page keeps each button that stands (timeline.js `over`).
  // A press that acts on the chat (`data-writes`) is none a view-only device's page offers (harness.css).
  const acts = said.acts.map((a) => {
    const b = h("button", { class: looks[a.key] ? `a-act ${looks[a.key]}` : "a-act", type: "button", "data-key": a.key, ...(a.writes ? { "data-writes": "" } : {}), title: a.title, "aria-label": a.title, html: ICONS[/** @type {keyof typeof ICONS} */ (a.icon)], onclick: presses[a.key], ...(a.disabled ? { disabled: "" } : {}) });
    if (a.key === "fold") foldActLook(b, cb.folded?.() ?? { shown: true, open: true });
    return b;
  });
  const actions = h("div", { class: "a-actions" }, ...acts,
    when || meta.length
      ? h("span", { class: "a-meta" }, ...[when ? h("span", {}, when) : null, engineTag(turn.engine), ...meta.map((s) => h("span", { title: s.title }, s.text))].filter(Boolean))
      : null);
  const flagPresses = { accounts: cb.onReviewAccounts, cancel: turn.cancelWait, "go-first": turn.stopIt };
  const status = said.status.map((f) => (f.press
    ? h("button", { class: FLAG_BUTTONS[f.press], type: "button", "data-key": f.press, ...(f.press === "accounts" ? { "data-writes": "" } : {}), title: f.title, onclick: flagPresses[f.press] }, f.words)
    : h("span", { class: f.tone === "waiting" ? "a-flag warn a-waiting" : f.tone ? `a-flag ${f.tone}` : "a-flag", title: f.title }, f.words)));
  // The status line and the action row by their keys: a line that comes in above the row leaves the row as it stands.
  const { made: madeNow, onMade } = cb;
  const made = madeNow && onMade ? madeChip(() => ({ items: madeNow(), pick: onMade })) : null;
  return h("div", { class: "a-foot" }, status.length ? h("div", { class: "a-status", "data-key": "status" }, ...status) : null, h("div", { class: "a-row", "data-key": "row" }, actions, made, reviewedChip(turn, cb.onReviewed)));
}

/**
 * A turn's Reviewed chip (the plan of 11-11, its w8), at the far end of its footer's row: an eye and "Reviewed" where a watcher
 * read the turn and sent nothing, in the watcher's teal with "guided" where one wrote the chat guidance, counted where
 * several read it; on hover, who read it, when and what came of it, in Filament's words (`reviewedWords`). A press
 * on a guided one is the page's (`onPress`), which goes to the guidance; a plain one has its tip alone.
 * `had`: the chip that stands in the footer, said anew in place — reviews land after their turn ended, and its
 * footer is not drawn again for them. → the chip, or null for a turn no watcher read.
 * @param {{ reviews?: { guided: boolean, words: string }[] }} turn @param {(() => void) | undefined} onPress
 * @param {HTMLElement | null} [had]
 * @returns {HTMLElement | null}
 */
export function reviewedChip(turn, onPress, had = null) {
  const reviews = Array.isArray(turn?.reviews) ? turn.reviews : [];
  if (!reviews.length) return null;
  const w = reviewedWords(reviews);
  // The press reads the chip it was heard on, the one that stands, and holds none it made.
  const chip = had || h("button", { class: "a-reviewed", type: "button", onclick: (/** @type {any} */ e) => { if (e.currentTarget.classList.contains("is-guided")) onPress?.(); } },
    h("span", { class: "a-reviewed-ic", html: ICONS.eye, "aria-hidden": "true" }), h("span", { class: "a-reviewed-words" }));
  chip.classList.toggle("is-guided", w.guided);
  chip.setAttribute("title", w.tip);
  const words = chip.querySelector(".a-reviewed-words");
  if (words) words.textContent = w.text;
  return chip;
}

/** The details card's rows (lib/turn-foot.js `detailRows`). @param {{ segments: import("../lib/turn-foot.js").Fact[], shape: string }} o */
function detailsCard(o) {
  const rows = detailRows(o).map((r) => h("div", { class: `turn-fact${r.tone ? ` ${r.tone}` : ""}`, title: r.title }, h("span", { class: "turn-fact-k" }, r.label), h("span", { class: "turn-fact-v" }, r.value)));
  return h("div", { class: "turn-facts" }, ...(rows.length ? rows : [h("div", { class: "turn-fact muted" }, "No numbers were recorded for this turn.")]));
}

/**
 * The shim's own last block: a subtlest paragraph prefixed by the mark, never model prose — in the warning's colour
 * where it says something the person must not miss (`warn`).
 * @param {string} text @param {{ warn?: boolean }} [o]
 */
export function shimNote(text, { warn = false } = {}) {
  return h("p", { class: warn ? "shim-note is-warn" : "shim-note" }, h("span", { class: "shim-mark" }, "Filament"), text);
}

/**
 * Filament's own answer to a chat command (`@mem`, `/compact`, `/help` …): marked as Filament's, the text kept whole.
 * With a card the page can draw (Facade D4), the card is painted instead of the text; a kind the page doesn't
 * know (or a card that never arrived) leaves the text — no flash of text that turns into a card. `by` names who
 * answered where that was not Filament: a coding agent's own command in a chat read from its files.
 * @param {string} text @param {any} card @param {{ onCommand?: (command: string) => void, onInspector?: () => void }} [cb]
 * @param {{ h?: any, by?: string | null }} [io]
 */
export function commandAnswer(text, card = null, cb = {}, io = {}) {
  const mk = io.h || h;
  const drawn = cardEl(card, cb, io);
  const body = drawn || (() => {
    const el = mk("div", { class: "shim-answer-text a-md" });
    setHtml(el, mdChat(String(text || ""), null).out);
    return el;
  })();
  return mk("div", { class: "shim-answer" }, mk("div", { class: "shim-mark" }, `${io.by || "Filament"} answered this — no model was called`), body);
}
