import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { BackHandler, Text } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { createGestureController } from "react-native-gesture-handler/jest-utils";
import { getAnimatedStyle } from "react-native-reanimated";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { LookProvider } from "../../src/look/Look";
import { Sheet, SheetProvider, SheetScroll, useSheet } from "../../src/parts/Sheet";

const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
/** What it is laid out at, and how far it goes to be out of sight: over the phone's own edge, and a margin more. */
const HIGH = 400;
const AWAY = HIGH + 18 + 8;
let sheets: ReturnType<typeof useSheet>;
const Reach = () => { sheets = useSheet(); return null; };
let backs: (() => boolean)[];

const pass = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
/** Long enough for anything to come to rest, in two goes: what the first one sets off runs in the second. */
const settle = async () => {
  await pass(300);
  await pass(1500);
};
const drawn = (what: string) => (getAnimatedStyle as unknown as (el: unknown) => { opacity: number; transform: { translateY: number }[] })(screen.getByTestId(what));
const open = async (name = "Mode") => {
  await act(async () => sheets.open(<Sheet title={name}><SheetScroll><Text>{`In ${name}`}</Text></SheetScroll></Sheet>));
  // Until its height is known it cannot be seen.
  expect(drawn("sheet").opacity).toBe(0);
  await fireEvent(screen.getByTestId("sheet"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 396, height: HIGH } } });
  await settle();
};
const down = () => drawn("sheet").transform[0].translateY;
/** The list under the finger, `y` down. */
const scrolled = (y: number) => fireEvent.scroll(screen.getByTestId("sheet-scroll"), { nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 396, height: 900 }, layoutMeasurement: { width: 396, height: 300 } } });

beforeEach(async () => {
  jest.useFakeTimers();
  backs = [];
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_, ask) => {
    backs.push(ask as () => boolean);
    return { remove: () => { backs = backs.filter((b) => b !== ask); } };
  });
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme="dark"><SheetProvider><Text>Under</Text><Reach /></SheetProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
});
afterEach(() => jest.useRealTimers());

it("rises from under the screen, and goes with Back, a tap beside it, or the sheet's own word", async () => {
  await open();
  expect(down()).toBeCloseTo(0);
  await act(async () => { expect(backs.at(-1)!()).toBe(true); });
  // On its way out it no longer hears Back, nor a finger.
  expect(backs).toHaveLength(0);
  await settle();
  expect(screen.queryByText("In Mode")).toBeNull();
  await open();
  await fireEvent(screen.getByLabelText("Close Mode"), "buttonPress", { nativeEvent: {} });
  await settle();
  expect(screen.queryByText("In Mode")).toBeNull();
  await open();
  await act(async () => sheets.close());
  await settle();
  expect(screen.queryByText("In Mode")).toBeNull();
});

it("follows the finger, settles back from a small pull and goes from a large one or a throw", async () => {
  await open();
  const pan = createGestureController("sheet");
  const pull = async (to: number, velocityY = 0) => {
    await act(async () => { pan.begin(); pan.activate({ translationY: 8 }); pan.update({ translationY: 30 }); pan.update({ translationY: to }); });
    await pass(17);
    const at = down();
    await act(async () => { pan.end({ translationY: to, velocityY }); });
    await settle();
    return at;
  };
  expect(await pull(108)).toBeCloseTo(100);
  expect(down()).toBeCloseTo(0);
  expect(await pull(58, 900)).toBeCloseTo(50);
  expect(screen.queryByText("In Mode")).toBeNull();
  await open();
  await pull(8 + AWAY / 2);
  expect(screen.queryByText("In Mode")).toBeNull();
});

it("lets the list scroll back to its top first, then takes the same pull over", async () => {
  await open();
  const pan = createGestureController("sheet");
  const list = createGestureController("sheet-list");
  await act(async () => { await scrolled(120); });
  await act(async () => { list.begin(); pan.begin(); pan.activate({ translationY: 8 }); pan.update({ translationY: 60 }); });
  await pass(17);
  expect(down()).toBeCloseTo(0);
  await act(async () => { await scrolled(0); });
  await act(async () => { pan.update({ translationY: 80 }); pan.update({ translationY: 130 }); });
  await pass(17);
  expect(down()).toBeCloseTo(70);
  await act(async () => { pan.cancel(); });
  await settle();
  expect(down()).toBeCloseTo(0);
});

it("keeps a screen reader in it: what it lies over is hidden until it goes", async () => {
  expect(screen.queryByText("Under")).not.toBeNull();
  await open();
  expect(screen.queryByText("Under")).toBeNull();
  expect(screen.queryByText("In Mode")).not.toBeNull();
  await act(async () => sheets.close());
  expect(screen.queryByText("Under")).not.toBeNull();
});

it("has one sheet at a time, and a late close shuts only the sheet it was said to", async () => {
  await open();
  await act(async () => sheets.close("seen"));
  expect(screen.getByText("In Mode")).toBeTruthy();
  await open("Model");
  expect(screen.queryByText("In Mode")).toBeNull();
  expect(screen.getByText("In Model")).toBeTruthy();
  await act(async () => sheets.close("seen"));
  await settle();
  expect(screen.queryByText("In Model")).toBeNull();
  expect(screen.getByText("Under")).toBeTruthy();
});
