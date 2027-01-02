// Search, over every chat of every machine.
import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useAge, useDesk, useLists, useView } from "../chats/desk";
import { heard, On, where } from "../chats/Rows";
import type { Chat, Machine, RunsOn } from "../chats/types";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Mark, makerOf } from "../look/Mark";
import { digits, Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { Field, Label, Note } from "../parts/Group";
import { Press } from "../parts/Press";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import type { Row } from "../store/disk";
import { useStore } from "../store/store";
import { namesOf } from "./parts";
import { createSearch, type Found, type Hit } from "./search";

const all = (found: Found) => found;

export function SearchSheet() {
  const { desk, wire, machines: paired, opened } = useMine();
  const { acts } = useLists();
  const { close } = useSheet();
  const [typed, setTyped] = useState("");
  const [search] = useState(() => createSearch({ desk, wire, machines: paired.now }));
  useEffect(() => search.close, [search]);
  const found = useStore(search.found, all);
  const machines = useDesk((now) => now.machines) ?? [];
  const words = (text: string) => {
    setTyped(text);
    search.type(text);
  };
  const open = (key: string, row: Row | null) => {
    if (row) opened.open(key, row);
    close();
    acts.ask("chat", key);
  };
  const said = [
    found.out.length ? `Searching ${namesOf(found.out, machines)}…` : "",
    found.none ? (typed.trim() ? "No chat has those words." : "No chats yet.") : "",
    found.silent.length ? `${namesOf(found.silent, machines)} ${found.silent.length > 1 ? "do" : "does"} not answer: of those chats, only the names this phone has were searched.` : "",
  ].filter(Boolean);
  return (
    <Sheet tall>
      <Field value={typed} onChange={words} placeholder="Search every chat" autoFocus />
      <SheetScroll pad={false} inside={styles.list}>
        {found.names.map((chat) => <Name key={chat.key} chat={chat} onPress={() => open(chat.key, null)} />)}
        {found.more ? <Note>{`${found.more} more. Type more of the name to find one.`}</Note> : null}
        {found.there.map(({ machine, hits }) => (
          <View key={machine}>
            <Label>{`Found on ${namesOf([machine], machines)}`}</Label>
            {hits.map((hit) => <Other key={hit.key} hit={hit} machines={machines} onPress={() => open(hit.key, hit.row)} />)}
          </View>
        ))}
        {said.map((line) => <Note says key={line}>{line}</Note>)}
      </SheetScroll>
    </Sheet>
  );
}

const STILL = { running: false };
const Name = ({ chat, onPress }: { chat: Chat; onPress: () => void }) =>
  <Line title={chat.title} project={chat.project} at={chat.at} archived={chat.archived} runs={chat.runs} chat={chat.key} stands={chat} onPress={onPress} mark={<Mark maker={makerOf(chat.on)} running={chat.running} badge={chat.badge} />} />;

function Other({ hit, machines, onPress }: { hit: Hit; machines: readonly Machine[]; onPress: () => void }) {
  const on = machines.length > 1 ? machines.find((machine) => machine.id === hit.machine) : undefined;
  return (
    <Line title={hit.title} project={hit.project} at={hit.at} archived={hit.archived} runs={on ? { name: on.name, icon: on.icon, tone: on.tone, off: on.away, going: false } : null} chat={hit.key} found={hit.said?.map((piece) => piece.words).join("")} onPress={onPress} mark={<Mark maker={makerOf(hit.on)} />}>
      {hit.said ? <Words size={13} tone="l2" line={18} numberOfLines={2}>{hit.said.map((piece, i) => (piece.hit ? <Words key={i} size={13} weight={600}>{piece.words}</Words> : piece.words))}</Words> : null}
    </Line>
  );
}

function Line({ title, project, at, archived, runs, chat, stands = STILL, found = "", mark, onPress, children }: {
  title: string; project: string; at: number; archived: boolean; runs: RunsOn | null; chat: string; stands?: Pick<Chat, "badge" | "running">; /** The words of it that were searched for. */ found?: string; mark: ReactNode; onPress: () => void; children?: ReactNode;
}) {
  const c = useColors();
  const age = useAge(at);
  const open = useView((view) => view.chat === chat);
  return (
    <Press testID={`found-${chat}`} label={heard(title, stands, project, archived ? "archived" : "", where(runs), age, found)} state={{ selected: open }} onPress={onPress} style={[styles.row, open ? { backgroundColor: c.ctl } : null]}>
      <View style={styles.mark}>{mark}</View>
      <View style={styles.fill}>
        <Words numberOfLines={1}>{title}</Words>
        {project || archived ? (
          <View style={styles.beside}>
            {project ? <Icon name="folder" size={13} color={c.l3} /> : null}
            <Words size={12.5} tone="l3" numberOfLines={1} style={styles.cuts}>{[project, archived ? "archived" : ""].filter(Boolean).join(" · ")}</Words>
          </View>
        ) : null}
        {children}
      </View>
      <View style={styles.end}>
        <On runs={runs} />
        <Words size={12.5} tone="l3" numberOfLines={1} style={[digits, styles.age]}>{age}</Words>
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: 8, paddingBottom: 18 },
  row: { flexDirection: "row", gap: 11, minHeight: 54, paddingVertical: 7, paddingHorizontal: 11, borderRadius: 14 },
  mark: { paddingTop: 3 },
  fill: { flex: 1, minWidth: 0 },
  beside: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 18 },
  cuts: { flexShrink: 1 },
  end: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 24 },
  age: { minWidth: 26, textAlign: "right" },
});
