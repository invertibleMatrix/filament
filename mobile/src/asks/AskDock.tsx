// What waits in the open chat, over its composer: one card at a time, the next as that is answered. While the person
// writes, a line of it stays: a tap on that puts the keyboard away and brings the card back.
import { useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, StyleSheet, useWindowDimensions, View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useHere } from "../chat/here";
import { useDesk } from "../chats/desk";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Tile } from "../look/Mark";
import { soft } from "../look/colors";
import { digits, Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { useSays } from "../move/reader";
import { SPRING, SURE } from "../move/settle";
import { Press } from "../parts/Press";
import { Scroll } from "../parts/Scroll";
import { useStore } from "../store/store";
import { AskBody } from "./AskBody";
import { OfferBody } from "./OfferBody";
import { cardLook, isBlue, type Does } from "./parts";
import { useAskWhole } from "./part";
import { isOffer, rowOf, type Waits } from "./waiting";
import { headOf, subOf } from "./words";

const GOES_MS = 190;
/** The most of the screen's height a card takes before what is in it scrolls. */
const MOST = 0.5;
const all = <T,>(x: T) => x;

export function AskDock() {
  const { agent, chat, viewOnly } = useHere();
  const { waits } = useMine();
  const every = useStore(useMemo(() => waits(chat.place), [chat, waits]), all);
  const now = useMemo(() => (agent ? every.filter((one) => !isOffer(one) && one.agent === agent) : every), [agent, every]);
  const [picked, pick] = useState("");
  const at = Math.max(0, now.findIndex((one) => rowOf(one) === picked));
  const next = () => pick(rowOf(now[(at + 1) % now.length]!));
  const { card, style, sure } = useStand(now[at] ?? null);
  if (!card) return null;
  return (
    <Animated.View testID="ask-dock" pointerEvents={card === now[at] ? "auto" : "none"} style={[styles.stand, style]}>
      <Card one={card} count={now.length > 1 ? `${at + 1} of ${now.length}` : ""} next={next} viewOnly={viewOnly} does={(act) => { if (sure()) act(); }} />
    </Animated.View>
  );
}

/** The card that stands: one that is answered leaves before the next comes. `sure`: it stood there long enough to be what was meant. */
function useStand(now: Waits | null) {
  const [shown, setShown] = useState(now);
  const at = useSharedValue(now ? 1 : 0);
  const since = useRef(0);
  const newest = useRef(now);
  newest.current = now;
  const id = now && rowOf(now);
  const shownId = shown && rowOf(shown);
  const [bring] = useState(() => () => {
    setShown(newest.current);
    if (!newest.current) return;
    since.current = Date.now();
    at.value = 0;
    at.value = withSpring(1, SPRING);
  });
  useEffect(() => {
    if (id === shownId) at.value = withSpring(1, SPRING);
    else if (!shownId) bring();
    else at.value = withTiming(0, { duration: GOES_MS }, (over) => { if (over) scheduleOnRN(bring); });
  }, [id, shownId, at, bring]);
  const style = useAnimatedStyle(() => ({ opacity: at.value, transform: [{ translateY: (1 - at.value) * 14 }, { scale: 0.97 + at.value * 0.03 }] }));
  return { card: id === shownId ? now : shown, style, sure: () => Date.now() - since.current >= SURE };
}

function Card({ one: fed, count, next, viewOnly, does }: { one: Waits; count: string; next: () => void; viewOnly: boolean; does: Does }) {
  const c = useColors();
  const { height } = useWindowDimensions();
  const { one, rest } = useAskWhole(fed);
  const writes = useKeyboardState((keyboard) => keyboard.isVisible);
  const agent = isOffer(one) ? null : one.agent;
  const name = useDesk((desk) => (agent ? desk.chats[`m:${one.machine}/thread:${agent}`]?.title || "A sub-agent" : ""));
  const { icon, tone, title } = headOf(one);
  const sub = subOf(one, name);
  useSays([title, sub].filter(Boolean).join(". "));
  const body = { said: [title, sub], viewOnly, does };
  return (
    <View style={[styles.card, cardLook(one, c), { boxShadow: c.lift }]}>
      {isBlue(one) ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.tint, { backgroundColor: soft(c.blue, 0.07) }]} /> : null}
      <View style={styles.head}>
        <Press onPress={writes ? Keyboard.dismiss : undefined} label={writes ? `${title} ${sub} Show it` : undefined} style={styles.named}>
          <Tile icon={icon} tone={tone} size={30} />
          <View style={styles.fill}>
            <Words accessibilityRole={writes ? undefined : "header"} size={15} weight={600} line={20.5} numberOfLines={writes ? 1 : undefined}>{title}</Words>
            {sub ? <Words size={13} tone="l2" line={18} numberOfLines={writes ? 1 : 2}>{sub}</Words> : null}
          </View>
        </Press>
        {count ? <Press sinks slop={8} label={`${count}, show the next`} onPress={next} style={[styles.count, { backgroundColor: c.ctl }]}><Words size={12.5} weight={600} tone="l2" style={digits}>{count}</Words><Icon name="chevronRight" size={13} color={c.l3} /></Press> : null}
      </View>
      {writes ? null : (
        <Scroll testID="ask-dock-scroll" bounces={false} style={[styles.scroll, { maxHeight: height * MOST }]} contentContainerStyle={styles.inside}>
          {isOffer(one) ? <OfferBody key={rowOf(one)} offer={one} {...body} /> : <AskBody key={rowOf(one)} ask={one} rest={rest} {...body} />}
        </Scroll>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stand: { transformOrigin: "50% 100%" },
  card: { marginHorizontal: 10, marginBottom: 8, paddingTop: 13, borderRadius: 22, borderWidth: 1 },
  tint: { borderRadius: 21 },
  head: { flexDirection: "row", alignItems: "center", gap: 11, paddingHorizontal: 14, paddingBottom: 1 },
  named: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 11, borderRadius: 14 },
  fill: { flex: 1, minWidth: 0 },
  count: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 2, minHeight: 26, paddingLeft: 9, paddingRight: 5, borderRadius: 13 },
  scroll: { flexGrow: 0 },
  inside: { paddingHorizontal: 14, paddingBottom: 12 },
});
