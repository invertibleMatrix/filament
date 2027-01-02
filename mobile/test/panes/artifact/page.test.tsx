// What an agent made as the person meets it on the phone: opened whole from where it is named, its versions, a file of
// it, and a change asked for in its chat.
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { Linking } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import type { Machine, PageProps } from "../../../modules/filament-transport";
import { createActs } from "../../../src/acts/acts";
import { Asking, Lists } from "../../../src/acts/doing";
import { useLists } from "../../../src/chats/desk";
import { LookProvider } from "../../../src/look/Look";
import { MineProvider, type Mine } from "../../../src/machines/mine";
import { DeepPages } from "../../../src/move/Deep";
import { PagesProvider } from "../../../src/move/Pages";
import type { Made } from "../../../src/panes/artifact/made";
import { share } from "../../../src/panes/artifact/share";
import { MenuProvider } from "../../../src/parts/Menu";
import { SheetProvider } from "../../../src/parts/Sheet";
import { ToastProvider } from "../../../src/parts/Toast";
import { MACHINES } from "../../../src/sample/desk";
import { createStore } from "../../../src/store/store";
import { LIVE, machinesOf, scoped, type Answers } from "../../around/there";
import { laid, press, sheet, toast } from "../../asks/there";

const mockTold = jest.fn();
jest.mock("../../../modules/filament-transport", () => {
  const { useImperativeHandle } = require("react");
  const { View } = require("react-native");
  const { jsx } = require("react/jsx-runtime");
  return {
    ...jest.requireActual("../../../modules/filament-transport"),
    PageView: ({ ref, ...props }: PageProps) => {
      useImperativeHandle(ref, () => ({ tell: async (words: string) => mockTold(words) }));
      return jsx(View, props);
    },
  };
});
jest.mock("../../../src/panes/artifact/share", () => ({ share: jest.fn(async () => {}) }));

const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const FROM = "https://10.0.0.2:4889";
const NOW = Date.UTC(2027, 0, 2, 12);
const DAY = 86_400_000;
const artifact = (newest: number, more: object = {}) => ({
  type: "page", name: "launch-week", title: "Launch week", icon: "page", description: "What ships when", folder: "C:/work/filament",
  versions: Array.from({ length: newest }, (_, i) => ({ v: i + 1, at: NOW - (newest - i) * DAY, model: "claude-opus-5-6", chain: "touch" })), chats: { touch: { title: "Touch controls", gone: false } }, ...more,
});

let there: ReturnType<typeof machinesOf>;
let acts: ReturnType<typeof useLists>["acts"];
let made: jest.Mocked<Made>;
let box: { draft: jest.Mock; write: jest.Mock; post: jest.Mock; hold: jest.Mock };
let fresh: { choose: jest.Mock };
const sought = { set: jest.fn() };
const Reach = () => {
  acts = useLists().acts;
  return null;
};
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const settle = async () => {
  await pass(700);
  await pass(900);
};

async function show(answers: Answers = {}, { all = MACHINES, shows = true }: { all?: readonly Machine[]; shows?: boolean } = {}) {
  there = machinesOf({ "pc GET /artifacts/launch-week": () => artifact(3), ...answers }, { all, rows: { pc: [{ id: "chat:touch", chain: "touch", title: "Touch controls", when: 1 }] } });
  const { made: has, send, wire } = there;
  box = { draft: jest.fn(() => ""), write: jest.fn(), post: jest.fn(), hold: jest.fn() };
  fresh = { choose: jest.fn() };
  made = {
    shows,
    address: jest.fn(async (...[, name, v]: Parameters<Made["address"]>) => `${FROM}/${name}/~pass.sig/${v ? `_filament/v/${v}/` : ""}`),
    file: jest.fn(async (..._of: Parameters<Made["file"]>) => ({ uri: "file:///cache/1", name: "launch-week.html" })),
    drawing: jest.fn(async (..._of: Parameters<Made["drawing"]>) => ({ title: "difficulty_curve", code: `<svg viewBox="0 0 9 9"></svg>` })),
  };
  const mine = {
    acts: createActs({ send, changes: has.changes, box, desk: has, machines: has.machines, library: has.library, lists: { again: jest.fn() } } as unknown as Parameters<typeof createActs>[0]),
    desk: has.desk, view: has.view, inbox: has.inbox, wire, send, said: there.said, notes: null, made, box, fresh, chats: { at: () => ({ sought }) },
    machines: { now: createStore(has.machines.get()) },
  } as unknown as Mine;
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><MineProvider mine={mine}><LookProvider theme="dark"><ToastProvider>
      <Lists><PagesProvider><MenuProvider><SheetProvider><DeepPages><Asking /><Reach /></DeepPages></SheetProvider></MenuProvider></PagesProvider></Lists>
    </ToastProvider></LookProvider></MineProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await settle();
}
const opens = async (...of: Parameters<typeof acts.artifact>) => {
  await act(async () => acts.artifact(...of));
  await settle();
};
const view = () => screen.getByTestId("page-view", { includeHiddenElements: true });
const from = () => (view().props as PageProps).page.html;
/** The page round its frame says this. */
const says = async (says: object, by = true) => {
  await act(async () => { (view().props as any).onSaid({ nativeEvent: { words: JSON.stringify({ by, says }) } }); });
  await settle();
};
const does = async (what: "onAway" | "onLink" | "onFile", event: object) => {
  await act(async () => { (view().props as any)[what]({ nativeEvent: event }); });
  await settle();
};
const has = (words: string | RegExp) => !!screen.queryByText(words);
const more = async () => {
  await press(screen, "More");
  return laid("menu");
};

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  jest.clearAllMocks();
  jest.spyOn(Linking, "openURL").mockResolvedValue(undefined as never);
});
afterEach(() => jest.useRealTimers());

it("shows an artifact whole, and says it opens until its page says it is there", async () => {
  await show();
  await opens("pc", "launch-week");
  expect(has("Opening Launch week…")).toBe(true);
  expect(from()).toContain(`src="${FROM}/launch-week/~pass.sig/"`);
  await says({ kind: "here" }, false);
  expect(has("Opening Launch week…")).toBe(false);
  expect(has(/^v3 · Jan 1 · made in “Touch controls”/)).toBe(true);
  await pass(60_000);
  expect(has("It did not open.")).toBe(false);
});

it("says that it did not open where its page says nothing, and asks for another address on a press", async () => {
  await show();
  await opens("pc", "launch-week");
  await pass(15_000);
  expect(has("It did not open.")).toBe(true);
  made.address.mockResolvedValueOnce(`${FROM}/launch-week/~next.sig/`);
  await press(screen, "Try again");
  expect(from()).toContain("~next.sig");
  expect(has("It did not open.")).toBe(false);
});

it.each<[string, () => Promise<void>, RegExp]>([
  ["no address", async () => { await show(); made.address.mockRejectedValue(new Error("Main PC does not show it to this phone.")); await opens("pc", "launch-week"); }, /does not show it to this phone/],
  ["another computer at its address", async () => { await show(); await opens("pc", "launch-week"); await says({ kind: "here" }); await does("onAway", { why: "trust" }); }, /^Another computer answers at its address\. Nothing was shown\.$/],
  ["an end as soon as it was opened", async () => { await show(); await opens("pc", "launch-week"); await does("onAway", { why: "ended" }); }, /^It did not stay open\.$/],
])("shows nothing of it for %s", async (_what, goes, words) => {
  await goes();
  expect(has(words)).toBe(true);
  expect(screen.queryByTestId("page-view", { includeHiddenElements: true })).toBeNull();
});

it("gets another address once its pass is over", async () => {
  await show();
  await opens("pc", "launch-week");
  await says({ kind: "here" });
  await pass(8 * 3_600_000);
  made.address.mockResolvedValueOnce(`${FROM}/launch-week/~next.sig/`);
  await does("onAway", { why: "ended" });
  expect(from()).toContain("~next.sig");
});

it("moves with its machine as that is reached another way, and stays where it is still there", async () => {
  await show();
  await opens("pc", "launch-week");
  await says({ kind: "here" });
  const again = async (o: object) => {
    await act(async () => there.stands("pc", { ...LIVE, ...o } as typeof LIVE));
    await settle();
  };
  await again({ state: "off", way: null });
  expect(made.address).toHaveBeenCalledTimes(1);
  await again({ since: NOW });
  expect(made.address).toHaveBeenCalledTimes(2);
  made.address.mockResolvedValueOnce("https://127.0.0.1:51000/launch-week/~next.sig/");
  const was = from();
  expect(was).toContain(FROM);
  await again({ since: NOW, way: "line://home.example:28443" });
  expect(from()).toContain("https://127.0.0.1:51000/launch-week/~next.sig/");
  // One that could not be shown is asked for again as its machine is back.
  await does("onAway", { why: "ended" });
  expect(has("It did not stay open.")).toBe(true);
  await again({ since: NOW + 60_000 });
  expect(has("It did not stay open.")).toBe(false);
  expect(from()).toContain(FROM);
});

it("shows an old version under words that say so, and goes back to the newest", async () => {
  await show();
  await opens("pc", "launch-week");
  await press(await more(), /^Versions/);
  await laid();
  expect(sheet().getByRole("button", { name: /^v3 · Jan 1 · the newest/ }).props.accessibilityState.selected).toBe(true);
  await press(sheet(), /^v1 /);
  expect(made.address).toHaveBeenLastCalledWith("pc", "launch-week", 1);
  await settle();
  expect(has("An old version: v1 of 3")).toBe(true);
  await press(screen, "Save or share");
  expect(made.file).toHaveBeenLastCalledWith("pc", "launch-week", 1);
  await press(screen, "Show the newest");
  expect(has("An old version: v1 of 3")).toBe(false);
  expect(made.address).toHaveBeenLastCalledWith("pc", "launch-week", undefined);
});

it("shows the next version as it is published, an old one that is open staying", async () => {
  let newest = 3;
  await show({ "pc GET /artifacts/launch-week": () => artifact(newest) });
  await opens("pc", "launch-week");
  expect(made.address).toHaveBeenCalledTimes(1);
  await pass(15_000);
  expect(made.address).toHaveBeenCalledTimes(1);
  newest = 4;
  await pass(15_000);
  expect(made.address).toHaveBeenCalledTimes(2);
  await press(await more(), /^Versions/);
  await laid();
  await press(sheet(), /^v2 /);
  newest = 5;
  await pass(16_000);
  expect(made.address).toHaveBeenCalledTimes(3);
  expect(has("An old version: v2 of 5")).toBe(true);
});

it("hands over a file of it, or says why there is none", async () => {
  await show();
  await opens("pc", "launch-week");
  await press(screen, "Save or share");
  expect(share).toHaveBeenCalledWith({ uri: "file:///cache/1", name: "launch-week.html" }, expect.any(Function));
  made.file.mockRejectedValueOnce(new Error("The phone has no room for it."));
  await press(screen, "Save or share");
  expect(toast()!.getByText("The phone has no room for it.")).toBeTruthy();
  // And one its own page made.
  await does("onFile", { file: "file:///cache/table.csv" });
  expect(share).toHaveBeenLastCalledWith({ uri: "file:///cache/table.csv" }, expect.any(Function));
});

it("asks for a change in the chat that made it, before what stood in its box", async () => {
  await show();
  box.draft.mockReturnValue("And the tests");
  await opens("pc", "launch-week");
  await press(screen, "Ask for a change, in Touch controls");
  expect(box.write).toHaveBeenCalledWith({ machine: "pc", chain: "touch" }, "Change Launch week: \n\nAnd the tests");
  expect(there.made.view.get().chat).toBe("m:pc/chat:touch");
});

it("asks for it in a new chat in its project where that one is gone", async () => {
  await show({ "pc GET /artifacts/launch-week": () => artifact(1, { chats: { touch: { title: "Touch controls", gone: true } } }) });
  await opens("pc", "launch-week");
  await press(screen, "Ask for a change, in a new chat");
  expect(fresh.choose).toHaveBeenCalledWith({ machine: "pc", project: { name: "filament", cwd: "C:/work/filament" }, own: false });
  expect(box.write.mock.calls[0][0].machine).toBe("");
});

it("puts what its page asks into the box and sends nothing; what failed in it is told only on a press", async () => {
  await show();
  await opens("pc", "launch-week", { place: { machine: "pc", chain: "touch" }, turn: 3, piece: "c1" });
  await says({ kind: "here" });
  await says({ kind: "fail", what: "error", message: "x is not defined", line: 4 }, false);
  expect(has(/x is not defined/)).toBe(true);
  expect(box.write).not.toHaveBeenCalled();
  await press(screen, "Tell the agent");
  expect(box.write.mock.calls[0][1]).toMatch(/^The artifact Launch week shows an error: .*x is not defined/);
  await opens("pc", "launch-week");
  await says({ kind: "ask", text: "Order the dates" });
  expect(box.write).toHaveBeenLastCalledWith({ machine: "pc", chain: "touch" }, "Order the dates");
  expect(there.did()).toEqual([]);
});

it("goes to where it was made", async () => {
  await show();
  await opens("pc", "launch-week", { place: { machine: "pc", chain: "touch" }, turn: 3, piece: "c1" });
  await press(await more(), "Show where it was made");
  expect(there.made.view.get().chat).toBe("m:pc/chat:touch");
  expect(sought.set).toHaveBeenCalledWith({ turn: 3, piece: "c1" });
});

it("opens a link to another artifact over it, and a site's outside", async () => {
  await show({ "pc GET /artifacts/belt-plan": () => artifact(1, { name: "belt-plan", title: "Belt plan" }) });
  await opens("pc", "launch-week");
  await says({ kind: "here" });
  await says({ kind: "link", href: "https://example.com/" });
  expect(Linking.openURL).toHaveBeenCalledWith("https://example.com/");
  await does("onLink", { url: "javascript:alert(1)" });
  expect(Linking.openURL).toHaveBeenCalledTimes(1);
  await does("onLink", { url: `${FROM}/belt-plan/` });
  expect(made.address).toHaveBeenLastCalledWith("pc", "belt-plan", undefined);
});

it("lets a phone that may only look read it and keep it, and write nothing", async () => {
  await show({}, { all: scoped(MACHINES, "view") });
  await opens("pc", "launch-week");
  await says({ kind: "here" });
  expect(screen.queryByRole("button", { name: /^Ask for a change/ })).toBeNull();
  await says({ kind: "ask", text: "Order the dates" });
  expect(toast()!.getByText("This phone only looks here")).toBeTruthy();
  await press(screen, "Save or share");
  expect([box.write.mock.calls.length, (share as jest.Mock).mock.calls.length]).toEqual([0, 1]);
});

describe("a drawing", () => {
  const at = { place: { machine: "pc", chain: "touch" }, turn: 2, piece: "v1" };
  const draws = async (made = at as Parameters<typeof acts.drawing>[0]) => {
    await act(async () => acts.drawing(made, "difficulty_curve"));
    await settle();
  };

  it("is shown by a name that reads, and kept as a page or as the drawing alone", async () => {
    await show();
    await draws();
    await says({ kind: "here" }, false);
    expect(screen.getByRole("header", { name: "Difficulty curve" })).toBeTruthy();
    expect(has("Drawing · Touch controls")).toBe(true);
    await press(screen, "Save or share");
    expect(share).toHaveBeenLastCalledWith({ text: expect.stringMatching(/^<!doctype html>/i), name: "difficulty_curve.html" }, expect.any(Function));
    await press(await more(), /^Save or share as SVG/);
    expect(share).toHaveBeenLastCalledWith({ text: expect.stringMatching(/^(<\?xml[^>]*>\s*)?<svg/), name: "difficulty_curve.svg" }, expect.any(Function));
  });

  it("is drawn again where the phone let it go, and not one that ends as soon as it is drawn", async () => {
    await show();
    await draws();
    await pass(60_000);
    await does("onAway", { why: "cut" });
    expect(made.drawing).toHaveBeenCalledTimes(2);
    await does("onAway", { why: "cut" });
    expect(made.drawing).toHaveBeenCalledTimes(2);
    expect(has("It did not stay open.")).toBe(true);
  });

  it("says why it is not there, and is read again on a press", async () => {
    await show();
    made.drawing.mockRejectedValueOnce(new Error("Main PC does not answer."));
    await draws();
    expect(has("Main PC does not answer.")).toBe(true);
    await press(screen, "Try again");
    expect(has("Main PC does not answer.")).toBe(false);
    expect(view()).toBeTruthy();
  });
});
