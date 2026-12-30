// What goes on in a chat beside its words, ended or held because the person said so: a command, an agent, its next try, its
// goal, the time it set to come back; and whether its turn follows a change of its model. Each answers in the desktop's
// words (app/agent-acts.js, app/status.js).
import { DROPPED_AGAIN_WORDS, cancelledWords } from "../../../src/ui/harness/lib/come-back.js";
import type { Done } from "./acts";
import type { Place } from "./changes";
import type { Send } from "./send";

export function createRuns({ send }: { send: Send }) {
  const at = encodeURIComponent;
  const post = async ({ machine, chain }: Place, path: string, body: object = {}) => (await send(machine, `/sessions/${at(chain)}${path}`, { method: "POST", body, again: {} })).said;
  return {
    /** With everything it started. Its agent is told with its next turn. */
    async stopCommand(chat: Place, id: string, command: string): Promise<Done> {
      await post(chat, `/commands/${at(id)}/stop`);
      return { words: `Stopped “${command}”` };
    },
    /** What it finished is kept as its report. */
    async stopAgent(chat: Place, id: string): Promise<Done> {
      await post(chat, `/subagents/${at(id)}/stop`);
      return { words: "" };
    },
    /** One that its coding agent runs by itself, and lets Filament stop alone. */
    async stopTask(chat: Place, id: string): Promise<Done> {
      await post(chat, `/agent-tasks/${at(id)}/stop`);
      return { words: "Stopping that sub-agent. The main agent and its other work go on" };
    },
    /** Filament's try again at its failed turn: the chat's own Stop. */
    async dropAgain(chat: Place): Promise<Done> {
      await post(chat, "/stop");
      return { words: DROPPED_AGAIN_WORDS };
    },
    async cancelBack(chat: Place): Promise<Done> {
      const said = await post(chat, "/come-back/cancel");
      return { words: said?.comeBack ? cancelledWords(said.comeBack) : "" };
    },
    /** The turn that runs follows that change of its model or effort from its next step, carrying the chat in that form where another agent takes it, or leaves it to the next turn. With how it stands then. */
    async followSwitch(chat: Place, id: number, { when, carry, sideModel }: { when: "step" | "next"; carry: string | null; sideModel: string | null }): Promise<Done & { switch: unknown }> {
      const said = await post(chat, "/switch", { when, id, ...(carry ? { carry } : {}), ...(sideModel ? { sideModel } : {}) });
      return { words: "", switch: said?.switch ?? null };
    },
    /** The round under way ends, and none starts by itself after it. */
    async holdGoal(chat: Place, revision: string): Promise<Done> {
      const said = await post(chat, "/goal/hold", { revision });
      return { words: said?.drive ? `Goal held at round ${said.drive.round}: no round starts by itself until /goal go` : "The goal starts no round by itself now" };
    },
  };
}
