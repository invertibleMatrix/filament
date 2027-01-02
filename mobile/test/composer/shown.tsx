// A chat's page with its composer over a machine that takes its messages, and answers as the samples' does what its
// chats can run on and are set to.
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { pieces } from "./pieces";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import * as keyboard from "react-native-keyboard-controller";
import { makeMutable } from "react-native-reanimated";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { createActs } from "../../src/acts/acts";
import { Refused, type Send } from "../../src/acts/send";
import { docsOf } from "../../src/acts/settings";
import { createWaits } from "../../src/asks/waiting";
import { ChatPage } from "../../src/chat/ChatPage";
import { createFresh } from "../../src/chat/fresh";
import { createOpenChats, movedBy } from "../../src/chat/open";
import { ChatSetup } from "../../src/chat/Setup";
import { ListsProvider } from "../../src/chats/desk";
import { createOutbox } from "../../src/composer/outbox";
import { LookProvider } from "../../src/look/Look";
import { MineProvider, type Mine } from "../../src/machines/mine";
import { PagesProvider, usePages } from "../../src/move/Pages";
import { MenuProvider } from "../../src/parts/Menu";
import { SheetProvider } from "../../src/parts/Sheet";
import { ToastProvider } from "../../src/parts/Toast";
import * as feel from "../../src/parts/feel";
import { sampleAround } from "../../src/sample/around";
import { createBook } from "../../src/sample/book";
import { createSaid } from "../../src/store/said";
import { createStore } from "../../src/store/store";
import { createWritten } from "../../src/store/written";
import { LIVE } from "../around/there";
import { fakeActs, given } from "../chats/given";

const measure = jest.requireMock("@shopify/flash-list/dist/recyclerview/utils/measureLayout");
const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
export const STORE = { machine: "mac", chain: "store" };
const WORKS = { id: "now:chat:store", key: "chat:store", chain: "store", thread: null, group: "works", title: "Store page", fact: "step 1", tone: "", tile: "model", under: [] };
/** How far the keyboard is up. */
export const up = { height: makeMutable(0), progress: makeMutable(0) };

export const pass = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
export const settle = async () => {
  await pass(300);
  await pass(1500);
};
export const press = (el: ReturnType<typeof screen.getByTestId>) => fireEvent(el, "buttonPress", { nativeEvent: {} });
export const button = (name: RegExp | string) => screen.getByRole("button", { name });
/** The same where a sheet stands over it. */
export const under = (name: RegExp | string) => screen.getByRole("button", { name, includeHiddenElements: true });
export const toast = () => within(screen.getByTestId("toast", { includeHiddenElements: true })).getAllByText(/./, { includeHiddenElements: true })[0]!.props.children;
const laid = async () => {
  await fireEvent(screen.getByTestId("sheet"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 396, height: 400 } } });
  await settle();
  return within(screen.getByTestId("sheet"));
};
export const sheet = async (name: RegExp) => {
  await press(button(name));
  return laid();
};
export const holds = async (name: RegExp | string) => {
  await fireEvent(button(name), "buttonLongPress", { nativeEvent: {} });
  return laid();
};
export const writes = (words: string) => fireEvent.changeText(screen.getByTestId("composer"), words);

let reach: ReturnType<typeof usePages>;
function Reach() {
  reach = usePages();
  return null;
}

/** `run`: what is known of the turn that works there. `answers`: what the machine says of these, by the beginning of `<method> <path>`. `beside`: what it says of the chat itself, by the beginning of what is asked of it. */
type Given = { run?: Record<string, unknown> | null; ranOn?: object; answers?: Record<string, unknown>; beside?: Record<string, unknown>; /** The chat that is open. */ chat?: string };
export async function show({ run = null, ranOn, answers = {}, beside: says = {}, chat = "m:mac/chat:store" }: Given = {}) {
  // Its own, which a test may change as it goes.
  const beside = { ...says };
  const made = given({ view: { chat } });
  if (ranOn) made.say("mac", [{ id: "chat:store", ranOn }]);
  if (run) made.say("mac", [{ ...WORKS, at: Date.now() }]);
  const { desk, view, feeds } = made;
  /** The machines whose lines the page took. */
  const looked: string[] = [];
  /** What was asked of the chats' machines, but for what only reads. */
  const asked: { at: string; ask: string; body: any; headers: any }[] = [];
  const book = createBook();
  const page = { made, looked, asked, answers, run, beside };
  // What is said in it is another test's (test/chat): this one's machine says of it what the test gives.
  const lines = Object.fromEntries(["pc", "mac", "srv"].map((id) => [id, { machine: () => ({ scope: "full" }), standing: createStore(LIVE), follow: () => () => {}, request: async (path: string) => {
    const key = Object.keys(beside).find((one) => path.startsWith(`/api/sessions/store/${one}`) || path.startsWith(one));
    return key === undefined ? { status: 404, body: "{}" } : { status: 200, body: JSON.stringify(typeof beside[key] === "function" ? await (beside[key] as () => unknown)() : beside[key]) };
  } }]));
  const wire = { at: (id: string) => (looked.push(id), lines[id]), show: async () => null };
  const kept = { page: async () => null, keepPage: async () => {} };
  const phone = pieces();
  const send: Send = async (at, path, { method = "GET", body, headers } = {}) => {
    if (method !== "GET") asked.push({ at, ask: `${method} ${path}`, body, headers });
    const key = Object.keys(answers).find((one) => `${method} ${path}`.startsWith(one));
    if (key) {
      const said = await (typeof answers[key] === "function" ? answers[key](body) : answers[key]);
      if (said instanceof Error) throw said;
      return { at, said };
    }
    if (path.endsWith("/live-state")) return { at, said: { live: page.run && { window: "harness", requestId: "r1" } } };
    if (path === "/runs/r1") return { at, said: { run: { endedAt: null, events: 1, ...page.run } } };
    if (path.includes("/transcript")) return { at, said: { turns: [{ n: 1, turnId: 1, open: false, facts: {}, stopped: { by: "you" }, user: { role: "user", content: "" }, final: { role: "assistant", content: "" }, requests: [] }] } };
    if (path.endsWith("/steer")) return { at, said: { message: { id: "s1" } } };
    if (path.endsWith("/turns")) return { at, said: { turn: 9, run: "r9" } };
    if (path.endsWith("/stop")) return { at, said: {} };
    const said = book(method, `/api${path}`, body, Object.values(feeds.get().by[at]!.rows) as any) ?? (method === "GET" ? sampleAround("pc", method, `/api${path}`, body, []) : undefined);
    if (!said) throw new Refused("No.", 404);
    return { at, said: JSON.parse(JSON.stringify(said)) };
  };
  const written = createWritten({ whole: true, words: [], write: async () => {} } as never);
  const box = createOutbox({ written, send, feeds, moved: movedBy, pieces: phone.here });
  const said = createSaid(send);
  const acts = createActs({ send, changes: made.changes, box, desk: made, machines: made.machines, library: made.library, lists: { again: jest.fn() } });
  const mine = { wire, box, send, said, acts, pieces: phone.here, fresh: createFresh({ said, send, machines: made.machines, desk, view, box, written }), docs: docsOf({ send, said }), waits: createWaits(feeds), chats: createOpenChats({ wire: wire as never, kept: kept as never, feeds }) } as unknown as Mine;
  const does = fakeActs();
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme="dark"><MineProvider mine={mine}><ToastProvider>
      <ListsProvider desk={desk} view={view} acts={does}><ChatSetup>
        <PagesProvider><MenuProvider><SheetProvider><ChatPage /><Reach /></SheetProvider></MenuProvider></PagesProvider>
      </ChatSetup></ListsProvider>
    </ToastProvider></MineProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  // Its words, and what stands beside them, are read once its page is the one before the person.
  if (Object.keys(beside).length) await act(async () => reach.go(2));
  await settle();
  return Object.assign(page, {
    box, does, mine, phone, view, ends: () => made.say("mac", [], [WORKS.id]),
    /** What was asked since the last look: each with its body. */
    did: () => asked.splice(0).map(({ ask, body }) => [ask, body]),
  });
}
export type Page = Awaited<ReturnType<typeof show>>;

/** Each test's own clock and phone; `done` lets go of the page it drew. */
export function prepare(done: () => Page | undefined) {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    measure.measureItemLayout.mockImplementation(() => ({ x: 0, y: 0, width: 376, height: 60 }));
    jest.mocked(keyboard.useReanimatedKeyboardAnimation).mockReturnValue(up as never);
    for (const tap of ["heldTap", "doneTap", "pickTap"] as const) jest.spyOn(feel, tap).mockImplementation(() => {});
  });
  afterEach(() => {
    done()?.box.close();
    jest.useRealTimers();
  });
}
