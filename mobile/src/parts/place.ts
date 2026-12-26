// Where a menu stands: under the row that was held, which moves up to make room for it, or beside the button pressed.
export type Rect = { x: number; y: number; w: number; h: number };
export type Room = { w: number; top: number; bottom: number };
export type Place = {
  x: number; y: number; max: number;
  /** The corner it grows out of. */
  from: { x: number; bottom: boolean };
  /** Where the held row's copy goes. */
  row: number;
};

export const MENU = { width: 318, max: 560, gap: 10, side: 12 };
/** The held row's copy stands out of its panel by this much, above and below. */
export const LIP = 3;

/** How high a menu may be before it is known how high it is. */
export const menuRoom = (at: Rect, room: Room, lifts: boolean) =>
  Math.min(MENU.max, room.bottom - room.top - (lifts ? at.h + LIP * 2 + MENU.gap : 0));

export function placeMenu(at: Rect, height: number, room: Room, lifts: boolean): Place {
  const width = Math.min(MENU.width, room.w - MENU.side * 2);
  const inside = (x: number) => Math.max(MENU.side, Math.min(x, room.w - width - MENU.side));
  if (lifts) {
    const row = at.h + LIP * 2;
    const max = menuRoom(at, room, true);
    const high = Math.min(height, max);
    const y = Math.max(room.top, Math.min(at.y - LIP, room.bottom - high - MENU.gap - row));
    return { x: inside(at.x + 8), y: y + row + MENU.gap, max, from: { x: 24, bottom: false }, row: y };
  }
  const x = inside(at.x + at.w - width);
  const under = at.y + at.h + 8;
  const fits = under + height <= room.bottom;
  const max = fits ? room.bottom - under : Math.max(120, at.y - 8 - room.top);
  const middle = Math.max(20, Math.min(width - 20, at.x + at.w / 2 - x));
  return { x, y: fits ? under : Math.max(room.top, at.y - 8 - Math.min(height, max)), max, from: { x: middle, bottom: !fits }, row: at.y };
}
