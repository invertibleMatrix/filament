// What was said in a chat, from its end up: only what is near the screen is drawn, however long the chat. Older turns
// come before it as they are neared, and what is looked at stays where it is. What is written now stands under the list,
// which its words then never touch. The end follows the composer, on the keyboard and as the box grows, by the same number.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, useWindowDimensions, View, type NativeSyntheticEvent } from "react-native";
import { FlashList, type FlashListRef, type ViewToken } from "@shopify/flash-list";
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useDerivedValue, useSharedValue, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { compactingParts } from "../../../src/ui/harness/lib/compacting-words.js";
import { formatWorkedFor } from "../../../src/ui/harness/lib/labels.js";
import { useDesk } from "../chats/desk";
import { useColors } from "../look/Look";
import { Arc } from "../look/Mark";
import { digits, Words } from "../look/Words";
import type { Going } from "../composer/outbox";
import { useMine } from "../machines/mine";
import { Round } from "../parts/Button";
import { TOP_ROOM } from "../parts/Top";
import { useSays } from "../move/reader";
import { useStore, type Reads } from "../store/store";
import { useFollow } from "./follow";
import { useHere } from "./here";
import { Link } from "./parts";
import type { Turn } from "./reading";
import { Rider, type RiderProps } from "./Rider";
import { ChatRow, gapAfter } from "./ChatRow";
import type { Row } from "./rows";
import type { LiveLine } from "./running";
import { Sent } from "./Sent";
import { Switching } from "./Switching";

const same = <T,>(now: T) => now;
const keyOf = (row: Row) => row.key;
/** Rows of one kind are about as high: by it the list guesses at those it has not drawn. Words are, that are about as long. */
const kindOf = (row: Row) => [row.kind, row.step ? "in work" : "", "open" in row && row.open ? "open" : "", row.kind === "text" ? sizeOf(row.words) : row.kind === "mine" ? sizeOf(row.said.text) : ""].join(" ");
const sizeOf = (words: string) => Math.ceil(Math.log2(1 + words.length / 60));
const render = ({ item }: { item: Row }) => <ChatRow row={item} />;
const Gap = ({ leadingItem, trailingItem }: { leadingItem: Row; trailingItem: Row }) => <View style={{ height: gapAfter(leadingItem, trailingItem) }} />;
/** Work that is on its way to where something was unfolded. */
const comes = (row: Row) => row.kind === "reading" && !row.said.action;
const IN_SIGHT = { itemVisiblePercentThreshold: 1 };
const NONE: readonly Going[] = [];
const [COMES, GOES] = [FadeIn.duration(140), FadeOut.duration(140)];

/**
 * `high`: how much of the page the composer takes, `foot` how much of that it takes at rest. `under`: how much of a
 * keyboard's height the page saves it, `up` how far the composer stands up on it. `after`: what was sent here since, that
 * the chat's own record does not have yet. `end`: what stands under all of it.
 */
export function Transcript({ high, foot: rests, under, up, after: sent = NONE, end }: { high: SharedValue<number>; foot: number; under: number; up?: SharedValue<number>; after?: readonly Going[]; end?: ReactNode }) {
  const { top, bottom } = useSafeAreaInsets();
  const { chat } = useHere();
  const all = useStore(chat.rows, same);
  const { rows, written, gap } = useMemo(() => atComing(all), [all]);
  // One that the turn has is drawn by its run, once that is followed.
  const after = useMemo(() => {
    const told = new Set(all.flatMap((row) => (row.kind === "steer" ? [`${row.turn.runId} ${row.said.id}`] : [])));
    return sent.filter((m) => m.state !== "in" || !told.has(`${m.run} ${m.note}`));
  }, [all, sent]);
  const list = useRef<FlashListRef<Row>>(null);
  // Letters of another size make rows of another height, which a list does not find out by itself.
  const letters = useWindowDimensions().fontScale;
  const { away, heard, leave, onContentInsetChange, hold, opened, take } = useFollow(list);
  const foot = rests + bottom;
  const more = useDerivedValue(() => Math.max(0, high.value - foot));
  // Until it stands at its end, a composer that grows does not move it: it would count from the top.
  const opening = useSharedValue(true);
  const stands = () => requestAnimationFrame(() => {
    opened();
    opening.value = false;
  });
  const room = useMemo(() => ({ paddingHorizontal: 18, paddingTop: top + TOP_ROOM, paddingBottom: foot + 14 }), [top, foot]);
  const scroller = useCallback((props: RiderProps) => <Rider {...props} offset={under} extraContentPadding={more} freeze={opening} onContentInsetChange={onContentInsetChange} />, [under, more, opening, onContentInsetChange]);
  // What was just sent is looked at, wherever the chat was scrolled to.
  const newest = sent.at(-1)?.at ?? 0;
  const looked = useRef(newest);
  useEffect(() => {
    if (newest > looked.current) take();
    looked.current = Math.max(newest, looked.current);
  }, [newest, take]);
  useEffect(() => chat.unfolded.subscribe(() => { if (chat.unfolded.get().mine) hold(() => chat.rows.get().some(comes)); }), [chat, hold]);
  const page = useRef(0);
  const tall = useRef(0);
  /** What stands behind the turns within a screen of sight is read, as on the desktop: come later, it would move what is looked at. */
  const seen = useCallback(({ viewableItems }: { viewableItems: ViewToken<Row>[] }) => {
    const all = chat.rows.get();
    const at = viewableItems.flatMap(({ index }) => (index == null || !all[index] ? [] : [index]));
    if (!at.length) return;
    let [first, last] = [Math.min(...at), Math.max(...at)];
    const top = (i: number) => list.current?.getLayout(i)?.y ?? 0;
    const [from, to] = [top(first) - page.current, top(last) + page.current];
    while (first > 0 && top(first) > from) first--;
    while (last < all.length - 1 && top(last) < to) last++;
    chat.near([...new Set<Turn>(all.slice(first, last + 1).map((row) => row.turn))]);
  }, [chat]);
  // A chat of a few short turns does not fill the page: nothing then nears its start.
  const fill = useCallback(() => {
    if (tall.current && tall.current < page.current && !chat.now.get().older) chat.older();
  }, [chat]);
  const grown = (width: number, height: number) => {
    heard.onContentSizeChange(width, height);
    tall.current = height;
    fill();
  };
  // Nor does a page of turns that were all taken back, which are one line however many: it does not grow by them.
  const earlier = useStore(chat.now, (now) => now.earlier);
  const sought = useStore(chat.sought, same);
  const older = useStore(chat.now, (now) => now.older);
  const tried = useRef<typeof sought>(null);
  // It is read up to the turn that is wanted, and stands there.
  useEffect(() => {
    if (!sought.turn || older === "reading") return;
    const first = rows.findIndex((row) => row.turn.n === sought.turn);
    if (first < 0 && earlier && !(older === "failed" && tried.current === sought)) {
      tried.current = sought;
      return chat.older();
    }
    chat.sought.set({ turn: 0, piece: "" });
    if (first < 0) return;
    const piece = rows.findIndex((row) => row.kind === "piece" && row.turn.n === sought.turn && row.piece.id === sought.piece);
    leave();
    void list.current?.scrollToIndex({ index: Math.max(first, piece), animated: false, viewOffset: -(top + TOP_ROOM + 8) });
  }, [chat, earlier, leave, older, rows, sought, top]);
  const drawn = useRef(rows.length);
  useEffect(() => {
    if (drawn.current === rows.length) fill();
    drawn.current = rows.length;
  }, [earlier]);
  if (!rows.length && !after.length) return <Nothing />;
  return (
    <>
      <FlashList
        key={letters}
        ref={list}
        testID="said"
        data={rows}
        renderItem={render}
        keyExtractor={keyOf}
        getItemType={kindOf}
        ItemSeparatorComponent={Gap}
        contentContainerStyle={room}
        initialScrollIndex={rows.length - 1}
        renderScrollComponent={scroller}
        ListHeaderComponent={<Earlier />}
        ListFooterComponent={<Now written={written} gap={gap} after={after} end={end} />}
        {...heard}
        onLayout={(e: NativeSyntheticEvent<{ layout: { height: number } }>) => { page.current = e.nativeEvent.layout.height; }}
        onContentSizeChange={grown}
        onViewableItemsChanged={seen}
        viewabilityConfig={IN_SIGHT}
        onStartReached={chat.older}
        onStartReachedThreshold={2}
        drawDistance={900}
        onLoad={stands}
      />
      <Down away={away} high={high} up={up} onPress={take} />
    </>
  );
}
/** The rows in the list, and those from what is written now on, with the room before them. */
function atComing(all: readonly Row[]) {
  const at = all.findLastIndex((row) => row.kind === "coming");
  return at < 0 ? { rows: all, written: [], gap: 0 } : { rows: all.slice(0, at), written: all.slice(at), gap: at ? gapAfter(all[at - 1]!, all[at]!) : 0 };
}

/** Back to its end, over the composer, once the chat was scrolled up from there. */
function Down({ away, high, up, onPress }: { away: Reads<{ on: boolean }>; high: SharedValue<number>; up?: SharedValue<number>; onPress: () => void }) {
  const on = useStore(away, (now) => now.on);
  const over = useAnimatedStyle(() => ({ transform: [{ translateY: -high.value - (up?.value ?? 0) }] }));
  return <Animated.View pointerEvents="box-none" style={[styles.down, over]}>{on ? <Animated.View entering={COMES} exiting={GOES}><Round icon="arrowDown" label="To the end" size={38} iconSize={18} onPress={onPress} /></Animated.View> : null}</Animated.View>;
}

/** Over the first turn that is here. As high whatever it says, so that nothing under it moves. */
function Earlier() {
  const c = useColors();
  const { chat } = useHere();
  const older = useStore(chat.now, (now) => now.older);
  const earlier = useStore(chat.now, (now) => now.earlier);
  return (
    <View style={styles.earlier}>
      {older === "failed" ? <Link onPress={chat.older}>The turns before could not be read. Try again</Link>
        : earlier ? <><Arc size={14} color={c.l3} /><Words size={13} tone="l3" style={digits}>{`${earlier.toLocaleString("en-US")} earlier turn${earlier === 1 ? "" : "s"}`}</Words></> : null}
    </View>
  );
}

/** Under the list: what is written now and stands after it, what its agent does, what was sent since, and why nothing newer could be read. */
function Now({ written, gap, after, end }: { written: readonly Row[]; gap: number; after: readonly Going[]; end: ReactNode }) {
  const c = useColors();
  const { agent, chat, key, on } = useHere();
  const running = useDesk((desk) => !!desk.chats[key]?.running);
  const told = useDesk((desk) => desk.told[key]);
  const live = useStore(chat.now, (now) => now.live);
  const why = useStore(chat.now, (now) => now.why);
  const gone = useStore(chat.now, (now) => now.state === "gone");
  const room = useStore(chat.now, (now) => now.rest.compacting);
  const away = useDesk((desk) => !!desk.machines?.find((machine) => machine.id === chat.place.machine)?.away);
  const works = !!live || running;
  // What it asks, and why it failed, is said where that stands.
  useSays(live?.asks ? "" : works ? "Working" : "The turn is over", "then");
  return (
    <>
      {written.map((row, i) => <View key={row.key} style={{ marginTop: i ? gapAfter(written[i - 1]!, row) : gap }}><ChatRow row={row} /></View>)}
      <View style={styles.now}>
        {live ? <Works live={live} /> : room ? <Compacts room={room} /> : null}
        {agent ? null : <Switching />}
        {after.map((m, i) => <Sent key={m.id} m={m} held={after.slice(0, i).some((one) => one.state === "stopped")} />)}
        {!live && !room && (running || after.some((m) => m.state === "taken" && !m.over)) ? (
          <View style={styles.works}><Arc size={15} color={c.blue} /><Words size={14.5} weight={500}>Working</Words><Words size={14.5} tone="l3" style={digits}>{told?.running ? told.fact : ""}</Words></View>
        ) : null}
        {end}
        {gone ? <Words size={13} line={19} tone="l3">{agent ? GONE : `This chat is on ${on} no more. These are the words this phone kept of it.`}</Words>
          : away ? <Words size={13} line={19} tone="l3">{`${on} does not answer. This is how ${agent ? "its work" : "the chat"} stood when it last did.`}</Words>
          : why ? <Link onPress={chat.again}>{`${why}. Try again`}</Link> : null}
      </View>
    </>
  );
}

function useClock() {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const clock = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(clock);
  }, []);
  return now;
}

/** A compaction between its turns, as far as it is. */
function Compacts({ room }: { room: any }) {
  const c = useColors();
  const now = useClock();
  return (
    <View style={styles.works}>
      <Arc size={15} color={c.blue} />
      <Words size={14.5} weight={500}>Compacting</Words>
      <Words size={14.5} tone="l3" numberOfLines={2} style={[digits, styles.does]}>{compactingParts({ ...room, since: room.since ?? now }, now).join(" · ")}</Words>
    </View>
  );
}

/** What the turn that runs does now, and for how long it has: by the desktop's own words (lib/turn-words.js). */
function Works({ live: { asks, state, startedAt, sentAt } }: { live: LiveLine }) {
  const c = useColors();
  const now = useClock();
  return (
    <View style={styles.works}>
      <Arc size={15} color={asks ? c.needs : c.blue} />
      <Words size={14.5} weight={500}>{asks ? "Waiting" : "Working"}</Words>
      <Words size={14.5} tone="l3" numberOfLines={2} style={[digits, styles.does]}>{[formatWorkedFor(Math.max(0, now - startedAt)), state || (sentAt ? "its agent has it" : "")].filter(Boolean).join(" · ")}</Words>
    </View>
  );
}

const GONE = "This agent is gone: it was deleted, or its chat keeps newer ones in its place.";
/** The page before there is a word to show, and why. */
function Nothing() {
  const c = useColors();
  const { agent, chat, on } = useHere();
  const { machine } = chat.place;
  const { state, why } = useStore(chat.now, same);
  const away = useDesk((desk) => !!desk.machines?.find((one) => one.id === machine)?.away);
  const words = state === "gone" ? (agent ? GONE : `This chat is on ${on} no more.`) : state === "there" ? "Nothing was said here yet." : away ? `${on} does not answer. What was said here is read once it does.` : why ? `${why}.` : "";
  return (
    <View style={styles.nothing}>
      {words ? <Words says tone="l2" line={22} style={styles.middle}>{words}</Words> : <Arc size={22} width={2} color={c.l3} label="Reading" />}
      {why && !away ? <Link onPress={chat.again}>Try again</Link> : null}
    </View>
  );
}


const styles = StyleSheet.create({
  earlier: { minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9 },
  now: { gap: 12, paddingTop: 12 },
  works: { flexDirection: "row", alignItems: "center", gap: 9, minHeight: 32 },
  does: { flex: 1, minWidth: 0 },
  down: { position: "absolute", right: 16, bottom: 12 },
  nothing: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14, paddingHorizontal: 44 },
  middle: { textAlign: "center" },
});
