// @ts-check
// The tail of Filament's next tool answer (checkpoint.js `viaOf`, "tool-answer"; DIVERGENCE next-tool-answer): an agent
// that takes words only once a step ended — Cursor's command-line agent, whose steer cancels the step it is on — hears
// what comes mid-turn after the answer of the next call it makes of Filament's tools. Its turn owes the words here, by
// its chat; the chat's agent's next answer from Filament takes them; the turn's end lets go of what none took. The same
// queue holds what a turn owes its agent's next hook after a call ("hook", DIVERGENCE next-hook: acp-turn.js), which
// hears whether its answer reached the agent (`sent`).

/**
 * What a turn owes its agent's next answer: its words — or what makes them as that answer goes, judged then (the review
 * of bcc37fbb7, sa_ea3782cd) —, `said` once an answer carried them, `dropped` where none did by the turn's end, or they
 * came to nothing as it went.
 * @typedef {{ text: string | (() => string), said?: () => void, dropped?: () => void }} Owed
 */

export function createToolTails() {
  /** @type {Map<string, Owed[]>} */
  const owed = new Map();
  /** What each chat's running turn works out as its agent's next answer goes (`prepare`), by its chat. @type {Map<string, () => Promise<void>>} */
  const steps = new Map();
  return {
    /**
     * What the chat's turn works out as its agent's next answer from Filament goes, ahead of what the answer takes: what
     * only shows then — a file it read that changed since, the errors the language server found in one it wrote — owed
     * here as it is found (`owe`), as the agent's next hook works it out for an agent that takes hooks (acp-turn.js
     * `hookOwed`). One a chat, its running turn's; null lets go of `step`, where it is still the chat's.
     * @param {string} chain @param {(() => Promise<void>) | null} step @param {(() => Promise<void>) | null} [was]
     */
    prepare(chain, step, was = null) {
      if (!chain) return;
      if (step) steps.set(chain, step);
      else if (!was || steps.get(chain) === was) steps.delete(chain);
    },
    /** Whether the chat's turn works something out as its agent's next answer goes (`prepare`). @param {string} chain */
    prepares: (chain) => steps.has(chain),
    /** The chat's turn's step for its agent's next answer (`prepare`), where it has one; its fault takes nothing away. @param {string} chain */
    async ready(chain) {
      try {
        await steps.get(chain)?.();
      } catch {
        // What it could not work out is not said: the answer takes what is owed all the same.
      }
    },
    /**
     * Words for the chat's agent's next answer from Filament. A chat's turn owes them; one owed twice goes twice, in order.
     * @param {string} chain @param {Owed} o
     */
    owe(chain, o) {
      if (!chain || !o.text) return;
      owed.set(chain, [...(owed.get(chain) || []), o]);
    },
    /** Whether words wait for the chat's agent's next answer. @param {string} chain */
    owes: (chain) => !!owed.get(chain)?.length,
    /**
     * The words owed, taken for an answer that goes now: each `said`, or `dropped` where it came to nothing. "" where
     * none is. `sent`: whether the answer reached the agent, where the caller hears it — each is said or dropped then.
     * @param {string} chain @param {Promise<boolean> | null} [sent]
     */
    take(chain, sent = null) {
      const list = owed.get(chain) || [];
      owed.delete(chain);
      /** @type {string[]} */
      const words = [];
      /** @type {Owed[]} */
      const going = [];
      for (const o of list) {
        const text = typeof o.text === "function" ? o.text() : o.text;
        if (!text) {
          o.dropped?.();
          continue;
        }
        words.push(text);
        going.push(o);
      }
      if (sent) void sent.then((ok) => going.forEach((o) => (ok ? o.said?.() : o.dropped?.())));
      else going.forEach((o) => o.said?.());
      return words.join("\n\n");
    },
    /** The turn ended: what no answer carried is let go, each `dropped`. @param {string} chain */
    drop(chain) {
      const list = owed.get(chain) || [];
      owed.delete(chain);
      for (const o of list) o.dropped?.();
    },
  };
}
