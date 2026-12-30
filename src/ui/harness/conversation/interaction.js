// @ts-check
// The interaction blocks: the permission block, the input-required block, the error banner, the cards that ask before a
// message is sent and over a running turn, and the limit card that takes the banner's place where a coding agent's plan
// stopped its turn (HarnessV3-ACP AC3-6). They sit above the composer or under a reply. What each says and offers, and
// what a pick does to it, is the plain modules' (lib/turn-ask.js, lib/room-ask.js, lib/switch-ask.js, lib/limit-ask.js),
// which the phone's app draws by too; here is their drawing, their keys, and an answer on its way.
import { h } from "../../lib/dom.js";
import { ICONS } from "../lib/icons.js";
import { failureCard, failureWords } from "../lib/failure.js";
import { inlineMarks } from "../widgets/kit.js";
import { diffView, menu } from "../lib/ui.js";
import { copyText } from "../lib/clipboard.js";
import { richDiff } from "../lib/diff-render.js";
import { summaryWords } from "../../lib/accounts.js";
import { limitGroups, limitSaid } from "../lib/limit-ask.js";
import { askFacts, roomCard, SEND } from "../lib/room-ask.js";
import { switchAsked, switchNow } from "../lib/switch-ask.js";
import { permissionSaid, questionSaid } from "../lib/turn-ask.js";
import { carryStep } from "../widgets/carry.js";
import { compactingRow } from "./compacting.js";

/** @typedef {import("../lib/turn-ask.js").AskAnswer} AskAnswer */
/** @typedef {import("../lib/turn-ask.js").PermissionAnswer} PermissionAnswer */
/** @typedef {import("../lib/room-ask.js").Ask} Ask */
/** @typedef {import("../lib/room-ask.js").AskWork} AskWork */
/** @typedef {import("../lib/limit-ask.js").LimitTaken} LimitTaken */
/** @typedef {import("../../lib/accounts.js").AgentRow} AgentRow */

/**
 * The rows a block offers to choose from — the permission block's and a question's: a click chooses a row, a
 * double-click sends it; the confirm button is named for the chosen row; ↑/↓ move the choice and Enter sends it —
 * Ctrl+Enter from inside the block's text box, where Enter is a new line. The text box shows while a row that takes
 * words is chosen. `arm` wires the block's keys and chooses the first row.
 * @param {typeof h} mk @param {HTMLElement} text  the block's text box
 */
function choiceList(mk, text) {
  const confirm = mk("button", { class: "primary sm", type: "button" });
  /** @type {{ row: HTMLElement, button: string, words: boolean, go: () => void }[]} */
  const choices = [];
  let at = 0;
  /** @param {number} i */
  const choose = (i) => {
    at = i;
    choices.forEach((c, j) => {
      c.row.classList.toggle("on", j === i);
      c.row.setAttribute("aria-selected", j === i ? "true" : "false");
    });
    confirm.textContent = choices[i].button;
    text.classList.toggle("hidden", !choices[i].words);
  };
  /** A row: an answer the block offers, and what sending it does. @param {AskAnswer} a @param {() => void} go */
  const option = (a, go) => {
    const i = choices.length;
    const row = mk("button", { class: "ix-option", type: "button", role: "option", ...(a.title ? { title: a.title } : {}) },
      mk("span", { class: "ix-option-mark", html: ICONS.check }),
      mk("span", { class: "ix-option-label" }, a.label),
      a.line ? mk("span", { class: "ix-option-desc" }, ...(a.marked ? inlineMarks(mk, a.line) : [a.line])) : null);
    row.addEventListener("click", () => choose(i));
    row.addEventListener("dblclick", go);
    choices.push({ row, button: a.button, words: !!a.words, go });
    return row;
  };
  confirm.addEventListener("click", () => choices[at].go());
  /** @param {HTMLElement} block */
  const arm = (block) => {
    block.addEventListener("keydown", (e) => {
      const inText = e.target === text;
      if (e.key === "ArrowDown" && !inText) { e.preventDefault(); choose((at + 1) % choices.length); }
      else if (e.key === "ArrowUp" && !inText) { e.preventDefault(); choose((at - 1 + choices.length) % choices.length); }
      else if (e.key === "Enter" && (!inText || e.ctrlKey || e.metaKey)) { e.preventDefault(); choices[at].go(); }
    });
    choose(0);
    return block;
  };
  return { option, confirm, arm };
}

/** The choice a card's radio takes (`drawChoices`). @param {Element} r */
const choiceOf = (r) => String(r.getAttribute("data-choice") ?? "");
/** Whether a card's radio can be taken now. @param {Element} r */
const choosable = (r) => r.getAttribute("aria-disabled") !== "true" && !(/** @type {HTMLButtonElement} */ (r).disabled);
/** A group's radios, in their order. @param {Element} group @returns {HTMLElement[]} */
const radiosOf = (group) => /** @type {HTMLElement[]} */ (Array.from(group.children).filter((r) => r.getAttribute("role") === "radio"));

/**
 * A group of a card's choices, drawn again as the card is (`drawChoices`), that keeps the keyboard's place (the review of
 * 12-06: the switch card drew its radios anew on a pick and as its figures came, and the focus fell to the page; the
 * arrows moved nothing). It is one Tab stop, and the arrow keys move the choice and the focus with it, the ends wrapping,
 * past a choice that cannot be taken (widgets/carry.js `carryStep`): each radio takes its choice by its own click.
 * @param {Record<string, any>} attrs  its class and label
 */
function choiceGroup(attrs) {
  /** @type {HTMLElement} */
  const group = h("div", {
    ...attrs,
    role: "radiogroup",
    onkeydown: (/** @type {KeyboardEvent} */ e) => {
      const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
      if (!step) return;
      const radios = radiosOf(group);
      const open = radios.filter(choosable);
      if (!open.length) return;
      e.preventDefault();
      const from = radios.find((r) => r.contains(/** @type {Node} */ (e.target))) || radios.find((r) => r.getAttribute("aria-checked") === "true");
      const id = carryStep(open.map(choiceOf), from ? choiceOf(from) : "", step);
      const next = open.find((r) => choiceOf(r) === id);
      next?.focus();
      next?.click();
    },
  });
  return group;
}

/**
 * A group's radios put in (`choiceGroup`), each naming its choice (`data-choice`): the one chosen is the group's Tab stop,
 * else the first that can be taken, and where one of its radios had the focus, the radio of the same choice has it again.
 * @param {HTMLElement} group @param {HTMLElement[]} radios
 */
function drawChoices(group, radios) {
  const had = typeof document === "undefined" ? null : document.activeElement;
  const was = had && group.contains(had) ? radiosOf(group).find((r) => r.contains(had)) : null;
  group.replaceChildren(...radios);
  const stop = radios.find((r) => r.getAttribute("aria-checked") === "true") || radios.find(choosable) || radios[0];
  for (const r of radios) r.setAttribute("tabindex", r === stop ? "0" : "-1");
  if (was) (radios.find((r) => choiceOf(r) === choiceOf(was)) || stop)?.focus({ preventScroll: true });
}

/**
 * A change a permission asks about (lib/turn-ask.js `changeSaid`) over its diff: the plain rows at once, the rich ones
 * (word-level, highlighted, as the review pane draws them) once they load.
 * @param {typeof h} mk @param {ReturnType<typeof import("../lib/turn-ask.js").changeSaid>} c
 */
function changeBlock(mk, c) {
  const diff = c.patch ? mk("div", { class: "ix-change-diff" }, diffView(c.patch.replace(/^--- [^\n]*\n\+\+\+ [^\n]*\n/, ""), { h: mk })) : null;
  if (diff) richDiff(c.patch, { unified: true }).then((el) => { if (el) diff.replaceChildren(el); }).catch(() => {});
  return mk("div", { class: "ix-change" },
    mk("div", { class: "ix-change-head", title: c.file },
      mk("span", { class: "ix-change-ic", html: ICONS.fileDiff }),
      mk("span", { class: "ix-change-name" }, c.name),
      c.dir ? mk("span", { class: "ix-change-dir" }, c.dir) : null,
      c.tag ? mk("span", { class: "ix-change-tag" }, c.tag) : null,
      c.added || c.removed
        ? mk("span", { class: "zc-diff" },
            c.added ? mk("span", { class: "zc-diff-add" }, `+${c.added}`) : null,
            c.removed ? mk("span", { class: "zc-diff-del" }, `-${c.removed}`) : null)
        : null),
    diff,
    c.more ? mk("div", { class: "ix-change-more" }, c.more) : null);
}

/**
 * The permission block (lib/turn-ask.js `permissionSaid`): what is asked, then its answers as rows. Allow and Always
 * allow answer `{ allow: true }`; Deny answers `{ allow: false }` with its words, whatever they say — the press decides,
 * never the words (an "Okay, use pnpm" ran the call it denied, read for a yes). Always allow in this chat keeps what its
 * row says first (`onAlwaysInChat`), then allows; a card handed no `onAlwaysInChat` has no such row: it could keep nothing.
 * @param {any} turn
 * @param {{ onAnswer: (a: PermissionAnswer) => void, onAlways?: (offer: import("../lib/labels.js").Offer) => void,
 *   onAlwaysInChat?: (keeps: import("../lib/labels.js").Keeps) => void }} cb
 * @param {{ h?: typeof h, writes?: boolean }} [o]  the element maker (a test's fake DOM);
 *   `writes`: its answers carry `data-writes`, so a view-only
 *   device's page reads the ask and offers none of them (harness.css), as an agent's thread asks
 */
export function permissionBlock(turn, cb, { h: mk = h, writes = false } = {}) {
  const said = permissionSaid(turn, { inChat: !!cb.onAlwaysInChat });
  const answers = writes ? { "data-writes": "", "data-visitor": "approves" } : {};
  // The feedback is Deny's: the words the model reads instead of a bare "no". It shows while Deny is the choice.
  const feedback = mk("textarea", { class: "ix-feedback hidden", rows: "2", placeholder: said.hint, ...answers });
  const list = choiceList(mk, feedback);
  /** What an answer sends. @param {string} id */
  const send = (id) => {
    if (id === "deny") return cb.onAnswer({ allow: false, words: feedback.value.trim() });
    if (id === "project" && said.offer) cb.onAlways?.(said.offer);
    if (id === "chat" && said.keeps) cb.onAlwaysInChat?.(said.keeps);
    cb.onAnswer({ allow: true, words: "" });
  };
  return list.arm(mk("div", { class: "ix-block perm" },
    mk("div", { class: "ix-head" },
      mk("span", { class: "ix-head-ic", html: ICONS.shieldAlert }),
      said.title,
      said.tool ? mk("span", { class: "ix-origin" }, said.tool) : null),
    said.command ? mk("pre", { class: "ix-preview" }, said.command) : null,
    ...said.changes.map((c) => changeBlock(mk, c)),
    said.more ? mk("div", { class: "ix-change-more" }, said.more) : null,
    said.words ? mk("div", { class: "ix-reason" }, ...inlineMarks(mk, said.words)) : null,
    said.only ? mk("div", { class: "ix-reason" }, said.only) : null,
    mk("div", { class: "ix-options", role: "listbox", "aria-label": "Your answer", ...answers }, ...said.answers.map((a) => list.option(a, () => send(a.id)))),
    feedback,
    mk("div", { class: "ix-foot", ...answers },
      mk("span", { class: "ix-hint" }, "↑↓ to choose · Enter to confirm"),
      list.confirm)));
}

/**
 * The input-required block, for an ask of kind question (lib/turn-ask.js `questionSaid`): the model's choices as rows,
 * Other… for the developer's own words; without choices, a text box. Dismiss leaves the answer to the composer.
 * @param {any} turn @param {{ onAnswer: (text: string) => void }} cb
 * @param {{ h?: typeof h }} [o]  the element maker (a test's fake DOM)
 */
export function inputBlock(turn, cb, { h: mk = h } = {}) {
  const said = questionSaid(turn);
  const head = mk("div", { class: "ix-head" }, mk("span", { class: "ix-head-ic ask", html: ICONS.circleHelp }), said.title);
  const reason = said.words ? mk("div", { class: "ix-reason" }, ...inlineMarks(mk, said.words)) : null;
  const dismiss = mk("button", { class: "ghost sm", type: "button", onclick: () => cb.onAnswer("") }, "Dismiss");
  const own = mk("textarea", { class: `ix-feedback${said.answers ? " hidden" : ""}`, rows: "2", placeholder: said.hint });
  /** The words typed, sent; none, nothing is. */
  const sendOwn = () => { const t = own.value.trim(); if (t) cb.onAnswer(t); };
  if (!said.answers) return mk("div", { class: "ix-block" }, head, reason, own, mk("div", { class: "ix-foot" }, dismiss, mk("button", { class: "primary sm", type: "button", onclick: sendOwn }, "Submit")));
  const list = choiceList(mk, own);
  const rows = mk("div", { class: "ix-options", role: "listbox", "aria-label": "Your answer" }, ...said.answers.map((a) => list.option(a, a.words ? sendOwn : () => cb.onAnswer(a.label))));
  return list.arm(mk("div", { class: "ix-block ix-question" }, head, reason, rows, own,
    mk("div", { class: "ix-foot" }, mk("span", { class: "ix-hint" }, "↑↓ to choose · Enter to confirm"), dismiss, list.confirm)));
}

/**
 * What a card under a reply keeps of the person's, on its turn (timeline.js `keptOf`), so a card drawn again — the
 * turn's next lay-out, the chat drawn again, a fresh reading of the turn — stands as they left it: a pick, a resend or
 * an answer on its way. A reload starts it afresh.
 * @typedef {{ going?: Promise<unknown> | true }} BannerKept  `going`: its resend, sent or on its way
 * @typedef {{ plan?: { depth?: string }, banner?: BannerKept, ask?: import("../lib/room-ask.js").AskKept, switch?: import("../lib/switch-ask.js").SwitchKept, move?: import("./move-offer.js").OfferKept }} CardKept
 */
/**
 * A switch's side model picker (the page's `writerPickerFor`): its chip, what it names, and held while an answer is on
 * its way (`lock`, its reason; null lets it go), so the chip never names a model the answer did not send.
 * @typedef {{ el: HTMLElement, set: (name: string) => void, lock?: (why: string | null) => void }} WriterPicker
 */

/**
 * The error banner: the one failure card (lib/failure.js), with the chat's ways on. `failure` is the message in its
 * two parts, where a failure in the one shape made it: the cause, then what it had done and what is kept; `detail`
 * what was said under it — a coding agent's own error, the body the server sent — in the card's fold. A turn its
 * coding agent's login refused offers Sign in (`onSignIn`, HarnessV3-ACP AC3-7), handed the banner's one resend for
 * the sign-in to send the turn again with. A send that was stopped to ask how to make room is no failure: the card
 * that asks draws it (`askCard`).
 * @param {string} message
 * @param {{ onRetry?: () => unknown, onDismiss?: () => void, detail?: string,
 *   failure?: { head?: string, more?: string } | null, onSignIn?: (resend: () => void) => void, kept?: BannerKept }} [cb]
 *   `kept`: its resend, kept on the turn (`CardKept`)
 */
export function errorBanner(message, cb = {}) {
  const kept = cb.kept || {};
  // One resend per banner: "Retry" and a sign-in's Send again send the same text again, so the first spends them
  // both — the sign-in sheet's too, which calls its resend from outside the banner —, and the banner drawn again too.
  /** @type {HTMLButtonElement[]} */
  const senders = [];
  let spent = false;
  /** A resend the page could not make — its chat's turn still runs, the send refused it before it went (false, or the
   *  words of why) — spends nothing: the buttons stand again. @param {unknown} went */
  const answered = (went) => {
    if (went !== false && typeof went !== "string") return;
    spent = false;
    delete kept.going;
    for (const b of senders) b.disabled = false;
  };
  /** What the resend came to, once it comes. @param {unknown} went */
  const follow = (went) => {
    if (went instanceof Promise) void went.then(answered, () => answered(false));
    else answered(went);
  };
  const once = (/** @type {(() => unknown) | undefined} */ fn) => () => {
    if (spent) return;
    spent = true;
    for (const b of senders) b.disabled = true;
    const went = fn?.();
    kept.going = went instanceof Promise ? went : true;
    follow(went);
  };
  const retry = cb.onRetry ? h("button", { class: "ghost sm f-retry", type: "button", "data-writes": "", "data-visitor": "", onclick: once(cb.onRetry) }, "Retry") : null;
  const signIn = cb.onSignIn ? h("button", { class: "primary sm f-sign-in", type: "button", "data-writes": "", title: "Sign the agent in, then send the turn again", onclick: () => cb.onSignIn?.(once(cb.onRetry)) }, "Sign in") : null;
  for (const b of [retry, signIn]) if (b) senders.push(/** @type {HTMLButtonElement} */ (b));
  // A resend this banner's turn sent already, or still on its way: spent here too.
  if (kept.going) {
    spent = true;
    for (const b of senders) b.disabled = true;
    if (kept.going instanceof Promise) follow(kept.going);
  }
  // The words with their icon, then the buttons as one group: under a long message the group wraps whole.
  const card = failureCard(h, failureWords({ error: message, failure: cb.failure, detail: cb.detail }), {
    acts: [signIn, retry, cb.onDismiss ? h("button", { class: "ghost sm", type: "button", onclick: cb.onDismiss }, "Dismiss") : null].filter(Boolean),
    onCopy: (text) => void copyText(text, { what: "the error" }),
  });
  // Its buttons are held by its own resend: drawn again, another banner takes its place whole, from the resend kept
  // (the details' fold the draw keeps open, timeline.js `keepOpen`).
  card.setAttribute("data-self", "");
  return card;
}

/**
 * A card's choice as a radio, chosen by its click; one that cannot run now (`off`) is left out of the choice and dimmed.
 * @param {string} cls @param {{ id: string, on: boolean, off?: boolean, title?: string }} o @param {(id: string) => void} onPick @param {...any} kids
 */
const choiceRow = (cls, o, onPick, ...kids) => h("button", {
  class: `ix-choice${cls}${o.on ? " is-on" : ""}${o.off ? " is-off" : ""}`,
  type: "button",
  role: "radio",
  "data-choice": o.id,
  "aria-checked": o.on ? "true" : "false",
  ...(o.off ? { "aria-disabled": "true" } : {}),
  ...(o.title ? { title: o.title } : {}),
  onclick: () => { if (!o.off) onPick(o.id); },
}, ...kids);

/** The word beside a choice's name. @param {string} tag */
const tagEl = (tag) => (tag ? h("span", { class: `ix-choice-tag${tag === "Costly" ? " is-costly" : ""}` }, tag) : null);

/** A form or a summary as a card lists it: its name, what it weighs and is, its tag.
 *  @param {{ id: string, on: boolean, label: string, sub: string, title: string, tag: string }} o @param {(id: string) => void} onPick */
const formRow = (o, onPick) => choiceRow("", o, onPick, h("b", {}, o.label), o.sub ? h("span", {}, o.sub) : null, tagEl(o.tag));

/** A switch's choice, the one recommended tagged so. @param {import("../lib/switch-ask.js").SwitchChoice & { on: boolean }} o @param {(id: string) => void} onPick */
const switchRow = (o, onPick) => formRow({ ...o, tag: o.recommended ? "Recommended" : "" }, onPick);

/** What a resend or an answer came to that could not go: false, or the words of why. @param {unknown} went @returns {went is false | string} */
const refused = (went) => went === false || typeof went === "string";

/**
 * The card that asks before a message is sent (HarnessV4_Tasks C26), in place of the error banner on a turn the server
 * stopped to ask — a question in the compaction's colour, not a failure —, drawn from lib/room-ask.js `roomCard`, which
 * holds its ways, forms and words. Laid out as proposal_ux §4.12 step 3 draws it (phase 3): its question and one
 * sentence, then the ways, each a choice with what it does and costs, its tag, and on its right what it leaves and how
 * long it takes; the rest under More ways with the way to stop being asked. Under the ways, for this compaction only,
 * the side model that writes its summary (`writerPicker`) — nothing is written to the session. At its foot what the
 * card knows, Not now, and the one act: Compact and send, Compact, or Send, by the way chosen. Pressed, the card turns
 * into its own progress: who makes room, then the compaction's steps, clock and bar as the Compacting row says them
 * (`watch`), with its Stop; one that went leaves the card to the message sent again, one that could not gives the card
 * back, with why on it. Brought up by you (`/compaction`, Compact now…: `summoned`), it has no way to stop being asked;
 * while a turn runs (`midTurn`) its one act folds that turn's older rounds at its next step.
 * @param {string} message
 * @param {Ask} ask
 * @param {{ options?: (once: { model?: string } | null) => Promise<import("../lib/room-ask.js").AskOptions | null>,
 *   writerPicker?: (onPick: (name: string) => void) => { el: HTMLElement, set: (name: string) => void } | null,
 *   carryOptions?: () => Promise<{ ways: import("../lib/switch-ask.js").CarryChoice[] } | null>,
 *   onCompact?: (choice: string | null, once: { model?: string } | null, carry?: string) => unknown,
 *   onSendAsIs?: (carry?: string) => unknown, onNeverAsk?: (carry?: string) => unknown, onDismiss?: () => void,
 *   watch?: (paint: (p: import("../lib/compacting-words.js").CompactionProgress | null, o?: { onStop?: (() => any) | null, stopTitle?: string }) => void) => () => void,
 *   pending?: AskWork | null, onWorking?: (w: AskWork) => void, kept?: import("../lib/room-ask.js").AskKept }} [cb]  an answer that resolves false, or
 *   to the words of why it could not go, gives the card back; `pending`, a Compact and send of this turn's still running;
 *   `kept`, the person's picks and an answer on its way, kept on the turn (`CardKept`)
 */
export function askCard(message, ask, cb = {}) {
  const kept = cb.kept || {};
  const card = roomCard(message, ask, { options: !!cb.options, sendAsIs: !!cb.onSendAsIs, neverAsk: !!cb.onNeverAsk, carryOptions: !!cb.carryOptions }, kept);
  const msg = h("span", { class: "ix-error-msg" });
  /** Why the last answer could not go, on the card it gave back. */
  const note = h("span", { class: "ix-ask-note hidden" });
  /** A compaction under way: its steps, clock and bar, with its Stop. */
  const work = h("div", { class: "ix-ask-work hidden" });
  /** @type {HTMLButtonElement[]} */
  const answers = [];
  let spent = false;
  let running = false;
  /**
   * An answer: pressed once, every answer waits; `works`, it makes room first and the card shows it running.
   * @param {() => unknown} fn @param {boolean} works
   */
  const go = (fn, works) => {
    if (spent) return;
    spent = true;
    for (const x of answers) x.disabled = true;
    note.classList.add("hidden");
    const done = Promise.resolve(fn());
    if (works) {
      /** @type {AskWork} */
      const w = { done, words: card.working() };
      cb.onWorking?.(w);
      run(w);
      return;
    }
    // An answer that could not go (a turn running, its setting not written) gives the card back, said where it
    // failed; one that went takes the card with its row (`withoutAsked`). A card drawn meanwhile waits on it too.
    kept.going = done;
    follow(done);
  };
  /** What an answer on its way came to, once it comes. @param {Promise<unknown>} done */
  const follow = (done) => void done.then((went) => { if (refused(went)) back(went); }, () => back(false));
  /** @param {string} cls @param {{ label: string, title: string }} words @param {() => void} onclick */
  const button = (cls, words, onclick) => {
    const b = /** @type {HTMLButtonElement} */ (h("button", { class: cls, type: "button", title: words.title, onclick: () => { if (!b.disabled) onclick(); } }, words.label));
    answers.push(b);
    return b;
  };
  const sendNow = () => cb.onSendAsIs?.(card.carries());
  const compactNow = () => {
    const { way, once, carry } = card.compacts();
    return cb.onCompact?.(way, once, carry);
  };
  // The one act, by the way chosen.
  const act = cb.onCompact
    ? button("primary sm ix-ask-act", { label: "", title: "" }, () => {
        if (card.sends() && cb.onSendAsIs) go(sendNow, false);
        else go(compactNow, true);
      })
    : null;
  const asIs = card.asIs ? button("ghost sm", card.asIs, () => go(sendNow, false)) : null;
  const never = card.never ? button("ghost sm", card.never, () => go(() => cb.onNeverAsk?.(card.carries()), false)) : null;
  const notNow = cb.onDismiss ? button("ghost sm", card.notNow, () => cb.onDismiss?.()) : null;
  const closeX = cb.onDismiss ? h("button", { class: "ghost icon ix-ask-x", type: "button", "aria-label": "Not now", html: ICONS.x, onclick: () => { if (!spent) cb.onDismiss?.(); } }) : null;

  const waysEl = choiceGroup({ class: "ix-choices ix-ask-ways", "aria-label": "How to make room" });
  // While the ways are weighed — the chat composed, each way's fold or summary sized and timed, which can take seconds
  // on a long chat — a spinner says so where they will stand (the owner's of 12-02: "either show a spinner or something
  // so users get to wait on it"), and again under the ways a side model picked here weighs anew.
  const weighingWords = h("span", {});
  const weighing = h("div", { class: "tk-wait ix-ask-weighing hidden", role: "status" }, h("span", { class: "tk-spin", "aria-hidden": "true", html: ICONS.loader }), weighingWords);
  const restEl = choiceGroup({ class: "ix-choices ix-ask-ways", "aria-label": "More ways to make room" });
  const picker = cb.writerPicker && card.writes ? cb.writerPicker((name) => { if (card.pickWriter(name)) load(); }) : null;
  if (picker && card.once()) picker.set(card.writer());
  /** The ways the side model picked here serves. */
  const writerFor = h("span", { class: "ix-ask-hint" });
  const onceEl = h("div", { class: "ix-ask-once hidden", title: "For this compaction only: nothing is saved to the chat's settings" },
    h("div", { class: "ix-ask-head" }, h("span", { class: "ix-ask-lead" }, "For this compaction only"), h("span", { class: "ix-ask-hint" }, "nothing is saved to the chat's settings")),
    h("label", { class: "ix-ask-field" }, "Side model", picker ? picker.el : null, writerFor));
  let shown = !!kept.shown;
  const moreEl = h("div", { class: `ix-ask-more${shown ? "" : " hidden"}` }, restEl, never ? h("div", { class: "ix-ask-never" }, h("span", { class: "ix-ask-hint" }, "Or stop being asked:"), never) : null);
  const more = h("button", {
    class: "ghost sm ix-ask-toggle hidden", type: "button", "aria-expanded": shown ? "true" : "false",
    onclick: () => {
      if (running) return;
      shown = kept.shown = !shown;
      more.setAttribute("aria-expanded", shown ? "true" : "false");
      moreEl.classList.toggle("hidden", !shown);
    },
  });
  const factsEl = h("span", { class: "ix-ask-facts" });
  const foot = h("div", { class: "ix-ask-foot" }, factsEl, h("span", { class: "ix-error-acts" }, asIs, notNow, act));
  const formsEl = choiceGroup({ class: "ix-choices", "aria-label": "What the new session carries" });
  const carryEl = h("div", { class: "ix-ask-carry hidden" }, h("span", { class: "ix-ask-lead" }, "The new session carries the turns as"), formsEl);
  /** A press on a choice, while no answer is on its way. @param {(id: string) => void} take @returns {(id: string) => void} */
  const picks = (take) => (id) => {
    if (spent) return;
    take(id);
    paint();
  };
  const pick = picks(card.pick);
  const pickForm = picks(card.pickForm);
  /** A way as a row: a choice, its name and what it does — or why it cannot run now — and what it costs; on its right
   *  what it leaves and how long it takes. @param {import("../lib/room-ask.js").RoomRow} o */
  const wayRow = (o) => choiceRow(` ix-way${o.id === SEND ? " ix-way-send" : ""}`, o, pick,
    h("span", { class: "ix-way-dot", "aria-hidden": "true" }),
    h("span", { class: "ix-way-text" },
      h("b", {}, o.label, tagEl(o.tag)),
      o.line ? h("span", { class: "ix-way-line" }, o.line) : null,
      o.sub ? h("span", { class: "ix-way-sub" }, o.sub) : null),
    o.figures.length ? h("span", { class: "ix-way-fig" }, ...o.figures.map((f) => h("span", {}, f))) : null);
  const paint = () => {
    const face = card.face();
    drawChoices(waysEl, face.ways.map(wayRow));
    drawChoices(restEl, face.rest.map(wayRow));
    restEl.classList.toggle("hidden", !face.rest.length);
    more.textContent = face.more || "";
    more.classList.toggle("hidden", !face.more);
    writerFor.textContent = face.writerFor || "";
    onceEl.classList.toggle("hidden", !picker || !face.writerFor);
    carryEl.classList.toggle("hidden", !face.forms.length);
    drawChoices(formsEl, face.forms.map((o) => formRow(o, pickForm)));
    factsEl.replaceChildren(...face.facts.map((f) => h("span", { class: "ix-ask-fact" }, f)));
    if (act) {
      act.textContent = face.act.label;
      act.setAttribute("title", face.act.title);
      if (!spent) act.disabled = face.act.off;
    }
    if (!spent) msg.textContent = face.sentence;
  };
  /** The card back from an answer that could not go: its ways, its answers, and why. @param {unknown} went */
  const back = (went) => {
    spent = false;
    running = false;
    delete kept.going;
    el.classList.remove("is-running");
    for (const x of answers) x.disabled = false;
    const why = typeof went === "string" ? went : "";
    note.textContent = why;
    note.classList.toggle("hidden", !why);
    paint();
  };
  /** A compaction under way: the card says who makes room, then the compaction's steps, clock and bar with its Stop,
   *  until it comes to something — the message on its way, or the card back with why. @param {AskWork} w */
  const run = (w) => {
    spent = true;
    running = true;
    el.classList.add("is-running");
    for (const x of answers) x.disabled = true;
    note.classList.add("hidden");
    msg.textContent = w.words;
    const row = compactingRow({ bar: true });
    work.replaceChildren(row.el);
    work.classList.remove("hidden");
    /** @type {(() => void) | null} */
    let unwatch = cb.watch?.((p, o) => { if (p) row.set(p, o); }) || null;
    /** @type {any} */
    let timer = null;
    const quit = () => {
      clearInterval(timer);
      unwatch?.();
      unwatch = null;
    };
    // The clock moves between the server's words; a card the page drew away stops watching.
    timer = setInterval(() => (el.isConnected ? row.tick() : quit()), 1000);
    timer?.unref?.();
    void w.done.then((went) => {
      quit();
      work.classList.add("hidden");
      if (refused(went)) return back(went);
      msg.textContent = card.made;
    }, () => {
      quit();
      work.classList.add("hidden");
      back(false);
    });
  };
  let asked = 0;
  /** The ways, weighed with the card's choices; a later answer wins over an earlier one still on its way. */
  function load() {
    if (!card.listed || !cb.options) return;
    const mine = ++asked;
    weighingWords.textContent = card.weighing();
    weighing.classList.remove("hidden");
    cb.options(card.once()).then((r) => {
      if (mine !== asked) return;
      weighing.classList.add("hidden");
      if (!r) return;
      card.took(r);
      if (picker && !card.once() && r.writer) picker.set(r.writer);
      paint();
    }).catch(() => {
      if (mine === asked) weighing.classList.add("hidden");
    });
  }
  const el = h("div", { class: "ix-error ix-resume ix-ask", "data-self": "" },
    h("div", { class: "ix-ask-top" },
      h("span", { class: "ix-ask-tile", html: ICONS.foldVertical }),
      h("span", { class: "ix-ask-title" }, card.title),
      closeX),
    h("span", { class: "ix-error-words" }, msg, note),
    card.weighsForms ? carryEl : null,
    card.listed ? waysEl : null,
    card.listed ? weighing : null,
    card.listed ? onceEl : null,
    card.listed || never ? h("div", { class: "ix-ask-morebar" }, more) : null,
    moreEl,
    work,
    foot);
  paint();
  load();
  if (card.weighsForms)
    cb.carryOptions?.().then((r) => {
      if (!r) return;
      card.tookForms(r);
      paint();
    }).catch(() => {});
  if (cb.pending) run(cb.pending);
  // An answer this card's turn gave that is on its way still: held here too, until it comes to something.
  else if (kept.going) {
    spent = true;
    for (const x of answers) x.disabled = true;
    follow(kept.going);
  }
  return el;
}

/** Why a switch card's side model picker is held: the answer it named is on its way. */
const ON_ITS_WAY = "Your answer is on its way: the side model it names goes with it";

/**
 * The side model row of a switch's card, for this switch only: the picker, and the way it writes for. Shown while the
 * side model's summary is listed; a pick names that row's writer, and nothing is saved to the chat.
 * @param {WriterPicker | null} picker
 */
function sidePickRow(picker) {
  const forWay = h("span", { class: "ix-ask-hint" });
  const el = h("div", { class: "ix-ask-once hidden", title: "For this switch only: nothing is saved to the chat's settings" },
    h("div", { class: "ix-ask-head" }, h("span", { class: "ix-ask-lead" }, "For this switch only"), h("span", { class: "ix-ask-hint" }, "nothing is saved to the chat's settings")),
    h("label", { class: "ix-ask-field" }, "Side model", picker ? picker.el : null, forWay));
  /** Shown where the side's row is listed, naming it. @param {string | null} side */
  const show = (side) => {
    el.classList.toggle("hidden", !picker || !side);
    forWay.textContent = side ? `for “${side}”` : "";
  };
  return { el, show };
}

/**
 * The card a switch asks with before its first message (HarnessV4_Tasks A7), in place of the error banner on the turn
 * the server stopped, drawn from lib/switch-ask.js `switchAsked`: the server's words — the switch, and what happens now —,
 * the new side's window and line, then each form the new session can carry the turns in, with what it weighs there
 * (`options`, `switchChoices`), the first choice marked; where the new side goes on in its own session, the turns it
 * missed go in the form chosen. Asked every time: what the session will hold is the person's to see before it goes. The
 * answers: Switch and send, with the form chosen, held until the forms are weighed — where the weighing fails, the
 * server's stands —, and Dismiss — the message goes back to the box, with its files (the page's `onTakeBack`). Where the
 * side model's summary is listed, the side model that writes it for this switch only (`writerPicker`, the owner's of
 * 12-07), sent with the answer: nothing is written to the chat.
 * @param {string} message @param {Ask} ask
 * @param {{ options?: () => Promise<import("../lib/switch-ask.js").SwitchOptions | null>, onSwitch?: (form: string, o: { sideModel: string | null }) => unknown, onDismiss?: () => void,
 *   writerPicker?: (onPick: (name: string) => void) => WriterPicker | null, kept?: import("../lib/switch-ask.js").SwitchKept }} [cb]
 *   an answer that is false, or resolves false or to the words of why it could not go, gives the card back; `kept`, the
 *   form picked, the side model picked, the forms' weighing and an answer on its way, kept on the turn (`CardKept`): a
 *   card drawn again weighs nothing again, nor sends twice
 */
export function switchCard(message, ask, cb = {}) {
  const kept = cb.kept || {};
  const card = switchAsked(ask, kept);
  let spent = false;
  /** Whether the forms are weighed, or none will be. */
  let weighed = !cb.options;
  /** The side model picked here, for this switch only. */
  const picker = cb.writerPicker ? cb.writerPicker((name) => { if (!spent && card.pickWriter(name)) paint(); }) : null;
  if (picker) picker.set(card.writer());
  const sideRow = sidePickRow(picker);
  /** Why the last answer could not go, on the card it gave back. */
  const note = h("span", { class: "ix-ask-note hidden" });
  /** What the answer came to: one that could not go — a turn still running in the chat, a send refused before it went —
   *  gives the card back, saying why where the page did. @param {unknown} went */
  const answered = (went) => {
    if (!refused(went)) return;
    spent = false;
    delete kept.going;
    picker?.lock?.(null);
    go.disabled = !weighed || !cb.onSwitch;
    if (dismiss) dismiss.disabled = false;
    note.textContent = went || "";
    note.classList.toggle("hidden", !note.textContent);
  };
  /** What the answer on its way came to, once it comes. @param {unknown} went */
  const follow = (went) => {
    if (went instanceof Promise) void went.then(answered, () => answered(false));
    else answered(went);
  };
  /** Its answer on its way: every way to answer waits. */
  const hold = () => {
    spent = true;
    go.disabled = true;
    if (dismiss) dismiss.disabled = true;
    picker?.lock?.(ON_ITS_WAY);
  };
  /** @type {HTMLButtonElement} */
  const go = h("button", { class: "primary sm", type: "button", title: card.act(weighed).title, onclick: () => {
    const answer = card.answers();
    if (spent || go.disabled || !weighed || !answer) return;
    hold();
    note.classList.add("hidden");
    const went = cb.onSwitch?.(answer.form, { sideModel: answer.sideModel });
    kept.going = went instanceof Promise ? went : true;
    follow(went);
  } }, card.act(weighed).label);
  if (!cb.onSwitch || !weighed) go.disabled = true;
  // Held while the answer is under way, as the ask card's Not now is: the message has gone, or waits on a handoff's
  // summary that sends it once written — given back to the box then, it would go twice (the hunt of 11-08).
  /** @type {HTMLButtonElement | null} */
  const dismiss = cb.onDismiss ? h("button", { class: "ghost sm", type: "button", title: "Close the card: your message goes back to the box", onclick: () => { if (!spent) cb.onDismiss?.(); } }, "Dismiss") : null;
  const waysEl = choiceGroup({ class: "ix-choices ix-ask-ways", "aria-label": "What the new session carries" });
  /** @param {string} id */
  const pick = (id) => {
    if (spent) return;
    card.pick(id);
    paint();
  };
  const paint = () => {
    const face = card.face();
    sideRow.show(face.writes);
    drawChoices(waysEl, face.ways.map((o) => switchRow(o, pick)));
  };
  // Weighed once for the turn: a card drawn again, the weighing done or under way, waits on that one.
  if (cb.options) kept.weighing ??= cb.options().catch(() => null);
  kept.weighing?.then((r) => {
    if (!r) return;
    card.took(r);
    paint();
  }).finally(() => {
    weighed = true;
    const words = card.act(true);
    go.textContent = words.label;
    go.title = words.title;
    go.disabled = spent || !cb.onSwitch;
  });
  // Switch and send this card's turn gave, on its way still: held here too, until it comes to something.
  if (kept.going) {
    hold();
    follow(kept.going);
  }
  const facts = askFacts(ask);
  return h("div", { class: "ix-error ix-resume ix-ask ix-switch", "data-self": "" },
    h("span", { class: "ix-error-main" }, h("span", { class: "ix-error-ic", html: ICONS.repeat }), h("span", { class: "ix-error-msg" }, message)),
    note,
    facts.length ? h("div", { class: "ix-ask-facts" }, ...facts.map((f) => h("span", { class: "ix-ask-fact" }, f))) : null,
    cb.options ? h("span", { class: "ix-ask-lead" }, card.lead) : null,
    cb.options ? waysEl : null,
    cb.options ? sideRow.el : null,
    h("span", { class: "ix-error-acts" }, go, dismiss));
}

/**
 * The card over a chat's running turn for a change of its model or effort made while it runs (the owner's of 12-05: "i
 * should be able to switch models and efforts in a running turn"), in every tab of the chat, drawn from the server's
 * switch by lib/switch-ask.js `switchNow`: a quiet line over the message box where nothing is asked, else the card with
 * its two answers, what a move to another engine carries, when the next step comes (read each second from the turn as it
 * goes), and at its foot the one act or the ways to change an answer given. None while nothing waits. Where a move lists
 * the side model's summary, the side model that writes it for this once (`writerPicker`, the owner's of 12-07) goes with
 * the answer.
 * @param {import("../lib/switch-ask.js").SwitchState} sw
 * @param {{ weights?: () => Promise<import("../lib/switch-ask.js").SwitchWeightsView | null>, waits?: () => import("../lib/switch-ask.js").SwitchWaits | null,
 *   onAnswer?: (when: "step" | "next", carry: string | null, sideModel: string | null) => unknown,
 *   writerPicker?: (onPick: (name: string) => void) => WriterPicker | null, kept?: import("../lib/switch-ask.js").SwitchNowKept, told?: boolean }} [cb]
 *   `onAnswer`: an answer that is false, or resolves false or to the words of why it could not go, gives the card back
 *   with them; `kept`: what the card keeps for the change between its draws; `told`: `switchNow`'s
 * @returns {HTMLElement | null}
 */
export function switchNowCard(sw, cb = {}) {
  const kept = cb.kept || {};
  const said = switchNow(sw, kept, { told: cb.told });
  if (!said) return null;
  const card = said.card;
  if (!card) {
    return h("div", { class: "ix-switch-line", role: "status", ...(said.label ? { "aria-label": said.label } : {}) },
      h("span", { class: "ix-switch-line-tile", "aria-hidden": "true", html: ICONS.arrowRightLeft }),
      h("span", {}, said.line));
  }
  /** @type {import("../lib/switch-ask.js").SwitchWeightsView | null} */
  let w = null;
  /** Whether the weighing came, or none will. */
  let weighed = !cb.weights;
  const title = h("span", { class: "ix-ask-title" });
  const msg = h("span", { class: "ix-error-msg" });
  const note = h("span", { class: "ix-ask-note hidden" });
  const waitsEl = h("span", { class: "ix-switch-waits hidden" });
  const waysEl = choiceGroup({ class: "ix-ask-ways", "aria-label": "When the turn switches" });
  const formsEl = choiceGroup({ class: "ix-choices", "aria-label": "What the next turn carries" });
  const formsLead = h("span", { class: "ix-ask-lead" });
  const weighing = h("span", { class: "ix-ask-hint" }, "Weighing what each way carries…");
  const picker = cb.writerPicker ? cb.writerPicker((name) => { if (!spent && card.pickWriter(name)) paint(); }) : null;
  const sideRow = sidePickRow(picker);
  const carryEl = h("div", { class: "ix-ask-carry hidden" }, formsLead, formsEl, weighing, sideRow.el);
  const facts = h("div", { class: "ix-ask-facts" });
  /** @type {HTMLButtonElement[]} */
  const answers = [];
  let spent = false;
  /** @param {string} cls @param {{ label: string, title: string }} words @param {() => void} onclick */
  const button = (cls, words, onclick) => {
    const b = /** @type {HTMLButtonElement} */ (h("button", { class: cls, type: "button", title: words.title, onclick: () => { if (!b.disabled && !spent) onclick(); } }, words.label));
    answers.push(b);
    return b;
  };
  /** The card back from an answer, saying why where it could not go. @param {unknown} went */
  const back = (went) => {
    spent = false;
    for (const b of answers) b.disabled = false;
    picker?.lock?.(null);
    note.textContent = typeof went === "string" ? went : "";
    note.classList.toggle("hidden", !note.textContent);
    paint();
  };
  /**
   * What an answer on its way came to, which is then on its way no more: one that could not go gives the card back with
   * why; one that went is drawn by the switch the server said, and a card drawn while it was on its way (`held`) is
   * given back with that switch's face.
   * @param {Promise<unknown>} done @param {boolean} held
   */
  const follow = (done, held) =>
    void done.then((went) => went, () => false).then((went) => {
      if (kept.going === done) delete kept.going;
      if (refused(went)) back(went);
      else if (held) back(null);
    });
  /** An answer: each answer waits while it is on its way.
   *  @param {{ when: "step" | "next", carry: string | null, sideModel: string | null }} a */
  const answer = (a) => {
    if (spent || !cb.onAnswer) return;
    spent = true;
    for (const b of answers) b.disabled = true;
    picker?.lock?.(ON_ITS_WAY);
    note.classList.add("hidden");
    kept.open = false;
    kept.going = Promise.resolve(cb.onAnswer(a.when, a.carry, a.sideModel));
    follow(kept.going, false);
  };
  // The one act, by the answer chosen; held on a move until the forms are weighed, or none will be.
  const act = button("primary sm ix-ask-act", { label: "", title: "" }, () => { if (!card.held(weighed)) answer(card.answers(w)); });
  /** The ways to change an answer given, or to try one the turn could not follow again. */
  const ways = {
    again: button("ghost sm", card.ways.again, () => answer(card.before())),
    instead: button("ghost sm", card.ways.instead, () => answer({ when: "next", carry: null, sideModel: null })),
    stepAgain: button("ghost sm", card.ways.stepAgain, () => answer(card.before())),
    change: button("ghost sm", card.ways.change, () => {
      card.reopen();
      paint();
    }),
  };
  /** A press on a choice, while no answer is on its way. @param {(id: any) => void} take @returns {(id: string) => void} */
  const picks = (take) => (id) => {
    if (spent) return;
    take(id);
    paint();
  };
  const pick = picks(card.pick);
  const pickCarry = picks(card.pickCarry);
  const paintWaits = () => {
    const words = card.waits(w, cb.waits?.() ?? null);
    waitsEl.classList.toggle("hidden", !words);
    if (words) waitsEl.textContent = words;
  };
  const paint = () => {
    const face = card.face(w);
    title.textContent = face.title;
    msg.textContent = face.words;
    waysEl.classList.toggle("hidden", !face.ways);
    if (face.ways) {
      drawChoices(waysEl, face.ways.map((o) => choiceRow(" ix-way", { id: o.id, on: o.on, off: o.disabled }, pick,
        h("span", { class: "ix-way-dot", "aria-hidden": "true" }),
        h("span", { class: "ix-way-text" },
          h("b", {}, o.label, tagEl(o.recommended ? "Recommended" : "")),
          h("span", { class: "ix-way-line" }, o.line)))));
    }
    carryEl.classList.toggle("hidden", !face.carry);
    if (face.carry) {
      sideRow.show(face.carry.writes);
      picker?.set(face.carry.writer);
      formsLead.textContent = face.carry.lead;
      drawChoices(formsEl, (face.carry.ways || []).map((o) => switchRow(o, pickCarry)));
      weighing.classList.toggle("hidden", weighed);
      formsEl.classList.toggle("hidden", !face.carry.ways);
    }
    act.classList.toggle("hidden", !face.act);
    if (face.act) {
      act.textContent = face.act.label;
      act.title = face.act.title;
      act.disabled = spent || card.held(weighed);
    }
    for (const [id, b] of Object.entries(ways)) b.classList.toggle("hidden", !face.acts.includes(/** @type {keyof typeof ways} */ (id)));
    facts.replaceChildren(...face.facts.map((f) => h("span", { class: "ix-ask-fact" }, f)));
    paintWaits();
  };
  const el = h("div", { class: "ix-error ix-resume ix-ask ix-switch-now", "data-self": "", role: "group", "aria-label": said.label },
    h("div", { class: "ix-ask-top" }, h("span", { class: "ix-ask-tile", html: ICONS.arrowRightLeft }), title),
    h("span", { class: "ix-error-words" }, msg, note, waitsEl),
    waysEl,
    carryEl,
    h("div", { class: "ix-ask-foot" }, facts, h("span", { class: "ix-error-acts" }, ways.again, ways.instead, ways.stepAgain, ways.change, act)));
  paint();
  // The figures, once for the card.
  if (card.weighs && cb.weights)
    void cb.weights().catch(() => null).then((r) => {
      w = r;
      weighed = true;
      paint();
    });
  // When the next step comes moves with the turn: read again each second while the card is on screen.
  const timer = setInterval(() => (el.isConnected ? paintWaits() : clearInterval(timer)), 1000);
  /** @type {any} */ (timer)?.unref?.();
  // An answer of this card's on its way still: held here too, until it comes to something.
  if (kept.going) {
    spent = true;
    for (const b of answers) b.disabled = true;
    follow(kept.going, true);
  }
  return el;
}

/** The longest a limit card waits between looks for its reset: one drawn away stops looking within it. */
const RESET_LOOK_MS = 60_000;

/**
 * The card a turn its plan stopped ends with (HarnessV3-ACP AC3-6), drawn from lib/limit-ask.js: a switch resends the
 * message; Resume sends "continue" when the plan resets.
 * @param {import("../../lib/accounts.js").PlanLimit} limit
 * @param {{ message: string, detail?: string, rows: () => AgentRow[], now?: () => number,
 *   onContinue?: (upstream: string) => unknown, onCancel?: () => void, resumeAt?: () => number | null, onResume?: (at: number | null) => void,
 *   onResetCredit?: (upstream: string) => Promise<string | null>, onRetry?: () => unknown, onDismiss?: () => void,
 *   taken?: () => LimitTaken | null, onTaken?: (way: LimitTaken | null) => void,
 *   watchResume?: (paint: () => void, back: () => void) => void }} cb
 */
export function limitCard(limit, cb) {
  const now = cb.now || Date.now;
  const at = now();
  const rows = cb.rows();
  const can = { cancel: !!cb.onCancel, resume: !!cb.onResume, credit: !!cb.onResetCredit, retry: !!cb.onRetry };
  const detail = h("pre", { class: "ix-detail hidden" }, [cb.message, cb.detail].filter(Boolean).join("\n\n"));
  const toggle = h("button", { class: "ghost sm ix-keep", type: "button", onclick: () => {
    detail.classList.toggle("hidden");
    toggle.textContent = detail.classList.contains("hidden") ? "Show details" : "Hide details";
  } }, "Show details");
  /** The way under way — a Continue's, whose Cancel stays live, or a Retry's —; null while none is.
   *  @type {"continue" | "retry" | null} */
  let going = null;
  /** The way taken, where the page keeps none for the card: the page keeps it on the turn (`taken`), so the card drawn
   *  again offers none either. @type {LimitTaken | null} */
  let own = null;
  /** The way taken — a press that went, or the page's countdown that fired. @returns {LimitTaken | null} */
  const taken = () => (cb.taken ? cb.taken() : own);
  /** Whether a reset credit has just reset the plan. */
  let credited = false;
  const saidNow = () => limitSaid(limit, { rows, at, now: now(), armed: cb.resumeAt?.() ?? null, taken: taken(), going, credited, can });
  /** A way taken here — or, null, given back — and the card painted as it stands. @param {LimitTaken | null} way */
  const keep = (way) => {
    if (cb.onTaken) cb.onTaken(way);
    else own = way;
    paint();
  };
  /**
   * The button for one group of alternatives: one is named on it; several open a menu of them.
   * @param {import("../lib/limit-ask.js").LimitGroup} g
   */
  const goButton = (g) => {
    // The page holds a countdown armed while it takes the way, and lets it go or gives it back as the way goes: the
    // card leaves it to the page. A way it could not take (false: a turn running in the chat, a message waiting for
    // it) gives the card back as it was; a row of a menu left open, picked once a way is taken or while one is under
    // way, does nothing.
    const go = async (/** @type {AgentRow} */ r) => {
      if (taken() || going) return;
      // A Cancel stays live — the countdown's where one is armed, else the way's own (`onCancel`) —: it stops the way
      // under way, and the card comes back as it stood.
      going = "continue";
      paint();
      const answer = await cb.onContinue?.(r.upstream);
      going = null;
      if (answer !== false) return keep({ by: "continue", said: `${g.went} ${r.name}` });
      paint();
    };
    /** @type {HTMLButtonElement} */
    const b = h("button", {
      class: `${g.primary ? "primary" : "ghost"} sm`,
      type: "button",
      title: g.title,
      onclick: () => {
        if (g.rows.length === 1) return go(g.rows[0]);
        menu(g.rows.map((r) => ({ label: r.name, desc: summaryWords(r, now()), onClick: () => go(r) })), { anchor: b, side: "top", align: "start", width: 320 });
      },
    }, g.label);
    return b;
  };
  const goButtons = cb.onContinue ? limitGroups(limit, rows, at).map(goButton) : [];
  const drawn = saidNow();
  // Armed, it lets go of the countdown; else it arms one.
  const resume = drawn.resume ? h("button", { class: `${drawn.resume.primary ? "primary" : "ghost"} sm`, type: "button", onclick: () => {
    cb.onResume?.((cb.resumeAt?.() ?? null) != null ? null : limit.freeAt);
    paint();
  } }) : null;
  const stop = cb.onCancel ? h("button", { class: "ghost sm hidden", type: "button", title: "Cancel the switch. The chat keeps its model and nothing is sent.", onclick: () => cb.onCancel?.() }, "Cancel") : null;
  // A Retry the page could not send (a turn still running in the chat, the send refused it before it went) leaves the
  // card as it was, its Resume armed; while the send answers, the ways stand down.
  const retry = cb.onRetry ? h("button", { type: "button", onclick: () => {
    if (taken() || going) return;
    /** @param {unknown} went */
    const answered = (went) => {
      going = null;
      if (refused(went)) return paint();
      // The countdown armed is let go too.
      if (cb.resumeAt?.() != null) cb.onResume?.(null);
      keep({ by: "retry", said: "Sent again" });
    };
    const went = cb.onRetry?.();
    if (!(went instanceof Promise)) return answered(went);
    going = "retry";
    paint();
    void went.then(answered, () => answered(false));
  } }, "Retry") : null;
  const { upstream = "", title = "" } = drawn.credit || {};
  const credit = drawn.credit ? h("button", { class: "ghost sm", type: "button", title, onclick: async () => {
    const outcome = await cb.onResetCredit?.(upstream);
    if (outcome !== "reset" && outcome !== "alreadyRedeemed") return;
    // The plan is free now: the countdown has nothing left to wait for, and Retry is the way on.
    credited = true;
    if (cb.resumeAt?.() != null) cb.onResume?.(null);
    paint();
  } }, "Use a reset credit") : null;
  const takenEl = h("span", { class: "ix-limit-taken muted small hidden" });
  const lineEl = drawn.line ? h("span", { class: "ix-limit-line" }) : null;
  const paint = () => {
    const said = saidNow();
    for (const b of [...goButtons, retry, credit]) if (b) b.disabled = said.held;
    resume?.classList.toggle("hidden", !said.resume);
    if (resume && said.resume) {
      resume.textContent = said.resume.label;
      resume.title = said.resume.title;
      resume.disabled = said.resume.held;
    }
    stop?.classList.toggle("hidden", !said.stop);
    credit?.classList.toggle("hidden", !said.credit);
    if (retry) retry.className = `${said.retry?.primary ? "primary" : "ghost"} sm${said.retry ? "" : " hidden"}`;
    takenEl.textContent = said.taken;
    takenEl.classList.toggle("hidden", !said.taken);
    if (lineEl) lineEl.textContent = said.line;
  };
  const el = h("div", { class: "ix-error ix-limit", "data-self": "" },
    h("span", { class: "ix-error-ic", html: ICONS.gauge }),
    h("span", { class: "ix-limit-text" }, h("b", { class: "ix-limit-title" }, drawn.title), lineEl),
    h("div", { class: "ix-limit-ways" },
      ...goButtons,
      resume,
      stop,
      credit,
      retry,
      takenEl,
      h("span", { class: "grow" }),
      toggle,
      cb.onDismiss ? h("button", { class: "ghost sm ix-keep", type: "button", onclick: cb.onDismiss }, "Dismiss") : null),
    detail);
  paint();
  // Only a refused switch can reactivate this card.
  cb.watchResume?.(paint, () => (taken()?.by === "continue" ? keep(null) : paint()));
  // The reset is looked for while the card is on the page: at its time, a minute at most between looks — a card drawn
  // away looks no more.
  const watchReset = () => {
    if (credited || limit.freeAt == null || limit.freeAt <= at) return;
    const wait = limit.freeAt - now();
    if (wait <= 0) return paint();
    const timer = /** @type {any} */ (setTimeout(() => (el.isConnected ? watchReset() : undefined), Math.min(wait, RESET_LOOK_MS)));
    timer?.unref?.();
  };
  watchReset();
  return el;
}
