// What waits for the person on every machine, answered here, and what is done and not read yet.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import Animated, { FadeIn, FadeOut, LayoutAnimationConfig, LinearTransition } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ListTop } from "../chats/Bar";
import { useDesk, useHands, useLists, useView } from "../chats/desk";
import { Alone, Unheard } from "../chats/Rows";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { usePages } from "../move/Pages";
import { SPRING, SURE } from "../move/settle";
import { DOCK_ROOM } from "../parts/Dock";
import { NotesOffer } from "../notes/parts";
import { useMenuOpen } from "../parts/Menu";
import { Press } from "../parts/Press";
import { Scroll } from "../parts/Scroll";
import { Top, TOP_ROOM } from "../parts/Top";
import { derive, useStore } from "../store/store";
import { CardOf, type Hand } from "./Card";
import { DoneRow } from "./Done";
import { elsewhereWords, lede } from "./words";

/** How many done chats are shown at first, and with each press for more. */
const FIRST = 12;
const MORE = 30;
/** Scrolled down by more than this, one reads: nothing comes in over it. */
const TOP = 24;
const all = <T,>(x: T) => x;
const GLIDE = LinearTransition.springify().mass(SPRING.mass).stiffness(SPRING.stiffness).damping(SPRING.damping);
const COMES = FadeIn.duration(180);
const GOES = FadeOut.duration(140);

export function Inbox({ onOpen }: { onOpen: (chat: string) => void }) {
  const c = useColors();
  const { inbox } = useMine();
  const { acts, view } = useLists();
  const { here } = usePages();
  const still = useMenuOpen();
  const { top, bottom } = useSafeAreaInsets();
  const machines = useDesk((desk) => desk.machines);
  const unheard = useDesk((desk) => desk.unheard);
  const held = useMemo(() => derive([inbox], () => inbox.get()), [inbox]);
  const hands = useHands(held);
  const now = useStore(held, all);
  const [most, setMost] = useState(FIRST);

  // What came while one reads further down waits over the page's head, and moves nothing.
  const [since, setSince] = useState<ReadonlySet<string> | null>(null);
  const list = useRef<ComponentRef<typeof Scroll>>(null);
  const ids = useMemo(() => new Set([...now.cards, ...now.done].map((one) => one.id)), [now]);
  const cards = since ? now.cards.filter((card) => since.has(card.id)) : now.cards;
  const done = since ? now.done.filter((one) => since.has(one.id)) : now.done;
  // As many chats, as the first line counts them.
  const fresh = { cards: new Set(now.cards.filter((card) => !cards.includes(card)).map((card) => card.chat)).size, done: now.done.length - done.length };
  const scrolled = ({ nativeEvent: { contentOffset } }: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (contentOffset.y > TOP) { if (!since) setSince(ids); }
    else if (since) setSince(null);
  };
  const up = () => {
    setSince(null);
    list.current?.scrollTo({ y: 0, animated: true });
  };
  useEffect(() => { if (here !== 0) setMost(FIRST); }, [here]);
  // Another machine's page is another page.
  const only = useView((now) => now.machine);
  useEffect(() => {
    setSince(null);
    list.current?.scrollTo({ y: 0, animated: false });
  }, [only]);

  const moved = useRef(0);
  const order = [...unheard, ...cards.map((card) => card.id)].join("\n");
  useLayoutEffect(() => { moved.current = Date.now(); }, [order]);
  const hand = useMemo<Hand>(() => ({ open: onOpen, sure: () => Date.now() - moved.current >= SURE, sent: hands.leave }), [onOpen, hands]);
  const clear = useCallback(() => {
    if (Date.now() - moved.current < SURE) return;
    acts.clearDone(done);
    hands.leave();
  }, [acts, done, hands]);

  if (!machines) return <View style={styles.whole} />;
  const names = machines.filter((m) => now.elsewhere.on.includes(m.id)).map((m) => m.name);
  const said = lede(now, { machines, unheard });
  return (
    <View style={styles.whole} {...hands.touch}>
      <Scroll
        ref={list}
        testID="inbox"
        scrollEnabled={!still}
        scrollEventThrottle={64}
        onScroll={scrolled}
        {...hands.scroll}
        contentContainerStyle={{ paddingTop: top + TOP_ROOM, paddingBottom: Math.max(bottom, 14) + DOCK_ROOM }}
      >
        {machines.length ? (
          <LayoutAnimationConfig skipEntering>
            <Words accessibilityRole="header" size={31} weight={700} line={36} style={styles.title}>Inbox</Words>
            {said.length ? (
              <Words size={16} tone="l2" line={24} style={styles.lede} accessibilityLiveRegion="polite">
                {said.map(({ words, strong, needs }, i) => (strong ? <Words key={i} size={16} weight={600} tone={needs ? "needs" : "l1"}>{words}</Words> : words))}
              </Words>
            ) : null}
            {unheard.map((id) => <Unheard key={id} id={id} />)}
            {cards.map((card) => <Animated.View key={card.id} layout={GLIDE} entering={COMES} exiting={GOES}><CardOf card={card} hand={hand} /></Animated.View>)}
            <Animated.View key="notes" layout={GLIDE}><NotesOffer /></Animated.View>
            {names.length ? (
              <Animated.View key="elsewhere" layout={GLIDE} entering={COMES} exiting={GOES}>
                <Press testID="elsewhere" onPress={() => view.set({ machine: "" })} style={styles.line}><Words size={14.5} weight={500} tone="needs">{elsewhereWords(now, names)}</Words></Press>
              </Animated.View>
            ) : null}
            {done.length ? (
              <Animated.View key="done" layout={GLIDE} entering={COMES} exiting={GOES} style={styles.head}>
                <Words accessibilityRole="header" size={11.5} weight={600} tone="l3" style={styles.caps}>Done</Words>
                <Press label="Clear what is done" slop={6} onPress={clear} style={styles.clear}><Words size={13.5} weight={500} tone="l2">Clear</Words></Press>
              </Animated.View>
            ) : null}
            {done.slice(0, most).map((one) => <Animated.View key={one.id} layout={GLIDE} entering={COMES} exiting={GOES}><DoneRow one={one} shown={here === 0} onOpen={onOpen} /></Animated.View>)}
            {done.length > most ? <Animated.View key="older" layout={GLIDE}><Press testID="inbox-older" onPress={() => setMost(most + MORE)} style={styles.line}><Words size={13.5} weight={500} tone="l2">{`Show older (${done.length - most})`}</Words></Press></Animated.View> : null}
          </LayoutAnimationConfig>
        ) : <Alone />}
      </Scroll>
      <Top over={c.bar}><ListTop /></Top>
      {fresh.cards || fresh.done ? (
        <Animated.View entering={COMES} exiting={GOES} pointerEvents="box-none" style={[styles.fresh, { top: top + TOP_ROOM + 6 }]}>
          <Press sinks testID="fresh" onPress={up} style={[styles.pill, { backgroundColor: c.raised, borderColor: c.hair2, boxShadow: c.lift }]}>
            <Words size={14} weight={600} tone={fresh.cards ? "needs" : "l1"}>{fresh.cards ? `${fresh.cards} more ${fresh.cards === 1 ? "needs" : "need"} you` : `${fresh.done} more finished`}</Words>
          </Press>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  title: { paddingTop: 2, paddingHorizontal: 20 },
  lede: { paddingTop: 7, paddingHorizontal: 20, paddingBottom: 12 },
  line: { minHeight: 40, justifyContent: "center", marginHorizontal: 8, marginTop: 6, paddingHorizontal: 12, borderRadius: 13 },
  head: { flexDirection: "row", alignItems: "center", minHeight: 34, marginTop: 20, paddingLeft: 18, paddingRight: 10 },
  caps: { letterSpacing: 0.7, textTransform: "uppercase" },
  clear: { marginLeft: "auto", paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10 },
  fresh: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  pill: { height: 38, paddingHorizontal: 16, borderRadius: 19, borderWidth: 1, justifyContent: "center" },
});
