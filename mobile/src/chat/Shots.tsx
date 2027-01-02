// The pictures of a turn in a row, the newest in sight. A press shows one whole, and the others beside it.
import { useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { Sideways } from "../move/Sideways";
import { Press } from "../parts/Press";
import { useAsked, useHere } from "./here";
import type { Picture } from "./rows";
import { useViewer } from "./Viewer";

/** How many of the newest are drawn: the ones before them stand behind a press. */
const DRAWN = 12;
const HIGH = 180;
/** In a call's card. */
const LOW = 132;
/** Its width over its height, by its name, once it was seen: one that is drawn again keeps its place. */
const shapes = new Map<string, number>();
const FIRST_SHAPE = 118 / 210;

export function Shots({ id, pictures, inset }: { id: string; pictures: readonly Picture[]; inset?: boolean }) {
  const c = useColors();
  const { behind } = useHere().chat;
  const { open } = useViewer();
  const before = Math.max(0, pictures.length - DRAWN);
  const high = inset ? LOW : HIGH;
  return (
    <Sideways key={id} fromEnd style={inset ? null : styles.wide} inside={[styles.row, inset ? null : styles.edge]}>
      {before ? (
        <Press sinks label={`${before} earlier pictures`} onPress={() => open({ behind, pictures, at: before - 1 })} style={[styles.before, { height: high, backgroundColor: c.ctl }]}>
          <Icon name="image" size={18} color={c.l2} />
          <Words size={13.5} weight={600} tone="l2">{`${before} earlier`}</Words>
        </Press>
      ) : null}
      {pictures.slice(before).map((picture, i) => <Shot key={i} picture={picture} high={high} onPress={() => open({ behind, pictures, at: before + i })} />)}
    </Sideways>
  );
}

function Shot({ picture, high, onPress }: { picture: Picture; high: number; onPress: () => void }) {
  const c = useColors();
  const { behind } = useHere().chat;
  const asked = behind.picture(picture);
  const { said, failed, again } = useAsked(asked);
  const [, drawn] = useState(0);
  const wide = Math.max(high * 0.5, Math.min(high * 1.7, high * (shapes.get(asked.key) ?? FIRST_SHAPE)));
  const lost = said && !said.uri ? said.why : failed ? "Try again" : "";
  return (
    <Press sinks label={[picture.alt || "Picture", lost].filter(Boolean).join(", ")} onPress={lost ? again : onPress} style={[styles.shot, { width: wide, height: high, backgroundColor: c.code, borderColor: c.hair }]}>
      {said?.uri ? (
        <Image
          source={{ uri: said.uri }}
          accessibilityIgnoresInvertColors
          resizeMode="cover"
          onLoad={({ nativeEvent: { source } }) => {
            if (!source?.height || shapes.has(asked.key)) return;
            shapes.set(asked.key, source.width / source.height);
            drawn((n) => n + 1);
          }}
          style={StyleSheet.absoluteFill}
        />
      ) : <View style={styles.none}><Icon name="image" size={18} color={c.l3} />{lost ? <Words size={12} line={16} tone="l3" style={styles.why}>{lost}</Words> : null}</View>}
    </Press>
  );
}

const styles = StyleSheet.create({
  wide: { marginHorizontal: -18 },
  edge: { paddingHorizontal: 18 },
  row: { gap: 8 },
  shot: { borderRadius: 14, borderWidth: 1, overflow: "hidden" },
  before: { width: 104, borderRadius: 14, alignItems: "center", justifyContent: "center", gap: 7 },
  none: { flex: 1, alignItems: "center", justifyContent: "center", gap: 7, padding: 8 },
  why: { textAlign: "center" },
});
