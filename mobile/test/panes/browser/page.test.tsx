// A chat's browser as the person works it from the phone: where it is, the page under the fingers, who has it, and the
// keys they write with.
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { Platform, StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { createGestureController } from "react-native-gesture-handler/jest-utils";
import { SafeAreaProvider } from "react-native-safe-area-context";
import type { CastProps, Machine } from "../../../modules/filament-transport";
import { createActs } from "../../../src/acts/acts";
import { Asking, Lists } from "../../../src/acts/doing";
import { useLists } from "../../../src/chats/desk";
import { LookProvider } from "../../../src/look/Look";
import { MineProvider, type Mine } from "../../../src/machines/mine";
import { DeepPages, useDeep } from "../../../src/move/Deep";
import { PagesProvider } from "../../../src/move/Pages";
import { MenuProvider } from "../../../src/parts/Menu";
import { SheetProvider } from "../../../src/parts/Sheet";
import { ToastProvider } from "../../../src/parts/Toast";
import { MACHINES } from "../../../src/sample/desk";
import { createStore } from "../../../src/store/store";
import type { CastEars } from "../../../src/wire/line";
import { machinesOf, scoped } from "../../around/there";
import { laid, press, sheet, toast } from "../../asks/there";

jest.mock("../../../modules/filament-transport", () => {
  const { View } = require("react-native");
  const { jsx } = require("react/jsx-runtime");
  return { ...jest.requireActual("../../../modules/filament-transport"), CastView: (props: CastProps) => jsx(View, props) };
});

const metrics = { frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const TAB = { id: "t1", url: "https://shop.test/cart", title: "Your cart", shown: true, size: { width: 1280, height: 800 }, droveAt: null as number | null };
const ROUTE = "/sessions/touch/browser";

let there: ReturnType<typeof machinesOf>;
let acts: ReturnType<typeof useLists>["acts"];
let deep: ReturnType<typeof useDeep>;
let st: any;
let ears: CastEars;
let told: any[];
const cast = { key: "r-7", stop: jest.fn(), seen: jest.fn(), again: jest.fn(), input: (one: any) => reached.line && !!told.push(one) };
const reached = { line: true };
const Reach = () => {
  acts = useLists().acts;
  deep = useDeep();
  return null;
};
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const acted = () => there.asked.filter(({ ask }) => ask === `POST ${ROUTE}`).map(({ body }) => body);

/** The browser of a chat, opened; `live`: its page is on the phone. */
async function open({ all = MACHINES, live = true, running = false }: { all?: readonly Machine[]; live?: boolean; running?: boolean } = {}) {
  there = machinesOf({ [`pc GET ${ROUTE}`]: () => st, [`pc POST ${ROUTE}`]: ({ act: what }: any) => {
    if (what === "take" || what === "give") st = { ...st, taken: what === "take", takenAt: what === "take" ? 7 : null };
    return { ok: true, state: st };
  } }, { all, rows: { pc: [{ id: "chat:touch", chain: "touch", title: "Touch controls", when: 1 }, ...(running ? [{ id: "now:chat:touch", key: "chat:touch", chain: "touch", thread: null, group: "works", title: "Touch controls", fact: "", tone: "", tile: "model", at: 1, under: [] }] : [])] } });
  const { made: has, send, wire, lines } = there;
  (lines.pc as any).cast = (_chain: string, heard: CastEars) => { ears = heard; return cast; };
  const mine = {
    chats: { at: () => undefined },
    acts: createActs({ send, changes: has.changes, box: {}, desk: has, machines: has.machines, library: has.library, lists: { again: jest.fn() } } as unknown as Parameters<typeof createActs>[0]),
    desk: has.desk, view: has.view, inbox: has.inbox, wire, send, said: there.said, notes: null, machines: { now: createStore(has.machines.get()) },
  } as unknown as Mine;
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><MineProvider mine={mine}><LookProvider theme="dark"><ToastProvider>
      <Lists><PagesProvider><MenuProvider><SheetProvider><DeepPages><Asking /><Reach /></DeepPages></SheetProvider></MenuProvider></PagesProvider></Lists>
    </ToastProvider></LookProvider></MineProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await pass(300);
  await act(async () => acts.browser({ machine: "pc", chain: "touch" }));
  await pass(1200);
  if (!live) return;
  await act(async () => { fireEvent(screen.getByTestId("browser-room"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 600 } } }); });
  await draws("t1");
}
const draws = async (tab: string, size = { width: 1280, height: 800 }) => {
  await act(async () => {
    ears.state({ on: true, tab });
    (screen.getByTestId("browser-cast", { includeHiddenElements: true }).props as any).onShown({ nativeEvent: { tab, ...size } });
  });
  await pass(50);
};
const field = async (kind: string) => {
  await act(async () => ears.field(kind));
  await pass(50);
};
function taps(at: { x: number; y: number }) {
  const finger = createGestureController("browser-tap");
  finger.begin(at);
  finger.activate(at);
  finger.end();
}
const written = () => screen.getByTestId("browser-typed", { includeHiddenElements: true });

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  told = [];
  st = { available: true, tabs: [TAB], taken: false, sites: ["shop.test"], busy: null };
});
afterEach(() => jest.useRealTimers());

it("says where the page is, and goes where the person writes", async () => {
  await open();
  await press(screen, /^shop\.test\/cart, on Main PC/);
  await act(async () => { fireEvent.changeText(screen.getByLabelText("Address"), " docs.test "); });
  await act(async () => { fireEvent(screen.getByLabelText("Address"), "submitEditing"); });
  await pass(100);
  expect(acted()).toEqual([{ act: "navigate", url: "docs.test" }]);
  await press(screen, "Load it again");
  await press(screen, "The page before");
  await press(screen, "The page after");
  expect(acted().slice(1)).toEqual([{ act: "reload" }, { act: "back" }, { act: "forward" }]);
});

it("has room for the first picture before the page's shape is known, and then that shape", async () => {
  await open({ live: false });
  await act(async () => { fireEvent(screen.getByTestId("browser-room"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 600 } } }); });
  const room = () => StyleSheet.flatten(screen.getByTestId("browser-cast", { includeHiddenElements: true }).parent!.props.style);
  expect(room()).toMatchObject({ width: 400, height: 600 });
  await draws("t1");
  expect(room()).toMatchObject({ width: 400, height: 250 });
});

it("presses the page where the finger is, and writes what its field is given", async () => {
  await open();
  await act(async () => { taps({ x: 200, y: 125 }); });
  await pass(300);
  expect(told.map(({ type, x, y }) => [type, x, y])).toEqual([["mouseMoved", 640, 400], ["mousePressed", 640, 400], ["mouseReleased", 640, 400]]);
  told = [];
  await field("email");
  expect(written().props).toMatchObject({ keyboardType: "email-address", autoCorrect: false });
  await act(async () => { fireEvent(written(), "focus"); });
  await act(async () => { fireEvent.changeText(written(), "a"); });
  await act(async () => { fireEvent.changeText(written(), "ann@shop.test"); });
  await act(async () => { fireEvent(written(), "submitEditing"); });
  expect(told.filter(({ type }) => type !== "keyUp").map(({ kind, key, text }) => (kind === "text" ? text : key))).toEqual(["a", "nn@shop.test", "Enter"]);
  told = [];
  // Nothing of it stands on the phone any more: what is taken back is the page's.
  await act(async () => { fireEvent(written(), "keyPress", { nativeEvent: { key: "Backspace" } }); });
  await press(screen, "tab");
  expect(told.filter(({ type }) => type !== "keyUp").map(({ key }) => key)).toEqual(["Backspace", "Tab"]);
  await field("password");
  expect(written().props.secureTextEntry).toBe(true);
});

it("writes a password in a field that was never an email's, where the phone would remember it", async () => {
  await open();
  await field("email");
  const was = written();
  await field("password");
  expect(written().props.secureTextEntry).toBe(true);
  expect(written() === was).toBe(Platform.OS !== "android");
});

it("writes on from what the page was told, whatever the keyboard keeps", async () => {
  await open();
  await act(async () => ears.field("text"));
  await act(async () => { fireEvent.changeText(written(), "ab"); });
  // The phone had a letter on its way as the field was emptied: what stood there comes along, and is not written twice.
  await act(async () => ears.field("text"));
  told = [];
  await act(async () => { fireEvent.changeText(written(), "abc"); });
  expect(told.filter(({ type }) => type !== "keyUp").map(({ key, text }) => key ?? text)).toEqual(["c"]);
  // With no line nothing is there to be taken back.
  reached.line = false;
  await pass(1000);
  await act(async () => { fireEvent.changeText(written(), "abcd"); });
  reached.line = true;
  await pass(1000);
  told = [];
  await act(async () => { fireEvent.changeText(written(), "x"); });
  expect(told.filter(({ type }) => type !== "keyUp").map(({ key, text }) => key ?? text)).toEqual(["x"]);
});

it("scrolls the page with a finger, and holds what is held", async () => {
  await open();
  await act(async () => {
    const finger = createGestureController("browser-scroll");
    finger.begin({ x: 200, y: 200 });
    finger.activate({ x: 200, y: 190, translationX: 1, translationY: -10 });
    finger.update({ x: 200, y: 90, translationX: 4, translationY: -110 });
    finger.end();
  });
  await pass(100);
  expect(told[0]).toMatchObject({ type: "mouseWheel", deltaX: 0, deltaY: 320, x: 640 });
  told = [];
  await act(async () => {
    const finger = createGestureController("browser-drag");
    finger.begin({ x: 100, y: 100 });
    finger.activate({ x: 100, y: 100 });
    finger.update({ x: 200, y: 100 });
    finger.end();
  });
  await pass(50);
  expect(told.map(({ type, x }) => `${type} ${x}`)).toEqual(["mouseMoved 320", "mousePressed 320", "mouseMoved 640", "mouseReleased 640"]);
});

it("says who has the page, and takes it over and gives it back", async () => {
  st = { ...st, tabs: [{ ...TAB, busy: true, droveAt: Date.now() }], busy: { words: "Clicks Buy now", by: "Checker" } };
  await open({ running: true });
  const own = () => within(screen.getByTestId("browser-own"));
  expect(own().getByText("Checker is using this page")).toBeTruthy();
  expect(own().getByText("Clicks Buy now")).toBeTruthy();
  await act(async () => { taps({ x: 9, y: 9 }); });
  expect(told).toEqual([]);
  await press(screen, "Take over");
  expect(own().getByText("You have this page")).toBeTruthy();
  await act(async () => { taps({ x: 9, y: 9 }); });
  expect(told).toHaveLength(3);
  // Left, it is the agent's again.
  await act(async () => deep.close());
  await pass(1500);
  expect(acted()).toEqual([{ act: "take" }, { act: "give", at: 7 }]);
  expect(cast.stop).toHaveBeenCalled();
});

it("has the page any size, a phone's own among them", async () => {
  await open();
  await press(screen, "Fit the page to this phone");
  await press(screen, "The page's size");
  await laid();
  await press(sheet(), /^Tablet/);
  await press(screen, "The page's size");
  await laid();
  await act(async () => { fireEvent.changeText(sheet().getByLabelText("Width, 320 to 2560"), "900"); });
  await press(sheet(), "Set that size");
  expect(acted()).toEqual([{ act: "size", width: 400, height: 600 }, { act: "size", size: "tablet" }, { act: "size", width: 900, height: 800 }]);
});

it("lists its tabs, and shows, opens and closes one", async () => {
  st = { ...st, tabs: [TAB, { ...TAB, id: "t2", url: "http://localhost:5173/", title: "", shown: false, by: "Builder" }] };
  await open();
  await press(screen, "Tabs, 2 open");
  await laid();
  await press(sheet(), "Close Your cart");
  await press(sheet(), "localhost:5173, Builder · localhost:5173");
  await press(screen, "Tabs, 2 open");
  await laid();
  await press(sheet(), "New tab");
  expect(acted()).toEqual([{ act: "close", tab: "t1" }, { act: "select", tab: "t2" }, { act: "new" }]);
});

it("forgets a site, and clears what sites kept only after a yes", async () => {
  await open();
  await press(screen, "More");
  const menu = await laid("menu");
  expect(menu.getByText("Open it in this phone's browser")).toBeTruthy();
  await press(menu, /^shop\.test/);
  await press(screen, "More");
  await press(await laid("menu"), /^Clear the browser's data/);
  await laid();
  expect(acted()).toEqual([{ act: "forbid", site: "shop.test" }]);
  await press(sheet(), "Clear");
  expect(acted().at(-1)).toEqual({ act: "clear" });
});

it("says in words what there is no page for", async () => {
  st = { ...st, available: false, tabs: [] };
  await open({ live: false });
  expect(screen.getByText(/^No browser here yet/)).toBeTruthy();
  st = { ...st, available: true };
  await pass(1600);
  expect(screen.getByText(/^No page yet/)).toBeTruthy();
  st = { ...st, tabs: [TAB] };
  await pass(1600);
  expect(screen.getByText("The page is coming…")).toBeTruthy();
  await act(async () => ears.state({ on: false, tab: null, why: "This app casts nothing" }));
  expect(screen.getByText("This app casts nothing")).toBeTruthy();
});

it("shows a phone that may only look nothing of it", async () => {
  await open({ all: scoped(MACHINES, "view"), live: false });
  expect(screen.getByText(/^A view-only device does not see/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "More" })).toBeNull();
  expect(there.asked.filter(({ ask }) => ask.endsWith(ROUTE))).toEqual([]);
});

it("says why an act was not done", async () => {
  await open();
  there.answers[`pc POST ${ROUTE}`] = new Error("no tab t1 in this chat");
  await press(screen, "Load it again");
  expect(toast()?.getByText(/no tab t1 in this chat/)).toBeTruthy();
});
