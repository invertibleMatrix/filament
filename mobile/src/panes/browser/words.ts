// What is said of a chat's browser where it is opened from.
import { usingWords, type BrowserLine } from "../../../../src/ui/harness/lib/browser-words.js";
import type { Beside } from "../../chat/beside";
import { createStore, type Reads } from "../../store/store";

/** Of a chat that is not open nothing is known. */
export const besideNone: Reads<Pick<Beside, "agents" | "browser" | "place">> = createStore<Pick<Beside, "agents" | "browser" | "place">>({ agents: null, browser: null, place: null });
/** Under its name in a list. `line`: an agent works in it now. */
export function browserSub(use: Beside["browser"], line: BrowserLine | null) {
  if (line) return usingWords(line);
  if (use && !use.available) return "No browser on its computer yet";
  if (use?.taken) return "You have it";
  return use?.tabs ? `${use.tabs} ${use.tabs === 1 ? "page" : "pages"} open` : "Live from its computer";
}
