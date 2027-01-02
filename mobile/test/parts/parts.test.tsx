import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Dimensions, StyleSheet, Text } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { PagesProvider, usePages } from "../../src/move/Pages";
import { Button, Round } from "../../src/parts/Button";
import { Dock } from "../../src/parts/Dock";
import { Press } from "../../src/parts/Press";
import * as feel from "../../src/parts/feel";

const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const around = (node: React.ReactNode) => (
  <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}>{node}</SafeAreaProvider></GestureHandlerRootView>
);

it("answers a touch natively, sinks as a button and only lights up as a row", async () => {
  await render(around(<>
    <Press testID="row" onPress={() => {}}><Text>Row</Text></Press>
    <Press testID="button" sinks onPress={() => {}}><Text>Button</Text></Press>
  </>));
  expect(screen.getByTestId("row").props).toMatchObject({ activeScale: 1, activeUnderlayOpacity: 1, tapAnimationInDuration: 40, tapAnimationOutDuration: 280 });
  expect(screen.getByTestId("button").props.activeScale).toBe(0.945);
});

it("opens the held menu with a tap of the motor, and by name for a screen reader without one", async () => {
  const motor = jest.spyOn(feel, "heldTap").mockImplementation(() => {});
  const held = jest.fn();
  await render(around(<Press testID="row" onHold={held}><Text>Row</Text></Press>));
  const row = screen.getByTestId("row");
  expect(row.props.longPressDuration).toBe(380);
  await fireEvent(row, "accessibilityAction", { nativeEvent: { actionName: "longpress" } });
  expect(held).toHaveBeenCalledTimes(1);
  await fireEvent(row, "buttonLongPress", { nativeEvent: {} });
  expect(held).toHaveBeenCalledTimes(2);
  expect(motor).toHaveBeenCalledTimes(1);
});

it("says what a button without words does", async () => {
  await render(around(<><Round icon="search" label="Search" onPress={() => {}} count={120} /><Button icon="ellipsis" label="More ways" onPress={() => {}} /></>));
  expect(screen.getByRole("button", { name: "Search" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "More ways" })).toBeTruthy();
  expect(screen.getByText("99+")).toBeTruthy();
});

let pages: ReturnType<typeof usePages>;
const Reach = () => { pages = usePages(); return null; };

it("moves the dock's thumb with the pages and says which one is open", async () => {
  jest.useFakeTimers();
  const search = jest.fn();
  await render(around(<PagesProvider><Dock needs={3} onSearch={search} onNew={() => {}} /><Reach /></PagesProvider>));
  const inbox = screen.getByRole("button", { name: "Inbox, 3 waiting for you" });
  expect(inbox.props.accessibilityState).toEqual({ selected: false });
  await fireEvent(inbox, "buttonPress", { nativeEvent: {} });
  await act(async () => { jest.advanceTimersByTime(1500); });
  expect(pages.at.value).toBe(0);
  expect(screen.getByRole("button", { name: "Inbox, 3 waiting for you" }).props.accessibilityState).toEqual({ selected: true });
  expect(StyleSheet.flatten(screen.getByRole("button", { name: "Chats" }).props.style).width).toBe(108);
  jest.useRealTimers();
});

it("keeps the whole dock on a narrow phone", async () => {
  const narrow = (width: number) => {
    jest.spyOn(Dimensions, "get").mockReturnValue({ width, height: 640, scale: 2, fontScale: 1 });
    return around(<PagesProvider><Dock needs={0} onSearch={() => {}} onNew={() => {}} /></PagesProvider>);
  };
  const wide = () => StyleSheet.flatten(screen.getByRole("button", { name: "Chats" }).props.style).width as number;
  for (const width of [360, 320]) {
    const view = await render(narrow(width));
    // The two round buttons, the gaps, the tabs' own edge.
    expect(wide() * 2 + 10 + 56 * 2 + 10 * 2 + 14 * 2).toBeLessThanOrEqual(width);
    await view.unmount();
  }
  jest.restoreAllMocks();
});
