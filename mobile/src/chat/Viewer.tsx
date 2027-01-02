// Pictures over everything else, one at a time: a swipe goes to the next, two fingers or two taps look closer, and a pull
// down, Back or the cross leaves.
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Image, Keyboard, StyleSheet, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { Icon } from "../look/Icon";
import { digits, Words } from "../look/Words";
import { useBack } from "../move/back";
import { Under } from "../move/covered";
import { Front, useReader } from "../move/reader";
import { dragged, isFlat, restsOn, SLOP, SPRING } from "../move/settle";
import { Press } from "../parts/Press";
import { GONE, type Behind } from "./behind";
import { useAskedOf } from "./here";
import type { Picture } from "./rows";

type Seen = { behind: Behind; pictures: readonly Picture[]; at: number };
const Current = createContext<{ open: (seen: Seen) => void } | null>(null);

export function useViewer() {
  const viewer = use(Current);
  if (!viewer) throw new Error("No place for pictures around this");
  return viewer;
}

export function ViewerProvider({ children }: { children: ReactNode }) {
  const [seen, setSeen] = useState<(Seen & { id: number }) | null>(null);
  const next = useRef(0);
  const viewer = useMemo(() => ({
    open: (now: Seen) => {
      Keyboard.dismiss();
      setSeen({ ...now, id: ++next.current });
    },
  }), []);
  const gone = useCallback(() => setSeen(null), []);
  return (
    <Current value={viewer}>
      <Under covered={!!seen}>{children}</Under>
      {seen ? <Viewer key={seen.id} {...seen} onGone={gone} /> : null}
    </Current>
  );
}

const CLOSER = 2.6;
const CLOSEST = 6;
/** Pulled down this far, or let go at this speed, it leaves. */
const LEAVES = 110;
const LEAVES_AT = 800;
const FADE = { duration: 170 };

function Viewer({ behind, pictures, at: first, onGone }: Seen & { onGone: () => void }) {
  const { width, height } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const reads = useReader();
  const last = pictures.length - 1;
  const [here, setHere] = useState(first);
  const at = useSharedValue(first);
  const from = useSharedValue(first);
  const near = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  /** Where it stood as the finger came down, and how close as two did. */
  const was = useSharedValue({ x: 0, y: 0 });
  const wasNear = useSharedValue(1);
  /** What the finger does: turn to the next, pull it down, or move about in it. */
  const way = useSharedValue<"turn" | "leave" | "look">("turn");
  const shown = useSharedValue(0);
  useEffect(() => { shown.value = withTiming(1, FADE); }, [shown]);

  const leave = useCallback(() => {
    shown.value = withTiming(0, FADE, () => scheduleOnRN(onGone));
  }, [onGone, shown]);
  useBack(true, () => {
    leave();
    return true;
  });

  const within = (n: number, size: number, scale: number) => {
    "worklet";
    const most = Math.max(0, ((scale - 1) * size) / 2);
    return Math.max(-most, Math.min(most, n));
  };
  const rest = () => {
    "worklet";
    near.value = withSpring(1, SPRING);
    x.value = withSpring(0, SPRING);
    y.value = withSpring(0, SPRING);
  };
  const pan = usePanGesture({
    minDistance: SLOP,
    onActivate: (e) => {
      way.value = near.value > 1.01 ? "look" : isFlat(e.translationX, e.translationY) ? "turn" : "leave";
      from.value = at.value;
      was.value = { x: x.value - e.translationX, y: y.value - e.translationY };
    },
    onUpdate: (e) => {
      if (way.value === "turn") at.value = dragged(from.value, -e.translationX / width, last);
      else if (way.value === "look") {
        x.value = within(was.value.x + e.translationX, width, near.value);
        y.value = within(was.value.y + e.translationY, height, near.value);
      } else {
        y.value = was.value.y + e.translationY;
        shown.value = 1 - Math.min(0.8, Math.abs(y.value) / height);
      }
    },
    onDeactivate: (e) => {
      if (way.value === "turn") {
        const to = restsOn(from.value, at.value, e.canceled ? 0 : e.velocityX, last);
        at.value = withSpring(to, { ...SPRING, velocity: -e.velocityX / width });
        scheduleOnRN(setHere, to);
      } else if (way.value === "leave") {
        if (!e.canceled && (y.value > LEAVES || e.velocityY > LEAVES_AT)) return scheduleOnRN(leave);
        y.value = withSpring(0, SPRING);
        shown.value = withTiming(1, FADE);
      }
    },
  });
  const pinch = usePinchGesture({
    onActivate: () => { wasNear.value = near.value; },
    onUpdate: (e) => {
      near.value = Math.max(0.8, Math.min(CLOSEST, wasNear.value * e.scale));
      x.value = within(x.value, width, near.value);
      y.value = within(y.value, height, near.value);
    },
    onDeactivate: () => { if (near.value <= 1.05) rest(); },
  });
  const twice = useTapGesture({
    numberOfTaps: 2,
    onActivate: (e) => {
      if (near.value > 1.01) return rest();
      near.value = withSpring(CLOSER, SPRING);
      x.value = withSpring(within((width / 2 - e.x) * (CLOSER - 1), width, CLOSER), SPRING);
      y.value = withSpring(within((height / 2 - e.y) * (CLOSER - 1), height, CLOSER), SPRING);
    },
  });
  const gesture = useSimultaneousGestures(pan, pinch, twice);
  const ground = useAnimatedStyle(() => ({ opacity: shown.value }));
  const alt = pictures[here]?.alt;
  const beside = (to: number, label: string, icon: "chevronLeft" | "chevronRight") =>
    to < 0 || to > last ? null : <Press sinks label={label} onPress={() => { rest(); at.value = withSpring(to, SPRING); setHere(to); }} lit="rgba(255,255,255,0.18)" style={styles.close}><Icon name={icon} size={20} color="#fff" /></Press>;
  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal onAccessibilityEscape={leave} testID="viewer">
      <Animated.View style={[StyleSheet.absoluteFill, styles.ground, ground]} />
      <GestureDetector gesture={gesture} touchAction="none">
        <Animated.View style={StyleSheet.absoluteFill}>
          {pictures.map((picture, i) => (Math.abs(i - here) > 1 ? null : (
            <Page key={i} i={i} at={at} width={width} here={i === here} near={near} x={x} y={y} shown={shown}><Whole behind={behind} picture={picture} /></Page>
          )))}
        </Animated.View>
      </GestureDetector>
      <Animated.View pointerEvents="box-none" style={[styles.head, { paddingTop: top + 6 }, ground]}>
        <Front here><Press sinks label="Close" onPress={leave} lit="rgba(255,255,255,0.18)" style={styles.close}><Icon name="x" size={20} color="#fff" /></Press></Front>
        {last ? <Words size={14.5} weight={600} color="#fff" style={digits}>{`${here + 1} of ${pictures.length}`}</Words> : null}
        {/* A swipe turns them, which a screen reader keeps for itself. */}
        {reads && last ? <View style={styles.ways}>{beside(here - 1, "The picture before", "chevronLeft")}{beside(here + 1, "The next picture", "chevronRight")}</View> : <View style={styles.close} />}
      </Animated.View>
      {alt ? <Animated.View pointerEvents="none" style={[styles.foot, { paddingBottom: bottom + 18 }, ground]}><Words size={13.5} line={19} color="rgba(255,255,255,0.78)" numberOfLines={3} style={styles.alt}>{alt}</Words></Animated.View> : null}
    </View>
  );
}

function Page({ i, at, width, here, near, x, y, shown, children }: {
  i: number; at: SharedValue<number>; width: number; here: boolean; near: SharedValue<number>; x: SharedValue<number>; y: SharedValue<number>; shown: SharedValue<number>; children: ReactNode;
}) {
  const slide = useAnimatedStyle(() => ({
    opacity: Math.min(1, shown.value * 1.4),
    transform: [{ translateX: (i - at.value) * width + (here ? x.value : 0) }, { translateY: here ? y.value : 0 }, { scale: here ? near.value : 1 }],
  }));
  return <Animated.View style={[StyleSheet.absoluteFill, slide]} aria-hidden={!here}>{children}</Animated.View>;
}

function Whole({ behind, picture }: { behind: Behind; picture: Picture }) {
  const { said, failed, again } = useAskedOf(behind, behind.picture(picture));
  if (said?.uri) return <Image source={{ uri: said.uri }} alt={picture.alt || "Picture"} accessibilityIgnoresInvertColors resizeMode="contain" style={StyleSheet.absoluteFill} />;
  return (
    <View style={styles.none}>
      <Words color="rgba(255,255,255,0.7)">{said?.why || (failed ? "It could not be read." : "Reading the picture…")}</Words>
      {failed || (said && said.why !== GONE) ? <Press sinks slop={8} onPress={again} lit="rgba(255,255,255,0.18)" style={styles.again}><Words weight={600} color="#fff">Try again</Words></Press> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  ground: { backgroundColor: "#000" },
  head: { position: "absolute", left: 0, right: 0, top: 0, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  ways: { flexDirection: "row" },
  foot: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 22 },
  alt: { textAlign: "center" },
  none: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6 },
  again: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 18 },
});
