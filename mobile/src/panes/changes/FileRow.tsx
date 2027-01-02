import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { dirLeaf } from "../../../../src/ui/harness/panes/changes-data.js";
import { soft, type Tone } from "../../look/colors";
import { useColors } from "../../look/Look";
import { digits, Words } from "../../look/Words";
import { Press } from "../../parts/Press";

const LETTERS: Record<string, Tone> = { A: "green", U: "green", D: "red", R: "blue" };
/** What that letter means. */
export const saysOf = (letter: string) => ({ A: "new", D: "deleted", R: "renamed", U: "in conflict" })[letter] ?? "changed";
/** What git says of a file in a letter, and its color's tone. */
export function Letter({ of }: { of: string }) {
  const c = useColors();
  const tint = c[LETTERS[of] ?? "orange"];
  return <View style={[styles.letter, { backgroundColor: soft(tint, 0.16) }]}><Words size={11} weight={700} color={tint}>{of}</Words></View>;
}

export type Changed = { path: string; status: string; added: number | null; removed: number | null; binary?: boolean; untracked?: boolean; oldPath?: string | null; also?: readonly string[] };
/** A file that was changed: how, where it is, and by how much. */
export function FileRow({ file, open, onPress, end }: { file: Changed; open?: boolean; onPress: () => void; end?: ReactNode }) {
  const { dir, leaf } = dirLeaf(file.path);
  const many = file.binary ? "binary" : `+${file.added ?? 0} −${file.removed ?? 0}`;
  const also = file.also?.length ? `also ${file.also[0]}${file.also.length > 1 ? ` +${file.also.length - 1}` : ""}` : "";
  const said = [file.path, file.oldPath ? `from ${file.oldPath}` : "", file.untracked ? "new" : file.oldPath || file.status === "M" ? "" : saysOf(file.status), file.binary ? "binary" : `${file.added ?? 0} added, ${file.removed ?? 0} removed`, also];
  return (
    <Press state={open === undefined ? undefined : { expanded: open }} onPress={onPress} label={said.filter(Boolean).join(", ")} style={styles.file}>
      <Letter of={file.status} />
      <Words size={14} weight={500} numberOfLines={1} style={styles.name}>{leaf}</Words>
      <Words size={12.5} tone="l3" numberOfLines={1} ellipsizeMode="head" style={styles.dir}>{[also, file.oldPath ? `← ${file.oldPath}` : dir].filter(Boolean).join(" · ")}</Words>
      <Words size={12.5} tone="l3" style={digits}>{many}</Words>
      {end}
    </Press>
  );
}

const styles = StyleSheet.create({
  file: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 40, marginHorizontal: -6, paddingHorizontal: 6, borderRadius: 10 },
  letter: { width: 20, height: 20, borderRadius: 6, alignItems: "center", justifyContent: "center" },
  name: { flexShrink: 0, maxWidth: "62%" },
  dir: { flex: 1, minWidth: 0 },
});
