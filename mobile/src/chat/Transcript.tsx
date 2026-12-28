// What was said, from its end up: only what is near the screen is drawn, however long the chat. Its end follows the
// composer, on the keyboard and as the box grows, by the same number.
import { memo, useCallback, useEffect, useMemo, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { useDerivedValue, useSharedValue, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BOX, STRIP } from "../composer/Composer";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { TOP_ROOM } from "../parts/Top";
import { Answer } from "../words/Answer";
import { useFollow } from "./follow";
import { Rider, type RiderProps } from "./Rider";
import { useTalk, useTalks, type Said } from "./talk";

const keyOf = (said: Said) => said.id;
const kindOf = (said: Said) => (said.mine ? "mine" : "answer");
const render = ({ item }: { item: Said }) => <Turn said={item} />;
const FROM_ITS_END = { startRenderingFromBottom: true };

/** `high`: how much of the page the composer takes. `under`: how much of a keyboard's height the page saves it. */
export function Transcript({ high, under }: { high: SharedValue<number>; under: number }) {
  const { top, bottom } = useSafeAreaInsets();
  const said = useTalks((now) => now.said);
  const list = useRef<FlashListRef<Said>>(null);
  const { heard, onContentInsetChange, take } = useFollow(list);
  // What is written now, and what was sent into it, stand under the rows, not in one: it grows many times a second, and
  // no row is measured for it.
  const [rows, now] = useMemo(() => {
    const live = said.findIndex((s) => s.live);
    return live < 0 ? [said, []] : [said.slice(0, live), said.slice(live)];
  }, [said]);
  const foot = BOX + STRIP + bottom;
  const more = useDerivedValue(() => Math.max(0, high.value - foot));
  // Until it stands at its end, a composer that grows does not move it: it would count from the top.
  const opening = useSharedValue(true);
  const opened = () => requestAnimationFrame(() => {
    void list.current?.scrollToEnd({ animated: false });
    opening.value = false;
  });
  const room = useMemo(() => ({ paddingHorizontal: 18, paddingTop: top + TOP_ROOM + 12, paddingBottom: foot + 14 }), [top, foot]);
  const scroller = useCallback((props: RiderProps) => <Rider {...props} offset={under} extraContentPadding={more} freeze={opening} onContentInsetChange={onContentInsetChange} />, [under, more, opening, onContentInsetChange]);
  // What was just sent is looked at, wherever the chat was scrolled to.
  const mine = said.findLast((s) => s.mine)?.id;
  const sent = useRef(mine);
  useEffect(() => {
    if (sent.current !== mine) take();
    sent.current = mine;
  }, [mine, take]);
  return (
    <FlashList
      ref={list}
      testID="said"
      data={rows}
      renderItem={render}
      keyExtractor={keyOf}
      getItemType={kindOf}
      contentContainerStyle={room}
      maintainVisibleContentPosition={FROM_ITS_END}
      renderScrollComponent={scroller}
      ListFooterComponent={now.length ? <>{now.map((s) => <Turn key={s.id} said={s} />)}</> : null}
      {...heard}
      drawDistance={900}
      onLoad={opened}
    />
  );
}

const Turn = memo(function Turn({ said: { mine, words, note, live } }: { said: Said }) {
  const c = useColors();
  const { open } = useTalk().acts;
  if (live) return <View style={styles.answer}><Answer live={live} onOpen={open} /></View>;
  if (!mine) return <View style={styles.answer}><Answer words={words} onOpen={open} /></View>;
  return (
    <View style={[styles.mine, { backgroundColor: c.bubble }]}>
      <Words selectable line={23}>{words}</Words>
      {note ? <Words size={12} tone="l3" style={styles.note}>{note}</Words> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  answer: { paddingBottom: 12 },
  mine: { alignSelf: "flex-end", maxWidth: "84%", marginTop: 14, marginBottom: 18, paddingVertical: 10, paddingHorizontal: 15, borderRadius: 20 },
  note: { marginTop: 2 },
});
