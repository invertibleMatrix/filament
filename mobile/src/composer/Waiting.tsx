// The messages that wait for the turn that runs, over the box: in the order they go, which a drag by the grip changes.
import { useLayoutEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { useKeyboardState } from "react-native-keyboard-controller";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { chatTagWords } from "../../../src/ui/harness/lib/labels.js";
import { useHere } from "../chat/here";
import { useDesk } from "../chats/desk";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { digits, Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { SPRING } from "../move/settle";
import { Button } from "../parts/Button";
import { heldTap } from "../parts/feel";
import { MenuItems, rectOf, useMenu } from "../parts/Menu";
import { Press } from "../parts/Press";
import { Scroll } from "../parts/Scroll";
import { useStore } from "../store/store";
import type { Message } from "./outbox";

const HIGH = 44;
/** How many are seen at once: one more is seen in part, which says that there are more. */
const SEEN = 3.5;
/** Why none of them goes until the person says so. */
const WHY: Record<string, string> = {
  stopped: "The last turn was stopped", error: "The last turn failed", away: "The turn ended while this phone was away",
};

export function Waiting({ live }: { live: boolean }) {
  const c = useColors();
  const { chat: { place }, on } = useHere();
  const { box } = useMine();
  const { items, paused, why } = useStore(box.words, () => box.queue(place));
  const away = useDesk((desk) => !!desk.machines?.find(({ id }) => id === place.machine)?.away);
  const writes = useKeyboardState((keyboard) => keyboard.isVisible);
  const held = useSharedValue(-1);
  const by = useSharedValue(0);
  const order = items.map(({ id }) => id).join();
  useLayoutEffect(() => {
    held.value = -1;
    by.value = 0;
  }, [order, held, by]);
  if (!items.length) return null;
  const words = paused ? `${WHY[why ?? ""] ?? WHY.stopped}. Continue sends the next one.` : live ? "The next goes as this turn ends" : away ? `The next goes as ${on} is back` : "";
  return (
    <View testID="waiting" style={[styles.card, { backgroundColor: c.panel, borderColor: c.hair, boxShadow: c.lift }]}>
      <View style={styles.head}>
        <Icon name="hourglass" size={16} color={c.orange} />
        <View style={styles.fill}>
          <Words accessibilityRole="header" size={14} weight={600} style={digits}>{`${items.length} queued`}</Words>
          {words ? <Words size={12.5} tone={paused ? "needs" : "l3"} line={17}>{words}</Words> : null}
        </View>
        {paused ? <Button small main onPress={() => box.goOn(place)}>Continue</Button> : null}
      </View>
      {writes ? null : (
        <Scroll bounces={false} scrollEnabled={items.length > SEEN} style={[styles.rows, { maxHeight: HIGH * SEEN }]}>
          {items.map((m, i) => <Row key={m.id} m={m} i={i} of={items.length} live={live} held={held} by={by} />)}
        </Scroll>
      )}
    </View>
  );
}

function Row({ m, i, of, live, held, by }: { m: Message; i: number; of: number; live: boolean; held: SharedValue<number>; by: SharedValue<number> }) {
  const c = useColors();
  const { chat: { place }, back } = useHere();
  const { box } = useMine();
  const menu = useMenu();
  const words = chatTagWords(m.text) || (m.files ?? []).map(({ name }) => name).join(", ");
  const at = useRef<View>(null);
  const move = (to: number) => box.move(place, m.id, to);
  const to = () => {
    "worklet";
    return Math.max(0, Math.min(of - 1, held.value + Math.round(by.value / HIGH)));
  };
  const drag = usePanGesture({
    minDistance: 0,
    onActivate: () => {
      held.value = i;
      by.value = 0;
      scheduleOnRN(heldTap);
    },
    onUpdate: (e) => { by.value = Math.max(-i * HIGH, Math.min((of - 1 - i) * HIGH, e.translationY)); },
    onDeactivate: (e) => {
      const lands = e.canceled ? i : to();
      by.value = withSpring((lands - i) * HIGH, { ...SPRING, overshootClamping: true }, () => {
        if (lands === i) held.value = -1;
        else scheduleOnRN(move, lands);
      });
    },
  });
  const stands = useAnimatedStyle(() => {
    if (held.value < 0) return { zIndex: 0, transform: [{ translateY: 0 }] };
    if (held.value === i) return { zIndex: 1, transform: [{ translateY: by.value }] };
    const makesRoom = held.value < i && i <= to() ? -HIGH : to() <= i && i < held.value ? HIGH : 0;
    return { zIndex: 0, transform: [{ translateY: withTiming(makesRoom, { duration: 150 }) }] };
  });
  const open = () => menu.open({ at: rectOf(at.current), body: (
    <MenuItems items={[
      { label: live ? "Send at its next step" : "Send now", icon: "arrowUp", onPress: () => box.goNow(place, m.id) },
      ...(i ? [{ label: "Put first", icon: "arrowUpFromLine" as const, onPress: () => move(0) }] : []),
      ...(i > 1 ? [{ label: "Move up", icon: "arrowUp" as const, onPress: () => move(i - 1) }] : []),
      ...(i < of - 1 ? [{ label: "Move down", icon: "arrowDown" as const, onPress: () => move(i + 1) }] : []),
      { label: "Edit", icon: "pencil", onPress: () => { const one = box.take(place, m.id); if (one) back(one); } },
      { type: "separator" },
      { label: "Delete", icon: "trash2", bad: true, onPress: () => void box.take(place, m.id) },
    ]} />
  ) });
  return (
    <Animated.View style={[styles.row, { backgroundColor: c.panel }, stands]}>
      <GestureDetector gesture={drag} touchAction="none"><View style={styles.grip}><Icon name="gripVertical" size={16} color={of > 1 ? c.l3 : "transparent"} /></View></GestureDetector>
      <Press ref={at} label={`${i + 1} of ${of}: ${words}${m.files?.length ? `, with ${m.files.length} attached` : ""}`} onPress={open} style={styles.words}>
        {m.files?.length ? <Icon name="paperclip" size={15} color={c.l2} /> : null}
        <Words size={14.5} numberOfLines={1} style={styles.fill}>{words}</Words>
        <Icon name="ellipsis" size={16} color={c.l3} />
      </Press>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 10, marginBottom: 8, borderRadius: 20, borderWidth: 1, overflow: "hidden" },
  head: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 46, paddingVertical: 7, paddingLeft: 14, paddingRight: 8 },
  fill: { flex: 1, minWidth: 0 },
  rows: { flexGrow: 0, marginBottom: 6 },
  row: { height: HIGH, flexDirection: "row", alignItems: "center", paddingRight: 6 },
  grip: { width: 36, height: HIGH, alignItems: "center", justifyContent: "center" },
  words: { flex: 1, minWidth: 0, minHeight: 38, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 8, borderRadius: 10 },
});
