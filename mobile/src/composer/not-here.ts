// What the desktop's box does by itself and no machine does for it (composer/composer.js `send`): typed here, it would go
// to the chat's agent as words. Until the phone does it too, it is not offered, and not sent.
import { compactionCardOf } from "../../../src/ui/harness/lib/labels.js";
import { craftOf } from "../../../src/ui/harness/lib/craft.js";
import { addressed } from "../../../src/ui/harness/lib/tag-words.js";

const PAGE: ReadonlySet<string> = new Set(["/compaction", "/craft", "/welcome"]);
/** Whether a command of the catalogue is the page's alone. */
export const isPages = (label: string) => PAGE.has(label.split(" ")[0]!);

/** Why a message does not go from the phone, "" where it does. */
export function notHere(text: string, cards: readonly { tag: string }[]): string {
  if (compactionCardOf(text) != null) return "/compaction is for the computer's page. Here, the ring in the box makes room.";
  if (craftOf(text) != null) return "/craft is for the computer's page: it opens a chat of its own there.";
  const [, view] = /^\/(welcome|full|chat)\s*$/i.exec(text.trim()) ?? [];
  if (view) return `/${view.toLowerCase()} is for the computer's page`;
  const [to] = addressed(text, cards as never).to;
  return to ? `@${to.tag} is asked by itself on the computer's page. Here, write something before @${to.tag} and your agent asks it.` : "";
}
