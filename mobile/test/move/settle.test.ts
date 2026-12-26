import { backFrom, deepGoes, dragged, isFlat, restsOn, sheetGoes } from "../../src/move/settle";

it("follows the finger one page at a time and stretches past the ends", () => {
  expect(dragged(1, 0.4, 3)).toBe(1.4);
  expect(dragged(1, 1.5, 3)).toBeCloseTo(2 + 0.5 * 0.18);
  expect(dragged(0, -0.5, 3)).toBeCloseTo(-0.5 * 0.18);
  expect(dragged(2, 0.5, 2)).toBeCloseTo(2 + 0.5 * 0.18);
});

it("lets a page caught on its way go on from where it is", () => {
  // Caught at 1.7 on its way from Chats to the chat, and pulled back.
  expect(dragged(1.7, -0.3, 3)).toBeCloseTo(1.4);
  expect(restsOn(1.7, 1.4, 0, 3)).toBe(1);
  expect(restsOn(1.7, 1.75, 0, 3)).toBe(2);
});

it.each([
  // from, at, speed to the right, last page → rests on
  [1, 1.2, 0, 3, 1],
  [1, 1.6, 0, 3, 2],
  [1, 1.1, -400, 3, 2],
  [1, 0.9, 400, 3, 0],
  // A slow finger that has gone far enough decides by where it is, a quick one by where it flies.
  [1, 1.6, 200, 3, 2],
  [1, 1.6, 400, 3, 1],
  [2, 2.1, -900, 2, 2],
  [0, -0.1, 900, 3, 0],
])("from %d let go at %d with speed %d of %d rests on %d", (from, at, speed, last, to) => {
  expect(restsOn(from, at, speed, last)).toBe(to);
});

it("closes a sheet thrown or pulled down far enough, and keeps one thrown back up", () => {
  expect(sheetGoes(0.9, 600)).toBe(true);
  expect(sheetGoes(0.5, 0)).toBe(true);
  expect(sheetGoes(0.7, 100)).toBe(false);
  expect(sheetGoes(0.5, -600)).toBe(false);
  expect(deepGoes(0.9, 400)).toBe(true);
  expect(deepGoes(0.4, 0)).toBe(true);
  expect(deepGoes(0.4, -300)).toBe(false);
});

it("tells a sideways move from a scroll, and knows the way back", () => {
  expect(isFlat(10, 8)).toBe(true);
  expect(isFlat(10, 9)).toBe(false);
  expect([3, 2, 1, 0].map(backFrom)).toEqual([2, 1, null, 1]);
});
