import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import * as keyboard from "react-native-keyboard-controller";
import { getAnimatedStyle, makeMutable } from "react-native-reanimated";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { createWaits } from "../../src/asks/waiting";
import { ChatPage } from "../../src/chat/ChatPage";
import { createOpenChats } from "../../src/chat/open";
import { TalkProvider, type Talk, type TalkActs } from "../../src/chat/talk";
import { ListsProvider } from "../../src/chats/desk";
import { findChoices } from "../../src/composer/find";
import { LookProvider } from "../../src/look/Look";
import { MineProvider, type Mine } from "../../src/machines/mine";
import { PagesProvider } from "../../src/move/Pages";
import { MenuProvider } from "../../src/parts/Menu";
import { SheetProvider } from "../../src/parts/Sheet";
import * as feel from "../../src/parts/feel";
import { sampleTalk, setupOn, SOURCES } from "../../src/sample/talk";
import { createStore } from "../../src/store/store";
import { fakeActs, given } from "../chats/given";

const measure = jest.requireMock("@shopify/flash-list/dist/recyclerview/utils/measureLayout");
const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const lists = fakeActs();
let talk: ReturnType<typeof createStore<Talk>>;
let acts: jest.Mocked<TalkActs>;
const up = { height: makeMutable(0), progress: makeMutable(0) };

const pass = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
const settle = async () => {
  await pass(300);
  await pass(1500);
};
const press = (el: ReturnType<typeof screen.getByTestId>) => fireEvent(el, "buttonPress", { nativeEvent: {} });
const button = (name: RegExp | string) => screen.getByRole("button", { name });
const sheet = async (name: RegExp) => {
  await press(button(name));
  await fireEvent(screen.getByTestId("sheet"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 396, height: 400 } } });
  await settle();
  return within(screen.getByTestId("sheet"));
};
const show = async (chat = "m:mac/chat:store") => {
  const { desk, view } = given({ view: { chat } });
  talk = createStore(sampleTalk(desk.get().chats[chat]!));
  // What is said in it is another test's (test/chat): this one's machine answers nothing.
  const wire = { at: () => ({ machine: () => ({ scope: "full" }), standing: createStore({ state: "off" }) }), show: async () => null };
  const kept = { page: async () => null, keepPage: async () => {} };
  const feeds = createStore({ by: {} });
  const mine = { wire, waits: createWaits(feeds), chats: createOpenChats({ wire: wire as never, kept: kept as never, feeds }) } as unknown as Mine;
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme="dark"><MineProvider mine={mine}>
      <ListsProvider desk={desk} view={view} acts={lists}><TalkProvider talk={talk} acts={acts}>
        <PagesProvider><MenuProvider><SheetProvider><ChatPage /></SheetProvider></MenuProvider></PagesProvider>
      </TalkProvider></ListsProvider>
    </MineProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await settle();
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  measure.measureItemLayout.mockImplementation(() => ({ x: 0, y: 0, width: 376, height: 60 }));
  jest.mocked(keyboard.useReanimatedKeyboardAnimation).mockReturnValue(up as never);
  for (const tap of ["heldTap", "doneTap", "pickTap"] as const) jest.spyOn(feel, tap).mockImplementation(() => {});
  acts = {
    tune: jest.fn((change) => talk.set(({ setup }) => ({ setup: { ...setup, ...change } }))),
    pick: jest.fn((choice) => talk.set(({ setup }) => ({ setup: setupOn(choice, setup) }))),
    send: jest.fn(), stop: jest.fn(), ask: jest.fn(),
  };
});
afterEach(() => jest.useRealTimers());

it("sends what is written, and has nothing to send while the box is empty", async () => {
  await show();
  expect(button("Send").props.accessibilityState).toMatchObject({ disabled: true });
  await press(button("Send"));
  expect(acts.send).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByTestId("composer"), "  \n");
  await press(button("Send"));
  expect(acts.send).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByTestId("composer"), "Make it follow the thumb");
  expect(talk.get().draft).toBe("Make it follow the thumb");
  await press(button("Send"));
  expect(acts.send).toHaveBeenCalledWith("Make it follow the thumb");
});

it("offers Stop while the agent works, and Send again as soon as there are words, held for how to send them", async () => {
  await show("m:pc/chat:touch");
  expect(screen.getByTestId("composer").props.placeholder).toBe("Write to it while it works");
  await press(button("Stop"));
  expect(acts.stop).toHaveBeenCalled();
  await fireEvent.changeText(screen.getByTestId("composer"), "And the boss?");
  expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  await fireEvent(button("Send"), "buttonLongPress", { nativeEvent: {} });
  expect(acts.ask).toHaveBeenCalledWith("send");
  expect(acts.send).not.toHaveBeenCalled();
});

it("sets what the agent may do and closes once the check could be seen", async () => {
  await show();
  const modes = await sheet(/What the agent may do/);
  expect(modes.getByRole("button", { name: /^Ask before changes/ }).props.accessibilityState).toEqual({ selected: true });
  await press(modes.getByRole("button", { name: /^Full access/ }));
  expect(acts.tune).toHaveBeenCalledWith({ mode: "auto" });
  expect(modes.getByRole("button", { name: /^Full access/ }).props.accessibilityState).toEqual({ selected: true });
  await settle();
  expect(screen.queryByTestId("sheet")).toBeNull();
  expect(button("Full access. What the agent may do")).toBeTruthy();
});

it("tunes the model with its sheet left open, and shows only what the model lets one choose", async () => {
  await show();
  const effort = await sheet(/^Effort High/);
  await press(effort.getByRole("button", { name: "Low" }));
  expect(effort.getByText("Quick answers. Good for small edits and questions.")).toBeTruthy();
  await press(effort.getByRole("switch", { name: /^Fast/ }));
  await press(effort.getByRole("button", { name: "1M" }));
  expect(effort.getByText("The chat compacts as it nears 1M tokens.")).toBeTruthy();
  await settle();
  expect(talk.get().setup).toMatchObject({ level: "low", fast: true, window: 1_000_000 });
  expect(screen.getByTestId("sheet")).toBeTruthy();
  await act(async () => acts.pick(SOURCES.find((s) => s.id === "codex")!.choices[0]));
  expect(effort.queryByRole("switch", { name: /^Fast/ })).toBeNull();
  expect(effort.queryByText("Context window")).toBeNull();
  expect(talk.get().setup.level).toBe("low");
});

it("opens the model picker at the model in force, searches every source, and picks", async () => {
  await show();
  const picker = await sheet(/Pick a model/);
  expect(picker.getByRole("button", { name: /^Claude Opus 5.6/ }).props.accessibilityState).toEqual({ selected: true });
  expect(picker.queryByRole("button", { name: /^GLM/ })).toBeNull();
  await press(picker.getByRole("button", { name: /^OpenRouter/ }));
  expect(picker.getByRole("button", { name: /^GLM/ })).toBeTruthy();
  await fireEvent.changeText(picker.getByPlaceholderText(/^Models/), "claude 1m");
  expect(picker.getAllByRole("button", { name: /^Claude/ })).toHaveLength(3);
  await fireEvent.changeText(picker.getByPlaceholderText(/^Models/), "zebra");
  expect(picker.getByText("Nothing here is called “zebra”.")).toBeTruthy();
  await fireEvent.changeText(picker.getByPlaceholderText(/^Models/), "grok");
  await press(picker.getByRole("button", { name: /^Grok 4.6/ }));
  await settle();
  expect(screen.queryByTestId("sheet")).toBeNull();
  expect(button("Grok 4.6. Pick a model")).toBeTruthy();
});

it("finds a choice by every word, wherever it stands", () => {
  expect(findChoices(SOURCES, " ")).toEqual([]);
  expect(findChoices(SOURCES, "OPENROUTER 1m").flatMap((f) => f.choices.map((c) => c.id))).toEqual(["qwen-4-max", "gemini-3.5-pro"]);
});

it("rides the keyboard in its frame, its strip stepping aside", async () => {
  await show();
  const style = (id: string) => (getAnimatedStyle as unknown as (el: unknown) => { opacity: number; transform: { translateY: number }[] })(screen.getByTestId(id));
  expect(style("riding").transform[0].translateY).toBeCloseTo(0);
  expect(style("riding-foot").opacity).toBe(1);
  // 42 of strip and 24 under it are the keyboard's to cover, but for the gap that is left.
  for (const [height, progress] of [[-90, 0.3], [-300, 1], [-340, 1], [0, 0]]) {
    await act(async () => { up.height.value = height; up.progress.value = progress; });
    await pass(17);
    expect(style("riding").transform[0].translateY).toBeCloseTo(height + progress * (42 + 24 - 8));
    expect(style("riding-foot").opacity).toBeCloseTo(1 - Math.min(1, progress * 1.6));
  }
});
