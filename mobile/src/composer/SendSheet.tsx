import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { Place } from "../acts/changes";
import { useColors } from "../look/Look";
import { Arc, Tile } from "../look/Mark";
import { useMine } from "../machines/mine";
import { doneTap } from "../parts/feel";
import { Item, Well } from "../parts/Group";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import type { Row, Run } from "./outbox";
import { waysOf } from "./ways";

/** How a message goes while the agent works. */
export function SendSheet({ at, onSend, onStop }: { at: Place; onSend: (row: Row) => void; onStop: () => void }) {
  const c = useColors();
  const { box } = useMine();
  const { close } = useSheet();
  /** Undefined until its machine said what runs there. */
  const [run, setRun] = useState<Run | null>();
  useEffect(() => {
    let gone = false;
    void box.running(at).catch(() => null).then((said) => { if (!gone) setRun(said); });
    return () => { gone = true; };
  }, [box, at]);
  const press = (act: () => void) => () => {
    doneTap();
    act();
    close();
  };
  return (
    <Sheet title="How to send it">
      {run === undefined ? <View style={styles.asks}><Arc size={20} color={c.l3} label="Reading" /></View> : (
        <SheetScroll>
          <Well>
            {waysOf(run).map(({ row, icon, tone, title, about }, i) => (
              <Item key={row} lead={<Tile icon={icon} tone={tone} size={30} />} title={title} sub={about} picked={!i} onPress={press(() => onSend(row))} />
            ))}
          </Well>
          <View style={styles.apart} />
          <Well><Item lead={<Tile icon="circleSlash" tone="gray" size={30} />} title="Only stop it" sub="What you wrote stays in the box" onPress={press(onStop)} /></Well>
        </SheetScroll>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({ asks: { height: 220, alignItems: "center", justifyContent: "center" }, apart: { height: 12 } });
