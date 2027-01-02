// Whose model a chat runs on, as the left bar wears it: the maker's own mark, an arc turning round it while it works,
// one badge at its corner. Which maker, and every mark's drawing, are the desktop's (lib/makers.js).
import { memo } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { Easing, cancelAnimation, makeMutable, useAnimatedStyle, withRepeat, withTiming } from "react-native-reanimated";
import Svg, { Circle, Path } from "react-native-svg";
import { makerOf, type Maker, type RanOn } from "../../../src/ui/harness/lib/makers.js";
import { tiles, type Tone } from "./colors";
import { useColors } from "./Look";
import { Icon } from "./Icon";
import type { IconName } from "./shapes";
import { Words } from "./Words";

export type Badge = "needs" | "err" | "unread";
export { makerOf, type Maker, type RanOn };

function Glyph({ maker, size, color }: { maker: Maker; size: number; color: string }) {
  if (!maker.paths) return <Words size={size * 0.72} weight={700} color={color} maxFontSizeMultiplier={1}>{maker.letter}</Words>;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      {maker.paths.map((d, i) => <Path key={i} d={d} fillRule="evenodd" clipRule="evenodd" />)}
    </Svg>
  );
}

// Every arc in the app turns by one clock, which stands still while none is drawn.
const clock = makeMutable(0);
let turning = 0;
const TURN = 1100;
const start = () => {
  if (turning++ > 0) return;
  clock.value = 0;
  clock.value = withRepeat(withTiming(1, { duration: TURN, easing: Easing.linear }), -1, false);
};
const stop = () => {
  if (--turning === 0) cancelAnimation(clock);
};
const holdClock = () => {
  start();
  return stop;
};

/** An arc that turns: something is at work. `label`: what, where no words beside it say so. */
export function Arc({ size, width = 1.7, color, label }: { size: number; width?: number; color: string; label?: string }) {
  const turn = useAnimatedStyle(() => ({ transform: [{ rotate: `${clock.value * 360}deg` }] }));
  const r = (size - width) / 2;
  const round = 2 * Math.PI * r;
  return (
    <Animated.View ref={holdClock} accessible={!!label} accessibilityLabel={label} style={[{ width: size, height: size }, turn]}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeOpacity={0.22} strokeWidth={width} />
        <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeDasharray={[round * 0.5, round]} />
      </Svg>
    </Animated.View>
  );
}

/** `over`: the color behind the mark, which the badge is cut out of. */
export const Mark = memo(function Mark({ maker, size = 20, running, badge, color, over }: {
  maker: Maker; size?: number; running?: boolean; badge?: Badge; color?: string; over?: string;
}) {
  const c = useColors();
  const tint = color ?? c.l2;
  const ring = size + 4;
  const dot = size * 0.425;
  return (
    <View style={[styles.mark, { width: size, height: size }]}>
      {running ? <View style={[styles.ring, { left: -2, top: -2 }]}><Arc size={ring} color={tint} /></View> : null}
      <Glyph maker={maker} size={running ? size * 0.6 : size * 0.85} color={tint} />
      {badge ? (
        <View style={[styles.badge, {
          top: -4, right: -5, width: dot + 4, height: dot + 4, borderRadius: dot, borderColor: over ?? c.bg,
          backgroundColor: badge === "needs" ? c.fill : badge === "err" ? c.red : c.unread,
        }]} />
      ) : null}
    </View>
  );
});

/** A square of one hue with white on it: a maker, or an icon. It is another's whole: an iPhone leaves a mark undrawn that comes as the hue under it changes. */
export const Tile = memo(function Tile({ maker, icon, tone = "gray", size = 26 }: { maker?: Maker; icon?: IconName; tone?: Tone; size?: number }) {
  return (
    <View key={maker?.key} style={[styles.mark, {
      width: size, height: size, borderRadius: size * 0.265, backgroundColor: maker?.hue ?? tiles[tone],
      backgroundImage: "linear-gradient(180deg, rgba(255,255,255,0.2), rgba(255,255,255,0) 58%, rgba(0,0,0,0.12))",
      boxShadow: "inset 0 1px 0 rgba(255,255,255,0.26), 0 1px 2px rgba(0,0,0,0.28)",
    }]}>
      {maker ? <Glyph maker={maker} size={size * 0.6} color="#fff" /> : icon ? <Icon name={icon} size={size * 0.6} color="#fff" stroke={2.2} /> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  mark: { alignItems: "center", justifyContent: "center", flexShrink: 0 },
  ring: { position: "absolute" },
  badge: { position: "absolute", borderWidth: 2 },
});
