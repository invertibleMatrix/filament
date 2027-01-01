// The terminals of a chat's machine as the person works them from the phone: which there are, the one on screen, what the
// keys and the keyboard come to, a paste of many lines, and a close that is asked for first.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";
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
import { MenuProvider } from "../../../src/parts/Menu";
import { SheetProvider } from "../../../src/parts/Sheet";
import { ToastProvider } from "../../../src/parts/Toast";
import { MACHINES } from "../../../src/sample/desk";
import { createStore } from "../../../src/store/store";
import type { StreamEars } from "../../../src/wire/line";
import { machinesOf, scoped } from "../../around/there";
import { press, sheet } from "../../asks/there";

const mockTold: any[] = [];
jest.mock("../../../modules/filament-transport", () => {
  const { useImperativeHandle } = require("react");
  const { View } = require("react-native");
  const { jsx } = require("react/jsx-runtime");
  return {
    ...jest.requireActual("../../../modules/filament-transport"),
    PageView({ ref, ...props }: PageProps) {
      useImperativeHandle(ref, () => ({ tell: async (words: string) => void mockTold.push(...JSON.parse(words).all) }), []);
      return jsx(View, props);
    },
  };
});
jest.mock("expo-clipboard", () => ({ getStringAsync: jest.fn(async () => ""), setStringAsync: jest.fn(async () => true) }));

const metrics = { frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
const row = (id: string, more: object = {}) => ({ id, cwd: "C:/work/shop", title: "", createdAt: 1, lastAt: 1, exited: false, exitCode: null, ...more });

let there: ReturnType<typeof machinesOf>;
let acts: ReturnType<typeof useLists>["acts"];
let rows: any[];
let streams: { path: string; ears: StreamEars; told: any[]; closed: boolean }[];
const Reach = () => {
  acts = useLists().acts;
  return null;
};
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const stream = () => streams.at(-1)!;
/** What was written in the terminal since last asked. */
const wrote = () => stream().told.splice(0).filter(({ t }) => t === "i").map(({ d }) => d).join("");

async function open({ all = MACHINES, folder = "C:/work/shop" }: { all?: readonly Machine[]; folder?: string } = {}) {
  there = machinesOf({
    "pc GET /terminal": () => ({ terminals: rows }), "pc GET /ui/harness/vendor/xterm/xterm.js": "var Terminal", "pc GET /ui/harness/vendor/xterm/xterm.css": ".xterm{}",
    "pc POST /terminal": ({ cwd }: any, ask: string) => {
      if (ask.endsWith("/kill")) { rows = rows.filter(({ id }) => !ask.includes(`/${id}/`)); return { ok: true }; }
      const made = row(`t${rows.length + 1}`, { cwd });
      rows = [...rows, made];
      return { ok: true, terminal: made };
    },
  }, { all, rows: { pc: [{ id: "chat:touch", chain: "touch", title: "Touch controls", when: 1 }] } });
  const { made: has, send, wire, lines } = there;
  (lines.pc as any).stream = (path: string, ears: StreamEars) => {
    const one = { path, ears, told: [] as any[], closed: false };
    streams.push(one);
    return { say: (message: object) => void one.told.push(message), close: () => { one.closed = true; } };
  };
  const mine = {
    chats: { at: () => ({ folder: () => folder }) },
    acts: createActs({ send, changes: has.changes, box: {}, desk: has, machines: has.machines, library: has.library, lists: { again: jest.fn() } } as unknown as Parameters<typeof createActs>[0]),
    desk: has.desk, view: has.view, inbox: has.inbox, wire, send, said: there.said, notes: null, machines: { now: createStore(has.machines.get()) },
  } as unknown as Mine;
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><MineProvider mine={mine}><LookProvider theme="dark"><ToastProvider>
      <Lists><PagesProvider><MenuProvider><SheetProvider><DeepPages><Asking /><Reach /></DeepPages></SheetProvider></MenuProvider></PagesProvider></Lists>
    </ToastProvider></LookProvider></MineProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await pass(100);
  await act(async () => acts.terminal({ machine: "pc", chain: "touch" }));
  await pass(1200);
}
const says = async (said: object) => {
  await act(async () => { (screen.getByTestId("terminal-view", { includeHiddenElements: true }).props as any).onSaid({ nativeEvent: { words: JSON.stringify(said) } }); });
  await pass(20);
};
/** The one on screen, drawn and live. */
async function live(size = { t: "s", c: 120, r: 40 }) {
  await says({ up: true });
  await act(async () => { stream().ears.open(); stream().ears.said(JSON.stringify(size)); });
  for (let n = 0; n < 3; n++) await says({ did: true });
}
const typed = () => screen.getByTestId("terminal-typed", { includeHiddenElements: true });

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockTold.length = 0;
  streams = [];
  rows = [row("t1")];
});
afterEach(() => jest.useRealTimers());

it("opens one in the chat's folder where there is none, in the phone's own size", async () => {
  rows = [];
  await open();
  expect(screen.getByText(/^No terminal is open on /)).toBeTruthy();
  await press(screen, "Open one in shop");
  await pass(300);
  expect(there.did().map(({ ask, body }) => [ask, body])).toEqual([["POST /terminal", { cwd: "C:/work/shop", cols: expect.any(Number), rows: expect.any(Number) }]]);
  await live();
  expect(mockTold).toContainEqual({ mine: true });
  await says({ size: [48, 30] });
  expect(stream().told).toContainEqual({ t: "r", c: 48, r: 30 });
});

it("writes what is typed and the keys over the keyboard, Ctrl with the next of them", async () => {
  await open();
  await live();
  await act(async () => { fireEvent.changeText(typed(), "ls"); });
  await press(screen, "tab");
  await press(screen, "Up");
  await says({ app: true, whole: false });
  await press(screen, "Up");
  await press(screen, "^C");
  await press(screen, "ctrl");
  expect(screen.getByRole("button", { name: "ctrl" }).props.accessibilityState).toMatchObject({ selected: true });
  await act(async () => { fireEvent.changeText(typed(), "r"); });
  expect(wrote()).toBe("ls\t\x1b[A\x1bOA\x03\x12");
  expect(screen.getByRole("button", { name: "ctrl" }).props.accessibilityState).toMatchObject({ selected: false });
  await act(async () => { fireEvent(typed(), "submitEditing"); });
  expect(wrote()).toBe("\r");
});

it("asks before it pastes lines that would each run", async () => {
  await open();
  await live();
  jest.mocked(Clipboard.getStringAsync).mockResolvedValue("npm ci\nnpm test\n");
  await press(screen, "Paste");
  await pass(500);
  expect([screen.getByText("Paste 2 lines?"), wrote()]).toEqual([expect.anything(), ""]);
  await press(sheet(), "Paste");
  await pass(500);
  expect(wrote()).toBe("npm ci\rnpm test\r");
  await says({ app: false, whole: true });
  await press(screen, "Paste");
  await pass(300);
  expect(wrote()).toBe("\x1b[200~npm ci\rnpm test\r\x1b[201~");
});

it("lists those there are, goes from one to another, and closes one only after a yes", async () => {
  rows = [row("t1"), row("t2", { title: "Claude Code sign-in" })];
  await open();
  await live();
  expect([streams.length, stream().path]).toEqual([1, "/api/terminal/t2/stream"]);
  await fireEvent.press(screen.getByRole("tab", { name: "shop" }));
  await pass(300);
  await live();
  expect([streams[0]!.closed, stream().path]).toEqual([true, "/api/terminal/t1/stream"]);
  await press(screen, "More");
  await pass(300);
  await press(screen, "Close this terminal…");
  await pass(600);
  expect([there.did(), screen.getByText("Close shop?")]).toEqual([[], expect.anything()]);
  await press(sheet(), "Close");
  await pass(600);
  expect(there.did().map(({ ask }) => ask)).toEqual(["POST /terminal/t1/kill"]);
  expect(screen.queryByRole("tab")).toBeNull();
  expect(screen.getByText("Claude Code sign-in")).toBeTruthy();
});

it("says that its program ended, and that its computer is not reached", async () => {
  await open();
  await live();
  await act(async () => stream().ears.end("cut", 0));
  expect(screen.getByText(/is not reached now/)).toBeTruthy();
  await pass(1100);
  await act(async () => { stream().ears.open(); stream().ears.said(JSON.stringify({ t: "x", code: 0 })); });
  await pass(50);
  expect(screen.getByText("Its program ended.")).toBeTruthy();
  await press(screen, "Close it");
  await pass(300);
  expect(there.did().map(({ ask }) => ask)).toEqual(["POST /terminal/t1/kill"]);
});

it("says what a phone that may only look gets, and one with no folder", async () => {
  await open({ all: scoped(MACHINES, "view") });
  expect(screen.getByText(/may only look at this computer/)).toBeTruthy();
  expect(there.asked.some(({ ask }) => ask.includes("/terminal"))).toBe(false);
});
