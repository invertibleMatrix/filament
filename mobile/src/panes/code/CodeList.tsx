// A file's lines as a list: only those on screen are drawn, however many there are, and all of them go sideways as one.
import { FlashList } from "@shopify/flash-list";
import { memo, useMemo, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { ScrollView } from "react-native-gesture-handler";
import { type Colors, soft } from "../../look/colors";
import { useColors } from "../../look/Look";
import { Words } from "../../look/Words";
import { lineSays } from "../../chat/parts";
import type { Ink } from "./ink";
import type { Row } from "./lines";

const SIZE = 12;
const LINE = 18;
/** How wide a letter of the code font is, of its size. */
const LETTER = 0.6;
/** Larger than this the phone's own text size makes no code. */
const LARGEST = 1.5;
const INKS: Record<Exclude<Ink, "">, keyof Colors> = { key: "pink", text: "green", number: "orange", note: "l3", call: "blue", type: "teal" };

const One = memo(function One({ row, gutter, signs }: { row: Row; gutter: number; signs: boolean }) {
  const c = useColors();
  const { sign, no, pieces } = row;
  const tint = sign === "+" ? c.green : sign === "-" ? c.red : "";
  const plain = sign === "@" ? "l3" : "l1";
  return (
    <View accessible accessibilityLabel={lineSays(signs ? sign : "", pieces.map(({ text }) => text).join(""))} style={[styles.line, tint ? { backgroundColor: soft(tint, 0.13) } : sign === "@" ? { backgroundColor: c.code } : null]}>
      <Words code size={SIZE - 1.5} line={LINE} tone="l3" maxFontSizeMultiplier={LARGEST} accessible={false} style={[styles.no, { width: gutter }]}>{no ?? ""}</Words>
      {signs ? <Words code size={SIZE} line={LINE} color={tint || undefined} maxFontSizeMultiplier={LARGEST} style={styles.sign}>{tint ? (sign === "-" ? "−" : "+") : " "}</Words> : null}
      <Words code size={SIZE} line={LINE} tone={plain} numberOfLines={1} ellipsizeMode="clip" maxFontSizeMultiplier={LARGEST}>
        {pieces.map(({ ink, text }, i) => (ink ? <Words key={i} code size={SIZE} tone={INKS[ink] as "l1"} maxFontSizeMultiplier={LARGEST}>{text}</Words> : text || " "))}
      </Words>
    </View>
  );
});

/** `at`: the line it opens at, by its number. */
export function CodeList({ rows, signs = false, top = 0, bottom = 0, at }: { rows: readonly Row[]; signs?: boolean; top?: number; bottom?: number; at?: number }) {
  const { width, fontScale } = useWindowDimensions();
  const [high, setHigh] = useState(0);
  const scale = Math.min(fontScale, LARGEST);
  const { gutter, wide } = useMemo(() => {
    const most = rows.reduce((n, row) => Math.max(n, row.no ?? 0), 0);
    const letters = rows.reduce((n, row) => Math.max(n, row.wide), 0);
    const gutter = Math.ceil(String(most).length * (SIZE - 1.5) * LETTER * scale) + 20;
    return { gutter, wide: gutter + (signs ? 16 : 0) + Math.ceil((letters + 1) * SIZE * LETTER * scale) + 16 };
  }, [rows, scale, signs]);
  const first = at ? Math.max(0, rows.findIndex(({ no }) => no === at) - 3) : 0;
  return (
    <View testID="lines-room" style={styles.room} onLayout={(e) => setHigh(e.nativeEvent.layout.height)}>
      {high ? (
        <ScrollView horizontal bounces={false} overScrollMode="never" showsHorizontalScrollIndicator={false}>
          <View style={{ width: Math.max(width, wide), height: high }}>
            <FlashList
              testID="lines"
              data={rows as Row[]}
              keyExtractor={(_, i) => String(i)}
              renderItem={({ item }) => <One row={item} gutter={gutter} signs={signs} />}
              initialScrollIndex={first || undefined}
              overScrollMode="never"
              contentContainerStyle={{ paddingTop: top, paddingBottom: bottom }}
            />
          </View>
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  room: { flex: 1 },
  line: { flexDirection: "row" },
  no: { textAlign: "right", paddingRight: 10 },
  sign: { width: 14 },
});
