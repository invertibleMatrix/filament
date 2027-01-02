// What rises from the foot of the screen: a picker, a list to search, a few choices. It is dragged by any part of it.
// Its list scrolls until it stands at its top, and the same pull then takes the sheet along.
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Keyboard, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from "react-native";
import { GestureDetector, useNativeGesture, usePanGesture, type PanGesture } from "react-native-gesture-handler";
import { useKeyboardState, useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { cancelAnimation, scrollTo, useAnimatedRef, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { useBack } from "../move/back";
import { Under } from "../move/covered";
import { Front } from "../move/reader";
import { holdsSheet, sheetGoes, SLOP, SPRING } from "../move/settle";
import { Press } from "./Press";

/** `close("seen")`: once it could be seen what was chosen. */
type Sheets = { open: (sheet: ReactNode) => void; close: (when?: "seen") => void };
const SEEN = 180;
const Current = createContext<Sheets | null>(null);
/** What a sheet's scrollers share with it. */
type Inside = {
  pan: PanGesture; from: SharedValue<number | null>; tall: boolean;
  /** Which of them the finger is on, 0 for none, and how far down that one is. */
  on: SharedValue<number>; scrolled: SharedValue<number>;
};
const Within = createContext<Inside | null>(null);
type Holder = { going: boolean; onClose: (speed: number) => void; onGone: () => void; close: number };
const Held = createContext<Holder | null>(null);

export function useSheet() {
  const sheets = use(Current);
  if (!sheets) throw new Error("No place for a sheet around this");
  return sheets;
}

/** One sheet at a time: one that opens takes the place of the one before. */
export function SheetProvider({ children }: { children: ReactNode }) {
  const [sheet, setSheet] = useState<{ id: number; node: ReactNode } | null>(null);
  const [going, setGoing] = useState<number | null>(null);
  const next = useRef(0);
  const open = useCallback((node: ReactNode) => {
    Keyboard.dismiss();
    setSheet({ id: ++next.current, node });
    setGoing(null);
  }, []);
  const leave = useCallback((speed = 0) => {
    Keyboard.dismiss();
    setGoing((now) => now ?? speed);
  }, []);
  const id = sheet?.id;
  const later = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(later.current), [id]);
  const isOpen = !!sheet && going === null;
  useBack(isOpen, () => {
    leave();
    return true;
  });
  const sheets = useMemo<Sheets>(() => ({
    open,
    close: (when) => {
      clearTimeout(later.current);
      if (when) later.current = setTimeout(leave, SEEN);
      else leave();
    },
  }), [open, leave]);
  const holder = useMemo(() => ({
    going: going !== null, close: going ?? 0, onClose: leave,
    onGone: () => setSheet((now) => (now?.id === id ? null : now)),
  }), [going, id, leave]);
  return (
    <Current value={sheets}>
      <Under covered={isOpen}>{children}</Under>
      {sheet ? <Held key={sheet.id} value={holder}>{sheet.node}</Held> : null}
    </Current>
  );
}

const SIDE = 8;
/** What stays free over the highest sheet, under the phone's own edge. */
const OVER = 26;

/**
 * A sheet as it is drawn, for `useSheet().open`. `tall`: as high as the screen lets it, whatever is in it; the keyboard
 * then covers its foot. A short one is as high as what it holds, and goes up with the keyboard.
 */
export function Sheet({ title, sub, lead, end, tall = false, children }: {
  title?: string; sub?: string; lead?: ReactNode; end?: ReactNode; tall?: boolean; children: ReactNode;
}) {
  const c = useColors();
  const { going, close, onClose, onGone } = use(Held)!;
  const { width, height: screen } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const { height: keyboard } = useReanimatedKeyboardAnimation();
  const foot = Math.max(SIDE, inset.bottom ? inset.bottom - 6 : SIDE);
  const at = useSharedValue(0);
  const high = useSharedValue(0);
  const from = useSharedValue<number | null>(null);
  const before = useSharedValue(0);
  const on = useSharedValue(0);
  const scrolled = useSharedValue(0);

  const laid = (h: number) => {
    const first = high.value === 0;
    high.value = h + foot + SIDE;
    if (first && !going) at.value = withSpring(1, SPRING);
  };
  useEffect(() => {
    if (!going) return;
    at.value = withSpring(0, { ...SPRING, velocity: -close / Math.max(1, high.value), overshootClamping: true }, () => scheduleOnRN(onGone));
  }, [going, close, at, high, onGone]);

  const pan = usePanGesture({
    testID: "sheet",
    enabled: !going,
    activeOffsetY: [-SLOP, SLOP],
    failOffsetX: [-SLOP * 3, SLOP * 3],
    onActivate: (e) => {
      cancelAnimation(at);
      before.value = e.translationY;
      from.value = null;
    },
    onUpdate: (e) => {
      from.value = holdsSheet(from.value, e.translationY, before.value, scrolled.value);
      before.value = e.translationY;
      at.value = from.value === null ? 1 : 1 - (e.translationY - from.value) / Math.max(1, high.value);
    },
    onDeactivate: (e) => {
      const held = from.value !== null;
      if (held && !e.canceled && sheetGoes(at.value, e.velocityY)) scheduleOnRN(onClose, e.velocityY);
      else at.value = withSpring(1, { ...SPRING, velocity: held ? -e.velocityY / Math.max(1, high.value) : 0 });
    },
    onFinalize: () => {
      from.value = null;
      on.value = 0;
      scrolled.value = 0;
    },
  });
  const slide = useAnimatedStyle(() => ({
    opacity: high.value ? 1 : 0,
    transform: [{ translateY: (1 - at.value) * high.value - (tall ? 0 : Math.max(0, -keyboard.value - foot + SIDE)) }],
  }));
  const shade = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, at.value)) }));
  const inside = useMemo(() => ({ pan, from, tall, on, scrolled }), [pan, from, tall, on, scrolled]);
  const most = screen - inset.top - OVER - foot;

  return (
    // The drag is of all the screen: Android hands no touch to what moved out of the view a gesture is of, as the sheet does
    // over the keyboard, and none of those in it to what lies behind, as the shade would.
    <GestureDetector gesture={pan} touchAction="none">
      <View style={StyleSheet.absoluteFill} pointerEvents={going ? "none" : "auto"} collapsable={false} accessibilityViewIsModal onAccessibilityEscape={() => onClose(0)}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }, shade]}>
          <Press label={title ? `Close ${title}` : "Close"} lit="transparent" onPress={() => onClose(0)} style={StyleSheet.absoluteFill} />
        </Animated.View>
        <Animated.View
          testID="sheet"
          onLayout={(e) => laid(e.nativeEvent.layout.height)}
          style={[styles.sheet, {
            width: Math.min(width - SIDE * 2, 560), bottom: foot, maxHeight: most, backgroundColor: c.sheet, borderColor: c.hair2,
            boxShadow: `inset 0 1px 0 ${c.edge}, ${c.lift}`,
          }, tall ? { height: most } : null, slide]}
        >
          <View style={styles.grab}><View style={[styles.bar, { backgroundColor: c.l3 }]} /></View>
          <Front here={!going} name={title}>
            {title ? (
              <View style={styles.head}>
                {lead}
                <View style={styles.fill}>
                  <Words accessibilityRole="header" size={19} weight={600}>{title}</Words>
                  {sub ? <Words size={13.5} tone="l2">{sub}</Words> : null}
                </View>
                {end}
              </View>
            ) : null}
            <Within value={inside}>{children}</Within>
          </Front>
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

let scrollers = 0;
/** What scrolls in a sheet. There may be two, side by side. `onNear`: its end is a screen away, once for each height it has. `to`: how far down it begins. */
export function SheetScroll({ children, pad = true, style, inside, onNear, to = 0 }: { children: ReactNode; pad?: boolean; style?: StyleProp<ViewStyle>; inside?: StyleProp<ViewStyle>; onNear?: () => void; to?: number }) {
  const { pan, from, tall, on, scrolled } = use(Within)!;
  const [id] = useState(() => ++scrollers);
  const ref = useAnimatedRef<Animated.ScrollView>();
  const y = useSharedValue(0);
  const told = useSharedValue(0);
  useEffect(() => { if (to) ref.current?.scrollTo({ y: to, animated: false }); }, [ref, to]);
  // Under a tall sheet's list the keyboard needs as much room again, once it is up.
  const keyboard = useKeyboardState((now) => (now.isVisible ? now.height : 0));
  const native = useNativeGesture({
    testID: "sheet-list",
    simultaneousWith: pan,
    disallowInterruption: true,
    shouldCancelWhenOutside: false,
    delaysChildPressedState: false,
    onBegin: () => {
      on.value = id;
      scrolled.value = y.value;
    },
  });
  const onScroll = useAnimatedScrollHandler((e) => {
    // While the sheet is what moves, its list stays at its top.
    if (from.value !== null && e.contentOffset.y > 0) return scrollTo(ref, 0, 0, false);
    y.value = e.contentOffset.y;
    if (on.value === id) scrolled.value = e.contentOffset.y;
    if (!onNear || told.value === e.contentSize.height || e.contentOffset.y + e.layoutMeasurement.height * 2 < e.contentSize.height) return;
    told.value = e.contentSize.height;
    scheduleOnRN(onNear);
  });
  return (
    <GestureDetector gesture={native}>
      <Animated.ScrollView
        testID="sheet-scroll"
        ref={ref}
        onScroll={onScroll}
        scrollEventThrottle={1}
        bounces={false}
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={[styles.scroll, style]}
        contentContainerStyle={[pad ? styles.body : null, inside, tall && keyboard ? { paddingBottom: keyboard + 18 } : null]}
      >
        {children}
      </Animated.ScrollView>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  sheet: { position: "absolute", alignSelf: "center", borderRadius: 32, borderWidth: 1, overflow: "hidden" },
  grab: { height: 22, alignItems: "center", justifyContent: "center" },
  bar: { width: 38, height: 5, borderRadius: 3, opacity: 0.7 },
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 2, paddingHorizontal: 18, paddingBottom: 12 },
  fill: { flex: 1, minWidth: 0 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { paddingTop: 2, paddingHorizontal: 14, paddingBottom: 18 },
});
