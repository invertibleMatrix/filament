// A chat's page as its list draws it: what is read on by itself, and what stands under the last turn.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { makeMutable } from "react-native-reanimated";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { HereProvider } from "../../src/chat/here";
import { Transcript } from "../../src/chat/Transcript";
import { ViewerProvider } from "../../src/chat/Viewer";
import { ListsProvider } from "../../src/chats/desk";
import { LookProvider } from "../../src/look/Look";
import { PagesProvider } from "../../src/move/Pages";
import { SheetProvider } from "../../src/parts/Sheet";
import { fakeActs, given } from "../chats/given";
import { KEY, there, turn } from "./there";

const measure = jest.requireMock("@shopify/flash-list/dist/recyclerview/utils/measureLayout");
const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const does = { go: jest.fn(), copy: jest.fn(), fork: jest.fn() };
const settle = (ms = 1500) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_600_000 });
  measure.measureItemLayout.mockImplementation(() => ({ x: 0, y: 0, width: 376, height: 60 }));
});
afterEach(() => jest.useRealTimers());

async function show(o: Parameters<typeof there>[0], answers = {}) {
  const made = there(o);
  Object.assign(made.answers, answers);
  const { desk, view } = given();
  made.chats.show(KEY);
  await settle();
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme="dark"><ListsProvider desk={desk} view={view} acts={fakeActs()}>
      <PagesProvider><SheetProvider><ViewerProvider><HereProvider value={{ chat: made.chat, key: KEY, on: "Main PC", viewOnly: false, ...does }}>
        <Transcript high={makeMutable(0)} foot={0} under={0} />
      </HereProvider></ViewerProvider></SheetProvider></PagesProvider>
    </ListsProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await settle();
  return made;
}
/** The list on a page this high, with so much in it. */
const stands = async (high: number, page = 892) => {
  await fireEvent(screen.getByTestId("said"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 412, height: page } } });
  await fireEvent(screen.getByTestId("said"), "contentSizeChange", 412, high);
  await settle();
};

it("reads on past turns that were all taken back, which are one line, to those that fill the page", async () => {
  const rewound = { line: "L1", from: 10, to: 120, by: "harness", what: "both" };
  const made = await show({ turns: Array.from({ length: 120 }, (_, i) => turn(i + 1, { workCount: 0, tally: null, ...(i > 8 ? { rewound } : {}) })) });
  expect(made.chat.rows.get()).toHaveLength(1);
  await stands(180);
  expect(made.chat.now.get().earlier).toBeLessThan(9);
  expect(made.chat.rows.get().some((row) => row.turn.n === 9 && row.kind === "mine")).toBe(true);
});

it("says that its machine has the chat no more, under the words this phone kept", async () => {
  const first = there({ turns: [turn(1, { workCount: 0, tally: null })] });
  first.chats.show(KEY);
  await settle();
  await show({ page: JSON.parse(JSON.stringify(first.pages.at(-1))) }, { "/api/sessions/c/transcript": undefined });
  expect(screen.getByText("Answer 1", { includeHiddenElements: true })).toBeTruthy();
  expect(screen.getByText("This chat is on Main PC no more. These are the words this phone kept of it.", { includeHiddenElements: true })).toBeTruthy();
});
