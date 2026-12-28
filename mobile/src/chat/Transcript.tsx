// What was said, from its end up: only what is near the screen is drawn, however long the chat. Its end follows the
// composer, on the keyboard and as the box grows, by the same number.
import { useCallback, useEffect, useMemo, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { useDerivedValue, useSharedValue, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BOX, STRIP } from "../composer/Composer";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { TOP_ROOM } from "../parts/Top";
import { Rider, type RiderProps } from "./Rider";
import { useTalks, type Said } from "./talk";

const keyOf = (said: Said) => said.id;
const kindOf = (said: Said) => (said.mine ? "mine" : "answer");
const render = ({ item }: { item: Said }) => <Turn said={item} />;
/** It starts at its end, and stays there as more comes unless it was scrolled away from it. */
const STAY = { startRenderingFromBottom: true, autoscrollToBottomThreshold: 0.1 };

/** `high`: how much of the page the composer takes. `under`: how much of a keyboard's height the page saves it. */
export function Transcript({ high, under }: { high: SharedValue<number>; under: number }) {
  const { top, bottom } = useSafeAreaInsets();
  const said = useTalks((now) => now.said);
  const list = useRef<FlashListRef<Said>>(null);
  const foot = BOX + STRIP + bottom;
  const more = useDerivedValue(() => Math.max(0, high.value - foot));
  // Until it stands at its end, a composer that grows does not move it: it would count from the top.
  const opening = useSharedValue(true);
  const opened = () => requestAnimationFrame(() => {
    void list.current?.scrollToEnd({ animated: false });
    opening.value = false;
  });
  const room = useMemo(() => ({ paddingHorizontal: 18, paddingTop: top + TOP_ROOM + 12, paddingBottom: foot + 14 }), [top, foot]);
  const scroller = useCallback((props: RiderProps) => <Rider {...props} offset={under} extraContentPadding={more} freeze={opening} />, [under, more, opening]);
  // What was just sent is looked at, wherever the chat was scrolled to.
  const mine = said.findLast((s) => s.mine)?.id;
  const last = useRef(mine);
  useEffect(() => {
    if (last.current !== mine) void list.current?.scrollToEnd({ animated: true });
    last.current = mine;
  }, [mine]);
  return (
    <FlashList
      ref={list}
      testID="said"
      data={said}
      renderItem={render}
      keyExtractor={keyOf}
      getItemType={kindOf}
      contentContainerStyle={room}
      maintainVisibleContentPosition={STAY}
      renderScrollComponent={scroller}
      drawDistance={900}
      onLoad={opened}
    />
  );
}

function Turn({ said: { mine, words, note } }: { said: Said }) {
  const c = useColors();
  if (!mine) return <Words selectable line={24} style={styles.answer}>{words}</Words>;
  return (
    <View style={[styles.mine, { backgroundColor: c.bubble }]}>
      <Words selectable line={23}>{words}</Words>
      {note ? <Words size={12} tone="l3" style={styles.note}>{note}</Words> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  answer: { paddingBottom: 12 },
  mine: { alignSelf: "flex-end", maxWidth: "84%", marginTop: 14, marginBottom: 18, paddingVertical: 10, paddingHorizontal: 15, borderRadius: 20 },
  note: { marginTop: 2 },
});
