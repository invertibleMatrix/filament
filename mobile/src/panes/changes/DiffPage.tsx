// What was changed in one file, whole: every line of it, colored as code, under what it is and what can be asked of it.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { binaryWords, cutWords, dirLeaf, gitWords } from "../../../../src/ui/harness/panes/changes-data.js";
import { useLists } from "../../chats/desk";
import { soft } from "../../look/colors";
import { useColors } from "../../look/Look";
import { Arc } from "../../look/Mark";
import { digits, Words } from "../../look/Words";
import { useDeep } from "../../move/Deep";
import { Button, Round } from "../../parts/Button";
import { MenuItems, rectOf, useMenu } from "../../parts/Menu";
import { CodeList } from "../code/CodeList";
import { diffRows } from "../code/lines";
import type { Changed } from "./FileRow";
import type { Diff } from "./places";

/** `read` is asked again as `moves` does. `onAsk`: its chat can be written to. */
export function DiffPage({ file, read, moves, whole, onAsk }: { file: Changed; read: () => Promise<Diff>; moves?: unknown; /** Where it is on its computer. */ whole?: string; onAsk?: () => void }) {
  const c = useColors();
  const { top, bottom } = useSafeAreaInsets();
  const { close } = useDeep();
  const { acts } = useLists();
  const menu = useMenu();
  const more = useRef<View>(null);
  const [said, setSaid] = useState<Diff | null>(null);
  const [wrong, setWrong] = useState("");
  const asked = useRef(0);
  const look = useCallback(() => {
    const mine = ++asked.current;
    setWrong("");
    void read().then(
      (diff) => { if (mine === asked.current) setSaid((was) => (was && JSON.stringify(was) === JSON.stringify(diff) ? was : diff ?? { error: "Its change is no longer there." })); },
      (why: Error) => { if (mine === asked.current) setWrong(why.message); },
    );
  }, [read]);
  useEffect(() => {
    look();
    return () => { asked.current++; };
  }, [look, moves]);
  const patch = said?.patch ?? "";
  const rows = useMemo(() => diffRows(patch, file.path), [file.path, patch]);
  const binary = file.binary || said?.binary;
  const note = !said ? "" : said.error ? gitWords(said.error) : binary ? binaryWords({ size: said.size }) : cutWords(said);
  const nothing = said && !note && !rows.length ? (file.oldPath ? "It was moved, with no change in its content." : "No change in its content.") : "";
  const { dir, leaf } = dirLeaf(file.path);
  return (
    <View testID="diff" style={styles.whole}>
      <View style={[styles.head, { paddingTop: top + 4, borderBottomColor: c.hair }]}>
        <Round icon="chevronLeft" label="Back" onPress={close} />
        <View style={styles.fill}>
          <Words accessibilityRole="header" size={15.5} weight={600} numberOfLines={1}>{leaf}</Words>
          <Words size={12.5} tone="l3" numberOfLines={1} ellipsizeMode="head">{file.oldPath ? `from ${file.oldPath}` : dir || "in the folder itself"}</Words>
        </View>
        {binary ? null : <Words size={13} weight={600} style={digits}><Words size={13} weight={600} color={c.green}>{`+${file.added ?? 0}`}</Words>{" "}<Words size={13} weight={600} color={c.red}>{`−${file.removed ?? 0}`}</Words></Words>}
        <Round
          ref={more} icon="ellipsis" label="More"
          onPress={() => menu.open({ at: rectOf(more.current), body: <MenuItems items={[
            ...(onAsk ? [{ icon: "messageSquare" as const, label: "Ask for a change to it", desc: "Names it in the chat's box", onPress: onAsk }] : []),
            { icon: "copy", label: "Copy its path", onPress: () => acts.copy(whole || file.path, "its path") },
            { icon: "refreshCw", label: "Read it again", onPress: look },
          ]} /> })}
        />
      </View>
      {note && rows.length ? <View style={[styles.band, { backgroundColor: soft(c.fill, 0.16) }]}><Words size={13} tone="needs">{`The diff is ${note}`}</Words></View> : null}
      {rows.length ? <CodeList rows={rows} signs bottom={bottom + 24} /> : (
        <View style={styles.none} accessibilityLiveRegion="polite">
          {wrong ? <><Words tone="l2" line={22} style={styles.middle}>{wrong}</Words><Button small onPress={look}>Try again</Button></>
            : said ? <Words tone="l2" line={22} style={styles.middle}>{note || nothing}</Words>
            : <><Arc size={22} color={c.l3} /><Words size={14} tone="l3">Reading what changed…</Words></>}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  fill: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingBottom: 8, borderBottomWidth: 1 },
  band: { paddingHorizontal: 16, paddingVertical: 7 },
  none: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14, padding: 40 },
  middle: { textAlign: "center" },
});
