// @ts-check
// The chat on screen as it moves between machines, still on screen once it has moved: gone to another machine, its live
// chat there takes the place of the copy left here; come to this one, the chat here takes the place of that machine's
// view. One opened by its copy as its machine did not answer opens there once it does. Nobody pressed for it as it
// happens, so it waits while the person is at something it would cover — another of the chat's views, words further up,
// a field of a pane —, and one they looked away from is left where it is, as is a move this page saw only the end of.
import { endsOf, isUnderWay } from "./move-on.js";

/** How soon it is looked at again, held by what the person is at, or by the app that shows another page now. */
export const AGAIN_MS = 1000;

/** What takes words: a field, and a terminal's or an editor's own. */
const FIELD = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";
/**
 * Whether the person is at a field of the chat's column other than its message box: a pane's terminal, an editor, a
 * thread's box. @param {any} doc @param {any} column @param {any} box
 */
export function atField(doc, column, box) {
  const el = doc?.activeElement;
  return !!el && !!column?.contains?.(el) && !box?.contains?.(el) && !!el.matches?.(FIELD);
}

/**
 * @param {{ here: () => { chain: string, free: boolean } | null, there: () => { machine: string, chain: string | null, free: boolean } | null,
 *   openThere: (chain: string) => Promise<boolean> | null, openHere: (chain: string) => void, later?: (fn: () => void) => void }} o
 *   `here`: this machine's chat on screen; `there`: another machine's shown in place, `free`: with nothing in use that
 *   the other would cover; `openThere`: a chat shown in place on the machine it went to, and whether it shows — null
 *   while that machine's list does not hold it yet, or it does not answer; `openHere`: one opened here
 */
export function createMoveFollow(o) {
  const later = o.later || ((fn) => void setTimeout(fn, AGAIN_MS));
  /** The moves seen under way, by their transfer. @type {Set<string>} */
  const going = new Set();
  /** The chat to show where it is now, on screen until then by its copy here, or by the view of the machine it left (`from`). @type {{ chain: string, from: string } | null} */
  let next = null;
  let asking = false;
  let waiting = false;
  const again = () => {
    if (waiting) return;
    waiting = true;
    later(() => {
      waiting = false;
      look();
    });
  };
  /** Once more, as what the other machines hold, or this computer's list, moved. */
  function look() {
    if (!next || asking) return;
    const to = next;
    const there = to.from ? o.there() : null;
    const on = to.from ? (there?.machine === to.from ? there : null) : o.here();
    if (on?.chain !== to.chain) return void (next = null);
    if (!on.free) return again();
    if (to.from) {
      next = null;
      return o.openHere(to.chain);
    }
    const shows = o.openThere(to.chain);
    if (!shows) return;
    asking = true;
    void shows.catch(() => false).then((ok) => {
      asking = false;
      if (next !== to) return look();
      if (ok) next = null;
      else again();
    });
  }
  return {
    look,
    /** A chat was asked for whose machine does not answer now: its copy here is what opens. @param {string} chain */
    asked: (chain) => void (next = { chain, from: "" }),
    /** The copy here is what is asked for, whatever its machine says. */
    stays: () => void (next = null),
    /** A move as it is said, at each step of it. @param {any} move */
    heard(move) {
      if (isUnderWay(move)) return void going.add(move.transfer);
      if (!going.delete(move.transfer) || move.state !== "done") return;
      const { other, comes } = endsOf(move);
      const on = comes ? o.there() : o.here();
      if (!on?.chain || !(move.chats || []).map(String).includes(on.chain)) return;
      const from = comes ? String(other.id).toLowerCase() : "";
      if (from && /** @type {any} */ (on).machine !== from) return;
      next = { chain: on.chain, from };
      look();
    },
  };
}
