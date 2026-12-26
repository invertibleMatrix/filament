import { barLines, keepLines, type Line } from "../../src/chats/lines";
import type { View } from "../../src/chats/types";
import { sampleDesk, sampleView } from "../../src/sample/desk";

const desk = sampleDesk(Date.now(), 0);
const lines = (view: Partial<View> = {}) => barLines(desk, { ...sampleView(), ...view });
const said = (list: Line[]) => list.map((line) =>
  line.kind === "section" ? line.title.toUpperCase() : line.kind === "group" ? line.group + ":" : "chat" in line ? `${line.kind === "finished" ? "finished " : ""}${line.chat}${"place" in line && line.place !== "alone" ? ` ${line.place}` : ""}` : line.id);

it("draws the left bar in the desktop's order", () => {
  expect(said(lines())).toEqual([
    "NOW",
    "needs:", "touch", "mob lead", "night thread", "and thread", "ios thread", "sync last", "crab",
    "works:", "bake", "done:", "store",
    "PINNED", "arena lead", "props thread", "finished arena",
    "SPACES", "space/launch",
    "PROJECTS",
    "project/filament", "launch lead", "press thread", "price thread", "finished launch", "cache", "rel",
    "project/orbit-drift", "warden", "ship",
    "project/crab-game", "project/five-hundred",
    "LIBRARY", "library/agents", "library/skills", "library/memory", "library/plugins", "library/artifacts", "limits",
  ]);
  expect(lines()[0]).toMatchObject({ waiting: 3, open: true });
});

it("shows one machine's chats alone, and folds what is folded", () => {
  const one = said(lines({ machine: "srv", nowOpen: true }));
  expect(one).toContain("crab");
  expect(one).not.toContain("touch");
  expect(one).not.toContain("PINNED");
  const folded = lines({ nowOpen: false, open: [], projects: [] });
  expect(said(folded)).toEqual(["NOW", "PINNED", "arena", "SPACES", "space/launch", "PROJECTS", "project/filament", "project/orbit-drift", "project/crab-game", "project/five-hundred", "LIBRARY", "library/agents", "library/skills", "library/memory", "library/plugins", "library/artifacts", "limits"]);
  // Folded away, Now still says how many wait.
  expect(folded[0]).toMatchObject({ waiting: 3, open: false });
  expect(folded[2]).toMatchObject({ place: "alone", threads: ["props"] });
});

it("names each line once, and one chat in one place", () => {
  const all = barLines(sampleDesk(), { ...sampleView(), projects: ["filament", "orbit-drift", "crab-game", "five-hundred"] });
  expect(all.length).toBeGreaterThan(520);
  expect(new Set(all.map((line) => line.id)).size).toBe(all.length);
  const pinned = barLines({ ...desk, pinned: ["warden"] }, sampleView()).filter((line) => "chat" in line && line.chat === "warden");
  expect(pinned.map((line) => line.id)).toEqual(["pinned/warden"]);
});

it("keeps every line a step more does not touch, and the whole list where none is", () => {
  const was = lines();
  const stepped = { ...desk, chats: { ...desk.chats, and: { ...desk.chats.and, fact: "step 32" } } };
  expect(keepLines(was, barLines(stepped, sampleView()))).toBe(was);
  const next = keepLines(was, lines({ open: ["launch"] }));
  expect(next).not.toBe(was);
  expect(next.filter((line) => !was.includes(line)).map((line) => line.id)).toEqual(["pinned/arena"]);
});

it("leaves out a chat its machine no longer has, wherever it was named", () => {
  const { and: _, ...chats } = desk.chats;
  expect(said(barLines({ ...desk, chats }, sampleView())).join()).not.toMatch(/\band\b/);
});
