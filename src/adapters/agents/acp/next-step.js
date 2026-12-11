// @ts-check
// The person's words at a coding agent's next step (HarnessV3-ACP AC-D6, AC3-1's next-step tier): for an agent that
// takes no words into its running turn but keeps what a turn it cancels did, as a drive saw (the catalogue's
// `cancelKeepsWorkFrom`: Grok Build / Cursor from 2.0; Cursor's retired CLI first, AC3's drive C6). The words wait for
// a call of the turn to end with none still running; the turn is cancelled there, and they go as the prompt that
// carries it on — the same turn, one run, one reply. Never mid-call, never mid-sentence: a turn that ends first, or is
// stopped, hands them back, and they go as the next message. Filament's own words — another agent's report, its
// envelope's line — go the same way, said as Filament's (the nudge map of 11-10: they went in as "The person sent
// this"), in the prompt core/relay-words.js `carryOnPrompt` writes, which the parity judge reads back by the same
// module.

/** @typedef {import("../../../core/relay-words.js").SentBy} SentBy */

/**
 * @param {{ cancel: () => void, running: () => boolean }} o  `cancel`: the turn's cancel, sent to the agent;
 *   `running`: whether a call of the turn still runs
 */
export function createNextStep({ cancel, running }) {
  /**
   * The words waiting for the turn's next step, in the order they were sent, and how each one's wait ends: a second
   * send never takes the first's place (the nudge map of 11-10 — the first's words were lost, its wait never ended).
   * @type {{ text: string, by: SentBy, took: (yes: boolean) => void }[]}
   */
  let waiting = [];
  /** The turn was cancelled for the words waiting. */
  let cancelled = false;
  /** The turn is over: words sent now go as the next message. */
  let over = false;
  return {
    /**
     * Words for the turn, as the run sends them, each waiting behind those before it: true once they go in as the
     * turn's next prompt, false where the turn ends first (a stop among its ends). `by`: whose they are.
     * @param {string} text @param {SentBy} [by] @returns {Promise<boolean>}
     */
    send(text, by = "person") {
      if (over) return Promise.resolve(false);
      return new Promise((took) => void waiting.push({ text: String(text), by: by === "filament" ? "filament" : "person", took }));
    },
    /**
     * The turn's event sink, watched: a call that ends with none still running is the step the words wait for.
     * @param {(ev: any) => any} onEvent @returns {(ev: any) => any}
     */
    watch(onEvent) {
      return (ev) => {
        const r = onEvent(ev);
        if (ev?.type === "tool" && (ev.status === "completed" || ev.status === "failed") && waiting.length && !cancelled && !running()) {
          cancelled = true;
          cancel();
        }
        return r;
      };
    },
    /**
     * The words the turn was cancelled for, every one sent by now in its order, as they go in as its next prompt
     * (core/relay-words.js `carryOnPrompt`); null where it was cancelled for none.
     * @returns {{ text: string, by: SentBy }[] | null}
     */
    take() {
      if (!cancelled || !waiting.length) return null;
      const went = waiting;
      waiting = [];
      cancelled = false;
      for (const w of went) w.took(true);
      return went.map(({ text, by }) => ({ text, by }));
    },
    /** The turn is over: words still waiting go as the next message. */
    end() {
      over = true;
      for (const w of waiting) w.took(false);
      waiting = [];
    },
  };
}
