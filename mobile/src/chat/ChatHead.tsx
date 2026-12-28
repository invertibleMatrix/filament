import { useRef } from "react";
import { StyleSheet, type View } from "react-native";
import { ChatMenu } from "../chats/menus";
import { useDesk } from "../chats/desk";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { makerOf, Mark } from "../look/Mark";
import { Words } from "../look/Words";
import { usePages } from "../move/Pages";
import { Round } from "../parts/Button";
import { rectOf, useMenu } from "../parts/Menu";
import { Press } from "../parts/Press";

/** Back to the lists, the chat's name with its menu, and its panes. */
export function ChatHead({ chat: key }: { chat: string }) {
  const c = useColors();
  const { go } = usePages();
  const { open } = useMenu();
  const chat = useDesk((desk) => desk.chats[key]);
  const cap = useRef<View>(null);
  return (
    <>
      <Round icon="chevronLeft" label="Back" onPress={() => go(1)} />
      <Press
        ref={cap}
        sinks
        label={`${chat.title}. Show its menu`}
        onPress={() => open({ at: rectOf(cap.current), body: <ChatMenu chat={key} title /> })}
        style={[styles.cap, { backgroundColor: c.glass, borderColor: c.hair, boxShadow: `inset 0 1px 0 ${c.edge}, 0 6px 18px -8px rgba(0,0,0,0.5)` }]}
      >
        <Mark maker={makerOf(chat.on)} running={chat.running} badge={chat.badge} over={c.glass} />
        <Words size={15} weight={600} numberOfLines={1} style={styles.title}>{chat.title}</Words>
        <Icon name="chevronDown" size={14} color={c.l3} />
      </Press>
      <Round icon="panelRight" label="Panes" onPress={() => go(3)} />
    </>
  );
}

const styles = StyleSheet.create({
  cap: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10, height: 42, paddingHorizontal: 14, borderRadius: 21, borderWidth: 1 },
  title: { flex: 1, minWidth: 0 },
});
