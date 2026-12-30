// What a whole is made of: a bar of its parts, and each by its name under it.
import { StyleSheet, View } from "react-native";
import { tiles, type Tone } from "../look/colors";
import { useColors } from "../look/Look";
import { digits, Words } from "../look/Words";

/** `far`: how much of the bar it takes. `tone`: "" for what has no name of its own. */
export type Share = { label: string; words: string; share: string; far: number; tone: Tone | "" };

/** `mark`: a place on it that is marked. `color`: what fills it, where there is one part. */
export function Bar({ parts, mark }: { parts: readonly (Pick<Share, "label" | "far" | "tone"> & { color?: string })[]; mark?: number | null }) {
  const c = useColors();
  return (
    <View style={styles.bar} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <View style={[styles.rail, { backgroundColor: c.ctl2 }]}>
        {parts.map(({ label, far, tone, color }, i) => (
          <View key={label} style={{ width: `${far * 100}%`, backgroundColor: color ?? (tone ? tiles[tone] : c.l3), ...(i < parts.length - 1 ? { borderRightWidth: 1.5, borderRightColor: c.sheet } : {}) }} />
        ))}
      </View>
      {mark ? <View style={[styles.mark, { left: `${mark * 100}%`, backgroundColor: c.l1 }]} /> : null}
    </View>
  );
}

export function Legend({ parts, unit = "" }: { parts: readonly Omit<Share, "far">[]; /** Of what they are, for who does not see the bar. */ unit?: string }) {
  const c = useColors();
  return (
    <View style={styles.legend}>
      {parts.map(({ label, words, share, tone }) => (
        <View key={label} accessible accessibilityLabel={`${label}: ${[words, unit].filter(Boolean).join(" ")}, ${share}`} style={styles.part}>
          <View style={[styles.dot, tone ? { backgroundColor: tiles[tone] } : { borderWidth: 1.6, borderColor: c.l3 }]} />
          <Words size={14} numberOfLines={1} style={styles.fill}>{label}</Words>
          <Words size={14} weight={500} style={digits}>{words}</Words>
          <Words size={13} tone="l3" style={[digits, styles.share]}>{share}</Words>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  bar: { height: 18, justifyContent: "center", marginHorizontal: 6 },
  rail: { height: 12, borderRadius: 6, overflow: "hidden", flexDirection: "row" },
  mark: { position: "absolute", top: 0, width: 2, height: 18, borderRadius: 1, marginLeft: -1 },
  legend: { marginTop: 8, paddingHorizontal: 6 },
  part: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 28 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  share: { width: 40, textAlign: "right" },
});
