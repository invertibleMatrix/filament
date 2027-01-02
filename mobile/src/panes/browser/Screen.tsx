// The page itself under the person's fingers: it scrolls with one, comes closer with two, is pressed with a tap, and
// what is held is dragged. A picture that is larger than its room is moved first, and the page scrolls from there on.
import { useEffect, useState, type ReactNode } from "react";
import { Image, StyleSheet, View } from "react-native";
import { GestureDetector, useCompetingGestures, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from "react-native-gesture-handler";
import Animated, { cancelAnimation, useAnimatedReaction, useAnimatedStyle, useSharedValue, withDecay, withSequence, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { CastView } from "../../../modules/filament-transport";
import { useColors } from "../../look/Look";
import { EDGE } from "../../move/Deep";
import { HOLD, SLOP } from "../../move/settle";
import { heldTap } from "../../parts/feel";
import { useStore } from "../../store/store";
import type { Browser } from "./browser";
import { held, moved, nearestTo, pinched, pointAt, REST, scaleOf, type Look, type Size } from "./look";

/** A scroll this much more one way than the other goes that way alone. */
const STRAIGHT = 1.7;
/** What is written in stays this far over the keyboard. */
const OVER_KEYS = 56;
const DOT = 34;
const TURNS = [{ name: "down", label: "Scroll down" }, { name: "up", label: "Scroll up" }];

/** `covered`: how much of its foot the keyboard and its keys lie over. `label`: the page in words. `children`: what lies over it. */
export function Screen({ browser, covered, label, onRoom, children }: { browser: Browser; covered: SharedValue<number>; label: string; onRoom: (room: Size) => void; children?: ReactNode }) {
  const c = useColors();
  const cast = useStore(browser.now, ({ cast }) => cast);
  const drawn = useStore(browser.now, ({ drawn }) => drawn);
  const picture = useStore(browser.now, ({ picture }) => picture);
  const [room, setRoom] = useState<Size>({ width: 0, height: 0 });
  const width = drawn?.width ?? 0;
  const height = drawn?.height ?? 0;

  const page = useSharedValue<Size>({ width: 0, height: 0 });
  const whole = useSharedValue<Size>({ width: 0, height: 0 });
  const look = useSharedValue<Look>(REST);
  useEffect(() => {
    page.value = { width, height };
    whole.value = room;
    look.value = held(look.value, { width, height }, room);
  }, [height, look, page, room, whole, width]);
  // Another page is looked at from its top.
  const tab = drawn?.tab;
  useEffect(() => { look.value = REST; }, [look, tab]);
  const free = (): Size => {
    "worklet";
    return { width: whole.value.width, height: Math.max(80, whole.value.height - covered.value) };
  };

  /** Where the page was pressed last: the keyboard does not cover it. */
  const pressed = useSharedValue({ y: 0, from: 0 });
  useAnimatedReaction(() => covered.value, (now, was) => {
    if (was === null || now === was) return;
    const up = Math.max(0, pressed.value.y + OVER_KEYS - free().height);
    look.value = held({ ...look.value, y: now > was ? Math.min(look.value.y, pressed.value.from - up) : look.value.y }, page.value, free());
  });

  const dot = useSharedValue({ x: 0, y: 0 });
  const dotted = useSharedValue(0);
  const tap = (at: { x: number; y: number }) => { if (browser.tap(at)) dotted.value = withSequence(withTiming(1, { duration: 60 }), withTiming(0, { duration: 260 })); };
  const press = (at: { x: number; y: number }) => { if (browser.press(at)) heldTap(); };

  /** By most of what is seen, for one whose finger is a screen reader's. */
  const turns = (way: 1 | -1) => {
    const scale = scaleOf(look.value, page.value, free());
    if (scale > 0) browser.scroll({ x: 0, y: (way * room.height * 0.8) / scale }, nearestTo({ x: room.width / 2, y: room.height / 2 }, look.value, page.value, free()));
  };

  /** The picture by so much, and the page by what is left. */
  const at = useSharedValue({ x: 0, y: 0 });
  const two = useSharedValue(false);
  const goes = (x: number, y: number) => {
    "worklet";
    if (two.value) return;
    const next = moved(look.value, { x, y }, page.value, free());
    look.value = next.look;
    const scale = scaleOf(next.look, page.value, free());
    if (scale > 0 && (next.left.x || next.left.y)) scheduleOnRN(browser.scroll, { x: -next.left.x / scale, y: -next.left.y / scale }, nearestTo(at.value, next.look, page.value, free()));
  };
  // Let go, it runs on by itself.
  const ranX = useSharedValue(0);
  const ranY = useSharedValue(0);
  const runs = useSharedValue(false);
  /** How far it went in the last frame. */
  const fast = useSharedValue(0);
  useAnimatedReaction(() => ({ x: ranX.value, y: ranY.value }), (now, was) => {
    if (!runs.value || !was) return;
    fast.value = Math.abs(now.x - was.x) + Math.abs(now.y - was.y);
    if (fast.value) goes(now.x - was.x, now.y - was.y);
  });
  const rest = () => {
    "worklet";
    cancelAnimation(ranX);
    cancelAnimation(ranY);
    runs.value = false;
  };

  const way = useSharedValue<"x" | "y" | "">("");
  const gone = useSharedValue({ x: 0, y: 0 });
  const scroll = usePanGesture({
    testID: "browser-scroll",
    minDistance: SLOP,
    maxPointers: 1,
    // What comes in from the side goes back.
    hitSlop: { left: -EDGE },
    onActivate: (e) => {
      rest();
      const [x, y] = [Math.abs(e.translationX), Math.abs(e.translationY)];
      way.value = y > x * STRAIGHT ? "y" : x > y * STRAIGHT ? "x" : "";
      gone.value = { x: e.translationX, y: e.translationY };
      at.value = { x: e.x, y: e.y };
    },
    onUpdate: (e) => {
      const [x, y] = [e.translationX - gone.value.x, e.translationY - gone.value.y];
      gone.value = { x: e.translationX, y: e.translationY };
      goes(way.value === "y" ? 0 : x, way.value === "x" ? 0 : y);
    },
    onDeactivate: (e) => {
      if (e.canceled || two.value) return;
      runs.value = true;
      if (way.value !== "y") ranX.value = withDecay({ velocity: e.velocityX });
      if (way.value !== "x") ranY.value = withDecay({ velocity: e.velocityY });
    },
  });
  /** A finger that came down on what still ran stops it, and presses nothing. */
  const stopped = useSharedValue(false);
  const taps = useTapGesture({
    testID: "browser-tap",
    maxDistance: 12,
    onBegin: () => {
      stopped.value = runs.value && fast.value > 1;
      rest();
    },
    onActivate: (e) => {
      if (stopped.value) return;
      const point = pointAt(e, look.value, page.value, free());
      if (!point) return;
      pressed.value = { y: e.y, from: look.value.y };
      dot.value = { x: e.x, y: e.y };
      scheduleOnRN(tap, point);
    },
  });
  const drags = usePanGesture({
    testID: "browser-drag",
    activateAfterLongPress: HOLD,
    maxPointers: 1,
    onActivate: (e) => {
      rest();
      const point = pointAt(e, look.value, page.value, free());
      if (point) scheduleOnRN(press, point);
    },
    onUpdate: (e) => { scheduleOnRN(browser.drag, nearestTo(e, look.value, page.value, free())); },
    onFinalize: () => { scheduleOnRN(browser.release); },
  });
  const was = useSharedValue({ look: REST, x: 0, y: 0 });
  const pinch = usePinchGesture({
    testID: "browser-pinch",
    onActivate: (e) => {
      rest();
      two.value = true;
      was.value = { look: look.value, x: e.focalX, y: e.focalY };
    },
    onUpdate: (e) => { look.value = pinched(was.value.look, was.value.look.near * e.scale, was.value, { x: e.focalX, y: e.focalY }, page.value, free()); },
    onFinalize: () => { two.value = false; },
  });
  const gesture = useSimultaneousGestures(pinch, useCompetingGestures(drags, scroll, taps));

  const lies = useAnimatedStyle(() => ({ transform: [{ translateX: look.value.x }, { translateY: look.value.y }, { scale: look.value.near }] }));
  const spot = useAnimatedStyle(() => ({ opacity: dotted.value * 0.45, transform: [{ translateX: dot.value.x - DOT / 2 }, { translateY: dot.value.y - DOT / 2 }, { scale: 0.7 + dotted.value * 0.3 }] }));
  // Until the page's shape is known it fills its room: Android draws nothing on what has no height.
  const size = { width: room.width, height: width ? (height * room.width) / width : room.height };
  return (
    <View
      testID="browser-room"
      style={[styles.whole, { backgroundColor: c.code }]}
      onLayout={({ nativeEvent: { layout } }) => {
        setRoom({ width: layout.width, height: layout.height });
        onRoom({ width: layout.width, height: layout.height });
      }}
    >
      <GestureDetector gesture={gesture} touchAction="none">
        <View testID="browser-screen" style={StyleSheet.absoluteFill} accessible accessibilityLabel={label} accessibilityRole="image" accessibilityActions={TURNS} onAccessibilityAction={(e) => turns(e.nativeEvent.actionName === "down" ? 1 : -1)}>
          <Animated.View style={[styles.page, size, lies]}>
            {CastView ? (
              <CastView
                testID="browser-cast"
                style={StyleSheet.absoluteFill}
                cast={cast}
                onShown={(e) => browser.shown({ tab: e.nativeEvent.tab, width: e.nativeEvent.width, height: e.nativeEvent.height })}
                onSeen={(e) => browser.seen(e.nativeEvent.seq)}
                onLost={(e) => browser.lost(e.nativeEvent.why)}
              />
            ) : picture ? <Image source={{ uri: picture }} fadeDuration={0} resizeMode="stretch" accessibilityIgnoresInvertColors style={StyleSheet.absoluteFill} /> : null}
          </Animated.View>
          <Animated.View pointerEvents="none" style={[styles.dot, { backgroundColor: c.blue }, spot]} />
        </View>
      </GestureDetector>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1, overflow: "hidden" },
  page: { position: "absolute", left: 0, top: 0, transformOrigin: "left top" },
  dot: { position: "absolute", left: 0, top: 0, width: DOT, height: DOT, borderRadius: DOT / 2 },
});
