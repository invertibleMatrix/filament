// Notifications on the app's side: what each machine is told of this phone and when, what is taken down again, and the
// way from a pressed one to its chat.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Asking, Lists } from "../../src/acts/doing";
import { LookProvider } from "../../src/look/Look";
import { keptPrefs, prefsOnly, type Prefs } from "../../src/look/prefs";
import { MineProvider, type Mine } from "../../src/machines/mine";
import { DeepPages } from "../../src/move/Deep";
import { PagesProvider, usePages } from "../../src/move/Pages";
import { createNotes } from "../../src/notes/notes";
import { Sheet, SheetProvider, useSheet } from "../../src/parts/Sheet";
import { ToastProvider } from "../../src/parts/Toast";
import { createStore } from "../../src/store/store";
import type { Line, Standing } from "../../src/wire/line";
import { AWAY, LIVE } from "../around/there";
import { given } from "../chats/given";
import { nativeOf, reply, type Over } from "./native";

let made: ReturnType<typeof given>;
let notes: ReturnType<typeof createNotes>;
let native: ReturnType<typeof nativeOf>;
let prefs: ReturnType<typeof keptPrefs>;
let stands: Record<"pc" | "mac", ReturnType<typeof createStore<Standing>>>;
const tick = async () => { for (let i = 0; i < 20; i++) await null; };
const start = async (kept: Partial<Prefs> = {}, over: Over = {}, mac = LIVE) => {
  made = given();
  native = nativeOf(over);
  prefs = keptPrefs({ settings: { phone: kept }, set: jest.fn(async () => {}) });
  stands = { pc: createStore<Standing>(LIVE), mac: createStore<Standing>(mac) };
  const lines = createStore({ all: Object.entries(stands).map(([id, standing]) => ({ id, standing }) as unknown as Line) });
  notes = createNotes({ native, prefs, wire: { lines }, feeds: made.changes.now, phone: { sight: (heard) => { heard(true); return () => {}; } } });
  await tick();
};
const told = () => native.tellMe.mock.calls.splice(0).map(([, machine, way, wants]) => [machine, way, wants]);
const BOTH = { needs: true, finished: true };
const WAY = LIVE.way!;

beforeEach(() => { jest.useFakeTimers({ now: 1_800_000_000_000 }); });
afterEach(() => {
  notes.close();
  made.close();
  jest.useRealTimers();
});

it("says nothing to a machine until it is wanted, then once for each time it comes", async () => {
  await start();
  expect(told()).toEqual([]);
  await notes.want({ needs: true });
  expect(told()).toEqual([["pc", WAY, { needs: true, finished: false }], ["mac", WAY, { needs: true, finished: false }]]);
  expect(notes.now.get()).toEqual({ may: "yes", took: { pc: "ready", mac: "ready" } });
  prefs.set({ haptics: false });
  await tick();
  expect(told()).toEqual([]);
  // It went and came, by another way.
  stands.mac.set(AWAY);
  stands.mac.set({ ...LIVE, since: 9, way: "line://mac" });
  await tick();
  expect(told()).toEqual([["mac", "line://mac", { needs: true, finished: false }]]);
});

it("asks no machine where the person refused the phone", async () => {
  await start({}, { mayTell: async () => "no", askToTell: async () => false });
  expect(await notes.want(BOTH)).toBe(false);
  expect(told()).toEqual([]);
});

it("tells it is over, to one that was away then too, and to no other", async () => {
  await start({ notes: BOTH, noted: ["pc", "mac"] }, {}, AWAY);
  expect(told()).toEqual([["pc", WAY, BOTH]]);
  await notes.want({ needs: false });
  expect(told()).toEqual([["pc", WAY, { needs: false, finished: true }]]);
  await notes.want({ finished: false });
  await tick();
  expect(told()).toEqual([["pc", WAY, null]]);
  expect(prefs.get().noted).toEqual(["mac"]);
  stands.mac.set(LIVE);
  await tick();
  expect(told()).toEqual([["mac", WAY, null]]);
  stands.mac.set({ ...LIVE, since: 5 });
  await tick();
  expect([told(), prefs.get().noted]).toEqual([[], []]);
});

it("says it again where it did not get there, and knows one that cannot tell", async () => {
  let lost = true;
  await start({ notes: BOTH }, { tellMe: async (_, machine) => { if (machine === "mac") return reply({ ready: false }); if (lost) throw new Error("gone"); return reply({}, 404); } });
  expect(notes.now.get().took).toEqual({ pc: "lost", mac: "key" });
  expect(prefs.get().noted).toEqual(["mac"]);
  lost = false;
  stands.pc.set({ ...LIVE, since: 3 });
  await tick();
  expect(notes.now.get().took).toEqual({ pc: "old", mac: "key" });
  prefsOnly(prefs, ["pc"]);
  expect(prefs.get().noted).toEqual(["pc"]);
});

it("takes down what stands no more, by a machine's own word alone", async () => {
  await start();
  const ask = (id: string) => ({ id: `ask:${id}`, chain: "cache", ask: { id, kind: "permission", from: "chat", question: "", command: "ls", options: [] } });
  made.stand("mac", false);
  made.say("pc", [ask("one")]);
  await jest.advanceTimersByTimeAsync(2_000);
  const first = native.notesStand.mock.calls.splice(0);
  expect(first.map(([machine]) => machine)).not.toContain("mac");
  expect(first.find(([machine]) => machine === "pc")![1]).toContain("ask:one");
  made.say("pc", [], ["ask:one"]);
  await jest.advanceTimersByTimeAsync(2_000);
  const then = native.notesStand.mock.calls.splice(0);
  expect(then.map(([machine]) => machine)).toEqual(["pc"]);
  expect(then[0]![1]).not.toContain("ask:one");
});

it("names the chat on screen as the phone knows it", async () => {
  await start();
  notes.show("m:pc/chat:cache");
  notes.show("");
  expect(native.chatShown.mock.calls).toEqual([["pc/cache"], [""]]);
});

it("goes from a pressed note to its chat, from under a sheet too", async () => {
  let pressed: { machine: string; chat: string } | null = { machine: "pc", chat: "cache" };
  await start({}, { noteOpened: async () => { const note = pressed; pressed = null; return note; } });
  let at = -1;
  let open: ReturnType<typeof useSheet>["open"];
  const Reach = () => {
    at = usePages().here;
    open = useSheet().open;
    return null;
  };
  const mine = { acts: {}, desk: made.desk, view: made.view, wire: {}, notes } as unknown as Mine;
  await render(
    <GestureHandlerRootView><SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom: 24 } }}><LookProvider theme="dark"><MineProvider mine={mine}><ToastProvider>
      <Lists><PagesProvider><SheetProvider><DeepPages><Asking /><Reach /></DeepPages></SheetProvider></PagesProvider></Lists>
    </ToastProvider></MineProvider></LookProvider></SafeAreaProvider></GestureHandlerRootView>,
  );
  // One that opened the app was there before its pages.
  expect([at, made.view.get().chat]).toEqual([2, "m:pc/chat:cache"]);
  await act(async () => open(<Sheet><Text>Words</Text></Sheet>));
  await fireEvent(screen.getByTestId("sheet"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 396, height: 300 } } });
  pressed = { machine: "mac", chat: "tide" };
  await act(async () => { native.press(); await jest.advanceTimersByTimeAsync(1_000); });
  expect([at, made.view.get().chat]).toEqual([2, "m:mac/chat:tide"]);
  expect(screen.queryByTestId("sheet")).toBeNull();
});
