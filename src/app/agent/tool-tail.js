// @ts-check
// The tail of Filament's next tool answer (checkpoint.js `viaOf`, "tool-answer"; DIVERGENCE next-tool-answer): an agent
// that takes words only once a step ended — Cursor's command-line agent, whose steer cancels the step it is on — hears
// what comes mid-turn after the answer of the next call it makes of Filament's tools. Its turn owes the words here, by
// its chat — a sub-agent's by the sub-agent too (`tailOf`); that agent's next answer from Filament takes them; the
// turn's end lets go of what none took. The same
// queue holds what a turn owes its agent's next hook after a call ("hook", DIVERGENCE next-hook: acp-turn.js), which
// hears whether its answer reached the agent (`sent`).

/**
 * What a turn owes its agent's next answer: its words — or what makes them as that answer goes, judged then (the review
 * of bcc37fbb7, sa_ea3782cd) —, `said` once an answer carried them, `dropped` where none did by the turn's end, or they
 * came to nothing as it went.
 * @typedef {{ text: string | (() => string), said?: () => void, dropped?: () => void }} Owed
 */

/** The line that ends words cut to one answer's room (`cutWords`). */
export const CUT_LINE = "[Filament: the rest of these words comes with your next step.]";
/** The line that heads the rest of them. */
export const REST_LINE = "[Filament: the rest of the words from your last step.]";

/**
 * Words cut to the room of one answer that carries them whole — `most` bytes of UTF-8, which are never fewer than the
 * characters an agent counts (t-hook-cap: past its room, Claude Code shows a hook's words' first 2 KB, Codex their head
 * and tail, each the whole in a file of its own) —: `now`, as many as fit with CUT_LINE after them, ended where a block
 * ends, else a line, keeping half the room at least, else where the room ends; `rest`, the others under REST_LINE, for
 * the next answer, which cuts them again where they still run past it. Every word goes once. Words that fit, or no
 * room (`most` 0 or null), are `now` whole.
 * @param {string} text @param {number | null | undefined} most
 * @returns {{ now: string, rest: string }}
 */
export function cutWords(text, most) {
  const size = (/** @type {string} */ s) => Buffer.byteLength(s, "utf8");
  if (!most || size(text) <= most) return { now: text, rest: "" };
  const room = Math.max(0, most - size(`\n\n${CUT_LINE}`));
  // The longest head that fits, by its characters.
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (size(text.slice(0, mid)) <= room) lo = mid;
    else hi = mid - 1;
  }
  // Never between the halves of a character outside the BMP.
  if (lo > 0 && /[\uD800-\uDBFF]/.test(text[lo - 1])) lo--;
  const head = text.slice(0, lo);
  const block = head.lastIndexOf("\n\n");
  const line = head.lastIndexOf("\n");
  const at = block > 0 && block >= lo / 2 ? block : line > 0 && line >= lo / 2 ? line : lo;
  return { now: `${text.slice(0, at).trimEnd()}\n\n${CUT_LINE}`, rest: `${REST_LINE}\n\n${text.slice(at).replace(/^\n+/, "")}` };
}

/**
 * Whose tail it is, as a turn owes it and a call's answer takes it: the chat's own agent's, by its chat; a sub-agent of
 * Filament's that runs on a coding agent, by its chat and its own id — its words are its own turn's, never the chat's
 * agent's, nor another sub-agent's of the chat.
 * @param {string} chain @param {string | null} [sub]  the sub-agent's id
 */
export const tailOf = (chain, sub = null) => (sub ? `${chain}\nsubagent:${sub}` : chain);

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
     * `ahead`: before what is owed already — the rest of words an answer could carry only part of (`cutWords`).
     * @param {string} chain @param {Owed} o @param {boolean} [ahead]
     */
    owe(chain, o, ahead = false) {
      if (!chain || !o.text) return;
      const list = owed.get(chain) || [];
      owed.set(chain, ahead ? [o, ...list] : [...list, o]);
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
