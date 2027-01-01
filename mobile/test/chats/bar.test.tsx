import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { BackHandler, StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import * as makers from "../../../src/ui/harness/lib/makers.js";
import { Bar } from "../../src/chats/Bar";
import { foldNow, foldProject, ListsProvider } from "../../src/chats/desk";
import type { View } from "../../src/chats/types";
import { dark, light } from "../../src/look/colors";
import { LookProvider } from "../../src/look/Look";
import { MineProvider, type Mine } from "../../src/machines/mine";
import { MenuProvider } from "../../src/parts/Menu";
import { SheetProvider } from "../../src/parts/Sheet";
import { ToastProvider } from "../../src/parts/Toast";
import { sampleRows } from "../../src/sample/desk";
import { createStore } from "../../src/store/store";
import { fakeActs, given } from "./given";

const measure = jest.requireMock("@shopify/flash-list/dist/recyclerview/utils/measureLayout");
const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };

let made: ReturnType<typeof given>;
let backs: (() => boolean)[];
const acts = fakeActs();
const open = jest.fn();
const standing = { state: "joining", since: 0, why: null, way: null, out: false };

beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_000_000 });
  jest.clearAllMocks();
  measure.measureItemLayout.mockImplementation(() => ({ x: 0, y: 0, width: 412, height: 20 }));
  backs = [];
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_, ask) => {
    backs.push(ask as () => boolean);
    return { remove: () => { backs = backs.filter((b) => b !== ask); } };
  });
});
afterEach(() => {
  made.close();
  jest.useRealTimers();
});

const show = async ({ theme = "dark", about = {}, ...o }: { theme?: "dark" | "light"; about?: Record<string, { old: boolean }> } & Parameters<typeof given>[0] = {}) => {
  made = given({ rows: sampleRows(Date.now(), 40), ...o, view: { open: ["m:mac/chat:arena", "m:pc/chat:launch"], ...o.view } });
  const mine = {
    machines: { now: createStore({ ...made.machines.get(), about, gone: null }), phone: async () => "Galaxy" },
    wire: { at: () => ({ standing: createStore(standing) }) },
  } as unknown as Mine;
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme={theme}><MineProvider mine={mine}><ToastProvider>
      <ListsProvider desk={made.desk} view={made.view} acts={acts}><MenuProvider><SheetProvider><Bar onOpen={open} /></SheetProvider></MenuProvider></ListsProvider>
    </ToastProvider></MineProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await settle();
};
const settle = () => act(async () => { jest.advanceTimersByTime(1500); });
const press = (el: ReturnType<typeof screen.getByTestId>) => fireEvent(el, "buttonPress", { nativeEvent: {} });
const hold = async (id: string) => {
  await fireEvent(screen.getByTestId(id), "buttonLongPress", { nativeEvent: {} });
  return menu();
};
const menu = async () => {
  await fireEvent(screen.getByTestId("menu"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 318, height: 400 } } });
  await settle();
  return within(screen.getByTestId("menu"));
};
const label = (id: string) => screen.getByTestId(id).props.accessibilityLabel;
const styleOf = (words: string) => StyleSheet.flatten(screen.getAllByText(words)[0]!.props.style);

it.each([["dark", dark], ["light", light]] as const)("draws each kind of row in %s", async (theme, c) => {
  await show({ theme, view: { finished: ["m:pc/chat:launch"] } });
  for (const words of ["Now", "Needs you", "Working", "Done", "Pinned", "Spaces", "Launch week", "Projects", "Library", "Memory", "214", "Accounts & limits", "3 finished", "Phone frames", "balance/warden", "↑4"])
    expect([words, screen.queryAllByText(words).length > 0]).toEqual([words, true]);
  expect(styleOf("Asks to run a command").color).toBe(c.needs);
  expect(styleOf("The last run failed").color).toBe(c.err);
  expect(styleOf("step 31").color).toBe(c.l3);
  expect(styleOf("Touch controls on phones").color).toBe(c.l1);
});

it("cuts what a thread's work is at before its name", async () => {
  await show();
  const [name, fact] = ["thread-name", "thread-fact"].map((id) => StyleSheet.flatten(within(screen.getByTestId("under-m:pc/chat:sync")).getByTestId(id).props.style));
  // By a basis of nothing the name had what was left over, which a long one left none of.
  expect([name!.flex, name!.flexBasis]).toEqual([undefined, undefined]);
  expect(fact!.flexShrink / name!.flexShrink).toBeGreaterThan(100);
  expect(fact!.minWidth).toBeGreaterThan(0);
});

it("says a row in words to one who does not see its marks", async () => {
  await show();
  expect(label("now-m:pc/chat:touch")).toBe("Touch controls on phones, waits for you, Asks to run a command, orbit-drift, on Main PC, now");
  expect(label("now-m:mac/chat:mob")).toBe("Filament mobile apps, waits for you, 4 threads · step 4, filament, on MacBook Pro, now");
  // The machine is named in its own color, as the menu of machines draws it.
  expect(within(screen.getByTestId("now-m:mac/chat:mob")).getByText("MacBook Pro")).toBeTruthy();
  expect(label("under-m:srv/chat:night")).toBe("Nightly builds for both stores, waits for you, asks which channel, on build-1 server");
  expect(label("under-m:mac/chat:and")).toBe("Android app, at work, step 31, on MacBook Pro");
  expect(label("chat-m:pc/chat:warden")).toBe("Warden boss balance, balance/warden, 4 commits not on main, on Main PC, 6h");
  expect(label("chat-m:mac/chat:arena")).toBe("Arena level, 2 threads, on MacBook Pro, 2h");
  await act(async () => { foldNow(made.view); foldProject(made.view, "repo:github.com/you/orbit-drift", false); });
  expect(label("project-repo:github.com/you/orbit-drift")).toBe("orbit-drift, 4 chats, A chat in it waits for you · 1 working in it");
  await act(async () => foldNow(made.view));
  await act(async () => made.view.set({ machine: "pc" }));
  expect(label("now-m:pc/chat:touch")).not.toContain("Main PC");
});

it("draws the row a step belongs to, and no other", async () => {
  await show();
  const drawn = jest.spyOn(makers, "makerOf");
  await act(async () => made.say("mac", [{ id: "now:chat:and", fact: "step 32" }]));
  expect(screen.getByText("step 32")).toBeTruthy();
  expect(drawn).toHaveBeenCalledTimes(1);
  drawn.mockRestore();
});

it("opens a chat, folds its threads and folds Now", async () => {
  await show();
  await press(screen.getByTestId("chat-m:pc/chat:cache"));
  expect(open).toHaveBeenCalledWith("m:pc/chat:cache");
  await press(screen.getByLabelText("3 finished"));
  expect(screen.getByTestId("chat-m:pc/chat:press")).toBeTruthy();
  await press(screen.getByLabelText("Fold the threads of Mobile launch plan"));
  expect(screen.queryByTestId("chat-m:pc/chat:press")).toBeNull();
  await press(screen.getByLabelText("Now, 3 waiting for you"));
  expect(screen.queryByTestId("now-m:pc/chat:touch")).toBeNull();
  // Folded away, it stands at home, where its project says so.
  expect(screen.getByTestId("chat-m:pc/chat:touch")).toBeTruthy();
});

it("shows older rows of a project, and the older of what is done, as they are asked for", async () => {
  await show({ rows: sampleRows(Date.now(), 55), view: { projects: { "repo:github.com/you/five-hundred": true, "repo:github.com/you/orbit-drift": false, "repo:github.com/you/filament": false } } });
  measure.measureItemLayout.mockImplementation(() => ({ x: 0, y: 0, width: 412, height: 2 }));
  expect(made.view.get().older).toEqual({});
  await press(screen.getByText("Show older (5)"));
  expect(made.view.get().older).toEqual({ "repo:github.com/you/five-hundred": 100 });
  expect(screen.queryByText("Show older (5)")).toBeNull();
  const done = ["warden", "cache", "rel", "tide"].map((chain, i) => ({ id: `now:chat:${chain}`, key: `chat:${chain}`, chain, thread: null, group: "done", title: chain, project: "x", fact: "finished", tone: "", at: Date.now() - i * 1000, under: [] }));
  await act(async () => made.say("pc", done));
  await press(screen.getByText(/^Earlier \(\d\)$/));
  expect(screen.queryByText(/^Earlier/)).toBeNull();
});

it("keeps a held row's menu on its chat, whatever the list does meanwhile", async () => {
  await show();
  const items = await hold("now-m:srv/chat:crab");
  await act(async () => {
    made.say("srv", [], ["now:chat:crab"]);
    made.say("pc", [{ id: "now:chat:cache", key: "chat:cache", chain: "cache", thread: null, group: "needs", title: "Cache drops entries I still use", project: "filament", fact: "asks", tone: "asks", at: Date.now(), under: [] }]);
  });
  expect(screen.queryByTestId("now-m:pc/chat:cache", { includeHiddenElements: true })).toBeTruthy();
  await press(items.getByText("Archive"));
  expect(acts.archive).toHaveBeenCalledWith("m:srv/chat:crab");
  await settle();
  expect(screen.queryByTestId("menu")).toBeNull();
});

it("gives a flow's row the menu of its chat, and an agent's none", async () => {
  await show();
  const row = { chain: "bake", group: "needs", project: "orbit-drift", tone: "asks", at: Date.now(), under: [] };
  await act(async () => made.say("pc", [
    { ...row, id: "now:flow:f1", key: "flow:f1", thread: null, title: "Bake the arena lighting", fact: "Review the plan" },
    { ...row, id: "now:thread:a3", key: "thread:a3", thread: "a3", agent: "Shader reader", title: "Shader reader", fact: "asks to read a file" },
  ]));
  await fireEvent(screen.getByTestId("now-m:pc/thread:a3"), "buttonLongPress", { nativeEvent: {} });
  expect(screen.queryByTestId("menu")).toBeNull();
  await press((await hold("now-m:pc/flow:f1")).getByText("Archive"));
  expect(acts.archive).toHaveBeenCalledWith("m:pc/chat:bake");
});

it("says so where the held chat is deleted on its machine", async () => {
  await show();
  const items = await hold("chat-m:pc/chat:rel");
  await act(async () => made.say("pc", [], ["chat:rel"]));
  expect(items.getByText("This chat is gone")).toBeTruthy();
});

it("closes a menu with Back and with a press beside it", async () => {
  await show();
  acts.projects.mockReturnValueOnce([{ machine: "pc", on: "Main PC", project: "filament", name: "filament", cwd: "C:/work", real: true, archived: false, space: false, back: false, viewOnly: false }]);
  await hold("project-repo:github.com/you/filament");
  expect(within(screen.getByTestId("menu")).getByText("New chat in filament")).toBeTruthy();
  await act(async () => { expect(backs.at(-1)!()).toBe(true); });
  await settle();
  expect(screen.queryByTestId("menu")).toBeNull();
  await hold("chat-m:pc/chat:rel");
  await press(screen.getByLabelText("Close the menu"));
  await settle();
  expect(screen.queryByTestId("menu")).toBeNull();
  expect(backs).toHaveLength(0);
});

it("moves no row while a finger is on the list, nor while it flies from one", async () => {
  await show();
  const list = screen.getByTestId("bar");
  const pass = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
  const row = () => screen.queryByTestId("now-m:pc/chat:touch");
  await fireEvent(list, "touchStart");
  await act(async () => made.say("pc", [], ["now:chat:touch", "chat:touch"]));
  expect(row()).toBeTruthy();
  // A finger of two goes, and as the drag begins Android says that the touch is over.
  await fireEvent(list, "touchEnd", { nativeEvent: { touches: [{}] } });
  await pass(1000);
  expect(row()).toBeTruthy();
  await fireEvent(list, "touchCancel", { nativeEvent: { touches: [] } });
  await fireEvent(list, "scrollBeginDrag", { nativeEvent: {} });
  await pass(1000);
  expect(row()).toBeTruthy();
  await fireEvent(list, "scrollEndDrag", { nativeEvent: {} });
  await pass(40);
  await fireEvent(list, "momentumScrollBegin", { nativeEvent: {} });
  await pass(1000);
  expect(row()).toBeTruthy();
  await fireEvent(list, "momentumScrollEnd", { nativeEvent: {} });
  await pass(100);
  expect(row()).toBeNull();
});

it("lists one machine alone, chosen at its top", async () => {
  await show();
  await press(screen.getByLabelText("Showing All machines. Choose a machine"));
  await press((await menu()).getByText("build-1 server"));
  await settle();
  expect(screen.getByLabelText("Showing build-1 server. Choose a machine")).toBeTruthy();
  expect(screen.queryByTestId("now-m:srv/chat:crab")).toBeTruthy();
  expect(screen.queryByTestId("now-m:pc/chat:touch")).toBeNull();
});

it("groups, sorts and filters as the desktop's menu does, and stays open for the next", async () => {
  await show({ rows: { ...sampleRows(Date.now(), 0), pc: [...sampleRows(Date.now(), 0).pc!, { ...sampleRows(Date.now(), 0).pc!.find((row) => row.id === "chat:rel")!, id: "shelf:old", chain: "old", key: "chat:old", title: "An old one", archived: true }] } });
  await press(screen.getByLabelText("Filter and sort"));
  const items = await menu();
  const named = () => items.getAllByRole("button").map((item) => item.props.accessibilityLabel);
  expect(named()).toEqual(["Project", "Machine", "Time", "Updated", "Created", "Now on top", "Show archived", "Rounds and agents", "All machines", "Main PC", "MacBook Pro", "build-1 server", "Expand all"]);
  await press(items.getByLabelText("Machine"));
  expect(screen.getAllByRole("header", { includeHiddenElements: true }).map((head) => head.props.accessibilityLabel).filter(Boolean)).toEqual(["Main PC", "MacBook Pro", "build-1 server"]);
  await press(items.getByLabelText("Time"));
  expect(items.getByLabelText("Time").props.accessibilityState).toMatchObject({ selected: true });
  expect(named()).not.toContain("Expand all");
  await press(items.getByLabelText("Show archived"));
  expect(items.getByLabelText("Show archived").props.accessibilityState).toMatchObject({ checked: true });
  expect(screen.getByTestId("chat-m:pc/chat:old", { includeHiddenElements: true }).props.accessibilityLabel).toMatch(/^An old one, archived, filament, on Main PC, /);
  expect(screen.queryByTestId("chat-m:pc/chat:rel", { includeHiddenElements: true })).toBeNull();
  await press(items.getByLabelText("Show archived"));
  await press(items.getByLabelText("Project"));
  await press(items.getByLabelText("Expand all"));
  await settle();
  expect(screen.queryByTestId("menu")).toBeNull();
  expect(Object.values(made.view.get().projects)).not.toContain(false);
});

it("greys the rows of a machine that does not answer", async () => {
  await show();
  const faded = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style).opacity;
  await act(async () => made.stand("srv", false));
  await act(async () => { jest.advanceTimersByTime(6_100); });
  expect([faded("now-m:srv/chat:crab"), faded("under-m:srv/chat:night"), faded("now-m:pc/chat:touch")]).toEqual([0.5, 0.5, undefined]);
  expect(label("now-m:srv/chat:crab")).toMatch(/, its machine does not answer$/);
  await press(screen.getByLabelText("Showing All machines. Choose a machine"));
  expect((await menu()).getByText("Out of reach: its chats as they last stood")).toBeTruthy();
});

it("says that a machine's Filament is too old, not that it is out of reach", async () => {
  const { srv: _, ...rows } = sampleRows(Date.now(), 0);
  await show({ rows, about: { srv: { old: true } } });
  await act(async () => { jest.advanceTimersByTime(6_100); });
  await press(screen.getByLabelText("Showing All machines. Choose a machine"));
  const items = await menu();
  expect(items.getByText("Its Filament is too old for this app: update it there")).toBeTruthy();
  expect(items.queryByText(/Out of reach/)).toBeNull();
});

it("asks for a computer first of all where the phone has none", async () => {
  await show({ all: [], rows: {} });
  expect(screen.getByText("Pair this phone with a computer")).toBeTruthy();
  expect(screen.queryByText("Library")).toBeNull();
  await press(screen.getByText("Pair a machine"));
  await settle();
  expect(screen.getByTestId("sheet")).toBeTruthy();
});

it("says why a machine it never heard lists nothing", async () => {
  const { srv: _, ...rows } = sampleRows(Date.now(), 0);
  await show({ rows, view: {} satisfies Partial<View> });
  expect(label("unheard-srv")).toBe("build-1 server, Looking for it");
});
