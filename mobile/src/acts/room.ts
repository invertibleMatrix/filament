// Room made in what a chat holds because the person said so, and the window its model is said to have. Each answers in
// the desktop's words (lib/labels/compaction.js, app/compact.js).
import { compactionFacts, compactionWords, COMPACTION_STOPPED, stepCompactWords } from "../../../src/ui/harness/lib/labels.js";
import type { Room } from "../composer/outbox";
import type { Done } from "./acts";
import type { Place } from "./changes";
import { Refused, type Send } from "./send";

/** How: by which of Filament's methods or which way of a coding agent's, and by whom this once. Nothing: as the chat is set. */
export type How = Omit<Room, "words">;

export function createRoom({ send }: { send: Send }) {
  const post = async ({ machine, chain }: Place, path: string, body: object = {}) => (await send(machine, `/sessions/${encodeURIComponent(chain)}${path}`, { method: "POST", body })).said;
  /** Takes a compaction back: the newest, until a message is sent. */
  async function uncompact(chat: Place, id: number): Promise<Done> {
    const { undone } = await post(chat, `/compactions/${id}/undo`);
    return { words: `Undone: turns ${undone.fromTurn}–${undone.toTurn} are back as they were` };
  }
  return {
    uncompact,
    /** `after`: the turn that runs is stopped, and room is made once it has ended. */
    async compact(chat: Place, { method, way, once }: How = {}, after = false): Promise<Done> {
      try {
        const { compaction, boundary } = await post(chat, "/compact", { ...(method ? { method } : {}), ...(way ? { way } : {}), ...(method && once ? { once } : {}), ...(after ? { onceTurnEnds: true } : {}) });
        return { words: `${compactionWords(compaction)}${compactionFacts(compaction)}`, ...(boundary?.undoable ? { undo: () => uncompact(chat, boundary.id) } : {}) };
      } catch (why) {
        if (why instanceof Refused && why.body?.stopped) return { words: COMPACTION_STOPPED };
        throw why;
      }
    },
    /** The turn that runs, one of Filament's own agent, makes room at its next step. `folds`: the chat's way is the fold. */
    async compactAtStep(chat: Place, run: string, folds: boolean): Promise<Done> {
      await send(chat.machine, `/runs/${encodeURIComponent(run)}/steer`, { method: "POST", body: { kind: "compact", text: "", from: "harness" } });
      return { words: stepCompactWords(folds) };
    },
    /** Its coding agent's next turn starts a new session from Filament's copy. */
    async afresh(chat: Place): Promise<Done> {
      const { note, boundary } = await post(chat, "/reset");
      return { words: `Reset: ${note}`, ...(boundary?.undoable ? { undo: () => uncompact(chat, boundary.id) } : {}) };
    },
    /** How many tokens its model's window takes, for every chat on that model; null takes it back. With the chat's settings as they are after it. */
    async window({ machine, chain }: Place, tokens: number | null): Promise<Done & { settings: unknown }> {
      const { said } = await send(machine, `/sessions/${encodeURIComponent(chain)}/window`, { method: "PUT", body: { tokens }, again: {} });
      return { words: tokens === null ? "The window you said was taken back" : `Window saved: ${tokens.toLocaleString("en-US")} tokens, for every chat on this model`, settings: said };
    },
  };
}
