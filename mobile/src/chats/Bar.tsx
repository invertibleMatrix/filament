// Filament's left bar, the whole of a page: Now, Pinned, Spaces, Projects, Library.
import { useCallback, useMemo, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { MachinesSheet } from "../machines/MachineSheet";
import { useMachines } from "../machines/mine";
import { Round } from "../parts/Button";
import { DOCK_ROOM } from "../parts/Dock";
import { MenuItems, rectOf, useMenu, useMenuOpen } from "../parts/Menu";
import { Press } from "../parts/Press";
import { Scroll } from "../parts/Scroll";
import { useSheet } from "../parts/Sheet";
import { Top, TOP_ROOM } from "../parts/Top";
import { useStore } from "../store/store";
import { TOO_OLD } from "../machines/words";
import { useDesk, useHands, useLists, useView } from "./desk";
import type { Line } from "./lines";
import { ownKey } from "./types";
import { ChatMenu, ProjectMenu } from "./menus";
import { ChatRow, NowRow, ProjectRow, Row, Under, type Touch } from "./Rows";

const all = <T,>(x: T) => x;
const keyOf = (line: Line) => line.id;
const kindOf = (line: Line) => line.kind;
// A chat that comes in on top pushes the list down while its head is looked at, and moves nothing further down.
const STAY = { autoscrollToTopThreshold: 24, animateAutoScrollToBottom: false };

export function Bar({ onOpen }: { onOpen: (chat: string) => void }) {
  const c = useColors();
  const { desk, lines } = useLists();
  const hands = useHands();
  const { open } = useMenu();
  const still = useMenuOpen();
  const { top, bottom } = useSafeAreaInsets();
  const shown = useStore(lines, all);
  const touch = useMemo<Touch>(() => ({
    open: onOpen,
    hold(id, row) {
      const line = lines.get().find((l) => l.id === id);
      if (!line || !("chat" in line)) return;
      const chat = desk.get().chats[line.chat];
      open({ at: rectOf(row), body: <ChatMenu chat={chat ? ownKey(chat) : line.chat} />, lift: <Lifted line={line} /> });
    },
    holdProject(project, row) {
      const line = lines.get().find((l) => l.kind === "project" && l.project === project);
      open({ at: rectOf(row), body: <ProjectMenu project={project} />, lift: line && <Lifted line={line} /> });
    },
  }), [desk, lines, onOpen, open]);
  const render = useCallback(({ item }: { item: Line }) => <Row line={item} touch={touch} />, [touch]);
  const room = useMemo(() => ({ paddingTop: top + TOP_ROOM, paddingBottom: Math.max(bottom, 14) + DOCK_ROOM }), [top, bottom]);
  return (
    <View style={styles.whole} onTouchStart={hands.on} onTouchEnd={hands.lifted} onTouchCancel={hands.off}>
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
        // On Android the touch is said to be over as the drag begins.
        onScrollBeginDrag={hands.on}
        onScrollEndDrag={hands.off}
        onMomentumScrollBegin={hands.flung}
        onMomentumScrollEnd={hands.off}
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
  const menu = useMenu();
  const cap = useRef<View>(null);
  const machines = useDesk((desk) => desk.machines) ?? [];
  const only = useView((view) => view.machine);
  const one = machines.filter((m) => m.id === only);
  const shown = one.length ? one : machines;
  const name = shown.length > 1 ? "All machines" : shown[0]?.name ?? "No machine yet";
  // With one there is nothing to choose.
  const all = () => open(<MachinesSheet />);
  const choose = () => (machines.length > 1 ? menu.open({ at: rectOf(cap.current), body: <ChooseMachine onAll={all} /> }) : all());
  return (
    <>
      <Press ref={cap} sinks label={machines.length > 1 ? `Showing ${name}. Choose a machine` : `${name}. Show your machines`} onPress={choose} style={[styles.cap, { backgroundColor: c.glass, borderColor: c.hair, boxShadow: `inset 0 1px 0 ${c.edge}, 0 6px 18px -8px rgba(0,0,0,0.5)` }]}>
        <View style={styles.icons}>{shown.slice(0, 4).map((m) => <Icon key={m.id} name={m.icon} size={16} color={m.away ? c.l3 : c[m.tone]} />)}</View>
        <Words size={15} weight={600} numberOfLines={1} style={styles.name}>{name}</Words>
        <Icon name="chevronDown" size={14} color={c.l3} />
      </Press>
      <Round icon="settings" label="Settings" onPress={() => acts.ask("settings", "")} style={styles.end} />
    </>
  );
}

/** Whose chats are listed: every machine's, or one's alone. */
function ChooseMachine({ onAll }: { onAll: () => void }) {
  const { view } = useLists();
  const { close } = useMenu();
  const machines = useDesk((desk) => desk.machines) ?? [];
  const only = useView((now) => now.machine);
  const about = useMachines((now) => now.about);
  const pick = (machine: string) => () => {
    view.set({ machine });
    close();
  };
  return (
    <MenuItems
      items={[
        { label: "All machines", icon: "monitor", picked: !machines.some((m) => m.id === only), onPress: pick("") },
        ...machines.map((m) => ({ label: m.name, icon: m.icon, desc: about[m.id]?.old ? TOO_OLD : m.away ? "Out of reach: its chats as they last stood" : undefined, picked: m.id === only, onPress: pick(m.id) })),
        { type: "separator" },
        { label: "Your machines…", icon: "settings", onPress: onAll },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  cap: { flexDirection: "row", alignItems: "center", gap: 9, height: 42, paddingLeft: 12, paddingRight: 14, borderRadius: 21, borderWidth: 1, flexShrink: 1 },
  icons: { flexDirection: "row", gap: 5 },
  name: { flexShrink: 1 },
  end: { marginLeft: "auto" },
});
