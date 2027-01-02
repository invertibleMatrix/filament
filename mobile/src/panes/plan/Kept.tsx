// What is kept with a task or with the whole plan: its agent's notes, each to read whole.
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ago } from "../../../../src/ui/lib/figures.js";
import { Icon } from "../../look/Icon";
import { useColors } from "../../look/Look";
import { Arc } from "../../look/Mark";
import { Words } from "../../look/Words";
import { useDeep } from "../../move/Deep";
import { Button, Round } from "../../parts/Button";
import { Item, Well } from "../../parts/Group";
import { Scroll } from "../../parts/Scroll";
import { Answer } from "../../words/Answer";
import { useGoes } from "../goes";
import type { PlanStore } from "./plan";

export function KeptRows({ store, task, but }: { store: PlanStore; task: string | null; /** One that is shown elsewhere. */ but?: string }) {
  const c = useColors();
  const { open } = useDeep();
  const [said, setSaid] = useState<{ notes: any[]; files: any[] } | null>(null);
  const [wrong, setWrong] = useState("");
  useEffect(() => {
    let left = false;
    void store.kept(task).then((kept) => { if (!left) setSaid(kept); }, (why: Error) => { if (!left) setWrong(why.message); });
    return () => { left = true; };
  }, [store, task]);
  if (!said) return <Words size={13.5} tone="l3">{wrong || "Reading…"}</Words>;
  const notes = said.notes.filter(({ title }) => title !== but);
  return (
    <Well>
      {notes.map((note) => (
        <Item key={`note ${note.title}`} title={note.title} sub={[`${Number(note.chars).toLocaleString("en-US")} characters`, ago(note.at, Date.now())].join(" · ")} lead={<Icon name="fileText" size={18} color={c.l2} />} goes onPress={() => open(<NotePage machine={store.machine} title={note.title} read={() => store.note(task, note.title)} />)} />
      ))}
      {said.files.map((file) => <Item key={`file ${file.name}`} title={file.name} sub={`A file · ${ago(file.at, Date.now())} · open it on the computer`} lead={<Icon name="file" size={18} color={c.l2} />} />)}
    </Well>
  );
}

function NotePage({ machine, title, read }: { machine: string; title: string; read: () => Promise<string> }) {
  const c = useColors();
  const { top, bottom } = useSafeAreaInsets();
  const { close } = useDeep();
  const go = useGoes(machine);
  const [text, setText] = useState<string | null>(null);
  const [wrong, setWrong] = useState("");
  const [n, again] = useState(0);
  useEffect(() => {
    let left = false;
    void read().then((said) => { if (!left) setText(said); }, (why: Error) => { if (!left) setWrong(why.message); });
    return () => { left = true; };
  }, [n, read]);
  return (
    <View testID="note" style={styles.whole}>
      <View style={[styles.head, { paddingTop: top + 4, borderBottomColor: c.hair }]}>
        <Round icon="chevronLeft" label="Back" onPress={close} />
        <Words accessibilityRole="header" size={16} weight={600} numberOfLines={2} style={styles.whole}>{title}</Words>
      </View>
      {text !== null ? <Scroll contentContainerStyle={{ padding: 18, paddingBottom: bottom + 40 }}><Answer words={text} onOpen={go} /></Scroll>
        : <View style={styles.none}>{wrong ? <><Words says tone="l2">{wrong}</Words><Button small onPress={() => { setWrong(""); again(n + 1); }}>Try again</Button></> : <Arc size={22} color={c.l3} label="Reading" />}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  head: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingBottom: 9, borderBottomWidth: 1 },
  none: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14, padding: 40 },
});
