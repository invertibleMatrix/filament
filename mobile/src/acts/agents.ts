// What the person does with one of a chat's agents, done where the chat is: words into its work, more asked of it, its
// answer sent on, its copy's changes brought in. What cannot be known to have happened is never asked a second time.
import { toldWords } from "../../../src/ui/harness/lib/agent-words.js";
import { sentWords } from "../../../src/ui/harness/lib/agent-facts.js";
import type { Came, Choice, Conflict } from "../../../src/ui/harness/lib/apply-words.js";
import type { Done } from "./acts";
import type { Asked } from "../composer/agents";
import type { Place } from "./changes";
import type { Send } from "./send";

/** What bringing its changes in would do. `yours`: the person's own version of each file that stops it, as it was read: one that is chosen for is not among them. */
export type Trial = { repo?: string; folder: string | null; came: Came[]; conflicts: Conflict[]; yours: Record<string, string> };
/** Saved agents that were asked. `first`: the page of the one there is, "" where several began. `words`: why some did not. `left`: the message that is still to be asked. */
export type Began = { first: string; words: string; left: string };
export type Choices = Readonly<Record<string, Choice>>;

const at = encodeURIComponent;
const some = (choices: Choices) => Object.keys(choices).length > 0;

export function createAgents({ send }: { send: Send }) {
  const pathOf = ({ chain }: Place, id: string, what: string) => `/sessions/${at(chain)}/subagents/${at(id)}/${what}`;
  const post = async (chat: Place, id: string, what: string, body: object = {}) => (await send(chat.machine, pathOf(chat, id, what), { method: "POST", body })).said;
  return {
    /** Saved agents, each by itself: the chat's own agent hears nothing of it. `beside`: what goes with the question. */
    async askSaved(chat: Place, { tags, question, changes }: Asked, { text, images, carries }: { text: string; images: object[]; carries: Record<string, string> }): Promise<Began> {
      const body = { prompt: question + text, as: tags, ...(images.length ? { images } : {}), ...(changes ? { changes } : {}) };
      const { subagents = [], refused = [] } = (await send(chat.machine, `/sessions/${at(chat.chain)}/subagents`, { method: "POST", body, carries })).said ?? {};
      return {
        first: subagents.length === 1 ? String(subagents[0].id) : "", words: refused.map(({ tag, error }: any) => `@${tag}: ${error}`).join(" · "),
        left: refused.length ? [...refused.map(({ tag }: any) => `@${tag}`), changes, question].filter(Boolean).join(" ") : "",
      };
    },
    /** Words into its work: it reads them at its next step. */
    async tellAgent(chat: Place, row: any, text: string): Promise<Done> {
      return { words: toldWords(row, await post(chat, row.id, "message", { text })) };
    },
    /** More, of one that is done. */
    async askAgent(chat: Place, id: string, prompt: string): Promise<Done> {
      await post(chat, id, "follow-up", { prompt });
      return { words: "" };
    },
    /** What it failed at, asked again. */
    async retryAgent(chat: Place, id: string): Promise<Done> {
      await post(chat, id, "follow-up", { prompt: "", again: true });
      return { words: "" };
    },
    /** Its chat goes on without waiting for it. `report`: that gets its report; else the person does. */
    async freeAgent(chat: Place, id: string, report: boolean): Promise<Done> {
      await post(chat, id, "detach", { report });
      return { words: report ? "The main agent goes on. This one's report reaches it when it is done" : "The main agent goes on. This one's report comes to you" };
    },
    /** An answer that was kept for the person, to the main agent. */
    async passAgent(chat: Place, id: string, exchange: number, when: "now" | "next"): Promise<Done> {
      return { words: sentWords(when, (await post(chat, id, "send", { exchange, when })).into) };
    },
    tryAgent: async (chat: Place, id: string, choices: Choices): Promise<Trial> =>
      (await send(chat.machine, pathOf(chat, id, `apply-preview${some(choices) ? `?choices=${at(JSON.stringify(choices))}` : ""}`), { again: {} })).said,
    /** What it changed in one file. */
    diffAgent: async (chat: Place, id: string, path: string): Promise<string> => String((await send(chat.machine, pathOf(chat, id, `changes?path=${at(path)}`), { again: {} })).said?.diff ?? ""),
    applyAgent: (chat: Place, id: string, choices: Choices, yours: Record<string, string>): Promise<unknown> =>
      post(chat, id, "apply", some(choices) ? { choices, yours } : {}),
    /** They are in the folder already, by some other way; and not so after all. */
    markAgent: (chat: Place, id: string, on: boolean): Promise<unknown> =>
      (on ? post(chat, id, "mark-applied") : send(chat.machine, pathOf(chat, id, "mark-applied"), { method: "DELETE" })),
  };
}
