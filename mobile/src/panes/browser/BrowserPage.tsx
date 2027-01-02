// A chat's browser, whole, over its chat: where the page is and how to go elsewhere, the page live under the fingers, who
// has it now, and the keys a page is worked with. Its rules and words are the desktop's (lib/browser-words.js).
import { useEffect, useRef, useState } from "react";
import { Linking, StyleSheet, TextInput, View } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, withSequence, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CastView } from "../../../modules/filament-transport";
import { drives, lineOf, PAGE_SIZES, sizeWords } from "../../../../src/ui/harness/lib/browser-words.js";
import { chatKey } from "../../../../src/ui/rules/family.js";
import type { Place } from "../../acts/changes";
import { Foot, SureSheet } from "../../acts/sheets";
import { useDesk, useLists } from "../../chats/desk";
import { Icon } from "../../look/Icon";
import { useLook } from "../../look/Look";
import { Arc, makerOf, Mark, type Maker } from "../../look/Mark";
import type { IconName } from "../../look/shapes";
import { digits, face, Words } from "../../look/Words";
import { useMine } from "../../machines/mine";
import { useDeep } from "../../move/Deep";
import { say } from "../../move/reader";
import { Button, Round } from "../../parts/Button";
import { doneTap, pickTap } from "../../parts/feel";
import { Item, Line, Well } from "../../parts/Group";
import { MenuItems, rectOf, useMenu, type MenuItem } from "../../parts/Menu";
import { Press } from "../../parts/Press";
import { Sheet, SheetScroll, useSheet } from "../../parts/Sheet";
import { useToast } from "../../parts/Toast";
import { useStore } from "../../store/store";
import { createBrowser, type Browser, type Tab } from "./browser";
import type { Size } from "./look";
import { ROW, Typing, type Keyboard, type RowKey } from "../keyboard/Typing";
import { keyboardOf, keyPress, textIn, typed } from "./keys";
import { Screen } from "./Screen";

const KEYS: readonly RowKey[] = [
  { key: "Escape", label: "esc" }, { key: "Tab", label: "tab" }, { key: "Left", label: "Left", icon: "arrowLeft" }, { key: "Up", label: "Up", icon: "arrowUp" },
  { key: "Down", label: "Down", icon: "arrowDown" }, { key: "Right", label: "Right", icon: "arrowRight" }, { key: "Enter", label: "return" }, { key: "Paste", label: "paste" },
];

const SIZE_ICONS: Record<string, IconName> = { desktop: "monitor", laptop: "laptop", tablet: "smartphone", phone: "smartphone" };
const isWeb = (url: string) => /^https?:/i.test(url);
/** An address that leads to that machine alone: on the phone it would be the phone's own. */
const isThere = (url: string) => /^https?:\/\/(localhost|127\.|\[::1\]|[^/]+\.localhost)/i.test(url);
/** An address as its page is called by: its site, and the path after it. */
const shortOf = (url: string) => (url === "about:blank" ? "" : url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""));
/** The room a page may have, as its machine takes it. */
const fitOf = ({ width, height }: Size): Size => ({ width: Math.round(Math.max(320, Math.min(2560, width))), height: Math.round(Math.max(320, Math.min(1600, height))) });

export function BrowserPage({ place }: { place: Place }) {
  const { chats, send, wire } = useMine();
  const key = chatKey(place.machine, place.chain);
  const row = useDesk((desk) => desk.chats[key]);
  const working = useRef(false);
  working.current = !!row?.running;
  const [browser] = useState(() => createBrowser({ place, line: () => wire.at(place.machine), send, working: () => working.current, draws: !!CastView }));
  useEffect(() => {
    browser.start();
    return () => {
      browser.stop();
      // A page opened here stands over the chat's box from now on.
      chats.at(key)?.beside.look("browser");
    };
  }, [browser, chats, key]);
  return <Shown browser={browser} place={place} title={row?.title ?? "its chat"} working={working.current} maker={makerOf(row?.on ?? null)} />;
}

function Shown({ browser, place, title, working, maker }: { browser: Browser; place: Place; title: string; working: boolean; maker: Maker }) {
  const { c, dark } = useLook();
  const { top, bottom } = useSafeAreaInsets();
  const { close } = useDeep();
  const { open } = useSheet();
  const menu = useMenu();
  const say = useToast();
  const { acts } = useLists();
  const more = useRef<View>(null);
  const keyboard = useRef<Keyboard>(null);
  const on = useDesk((desk) => desk.machines?.find(({ id }) => id === place.machine)?.name) ?? "its computer";
  const now = useStore(browser.now, (now) => now);
  const { st } = now;
  const tab = st?.tabs.find(({ shown }) => shown) ?? null;
  const url = tab?.url ?? "";
  const driven = drives(st, working, Date.now());
  const live = now.on && now.drawn?.tab === tab?.id;
  const [room, setRoom] = useState<Size>({ width: 0, height: 0 });
  const [foot, setFoot] = useState(0);
  const does = (what: { act: string } & Record<string, unknown>, then = () => {}) => void browser.act(what).then((why) => (why ? say(why) : then()));

  const { height, progress } = useReanimatedKeyboardAnimation();
  const writes = useSharedValue(false);
  const covered = useDerivedValue(() => (writes.value ? Math.max(0, -height.value + ROW * progress.value - foot) : 0));

  const [to, setTo] = useState<string | null>(null);
  const goes = () => {
    const where = to?.trim() ?? "";
    setTo(null);
    if (where && where !== url) does({ act: "navigate", url: where });
  };
  const size = (how: object) => does({ act: "size", ...how }, pickTap);
  const sizes = () => open(
    <Sheet title="The page's size" sub="It lays itself out at it, and the agent is told">
      <SizeList tab={tab} room={fitOf(room)} onPick={size} />
    </Sheet>,
  );
  const items = (): MenuItem[] => [
    { type: "label", label: "It may act on" },
    ...(st?.sites.length ? st.sites.map((site): MenuItem => ({ icon: "globe", label: site, desc: "Forget: it asks again before it acts there", onPress: () => does({ act: "forbid", site }) })) : [{ label: "No site yet: it asks before it first acts on one", disabled: true, onPress: () => {} }]),
    { type: "separator" },
    ...(isWeb(url) ? [{ icon: "copy" as const, label: "Copy its address", onPress: () => acts.copy(url, "The address") }] : []),
    ...(isWeb(url) && !isThere(url) ? [{ icon: "externalLink" as const, label: "Open it in this phone's browser", onPress: () => void Linking.openURL(url).catch(() => {}) }] : []),
    { icon: "maximize", label: "The page's size", desc: tab?.size ? sizeWords(tab.size) : undefined, disabled: !tab, onPress: sizes },
    { icon: "trash2", label: "Clear the browser's data…", bad: true, disabled: !st?.available, onPress: () => open(
      <SureSheet title="Clear the browser's data?" sub={`On ${on}`} read={async () => "Every chat's browser loses its sign-ins, cookies and what sites kept. The pages open stay open."} yes="Clear" onYes={() => does({ act: "clear" })} />,
    ) },
  ];
  const words = browser.viewOnly ? now.why : !st ? now.why || "" : !st.available || !tab ? lineOf(st, { inApp: false }) : !live && now.off ? now.off : "";
  const acting = !browser.viewOnly && !!st?.available;
  return (
    <View testID="browser" style={styles.whole}>
      <View style={[styles.head, { paddingTop: top + 4, borderBottomColor: c.hair }]}>
        <Round icon="chevronLeft" label="Back" onPress={close} />
        <View style={[styles.at, { backgroundColor: c.ctl }]}>
          {to === null ? (
            <Press label={url ? `${shortOf(url) || "A new page"}, on ${on}. Go to another address` : "Go to an address"} disabled={!acting} onPress={() => setTo(url === "about:blank" ? "" : url)} style={styles.address}>
              <Icon name={/^https:/i.test(url) ? "lock" : "globe"} size={14} color={c.l3} />
              <Words size={14.5} numberOfLines={1} style={styles.fill}>{shortOf(url) || "Go to an address"}<Words size={14.5} tone="l3">{`  on ${on}`}</Words></Words>
            </Press>
          ) : (
            <TextInput
              autoFocus selectTextOnFocus value={to} onChangeText={setTo} onSubmitEditing={goes} onBlur={() => setTo(null)}
              accessibilityLabel="Address" placeholder="An address" placeholderTextColor={c.l3} selectionColor={c.blue} keyboardAppearance={dark ? "dark" : "light"}
              keyboardType="url" autoCapitalize="none" autoCorrect={false} returnKeyType="go" style={[face(), styles.write, { color: c.l1 }]}
            />
          )}
          {tab && to === null ? <Press sinks label="Load it again" disabled={!acting} onPress={() => does({ act: "reload" })} style={styles.reload}><Icon name="refreshCw" size={16} color={c.l2} /></Press> : null}
        </View>
        {browser.viewOnly ? null : <Round ref={more} icon="ellipsis" label="More" onPress={() => menu.open({ at: rectOf(more.current), body: <MenuItems items={items()} /> })} />}
      </View>
      {now.why && st ? <View style={[styles.band, { backgroundColor: c.fill }]}><Words says size={13} tone="l2" numberOfLines={2}>{now.why}</Words></View> : null}
      <Screen browser={browser} covered={covered} onRoom={setRoom} label={tab ? `The page ${tab.title || shortOf(url)}, live` : "No page"}>
        {words || !live ? (
          <View style={[styles.over, { backgroundColor: c.bar }]}>
            {words ? <Words says tone="l2" line={22} style={styles.middle}>{words}</Words> : <><Arc size={22} color={c.l3} /><Words says size={14} tone="l3">{st ? "The page is coming…" : "Reading the chat's browser…"}</Words></>}
            {acting && !tab ? <Button small icon="plus" onPress={() => setTo("")}>Go to an address</Button> : null}
          </View>
        ) : null}
        {live && !words && acting && now.drawn && (now.drawn.height / now.drawn.width) * room.width < room.height * 0.62 ? (
          <View style={styles.fits}><Button small icon="smartphone" onPress={() => size(fitOf(room))}>Fit the page to this phone</Button></View>
        ) : null}
        {tab && acting && !words ? <Own who={st?.busy?.by || tab.by || "The agent"} busy={st?.busy?.words ?? ""} taken={!!st?.taken} driven={driven} kept={now.kept} maker={maker} onTake={() => does({ act: "take" }, doneTap)} onGive={() => does({ act: "give" }, doneTap)} /> : null}
      </Screen>
      <View onLayout={(e) => setFoot(e.nativeEvent.layout.height)} style={[styles.foot, { paddingBottom: Math.max(bottom, 10), borderTopColor: c.hair }]}>
        <Key icon="chevronLeft" label="The page before" disabled={!acting || !tab} onPress={() => does({ act: "back" })} />
        <Key icon="chevronRight" label="The page after" disabled={!acting || !tab} onPress={() => does({ act: "forward" })} />
        <Key icon="keyboard" label="Write in the page" disabled={!acting || !tab} onPress={() => keyboard.current?.toggle()} />
        <Key icon={SIZE_ICONS[PAGE_SIZES.find(({ width }) => width === tab?.size?.width)?.name ?? "phone"]!} label="The page's size" disabled={!acting || !tab} onPress={sizes} />
        <Key icon="layers" label={`Tabs, ${st?.tabs.length ?? 0} open`} disabled={!acting} count={st?.tabs.length} onPress={() => open(<Tabs browser={browser} onDo={does} />)} />
      </View>
      <Typing
        ref={keyboard} testID="browser-typed" label="What you write goes into the page" keys={KEYS} field={now.field} kind={keyboardOf(now.field.kind)}
        writes={{ typed: (was, is) => browser.write(typed(was, is)), key: (name) => void browser.write(keyPress(name)), paste: (text) => void browser.write(textIn(text)) }}
        onUp={(up) => { writes.value = up; }}
      />
    </View>
  );
}

/** Who has the page now, and the button that changes it. It moves as the person presses a page that an agent works on. */
function Own({ who, busy, taken, driven, kept, maker, onTake, onGive }: { who: string; busy: string; taken: boolean; driven: boolean; kept: number; maker: Maker; onTake: () => void; onGive: () => void }) {
  const shift = useSharedValue(0);
  useEffect(() => {
    if (!kept) return;
    pickTap();
    say("The agent is using this page. Take over to press it");
    shift.value = withSequence(withTiming(-7, { duration: 55 }), withTiming(6, { duration: 75 }), withTiming(0, { duration: 90 }));
  }, [kept, shift]);
  const moves = useAnimatedStyle(() => ({ transform: [{ translateX: shift.value }] }));
  if (!taken && !driven) return null;
  return (
    <Animated.View testID="browser-own" style={[styles.own, moves]}>
      {taken ? <Icon name="hand" size={17} color="#fff" /> : <Mark maker={maker} size={19} running color="#fff" />}
      <View style={styles.fill}>
        <Words says size={14} weight={600} color="#fff" numberOfLines={1}>{taken ? "You have this page" : `${who} is using this page`}</Words>
        {busy || taken ? <Words size={12.5} color="rgba(255,255,255,0.7)" numberOfLines={1}>{taken ? "The agent waits until you give it back" : busy}</Words> : null}
      </View>
      <Press sinks onPress={taken ? onGive : onTake} lit="rgba(255,255,255,0.14)" style={styles.take}><Words size={13.5} weight={600} color="#fff">{taken ? "Give back" : "Take over"}</Words></Press>
    </Animated.View>
  );
}

function Key({ icon, label, count, disabled, onPress }: { icon: IconName; label: string; count?: number; disabled?: boolean; onPress: () => void }) {
  const { c } = useLook();
  return (
    <Press sinks label={label} disabled={disabled} onPress={onPress} style={[styles.key, disabled ? styles.faint : null]}>
      <Icon name={icon} size={21} color={c.l1} />
      {count ? <Words size={12.5} weight={600} tone="l2" style={digits}>{count}</Words> : null}
    </Press>
  );
}

/** The sizes a page may have: as wide and high as this phone shows it, the desktop's, or one of their own. */
function SizeList({ tab, room, onPick }: { tab: Tab | null; room: Size; onPick: (how: object) => void }) {
  const { close } = useSheet();
  const own = tab?.size ?? room;
  const [[width, height], set] = useState([String(own.width), String(own.height)]);
  const is = (size: Size) => own.width === size.width && own.height === size.height;
  const pick = (how: object) => {
    close();
    onPick(how);
  };
  const numbers = { width: Number(width), height: Number(height) };
  const may = numbers.width >= 320 && numbers.width <= 2560 && numbers.height >= 320 && numbers.height <= 1600;
  return (
    <SheetScroll>
      <Well>
        <Item title="Fit this phone" sub={sizeWords(room)} lead={<Icon name="smartphone" size={19} />} picked={is(room)} onPress={() => pick(room)} />
        {PAGE_SIZES.map((size) => <Item key={size.name} title={size.label} sub={sizeWords(size)} lead={<Icon name={SIZE_ICONS[size.name]!} size={19} />} picked={is(size)} onPress={() => pick({ size: size.name })} />)}
      </Well>
      <View style={styles.sizes}>
        <View style={styles.fill}><Well><Line label="Width, 320 to 2560" value={width} onChange={(words) => set([words, height])} plain most={4} /></Well></View>
        <View style={styles.fill}><Well><Line label="Height, 320 to 1600" value={height} onChange={(words) => set([width, words])} plain most={4} /></Well></View>
      </View>
      <Foot><Button grow disabled={!may} onPress={() => pick(numbers)}>Set that size</Button></Foot>
    </SheetScroll>
  );
}

function Tabs({ browser, onDo }: { browser: Browser; onDo: (what: { act: string } & Record<string, unknown>) => void }) {
  const { c } = useLook();
  const { close } = useSheet();
  const tabs = useStore(browser.now, ({ st }) => st?.tabs) ?? [];
  const show = (what: { act: string } & Record<string, unknown>) => {
    close();
    onDo(what);
  };
  return (
    <Sheet title="Tabs" sub={tabs.length ? `${tabs.length} open` : "None is open"}>
      <SheetScroll>
        {tabs.length ? (
          <Well>
            {tabs.map((tab) => (
              <View key={tab.id} style={styles.tab}>
                <View style={styles.fill}><Item title={tab.title || shortOf(tab.url) || "A new page"} sub={[tab.by, shortOf(tab.url)].filter(Boolean).join(" · ")} picked={tab.shown} onPress={() => show({ act: "select", tab: tab.id })} /></View>
                <Press label={`Close ${tab.title || shortOf(tab.url) || "the new page"}`} onPress={() => onDo({ act: "close", tab: tab.id })} style={styles.shut}><Icon name="x" size={17} color={c.l3} /></Press>
              </View>
            ))}
          </Well>
        ) : null}
        <Foot><Button grow icon="plus" onPress={() => show({ act: "new" })}>New tab</Button></Foot>
      </SheetScroll>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  head: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingBottom: 8, borderBottomWidth: 1 },
  at: { flex: 1, minWidth: 0, minHeight: 42, borderRadius: 21, flexDirection: "row", alignItems: "center", overflow: "hidden" },
  address: { flex: 1, minWidth: 0, minHeight: 42, flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 14, paddingRight: 6 },
  write: { flex: 1, minHeight: 42, paddingHorizontal: 15, paddingVertical: 0, fontSize: 15 },
  reload: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  fill: { flex: 1, minWidth: 0 },
  band: { paddingHorizontal: 16, paddingVertical: 7 },
  over: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 14, padding: 40 },
  middle: { textAlign: "center" },
  fits: { position: "absolute", left: 0, right: 0, bottom: 84, alignItems: "center" },
  own: { position: "absolute", left: 10, right: 10, bottom: 10, minHeight: 50, flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 15, paddingRight: 7, paddingVertical: 7, borderRadius: 25, backgroundColor: "rgba(28,28,32,0.94)", borderWidth: 1, borderColor: "rgba(255,255,255,0.12)" },
  take: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.18)" },
  foot: { flexDirection: "row", justifyContent: "space-around", paddingTop: 5, paddingHorizontal: 8, borderTopWidth: 1 },
  key: { minWidth: 54, minHeight: 44, borderRadius: 14, flexDirection: "row", gap: 5, alignItems: "center", justifyContent: "center" },
  faint: { opacity: 0.35 },
  sizes: { flexDirection: "row", gap: 10, marginTop: 12 },
  tab: { flexDirection: "row", alignItems: "center" },
  shut: { width: 46, height: 46, borderRadius: 14, alignItems: "center", justifyContent: "center" },
});
