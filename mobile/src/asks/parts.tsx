// What the cards that ask are made of.
import { useRef, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { PatchLines, patchLines } from "../chat/parts";
import { soft, type Colors } from "../look/colors";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { digits, Words } from "../look/Words";
import { Button } from "../parts/Button";
import { MenuItems, rectOf, useMenu, type MenuItem } from "../parts/Menu";
import { Press } from "../parts/Press";
import type { Change, Choice } from "./ask";
import type { Waits } from "./waiting";
import { LINES, PATCH } from "./whole";

const asks = (c: Colors) => ({ backgroundColor: c.panel, borderColor: soft(c.blue, 0.34) });
const needs = (c: Colors) => ({ backgroundColor: c.askBg, borderColor: c.askLine });
/** A question lies on blue; what cannot be taken back, or holds something up, on orange. */
export const isBlue = ({ kind }: Waits) => kind === "question" || kind === "plan" || kind === "link" || kind === "held" || kind === "side";
export const cardLook = (one: Waits, c: Colors) => (isBlue(one) ? asks(c) : needs(c));

/** Runs what a press is for, where it was meant: not one on what only just came to stand under the finger. */
export type Does = (act: () => void) => void;

/** What there is no room for beside the ways most often taken. Nothing, where there is none of it. */
export function More({ items }: { items: readonly MenuItem[] }) {
  const menu = useMenu();
  const at = useRef<View>(null);
  return items.length ? <Button ref={at} icon="ellipsis" label="More ways" onPress={() => menu.open({ at: rectOf(at.current), body: <MenuItems items={[...items]} /> })} /> : null;
}
export const toChat = (onOpen?: () => void): MenuItem[] => (onOpen ? [{ label: "Open the chat", icon: "messagesSquare", onPress: onOpen }] : []);

export const Buttons = ({ children }: { children: ReactNode }) => <View style={styles.buttons}>{children}</View>;
export const Small = ({ children, warns }: { children: ReactNode; warns?: boolean }) => <Words size={13} tone={warns ? "needs" : "l2"} line={18.5} style={styles.small}>{children}</Words>;

/** A command, an address, a rule: as it is written. `cut`: its first lines. */
export function Exact({ words, lead, cut }: { words: string; lead?: string; cut?: boolean }) {
  const c = useColors();
  return (
    <View style={[styles.exact, { backgroundColor: c.code, borderColor: c.hair }]}>
      <Words code size={13} line={19.5} accessibilityLabel={words} numberOfLines={cut ? LINES : undefined}>{lead ? <Words code size={13} tone="l3">{lead}</Words> : null}{words}</Words>
    </View>
  );
}

const FILES = 3;
/** Changes to files: each by its name, and its lines. `cut`: the first files, and the first lines of one that is alone. */
export function Changes({ changes, cut }: { changes: readonly Change[]; cut?: boolean }) {
  const c = useColors();
  const shown = cut ? changes.slice(0, FILES) : changes;
  return (
    <>
      {shown.map((change, i) => {
        const lines = patchLines(change.patch);
        const some = !cut ? lines : changes.length > 1 ? [] : lines.slice(0, PATCH);
        return (
          <View key={`${i} ${change.file}`} style={[styles.change, { backgroundColor: c.code, borderColor: c.hair }]}>
            <View style={styles.file} accessible accessibilityLabel={[change.file, change.tag, `${change.added} added, ${change.removed} removed`].filter(Boolean).join(", ")}>
              <Words size={14} weight={600} numberOfLines={1} style={styles.cuts}>{change.name}</Words>
              <Words size={12.5} tone="l3" numberOfLines={1} ellipsizeMode="head" style={styles.dir}>{change.dir}</Words>
              {change.tag ? <Words size={11.5} weight={600} tone={change.tag === "Deleted" ? "err" : "l2"}>{change.tag}</Words> : null}
              {change.added ? <Words size={12.5} weight={600} color={c.green} style={digits}>{`+${change.added}`}</Words> : null}
              {change.removed ? <Words size={12.5} weight={600} color={c.red} style={digits}>{`−${change.removed}`}</Words> : null}
            </View>
            {some.length ? <PatchLines lines={some} /> : null}
            {!cut && change.more ? <Words size={12.5} tone="l3" style={styles.under}>{change.more}</Words> : null}
          </View>
        );
      })}
      {changes.length > shown.length ? <Small>{`${changes.length - shown.length} more ${changes.length - shown.length === 1 ? "file" : "files"}`}</Small> : null}
    </>
  );
}

/** One of a few to choose from, or of several that may be chosen together. */
export function Option({ choice: { label, line, best }, on, several, onPress }: { choice: Pick<Choice, "label" | "line" | "best">; on: boolean; several?: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Press label={[label, best ? "recommended" : "", line].filter(Boolean).join(", ")} state={{ checked: on }} onPress={onPress} style={[styles.option, on ? { backgroundColor: soft(c.blue, 0.14) } : null]}>
      {several
        ? <View style={[styles.mark, styles.box, on ? { borderColor: c.blue, backgroundColor: c.blue } : { borderColor: c.l3 }]}>{on ? <Icon name="check" size={14} color="#fff" stroke={3} /> : null}</View>
        : <View style={[styles.mark, on ? { borderWidth: 6, borderColor: c.blue, backgroundColor: "#fff" } : { borderColor: c.l3 }]} />}
      <View style={styles.fill}>
        <View style={styles.named}>
          <Words size={15} weight={600} line={21} style={styles.cuts}>{label}</Words>
          {best ? <View style={[styles.best, { backgroundColor: soft(c.blue, 0.16) }]}><Words size={11} weight={600} tone="blue">Recommended</Words></View> : null}
        </View>
        {line ? <Words size={13} tone="l2" line={18}>{line}</Words> : null}
      </View>
    </Press>
  );
}
export const Options = ({ children }: { children: ReactNode }) => <View accessibilityRole="radiogroup" style={styles.options}>{children}</View>;

/** The machine it waits on, and the folder there. */
export function OnMachine({ icon, color, words }: { icon: Parameters<typeof Icon>[0]["name"]; color: string; words: string }) {
  return (
    <View style={styles.where}>
      <Icon name={icon} size={14} color={color} />
      <Words size={13} tone="l2" numberOfLines={1} ellipsizeMode="middle" style={styles.cuts}>{words}</Words>
    </View>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: "row", gap: 8, marginTop: 12 },
  small: { marginTop: 8 },
  exact: { marginTop: 10, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 13, borderWidth: 1 },
  change: { marginTop: 10, paddingVertical: 8, borderRadius: 13, borderWidth: 1, gap: 6, overflow: "hidden" },
  file: { flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 13 },
  dir: { flex: 1, minWidth: 0 },
  under: { paddingHorizontal: 13 },
  where: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 },
  options: { marginTop: 8, marginHorizontal: -4 },
  option: { flexDirection: "row", gap: 11, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 13 },
  mark: { width: 20, height: 20, marginTop: 1, borderRadius: 10, borderWidth: 1.7, alignItems: "center", justifyContent: "center" },
  box: { borderRadius: 6 },
  fill: { flex: 1, minWidth: 0 },
  cuts: { flexShrink: 1, minWidth: 0 },
  named: { flexDirection: "row", alignItems: "center", gap: 7 },
  best: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 5 },
});
