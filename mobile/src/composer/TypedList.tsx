// The list that stands over the box while its word is typed: its kind and how many it found, then each on a tile of its
// kind's color, as the desktop's panel has it.
import { Fragment } from "react";
import { StyleSheet, Text, View } from "react-native";
import { KINDS } from "../../../src/ui/harness/lib/slash-rows.js";
import type { Tone } from "../look/colors";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Tile } from "../look/Mark";
import type { IconName } from "../look/shapes";
import { digits, Words } from "../look/Words";
import { Press } from "../parts/Press";
import { Scroll } from "../parts/Scroll";
import type { List, Row } from "./lists";

const toneOf = (tone: string) => /sys-(\w+)/.exec(tone)![1] as Tone;

/** `high`: the most it may take. */
export function TypedList({ list: { sign, query, title, rows, searching, none }, high, onPick, onClose }: { list: List; high: number; onPick: (row: Row) => void; onClose: () => void }) {
  const c = useColors();
  const q = (query.startsWith("#") && sign === "@" ? query.slice(1) : query).toLowerCase();
  return (
    <View testID="typed-list" style={[styles.card, { maxHeight: high, backgroundColor: c.panel, borderColor: c.hair, boxShadow: c.lift }]}>
      <View style={styles.head}>
        <View style={[styles.sign, { backgroundColor: c.ctl2 }]}><Words size={13} weight={600} code>{sign}</Words></View>
        <Words accessibilityRole="header" size={13.5} weight={600} numberOfLines={1} style={styles.fill}>{query || title}</Words>
        <Words accessibilityLiveRegion="polite" size={12.5} tone="l3" style={digits}>{searching ? "Searching…" : rows.length ? `${rows.length}` : ""}</Words>
        <Press label="Close the list" slop={8} sinks lit="transparent" onPress={onClose} style={styles.close}><Icon name="x" size={16} color={c.l3} /></Press>
      </View>
      <Scroll keyboardShouldPersistTaps="always" bounces={false} style={styles.rows} contentContainerStyle={styles.inside}>
        {rows.map((row, i) => (
          <Fragment key={`${i} ${row.kind} ${row.label}`}>
            {row.section && row.section !== rows[i - 1]?.section ? <Words accessibilityRole="header" size={12} weight={600} tone="l3" style={styles.section}>{row.section}</Words> : null}
            <Its row={row} q={q} onPress={() => onPick(row)} />
          </Fragment>
        ))}
        {rows.length ? null : <Words size={13.5} tone="l2" style={styles.none}>{searching ? "Searching…" : none}</Words>}
      </Scroll>
    </View>
  );
}

function Its({ row: { kind = "command", label, tag, detail, mono }, q, onPress }: { row: Row; q: string; onPress: () => void }) {
  const { icon, tone } = KINDS[kind] ?? KINDS.command!;
  return (
    <Press label={[label, tag, detail].filter(Boolean).join(", ")} onPress={onPress} style={styles.row}>
      <Tile icon={icon as IconName} tone={toneOf(tone)} size={28} />
      <View style={styles.fill}>
        <Words size={14.5} weight={500} code={mono} numberOfLines={1}><Marked words={label} q={q} />{tag ? <Words size={13} tone="l3">{"  "}<Marked words={tag} q={q} /></Words> : null}</Words>
        {detail ? <Words size={12.5} tone="l2" line={16} numberOfLines={kind === "command" ? 2 : 1}>{detail}</Words> : null}
      </View>
    </Press>
  );
}

/** The typed letters stand out in a name. */
function Marked({ words, q }: { words: string; q: string }) {
  const c = useColors();
  const at = q ? words.toLowerCase().indexOf(q) : -1;
  if (at < 0) return words;
  return <>{words.slice(0, at)}<Text style={{ color: c.blue }}>{words.slice(at, at + q.length)}</Text>{words.slice(at + q.length)}</>;
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 10, marginBottom: 8, borderRadius: 22, borderWidth: 1, overflow: "hidden" },
  head: { flexDirection: "row", alignItems: "center", gap: 9, minHeight: 42, paddingLeft: 11, paddingRight: 6 },
  sign: { minWidth: 24, height: 24, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  close: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  fill: { flex: 1, minWidth: 0 },
  rows: { flexGrow: 0, flexShrink: 1 },
  inside: { paddingHorizontal: 6, paddingBottom: 8 },
  section: { paddingTop: 9, paddingHorizontal: 9, paddingBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 11, minHeight: 46, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 12 },
  none: { paddingHorizontal: 9, paddingVertical: 12 },
});
