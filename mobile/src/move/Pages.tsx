// Inbox, Chats, the chat and its panes: one row, each page sliding over the one before it. The finger and the spring
// live on the UI thread; React hears where the row is headed and which pages can be seen.
import { createContext, use, useCallback, useMemo, useState, type ReactNode } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { GestureDetector, GestureStateManager, usePanGesture } from "react-native-gesture-handler";
import Animated, { cancelAnimation, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors, useLook } from "../look/Look";
import { useBack } from "./back";
import { hiddenUnless } from "./covered";
import { Front } from "./reader";
import { backFrom, dragged, HOME, isFlat, restsOn, SLOP, SPRING } from "./settle";
import { taken } from "./taken";

/** Room left in a sideways scroller under the finger: it moves before the page does. */
export type Room = { back: boolean; on: boolean };
const NO_ROOM: Room = { back: false, on: false };

type Pages = {
  /** Where the row stands, a page being one: drawn each frame. */
  at: SharedValue<number>;
  /** How far a page over all of them is in (Deep.tsx). */
  under: SharedValue<number>;
  room: SharedValue<Room>;
  /** The page it rests on or is on its way to. */
  here: number;
  /** It came there from a page that lies over it. */
  back: boolean;
  last: number;
  go: (page: number) => void;
  /** The row is on its way to a page by itself: only `here` has to follow. */
  headed: (page: number) => void;
};
const Current = createContext<Pages | null>(null);
const Shown = createContext(true);

export function usePages() {
  const pages = use(Current);
  if (!pages) throw new Error("No pages around this");
  return pages;
}
/** Whether what asks can be seen, or is about to be. What cannot stands still. */
export const useShown = () => use(Shown);

/** `last`: a new chat has no panes, so the row ends at the chat. `dock` lies over the first two pages. */
export function PagesProvider({ last = 3, onLeaveChat, children }: { last?: number; onLeaveChat?: () => void; children: ReactNode }) {
  const at = useSharedValue<number>(HOME);
  const under = useSharedValue(0);
  const room = useSharedValue(NO_ROOM);
  const [{ here, back }, setHere] = useState({ here: HOME as number, back: false });
  const headed = useCallback((page: number) => {
    setHere((was) => (was.here === page ? was : { here: page, back: page < was.here }));
    if (page !== 2) onLeaveChat?.();
  }, [onLeaveChat]);
  const go = useCallback((page: number) => {
    const to = Math.max(0, Math.min(last, page));
    headed(to);
    at.value = withSpring(to, SPRING);
  }, [at, headed, last]);
  useBack(true, () => {
    const to = backFrom(here);
    if (to === null) return false;
    go(to);
    return true;
  });
  const pages = useMemo(() => ({ at, under, room, here, back, last, go, headed }), [at, under, room, here, back, last, go, headed]);
  return <Current value={pages}>{children}</Current>;
}

export function PageRow({ pages, dock }: { pages: ReactNode[]; dock: ReactNode }) {
  const { width } = useWindowDimensions();
  const { at, room, here, last, headed } = usePages();
  const start = useSharedValue({ x: 0, y: 0 });
  const from = useSharedValue(0);
  const base = useSharedValue(0);
  const [seen, setSeen] = useState({ low: HOME, high: HOME });
  useAnimatedReaction(() => Math.floor(at.value + 0.001) * 10 + Math.ceil(at.value - 0.001), (now, was) => {
    if (now !== was) scheduleOnRN(setSeen, { low: Math.floor(now / 10), high: now % 10 });
  });

  const pan = usePanGesture({
    testID: "pages",
    manualActivation: true,
    maxPointers: 1,
    onTouchesDown: (e) => {
      const touch = e.allTouches[0];
      taken.value = false;
      start.value = { x: touch.absoluteX, y: touch.absoluteY };
    },
    onTouchesMove: (e) => {
      const touch = e.allTouches[0];
      const dx = touch.absoluteX - start.value.x;
      const dy = touch.absoluteY - start.value.y;
      if (Math.hypot(dx, dy) < SLOP) return;
      const held = taken.value || (dx > 0 ? room.value.back : room.value.on);
      if (isFlat(dx, dy) && !held) GestureStateManager.activate(e.handlerTag);
      else GestureStateManager.fail(e.handlerTag);
    },
    onActivate: (e) => {
      cancelAnimation(at);
      from.value = at.value;
      base.value = e.translationX;
    },
    onUpdate: (e) => {
      at.value = dragged(from.value, (base.value - e.translationX) / width, last);
    },
    onDeactivate: (e) => {
      const speed = e.canceled ? 0 : e.velocityX;
      const to = restsOn(from.value, at.value, speed, last);
      at.value = withSpring(to, { ...SPRING, velocity: -speed / width });
      scheduleOnRN(headed, to);
    },
    onFinalize: () => {
      room.value = NO_ROOM;
    },
  });

  const page = (i: number) => (
    <Shown key={i} value={i >= Math.min(seen.low, here) && i <= Math.max(seen.high, here)}>
      <Page i={i} width={width} here={i === here}>{pages[i]}</Page>
    </Shown>
  );
  return (
    <GestureDetector gesture={pan} touchAction="pan-y">
      <View style={styles.row} collapsable={false}>
        {page(0)}
        {page(1)}
        <Dock width={width} here={here <= HOME}>{dock}</Dock>
        {page(2)}
        {page(3)}
      </View>
    </GestureDetector>
  );
}

/** A page under another moves a quarter as far and dims. */
const PARALLAX = 0.26;
const SHADE = 0.42;

function Page({ i, width, here, children }: { i: number; width: number; here: boolean; children: ReactNode }) {
  const c = useColors();
  const { at, under, back } = usePages();
  const slide = useAnimatedStyle(() => {
    const d = i - at.value;
    const deep = i === HOME ? under.value : 0;
    if (d >= 1 || d <= -1 || deep >= 1) return { opacity: 0, transform: [{ translateX: width * 2 }] };
    return { opacity: 1, transform: [{ translateX: (d > 0 ? d : d * PARALLAX) * width - deep * PARALLAX * width }] };
  });
  const shade = useAnimatedStyle(() => ({ opacity: Math.min(SHADE, Math.max(0, at.value - i, i === HOME ? under.value : 0) * SHADE) }));
  return (
    <Animated.View style={[styles.page, { backgroundColor: i <= HOME ? c.bar : c.bg }, slide]} {...hiddenUnless(here)}>
      {i > 0 ? <Edge /> : null}
      <Between><Front here={here} again={back}>{children}</Front></Between>
      <Animated.View style={[styles.shade, shade]} />
    </Animated.View>
  );
}

function Dock({ width, here, children }: { width: number; here: boolean; children: ReactNode }) {
  const { at, under } = usePages();
  const slide = useAnimatedStyle(() => {
    const gone = Math.max(0, at.value - 1, under.value);
    if (gone >= 1) return { opacity: 0, transform: [{ translateX: width * 2 }] };
    return { opacity: 1 - gone * 0.9, transform: [{ translateX: -gone * PARALLAX * width }] };
  });
  return <Animated.View style={[styles.dock, slide]} pointerEvents="box-none" {...hiddenUnless(here)}><Between low>{children}</Between></Animated.View>;
}

/** What a page holds keeps clear of the camera and the round corners of a phone that lies on its side. Its ground does not. `low`: as high as what it holds. */
export function Between({ low = false, children }: { low?: boolean; children: ReactNode }) {
  const { left, right } = useSafeAreaInsets();
  return <View pointerEvents="box-none" style={[low ? null : styles.between, { marginLeft: left, marginRight: right }]}>{children}</View>;
}

/** The hairline and the shadow a page throws on the one it lies over. A gradient: it costs nothing to move. */
export function Edge() {
  const { c, dark } = useLook();
  return (
    <>
      <View pointerEvents="none" style={[styles.shadow, { backgroundImage: `linear-gradient(90deg, rgba(0,0,0,0), rgba(0,0,0,${dark ? 0.3 : 0.1}))` }]} />
      <View pointerEvents="none" style={[styles.hair, { backgroundColor: c.hair }]} />
    </>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, overflow: "hidden" },
  between: { flex: 1 },
  page: { ...StyleSheet.absoluteFill },
  dock: { position: "absolute", left: 0, right: 0, bottom: 0 },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: "#000", pointerEvents: "none" },
  shadow: { position: "absolute", top: 0, bottom: 0, left: -40, width: 40 },
  hair: { position: "absolute", top: 0, bottom: 0, left: -1, width: 1 },
});
