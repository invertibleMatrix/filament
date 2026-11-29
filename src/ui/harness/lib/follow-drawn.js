// @ts-check
// A row the transcript drew, following a store while it stands in the document. A running turn rebuilds its rounds' rows
// on every run event and a chat's switch draws its turns again whole, while a store may stay quiet the whole time: a row
// that let go of its store only when the store next spoke kept itself — and the whole drawing it hangs in — until then.
// Each new follower, of any store, lets go of the rows the drawings before it replaced: seen in the document once, out
// of it now. A row drawn into the one on the page (dom.js `morph`) is never in the document: the row that stands
// follows for it, and it lets go once that draw is done. A row set aside (dom.js `isAside`: the chat drawn just before
// the one on screen, kept to be shown again) follows on, deaf: the stores speak for the chat on screen, and it hears the
// change it missed once it is back (`catchUp`).
import { isAside, standing } from "../../lib/dom.js";

/** @type {Set<{ row: Element, seen: boolean, missed: boolean, hear: () => void, settle: () => void }>} */
const following = new Set();
/** Whether a follower's row has done: drawn into another, or out of the document after it was seen. @param {{ row: Element, seen: boolean }} f */
const done = (f) => standing(f.row) !== f.row || (!f.row.isConnected && f.seen);
const sweep = () => {
  for (const f of following) {
    if (done(f)) f.settle();
    else if (f.row.isConnected) f.seen = true;
  }
};

/**
 * `row` hears `watch`'s store through `onChange` until the stop it returns is called, or until it has left the
 * document, or was drawn into the row on the page — `gone` hears that: at the next row drawn, or when the store next
 * speaks, whichever comes first. Set aside, it hears nothing until it is back (`catchUp`).
 * @param {Element} row @param {(fn: () => void) => () => void} watch  the store's subscribe, which returns its own stop
 * @param {() => void} onChange @param {() => void} [gone]
 * @returns {() => void} the stop
 */
export function followWhileDrawn(row, watch, onChange, gone = () => {}) {
  const f = { row, seen: false, missed: false, hear: onChange, settle: () => { stop(); gone(); } };
  const unwatch = watch(() => {
    if (done(f)) return f.settle();
    // Drawn now, it is seen — a row placed after its own sweep ran is seen here first.
    if (row.isConnected) f.seen = true;
    if (isAside(row)) return void (f.missed = true);
    onChange();
  });
  const stop = () => {
    unwatch();
    following.delete(f);
  };
  following.add(f);
  // Once the task that built the row has placed it (and dropped the rows it replaces).
  queueMicrotask(sweep);
  return stop;
}

/** What waits for a row set aside to be back on the page, by its row (`whenBack`). @type {Map<Element, (() => void)[]>} */
const owedBack = new Map();

/** `fn` once `row`, set aside now, is back on the page (`catchUp`); never, where it leaves the document first.
 *  @param {Element} row @param {() => void} fn */
export function whenBack(row, fn) {
  owedBack.set(row, [...(owedBack.get(row) || []), fn]);
}

/** The rows back on the page from aside hear the change they missed there, and what waited for them runs: asked once
 *  they are placed again. One that left the document instead is owed nothing. */
export function catchUp() {
  for (const f of [...following]) {
    if (!f.missed || !f.row.isConnected || isAside(f.row)) continue;
    f.missed = false;
    f.hear();
  }
  for (const [row, fns] of [...owedBack]) {
    if (row.isConnected && isAside(row)) continue;
    owedBack.delete(row);
    if (row.isConnected) for (const fn of fns) fn();
  }
}
