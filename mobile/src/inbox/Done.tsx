// A chat that is done and not read: what it said last, and what its turn left behind.
import { memo, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { ChatMenu } from "../chats/menus";
import { useAge, useDesk } from "../chats/desk";
import { Chip, On, where } from "../chats/Rows";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { makerOf, Tile } from "../look/Mark";
import { digits, Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { rectOf, useMenu } from "../parts/Menu";
import { Press } from "../parts/Press";
import type { Finished } from "./gather";
import { useOutcome } from "./outcomes";

/** `shown`: the page is before the person. */
export const DoneRow = memo(function DoneRow({ one, shown, onOpen, lifted }: { one: Finished; shown: boolean; onOpen?: (chat: string) => void; lifted?: boolean }) {
  const c = useColors();
  const { open } = useMenu();
  const { outcomes } = useMine();
  const row = useRef<View>(null);
  const runs = useDesk((desk) => desk.chats[one.chat]?.runs) ?? null;
  const age = useAge(one.at);
  /** How it ended, where that is more than its end. */
  const how = one.fact.replace(/^finished(?: · )?/, "");
  const { files, added, removed, made } = useOutcome(outcomes, one, one.turn, shown) ?? { files: 0, added: 0, removed: 0, made: 0 };
  return (
    <Press
      ref={row}
      testID={`done-${one.chat}`}
      label={[one.title, one.fact, one.words === one.fact ? "" : one.words, one.of || one.project, files ? `${added} lines added, ${removed} removed` : "", made ? `made ${made}` : "", where(runs), age].filter(Boolean).join(", ")}
      onPress={onOpen && (() => onOpen(one.chat))}
      onHold={onOpen && (() => open({ at: rectOf(row.current), body: <ChatMenu chat={one.chat} />, lift: <DoneRow one={one} shown={shown} lifted /> }))}
      style={[styles.row, lifted ? styles.lifted : null]}
    >
      <View>
        <Tile maker={makerOf(one.on)} size={30} />
        <View style={[styles.dot, { backgroundColor: c.unread, borderColor: lifted ? c.panel : c.bar }]} />
      </View>
      <View style={styles.fill}>
        <View style={styles.first}>
          <Words weight={600} numberOfLines={1} style={styles.fill}>{one.title}</Words>
          <On runs={runs} />
          <Words size={12.5} tone="l3" style={digits}>{age}</Words>
        </View>
        <Words size={14.5} tone="l2" line={21} numberOfLines={2} style={styles.said}>{one.words}</Words>
        <View style={styles.facts}>
          {one.of ? <Words size={12.5} tone="l3" numberOfLines={1} style={styles.cuts}>{one.of}</Words> : one.project ? <Chip name={one.project} /> : null}
          {how && how !== one.words ? <Words size={12.5} tone="l3" numberOfLines={1} style={styles.cuts}>{how}</Words> : null}
          {files ? <Words size={12.5} weight={600} tone="green" style={digits}>+{added} <Words size={12.5} weight={600} tone="red">−{removed}</Words></Words> : null}
          {made ? <View style={styles.made}><Icon name="sparkles" size={14} color={c.purple} /><Words size={12.5} tone="l3">Made {made}</Words></View> : null}
        </View>
      </View>
    </Press>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 12, marginHorizontal: 8, paddingTop: 11, paddingRight: 12, paddingBottom: 12, paddingLeft: 11, borderRadius: 16 },
  lifted: { marginHorizontal: 0 },
  dot: { position: "absolute", top: -5, right: -5, width: 14, height: 14, borderRadius: 7, borderWidth: 2.5 },
  fill: { flex: 1, minWidth: 0 },
  cuts: { flexShrink: 1, minWidth: 0 },
  first: { flexDirection: "row", alignItems: "center", gap: 8 },
  said: { marginTop: 3 },
  facts: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 7 },
  made: { flexDirection: "row", alignItems: "center", gap: 5 },
});
