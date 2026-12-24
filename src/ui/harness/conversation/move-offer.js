// @ts-check
// The chat's move to another machine as its agent offered it (app/move-offer.js), on a card under the reply: where to,
// what goes and what is left out, read as the card is first drawn, and Move, the person's yes to just that — the server
// checks it again by the print of what was shown. Details… opens the whole sheet (move-on-sheet.js); Not now puts the
// offer away. A window that sits at the machine the chat is to come to asks for it from there instead: Continue here….
// What goes is read by itself under a reply just made; under one of long ago, at the person's press: a big project is
// read through on both machines for it.
import { h } from "../../lib/dom.js";
import { icon } from "../lib/icons.js";
import { offerWords, readingWords } from "../lib/move-on.js";
import { button } from "../lib/ui.js";

/** How long after its reply a card reads what goes by itself: as long as the server keeps a sheet nobody answered. */
const READS_FOR_MS = 60 * 60_000;

/**
 * What the page does for one: `reach`, how the machine is reached — among those this page can move a chat to, or it is
 * the one this window is on, or neither —; `look`, what would go there, read; the rest its presses. `reads`: whether the
 * page may ask at all, which a view-only device's may not.
 * @typedef {{ reads: boolean, reach: (id: string) => Promise<{ to?: { id: string, name: string }, here?: boolean }>,
 *   look: (o: { machine: string, branch: string, paint: () => void }) => import("../lib/move-look.js").MoveLook & { off: () => void },
 *   onDetails: (machine: string, branch: string) => void, onHere: () => void, onNotNow: () => void }} OfferActs
 * @typedef {{ el?: HTMLElement, end?: () => void }} OfferKept  on the turn: the card, drawn once and painted by itself
 */

/**
 * The card, or null where the turn offers none that stands: it ended, was not stopped, and the person wrote nothing since.
 * @param {{ moveOffer?: { to: { id: string, name: string }, branch?: string } | null, status?: string, stopped?: unknown, cutOff?: boolean, past?: boolean, startedAt?: number, endedAt?: number }} turn
 * @param {boolean} stands @param {OfferActs | null} on @param {OfferKept} kept
 */
export function moveOfferEl(turn, stands, on, kept) {
  const ended = turn.status === "done" || turn.status === "error" || (turn.status === "open" && turn.cutOff === true);
  if (!turn.moveOffer || !stands || !on || !ended || turn.stopped) {
    kept.end?.();
    kept.el = kept.end = undefined;
    return null;
  }
  // One read back that never came to its end — it failed, or Filament stopped under it — is as old as its beginning.
  const at = turn.endedAt || (turn.past ? turn.startedAt || 0 : Date.now());
  return (kept.el ??= card(turn.moveOffer, on, kept, Date.now() - at < READS_FOR_MS));
}

/** @param {{ to: { id: string, name: string }, branch?: string }} offer @param {OfferActs} on @param {OfferKept} kept @param {boolean} fresh @returns {HTMLElement} */
function card({ to, branch = "" }, on, kept, fresh) {
  /** @type {ReturnType<OfferActs["look"]> | null} */
  let l = null;
  let gone = false;
  const what = h("div", { class: "move-offer-what", role: "status" });
  const acts = h("div", { class: "tpo-row", "data-writes": "" });
  const el = h("div", { class: "turn-offer turn-plan-offer move-offer", "data-self": "" },
    h("div", { class: "tpo-head" }, h("span", { class: "zc-btn-ic", html: icon("laptop") }), h("span", { class: "tpo-title" }, `Continue this chat on ${to.name}?`)), what, acts);
  /** @param {string} label @param {() => void} onClick @param {{ variant?: "default" | "outline" | "ghost", disabled?: boolean }} [o] */
  const press = (label, onClick, { variant = "ghost", disabled = false } = {}) => button({ label, size: "sm", variant, disabled, onClick });
  const notNow = () => press("Not now", on.onNotNow);
  const details = () => press("Details…", () => on.onDetails(to.id, l?.branch ?? branch), { variant: "outline" });
  /** @param {{ words: string, as?: "" | "wait" | "err" }[]} lines @param {(HTMLElement | null)[]} presses */
  const show = (lines, presses) => {
    what.replaceChildren(...lines.filter((x) => x.words).map((x) => h("p", { class: `turn-offer-why${x.as === "err" ? " is-err" : ""}` }, x.as === "wait" ? h("span", { class: "mv-wait-spin", "aria-hidden": "true", html: icon("loader") }) : null, x.words)));
    acts.replaceChildren(.../** @type {HTMLElement[]} */ (presses.filter(Boolean)));
  };
  const paint = () => {
    if (gone || !l) return;
    const s = l.isRead() ? l.move.sheet : null;
    if (l.words) return show([...(s ? offerWords(l.move) : []), { words: l.words, as: "err" }], [s ? move() : press("Read it again", () => void l?.look(), { variant: "outline" }), details(), notNow()]);
    if (!s) return show([{ words: readingWords(l.move), as: "wait" }], [press("Move", () => {}, { variant: "default", disabled: true }), details(), notNow()]);
    if (l.pressing) return show([...offerWords(l.move), { words: `Asking ${to.name}…`, as: "wait" }], [press("Move", () => {}, { variant: "default", disabled: true })]);
    // What the person or the agent asked for and that machine or project does not take is said, never passed over.
    show([...offerWords(l.move), { words: l.unbranched ? `No new branch is made: ${l.unbranched}.` : "" }, { words: l.then }], [move(), details(), notNow()]);
  };
  const move = () => press("Move", () => void l?.go(), { variant: "default", disabled: !l?.move.sheet.there || l.move.sheet.blockers.length > 0 });
  kept.end = () => {
    gone = true;
    l?.off();
    l?.end();
  };
  const read = () => {
    show([{ words: `Looking for ${to.name}…`, as: "wait" }], [notNow()]);
    void on.reach(to.id).then((r) => {
      if (gone) return;
      if (r.here) return show([{ words: `That is the computer you are at. The chat comes to it with a copy of its project${branch ? `, on the new branch ${branch} once you name it there` : ""}, and the chat here is then read only.` }], [press("Continue here…", on.onHere, { variant: "default" }), notNow()]);
      if (!r.to) return show([{ words: `Nothing here reaches ${to.name}. Sit down at it and choose Continue here… from this chat's menu there, or pair the two in Settings › Remote access.`, as: "err" }], [press("Pick a machine…", () => on.onDetails("", branch), { variant: "outline" }), notNow()]);
      l = on.look({ machine: r.to.id, branch, paint });
      void l.look();
    }, (e) => void (gone || show([{ words: String(e?.message || e), as: "err" }], [details(), notNow()])));
  };
  const goes = "A copy of its project goes with it, and the chat here is then read only.";
  if (!on.reads) show([{ words: `${goes} It moves once somebody with full access here presses Move.` }], []);
  else if (fresh) read();
  else show([{ words: goes }], [press("Read what would go", read, { variant: "outline" }), details(), notNow()]);
  return el;
}
