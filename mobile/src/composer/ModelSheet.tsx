// The desktop's model picker: who offers it on the left, what they offer on the right, one line to search it all.
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useTalk, useTalks } from "../chat/talk";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { makerOf, Tile } from "../look/Mark";
import { Words } from "../look/Words";
import { Button } from "../parts/Button";
import { pickTap } from "../parts/feel";
import { Field, Label, Note } from "../parts/Group";
import { Press } from "../parts/Press";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import { findChoices } from "./find";
import { OnTile } from "./SetupTile";
import type { Choice, Source } from "./types";

export function ModelSheet() {
  const c = useColors();
  const { acts } = useTalk();
  const { close } = useSheet();
  const sources = useTalks((now) => now.sources);
  const model = useTalks((now) => now.setup.model);
  const fallback = useTalks((now) => now.fallback);
  const [picked, setPicked] = useState(() => sources.find((s) => s.choices.some((choice) => choice.id === model))?.id);
  const [asked, setAsked] = useState("");
  const source = sources.find((s) => s.id === picked) ?? sources[0];
  const row = (choice: Choice) => (
    <Offer key={choice.id} choice={choice} on={choice.id === model} onPress={() => { pickTap(); acts.pick(choice); close("seen"); }} />
  );
  const found = findChoices(sources, asked);
  return (
    <Sheet tall>
      <Field value={asked} onChange={setAsked} placeholder="Models, orchestrators, agents, or fast, 1M…" />
      <View style={[styles.pick, { borderTopColor: c.hair }]}>
        {asked.trim() ? (
          <SheetScroll key="found" pad={false} style={styles.fill} inside={styles.found}>
            {found.map((group, i) => (
              <View key={group.source.id}>
                <Label first={i === 0}>{group.source.name}</Label>
                {group.choices.map(row)}
              </View>
            ))}
            {found.length ? null : <Note>{`Nothing here is called “${asked.trim()}”.`}</Note>}
          </SheetScroll>
        ) : (
          <>
            <SheetScroll key="sources" pad={false} style={[styles.sources, { borderRightColor: c.hair }]} inside={styles.side}>
              {sources.map((s) => <From key={s.id} source={s} on={s === source} onPress={() => setPicked(s.id)} />)}
            </SheetScroll>
            <SheetScroll key={source?.id} pad={false} style={styles.fill} inside={styles.offers}>{source?.choices.map(row)}</SheetScroll>
          </>
        )}
      </View>
      {fallback ? (
        <View style={[styles.foot, { borderTopColor: c.hair }]}>
          <Words size={13} tone="l2" numberOfLines={1} style={styles.fill}>{fallback}</Words>
          <Button small onPress={() => acts.ask("fallback")}>Edit order…</Button>
        </View>
      ) : null}
    </Sheet>
  );
}

const FADED = "rgba(255,255,255,0.82)";

function From({ source: { name, sub, on: runs, icon }, on, onPress }: { source: Source; on: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Press label={sub ? `${name}, ${sub}` : name} state={{ selected: on }} onPress={onPress} style={[styles.from, on ? { backgroundColor: c.blue } : null]}>
      {runs ? <Tile maker={makerOf(runs)} size={18} /> : icon ? <Icon name={icon} size={17} color={on ? "#fff" : c.purple} /> : null}
      <View style={styles.fill}>
        <Words size={14} weight={500} line={17} numberOfLines={2} color={on ? "#fff" : undefined}>{name}</Words>
        {sub ? <Words size={11.5} weight={500} tone="l3" numberOfLines={1} color={on ? FADED : undefined}>{sub}</Words> : null}
      </View>
    </Press>
  );
}

function Offer({ choice: { name, detail, on: runs }, on, onPress }: { choice: Choice; on: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Press label={`${name}, ${detail}`} state={{ selected: on }} onPress={onPress} style={[styles.offer, on ? { backgroundColor: c.blue } : null]}>
      <OnTile on={runs} size={30} />
      <View style={styles.fill}>
        <Words size={15} weight={600} numberOfLines={2} color={on ? "#fff" : undefined}>{name}</Words>
        <Words size={12.5} tone="l2" line={17} color={on ? FADED : undefined}>{detail}</Words>
      </View>
      {on ? <Icon name="check" size={19} color="#fff" /> : null}
    </Press>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  pick: { flex: 1, minHeight: 0, flexDirection: "row", borderTopWidth: 1 },
  sources: { width: 152, flexGrow: 0, flexShrink: 0, borderRightWidth: 1 },
  side: { paddingVertical: 8, paddingHorizontal: 6 },
  offers: { paddingVertical: 8, paddingHorizontal: 7 },
  found: { paddingVertical: 10, paddingHorizontal: 9 },
  from: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46, paddingVertical: 4, paddingHorizontal: 9, borderRadius: 13 },
  offer: { flexDirection: "row", alignItems: "center", gap: 11, minHeight: 60, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 15 },
  foot: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 10, paddingHorizontal: 14, paddingBottom: 14, borderTopWidth: 1 },
});
