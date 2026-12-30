import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import * as keyboard from "react-native-keyboard-controller";
import { getAnimatedStyle, makeMutable } from "react-native-reanimated";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Refused, type Send } from "../../src/acts/send";
import { createWaits } from "../../src/asks/waiting";
import { ChatPage } from "../../src/chat/ChatPage";
import { createOpenChats, movedBy } from "../../src/chat/open";
import { TalkProvider, type Talk, type TalkActs } from "../../src/chat/talk";
import { ListsProvider } from "../../src/chats/desk";
import { findChoices } from "../../src/composer/find";
import { createOutbox } from "../../src/composer/outbox";
import { LookProvider } from "../../src/look/Look";
import { MineProvider, type Mine } from "../../src/machines/mine";
import { PagesProvider } from "../../src/move/Pages";
import { MenuProvider } from "../../src/parts/Menu";
import { SheetProvider } from "../../src/parts/Sheet";
import { ToastProvider } from "../../src/parts/Toast";
import * as feel from "../../src/parts/feel";
import { sampleAsks } from "../../src/sample/asks";
import { sampleTalk, setupOn, SOURCES } from "../../src/sample/talk";
import { createStore } from "../../src/store/store";
import { createWritten } from "../../src/store/written";
import { fakeActs, given } from "../chats/given";

const measure = jest.requireMock("@shopify/flash-list/dist/recyclerview/utils/measureLayout");
const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const lists = fakeActs();
let talk: ReturnType<typeof createStore<Talk>>;
let acts: jest.Mocked<TalkActs>;
let box: ReturnType<typeof createOutbox>;
let ends: () => void;
let made: ReturnType<typeof given>;
/** The machines whose lines the page took. */
let looked: string[];
/** What was asked of the chats' machines, and the run of the turn that works there. */
let asked: { at: string; ask: string; body: any; headers: any }[];
let run: Record<string, unknown> | null;
const STORE = { machine: "mac", chain: "store" };
const WORKS = { id: "now:chat:store", key: "chat:store", chain: "store", thread: null, group: "works", title: "Store page", fact: "step 1", tone: "", tile: "model", under: [] };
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
const show = async () => {
  const chat = "m:mac/chat:store";
  made = given({ view: { chat } });
  if (run) made.say("mac", [{ ...WORKS, at: Date.now() }]);
  const { desk, view } = made;
  talk = createStore(sampleTalk(desk.get().chats[chat]!));
  // What is said in it is another test's (test/chat): this one's machine only takes messages.
  const wire = { at: (id: string) => (looked.push(id), { machine: () => ({ scope: "full" }), standing: createStore({ state: "off" }) }), show: async () => null };
  const kept = { page: async () => null, keepPage: async () => {} };
  const { feeds } = made;
  ends = () => made.say("mac", [], [WORKS.id]);
  const send: Send = async (at, path, { method = "GET", body, headers } = {}) => {
    if (method !== "GET") asked.push({ at, ask: `${method} ${path}`, body, headers });
    if (path.endsWith("/live-state")) return { at, said: { live: run && { window: "harness", requestId: "r1" } } };
    if (path === "/runs/r1") return { at, said: { run: { endedAt: null, events: 1, ...run } } };
    if (path.includes("/transcript")) return { at, said: { turns: [{ n: 1, turnId: 1, open: false, facts: {}, stopped: { by: "you" }, user: { role: "user", content: "" }, final: { role: "assistant", content: "" }, requestIds: ["r1"], endedAt: Date.now() }] } };
    if (path.endsWith("/steer")) return { at, said: { message: { id: "s1" } } };
    if (path.endsWith("/turns")) return { at, said: { turn: 9, run: "r9" } };
    if (path.endsWith("/stop")) return { at, said: {} };
    throw new Refused("No.", 404);
  };
  box = createOutbox({ written: createWritten({ words: [], write: async () => {} } as never), send, feeds, moved: movedBy });
  const mine = { wire, box, waits: createWaits(feeds), chats: createOpenChats({ wire: wire as never, kept: kept as never, feeds }) } as unknown as Mine;
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme="dark"><MineProvider mine={mine}><ToastProvider>
      <ListsProvider desk={desk} view={view} acts={lists}><TalkProvider talk={talk} acts={acts}>
        <PagesProvider><MenuProvider><SheetProvider><ChatPage /></SheetProvider></MenuProvider></PagesProvider>
      </TalkProvider></ListsProvider>
    </ToastProvider></MineProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await settle();
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  asked = [];
  looked = [];
  run = null;
  measure.measureItemLayout.mockImplementation(() => ({ x: 0, y: 0, width: 376, height: 60 }));
  jest.mocked(keyboard.useReanimatedKeyboardAnimation).mockReturnValue(up as never);
  for (const tap of ["heldTap", "doneTap", "pickTap"] as const) jest.spyOn(feel, tap).mockImplementation(() => {});
  acts = {
    tune: jest.fn((change) => talk.set(({ setup }) => ({ setup: { ...setup, ...change } }))),
    pick: jest.fn((choice) => talk.set(({ setup }) => ({ setup: setupOn(choice, setup) }))),
    ask: jest.fn(),
  };
});
afterEach(() => {
  box?.close();
  jest.useRealTimers();
});
const writes = (words: string) => fireEvent.changeText(screen.getByTestId("composer"), words);
const did = () => asked.splice(0).map(({ ask, body }) => [ask, body?.content?.[0].text ?? body?.text]);

it("sends what is written, and has nothing to send while the box is empty", async () => {
  await show();
  expect(button("Send").props.accessibilityState).toMatchObject({ disabled: true });
  await press(button("Send"));
  await writes("  \n");
  await press(button("Send"));
  await settle();
  expect(did()).toEqual([]);
  await writes("Make it follow the thumb ");
  expect(box.draft(STORE)).toBe("Make it follow the thumb ");
  await press(button("Send"));
  expect(box.draft(STORE)).toBe("");
  expect(screen.getByTestId("composer").props.value).toBe("");
  await settle();
  expect(did()).toEqual([["POST /sessions/store/turns", "Make it follow the thumb"]]);
});

it("works no more once the turn it began is over, though the page did not read that turn yet", async () => {
  await show();
  await writes("Make it quick");
  await press(button("Send"));
  await pass(300);
  expect(screen.getByTestId("composer").props.placeholder).toBe("Write to it while it works");
  await pass(16_000);
  expect(screen.getByTestId("composer").props.placeholder).toBe("Ask for follow-up changes");
  expect(screen.getByText("Make it quick")).toBeTruthy();
});

it("sends its words as an answer only to a question of the chat's own that stands over it", async () => {
  await show();
  for (const [row, none] of [["held", "none"], ["ask", undefined]] as const) {
    const waits = sampleAsks("store", Date.now()).find(({ id }) => id.startsWith(row === "ask" ? "ask:" : "card:"))!;
    await act(async () => made.say("mac", [waits]));
    await writes(`To the ${row}`);
    await press(button("Send"));
    await settle();
    expect(asked.pop()!.headers["x-filament-asks"]).toBe(none);
  }
});

it("goes on with its chat to another machine, and takes along what was being written", async () => {
  await show();
  await writes("And the boss?");
  looked.length = 0;
  await act(async () => {
    made.say("pc", [{ ...made.feeds.get().by.mac!.rows["chat:store"]! }]);
    made.say("mac", [{ id: "chat:store", away: { standing: "given", to: { id: "pc" }, at: Date.now() } }]);
  });
  await settle();
  expect(new Set(looked)).toEqual(new Set(["pc"]));
  expect(screen.getByTestId("composer").props.value).toBe("And the boss?");
  await press(button("Send"));
  await settle();
  expect(asked).toMatchObject([{ at: "pc", ask: "POST /sessions/store/turns", body: { content: [{ text: "And the boss?" }] } }]);
  expect(box.draft(STORE)).toBe("");
});

it("offers Stop while the agent works, and Send again as soon as there are words", async () => {
  run = { kind: "harness" };
  await show();
  expect(screen.getByTestId("composer").props.placeholder).toBe("Write to it while it works");
  await writes("And the boss?");
  expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  await press(button("Send"));
  await settle();
  expect(did()).toEqual([["POST /runs/r1/steer", "And the boss?"]]);
  await press(button("Stop"));
  await settle();
  expect(did()).toEqual([["POST /sessions/store/stop", undefined]]);
  expect(screen.getByTestId("composer").props.placeholder).toBe("Stopping…");
  expect(button("Stopping")).toBeDisabled();
  await pass(5000);
  await press(button("Force stop"));
  await settle();
  expect(asked.at(-1)).toMatchObject({ ask: "POST /sessions/store/stop", body: { force: true } });
});

const waysTo = async (words: string) => {
  await writes(words);
  await fireEvent(button("Send"), "buttonLongPress", { nativeEvent: {} });
  await fireEvent(screen.getByTestId("sheet"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 396, height: 400 } } });
  await settle();
  return within(screen.getByTestId("sheet"));
};
const titles = (part: ReturnType<typeof within>) => part.getAllByRole("button").map((one) => String(one.props.accessibilityLabel ?? "").split(/[,.]/)[0]).filter((name) => !/^(Close|$)/.test(name));

it("asks how a message goes where Send is held, by what the run takes", async () => {
  run = { kind: "coding-agent", meta: { steer: "live", interrupts: true } };
  await show();
  const ways = await waysTo("Not that file");
  expect(titles(ways)).toEqual(["At its next step", "When it's done", "Interrupt and send", "Stop and send", "Only stop it"]);
  await press(ways.getByRole("button", { name: /^Interrupt and send/ }));
  await settle();
  expect(screen.queryByTestId("sheet")).toBeNull();
  expect(asked).toMatchObject([{ ask: "POST /runs/r1/steer", body: { text: "Not that file", interrupt: true } }]);
  expect(box.draft(STORE)).toBe("");
});

it("keeps the words where the turn is only stopped", async () => {
  run = { kind: "harness" };
  await show();
  await press((await waysTo("Wait")).getByRole("button", { name: /^Only stop it/ }));
  await settle();
  expect(did()).toEqual([["POST /sessions/store/stop", undefined]]);
  expect(screen.getByTestId("composer").props.value).toBe("Wait");
});

it("shows what waits for the turn's end in the order it goes, each to be sent now, put first, edited or deleted", async () => {
  run = { kind: "harness" };
  await show();
  for (const words of ["First", "Second", "Third"]) await act(async () => void box.post(STORE, words, "when-done"));
  await settle();
  expect(did()).toEqual([]);
  const rows = () => screen.getAllByRole("button", { name: /^\d of \d: / }).map((one) => one.props.accessibilityLabel);
  expect(screen.getByText("3 queued")).toBeTruthy();
  expect(screen.getByText("The next goes as this turn ends")).toBeTruthy();
  expect(rows()).toEqual(["1 of 3: First", "2 of 3: Second", "3 of 3: Third"]);
  const choose = async (row: RegExp, item: string) => {
    await press(button(row));
    await fireEvent(screen.getByTestId("menu"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 318, height: 300 } } });
    await settle();
    await press(within(screen.getByTestId("menu")).getByText(item));
    await settle();
  };
  await choose(/Third$/, "Put first");
  expect(rows()).toEqual(["1 of 3: Third", "2 of 3: First", "3 of 3: Second"]);
  await choose(/First$/, "Edit");
  expect(screen.getByTestId("composer").props.value).toBe("First");
  await choose(/Second$/, "Delete");
  expect(rows()).toEqual(["1 of 1: Third"]);
  await choose(/Third$/, "Send at its next step");
  expect(did()).toEqual([["POST /runs/r1/steer", "Third"]]);
  expect(screen.queryByTestId("waiting")).toBeNull();
});

it("says why nothing of what waits goes, and goes on at the person's word", async () => {
  run = { kind: "harness" };
  await show();
  await act(async () => void box.post(STORE, "And then this", "when-done"));
  await settle();
  await press(button("Stop"));
  await settle();
  run = null;
  await act(async () => ends());
  await pass(16_000);
  await settle();
  expect(screen.getByText("The last turn was stopped. Continue sends the next one.")).toBeTruthy();
  did();
  await press(button("Continue"));
  await settle();
  expect(did()).toEqual([["POST /sessions/store/turns", "And then this"]]);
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
