// The desktop's composer on a phone: the box, its bar and its strip, over the keyboard.
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { StyleSheet, TextInput, View, type TextInputInstance } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import type { Machine } from "../chats/types";
import { soft } from "../look/colors";
import { Icon } from "../look/Icon";
import { useColors, useLook } from "../look/Look";
import { Arc, makerOf, Tile } from "../look/Mark";
import { Ring } from "../look/Ring";
import { digits, face, Words } from "../look/Words";
import { usePages } from "../move/Pages";
import { SPRING } from "../move/settle";
import { useTouched } from "../move/touched";
import { Button } from "../parts/Button";
import { doneTap } from "../parts/feel";
import { Press } from "../parts/Press";
import type { Stopping } from "./outbox";
import { MODES, type Setup } from "./setup";
import type { Facts, Opens } from "./types";

/** How high the strip under the box is, with what parts it from the box: what the ride leaves behind. */
export const STRIP = 42;
/** The box with one line in it. */
export const BOX = 96;

export function Composer({ setup, facts, live, stopping, hint, fresh, box, draft, ready, reads, busy, over, hears, onHeard, onDraft, onCursor, onBlur, onSend, onWays, onStop, onOpen }: {
  setup: Setup; facts: Facts; hint: string;
  /** A turn runs: a message goes into it, or waits for it. `stopping`: it was asked to stop. */
  live?: boolean; stopping?: Stopping;
  /** A new chat: nothing used yet, nothing to queue behind. */
  fresh?: boolean;
  box: RefObject<TextInputInstance | null>;
  draft: string; onDraft: (words: string) => void; onCursor: (at: number) => void; onBlur: () => void; onSend: () => void;
  /** There is something to send. `reads`: and more of it is on its way, which it waits for. `busy`: it is being sent. */
  ready: boolean; reads?: boolean; busy?: boolean;
  /** What goes with the words, over them. */
  over?: ReactNode;
  /** What the person says is written down, until they say that they are done. */
  hears?: boolean; onHeard: () => void;
  /** Send is held: how else it could go. */
  onWays?: () => void;
  onStop: (force: boolean) => void; onOpen: (what: Opens) => void;
}) {
  const { c, dark } = useLook();
  const { room } = usePages();
  const [writing, setWriting] = useState(false);
  const focus = useSharedValue(0);
  useEffect(() => {
    focus.value = withTiming(writing ? 1 : 0, { duration: 220 });
  }, [focus, writing]);
  const ring = useAnimatedStyle(() => ({ opacity: focus.value }));
  // A finger on the words moves the words or the cursor, never the page.
  const touch = useTouched(() => {
    "worklet";
    room.value = { back: true, on: true };
  });
  const lit = ready && !reads && !busy;
  const send = () => {
    if (!lit) return busy || reads ? undefined : box.current?.focus();
    doneTap();
    onSend();
  };
  const mode = MODES.find((m) => m.id === setup.mode);
  const { face: tuned, family } = setup;
  return (
    <View style={[styles.box, { backgroundColor: c.raised, borderColor: c.hair, boxShadow: `inset 0 1px 0 ${c.edge}, ${c.lift}` }]}>
      <Animated.View pointerEvents="none" style={[styles.ring, { borderColor: soft(c.blue, 0.46), boxShadow: `0 0 0 3.5px ${soft(c.blue, 0.16)}` }, ring]} />
      {over}
      <GestureDetector gesture={touch} touchAction="auto">
        <TextInput
          ref={box}
          testID="composer"
          multiline
          value={draft}
          onChangeText={onDraft}
          onFocus={() => setWriting(true)}
          onBlur={() => { setWriting(false); onBlur(); }}
          onSelectionChange={({ nativeEvent: { selection } }) => onCursor(selection.end)}
          editable={!busy}
          placeholder={hint}
          accessibilityLabel="Message"
          accessibilityHint={hint}
          placeholderTextColor={c.l3}
          selectionColor={c.blue}
          keyboardAppearance={dark ? "dark" : "light"}
          maxFontSizeMultiplier={1.4}
          style={[face(), styles.words, { color: c.l1 }]}
        />
      </GestureDetector>
      <View style={styles.bar}>
        {hears ? <Hears onDone={onHeard} /> : <Pill round label="Add to the message" onPress={() => onOpen("add")}><Icon name="plus" size={18} color={c.l1} /></Pill>}
        {hears ? null : mode ? (
          <Pill round label={`${mode.label}. What the agent may do`} onPress={() => onOpen("mode")} back={setup.mode === "auto" ? soft(c.red, 0.14) : undefined}>
            <Icon name={mode.icon} size={18} color={c[mode.tone]} />
          </Pill>
        ) : null}
        <View style={styles.gap} />
        {hears || fresh || !facts.ring ? null : <Context ring={facts.ring} onPress={() => onOpen("context")} />}
        {hears ? null : (
          <Pill cuts label={`${setup.name}. Pick a model`} onPress={() => onOpen("model")}>
            <Tile maker={makerOf(setup.on)} size={18} />
            <Words size={14} weight={500} numberOfLines={1} style={styles.cuts} maxFontSizeMultiplier={1.15}>{setup.short}</Words>
          </Pill>
        )}
        {tuned.show && !hears ? (
          <Pill label={`${family?.effort ? `Effort ${tuned.label}` : tuned.label}${tuned.fast && family?.effort ? ", fast" : ""}. Tune the model`} onPress={() => onOpen("effort")}>
            {family?.effort ? <Bars of={tuned.of} lit={tuned.lit} fast={tuned.fast} /> : <Icon name={family?.speed || family?.codexSpeed ? "zap" : family?.window ? "maximize2" : "sparkles"} size={15} color={tuned.fast ? c.fill : c.l2} />}
          </Pill>
        ) : null}
        {live && !ready && !reads ? <Stop stopping={stopping} onPress={onStop} /> : <Send lit={lit} busy={busy} onPress={send} onHold={live && lit ? onWays : undefined} />}
      </View>
    </View>
  );
}

/** The phone listens: what it heard is in the box already. */
function Hears({ onDone }: { onDone: () => void }) {
  const c = useColors();
  return (
    <Press sinks label="Stop listening" onPress={onDone} style={[styles.pill, styles.hears, { backgroundColor: soft(c.red, 0.16) }]}>
      <Icon name="mic" size={17} color={c.red} />
      <Words accessibilityLiveRegion="polite" size={14} weight={500} maxFontSizeMultiplier={1.15}>Listening…</Words>
      <Words size={14} weight={600} tone="err" maxFontSizeMultiplier={1.15}>Done</Words>
    </Press>
  );
}

/** How full its context is, and where its line stands on that. */
function Context({ ring: { text, fill, tone, line }, onPress }: { ring: NonNullable<Facts["ring"]>; onPress: () => void }) {
  return (
    <Pill bare label={`Context, ${text.replace("≈", "about ").replace("<", "under ").replace("%", " percent")}${fill === null ? " held" : " used"}${tone === "error" ? ", past your line" : tone === "warn" ? ", near your line" : ""}`} onPress={onPress}>
      <Ring used={(fill ?? 0) * 100} tone={tone} line={line} />
      <Words size={13} weight={500} tone="l2" style={digits} maxFontSizeMultiplier={1.15}>{text}</Words>
    </Pill>
  );
}

function Pill({ children, onPress, label, round, bare, cuts, back }: { children: React.ReactNode; onPress: () => void; label: string; round?: boolean; bare?: boolean; cuts?: boolean; back?: string }) {
  const c = useColors();
  return (
    <Press sinks label={label} onPress={onPress} style={[styles.pill, { backgroundColor: back ?? (bare ? "transparent" : c.ctl) }, round ? styles.round : null, bare ? styles.bare : null, cuts ? styles.model : null]}>
      {children}
    </Press>
  );
}

/** As many bars as the model has levels, lit up to the one in force; none where the model decides. */
export function Bars({ of, lit, fast }: { of: number; lit: number; fast?: boolean }) {
  const c = useColors();
  return (
    <View style={styles.bars}>
      {fast ? <Icon name="zap" size={13} color={c.fill} /> : null}
      {Array.from({ length: of }, (_, i) => (
        <View key={i} style={[styles.one, { height: 5 + (9 * i) / Math.max(1, of - 1), backgroundColor: i < lit ? c.blue : c.l3, opacity: i < lit ? 1 : 0.5 }]} />
      ))}
    </View>
  );
}

export function Send({ lit, busy, onPress, onHold }: { lit: boolean; busy?: boolean; onPress: () => void; onHold?: () => void }) {
  const c = useColors();
  const at = useSharedValue(lit ? 1 : 0);
  useEffect(() => {
    at.value = withSpring(lit ? 1 : 0, SPRING);
  }, [at, lit]);
  const fill = useAnimatedStyle(() => ({ opacity: at.value, transform: [{ scale: 0.7 + 0.3 * at.value }] }));
  return (
    <Press sinks label={busy ? "Sending" : "Send"} state={{ disabled: !lit, busy }} onPress={onPress} onHold={onHold} lit={lit ? "rgba(0,0,0,0.14)" : undefined} style={[styles.send, { backgroundColor: c.ctl2 }]}>
      <Animated.View style={[styles.fill, { backgroundColor: c.blue }, fill]} />
      <View>{busy ? <Arc size={20} width={2} color={c.blue} /> : <Icon name="arrowUp" size={20} color={lit ? "#fff" : c.l3} stroke={2.6} />}</View>
    </Press>
  );
}

export function Stop({ stopping, onPress }: { stopping?: Stopping; onPress: (force: boolean) => void }) {
  const c = useColors();
  if (stopping?.late && !stopping.forced) return <Button small bad onPress={() => onPress(true)}>Force stop</Button>;
  return (
    <View>
      <View pointerEvents="none" style={styles.turning}><Arc size={46} width={2} color={c.blue} /></View>
      <Press sinks label={stopping ? "Stopping" : "Stop"} disabled={!!stopping} onPress={() => onPress(false)} style={[styles.send, { backgroundColor: c.stopBg, opacity: stopping ? 0.5 : 1 }]}>
        <View style={[styles.square, { backgroundColor: c.stopFg }]} />
      </Press>
    </View>
  );
}

/** The words' color for each state of a chat, and what lights their back. */
const SAYS = {
  idle: ["l2", null], working: ["blue", "blue"], asks: ["needs", "fill"], room: ["teal", "teal"], stopped: ["err", "red"], later: ["l2", null],
} as const;
/** Under the box: what is at work, the branch and what changed on it, the cache and the cost. `fresh`: a new chat's, with where it is to work. */
export function Strip({ facts, live, fresh, on, onMachine, onOpen }: { facts: Facts; live?: boolean; fresh?: string; /** The machine the chat is on, where there are several. */ on?: Machine; onMachine?: () => void; onOpen: (what: Opens) => void }) {
  const c = useColors();
  if (fresh)
    return (
      <View style={styles.strip}>
        <Fact label="Where it works" onPress={() => onOpen("place")}><Icon name="gitFork" size={15} /><Words size={13} tone="l2" numberOfLines={1}>{fresh}</Words></Fact>
      </View>
    );
  const { status, branch, files = 0, added = 0, removed = 0 } = facts;
  // A turn begun here just now is known before the chat's machine says what goes on.
  const { state, words, title } = status && status.state !== "idle" ? status : live ? { state: "working" as const, words: "Working", title: "Working" } : { state: "idle" as const, words: "", title: "What runs now" };
  const [tone, back] = SAYS[state];
  const lines = [added ? `${added} added` : "", removed ? `${removed} removed` : ""].filter(Boolean).join(", ");
  return (
    <View style={styles.strip}>
      {words ? (
        <Fact label={title} back={back ? soft(c[back], 0.15) : c.ctl} onPress={() => onOpen("status")}>
          {state === "working" || state === "room" ? <Arc size={13} width={2} color={c[tone]} /> : state === "later" ? <Icon name="clock3" size={14} color={c.l2} /> : null}
          <Words size={13} weight={600} tone={tone} style={digits}>{words}</Words>
        </Fact>
      ) : <Fact label={title} onPress={() => onOpen("status")}><Icon name="activity" size={15} /></Fact>}
      {branch ? (
        <Fact label={`Branch ${branch}${files ? `, ${files} ${files === 1 ? "file" : "files"} changed` : ""}${lines ? `, lines: ${lines}` : ""}`} back={c.ctl} cuts onPress={() => onOpen("changes")}>
          <Icon name="gitBranch" size={15} />
          <Words size={13} weight={500} numberOfLines={1} style={styles.cuts}>{branch}</Words>
          {added ? <Words size={13} weight={600} tone="green" style={digits}>+{added}</Words> : removed ? <Words size={13} weight={600} tone="err" style={digits}>−{removed}</Words> : null}
        </Fact>
      ) : null}
      {on ? (
        <Fact label={`On ${on.name}${on.away ? ", which does not answer" : ""}`} cuts onPress={onMachine!}>
          <Icon name={on.icon} size={15} color={on.away ? c.l3 : c[on.tone]} />
          <Words size={13} weight={500} color={on.away ? c.l3 : c[on.tone]} numberOfLines={1} style={styles.cuts}>{on.name}</Words>
        </Fact>
      ) : null}
      <View style={styles.gap} />
      {facts.cache ? <Fact label={`Cache ${facts.cache}`} onPress={() => onOpen("so-far")}><Icon name="zap" size={15} color={facts.cold ? c.l3 : c.green} /><Words size={13} tone="l2" style={digits}>{facts.cache}</Words></Fact> : null}
      {facts.cost ? <Fact label={`Cost ${facts.cost}${facts.listed ? " at list price" : ""}`} onPress={() => onOpen("so-far")}><Words size={13} tone="l2" style={digits}>{facts.cost}</Words></Fact> : null}
    </View>
  );
}

function Fact({ children, label, onPress, back, cuts }: { children: React.ReactNode; label: string; onPress: () => void; back?: string; cuts?: boolean }) {
  return <Press label={label} slop={2} onPress={onPress} style={[styles.fact, back ? styles.filled : null, cuts ? styles.cuts : null, { backgroundColor: back ?? "transparent" }]}>{children}</Press>;
}

const styles = StyleSheet.create({
  box: { marginHorizontal: 10, paddingTop: 12, paddingRight: 9, paddingBottom: 9, paddingLeft: 15, borderRadius: 26, borderWidth: 1 },
  ring: { ...StyleSheet.absoluteFill, margin: -1, borderRadius: 26, borderWidth: 1 },
  words: { minHeight: 26, maxHeight: 130, padding: 0, paddingRight: 6, fontSize: 16, lineHeight: 24, textAlignVertical: "top" },
  bar: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 9, marginLeft: -6 },
  gap: { flex: 1 },
  pill: { flexDirection: "row", alignItems: "center", gap: 7, height: 36, paddingHorizontal: 11, borderRadius: 18 },
  hears: { gap: 9, paddingHorizontal: 13 },
  round: { width: 36, paddingHorizontal: 0, justifyContent: "center" },
  bare: { paddingHorizontal: 4 },
  model: { flexShrink: 1, minWidth: 0, paddingLeft: 9, paddingRight: 12 },
  cuts: { flexShrink: 1, minWidth: 0 },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 2, height: 14 },
  one: { width: 3.2, borderRadius: 1.5 },
  send: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  fill: { ...StyleSheet.absoluteFill, borderRadius: 19 },
  square: { width: 12, height: 12, borderRadius: 2.5 },
  turning: { position: "absolute", left: -4, top: -4 },
  strip: { flexDirection: "row", alignItems: "center", gap: 4, height: STRIP - 6, marginTop: 4, marginBottom: 2, marginHorizontal: 14 },
  fact: { flexDirection: "row", alignItems: "center", gap: 6, height: 32, paddingHorizontal: 6, borderRadius: 16 },
  filled: { paddingHorizontal: 10 },
});
