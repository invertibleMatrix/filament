// The phone's motor, where the design taps it: a menu opens under the finger, a command is allowed, something is let go.
import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

/** Whether the person wants to feel it. */
let felt = true;
export const feelsLike = (on: boolean) => { felt = on; };
const quietly = (tap: () => Promise<void>) => { if (felt) void tap().catch(() => {}); }; // a phone with its motor switched off refuses

/** A held press took hold. */
export const heldTap = () =>
  quietly(() => (Platform.OS === "android"
    ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Long_Press)
    : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)));
/** Something was decided: allowed, sent, answered. */
export const doneTap = () =>
  quietly(() => (Platform.OS === "android"
    ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm)
    : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)));
/** One of several was chosen. */
export const pickTap = () =>
  quietly(() => (Platform.OS === "android"
    ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Segment_Tick)
    : Haptics.selectionAsync()));
