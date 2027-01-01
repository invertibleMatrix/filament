import { held, moved, nearestTo, pinched, pointAt, REST, scaleOf } from "../../../src/panes/browser/look";

const ROOM = { width: 400, height: 600 };
const PHONE = { width: 400, height: 900 };
const LAPTOP = { width: 1280, height: 800 };

it("lays a page as wide as the screen, from its top", () => {
  expect(scaleOf(REST, LAPTOP, ROOM)).toBeCloseTo(0.3125);
  expect(held({ near: 1, x: -50, y: -50 }, LAPTOP, ROOM)).toEqual(REST);
  expect(pointAt({ x: 200, y: 125 }, REST, LAPTOP, ROOM)).toEqual({ x: 640, y: 400 });
  expect(pointAt({ x: 200, y: 260 }, REST, LAPTOP, ROOM)).toBeNull();
  expect(pointAt({ x: 1, y: 1 }, REST, { width: 0, height: 0 }, ROOM)).toBeNull();
});

it("moves what is longer than its room first, and leaves the page what is over", () => {
  const first = moved(REST, { x: 0, y: -200 }, PHONE, ROOM);
  expect(first).toEqual({ look: { near: 1, x: 0, y: -200 }, left: { x: 0, y: 0 } });
  expect(moved(first.look, { x: 0, y: -180 }, PHONE, ROOM)).toEqual({ look: { near: 1, x: 0, y: -300 }, left: { x: 0, y: -80 } });
  // One that fits goes nowhere: all of it is the page's.
  expect(moved(REST, { x: 5, y: -40 }, LAPTOP, ROOM)).toEqual({ look: REST, left: { x: 5, y: -40 } });
});

it("comes closer about what is between two fingers, and no edge of it is drawn in", () => {
  const near = pinched(REST, 3, { x: 200, y: 125 }, { x: 200, y: 125 }, LAPTOP, ROOM);
  expect(near).toEqual({ near: 3, x: -400, y: -150 });
  expect(pointAt({ x: 200, y: 225 }, near, LAPTOP, ROOM)).toEqual({ x: 640, y: 400 });
  expect(pinched(near, 0.2, { x: 0, y: 0 }, { x: 90, y: 90 }, LAPTOP, ROOM)).toEqual(REST);
  expect(pinched(near, 50, { x: 200, y: 125 }, { x: 200, y: 125 }, LAPTOP, ROOM).near).toBe(6);
});

it("lets a button go at the nearest point of the page", () => {
  expect(nearestTo({ x: -20, y: 900 }, REST, LAPTOP, ROOM)).toEqual({ x: 0, y: 800 });
});
