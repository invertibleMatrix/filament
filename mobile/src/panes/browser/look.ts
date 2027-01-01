// Where the page lies on the screen: as wide as the screen, its top at the top, and closer where two fingers look closer.
// Every number of a place on the screen is in its points, from the corner of the room the page has. All of it runs where
// the fingers are, so it asks nothing of JavaScript.

/** `near`: how many times its resting size. `x` and `y`: where its corner is. */
export type Look = { near: number; x: number; y: number };
export type Size = { width: number; height: number };
export const REST: Look = { near: 1, x: 0, y: 0 };
export const NEAREST = 6;

/** How many points of the screen one of the page's takes. */
export function scaleOf(look: Look, page: Size, room: Size) {
  "worklet";
  return page.width > 0 ? (room.width / page.width) * look.near : 0;
}
/** The same with no edge of it drawn in from the room's, where it fills it. */
export function held(look: Look, page: Size, room: Size): Look {
  "worklet";
  const near = Math.max(1, Math.min(NEAREST, look.near));
  const scale = scaleOf({ near, x: 0, y: 0 }, page, room);
  return {
    near,
    x: Math.min(0, Math.max(Math.min(0, room.width - page.width * scale), look.x)),
    y: Math.min(0, Math.max(Math.min(0, room.height - page.height * scale), look.y)),
  };
}
/** A finger moved it: the picture goes first, and what is left of the way at its edge is the page's own to scroll. */
export function moved(look: Look, by: { x: number; y: number }, page: Size, room: Size): { look: Look; left: { x: number; y: number } } {
  "worklet";
  const to = held({ near: look.near, x: look.x + by.x, y: look.y + by.y }, page, room);
  return { look: to, left: { x: look.x + by.x - to.x, y: look.y + by.y - to.y } };
}
/** Two fingers: what was between them stays between them. */
export function pinched(look: Look, near: number, from: { x: number; y: number }, to: { x: number; y: number }, page: Size, room: Size): Look {
  "worklet";
  const next = Math.max(1, Math.min(NEAREST, near));
  const by = next / look.near;
  return held({ near: next, x: to.x - (from.x - look.x) * by, y: to.y - (from.y - look.y) * by }, page, room);
}
/** The page's own point under a finger; null beside it. */
export function pointAt(at: { x: number; y: number }, look: Look, page: Size, room: Size): { x: number; y: number } | null {
  "worklet";
  const scale = scaleOf(look, page, room);
  const x = (at.x - look.x) / scale;
  const y = (at.y - look.y) / scale;
  return scale > 0 && x >= 0 && y >= 0 && x < page.width && y < page.height ? { x: Math.round(x), y: Math.round(y) } : null;
}
/** Its point, or the nearest of its edge: a button that is held is let go on the page. */
export function nearestTo(at: { x: number; y: number }, look: Look, page: Size, room: Size): { x: number; y: number } {
  "worklet";
  const scale = scaleOf(look, page, room) || 1;
  return { x: Math.round(Math.max(0, Math.min(page.width, (at.x - look.x) / scale))), y: Math.round(Math.max(0, Math.min(page.height, (at.y - look.y) / scale))) };
}
