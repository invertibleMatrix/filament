import { act, render, screen } from "@testing-library/react-native";
import { BackHandler, Text } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { createGestureController } from "react-native-gesture-handler/jest-utils";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { DeepPages, useDeep } from "../../src/move/Deep";
import { PageRow, PagesProvider, usePages, useShown } from "../../src/move/Pages";

let pages: ReturnType<typeof usePages>;
let deep: ReturnType<typeof useDeep>;
const shown = new Map<string, boolean>();
const left = jest.fn();

function Named({ name }: { name: string }) {
  pages = usePages();
  shown.set(name, useShown());
  return <Text>{name}</Text>;
}
function Reach() {
  deep = useDeep();
  return null;
}
const phone = (last = 3, bottom = 24) => (
  <GestureHandlerRootView><SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 412, height: 892 }, insets: { top: 40, left: 0, right: 0, bottom } }}><PagesProvider last={last} onLeaveChat={left}>
    <DeepPages>
      <PageRow pages={["Inbox", "Chats", "Chat", "Panes"].map((name) => <Named key={name} name={name} />)} dock={<Text>Dock</Text>} />
      <Reach />
    </DeepPages>
  </PagesProvider></SafeAreaProvider></GestureHandlerRootView>
);
const settle = () => act(async () => { jest.advanceTimersByTime(1500); });
/** What a screen reader can reach. */
const inFront = () => ["Inbox", "Chats", "Chat", "Panes"].filter((name) => screen.queryByText(name));

/** Android's Back, answered by whoever opened last. True when it stays in the app. */
let heard: (() => boolean | null | undefined)[] = [];
const back = async () => {
  let stays = false;
  await act(async () => { stays = [...heard].reverse().some((ask) => ask() === true); });
  await settle();
  return stays;
};

beforeEach(() => {
  jest.useFakeTimers();
  heard = [];
  left.mockClear();
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_, ask) => {
    heard.push(ask as () => boolean);
    return { remove: () => { heard = heard.filter((h) => h !== ask); } };
  });
});
afterEach(() => jest.useRealTimers());

it("opens on Chats, goes where it is told and stops at the ends", async () => {
  await render(phone());
  expect(inFront()).toEqual(["Chats"]);
  await act(async () => pages.go(2));
  expect(pages.here).toBe(2);
  await settle();
  expect(pages.at.value).toBe(2);
  expect(inFront()).toEqual(["Chat"]);
  await act(async () => pages.go(9));
  await settle();
  expect(pages.at.value).toBe(3);
});

it("follows a finger, and goes on where it is thrown", async () => {
  await render(phone());
  const finger = createGestureController("pages");
  await act(async () => {
    finger.begin();
    finger.activate({ translationX: 0 });
    finger.update({ translationX: -300 });
  });
  const width = 750;
  expect(pages.at.value).toBeCloseTo(1 + 300 / width);
  await act(async () => finger.end({ translationX: -300, velocityX: -900 }));
  await settle();
  expect(pages.here).toBe(2);
  expect(pages.at.value).toBe(2);
  expect(left).not.toHaveBeenCalled();
});

it("stays when the finger lets go early, and when the system takes the touch away", async () => {
  await render(phone());
  for (const end of ["end", "cancel"] as const) {
    const finger = createGestureController("pages");
    await act(async () => {
      finger.begin();
      finger.activate({ translationX: 0 });
      finger.update({ translationX: -200 });
      finger[end]({ translationX: -200, velocityX: end === "cancel" ? -2000 : 0 });
    });
    await settle();
    expect(pages.at.value).toBe(1);
  }
});

it("has no panes beside a new chat", async () => {
  await render(phone(2));
  await act(async () => pages.go(3));
  await settle();
  expect(pages.at.value).toBe(2);
});

it("goes back a page at a time, and leaves the app from Chats alone", async () => {
  await render(phone());
  await act(async () => pages.go(3));
  await settle();
  expect(await back()).toBe(true);
  expect(pages.here).toBe(2);
  expect(await back()).toBe(true);
  expect(pages.here).toBe(1);
  expect(left).toHaveBeenCalled();
  expect(await back()).toBe(false);
  await act(async () => pages.go(0));
  expect(await back()).toBe(true);
  expect(pages.here).toBe(1);
});

it("keeps still what cannot be seen", async () => {
  await render(phone());
  expect(Object.fromEntries(shown)).toEqual({ Inbox: false, Chats: true, Chat: false, Panes: false });
  await act(async () => pages.go(2));
  await settle();
  expect(Object.fromEntries(shown)).toEqual({ Inbox: false, Chats: false, Chat: true, Panes: false });
});

it("lays deeper pages over the rest and takes them away one by one", async () => {
  await render(phone());
  await act(async () => deep.open(<Text>Settings</Text>));
  await settle();
  await act(async () => deep.open(<Text>Machines</Text>));
  await settle();
  expect(screen.queryByText("Settings")).toBeNull();
  expect(screen.getByText("Machines")).toBeTruthy();
  expect(await back()).toBe(true);
  expect(screen.getByText("Settings")).toBeTruthy();
  const finger = createGestureController("deep-0");
  await act(async () => {
    finger.begin();
    finger.activate({ translationX: 0 });
    finger.update({ translationX: 100 });
    finger.end({ translationX: 100, velocityX: 800 });
  });
  await settle();
  expect(screen.queryByText("Settings", { includeHiddenElements: true })).toBeNull();
  // The next Back is the pages' own again.
  expect(await back()).toBe(false);
});

it("fades a deeper page out before a bar of buttons at the foot, and leaves a thin edge alone", async () => {
  for (const [bottom, feet] of [[34, 0], [48, 1]]) {
    const it = await render(phone(3, bottom));
    await act(async () => deep.open(<Text>Settings</Text>));
    await settle();
    expect(screen.queryAllByTestId("foot")).toHaveLength(feet);
    await it.unmount();
  }
});
