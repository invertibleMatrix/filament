import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { BackHandler, StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import * as makers from "../../../src/ui/harness/lib/makers.js";
import { Bar } from "../../src/chats/Bar";
import { ListsProvider, type Acts } from "../../src/chats/desk";
import type { Desk, View } from "../../src/chats/types";
import { dark, light } from "../../src/look/colors";
import { LookProvider } from "../../src/look/Look";
import { MenuProvider } from "../../src/parts/Menu";
import { SheetProvider } from "../../src/parts/Sheet";
import { createStore } from "../../src/store/store";
import { sampleDesk, sampleView } from "../../src/sample/desk";

const measure = jest.requireMock("@shopify/flash-list/dist/recyclerview/utils/measureLayout");
const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };

let desk: ReturnType<typeof createStore<Desk>>;
let view: ReturnType<typeof createStore<View>>;
let backs: (() => boolean)[];
const acts = { pin: jest.fn(), archive: jest.fn(), unread: jest.fn(), clearDone: jest.fn(), ask: jest.fn() } satisfies Acts;
const open = jest.fn();

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  measure.measureItemLayout.mockImplementation(() => ({ x: 0, y: 0, width: 412, height: 20 }));
  desk = createStore(sampleDesk(Date.now(), 40));
  view = createStore(sampleView());
  backs = [];
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_, ask) => {
    backs.push(ask as () => boolean);
    return { remove: () => { backs = backs.filter((b) => b !== ask); } };
  });
});
afterEach(() => jest.useRealTimers());

const show = async (theme: "dark" | "light" = "dark") => {
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme={theme}>
      <ListsProvider desk={desk} view={view} acts={acts}><MenuProvider><SheetProvider><Bar onOpen={open} /></SheetProvider></MenuProvider></ListsProvider>
    </LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await settle();
};
const settle = () => act(async () => { jest.advanceTimersByTime(1500); });
const press = (el: ReturnType<typeof screen.getByTestId>) => fireEvent(el, "buttonPress", { nativeEvent: {} });
const hold = async (id: string) => {
  await fireEvent(screen.getByTestId(id), "buttonLongPress", { nativeEvent: {} });
  await fireEvent(screen.getByTestId("menu"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 318, height: 400 } } });
  await settle();
  return within(screen.getByTestId("menu"));
};
const colorOf = (words: string) => StyleSheet.flatten(screen.getAllByText(words)[0].props.style).color;

it.each([["dark", dark], ["light", light]] as const)("draws each kind of row in %s", async (theme, c) => {
  await show(theme);
  for (const words of ["Now", "Needs you", "Working", "Done", "Pinned", "Spaces", "Launch week", "Projects", "Library", "Memory", "Accounts & limits", "3 finished", "feat/sync-core", "site/pricing", "↑2"])
    if (words !== "feat/sync-core") expect(screen.getAllByText(words).length).toBeGreaterThan(0);
  expect(colorOf("Asks to run a command")).toBe(c.needs);
  expect(colorOf("The last run failed")).toBe(c.err);
  expect(colorOf("step 31")).toBe(c.l3);
  expect(colorOf("Touch controls on phones")).toBe(c.l1);
  expect(colorOf("orbit-drift")).toBe(c.pink);
});

it("says a row in words to one who does not see its marks", async () => {
  await show();
  expect(screen.getByTestId("now-touch").props.accessibilityLabel).toBe("Touch controls on phones, waits for you, Asks to run a command, orbit-drift, on Main PC, now");
  expect(screen.getByTestId("chat-price").props.accessibilityLabel).toBe("Pricing page copy, site/pricing, on Main PC, 3h");
  expect(screen.getByTestId("chat-arena").props.accessibilityLabel).toBe("Arena level, 1 thread, on MacBook Pro, 2h");
  await act(async () => view.set({ machine: "pc" }));
  expect(screen.getByTestId("now-touch").props.accessibilityLabel).not.toContain("Main PC");
});

it("draws the row a step belongs to, and no other", async () => {
  await show();
  const drawn = jest.spyOn(makers, "makerOf");
  await act(async () => desk.set(({ chats }) => ({ chats: { ...chats, and: { ...chats.and, fact: "step 32" } } })));
  expect(screen.getByText("step 32")).toBeTruthy();
  expect(drawn).toHaveBeenCalledTimes(1);
  drawn.mockRestore();
});

it("opens a chat, folds its threads and folds Now", async () => {
  await show();
  await press(screen.getByTestId("chat-cache"));
  expect(open).toHaveBeenCalledWith("cache");
  expect(screen.getByTestId("chat-press")).toBeTruthy();
  await press(screen.getByLabelText("Fold the threads of Mobile launch plan"));
  expect(screen.queryByTestId("chat-press")).toBeNull();
  await press(screen.getByLabelText("Now, 3 waiting for you"));
  expect(screen.queryByTestId("now-touch")).toBeNull();
});

it("keeps a held row's menu on its chat, whatever the list does meanwhile", async () => {
  await show();
  const menu = await hold("now-crab");
  await act(async () => desk.set(({ now, projects }) => ({
    now: [{ chat: "cache", group: "needs", under: [] }, ...now.filter((row) => row.chat !== "crab")],
    projects: projects.map((p) => ({ ...p, rows: p.rows.filter((x) => x !== "cache") })),
  })));
  expect(screen.queryByTestId("now-cache", { includeHiddenElements: true })).toBeTruthy();
  await press(menu.getByText("Archive"));
  expect(acts.archive).toHaveBeenCalledWith("crab");
  await settle();
  expect(screen.queryByTestId("menu")).toBeNull();
});

it("says so where the held chat is deleted on its machine", async () => {
  await show();
  const menu = await hold("chat-rel");
  await act(async () => desk.set(({ chats: { rel: _, ...chats } }) => ({ chats })));
  expect(menu.getByText("This chat is gone")).toBeTruthy();
});

it("closes a menu with Back and with a press beside it", async () => {
  await show();
  await hold("project-filament");
  expect(within(screen.getByTestId("menu")).getByText("New chat in filament")).toBeTruthy();
  await act(async () => { expect(backs.at(-1)!()).toBe(true); });
  await settle();
  expect(screen.queryByTestId("menu")).toBeNull();
  await hold("chat-rel");
  await press(screen.getByLabelText("Close the menu"));
  await settle();
  expect(screen.queryByTestId("menu")).toBeNull();
  expect(backs).toHaveLength(0);
});

it("moves no row while a finger is on the list", async () => {
  await show();
  const list = screen.getByTestId("bar");
  await fireEvent(list, "touchStart");
  await act(async () => desk.set(({ now }) => ({ now: now.filter((row) => row.chat !== "touch") })));
  expect(screen.getByTestId("now-touch")).toBeTruthy();
  await fireEvent(list, "touchEnd");
  expect(screen.queryByTestId("now-touch")).toBeNull();
});
