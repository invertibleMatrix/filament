// @ts-check
// Whether the person has this page before them, as it tells the server with the chat it shows (app/follow.js): a chat
// that ends its work in sight takes no unread mark (app/chats-finished.js). Out of sight — a tab in the background, a
// window minimized or on another desktop (lib/page-shown.js `stillWhileHidden`), a screen of the page's own or another
// machine's chat over it — it is not; nor once nobody has touched the page for a while: a window left open on a chat at a
// desk nobody sits at has shown it to no one, and their phone is told. The next move of the mouse over it, press or key
// says they are back.

/** How long a page nobody touches counts as looked at. */
export const AWAY_MS = 3 * 60_000;
/** How long the chat is back in sight before the page says so: one passed on the way to another chat was not looked at. */
export const BACK_MS = 500;
/** What says somebody is at the page. */
const TOUCHES = ["pointermove", "pointerdown", "wheel", "keydown", "touchstart"];

/**
 * @param {{ onMove: () => void, now?: () => number, awayMs?: number, target?: Pick<EventTarget, "addEventListener"> }} o
 *   `onMove`: the page came into sight, or left it
 */
export function createInSight({ onMove, now = Date.now, awayMs = AWAY_MS, target = globalThis }) {
  /** What keeps it out of sight now. @type {Set<string>} */
  const under = new Set();
  let away = false;
  let touchedAt = now();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let back;
  const moved = () => {
    clearTimeout(back);
    if (under.size || away) return onMove();
    back = setTimeout(onMove, BACK_MS);
  };
  const look = () => {
    clearTimeout(timer);
    if (under.size || away) return;
    const left = touchedAt + awayMs - now();
    if (left > 0) return void (timer = setTimeout(look, left));
    away = true;
    moved();
  };
  const touched = () => {
    touchedAt = now();
    if (!away) return;
    away = false;
    look();
    moved();
  };
  for (const type of TOUCHES) target.addEventListener?.(type, touched, { capture: true, passive: true });
  look();
  return {
    /**
     * The chat went out of sight, or came back into it, as a press of the person's brought it. @param {boolean} out
     * @param {"window" | "screen" | "list" | "guest"} [by]  what hides it: the window itself, a screen over it, the chats of a narrow page, another machine's chat
     */
    outOfSight(out, by = "window") {
      const was = under.size > 0;
      if (out) under.add(by);
      else under.delete(by);
      if (under.size > 0 === was) return;
      if (was) [touchedAt, away] = [now(), false];
      look();
      moved();
    },
    /** What the page says beside the chat it shows: whether it is in sight, and how long ago the person was last at it. @returns {{ hidden?: true, awayMs: number }} */
    said: () => (under.size ? { hidden: true, awayMs: 0 } : { ...(away ? { hidden: /** @type {const} */ (true) } : {}), awayMs: now() - touchedAt }),
  };
}
