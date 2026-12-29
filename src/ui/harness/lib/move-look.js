// @ts-check
// What would go of a chat to one machine, as a page reads it before the person says yes: asked for, asked anew with what
// they chose since, followed by the events feed as it is read, and the yes itself, by the print of what was shown. The
// sheet (move-on-sheet.js) has one for each machine picked, the card of an agent's offer (conversation/move-offer.js) one.
// Read and never begun, a move ends with what showed it (`end`); a yes on its way stands without it.
import { isUnderWay } from "./move-on.js";

/** Whether a move goes on by the person's yes, or went. @param {any} move */
const isGoing = (move) => isUnderWay(move) || move?.state === "done";

/**
 * What stands of it: its move, what the person chose for it — `folders`, those made again there it named, in the order
 * they came —, what came of the last read or yes (`words`), and what is said once the next one stands (`then`). `branch`:
 * a new one's name; `way`: how its project comes to a clone of it there, "" for the way that suits; `typed`, `named`: a folder, a branch they are typing; `asking`: a look is on its way there, and
 * `anew`, another goes after it, with what they chose since; `reads`: how many reads were begun, so an answer a newer one
 * overtook is not taken for it; `pressing`: the yes is on its way; `unbranched`: why the
 * branch asked for is asked for no more.
 * @typedef {{ machine: string, transfer: string, folder: string, branch: string, way: import("./move-on.js").Way | "", typed: string | null, named: string | null, take: Set<string>, folders: Map<string, import("./move-on.js").Unsent>, summary: boolean, move: any, words: string, then: string, asking: boolean, anew: boolean, reads: number, pressing: boolean, unbranched: string }} Look
 */

/**
 * @param {{ chat: string, machine: string, comes?: boolean, branch?: string, calls: import("./move-on.js").MoveCalls, newTransfer: () => string, paint: () => void, onGoing: (move: any) => void }} o
 *   `comes`: that machine has the chat, which is to continue here; `paint`: something of it changed; `onGoing`: the move, once it is on its way
 */
export function moveLook({ chat, machine, comes = false, branch = "", calls, newTransfer, paint, onGoing }) {
  /** @type {Look} */
  const l = { machine, transfer: newTransfer(), folder: "", branch, way: "", typed: null, named: null, take: new Set(), folders: new Map(), summary: true, move: null, words: "", then: "", asking: false, anew: false, reads: 0, pressing: false, unbranched: "" };
  /** The project that machine has already, as it was last read. */
  let had = "";
  /** The last ask did not reach that machine, or was refused: what stands there is not what the person chose since. */
  let missed = false;
  /** The read whose answer is on its way; 0 for none. */
  let under = 0;
  /** It is shown no more, or went. */
  let gone = false;
  let taken = false;
  /** What was only looked at ends, here and there. */
  const letGo = () => void calls.cancel({ machine, transfer: l.transfer, comes }).catch(() => {});
  /** It says all it has to: its sheet, read as it stands. */
  const isRead = () => !l.asking && l.move?.state === "asked" && !!l.move.sheet;
  /** The person's yes is taken: the move goes on without what showed it. @param {any} move */
  const went = (move) => {
    if (taken) return;
    gone = taken = true;
    onGoing(move);
  };
  /** What was read is kept no more: it is read again as a move of its own. */
  const lapsed = () => void Object.assign(l, { move: null, transfer: newTransfer(), words: "What was read here is too old to go by. Read it again." });

  /** What stands of it, by the server's word. @returns {Promise<void>} */
  async function read() {
    if (l.asking || gone) return; // it is read as that look was taken
    const n = under = ++l.reads;
    try {
      const move = await calls.get(l.transfer);
      if (n !== l.reads || gone) return;
      if (isGoing(move)) return went(move);
      l.move = move;
      had = move.sheet?.clone?.folder ?? had;
      l.words = move.state === "failed" ? String(move.error?.words || move.error || "It could not be read") : "";
      if (move.state === "cancelled") lapsed();
      // Read for a folder, or a machine, that takes no new branch: none is asked for.
      if (l.branch && move.state === "asked" && move.sheet?.there && !move.sheet.branch) {
        l.branch = "";
        l.unbranched = move.sheet.blockers.find((/** @type {any} */ b) => b.code === "BRANCH")?.words ?? "";
        return void look();
      }
    } catch (e) {
      if (n !== l.reads || gone) return;
      if (/** @type {any} */ (e)?.status === 404) lapsed();
      else l.words = String(/** @type {any} */ (e)?.message || e);
    } finally {
      if (n === under) under = 0;
    }
    paint();
  }
  /** Asks for it, with what the person chose. @returns {Promise<void>} */
  async function look() {
    l.words = l.then = "";
    l.move = { ...l.move, here: comes, state: "look", progress: null };
    l.anew = true;
    l.reads++;
    const before = l.asking;
    l.asking = true;
    paint();
    // One at a time: two on their way at once are taken in any order, and the older one's choices could stand.
    if (before) return;
    while (l.anew && !gone) {
      l.anew = false;
      l.words = "";
      await calls[comes ? "here" : "look"]({ machine, chat, transfer: l.transfer, folder: l.folder, take: [...l.take], leave: [], branch: l.branch, way: l.way }).catch((/** @type {any} */ e) => void (l.words = String(e?.message || e)));
    }
    l.asking = false;
    missed = !!l.words;
    if (!missed) return read();
    if (!gone) paint();
  }
  /** What they typed is taken: whether it is another folder or branch than it was read for, which is then read anew. */
  function typedIn() {
    const { folder } = l.move.sheet.there;
    const [to, name] = [l.typed?.trim() ?? folder, l.named?.trim() ?? l.branch];
    l.typed = l.named = null;
    if (to === folder && name === l.branch) return false;
    if (to !== folder) l.folder = to;
    // Another folder than the one that is there: how it comes to it is weighed anew.
    if (to !== folder && l.way === "in") l.way = "";
    l.branch = name;
    void look();
    return true;
  }
  /** Where that machine has the project already, the way the person picks. @param {import("./move-on.js").Way} way */
  function pick(way) {
    l.way = way;
    l.typed = null;
    l.folder = way === "copy" ? "" : had;
    void look();
  }
  /** The person's yes to what is shown. */
  async function go() {
    if (!isRead() || l.pressing || gone) return;
    // What a field says is what the yes is to: one typed and not read for yet is read first.
    if ((l.typed ?? l.named) != null && typedIn()) return;
    l.pressing = true;
    paint();
    try {
      went(await calls.go(l.transfer, { print: l.move.print, summary: l.summary, ...(comes ? { folder: l.move.sheet.there.folder } : {}) }));
    } catch (e) {
      const err = /** @type {any} */ (e);
      // Its answer was lost or late, not the yes: the move says itself that it goes.
      const now = err?.status ? null : await calls.get(l.transfer).catch(() => null);
      if (isGoing(now)) return went(now);
      l.pressing = false;
      if (gone) return letGo();
      // What goes changed since this was read: it is read anew, and shown before it is asked again.
      if (err?.body?.changed) {
        l.then = `What would ${comes ? "come" : "go"} changed since you looked: this is how it stands now.`;
        return void read();
      }
      if (err?.status === 404) lapsed();
      else l.words = String(err?.message || err);
      paint();
    }
  }
  return Object.assign(l, {
    isRead, look, typedIn, pick, go,
    /** A word of the events feed. @param {any} msg */
    heard(msg) {
      if (msg?.type === "hello") return void (missed || read());
      if (msg?.type !== "chat-move" || msg.move?.transfer !== l.transfer || gone) return;
      if (isGoing(msg.move)) return went(msg.move);
      // What came of a yes on its way is that yes's answer to say.
      if (l.pressing || missed) return;
      if (msg.move.state !== "look") return void read();
      l.move = { ...l.move, state: "look", progress: msg.move.progress };
      paint();
    },
    /** How a look goes, asked now and then where no feed tells of it. */
    poll() {
      if (l.move?.state === "look" && !under && !missed) void read();
    },
    /** It is shown no more. A yes on its way is the person's all the same: its answer says whether it went. */
    end() {
      if (gone) return;
      gone = true;
      if (!l.pressing) letGo();
    },
  });
}
/** @typedef {ReturnType<typeof moveLook>} MoveLook */
