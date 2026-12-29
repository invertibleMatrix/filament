// The Inbox in a sentence, over its cards.
import type { Desk } from "../chats/types";
import type { Inbox } from "./gather";

/** A piece of it. `strong`: what it is about; `needs`: that it is the person's turn. */
export type Piece = { words: string; strong?: boolean; needs?: boolean };

const SMALL = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const spelt = (n: number) => SMALL[n] ?? String(n);
const chats = (n: number, verb: string) => `${n} ${n === 1 ? `chat ${verb}s` : `chats ${verb}`} you`;

/** Empty until a machine has said something. */
export function lede({ waits, done, works, on }: Inbox, { machines, unheard }: Pick<Desk, "machines" | "unheard">): Piece[] {
  if (!machines || machines.length === unheard.length) return [];
  const silent = machines.some((m) => m.away || unheard.includes(m.id));
  const all: Piece[] = waits ? [{ words: chats(waits, "need"), strong: true, needs: true }, { words: ". " }] : [{ words: silent ? "Nothing needs you on those that answer. " : "Nothing needs you. " }];
  const finished: Piece[] = done.length ? [{ words: `${done.length} finished`, strong: true }, { words: " since you looked" }] : [];
  const working: Piece[] = works ? [{ words: `${works} ${works === 1 ? "is" : "are"} working`, strong: true }, { words: machines.length > 1 ? ` on ${spelt(on)} machine${on === 1 ? "" : "s"}` : "" }] : [];
  if (finished.length || working.length) all.push(...finished, ...(finished.length && working.length ? [{ words: ", and " }] : []), ...working, { words: "." });
  return all;
}

/** The chats that wait on machines the page leaves out. */
export const elsewhereWords = ({ elsewhere: { chats: n } }: Inbox, names: readonly string[]) =>
  `${n} more ${n === 1 ? "waits" : "wait"} for you on ${names.length > 2 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join(" and ")}`;
