// What goes with a message: over its words in the box, in its bubble once it is sent.
import { Image, ScrollView, StyleSheet, View } from "react-native";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Arc } from "../look/Mark";
import { Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { Press } from "../parts/Press";
import { saysOf, type Piece } from "./attach";

/** `reads`: more is on its way. Without `onOut` they only show. */
export function Attached({ files, reads = false, onOut }: { files: readonly Piece[]; reads?: boolean; onOut?: (id: string) => void }) {
  const c = useColors();
  if (!files.length && !reads) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.row} contentContainerStyle={styles.inside}>
      {files.map((piece) => <Card key={piece.id} piece={piece} onOut={onOut} />)}
      {reads ? <View accessible accessibilityLiveRegion="polite" accessibilityLabel="Adding it" style={[styles.card, styles.reads, { backgroundColor: c.ctl }]}><Arc size={18} color={c.l2} /></View> : null}
    </ScrollView>
  );
}

function Card({ piece, onOut }: { piece: Piece; onOut?: (id: string) => void }) {
  const c = useColors();
  const { pieces } = useMine();
  const { name, facts } = saysOf(piece);
  const uri = piece.kind === "image" ? pieces.at(piece.file) : null;
  return (
    <View accessible={!onOut} accessibilityLabel={`${name}, ${facts}`} style={[styles.card, piece.kind === "image" ? styles.picture : styles.file, { backgroundColor: c.ctl }]}>
      {piece.kind === "image" ? (uri ? <Image source={{ uri }} accessibilityIgnoresInvertColors style={styles.seen} /> : <Icon name="image" size={22} color={c.l3} />) : (
        <>
          <Icon name="fileText" size={20} color={piece.kind === "pdf" ? c.red : c.blue} />
          <View style={styles.fill}>
            <Words size={13.5} weight={600} numberOfLines={1} maxFontSizeMultiplier={1.2}>{name}</Words>
            <Words size={12} tone="l2" numberOfLines={1} maxFontSizeMultiplier={1.2}>{facts}</Words>
          </View>
        </>
      )}
      {onOut ? (
        <Press label={`Take out ${name}, ${facts}`} slop={8} sinks lit="transparent" onPress={() => onOut(piece.id)} style={[styles.out, { backgroundColor: c.l1 }]}>
          <Icon name="x" size={12} color={c.bg} stroke={3} />
        </Press>
      ) : null}
    </View>
  );
}

const HIGH = 58;
const styles = StyleSheet.create({
  row: { flexGrow: 0, flexShrink: 0, marginTop: -4, marginBottom: 8, marginLeft: -6, marginRight: -1 },
  inside: { gap: 8, paddingTop: 6, paddingRight: 8 },
  card: { height: HIGH, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  reads: { width: HIGH },
  picture: { width: HIGH },
  seen: { width: HIGH, height: HIGH, borderRadius: 14 },
  file: { flexDirection: "row", gap: 9, maxWidth: 210, paddingLeft: 11, paddingRight: 16 },
  fill: { flexShrink: 1, minWidth: 0 },
  out: { position: "absolute", top: -5, right: -5, width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
});
