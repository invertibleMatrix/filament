// The Inbox as the person meets it: what its cards say, what a press on them asks of the machines, and what holds still.
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { createActs } from "../../src/acts/acts";
import { Asking, Lists } from "../../src/acts/doing";
import { Refused, type Send } from "../../src/acts/send";
import { Inbox } from "../../src/inbox/Inbox";
import { createOutcomes } from "../../src/inbox/outcomes";
import { LookProvider } from "../../src/look/Look";
import { keptPrefs } from "../../src/look/prefs";
import { MineProvider, type Mine } from "../../src/machines/mine";
import { DeepPages } from "../../src/move/Deep";
import { PagesProvider, usePages } from "../../src/move/Pages";
import { createNotes } from "../../src/notes/notes";
import { MenuProvider } from "../../src/parts/Menu";
import { SheetProvider } from "../../src/parts/Sheet";
import { ToastProvider } from "../../src/parts/Toast";
import type { Row } from "../../src/store/disk";
import { createStore } from "../../src/store/store";
import { given } from "../chats/given";
import { nativeOf } from "../notes/native";

const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const NOW = 1_800_000_000_000;
let made: ReturnType<typeof given>;
let asked: { machine: string; ask: string; body: any }[];
let answers: Record<string, unknown>;
let go: (page: number) => void;
const onOpen = jest.fn();
const Reach = () => {
  go = usePages().go;
  return null;
};
const standing = { state: "joined", since: 0, why: null, way: "http://192.168.0.9:7777", out: false };
const settle = (ms = 1500) => act(async () => {
  await jest.advanceTimersByTimeAsync(ms / 2);
  await jest.advanceTimersByTimeAsync(ms / 2);
});

const show = async (o: Parameters<typeof given>[0] = {}, native: ReturnType<typeof nativeOf> | null = null) => {
  made = given(o);
  const send: Send = async (machine, path, { method = "GET", body } = {}) => {
    const ask = `${method} ${path}`;
    asked.push({ machine, ask, body });
    const key = Object.keys(answers).filter((one) => ask.startsWith(one)).sort((a, b) => b.length - a.length)[0];
    const said = key === undefined ? {} : answers[key];
    if (said instanceof Error) throw said;
    return { at: machine, said: await said };
  };
  const acts = createActs({ send, changes: made.changes, box: { post: jest.fn(), hold: jest.fn() }, desk: made, machines: made.machines, library: made.library, lists: { again: jest.fn() } });
  const prefs = keptPrefs({ settings: {}, set: async () => {} });
  const lines = { all: [{ id: "pc", standing: createStore({ ...standing, state: "live" }) }] as any[] };
  const mine = {
    prefs, notes: native && createNotes({ native, prefs, wire: { lines: createStore(lines) }, feeds: made.changes.now, phone: { sight: (heard) => { heard(true); return () => {}; } } }),
    acts, desk: made.desk, view: made.view, inbox: made.inbox, outcomes: createOutcomes(acts.outcome),
    machines: { now: createStore({ ...made.machines.get(), about: {}, gone: null }) },
    wire: { at: (id: string) => ({ standing: createStore(standing), machine: () => made.machines.get().all!.find((one) => one.id === id) }) },
  } as unknown as Mine;
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme="dark"><MineProvider mine={mine}><ToastProvider>
      <Lists><PagesProvider><MenuProvider><SheetProvider><DeepPages><Asking /><Reach /><Inbox onOpen={onOpen} /></DeepPages></SheetProvider></MenuProvider></PagesProvider></Lists>
    </ToastProvider></MineProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await settle();
};
const press = async (el: ReturnType<typeof screen.getByTestId>, ms?: number) => {
  await fireEvent(el, "buttonPress", { nativeEvent: {} });
  await settle(ms);
};
const laid = async (what: "menu" | "sheet") => {
  await fireEvent(screen.getByTestId(what), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 318, height: 400 } } });
  await settle();
};
const card = (id: string) => within(screen.getByTestId(`card-${id}`));
const TOUCH = "pc/ask:touch-1";
const NIGHT = "srv/ask:night-1";
const CRAB = "m:srv/chat:crab";
const cards = () => screen.queryAllByTestId(/^card-/).map((el) => el.props.testID.slice(5));
const done = () => screen.queryAllByTestId(/^done-/).map((el) => el.props.testID.slice(5));
const button = (id: string, name: string | RegExp) => card(id).getByRole("button", { name });
const did = () => asked.filter(({ ask }) => !ask.startsWith("GET")).map(({ machine, ask, body }) => [machine, ask, body]);
const toast = (words: string | RegExp) => expect(within(screen.getByTestId("toast")).getByText(words)).toBeTruthy();
const permit = (id: string, chain: string, ask: object = {}): Row => ({ id: `ask:${id}`, chain, ask: { id, kind: "permission", from: "chat", question: "", command: "ls", options: [{ id: "allow", label: "Allow" }, { id: "deny", label: "Deny" }], words: true, at: Date.now(), ...ask } });
const say = (...given: Parameters<typeof made.say>) => act(async () => made.say(...given));
const scroll = (y: number) => fireEvent.scroll(screen.getByTestId("inbox"), { nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 412, height: 2000 }, layoutMeasurement: { width: 412, height: 892 } } });

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  jest.clearAllMocks();
  asked = [];
  answers = {};
});
afterEach(() => {
  made.close();
  jest.useRealTimers();
});

it("says what waits, whose it is and where, with the ways to answer it", async () => {
  await show();
  expect(cards()).toEqual([TOUCH, NIGHT, CRAB]);
  expect(screen.getByText(/3 chats need you\. 1 finished since you looked, and 5 are working on two machines\./)).toBeTruthy();
  expect(card(TOUCH).getByLabelText(/^Touch controls on phones, orbit-drift · asks to run a command, /)).toBeTruthy();
  expect(card(TOUCH).getByLabelText("npx playwright test touch.spec.js")).toBeTruthy();
  expect(card(TOUCH).getByText("Main PC · /w/orbit-drift")).toBeTruthy();
  expect(card(NIGHT).getByText("Thread of Filament mobile apps")).toBeTruthy();
  expect(card(NIGHT).getByText("· has a question")).toBeTruthy();
  expect(card(NIGHT).getByText("Which channel should the nightly go to?")).toBeTruthy();
  expect(card(CRAB).getByText("DeepSeek stopped answering after 40 s. Its work up to then is kept.")).toBeTruthy();
});

it("allows and denies, and the card is gone as the finger lifts", async () => {
  await show();
  await press(button(TOUCH, "Allow once"), 200);
  expect(cards()).toEqual([NIGHT, CRAB]);
  expect(did()).toEqual([["pc", "POST /sessions/touch/asks/touch-1/answer", { choice: "allow", stream: true }]]);
  await say("pc", [permit("touch-2", "touch")], ["ask:touch-1"]);
  await settle();
  await press(button("pc/ask:touch-2", "Deny"));
  expect(did()[1]).toEqual(["pc", "POST /sessions/touch/asks/touch-2/answer", { choice: "deny", stream: true }]);
});

it("denies with the person's words", async () => {
  await show();
  await press(button(TOUCH, "More ways"));
  await laid("menu");
  await press(within(screen.getByTestId("menu")).getByText("Deny, and say why…"));
  await laid("sheet");
  const sheet = within(screen.getByTestId("sheet"));
  expect(sheet.getByRole("button", { name: "Deny" }).props.accessibilityState).toMatchObject({ disabled: true });
  await fireEvent.changeText(sheet.getByLabelText("What should it do instead?"), " Run the unit tests ");
  await settle();
  await press(sheet.getByRole("button", { name: "Deny" }));
  expect(did()).toEqual([["pc", "POST /sessions/touch/asks/touch-1/answer", { choice: "deny", words: "Run the unit tests", stream: true }]]);
  expect(cards()).toEqual([NIGHT, CRAB]);
});

it("answers a question by the choice that is picked, or in words", async () => {
  await show();
  const picked = () => card(NIGHT).getAllByRole("button").filter((el) => el.props.accessibilityState?.checked).map((el) => el.props.accessibilityLabel);
  expect(picked()).toEqual(["Internal testers, recommended, Up to 100 people you name. No store review."]);
  await press(button(NIGHT, /^Closed track/));
  expect(picked()).toEqual([expect.stringMatching(/^Closed track/)]);
  await press(button(NIGHT, "Answer"));
  expect(did()).toEqual([["srv", "POST /sessions/night/asks/night-1/answer", { choice: "2", stream: true }]]);

  await say("srv", [permit("night-2", "night", { kind: "question", question: "What shall I call it?", command: undefined, options: [] })], ["ask:night-1"]);
  await settle();
  await press(button("srv/ask:night-2", "Answer in words"));
  await laid("sheet");
  await fireEvent.changeText(screen.getByLabelText("Your answer"), "Nightly");
  await settle();
  await press(within(screen.getByTestId("sheet")).getByRole("button", { name: "Answer" }));
  expect(did()[1]).toEqual(["srv", "POST /sessions/night/asks/night-2/answer", { words: "Nightly", stream: true }]);
});

it("allows no command before all of it was read, and leads to the chat of one a list has only a part of", async () => {
  await show();
  const long = Array.from({ length: 40 }, (_, i) => `echo ${i}`).join("\n");
  await say("pc", [permit("touch-1", "touch", { command: long }), permit("rel-1", "rel", { command: undefined, tool: "write", question: "May it write src/x.js?", formApart: true })]);
  await settle();
  expect(card(TOUCH).queryByRole("button", { name: "Allow once" })).toBeNull();
  await press(button(TOUCH, "See all of it"));
  await laid("sheet");
  expect(within(screen.getByTestId("sheet")).getByLabelText(long).props.numberOfLines).toBeUndefined();
  await press(screen.getByRole("button", { name: /^Close / }));
  const edit = card("pc/ask:rel-1");
  expect([edit.queryByText(/^Allow/), edit.getByText("May it write src/x.js?"), edit.getByText(/Read it and answer it in its chat/)]).toEqual([null, expect.anything(), expect.anything()]);
  await press(edit.getByRole("button", { name: "Open the chat" }));
  expect(onOpen).toHaveBeenCalledWith("m:pc/chat:rel");
  await press(button(TOUCH, "Allow once"));
  expect(did()).toHaveLength(1);
});

it("offers no answer to a phone that may only look", async () => {
  const all = given().machines.get().all!.map((machine) => ({ ...machine, scope: "view" as const }));
  await show({ all });
  for (const id of [TOUCH, NIGHT]) expect(card(id).queryByRole("button", { name: /^(Allow|Deny|Answer)/ })).toBeNull();
  expect(card(TOUCH).getByText("This phone may only look there. Answer it on that computer.")).toBeTruthy();
  expect(card(CRAB).queryByRole("button", { name: "Retry" })).toBeNull();
});

it("takes no answer on a card that only just came to stand under the finger", async () => {
  await show();
  await say("srv", [permit("rel-2", "ship")]);
  await say("pc", [permit("tide-1", "tide")]);
  await press(button("pc/ask:tide-1", "Allow once"), 100);
  expect(did()).toEqual([]);
  await settle(600);
  await press(button("pc/ask:tide-1", "Allow once"), 100);
  // The next card slid up to where this one stood: a second tap is not for it.
  await press(button(cards()[0]!, "Allow once"), 100);
  expect(did()).toHaveLength(1);
});

it("holds its cards while a finger is on them", async () => {
  await show();
  const page = screen.getByTestId("inbox").parent!;
  await fireEvent(page, "touchStart", { nativeEvent: { touches: [{}] } });
  await say("pc", [permit("tide-1", "tide")]);
  await settle();
  expect(cards()).toEqual([TOUCH, NIGHT, CRAB]);
  await fireEvent(page, "touchEnd", { nativeEvent: { touches: [] } });
  await settle();
  expect(cards()[0]).toBe("pc/ask:tide-1");
});

it("moves nothing under one who reads further down, and says over the page what came", async () => {
  await show();
  await scroll(400);
  await say("pc", [permit("tide-1", "tide")]);
  await settle();
  expect(cards()).toEqual([TOUCH, NIGHT, CRAB]);
  expect(screen.getByText("1 more needs you")).toBeTruthy();
  // What went is gone all the same.
  await say("pc", [], ["ask:touch-1", "now:chat:touch"]);
  await settle();
  expect(cards()).toEqual([NIGHT, CRAB]);
  await press(screen.getByTestId("fresh"));
  expect(cards()).toEqual(["pc/ask:tide-1", NIGHT, CRAB]);
  expect(screen.queryByTestId("fresh")).toBeNull();
});

it("brings a card back with its machine's words where its answer came to nothing", async () => {
  answers = { "POST /sessions/touch/asks": new Refused("Main PC does not answer. Nothing was changed.") };
  await show();
  await press(button(TOUCH, "Allow once"));
  toast("Main PC does not answer. Nothing was changed.");
  expect(cards()).toEqual([TOUCH, NIGHT, CRAB]);
});

it("has the words of an answer still where it came to nothing", async () => {
  answers = { "POST /sessions/night/asks": new Refused("build-1 server does not answer. Nothing was changed.") };
  await show();
  const write = async () => {
    await press(button(NIGHT, "Answer in words"));
    await laid("sheet");
    return screen.getByLabelText("Your answer");
  };
  await fireEvent.changeText(await write(), "Internal, then closed");
  await settle();
  await press(within(screen.getByTestId("sheet")).getByRole("button", { name: "Answer" }));
  expect(cards()).toContain(NIGHT);
  expect((await write()).props.value).toBe("Internal, then closed");
});

it("sends a failed message again, once however often it is pressed", async () => {
  let over = (_said: unknown) => {};
  answers = { "GET /sessions/crab/transcript": new Promise((done) => { over = done; }) };
  await show();
  await press(button(CRAB, "Retry"));
  expect(button(CRAB, "Sending…").props.accessibilityState).toMatchObject({ disabled: true });
  over({ turns: [{ n: 3, turnId: "t3", user: { role: "user", content: [{ type: "text", text: "Make it bigger" }] }, open: true, facts: { error: "no answer" } }] });
  await settle();
  expect(did()).toMatchObject([["srv", "POST /sessions/crab/turns", { continues: 3 }]]);
  toast("Make the crab boss bigger goes on");
  expect(cards()).toEqual([TOUCH, NIGHT]);
});

it("shows what is done with what it changed and made, read once the page is before the person", async () => {
  answers = { "GET /memory/sessions/store/changes": { totals: { files: 3, added: 212, removed: 48 } }, "GET /sessions/store/made": { made: [{ turn: 3 }, { turn: 3 }] } };
  await show();
  const row = () => screen.getByTestId("done-m:mac/chat:store").props.accessibilityLabel;
  expect(asked).toEqual([]);
  await act(async () => go(0));
  await settle();
  expect(asked.map(({ ask }) => ask)).toEqual(["GET /memory/sessions/store/changes?turn=3&first=1", "GET /sessions/store/made"]);
  expect(row()).toBe("Store page and screenshots, finished, Eight screenshots, two feature graphics and the copy are ready. I kept every line under the store's limit., filament, 212 lines added, 48 removed, made 2, on MacBook Pro, 12m");
  await press(screen.getByTestId("done-m:mac/chat:store"));
  expect(onOpen).toHaveBeenCalledWith("m:mac/chat:store");
});

it("clears what is done and takes it back, while another comes in", async () => {
  await show();
  await press(screen.getByLabelText("Clear what is done"));
  expect([done(), screen.queryByText("Done")]).toEqual([[], null]);
  toast("Store page and screenshots is marked seen");
  await say("pc", [{ id: "now:chat:rel", key: "chat:rel", chain: "rel", thread: null, group: "done", title: "Release 0.9.99", project: "filament", fact: "finished", tone: "", at: Date.now(), under: [] }]);
  await settle();
  expect(done()).toEqual(["m:pc/chat:rel"]);
  await press(within(screen.getByTestId("toast")).getByText("Undo"));
  expect(done()).toEqual(["m:pc/chat:rel", "m:mac/chat:store"]);
});

it("shows a machine chosen alone, and one press shows all of them", async () => {
  await show({ view: { machine: "mac" } });
  expect([cards(), done()]).toEqual([[], ["m:mac/chat:store"]]);
  expect(screen.getByText("3 more wait for you on Main PC and build-1 server")).toBeTruthy();
  // Further down too, they come in at once: they were asked for.
  await scroll(400);
  await press(screen.getByTestId("elsewhere"));
  expect(cards()).toHaveLength(3);
  expect(screen.queryByTestId("fresh")).toBeNull();
});

it("says of one that was stopped that it was", async () => {
  await show();
  await say("mac", [{ id: "now:chat:store", fact: "stopped" }]);
  await settle();
  const row = screen.getByTestId("done-m:mac/chat:store");
  expect(row.props.accessibilityLabel).toMatch(/^Store page and screenshots, stopped, Eight/);
  expect(within(row).getByText("stopped")).toBeTruthy();
});

it("asks for a computer where it has none", async () => {
  await show({ all: [], rows: {} });
  expect(screen.getByText("Pair this phone with a computer")).toBeTruthy();
});

describe("notifications", () => {
  const turns = (name: string) => within(screen.getByTestId("notes-offer")).getByRole("button", { name });
  it("are offered once, and asked for with a press", async () => {
    const native = nativeOf({ mayTell: jest.fn(async () => "ask" as const).mockResolvedValueOnce("ask").mockResolvedValue("yes" as never) });
    await show({}, native);
    expect(native.askToTell).not.toHaveBeenCalled();
    await press(turns("Turn on"));
    expect(native.askToTell).toHaveBeenCalledTimes(1);
    expect(native.tellMe.mock.calls.map(([, machine, , wants]) => [machine, wants])).toEqual([["pc", { needs: true, finished: true }]]);
    toast("Notifications are on");
    expect(screen.queryByTestId("notes-offer")).toBeNull();
  });

  it("are left where the person wants none", async () => {
    const native = nativeOf({ mayTell: async () => "ask" });
    await show({}, native);
    await press(turns("Not now"));
    expect(screen.queryByTestId("notes-offer")).toBeNull();
    expect([native.askToTell, native.tellMe].map((asked) => asked.mock.calls.length)).toEqual([0, 0]);
  });
});
