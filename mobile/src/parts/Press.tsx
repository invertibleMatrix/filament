// What a finger can press. The answer to a touch is native: it is there in the frame of the touch, whatever JavaScript
// is busy with, and goes when the finger starts to scroll.
import type { ReactNode, Ref } from "react";
import { Platform, View, type AccessibilityState, type StyleProp, type ViewStyle } from "react-native";
import { Touchable } from "react-native-gesture-handler";
import { useColors } from "../look/Look";
import { HOLD } from "../move/settle";
import { useStop } from "../move/reader";
import { taken } from "../move/taken";
import { heldTap } from "./feel";

export type PressProps = {
  /** Without it, and with nothing held, this is what it holds and no button: with a `label` it is read as one. */
  onPress?: () => void;
  /** Held: opens what the desktop opens with a right click. */
  onHold?: () => void;
  /** What holding it does, where that is no menu. */
  holds?: string;
  /** What it does, for one who does not see it. Left out where its own words say it. */
  label?: string;
  /** It bears the name of the page it is on, where a screen reader begins. */
  names?: boolean;
  role?: "button" | "switch" | "tab";
  state?: AccessibilityState;
  disabled?: boolean;
  /** A button gives way a little; a row only lights up. */
  sinks?: boolean;
  /** The light under the finger, where it is not the usual one. */
  lit?: string;
  slop?: number;
  style?: StyleProp<ViewStyle>;
  ref?: Ref<View>;
  testID?: string;
  children?: ReactNode;
};

/** iOS says of what can be unfolded that it is open, and nothing where it is not. */
const SAYS_FOLDED = Platform.OS === "ios";
const QUICK = { in: 40, out: 280 };

export function Press({ onPress, onHold, holds = "Show menu", label, names = false, role = "button", state, disabled, sinks, lit, slop, style, ref, testID, children }: PressProps) {
  const c = useColors();
  const stop = useStop(names, ref);
  const hold = onHold && (() => {
    stop.press();
    taken.value = true;
    heldTap();
    onHold();
  });
  if (!onPress && !onHold && !disabled) return <View ref={ref as never} testID={testID} accessible={!!label} accessibilityLabel={label} style={style}>{children}</View>;
  return (
    <Touchable
      ref={stop.ref as never}
      testID={testID}
      accessible
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={disabled ? { ...state, disabled } : state}
      accessibilityHint={SAYS_FOLDED && state?.expanded === false ? "Folded" : undefined}
      accessibilityActions={onHold ? [{ name: "longpress", label: holds }] : undefined}
      onAccessibilityAction={onHold ? (e) => { if (e.nativeEvent.actionName === "longpress") { stop.press(); onHold(); } } : undefined}
      disabled={disabled}
      onPress={onPress && (() => { stop.press(); onPress(); })}
      onLongPress={hold}
      delayLongPress={HOLD}
      underlayColor={lit ?? c.press}
      activeUnderlayOpacity={1}
      activeScale={sinks ? 0.945 : 1}
      animationDuration={QUICK}
      touchSoundDisabled
      hitSlop={slop}
      style={style}
    >
      {children}
    </Touchable>
  );
}
