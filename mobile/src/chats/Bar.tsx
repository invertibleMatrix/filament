// Filament's left bar, the whole of a page: Now, Pinned, Spaces, Projects, Library.
import { useCallback, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { MachinesSheet } from "../machines/MachineSheet";
import { Round } from "../parts/Button";
import { DOCK_ROOM } from "../parts/Dock";
import { rectOf, useMenu, useMenuOpen } from "../parts/Menu";
import { Press } from "../parts/Press";
import { Scroll } from "../parts/Scroll";
import { useSheet } from "../parts/Sheet";
import { Top, TOP_ROOM } from "../parts/Top";
import { useStore } from "../store/store";
import { useDesk, useLists, useView } from "./desk";
import type { Line } from "./lines";
import { ChatMenu, ProjectMenu } from "./menus";
import { ChatRow, NowRow, ProjectRow, Row, Under, type Touch } from "./Rows";

const all = <T,>(x: T) => x;
const keyOf = (line: Line) => line.id;
const kindOf = (line: Line) => line.kind;
// A chat that comes in on top pushes the list down while its head is looked at, and moves nothing further down.
const STAY = { autoscrollToTopThreshold: 24, animateAutoScrollToBottom: false };

export function Bar({ onOpen }: { onOpen: (chat: string) => void }) {
  const c = useColors();
  const { lines } = useLists();
  const { open } = useMenu();
  const still = useMenuOpen();
  const { top, bottom } = useSafeAreaInsets();
  const shown = useStore(lines, all);
  const touch = useMemo<Touch>(() => ({
    open: onOpen,
    hold(chat, row) {
      const line = lines.get().find((l) => "chat" in l && l.chat === chat);
      open({ at: rectOf(row), body: <ChatMenu chat={chat} />, lift: line && <Lifted line={line} /> });
    },
    holdProject(project, row) {
      const line = lines.get().find((l) => l.kind === "project" && l.project === project);
      open({ at: rectOf(row), body: <ProjectMenu project={project} />, lift: line && <Lifted line={line} /> });
    },
  }), [lines, onOpen, open]);
  const render = useCallback(({ item }: { item: Line }) => <Row line={item} touch={touch} />, [touch]);
  const room = useMemo(() => ({ paddingTop: top + TOP_ROOM, paddingBottom: Math.max(bottom, 14) + DOCK_ROOM }), [top, bottom]);
  return (
    <View style={styles.whole} onTouchStart={() => lines.hold(true)} onTouchEnd={() => lines.hold(false)} onTouchCancel={() => lines.hold(false)}>
      <FlashList
        testID="bar"
        data={shown}
        renderItem={render}
        keyExtractor={keyOf}
        getItemType={kindOf}
        contentContainerStyle={room}
        maintainVisibleContentPosition={STAY}
        scrollEnabled={!still}
        renderScrollComponent={Scroll}
        drawDistance={500}
      />
      <Top over={c.bar}><ListTop /></Top>
    </View>
  );
}

/** The row as it was held, off the lines it stood on. */
function Lifted({ line }: { line: Line }) {
  if (line.kind === "chat") return <ChatRow line={line} lifted />;
  if (line.kind === "now") return <NowRow line={line} lifted />;
  if (line.kind === "under") return <Under line={line} lifted />;
  if (line.kind === "project") return <ProjectRow line={line} lifted />;
  return null;
}

/** Over the Inbox and over Chats alike: whose chats these are, and Settings. */
export function ListTop() {
  const c = useColors();
  const { acts } = useLists();
  const { open } = useSheet();
  const machines = useDesk((desk) => desk.machines);
  const only = useView((view) => view.machine);
  const shown = only && machines[only] ? [machines[only]] : Object.values(machines);
  const name = shown.length === 1 ? shown[0].name : "All machines";
  return (
    <>
      <Press sinks label={`Showing ${name}. Choose a machine`} onPress={() => open(<MachinesSheet />)} style={[styles.cap, { backgroundColor: c.glass, borderColor: c.hair, boxShadow: `inset 0 1px 0 ${c.edge}, 0 6px 18px -8px rgba(0,0,0,0.5)` }]}>
        <View style={styles.icons}>{shown.slice(0, 4).map((m) => <Icon key={m.id} name={m.icon} size={16} color={c[m.tone]} />)}</View>
        <Words size={15} weight={600} numberOfLines={1} style={styles.name}>{name}</Words>
        <Icon name="chevronDown" size={14} color={c.l3} />
      </Press>
      <Round icon="settings" label="Settings" onPress={() => acts.ask("settings", "")} style={styles.end} />
    </>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  cap: { flexDirection: "row", alignItems: "center", gap: 9, height: 42, paddingLeft: 12, paddingRight: 14, borderRadius: 21, borderWidth: 1, flexShrink: 1 },
  icons: { flexDirection: "row", gap: 5 },
  name: { flexShrink: 1 },
  end: { marginLeft: "auto" },
});
