// The terminals of a chat's machine, whole over the chat: one of them live under the phone's own keyboard, with the keys
// it has not in a row over it. Each runs on over there when this is left, and is closed by the person alone.
import * as Clipboard from "expo-clipboard";
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PageView } from "../../../modules/filament-transport";
import { placeName } from "../../../../src/ui/harness/lib/labels.js";
import { chatKey } from "../../../../src/ui/rules/family.js";
import type { Place } from "../../acts/changes";
import { SureSheet } from "../../acts/sheets";
import { useDesk, useLists } from "../../chats/desk";
import { useLook } from "../../look/Look";
import { Arc } from "../../look/Mark";
import { Words } from "../../look/Words";
import { useMine } from "../../machines/mine";
import { EDGE, useDeep } from "../../move/Deep";
import { useReader } from "../../move/reader";
import { Button, Round } from "../../parts/Button";
import { MenuItems, rectOf, useMenu, type MenuItem } from "../../parts/Menu";
import { Press } from "../../parts/Press";
import { useSheet } from "../../parts/Sheet";
import { useToast } from "../../parts/Toast";
import { useStore } from "../../store/store";
import { ROW, Typing, type Field, type Keyboard, type RowKey } from "../keyboard/Typing";
import { keyBytes, pasteBytes, runsOf, typedBytes } from "./keys";
import { cellsIn, engineOf, LETTERS, lookOf, pageOf, type Engine } from "./page";
import { createTerminal, type Row } from "./terminal";
import { namesOf, useTerminals } from "./terminals";

const KEYS: readonly RowKey[] = [
  { key: "Escape", label: "esc" }, { key: "Tab", label: "tab" }, { key: "Ctrl", label: "ctrl" }, { key: "Interrupt", label: "^C" }, { key: "Paste", label: "paste" },
  { key: "Up", label: "Up", icon: "arrowUp" }, { key: "Down", label: "Down", icon: "arrowDown" }, { key: "Left", label: "Left", icon: "arrowLeft" }, { key: "Right", label: "Right", icon: "arrowRight" },
  { key: "|", label: "|" }, { key: "/", label: "/" }, { key: "~", label: "~" }, { key: "-", label: "-" },
  { key: "Home", label: "home" }, { key: "End", label: "end" }, { key: "PageUp", label: "pgup" }, { key: "PageDown", label: "pgdn" },
];
/** Always the same one, and no prose: the keyboard mends nothing in it. */
const FIELD: Field = { kind: "", n: 0 };
/** What its name and its buttons take. */
const HEAD = 52;
/** How large its letters are, until the app is begun anew. */
let letters = LETTERS.first;

export function TerminalPage({ place: { machine, chain } }: { place: Place }) {
  const { c } = useLook();
  const { chats, wire } = useMine();
  const { top, bottom, left, right } = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { close } = useDeep();
  const { open } = useSheet();
  const menu = useMenu();
  const say = useToast();
  const { acts } = useLists();
  const more = useRef<View>(null);
  const shows = useRef<Shows>(null);
  const on = useDesk((desk) => desk.machines?.find(({ id }) => id === machine)?.name) ?? "its computer";
  const viewOnly = wire.at(machine)?.machine().scope !== "full";
  const not = viewOnly ? "This phone may only look at this computer: it opens no terminal there." : !PageView ? "This phone cannot show a terminal yet. It opens on the computer." : "";
  const { rows, why, look, ...does } = useTerminals(machine, !not);
  const folder = chats.at(chatKey(machine, chain))?.folder() ?? "";
  const [picked, pick] = useState("");
  const [opens, setOpens] = useState(false);
  /** The ones in this phone's size, those it opened from the start. */
  const own = useRef(new Set<string>());
  const names = useMemo(() => namesOf(rows ?? []), [rows]);
  const row = rows?.find(({ id }) => id === picked) ?? rows?.at(-1);
  const name = row ? names[rows!.indexOf(row)]! : "Terminal";

  const begin = async () => {
    if (!folder) return say("Choose the chat's folder first: the terminal works there");
    setOpens(true);
    try {
      const made = await does.open(folder, cellsIn(width - left - right, height - top - bottom - HEAD - ROW, letters));
      own.current.add(made.id);
      pick(made.id);
    } catch (why) {
      say((why as Error).message);
    }
    setOpens(false);
  };
  const end = (row: Row, name: string) => {
    const shut = () => void does.close(row.id).catch((why: Error) => say(why.message));
    if (row.exited) return shut();
    open(<SureSheet title={`Close ${name}?`} sub={`On ${on}`} read={async () => "What runs in it stops, and what it printed goes."} yes="Close" icon="x" onYes={shut} />);
  };
  const larger = (by: number) => {
    letters = Math.max(LETTERS.least, Math.min(LETTERS.most, letters + by));
    shows.current?.letters();
  };
  const items = (row: Row): MenuItem[] => [
    { type: "label", label: row.cwd },
    { icon: "clipboardPaste", label: "Paste", onPress: () => void shows.current?.paste() },
    { icon: "textSelect", label: "Choose text", desc: "Its lines lie still, to be copied from", onPress: () => shows.current?.choose() },
    { icon: "copy", label: "Copy what it shows", onPress: () => shows.current?.read() },
    { type: "separator" },
    { icon: "zoomIn", label: "Larger letters", disabled: letters >= LETTERS.most, onPress: () => larger(1) },
    { icon: "zoomOut", label: "Smaller letters", disabled: letters <= LETTERS.least, onPress: () => larger(-1) },
    { type: "separator" },
    { icon: "x", label: row.exited ? "Close it" : "Close this terminal…", bad: true, onPress: () => end(row, name) },
  ];
  return (
    <View testID="terminal" style={[styles.whole, { backgroundColor: c.bg }]}>
      <View style={[styles.head, { paddingTop: top + 4, borderBottomColor: c.hair }]}>
        <Round icon="chevronLeft" label="Back" onPress={close} />
        <View style={styles.fill}>
          <Words accessibilityRole="header" size={16} weight={600} line={21} numberOfLines={1}>{name}</Words>
          <Words size={12.5} tone="l2" line={17} numberOfLines={1}>{`On ${on}`}</Words>
        </View>
        {row ? <Round icon="plus" label="New terminal" onPress={() => void begin()} /> : null}
        {row ? <Round ref={more} icon="ellipsis" label="More" onPress={() => menu.open({ at: rectOf(more.current), body: <MenuItems items={items(row)} /> })} /> : null}
      </View>
      {rows && rows.length > 1 ? (
        <View style={[styles.strip, { borderBottomColor: c.hair }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
            {rows.map((one, i) => (
              <Press key={one.id} role="tab" label={`${names[i]}${one.exited ? ", ended" : ""}`} state={{ selected: one === row }} onPress={() => pick(one.id)} onHold={() => end(one, names[i]!)} holds="Close it" style={[styles.tab, { backgroundColor: one === row ? c.ctl2 : "transparent" }]}>
                <Words size={13.5} weight={one === row ? 600 : 400} tone={one === row ? "l1" : "l2"} numberOfLines={1}>{names[i]}</Words>
                {one.exited ? <View style={[styles.dot, { backgroundColor: c.l3 }]} /> : null}
              </Press>
            ))}
          </ScrollView>
        </View>
      ) : null}
      {row ? <Shown key={row.id} ref={shows} machine={machine} row={row} name={name} own={own.current} onEnd={() => end({ ...row, exited: true }, name)} onCopy={(text) => acts.copy(text, "What it shows")} /> : (
        <View style={styles.none}>
          {not ? <Words says tone="l2" line={22} style={styles.middle}>{not}</Words>
            : rows ? (
              <>
                <Words tone="l2" line={22} style={styles.middle}>{folder ? `No terminal is open on ${on}.` : "This chat has no folder, where a terminal would work."}</Words>
                {folder ? <Button main icon="plus" disabled={opens} onPress={() => void begin()}>{opens ? "Opening…" : `Open one in ${placeName(folder)}`}</Button> : null}
              </>
            ) : why ? <><Words says tone="l2" line={22} style={styles.middle}>{why}</Words><Button small icon="rotateCcw" onPress={() => void look()}>Try again</Button></>
              : <Arc size={22} color={c.l3} label="Reading" />}
        </View>
      )}
    </View>
  );
}

type Shows = { paste: () => Promise<void>; choose: () => void; read: () => void; letters: () => void };
function Shown({ machine, row, name, own, onEnd, onCopy, ref }: { machine: string; row: Row; name: string; own: Set<string>; onEnd: () => void; onCopy: (text: string) => void; ref: Ref<Shows> }) {
  const { c, dark } = useLook();
  const { wire } = useMine();
  const { bottom } = useSafeAreaInsets();
  const { open } = useSheet();
  const menu = useMenu();
  const keyboard = useRef<Keyboard>(null);
  const view = useRef<{ tell(words: string): Promise<void> }>(null);
  const body = useRef<View>(null);
  const [made, setMade] = useState<{ engine: Engine | null; why: string }>({ engine: null, why: "" });
  /** How often the web view was let go by the phone. */
  const [round, setRound] = useState(0);
  const [ctrl, setCtrl] = useState(false);
  const [chooses, setChooses] = useState(false);

  const held = useRef<(at: { x: number; y: number }) => void>(() => {});
  const copied = useRef(onCopy);
  copied.current = onCopy;
  const [terminal] = useState(() => createTerminal({
    id: row.id, mine: own.has(row.id), line: () => wire.at(machine), tell: (words) => void view.current?.tell(words).catch(() => {}),
    ears: { tap: () => keyboard.current?.show(), hold: (at) => held.current(at), read: (text) => copied.current(text) },
  }));
  const now = useStore(terminal.now, (now) => now);
  useEffect(() => void (now.mine ? own.add(row.id) : own.delete(row.id)), [now.mine, own, row.id]);
  const read = () => {
    const line = wire.at(machine);
    if (!line) return setMade({ engine: null, why: "Its computer is not known to this phone any more." });
    setMade({ engine: null, why: "" });
    engineOf(line).then((engine) => setMade({ engine, why: "" }), (why: Error) => setMade({ engine: null, why: why.message || "Its computer does not answer." }));
  };
  useEffect(read, [machine]);
  useEffect(() => {
    terminal.start();
    return () => terminal.stop();
  }, [terminal]);
  const { engine, why } = made;
  // The look it begins in: a change of it is told, and begins nothing anew.
  const began = useRef({ dark, reads: useReader() });
  const page = useMemo(() => engine && pageOf(engine, began.current.dark, began.current.reads), [engine]);
  useEffect(() => terminal.put({ look: lookOf(dark) }), [dark, terminal, round, now.stands === "joining"]);
  useEffect(() => { if (letters !== LETTERS.first) terminal.put({ letters }); }, [terminal, round]);

  const paste = async () => {
    const text = await Clipboard.getStringAsync();
    if (!text) return;
    const put = () => void terminal.write(pasteBytes(text, now));
    const runs = runsOf(text, now);
    if (!runs) return put();
    open(<SureSheet title={`Paste ${runs} lines?`} sub={name} read={async () => "Each line runs as it lands, one after another."} yes="Paste" no="Don’t paste" icon="clipboardPaste" onYes={put} />);
  };
  const choose = (on: boolean) => {
    setChooses(on);
    terminal.put({ choose: on });
  };
  held.current = ({ x, y }) => {
    const { x: left, y: top } = rectOf(body.current);
    menu.open({
      at: { x: left + x, y: top + y, w: 1, h: 1 },
      body: <MenuItems items={[
        { icon: "clipboardPaste", label: "Paste", onPress: () => void paste() },
        { icon: "textSelect", label: "Choose text", onPress: () => choose(true) },
        { icon: "copy", label: "Copy what it shows", onPress: () => terminal.put({ read: true }) },
      ]} />,
    });
  };
  useImperativeHandle(ref, () => ({ paste, choose: () => choose(true), read: () => terminal.put({ read: true }), letters: () => terminal.put({ letters }) }));

  const foot = Math.max(bottom, 8);
  const { height } = useReanimatedKeyboardAnimation();
  const over = useAnimatedStyle(() => ({ paddingBottom: ROW + Math.max(-height.value, foot) }), [foot]);
  const ended = now.stands === "over";
  const line = why || (ended ? "Its program ended." : now.stands === "away" ? "Its computer is not reached now. It runs on there." : chooses ? "Hold a word and drag to choose." : "");
  return (
    <>
      {line && engine ? (
        <View style={[styles.band, { borderBottomColor: c.hair }]} >
          <Words says size={13} tone="l2" style={styles.fill}>{line}</Words>
          {chooses ? <Button small onPress={() => choose(false)}>Done</Button> : ended ? <Button small onPress={onEnd}>Close it</Button> : now.stands === "away" ? <Arc size={16} color={c.l3} /> : null}
        </View>
      ) : null}
      <Animated.View style={[styles.fill, over]}>
        <View ref={body as never} collapsable={false} style={styles.fill}>
          {page && PageView ? (
            <PageView
              key={round}
              ref={view}
              testID="terminal-view"
              accessibilityLabel={`The terminal ${name}`}
              style={styles.fill}
              page={page}
              onSaid={(e) => terminal.heard(e.nativeEvent.words)}
              onLink={() => {}}
              onAway={() => setRound(round + 1)}
              onFile={() => {}}
            />
          ) : (
            <View style={styles.none}>
              {why ? <><Words says tone="l2" line={22} style={styles.middle}>{why}</Words><Button small icon="rotateCcw" onPress={read}>Try again</Button></> : <Arc size={22} color={c.l3} label="Reading" />}
            </View>
          )}
          <View style={styles.edge} />
        </View>
      </Animated.View>
      <View style={[styles.under, { height: foot + 1, backgroundColor: c.bar }]} />
      <Typing
        ref={keyboard} testID="terminal-typed" label={`What you write goes to ${name}`} always={foot} field={FIELD} kind="default"
        keys={KEYS.map((one) => (one.key === "Ctrl" ? { ...one, on: ctrl } : one))}
        writes={{
          typed(was, is) {
            const told = terminal.write(typedBytes(was, is, ctrl));
            setCtrl(false);
            return told && !ctrl;
          },
          key(name) {
            if (name === "Ctrl") return setCtrl(!ctrl);
            terminal.write(keyBytes(name, { app: now.app, ctrl }));
            setCtrl(false);
          },
          paste: () => void paste(),
        }}
        // Who writes in it has it in their own size.
        onUp={(up) => { if (up) terminal.write(""); }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  fill: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 14, paddingBottom: 8, borderBottomWidth: 1 },
  strip: { minHeight: 44, borderBottomWidth: 1 },
  tabs: { alignItems: "center", gap: 6, paddingHorizontal: 12 },
  tab: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 32, maxWidth: 180, paddingHorizontal: 12, borderRadius: 16 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  band: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 40, paddingHorizontal: 16, paddingVertical: 6, borderBottomWidth: 1 },
  none: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 40 },
  middle: { textAlign: "center" },
  // What a swipe back begins on: the web view under it would take the finger for its own.
  edge: { position: "absolute", left: 0, top: 0, bottom: 0, width: EDGE },
  under: { position: "absolute", left: 0, right: 0, bottom: 0 },
});
