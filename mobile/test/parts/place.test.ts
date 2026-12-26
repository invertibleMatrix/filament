import { MENU, menuRoom, placeMenu } from "../../src/parts/place";

const room = { w: 412, top: 48, bottom: 866 };
const row = (y: number) => ({ x: 8, y, w: 396, h: 44 });

it("puts a held row's menu under it, and moves the row up only where there is no room below", () => {
  const high = placeMenu(row(120), 400, room, true);
  expect(high).toMatchObject({ row: 117, y: 117 + 50 + MENU.gap, x: 16 });
  const low = placeMenu(row(780), 560, room, true);
  expect(low.y + 560).toBeLessThanOrEqual(room.bottom);
  expect(low.row).toBe(low.y - MENU.gap - 50);
  expect(low.row).toBeGreaterThanOrEqual(room.top);
});

it("keeps a menu higher than the screen inside it, to be scrolled", () => {
  const short = { w: 720, top: 30, bottom: 330 };
  const max = menuRoom(row(200), short, true);
  expect(max).toBe(300 - 50 - MENU.gap);
  const at = placeMenu(row(200), max, short, true);
  expect(at.row).toBe(short.top);
  expect(at.y + at.max).toBeLessThanOrEqual(short.bottom);
});

it("opens a button's menu under it, or over it near the foot, growing out of the button", () => {
  const under = placeMenu({ x: 350, y: 60, w: 42, h: 42 }, 300, room, false);
  expect(under).toMatchObject({ x: 412 - 318 - 20, y: 110, from: { bottom: false } });
  expect(under.x + under.from.x).toBeCloseTo(371);
  const over = placeMenu({ x: 20, y: 800, w: 42, h: 42 }, 300, room, false);
  expect(over).toMatchObject({ x: MENU.side, y: 800 - 8 - 300, from: { bottom: true } });
});
