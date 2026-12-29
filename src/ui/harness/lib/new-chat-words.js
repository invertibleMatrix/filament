// @ts-check
// What Settings' New chats pages (settings/permissions.js, instructions.js) and the phone's app say of a setting alike:
// its name, what it does, and what may be picked. No page and no request.

/**
 * The switches: what each is called and does. `on`: it is on where no layer sets it.
 * @type {Readonly<Record<string, { label: string, desc: string, on?: boolean }>>}
 */
export const SWITCHES = Object.freeze({
  "loop.learnedPermissions.enabled": { label: "Learn from approvals", desc: "When the agent asks, Always allow in this project is offered from the first time, and what you always allow runs without asking. Off: it asks every time.", on: true },
  "instructions.load": { label: "Read instruction files", desc: "Off, the chat's agent works without them: Filament tells none, Claude Code reads none of its CLAUDE.md files, Codex none of the project's AGENTS.md (it still reads ~/.codex/AGENTS.md). A running chat takes it from its next compaction, so its prompt is not written again for it.", on: true },
  "plugins.web.fetch": { label: "Read web pages", desc: "A tool that fetches a public page as text. It runs in every mode: a page's address can carry words out of the chat." },
  "plugins.web.search": { label: "Search the web", desc: "A tool that sends a query to the search page set in Settings › Agent loop and reads the first results. The query leaves the chat." },
  "plugins.browser": { label: "Drive a browser", desc: "A browser in the desktop app's Browser pane, beside the chat, that the agent works and you watch and can take over — for the pages it builds and for sites. Looking runs in every mode; acting on a page asks once a site in Edit, runs in Full access, and never in read-only." },
});
/** A switch as a page's row takes it (settings/place-page.js `switchRow`). @param {string} path @returns {[string, string, string, boolean]} */
export const switchOf = (path) => [path, SWITCHES[path].label, SWITCHES[path].desc, SWITCHES[path].on === true];

/** The mode new chats start in, after what the mode itself does (lib/modes.js `MODES`). */
export const MODE_ROW = Object.freeze({ label: "New chats start in", desc: "Every chat that has not picked its own mode follows this, from its next step." });

/** How long a permission card waits (core/card-wait.js). */
export const WAIT_ROW = Object.freeze({ label: "Cards wait for your answer", desc: "How long a permission card waits before Filament says no for you, when you are away. The agent hears that nobody answered and goes on with the rest of its work, and Now keeps a line saying so. A question it asks you waits until you answer." });
/** The waits offered, in minutes; 0: until you answer. */
const CARD_WAITS = Object.freeze([5, 10, 30, 60, 0]);
/** A card's wait where no layer sets one: the setting's own default (services/session-settings.js `loop.cardWait`). */
const CARD_WAIT_MINUTES = 10;
/** A wait in minutes, in words: "10 min", "1 h", "1 h 30 min". @param {number} n */
const minutesWords = (n) => (n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ""}`);
/**
 * The waits to pick from and the one in force. One set otherwise (`/set cardWait 45`) is a choice of its own.
 * @param {unknown} set  `loop.cardWait` @returns {{ now: number, options: { value: string, label: string }[] }}
 */
export function cardWaits(set) {
  const n = Number(set ?? CARD_WAIT_MINUTES);
  const now = Number.isFinite(n) && n >= 0 ? n : CARD_WAIT_MINUTES;
  const minutes = CARD_WAITS.includes(now) ? CARD_WAITS : [...CARD_WAITS.filter((x) => x > 0), now, 0].sort((a, b) => (a || Infinity) - (b || Infinity));
  return { now, options: minutes.map((x) => ({ value: String(x), label: x ? minutesWords(x) : "Until I answer" })) };
}
