// What stands at the foot of a page and rides the keyboard: it goes where the keyboard goes in the same frame, by a
// transform alone. Nothing is laid out again on the way, so a long chat over it costs the ride nothing.
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { useAnimatedStyle, useDerivedValue, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "../look/Look";
import { soft } from "../look/colors";
import { lifted } from "./settle";

/** Between the composer and a keyboard. */
const GAP = 8;

/**
 * Where the keyboard has it: `up`, in points, and `part`, from 0 with no keyboard to 1. `foot` is how much stands under
 * it at rest; `under` is how much of the keyboard's height that saves it.
 */
export function useRide(foot: number) {
  const { bottom } = useSafeAreaInsets();
  const { height, progress } = useReanimatedKeyboardAnimation();
  const rest = foot + bottom;
  const up = useDerivedValue(() => lifted(-height.value, progress.value, rest, GAP));
  return { up, part: progress, under: rest - GAP };
}

/** `foot` stands under it at rest and is left behind for the keyboard to cover. `onHigh`: how much of the page it takes. */
export function Riding({ up, part, foot, children, onHigh }: { up: SharedValue<number>; part: SharedValue<number>; foot: ReactNode; children: ReactNode; onHigh: (points: number) => void }) {
  const c = useColors();
  const { bottom } = useSafeAreaInsets();
  const ride = useAnimatedStyle(() => ({ transform: [{ translateY: -up.value }] }));
  const aside = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, part.value * 1.6) }));
  return (
    <Animated.View testID="riding" pointerEvents="box-none" onLayout={(e) => onHigh(e.nativeEvent.layout.height)} style={[styles.ride, ride]}>
      <View pointerEvents="none" style={[styles.back, { backgroundImage: `linear-gradient(180deg, ${soft(c.bg, 0)}, ${c.bg} 26px)` }]} />
      {children}
      <Animated.View testID="riding-foot" style={[{ paddingBottom: bottom }, aside]}>{foot}</Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  ride: { position: "absolute", left: 0, right: 0, bottom: 0 },
  // Longer than it is high: while it rides, no gap opens between it and a keyboard with round corners.
  back: { position: "absolute", left: 0, right: 0, top: -22, bottom: -120 },
});
