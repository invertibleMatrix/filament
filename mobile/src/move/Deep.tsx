// Pages that lie over all the others: a machine's settings, the whole of one agent's card. Each slides in from the
// right over the one before it, and goes with Back or a swipe.
import { createContext, use, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { Keyboard, StyleSheet, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { cancelAnimation, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { soft } from "../look/colors";
import { useColors } from "../look/Look";
import { useBack } from "./back";
import { hiddenUnless, Under } from "./covered";
import { Between, Edge, usePages } from "./Pages";
import { Front } from "./reader";
import { deepGoes, SLOP, SPRING } from "./settle";

/** How much of a page's side a swipe back begins on, where the rest of it is its own. */
export const EDGE = 22;
type Layer = { id: number; page: ReactNode; edge: boolean };
type Deep = { /** `edge`: what is on it takes every finger but one that comes in from the side. */ open: (page: ReactNode, edge?: boolean) => void; close: () => void; /** All of them go. */ clear: () => void };
const Current = createContext<Deep | null>(null);

export function useDeep() {
  const deep = use(Current);
  if (!deep) throw new Error("No place for a deeper page around this");
  return deep;
}

export function DeepPages({ children }: { children: ReactNode }) {
  const { under } = usePages();
  // One number for the whole pile: at 1.5 the second page is half in.
  const depth = useSharedValue(0);
  const [layers, setLayers] = useState<Layer[]>([]);
  // Those that stay: a page on its way out is still drawn, and no longer counts.
  const [staying, setStaying] = useState(0);
  const next = useRef(0);
  useAnimatedReaction(() => Math.min(1, depth.value), (now) => {
    under.value = now;
  });

  const cut = useCallback((left: number) => setLayers((was) => was.slice(0, left)), []);
  const rest = useCallback((left: number, speed = 0) => {
    setStaying(left);
    depth.value = withSpring(left, { ...SPRING, velocity: speed }, (done) => {
      if (done) scheduleOnRN(cut, left);
    });
  }, [cut, depth]);
  const open = useCallback((page: ReactNode, edge = false) => {
    // What is typed from here on is no longer for the page below.
    Keyboard.dismiss();
    const id = ++next.current;
    setLayers((was) => [...was.slice(0, staying), { id, page, edge }]);
    rest(staying + 1);
  }, [rest, staying]);
  const close = useCallback(() => {
    if (staying) rest(staying - 1);
  }, [rest, staying]);
  const clear = useCallback(() => {
    if (staying) rest(0);
  }, [rest, staying]);
  useBack(staying > 0, () => {
    close();
    return true;
  });

  const deep = useMemo(() => ({ open, close, clear }), [open, close, clear]);
  return (
    <Current value={deep}>
      <Under covered={staying > 0}>{children}</Under>
      {layers.map(({ id, page, edge }, i) => (
        <Over key={id} i={i} edge={edge} depth={depth} here={i === staying - 1} onRest={rest}>{page}</Over>
      ))}
    </Current>
  );
}

/** From this height on the phone's own edge at the foot is Android's bar of three buttons: what scrolls fades out before it. */
const BUTTONS = 40;

function Over({ i, edge, depth, here, onRest, children }: {
  i: number; edge: boolean; depth: SharedValue<number>; here: boolean; onRest: (left: number, speed: number) => void; children: ReactNode;
}) {
  const c = useColors();
  const { width } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const base = useSharedValue(0);
  const slide = useAnimatedStyle(() => {
    const over = depth.value - i;
    return { transform: [{ translateX: over >= 1 ? (1 - over) * 0.26 * width : (1 - Math.max(0, over)) * width }] };
  });
  const pan = usePanGesture({
    testID: `deep-${i}`,
    enabled: here,
    hitSlop: edge ? { left: 0, width: EDGE } : undefined,
    activeOffsetX: [-1000, SLOP],
    failOffsetY: [-SLOP * 1.5, SLOP * 1.5],
    onActivate: (e) => {
      cancelAnimation(depth);
      base.value = e.translationX;
    },
    onUpdate: (e) => {
      depth.value = i + 1 - Math.max(0, Math.min(1, (e.translationX - base.value) / width));
    },
    onDeactivate: (e) => {
      const goes = !e.canceled && deepGoes(depth.value - i, e.velocityX);
      scheduleOnRN(onRest, goes ? i : i + 1, -e.velocityX / width);
    },
  });
  return (
    <GestureDetector gesture={pan} touchAction="pan-y">
      <Animated.View style={[styles.over, { backgroundColor: c.bar }, slide]} {...hiddenUnless(here)}>
        <Edge />
        <Between><Front here={here} again>{children}</Front></Between>
        {bottom >= BUTTONS ? <View testID="foot" pointerEvents="none" style={[styles.foot, { height: bottom + 14, backgroundImage: `linear-gradient(0deg, ${c.bar} 62%, ${soft(c.bar, 0)})` }]} /> : null}
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  over: { ...StyleSheet.absoluteFill },
  foot: { position: "absolute", left: 0, right: 0, bottom: 0 },
});
