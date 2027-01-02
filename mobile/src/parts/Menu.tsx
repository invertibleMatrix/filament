// The menu a held row opens, and the one a button opens. The row stays where it is and a copy of it lifts out of the
// list, so the menu's chat is the one that was held, whatever the list does meanwhile.
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { ScrollView } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { soft, type Tone } from "../look/colors";
import type { IconName } from "../look/shapes";
import { Words } from "../look/Words";
import { useBack } from "../move/back";
import { Under } from "../move/covered";
import { Front } from "../move/reader";
import { SPRING } from "../move/settle";
import { LIP, MENU, menuRoom, placeMenu, type Place, type Rect } from "./place";
import { Press } from "./Press";
import { Toggle } from "./Toggle";

export type MenuItem =
  | { type: "separator" }
  | { type: "label"; label: string }
  | {
      type?: undefined; label: string; icon?: IconName; /** The icon's color, where it is somebody's own. */ tone?: Tone; desc?: string; disabled?: boolean; bad?: boolean; onPress: () => void;
      /** One of several: the one that holds wears a check. `on`: a switch. Either leaves the menu open. */
      picked?: boolean; on?: boolean;
    };
type Asked = { at: Rect; body: ReactNode; lift?: ReactNode };
type Menus = { open: (menu: Asked) => void; close: () => void };
const Current = createContext<Menus | null>(null);
const Open = createContext(false);

export function useMenu() {
  const menus = use(Current);
  if (!menus) throw new Error("No place for a menu around this");
  return menus;
}
/** Whether a menu lies over everything: what is under it keeps still. */
export const useMenuOpen = () => use(Open);

/** Where something stands on the screen. */
export function rectOf(node: View | null): Rect {
  const at = (node as unknown as { getBoundingClientRect?: () => DOMRect } | null)?.getBoundingClientRect?.();
  return at ? { x: at.x, y: at.y, w: at.width, h: at.height } : { x: 0, y: 0, w: 0, h: 0 };
}

export function MenuProvider({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState<(Asked & { id: number }) | null>(null);
  const [going, setGoing] = useState(false);
  const next = useRef(0);
  const open = useCallback((asked: Asked) => {
    setMenu({ ...asked, id: ++next.current });
    setGoing(false);
  }, []);
  const close = useCallback(() => setGoing(true), []);
  const gone = useCallback((id: number) => setMenu((now) => (now?.id === id ? null : now)), []);
  const isOpen = !!menu && !going;
  useBack(isOpen, () => {
    close();
    return true;
  });
  const menus = useMemo(() => ({ open, close }), [open, close]);
  return (
    <Current value={menus}>
      <Open value={isOpen}><Under covered={isOpen}>{children}</Under></Open>
      {menu ? <Over key={menu.id} {...menu} going={going} onClose={close} onGone={gone} /> : null}
    </Current>
  );
}

const DIM = 0.72;

function Over({ id, at, body, lift, going, onClose, onGone }: Asked & { id: number; going: boolean; onClose: () => void; onGone: (id: number) => void }) {
  const c = useColors();
  const { width, height } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const room = useMemo(() => ({ w: width, top: inset.top + 8, bottom: height - Math.max(inset.bottom, 14) - 12 }), [width, height, inset.top, inset.bottom]);
  const lifts = !!lift;
  const [place, setPlace] = useState<Place | null>(null);
  const shown = useSharedValue(0);
  const seen = useSharedValue(0);
  const out = useSharedValue(false);

  // How high the menu is is known once it is laid out. Until then it is there and cannot be seen.
  const laid = (high: number) => {
    if (place) return;
    setPlace(placeMenu(at, high, room, lifts));
    shown.value = withSpring(1, SPRING);
    seen.value = withTiming(1, { duration: 160 });
  };
  useEffect(() => {
    if (!going) return;
    out.value = true;
    shown.value = withSpring(0, SPRING);
    seen.value = withTiming(0, { duration: 170 }, () => scheduleOnRN(onGone, id));
  }, [going, id, onGone, out, seen, shown]);

  const dim = useAnimatedStyle(() => ({ opacity: seen.value }));
  const grow = useAnimatedStyle(() => ({ opacity: seen.value, transform: [{ scale: out.value ? 0.88 + 0.12 * shown.value : 0.72 + 0.28 * shown.value }] }));
  const to = place ? place.row - (at.y - LIP) : 0;
  const rise = useAnimatedStyle(() => ({ opacity: out.value ? seen.value : 1, transform: [{ translateY: shown.value * to }] }));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={going ? "none" : "auto"} accessibilityViewIsModal onAccessibilityEscape={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, dim, lifts ? { backgroundColor: soft(c.bar, DIM) } : null]}>
        <Press label="Close the menu" lit="transparent" onPress={onClose} style={StyleSheet.absoluteFill} />
      </Animated.View>
      {lift ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.lift, { left: Math.max(8, at.x), top: at.y - LIP, width: Math.min(at.w, width - 16), backgroundColor: c.panel, borderColor: c.hair, boxShadow: c.lift }, rise]}
        >
          {lift}
        </Animated.View>
      ) : null}
      <Animated.View
        testID="menu"
        accessibilityRole="menu"
        onLayout={(e) => laid(e.nativeEvent.layout.height)}
        style={[styles.menu, {
          width: Math.min(MENU.width, width - MENU.side * 2), left: place?.x ?? 0, top: place?.y ?? 0, maxHeight: place?.max ?? menuRoom(at, room, lifts),
          backgroundColor: c.sheet, borderColor: c.hair2, boxShadow: `inset 0 1px 0 ${c.edge}, ${c.lift}`,
          transformOrigin: place ? [place.from.x, place.from.bottom ? "100%" : 0, 0] : undefined,
        }, grow]}
      >
        <ScrollView bounces={false} showsVerticalScrollIndicator={false} style={styles.scroll} contentContainerStyle={styles.body}><Front here={!going} passing>{body}</Front></ScrollView>
      </Animated.View>
    </View>
  );
}

/** A menu's items, down it. */
export function MenuItems({ items }: { items: readonly MenuItem[] }) {
  return items.map((item, i) => <Item key={i} item={item} />);
}

function Item({ item }: { item: MenuItem }) {
  const c = useColors();
  const { close } = useMenu();
  if (item.type === "separator") return <View style={[styles.line, { backgroundColor: c.hair }]} />;
  if (item.type === "label") return <Words size={12.5} weight={600} tone="l3" style={styles.label}>{item.label}</Words>;
  const { label, icon, tone, desc, disabled, bad, picked, on, onPress } = item;
  const stays = picked !== undefined || on !== undefined;
  const color = bad ? c.red : c.l1;
  return (
    <Press
      disabled={disabled}
      label={desc ? `${label}, ${desc}` : label}
      state={on !== undefined ? { checked: on } : picked !== undefined ? { selected: picked } : undefined}
      onPress={() => {
        if (!stays) close();
        onPress();
      }}
      style={[styles.item, disabled ? styles.off : null]}
    >
      {icon ? <Icon name={icon} size={19} color={bad ? c.red : tone ? c[tone] : c.l2} /> : null}
      <View style={styles.grow}>
        <Words color={color}>{label}</Words>
        {desc ? <Words size={12.5} tone="l2" line={16.5}>{desc}</Words> : null}
      </View>
      {picked ? <Icon name="check" size={18} color={c.blue} /> : null}
      {on !== undefined ? <Toggle on={on} /> : null}
    </Press>
  );
}

/** The four most used, side by side over the rest. */
export function MenuTop({ items }: { items: readonly { label: string; icon: IconName; disabled?: boolean; onPress: () => void }[] }) {
  const c = useColors();
  const { close } = useMenu();
  return (
    <View style={styles.quick}>
      {items.map(({ label, icon, disabled, onPress }) => (
        <Press key={label} sinks disabled={disabled} onPress={() => { close(); onPress(); }} style={[styles.fast, { backgroundColor: c.ctl }, disabled ? styles.off : null]}>
          <Icon name={icon} size={20} />
          <Words size={12} weight={500} numberOfLines={1} maxFontSizeMultiplier={1.2}>{label}</Words>
        </Press>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  lift: { position: "absolute", borderRadius: 17, borderWidth: StyleSheet.hairlineWidth, paddingVertical: LIP },
  menu: { position: "absolute", borderRadius: 24, borderWidth: 1, overflow: "hidden" },
  scroll: { flexGrow: 0 },
  body: { padding: 7 },
  item: { flexDirection: "row", alignItems: "center", gap: 13, minHeight: 44, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 17 },
  off: { opacity: 0.45 },
  grow: { flex: 1, minWidth: 0 },
  line: { height: 1, marginVertical: 6, marginHorizontal: 12 },
  label: { paddingTop: 9, paddingHorizontal: 12, paddingBottom: 4 },
  quick: { flexDirection: "row", gap: 5, paddingHorizontal: 1, paddingTop: 1, paddingBottom: 5 },
  fast: { flex: 1, height: 62, borderRadius: 17, alignItems: "center", justifyContent: "center", gap: 5 },
});
