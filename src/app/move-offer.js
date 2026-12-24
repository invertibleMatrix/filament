// @ts-check
// A chat's move to another machine as its own agent offers it (agent/thread-tool.js, action `move`): never made here.
// The offer stands on the turn that runs, and the page draws it as a card under the reply, whose Move is the person's
// yes to what the card read (ui/harness/conversation/move-offer.js): what a file or a page told the agent moves nothing.

/** @typedef {{ to: { id: string, name: string }, branch?: string }} MoveOffer  `branch`: a new one there, by its name */

const refused = (/** @type {string} */ words) => Object.assign(new Error(words), { status: 409 });

/**
 * @param {{ own: () => { id: string, name: string }, known: () => { id: string, name: string }[], mayGo: (chat: string, branch: string) => Promise<string>,
 *   mark: (chat: string, offer: MoveOffer) => string, unmark: (chat: string) => boolean, told: (chat: string, offer: MoveOffer | null) => void }} o
 *   `known`: the machines a chat of this one can go on on, by every name any of its lists has for one, the person's own
 *   first; `mayGo`: why this chat goes nowhere, or on no such branch, in words, "" where nothing is in its way; `mark`:
 *   the offer kept on the turn that runs; `unmark`: the chat's taken off, whether one stood; `told`: the page
 */
export function createMoveOffers({ own, known, mayGo, mark, unmark, told }) {
  /** The machine the agent names, as the person says it: by its id or name, else the one alone that has the words in its name. @param {string} asked */
  const machineOf = (asked) => {
    const want = asked.trim().replace(/^(?:my|the)\s+/i, "").toLowerCase();
    const here = own();
    /** @type {Map<string, { id: string, name: string, names: string[] }>} */
    const all = new Map();
    for (const { id, name } of known()) {
      const key = id.toLowerCase();
      if (key === here.id.toLowerCase()) continue;
      const m = all.get(key) ?? { id, name, names: [key] };
      m.names.push(name.toLowerCase());
      all.set(key, m);
    }
    if (want && [here.id, here.name].some((n) => n.toLowerCase() === want)) throw refused(`the chat is on ${here.name} already`);
    if (!all.size) throw refused("this Filament knows no other machine: the person pairs one in Settings › Remote access");
    const names = `it knows ${[...all.values()].map((m) => m.name).join(", ")}`;
    if (!want) throw refused(`say which machine: ${names}`);
    const exact = [...all.values()].filter((m) => m.names.includes(want));
    const [one, another] = exact.length ? exact : [...all.values()].filter((m) => m.names.slice(1).some((n) => n.includes(want)));
    if (!one) throw refused(`this Filament knows no machine called ${asked.trim()}: ${names}`);
    if (another) throw refused(`${asked.trim()} may be ${one.name} or ${another.name}: say which`);
    return { id: one.id, name: one.name };
  };
  return {
    /** The move offered under the reply of the turn that runs in a chat; a refusal says why it is not. @param {string} chat @param {{ machine?: unknown, branch?: unknown }} o @returns {Promise<MoveOffer>} */
    async offer(chat, { machine, branch }) {
      const to = machineOf(typeof machine === "string" ? machine : "");
      const name = typeof branch === "string" ? branch.trim() : "";
      const no = await mayGo(chat, name);
      if (no) throw refused(no);
      const offer = { to, ...(name ? { branch: name } : {}) };
      told(mark(chat, offer), offer);
      return offer;
    },
    /** The chat's offer put away: the person's Not now, or their yes to a move of it. @param {string} chat */
    drop(chat) {
      if (unmark(chat)) told(chat, null);
    },
  };
}
