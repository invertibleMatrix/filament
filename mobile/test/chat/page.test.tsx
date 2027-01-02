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
import { RUN, runs } from "./run";
import { call, KEY, there, turn } from "./there";

const measure = jest.requireMock("@shopify/flash-list/dist/recyclerview/utils/measureLayout");
const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const does = { go: jest.fn(), copy: jest.fn(), fork: jest.fn(), back: jest.fn(), write: jest.fn() };
const settle = (ms = 1500) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_600_000 });
  measure.measureItemLayout.mockImplementation(() => ({ x: 0, y: 0, width: 376, height: 60 }));
});
afterEach(() => jest.useRealTimers());

async function show(o: Parameters<typeof there>[0], answers = {}) {
  const made = there(o);
  Object.assign(made.answers, answers);
  return shown(made);
}
async function shown<T extends ReturnType<typeof there>>(made: T) {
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

const hidden = { includeHiddenElements: true };
it("says that the chat compacts between its turns", async () => {
  await show({ turns: [turn(1, { workCount: 0, tally: null })], rest: { compacting: { since: Date.now() - 62_000, own: true } } });
  expect(screen.getByText("Compacting", hidden)).toBeTruthy();
  expect(screen.getByText(/^the agent compacts its own session · 1:0\d$/, hidden)).toBeTruthy();
});
const scrolls = (y: number, high: number) => ({ nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 412, height: high }, layoutMeasurement: { width: 412, height: 892 } } });

it("draws what is written under the list, and touches no row of it for a word", async () => {
  const made = runs();
  made.does({ round: 1, type: "turn-state", to: "planning" });
  made.does({ type: "round-start", round: 1 });
  made.does({ word: "text", text: "It steers" });
  await shown(made);
  await stands(1600);
  expect(screen.getByText("It steers", hidden)).toBeTruthy();
  expect(screen.getByText(/^\ds · thinking$/, hidden)).toBeTruthy();
  const measured = measure.measureItemLayout.mock.calls.length;
  for (const word of [" by", " thumb", " now"]) {
    await act(async () => made.does({ word: "text", text: word }));
    await settle(300);
  }
  expect(screen.getByText("It steers by thumb now", hidden)).toBeTruthy();
  expect(measure.measureItemLayout.mock.calls.length).toBe(measured);
  // What comes after it is a row of the list, and so is it.
  await act(async () => {
    made.does("stop");
    for (const one of call("a", "Bash", { subject: "npm test" })) made.does({ round: 1, ...one });
  });
  await settle();
  expect(measure.measureItemLayout.mock.calls.length).toBeGreaterThan(measured);
  expect(screen.getAllByText("It steers by thumb now", hidden)).toHaveLength(1);
  made.over();
});

it("says the newest of what its agent thinks, and all of it once it is opened", async () => {
  const made = runs();
  made.does({ type: "round-start", round: 1 });
  made.does({ word: "thinking", text: "The ship is steered in one place.\nA thumb" });
  await shown(made);
  await act(async () => made.does({ word: "thinking", text: " can feed it." }));
  await settle(300);
  expect(screen.getByText("A thumb can feed it.", hidden)).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: /^Thinking/, ...hidden }));
  await settle();
  expect(screen.getByText("The ship is steered in one place. A thumb can feed it.", hidden)).toBeTruthy();
  made.over();
});

it("has a way back to its end once it was scrolled up, and not at its end", async () => {
  await show({ turns: Array.from({ length: 12 }, (_, i) => turn(i + 1, { workCount: 0, tally: null })) });
  await stands(3000);
  const said = screen.getByTestId("said");
  const down = () => screen.queryByRole("button", { name: "To the end", ...hidden });
  await fireEvent(said, "scroll", scrolls(2108, 3000));
  await settle();
  expect(down()).toBeNull();
  await fireEvent(said, "scrollBeginDrag", scrolls(2108, 3000));
  await fireEvent(said, "scroll", scrolls(1400, 3000));
  await fireEvent(said, "scrollEndDrag", scrolls(1400, 3000));
  await settle();
  await fireEvent.press(down()!);
  await settle();
  expect(down()).toBeNull();
});
