// A message that starts with the tags of saved agents is theirs alone (lib/tag-words.js `addressed`): whom it asks, and
// what the phone says of it before it goes.
import { addressed } from "../../../src/ui/harness/lib/tag-words.js";
import { listed } from "../../../src/ui/lib/format.js";

/** `names`: what they are called. `changes`: the range it hands them as a patch. */
export type Asked = { tags: string[]; names: string; question: string; changes: string | null };
type Cards = Parameters<typeof addressed>[1];

/** Null for a message to the chat's own agent. */
export function askedOf(text: string, cards: readonly { tag: string; name: string }[]): Asked | null {
  const { to, question, changes } = addressed(text, cards as Cards);
  return to.length ? { tags: to.map(({ tag }) => tag), names: listed(to.map(({ name }) => name)), question: question.trim(), changes } : null;
}
/** Over the words in the box. */
export const askedSays = ({ tags, names }: Asked) => `Only ${names} ${tags.length === 1 ? "gets" : "get"} this. Your agent hears nothing of it.`;
/** The box with one more agent at its head, before whom it asks already. */
export const askingToo = (draft: string, tag: string) => `@${tag} ${draft.trimStart()}`;
