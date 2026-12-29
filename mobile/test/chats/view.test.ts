import type { Machine } from "../../modules/filament-transport";
import { FIRST_VIEW, type View } from "../../src/chats/types";
import { keptView } from "../../src/chats/view";
import { MACHINES } from "../../src/sample/desk";
import { createStore } from "../../src/store/store";

const set = jest.fn(async () => undefined as never);
const open = (kept?: Partial<View>, all: readonly Machine[] | null = MACHINES) => {
  const machines = createStore<{ all: readonly Machine[] | null }>({ all });
  return { machines, ...keptView({ settings: kept ? { lists: kept } : {}, set }, machines) };
};
beforeEach(() => set.mockClear());

it("opens as the person left it, but for what they asked for as they looked", () => {
  expect(open().view.get()).toEqual(FIRST_VIEW);
  const left = { ...FIRST_VIEW, machine: "pc", nowOpen: false, open: ["m:pc/chat:launch"], projects: { "repo:x": false } };
  const { view } = open({ ...left, earlier: true, older: { "repo:x": 100 } });
  expect(view.get()).toEqual(left);
  // One from an app that knew less of it.
  expect(open({ nowOpen: false }).view.get()).toEqual({ ...FIRST_VIEW, nowOpen: false });
});

it("writes down what is set, and not what is only looked at", () => {
  const { view } = open();
  view.set({ earlier: true });
  view.set({ older: { "repo:x": 100 } });
  expect(set).not.toHaveBeenCalled();
  view.set({ open: ["m:pc/chat:launch"] });
  expect(set).toHaveBeenLastCalledWith("lists", { ...FIRST_VIEW, open: ["m:pc/chat:launch"] });
});

it("keeps nothing of a machine that is let go of", () => {
  const { view, machines } = open({ machine: "srv", chat: "m:srv/chat:crab", open: ["m:srv/chat:a", "m:pc/chat:b"], finished: ["m:srv/chat:a"], projects: { "m:srv/project:a": true, "repo:x": false } }, null);
  expect(view.get().machine).toBe("srv");
  machines.set({ all: MACHINES.filter((machine) => machine.id !== "srv") });
  expect(view.get()).toEqual({ ...FIRST_VIEW, open: ["m:pc/chat:b"], projects: { "repo:x": false } });
  expect(set).toHaveBeenCalledTimes(1);
});
