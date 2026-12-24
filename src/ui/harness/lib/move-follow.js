// @ts-check
// The chat on screen as it moves between machines, still on screen once it has moved: gone to another machine, its live
// chat there takes the place of the copy left here; come to this one, the chat here takes the place of that machine's
// view. One opened by its copy as its machine did not answer opens there once it does. One the person looked away from
// is left where it is, and so is a move this page saw nothing of but its end.
import { endsOf, isUnderWay } from "./move-on.js";

/**
 * @param {{ here: () => string, there: () => { machine: string, chain: string | null } | null, openThere: (chain: string) => boolean, openHere: (chain: string) => void }} o
 *   `here`: this machine's chat on screen, "" with none; `there`: another machine's shown in place; `openThere`: a chat
 *   opened on the machine it went to, false while that machine's list does not hold it yet; `openHere`: one opened here
 */
export function createMoveFollow(o) {
  /** The moves seen under way, by their transfer. @type {Set<string>} */
  const going = new Set();
  /** The chat to open on its machine, on screen by its copy here until then; "" with none. */
  let waits = "";
  /** Once more, as what the other machines hold moved. */
  const look = () => {
    if (waits && (o.here() !== waits || o.openThere(waits))) waits = "";
  };
  return {
    look,
    /** A chat was asked for whose machine does not answer now: its copy here is what opens. @param {string} chain */
    asked: (chain) => void (waits = chain),
    /** The copy here is what is asked for, whatever its machine says. */
    stays: () => void (waits = ""),
    /** A move as it is said, at each step of it. @param {any} move */
    heard(move) {
      if (isUnderWay(move)) return void going.add(move.transfer);
      if (!going.delete(move.transfer) || move.state !== "done") return;
      const { other, comes } = endsOf(move);
      const goes = (/** @type {string | null | undefined} */ chain) => !!chain && (move.chats || []).map(String).includes(chain);
      if (comes) {
        const at = o.there();
        if (at?.chain && goes(at.chain) && at.machine === String(other.id).toLowerCase()) o.openHere(at.chain);
      } else if (goes(o.here())) {
        waits = o.here();
        look();
      }
    },
  };
}
