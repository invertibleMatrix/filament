// How things move under a finger and where they come to rest, as the approved design does it. Numbers in, numbers out:
// each runs on the UI thread in the app and in Node in its test.

/** The app's one spring: near critical, quick, and it takes the finger's speed over. */
export const SPRING = { mass: 1, stiffness: 440, damping: 41 } as const;
/** How far a finger goes before it is a move and no press. */
export const SLOP = 7;
/** Held this long, a press opens the menu. */
export const HOLD = 380;
/** Nobody reads what stands before them and presses it in less: what is there so short was not what the finger went for. */
export const SURE = 500;
/** A page let go at this speed (points a second) goes on by itself. */
const PAGE_FLICK = 300;
const SHEET_FLICK = 450;
const DEEP_FLICK = 350;
/** Pulled past the first or last page, it follows by this much. */
const STRETCH = 0.18;

/** More sideways than up or down. */
export function isFlat(dx: number, dy: number) {
  "worklet";
  return Math.abs(dx) > Math.abs(dy) * 1.15;
}

const clamp = (n: number, low: number, high: number) => {
  "worklet";
  return Math.max(low, Math.min(high, n));
};

/** Where the row of pages stands with the finger `moved` pages to the left of where it took hold. One page at a time. */
export function dragged(from: number, moved: number, last: number) {
  "worklet";
  const base = Math.round(from);
  const low = Math.max(0, base - 1);
  const high = Math.min(last, base + 1);
  const at = from + moved;
  return at < low ? low - (low - at) * STRETCH : at > high ? high + (at - high) * STRETCH : at;
}

/** The page it goes to when let go. `speed` is the finger's: to the right is positive, back a page. */
export function restsOn(from: number, at: number, speed: number, last: number) {
  "worklet";
  const base = Math.round(from);
  const to = Math.abs(speed) > PAGE_FLICK ? (speed > 0 ? Math.floor(Math.min(at, base)) : Math.ceil(Math.max(at, base))) : Math.round(at);
  return clamp(to, 0, last);
}

/** Whether a page laid over the others goes, `open` being how much of it is in. */
export function deepGoes(open: number, speed: number) {
  "worklet";
  return speed > DEEP_FLICK || (open < 0.5 && speed > -200);
}

/** Whether a sheet let go closes. `speed` is downwards. */
export function sheetGoes(open: number, speed: number) {
  "worklet";
  return speed > SHEET_FLICK || (open < 0.6 && speed > -SHEET_FLICK);
}

/** Chats is home. Back leads there from the Inbox, and one page back from the rest. From home it leaves the app. */
export const HOME = 1;
export const backFrom = (page: number) => (page === HOME ? null : page < HOME ? HOME : page - 1);

/**
 * A finger on a sheet: where it was, down the screen, when it took hold of the sheet itself, or null while what is under
 * it scrolls. It takes hold as it pulls down with nothing more to scroll back to, and lets go as it comes back up past
 * that place: list and sheet share one pull without a lift between.
 */
export function holdsSheet(from: number | null, y: number, before: number, scrolled: number): number | null {
  "worklet";
  if (from === null) return y > before && scrolled <= 0.5 ? before : null;
  return y < from ? null : from;
}

/** How far what stands `rest` above the foot of the screen goes up for a keyboard, to end `gap` over it. */
export function lifted(keyboard: number, progress: number, rest: number, gap: number) {
  "worklet";
  return Math.max(0, keyboard - progress * (rest - gap));
}
