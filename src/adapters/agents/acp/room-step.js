// @ts-check
// Room made in the middle of a coding agent's turn, at its chat's line (the owner's of 12-05: "i reduced the
// compaction line to 40% and the context was already over 50% so setting the compaction line to 40% did not compact
// the content"). An agent handed its chat's line as its session opened (Claude Code's auto-compact window, toolset.js
// `claudeCompactWindow`) acts on that one alone until its session opens again: a line moved lower while its turn runs,
// or one under the least window it takes, would wait for the turn's end, where Filament weighs the line before the next
// message. Where the line as it stands is under the point the session makes room at by itself and what the agent holds
// has reached it, the turn is cancelled at its next step (a call ended, none still running: never mid-call), as the
// person's words at the next step are (next-step.js), for an agent whose cancel keeps what the turn did (the catalogue's
// `cancelKeepsWork`, probed: scripts/parity-probe.mjs `lineStep`). The bridge then asks the agent's own compaction in
// the same session and carries the turn on with Filament's word of it (core/relay-words.js `roomWords`): one turn, one
// run, one reply. Words sent while that runs wait for the turn to go on (`idle`), so none reach a prompt the agent's
// cancel or its compaction would drop; words steered into the turn before it make no room until the agent read them
// (`steered`): Claude's adapter drops a steer a cancel finds unread. Never at the end of the call that proposes a plan
// (`switch_mode`, Claude's ExitPlanMode), whose answer a cancel would end, nor at a call inside one of the agent's own
// tasks, which runs beside the turn's thread; and once room was made, not again until the agent said what it holds
// after it, so a count from before the compaction never makes room twice. The compaction is the line's, not one the
// person asked for: its events lose the `manual` its agent says of a `/compact`, so the record says it compacted at the
// line. Room that leaves the agent holding half the line or more (`ROOM_LEFT`) is the last made in the turn: another
// would come after little work, and the next after less, each a whole pass of the agent's over its context.

import { echoOf } from "./queued.js";

/**
 * The share of the line a compaction must leave free for the turn to make room again: what the agent holds after it at
 * this share or more ends room for the turn, and Filament weighs the line again before the next message.
 */
export const ROOM_LEFT = 0.5;

/**
 * @param {{ cancel: () => void, running: () => boolean, due: () => boolean }} o  `cancel`: the turn's cancel, sent to
 *   the agent; `running`: whether a call of the turn still runs; `due`: whether room is owed now (the line as it
 *   stands, what the agent holds, and nothing of the person's on its way to the agent)
 */
export function createRoomStep({ cancel, running, due }) {
  /** The turn was cancelled to make room, and the bridge has not taken it up yet. */
  let cut = false;
  /** No more room is made in this turn: what was made left the agent past the line, or none could be made. */
  let done = false;
  /**
   * Words steered into the running turn that the agent has not read yet (its echo of them says it did: Claude Code's
   * raw user message, word for word, once the running call ended, as probed offline on its adapter 0.114.0,
   * scripts/parity-probe.mjs `steerEcho`), in the order they went: no room is made while any waits.
   * @type {{ text: string, pictures: number }[]}
   */
  const unread = [];
  /**
   * The agent said what it holds since room was last made: until it does, what `due` weighs is its count from before the
   * compaction, and no room is made on it.
   */
  let counted = true;
  /** While room is made, from the cancel until the turn goes on: words sent meanwhile wait for `go`. */
  /** @type {{ wait: Promise<void>, go: () => void } | null} */
  let making = null;
  /**
   * The compaction the agent said while room was made, its events merged: its state, its figures, its error, and what
   * the agent said it holds once it completed (`held`), which stands in where its figures never come.
   * @type {Record<string, any> | null}
   */
  let said = null;
  return {
    /**
     * The turn's event sink, watched: a call of the turn's own thread (no sub-agent's, whether an ACP session of its own
     * or a call inside one of the agent's own tasks, nor the one that proposes a plan) that ends with none still running
     * is the step room is made at, where it is owed then, the agent read every word steered in, and it said what it
     * holds since room was last made. The agent's echo of words steered in (its raw user message) says it read them.
     * @param {(ev: any) => any} onEvent @returns {(ev: any) => any}
     */
    watch(onEvent) {
      return (ev) => {
        if (making && ev?.type === "compaction" && !ev.subagent) {
          const { manual: _asked, ...own } = ev;
          said = { ...said, ...own };
          return onEvent(own);
        }
        if (ev?.type === "usage" && !ev.subagent && Number(ev.usage?.used) > 0 && (!making || said?.state === "completed")) {
          counted = true;
          if (making) said = { ...said, held: Number(ev.usage.used) };
        }
        const echo = unread.length && ev?.type === "raw" ? echoOf(ev.message) : null;
        if (echo) {
          const i = unread.findIndex((w) => w.text === echo.text && (echo.text || w.pictures === echo.pictures));
          if (i >= 0) unread.splice(i, 1);
        }
        const r = onEvent(ev);
        const step = ev?.type === "tool" && !ev.subagent && !ev.parentToolCallId && ev.kind !== "switch_mode" && (ev.status === "completed" || ev.status === "failed");
        if (step && !cut && !done && !making && counted && !unread.length && !running() && due()) {
          cut = true;
          counted = false;
          said = null;
          /** @type {() => void} */
          let go = () => {};
          making = { wait: new Promise((r) => (go = r)), go };
          cancel();
        }
        return r;
      };
    },
    /**
     * Words steered into the running turn as they go: unread until the agent's echo of them. → what lets them go where
     * the agent did not take them in.
     * @param {string} text @param {number} [pictures] @returns {() => void}
     */
    steered(text, pictures = 0) {
      const words = String(text).trim();
      const w = { text: words, pictures: words ? 0 : pictures };
      unread.push(w);
      return () => {
        const i = unread.indexOf(w);
        if (i >= 0) unread.splice(i, 1);
      };
    },
    /** The compaction the agent said while room was made, or null where it said none. */
    made() {
      return said;
    },
    /** Whether the turn was cancelled to make room: true once, as the bridge takes it up. */
    take() {
      if (!cut) return false;
      cut = false;
      return true;
    },
    /** No more room is made in this turn. */
    stop() {
      done = true;
    },
    /** The turn went on after the room made, or ended: words held meanwhile go. */
    went() {
      making?.go();
      making = null;
    },
    /** Settles once no room is being made. @returns {Promise<void>} */
    idle() {
      return making ? making.wait : Promise.resolve();
    },
  };
}
