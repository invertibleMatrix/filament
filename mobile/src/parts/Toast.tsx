// A line over the dock that says what was just done, for a moment, with its Undo where there is one.
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { say as aloud, useReader } from "../move/reader";
import { SPRING } from "../move/settle";
import { Press } from "./Press";

/** `back`: what takes it back is called, where that is not Undo. */
type Say = (words: string, undo?: () => void, back?: string) => void;
const Current = createContext<Say | null>(null);
const STAYS = 2600;
const STAYS_WITH_UNDO = 5000;
/** How long a word takes to read, for one that says more. */
const A_LETTER = 55;

export function useToast() {
  const say = use(Current);
  if (!say) throw new Error("No place for a toast around this");
  return say;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const c = useColors();
  const { bottom } = useSafeAreaInsets();
  const [said, setSaid] = useState<{ words: string; undo?: () => void; back: string } | null>(null);
  const [here, setHere] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const at = useSharedValue(0);
  const reads = useReader();
  const move = useCallback((on: boolean) => {
    setHere(on);
    at.value = on ? withSpring(1, SPRING) : withTiming(0, { duration: 180 });
  }, [at]);
  const say = useCallback<Say>((words, undo, back = "Undo") => {
    clearTimeout(timer.current);
    setSaid({ words, undo, back });
    move(true);
    aloud(undo ? `${words}. ${back} is at the end of the screen` : words);
    // Who has to find it first is given the time.
    if (!undo || !reads) timer.current = setTimeout(() => move(false), Math.max(undo ? STAYS_WITH_UNDO : STAYS, words.length * A_LETTER));
  }, [move, reads]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const rise = useAnimatedStyle(() => ({ opacity: Math.min(1, at.value), transform: [{ translateY: (1 - at.value) * 30 }, { scale: 0.9 + at.value * 0.1 }] }));
  return (
    <Current value={say}>
      {children}
      {said ? (
        <View pointerEvents="box-none" style={[styles.where, { bottom: Math.max(bottom, 14) + 86 }]}>
          <Animated.View testID="toast" pointerEvents={here ? "auto" : "none"} aria-hidden={!here} style={[styles.toast, { backgroundColor: c.raised, borderColor: c.hair2, boxShadow: c.lift }, rise]}>
            <Words size={14.5} weight={500} numberOfLines={5} style={styles.words}>{said.words}</Words>
            {said.undo ? (
              <Press sinks slop={10} lit="transparent" onPress={() => { said.undo?.(); clearTimeout(timer.current); move(false); }}>
                <Words size={14.5} weight={600} tone="blue">{said.back}</Words>
              </Press>
            ) : null}
          </Animated.View>
        </View>
      ) : null}
    </Current>
  );
}

const styles = StyleSheet.create({
  where: { position: "absolute", left: 16, right: 16, alignItems: "center" },
  toast: { minHeight: 42, maxWidth: "100%", paddingHorizontal: 17, paddingVertical: 10, borderRadius: 21, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  words: { flexShrink: 1 },
});
