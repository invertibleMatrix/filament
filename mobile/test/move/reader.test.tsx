import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AccessibilityInfo, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { LookProvider } from "../../src/look/Look";
import { Words } from "../../src/look/Words";
import { DeepPages, useDeep } from "../../src/move/Deep";
import { PageRow, PagesProvider, usePages } from "../../src/move/Pages";
import { Item } from "../../src/parts/Group";
import { MenuItems, MenuProvider, useMenu } from "../../src/parts/Menu";
import { Press } from "../../src/parts/Press";
import { Scroll } from "../../src/parts/Scroll";
import { Sheet, SheetProvider, useSheet } from "../../src/parts/Sheet";

const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const at = { x: 0, y: 0, w: 0, h: 0 };
let pages: ReturnType<typeof usePages>, sheets: ReturnType<typeof useSheet>, deep: ReturnType<typeof useDeep>;
let begins: string[];
let tells: (on: boolean) => void;

const Name = ({ children }: { children: string }) => <Words testID={children} accessibilityRole="header">{children}</Words>;
function Chats() {
  const menu = useMenu();
  sheets = useSheet();
  deep = useDeep();
  pages = usePages();
  const model = () => sheets.open(<Sheet title="Model"><Text>Opus</Text></Sheet>);
  return (
    <View>
      <Name>Chats</Name>
      <Press testID="first" label="First chat" onPress={() => pages.go(2)} />
      <Press testID="second" label="Second chat" onPress={() => menu.open({ at, body: <MenuItems items={[{ label: "Model", onPress: model }, { label: "Pin", onPress: () => {} }]} /> })} />
      <Press testID="third" label="Settings" onPress={() => deep.open(<View><Press testID="back" label="Back" onPress={() => deep.close()} /><Name>Settings</Name></View>)} />
    </View>
  );
}
const Chat = () => <View><Press testID="leave" label="Back" onPress={() => pages.go(1)} /><Press testID="chat" names label="A chat" onPress={() => {}} /></View>;

const pass = async () => {
  for (const ms of [300, 600, 1500]) await act(async () => { jest.advanceTimersByTime(ms); });
};
const press = async (label: string) => {
  await fireEvent(screen.getByLabelText(label), "buttonPress", { nativeEvent: {} });
  await pass();
};
const reader = async (on: boolean) => {
  await act(async () => tells(on));
  begins = [];
};

beforeEach(async () => {
  jest.useFakeTimers();
  begins = [];
  jest.spyOn(AccessibilityInfo, "isScreenReaderEnabled").mockResolvedValue(false);
  jest.spyOn(AccessibilityInfo, "addEventListener").mockImplementation(((name: string, told: (on: boolean) => void) => {
    if (name === "screenReaderChanged") tells = told;
    return { remove: () => {} };
  }) as never);
  jest.spyOn(AccessibilityInfo, "sendAccessibilityEvent").mockImplementation((host) => { begins.push((host as unknown as { props: { testID: string } }).props.testID); });
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme="dark"><PagesProvider><MenuProvider><SheetProvider><DeepPages>
      <PageRow pages={[null, <Chats key="1" />, <Chat key="2" />, null]} dock={null} />
    </DeepPages></SheetProvider></MenuProvider></PagesProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await pass();
});
afterEach(() => jest.useRealTimers());

it("begins at the name of what opens, and goes on from what opened it", async () => {
  await reader(true);
  await press("First chat");
  expect(begins).toEqual(["chat"]);
  await press("Back");
  expect(begins).toEqual(["chat", "first"]);
  await press("Settings");
  expect(begins.at(-1)).toBe("Settings");
  await press("Back");
  expect(begins).toEqual(["chat", "first", "Settings", "third"]);
  await reader(false);
  await press("First chat");
  expect(begins).toEqual([]);
});

it("begins at a menu's first row, and comes back from what that opened to the row that was held", async () => {
  await reader(true);
  await press("Second chat");
  expect(begins).toHaveLength(1);
  await press("Model");
  // The sheet is what comes in; the menu, as it goes, has no word.
  await fireEvent(screen.getByTestId("sheet"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 396, height: 400 } } });
  await pass();
  expect(begins).toHaveLength(2);
  await press("Close Model");
  expect(begins).toHaveLength(3);
  expect(begins.at(-1)).toBe("second");
});

it("lets a text that is touched move nothing, but for a screen reader", async () => {
  await reader(false);
  await render(<GestureHandlerRootView><Scroll testID="scroll"><Text>Words</Text></Scroll></GestureHandlerRootView>);
  expect(screen.getByTestId("scroll").props.scrollsChildToFocus).toBe(false);
  await reader(true);
  expect(screen.getByTestId("scroll").props.scrollsChildToFocus).toBe(true);
});

it("reads out what is news, once it rests, and only to a screen reader", async () => {
  const aloud: string[] = [];
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((words) => { aloud.push(words); });
  const shows = (words: string) => <LookProvider theme="dark"><Words says>{words}</Words></LookProvider>;
  await reader(false);
  const view = await render(shows("Searching…"));
  await pass();
  expect(aloud).toEqual([]);
  await reader(true);
  await view.rerender(shows("1"));
  await view.rerender(shows("12"));
  await pass();
  await view.rerender(shows("12"));
  await pass();
  expect(aloud).toEqual(["12"]);
});

it("keeps a button at the end of a row in reach", async () => {
  await render(
    <LookProvider theme="dark">
      <Item title="Never rm" sub="a rule" end={<Press label="Forget" onPress={() => {}} />} />
      <Item title="An account" onPress={() => {}} end={<Press label="Add" onPress={() => {}} />} />
      <Item title="What it is" value="4" />
    </LookProvider>,
  );
  const held = (label: string) => {
    for (let at = screen.getByLabelText(label).parent; at; at = at.parent) if (at.props.accessible) return true;
    return false;
  };
  expect([held("Forget"), held("Add")]).toEqual([false, false]);
  // One that only says something is read whole, and is no button.
  const says = screen.getByLabelText("What it is, 4");
  expect([says.props.accessible, says.props.accessibilityRole]).toEqual([true, undefined]);
});
