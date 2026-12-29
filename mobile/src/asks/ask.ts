// An ask that waits for the person, as a card shows it. Which of them a card may answer, and which are answered in their
// chat alone, is the desktop's own rule (src/ui/harness/lib/read-asks.js).
import { readAsks } from "../../../src/ui/harness/lib/read-asks.js";
import type { Row } from "../store/disk";

/** `best`: the agent recommends it. */
export type Choice = { id: string; label: string; line: string; best: boolean };
export type Ask = {
  id: string;
  /** The chat it waits in, on its machine, and the agent of it that asks, null where the chat does. */
  machine: string;
  chain: string;
  agent: string | null;
  kind: "permission" | "question" | "other";
  question: string;
  command: string;
  /** None where words alone answer it, or the chat does. */
  choices: readonly Choice[];
  /** Words answer a question; beside a permission's Deny they say why. */
  words: boolean;
  /** Its Allow lets every call like it run from then on: its agent offers no less. */
  always: boolean;
  /** Why it is answered in its chat alone, "" where a card answers it. */
  apart: string;
  at: number;
};
export type Answer = { choice: string; words?: string } | { words: string };

const BEST = /\s*\(recommended\)\s*$/i;
/** Whose it is, where no agent of the chat's asks. */
const THE_CHAT = ["chat", "coding-agent"];

/** Null for a row that says no ask. */
export function askOf(machine: string, { chain, ask: raw }: Row): Ask | null {
  const read = readAsks({ asks: [raw] })[0];
  if (!read) return null;
  const line = (id: string) => String(raw.options.find((option: { id: string }) => option.id === id)?.description ?? "");
  const choices = read.options.map(({ id, label }): Choice => ({ id, label: label.replace(BEST, "") || label, line: line(id), best: BEST.test(label) }));
  const words = raw.words === true && !read.apart;
  // A form too long for its row, or of more than one question: what a card had of it would be a part.
  const apart = read.apart || (raw.formApart || (!choices.length && !words) ? "Answer it in its chat" : "");
  return {
    id: read.id, machine, chain: String(chain), agent: THE_CHAT.includes(raw.from) ? null : String(raw.from), kind: read.kind, question: read.question, command: read.command,
    choices: apart ? [] : choices, words: words && !apart, always: raw.form?.judged?.always === true, apart, at: Number(raw.at) || 0,
  };
}

/** Answered by Allow and Deny, and by nothing else. */
export const isPress = ({ kind, choices }: Pick<Ask, "kind" | "choices">) => kind === "permission" && choices.length === 2 && ["allow", "deny"].every((id) => choices.some((choice) => choice.id === id));
