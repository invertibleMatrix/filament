import { useRef } from "react";
import { StyleSheet, View } from "react-native";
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

/** It stands over the chat: letters that grew any further would hide what is read under it. */
const WIDEST = 1.6;

/** Back to the lists, the chat's name with its menu and the machine it is on, and its panes. */
export function ChatHead({ chat: key }: { chat: string }) {
  const c = useColors();
  const { go } = usePages();
  const { open } = useMenu();
  const chat = useDesk((desk) => desk.chats[key]);
  // With one there is nothing to tell apart.
  const on = useDesk(({ machines }) => (machines && machines.length > 1 ? machines.find(({ id }) => id === chat.machine) : undefined));
  const color = on?.away ? c.l3 : c[on?.tone ?? "gray"];
  const cap = useRef<View>(null);
  return (
    <>
      <Round icon="chevronLeft" label="Back" onPress={() => go(1)} />
      <Press
        ref={cap}
        names
        sinks
        label={`${chat.title}${on ? `, on ${on.name}${on.away ? ", which does not answer" : ""}` : ""}. Show its menu`}
        onPress={() => open({ at: rectOf(cap.current), body: <ChatMenu chat={key} title /> })}
        style={[styles.cap, { backgroundColor: c.glass, borderColor: c.hair, boxShadow: `inset 0 1px 0 ${c.edge}, 0 6px 18px -8px rgba(0,0,0,0.5)` }]}
      >
        <Mark maker={makerOf(chat.on)} running={chat.running} badge={chat.badge} over={c.glass} />
        <View style={styles.title}>
          <Words size={on ? 14.5 : 15} weight={600} line={on ? 18 : undefined} numberOfLines={1} maxFontSizeMultiplier={WIDEST}>{chat.title}</Words>
          {on ? <View style={styles.on}><Icon name={on.icon} size={12} color={color} /><Words size={12} line={15} weight={500} color={color} numberOfLines={1} maxFontSizeMultiplier={WIDEST} style={styles.cuts}>{on.name}</Words></View> : null}
        </View>
        <Icon name="chevronDown" size={14} color={c.l3} />
      </Press>
      <Round icon="panelRight" label="Panes" onPress={() => go(3)} />
    </>
  );
}

const styles = StyleSheet.create({
  cap: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10, minHeight: 42, paddingHorizontal: 14, paddingVertical: 3, borderRadius: 21, borderWidth: 1 },
  title: { flex: 1, minWidth: 0 },
  on: { flexDirection: "row", alignItems: "center", gap: 5 },
  cuts: { flexShrink: 1, minWidth: 0 },
});
