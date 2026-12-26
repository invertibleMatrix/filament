import { useEffect } from "react";
import { StyleSheet } from "react-native";
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { useColors } from "../look/Look";
import { SPRING } from "../move/settle";

/** On or off, as it looks. The row it stands in is what is pressed, and says which of the two it is. */
export function Toggle({ on }: { on: boolean }) {
  const c = useColors();
  const at = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    at.value = withSpring(on ? 1 : 0, SPRING);
  }, [at, on]);
  const track = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(at.value, [0, 1], [c.ctl2, "#30c552"]) }));
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: at.value * 20 }] }));
  return (
    <Animated.View style={[styles.track, track]} pointerEvents="none">
      <Animated.View style={[styles.knob, knob]} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  track: { width: 50, height: 30, borderRadius: 15, padding: 3 },
  knob: { width: 24, height: 24, borderRadius: 12, backgroundColor: "#fff", boxShadow: "0 2px 5px rgba(0,0,0,0.3)" },
});
