// Under the thumb, over the first two pages: where you are, search, a new chat.
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import type { IconName } from "../look/shapes";
import { soft } from "../look/colors";
import { Words } from "../look/Words";
import { usePages } from "../move/Pages";
import { Count, Round } from "./Button";
import { Press } from "./Press";

/** As wide as the design has a tab, and as a narrow phone leaves it: under `BARE` its words stand alone. */
const TAB = 108;
const BARE = 88;
const ROUND = 56;
const SIDE = 14;
const GAP = 10;
const INSIDE = 5;
/** What the dock covers at the foot of a page, above the phone's own edge: what scrolls under it ends this much higher. */
export const DOCK_ROOM = 96;

export function Dock({ needs, onSearch, onNew }: { needs: number; onSearch: () => void; onNew: () => void }) {
  const c = useColors();
  const { bottom, left, right } = useSafeAreaInsets();
  const { at, here, go } = usePages();
  const { width } = useWindowDimensions();
  const tabWide = Math.min(TAB, (width - left - right - (SIDE + GAP + ROUND + INSIDE) * 2) / 2);
  // The thumb is the pages' own place, so it moves with the finger and not after it.
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: Math.max(0, Math.min(1, at.value)) * tabWide }] }));
  const tab = (page: number, name: string, icon: IconName, count = 0) => (
    <Press key={name} label={count ? `${name}, ${count} waiting for you` : name} state={{ selected: here === page }} onPress={() => go(page)} lit="transparent" style={[styles.tab, { width: tabWide }]}>
      {tabWide < BARE ? null : <Icon name={icon} size={20} color={here === page ? c.l1 : c.l2} />}
      <Words size={14.5} numberOfLines={1} weight={600} tone={here === page ? "l1" : "l2"} maxFontSizeMultiplier={1.15}>{name}</Words>
      {count ? <Count n={count} /> : null}
    </Press>
  );
  return (
    <View pointerEvents="box-none" style={[styles.dock, { paddingBottom: Math.max(bottom, 14) + 8 }]}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundImage: `linear-gradient(180deg, ${soft(c.bar, 0)}, ${c.bar} 78%)` }]} />
      <View accessibilityRole="tablist" style={[styles.tabs, { backgroundColor: c.glass, borderColor: c.hair, boxShadow: c.lift }]}>
        <Animated.View style={[styles.thumb, { width: tabWide, backgroundColor: c.ctl2 }, thumb]} />
        {tab(0, "Inbox", "inbox", needs)}
        {tab(1, "Chats", "messagesSquare")}
      </View>
      <Round icon="search" label="Search" onPress={onSearch} size={ROUND} iconSize={22} />
      <Round icon="messageCirclePlus" label="New chat" onPress={onNew} size={ROUND} iconSize={25} primary style={styles.end} />
    </View>
  );
}

const styles = StyleSheet.create({
  dock: { paddingTop: 26, paddingHorizontal: SIDE, flexDirection: "row", alignItems: "center", gap: GAP },
  tabs: { flexDirection: "row", height: 56, padding: 4, borderRadius: 28, borderWidth: 1 },
  thumb: { position: "absolute", left: 4, top: 4, bottom: 4, borderRadius: 23 },
  tab: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, borderRadius: 23 },
  end: { marginLeft: "auto" },
});
