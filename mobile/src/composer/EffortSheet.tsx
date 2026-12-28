import { StyleSheet, View } from "react-native";
import { windowWords } from "../../../src/ui/harness/lib/families.js";
import { useTalk, useTalks } from "../chat/talk";
import { soft } from "../look/colors";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Tile } from "../look/Mark";
import { Words } from "../look/Words";
import { pickTap } from "../parts/feel";
import { Item, Label, Note, Segments, Well } from "../parts/Group";
import { Press } from "../parts/Press";
import { Sheet, SheetScroll } from "../parts/Sheet";
import { SetupTile } from "./SetupTile";
import type { Level } from "./types";

/** How the model works, whatever it lets one choose. It stays open while it is tuned. */
export function EffortSheet() {
  const { acts } = useTalk();
  const { name, paid, levels, level, fast, windows, window } = useTalks((now) => now.setup);
  const at = levels.find((l) => l.id === level) ?? levels[0];
  return (
    <Sheet title={name} sub={paid} lead={<SetupTile size={40} />}>
      <SheetScroll>
        {at ? (
          <View style={styles.part}>
            <Label first end={at.label}>Reasoning</Label>
            <Meter levels={levels} level={at.id} onPick={(id) => { pickTap(); acts.tune({ level: id }); }} />
            {at.about ? <Note>{at.about}</Note> : null}
          </View>
        ) : null}
        {fast === undefined ? null : (
          <Well><Item lead={<Tile icon="zap" tone="orange" size={30} />} title="Fast" sub="Same model, answers sooner, spends more" on={fast} onPress={() => { pickTap(); acts.tune({ fast: !fast }); }} /></Well>
        )}
        {windows && window ? (
          <>
            <Label>Context window</Label>
            <Segments label="Context window" options={windows.map((id) => ({ id, label: windowWords(id) }))} value={window} onPick={(id) => { pickTap(); acts.tune({ window: id }); }} />
            <Note>{`The chat compacts as it nears ${windowWords(window)} tokens.`}</Note>
          </>
        ) : null}
      </SheetScroll>
    </Sheet>
  );
}

/** Its levels as steps going up, lit as far as the one in force. The first is the model's own choice and has no step. */
function Meter({ levels, level, onPick }: { levels: readonly Level[]; level: string; onPick: (id: string) => void }) {
  const c = useColors();
  const lit = levels.findIndex((l) => l.id === level);
  const top = levels.length - 1;
  return (
    <View accessibilityLabel="Reasoning" style={[styles.meter, { backgroundColor: c.card }]}>
      {levels.map(({ id, label }, i) => {
        const on = i === lit;
        return (
          <Press key={id} state={{ selected: on }} onPress={() => onPick(id)} style={[styles.level, on ? { backgroundColor: soft(c.blue, 0.18), borderColor: c.blue } : null]}>
            {i === 0 ? <View style={styles.own}><Icon name="sparkles" size={24} color={on ? c.blue : c.l2} /></View> : (
              <View style={[styles.step, { height: 8 + (44 * i) / top }, id === "max" ? { backgroundImage: stripes(c.purple) } : { backgroundColor: i <= lit ? c.blue : c.ctl2 }]} />
            )}
            <Words size={13} weight={600} tone={on ? "blue" : "l2"} numberOfLines={1} maxFontSizeMultiplier={1.15}>{label}</Words>
          </Press>
        );
      })}
    </View>
  );
}

/** The highest level is drawn as none other: it spends the most. */
function stripes(hue: string) {
  const stops: string[] = [];
  for (let at = 0; at < 64; at += 4) {
    const color = soft(hue, at % 8 ? 0.25 : 0.55);
    stops.push(`${color} ${at}px`, `${color} ${at + 4}px`);
  }
  return `linear-gradient(135deg, ${stops.join(", ")})`;
}

const styles = StyleSheet.create({
  part: { marginBottom: 14 },
  meter: { flexDirection: "row", gap: 4, padding: 5, borderRadius: 18 },
  level: { flex: 1, height: 92, borderRadius: 14, borderWidth: 1.5, borderColor: "transparent", alignItems: "center", justifyContent: "flex-end", gap: 9, paddingBottom: 10 },
  step: { width: 26, borderRadius: 7, overflow: "hidden" },
  own: { marginBottom: 8 },
});
