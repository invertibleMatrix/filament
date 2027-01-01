// @ts-check
// A chat's browser in words and rules, with nothing of a page in them: the Browser pane (panes/browser.js), the line over
// the box (conversation/browser-line.js) and the phone's browser (mobile/src/panes/browser) read the same ones.

/** @typedef {{ x: number, y: number, width: number, height: number }} Rect */

/** The sizes the chip offers, as the browser names them (src/core/browser.js `SIZES`; a test keeps the two the same). */
export const PAGE_SIZES = Object.freeze([
  Object.freeze({ name: "desktop", label: "Desktop", width: 1440, height: 900 }),
  Object.freeze({ name: "laptop", label: "Laptop", width: 1280, height: 800 }),
  Object.freeze({ name: "tablet", label: "Tablet", width: 820, height: 1180 }),
  Object.freeze({ name: "phone", label: "Phone", width: 390, height: 844 }),
]);
/** A size in the chip's words. @param {{ width: number, height: number }} s */
export const sizeWords = (s) => `${s.width} × ${s.height}`;

/**
 * The size chip's words for a tab: its size, or that it fits the pane. @param {any} tab  the chat's browser's tab
 */
export const sizeChipWords = (tab) => (tab?.fit ? "Fits the pane" : sizeWords(tab?.size?.width ? tab.size : { width: 1280, height: 800 }));

/**
 * A press this soon after the last, this near it, with the same button, counts on from it — a double and a triple
 * click (Chrome's `clickCount`): a pointer event's `detail` says 0, so the pane counts them itself.
 */
export const CLICK_MS = 500;
export const CLICK_PX = 4;
/** What a view-only device's pane says in place of the page: the server shows it none of the chat's browser. */
export const VIEW_ONLY_BROWSER_WORDS = "A view-only device does not see the chat's browser: it shows on this Filament's computer and on devices that may use it.";

/**
 * How recently an agent's browser call ran for its page to count as driven while the chat's agent is at work: the veil
 * lies over it (HarnessV4_BrowserSize_Plan BS3) — an agent at work that has not used the browser for longer leaves the
 * page to the developer's mouse, as one that never used it does (case 15). As long as Filament refuses the person's
 * input on a cast page (src/core/browser.js `DRIVE_MS`; a test keeps the two the same).
 */
export const DRIVE_MS = 120_000;

/**
 * Whether an agent drives the page the pane shows now (BS3): the chat's agent at work, and an agent's browser call
 * working on that tab or run on it within `DRIVE_MS`; never while the developer holds the browser, nor on a tab no
 * agent's call has worked on lately — the developer's own, while an agent works on another.
 * @param {any} st  the chat's browser @param {boolean} working  the chat's agent is at work (state.js `atWork`) @param {number} now
 */
export const drives = (st, working, now) => {
  const t = (st?.tabs || []).find((/** @type {any} */ x) => x.shown);
  return !!st?.available && !st.taken && working && !!t && (!!t.busy || (Number(t.droveAt) > 0 && now - Number(t.droveAt) <= DRIVE_MS));
};

/**
 * The pane's line under its bar: what the agent does, who has the browser, or why nothing shows. `hand`: the app's
 * word of the developer's hand on the page (BS3) — `left`, the seconds before it goes back, while the pointer is off it.
 * `live`: the page comes cast, with no app of the pane's own; `free`: no agent drives it.
 * @param {any} st  the chat's browser as `GET /sessions/:id/browser` gives it
 * @param {{ inApp: boolean, hand?: { left: number | null } | null, live?: boolean, free?: boolean }} o
 */
export function lineOf(st, { inApp, hand = null, live = false, free = false }) {
  if (!st) return "Reading the chat's browser…";
  if (!st.available) return inApp ? "Connecting to Filament — the browser shows once it answers." : "No browser here yet: open the Filament desktop app, or install Chrome or Chromium on the machine Filament runs on, and the agent's pages show here.";
  if (st.taken && st.hand) return hand?.left ? `You have the browser — it goes back to the agent in ${hand.left} s` : "You have the browser — it goes back to the agent 5 s after your mouse leaves the page";
  if (st.taken) return live && !inApp ? "You have the browser: click and type on the page. The agent waits until you give it back." : "You have the browser: the agent waits until you give it back.";
  // A sub-agent at work says whose the call is (HarnessV4_AgentTools_Plan AT-D2).
  if (st.busy?.words) return `${st.busy.by || "The agent"}: ${st.busy.words}`;
  if (!(st.tabs || []).length) return "No page yet. The agent opens one when it needs it, or type an address.";
  if (inApp) return "";
  if (live) return free ? "The page, live: click and type on it." : "The page, live. Take over to use it yourself.";
  return "A picture of the page, read every 2 s: the page itself is in the Filament desktop app.";
}

/**
 * Where a point of the pane's lies on a cast page, in the page's own points: the picture is drawn whole in its box
 * (object-fit: contain), centred. `inside`: on the page itself; outside it, the nearest point of its edge.
 * @param {{ x: number, y: number }} at  the pointer's, in the window @param {Rect} box  the picture's
 * @param {{ width: number, height: number }} page  the page's own size
 * @returns {{ x: number, y: number, inside: boolean } | null}
 */
export function pagePoint(at, box, page) {
  const s = Math.min(box.width / page.width, box.height / page.height);
  if (!(s > 0) || !Number.isFinite(s)) return null;
  const x = (at.x - box.x - (box.width - page.width * s) / 2) / s;
  const y = (at.y - box.y - (box.height - page.height * s) / 2) / s;
  const inside = x >= 0 && y >= 0 && x < page.width && y < page.height;
  return { x: Math.round(Math.min(page.width, Math.max(0, x))), y: Math.round(Math.min(page.height, Math.max(0, y))), inside };
}

/**
 * The chat's browser as Filament last said it: the call at work, when one last ran, whether the developer holds it,
 * whether the desktop app is there to show it, and what the newest call did and whose it was.
 * @typedef {{ busy: { words: string, at: number, by?: string } | null, droveAt: number | null, taken: boolean, available: boolean,
 *   last: { words: string, by?: string } | null }} BrowserUse
 * @typedef {{ who: string, words: string, until: number | null }} BrowserLine  `until`: when it goes unless another
 *   call comes — null while one is under way
 */

/**
 * The line while the chat's agents drive its browser, or null: never while the developer holds the browser or no app
 * is there to show it.
 * @param {BrowserUse | null | undefined} use
 * @param {boolean} working  the chat at work: its turn, or an agent of its that runs
 * @param {number} now
 * @param {number} [rested]  when the chat was last seen resting: what its agents did before counts no more
 * @returns {BrowserLine | null}
 */
export function browserLineOf(use, working, now, rested = 0) {
  if (!use || !use.available || use.taken) return null;
  const drove = Number(use.droveAt) || 0;
  if (!use.busy && !(working && drove > rested && now - drove <= DRIVE_MS)) return null;
  const said = use.busy || use.last || null;
  return {
    who: said?.by || "Your agent",
    words: String(said?.words || ""),
    until: use.busy ? null : drove + DRIVE_MS,
  };
}

/**
 * The line in the words of the header's Browser button, out of ⋯ while it stands and the pane is out of sight (the
 * owner's of 11-10: "if browser is being controlled and not opened on the right pane then show a button on top bar").
 * @param {BrowserLine} line
 */
export const usingWords = (line) => `${line.who} is using it${line.words ? `: ${line.words}` : ""}`;
