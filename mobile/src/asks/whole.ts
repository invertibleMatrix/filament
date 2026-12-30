// What a card has no room for. It shows the head of it, and offers no yes before the person had the whole of it before
// them.
import { patchLines } from "../chat/parts";
import { createStore, useStore } from "../store/store";
import type { Ask } from "./ask";

const LETTERS = 700;
/** How many lines of a command, an address or a question a card shows, and of a change to a file. */
export const LINES = 12;
export const PATCH = 9;
export const isLong = (text: string) => text.length > LETTERS || text.split("\n").length > LINES;

/** What of an ask a card shows the head of alone, "" where it shows all of it. */
export function longOf(ask: Ask): string {
  switch (ask.kind) {
    case "permission": {
      const { command, changes } = ask;
      if (changes.length) return changes.length > 1 || patchLines(changes[0]!.patch).length > PATCH ? changes.map(({ file, patch }) => `${file}\n${patch}`).join("\n") : "";
      return isLong(command) ? command : isLong(ask.says) ? ask.says : "";
    }
    case "question": return [ask.says, ask.detail, ...ask.questions.map((q) => q.says)].filter(isLong).join("\n");
    case "plan": return [ask.text, ...ask.todos.map((todo) => todo.text)].join("\n").trim() || (isLong(ask.overview) ? ask.overview : "");
    case "link": return [ask.url, ask.detail].filter(isLong).join("\n");
    default: return "";
  }
}

/** What was before the person whole, by what it said then: an ask that says something else by now is read again. */
const read = createStore<{ all: ReadonlySet<string> }>({ all: new Set() });
const nameOf = (ask: Ask, long: string) => `${ask.machine}/${ask.id}\n${long}`;
export const readWhole = (ask: Ask) => read.set(({ all }) => ({ all: new Set([...all, nameOf(ask, longOf(ask))]) }));
/** `cut`: there is more to it than a card shows. `read`: nothing of it is new to the person. */
export function useWhole(ask: Ask): { cut: boolean; read: boolean } {
  const long = longOf(ask);
  return { cut: !!long, read: useStore(read, ({ all }) => !long || all.has(nameOf(ask, long))) };
}
