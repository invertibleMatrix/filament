// What waits in a chat, over its composer: its cards as the phone draws them, its presses as the machine hears them.
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { createActs } from "../../src/acts/acts";
import { Asking, Lists } from "../../src/acts/doing";
import type { Send } from "../../src/acts/send";
import { AskDock } from "../../src/asks/AskDock";
import { tidyDrafts } from "../../src/asks/drafts";
import { createWaits } from "../../src/asks/waiting";
import { HereProvider } from "../../src/chat/here";
import { LookProvider } from "../../src/look/Look";
import { keptPrefs } from "../../src/look/prefs";
import { MineProvider, type Mine } from "../../src/machines/mine";
import { DeepPages } from "../../src/move/Deep";
import { PagesProvider } from "../../src/move/Pages";
import { MenuProvider } from "../../src/parts/Menu";
import { SheetProvider } from "../../src/parts/Sheet";
import { ToastProvider } from "../../src/parts/Toast";
import { sampleAsks } from "../../src/sample/asks";
import type { Row } from "../../src/store/disk";
import { createSaid } from "../../src/store/said";
import { KEY, there } from "../chat/there";
import { given } from "../chats/given";

const metrics = { frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } };
/** The machine of the chat, and what its feed says of the chat itself. */
const CHAT = { id: "chat:c", chain: "c", title: "Touch controls", when: 1 };
/** One of every kind, by the id it has among the samples. */
export const every = () => Object.fromEntries(sampleAsks("c", Date.now()).map((row) => [row.id.replace(/^\w+:(run\.)?/, "").replace(/^side\..*/, "side"), row])) as Record<string, Row>;

export const settle = (ms = 1500) => act(async () => {
  await jest.advanceTimersByTimeAsync(ms / 2);
  await jest.advanceTimersByTimeAsync(ms / 2);
});

export async function show(rows: readonly Row[], { viewOnly = false, answers = {} as Record<string, unknown>, lists = {} as Record<string, unknown> } = {}) {
  const made = given({ rows: { pc: [CHAT, ...rows] } });
  const chat = there();
  Object.assign(chat.answers, lists);
  const asked: { ask: string; body: any }[] = [];
  const send: Send = async (machine, path, { method = "GET", body } = {}) => {
    const ask = `${method} ${path}`;
    asked.push({ ask, body });
    const key = Object.keys(answers).filter((one) => ask.startsWith(one)).sort((a, b) => b.length - a.length)[0];
    const said = key === undefined ? {} : await answers[key];
    if (said instanceof Error) throw said;
    return { at: machine, said };
  };
  const box = { post: jest.fn(), hold: jest.fn() };
  const acts = createActs({ send, changes: made.changes, box, desk: made, machines: made.machines, library: made.library, lists: { again: jest.fn() } });
  const prefs = keptPrefs({ settings: {}, set: async () => {} });
  const mine = { acts, send, prefs, said: createSaid(send), desk: made.desk, view: made.view, waits: createWaits(made.changes.now), wire: { at: () => chat } } as unknown as Mine;
  const tidied = tidyDrafts(made.changes.now);
  const here = { chat: chat.chat, key: KEY, on: "Main PC", viewOnly, go: jest.fn(), copy: jest.fn(), fork: jest.fn(), back: jest.fn(), write: jest.fn() };
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={metrics}><LookProvider theme="dark"><MineProvider mine={mine}><ToastProvider>
      <Lists><PagesProvider><MenuProvider><SheetProvider><DeepPages><HereProvider value={here}><Asking /><AskDock /></HereProvider></DeepPages></SheetProvider></MenuProvider></PagesProvider></Lists>
    </ToastProvider></MineProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  await settle();
  return {
    answers, chat, box, prefs,
    say: (changed: Parameters<typeof made.say>[1], gone?: readonly string[]) => act(async () => made.say("pc", changed, gone)),
    stand: (current: boolean) => act(async () => made.stand("pc", current)),
    /** What was asked of the machine since, but for what is only read. */
    did: () => asked.splice(0).filter(({ ask }) => !ask.startsWith("GET")).map(({ ask, body }) => [ask, body]),
    /** Nothing waits any more, once the page is gone: what was chosen of it goes too. */
    close() {
      made.say("pc", [], rows.map(({ id }) => id));
      tidied();
      made.close();
      made.view.set({});
    },
  };
}

export const dock = () => within(screen.getByTestId("ask-dock"));
export const sheet = () => within(screen.getByTestId("sheet"));
type Part = Pick<ReturnType<typeof dock>, "getByRole" | "queryByRole">;
export const has = (part: Part, name: string | RegExp) => !!part.queryByRole("button", { name });
/** A press, and what comes of it come to its end. */
export async function press(part: Part, name: string | RegExp, ms?: number) {
  await fireEvent(part.getByRole("button", { name }), "buttonPress", { nativeEvent: {} });
  await settle(ms);
}
/** The sheet or the menu that a press opened, laid out. */
export async function laid(what: "menu" | "sheet" = "sheet") {
  await fireEvent(screen.getByTestId(what), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 318, height: 400 } } });
  await settle();
  return within(screen.getByTestId(what));
}
/** The person lets go of the sheet. */
export const letGo = () => press(screen, /^Close /);
export async function pick(name: string | RegExp) {
  await press(dock(), "More ways");
  await fireEvent((await laid("menu")).getByText(name), "buttonPress", { nativeEvent: {} });
  await settle();
}
export async function write(label: string, words: string) {
  await fireEvent.changeText(sheet().getByLabelText(label), words);
  await settle(200);
}
export const toast = () => screen.queryByTestId("toast") && within(screen.getByTestId("toast"));
