// The rows of a chat's page, each drawn by its kind, and the room between two of them.
import { Component, memo, useEffect, useMemo, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { lastThinkingLine } from "../../../src/ui/harness/lib/labels.js";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Arc } from "../look/Mark";
import { digits, Words } from "../look/Words";
import { Press } from "../parts/Press";
import { useStore } from "../store/store";
import { Answer } from "../words/Answer";
import { liveAnswer } from "../words/live";
import { Call, Group, Plan } from "./Call";
import { Fault, FilesCard, Foot, Piece, Sites } from "./Foot";
import { useHere } from "./here";
import { Began, Brief, LetterCard, Mine, StartedCard, Steer } from "./Message";
import { Offer } from "./Offer";
import { Chevron, Code, Dot, Link } from "./parts";
import type { Row, RowOf } from "./rows";
import { Shots } from "./Shots";
import { useTalk } from "./talk";

/** Work stands on a line down its side; what is folded in a row of it, a step further in. */
export const ChatRow = memo(function ChatRow({ row }: { row: Row }) {
  const c = useColors();
  const drawn = <Safe row={row}><Kind row={row} /></Safe>;
  if (!row.step) return drawn;
  return <View style={[styles.rail, { borderLeftColor: c.hair }, row.step === 2 ? styles.further : null]}>{drawn}</View>;
});

/** One row that cannot be drawn, of a Filament this app does not know all of, is a line that says so: the chat stands. */
class Safe extends Component<{ row: Row; children: ReactNode }, { row: Row | null; broke: boolean }> {
  override state = { row: null, broke: false };
  static getDerivedStateFromError = () => ({ broke: true });
  static getDerivedStateFromProps = ({ row }: { row: Row }, state: { row: Row | null }) => (row === state.row ? null : { row, broke: false });
  override render() {
    return this.state.broke ? <Words size={13.5} line={20} tone="l3" style={styles.broke}>Something here is not as this app knows it. Its computer shows it.</Words> : this.props.children;
  }
}

/** The room after a row. In the work there is none but before what the person said there: its line runs on, and each row has its own. */
export function gapAfter(row: Row, next: Row): number {
  if (row.step && next.step) return next.kind === "steer" ? 8 : 0;
  if (next.kind === "mine" || next.kind === "brief" || next.kind === "capsule" || next.key.endsWith("|divider")) return 26;
  if (row.kind === "mine") return next.kind === "fold" ? 10 : 16;
  if (row.kind === "fold") return next.step ? 2 : 6;
  if (next.kind === "foot") return 4;
  if (row.kind === "note" && next.kind === "note") return 2;
  return 12;
}

function Kind({ row }: { row: Row }) {
  switch (row.kind) {
    case "mine": return <Mine row={row} />;
    case "capsule": return <Began row={row} />;
    case "brief": return <Brief row={row} />;
    case "fold": return <Fold row={row} />;
    case "text": return <Text row={row} />;
    case "thought": return <Thought row={row} />;
    case "coming": return row.coming.block.type === "thinking" ? <Thinking row={row} /> : <Writing row={row} />;
    case "call": return <Call row={row} />;
    case "group": return <Group row={row} />;
    case "plan": return <Plan row={row} />;
    case "steer": return <Steer row={row} />;
    case "letter": return <LetterCard row={row} />;
    case "threads": return <StartedCard row={row} />;
    case "pictures": return <Shots id={row.key} pictures={row.pictures} />;
    case "piece": return <Piece row={row} />;
    case "sites": return <Sites row={row} />;
    case "files": return <FilesCard row={row} />;
    case "fault": return <Fault row={row} />;
    case "offer": return <Offer row={row} />;
    case "foot": return <Foot row={row} />;
    case "reading": return <Unread row={row} />;
    case "note": return <Said row={row} />;
  }
}

const Fold = memo(function Fold({ row: { said, open, bare, key } }: { row: RowOf<"fold"> }) {
  const { chat } = useHere();
  return (
    <Press state={{ expanded: open }} onPress={bare ? undefined : () => chat.turn(key)} style={styles.fold}>
      {bare ? null : <Chevron open={open} />}
      <Words size={14.5} tone="l2" numberOfLines={1} style={[digits, styles.shrink]}>{said.words}{said.counts ? <Words size={14.5} tone="l3">{` · ${said.counts}`}</Words> : null}</Words>
    </Press>
  );
});

const Text = memo(function Text({ row: { words, step } }: { row: RowOf<"text"> }) {
  const { go } = useHere();
  return <View style={step ? styles.among : null}><Answer words={words} onOpen={go} /></View>;
});

const Thought = memo(function Thought({ row: { words, took, open, key } }: { row: RowOf<"thought"> }) {
  const { chat } = useHere();
  return (
    <>
      <Press state={{ expanded: open }} onPress={words ? () => chat.turn(key) : undefined} style={styles.line}>
        <Dot icon="brain" tone="purple" />
        <Words size={14.5} weight={600} style={styles.fill}>Thought{took ? <Words size={13.5} tone="l3">{`  ${took}`}</Words> : null}</Words>
        {words ? <Chevron open={open} /> : null}
      </Press>
      {open ? <View style={styles.opened}><Words selectable size={14} line={21} tone="l2">{words}</Words></View> : null}
    </>
  );
});

/** A text that is written now: each piece of it goes to its view by itself, and nothing else is drawn for it. */
const Writing = memo(function Writing({ row: { coming, step } }: { row: RowOf<"coming"> }) {
  const { go } = useHere();
  const live = useMemo(() => liveAnswer(coming.now.get().words), [coming]);
  useEffect(() => {
    const say = () => live.say(coming.now.get().words);
    say();
    return coming.now.subscribe(say);
  }, [coming, live]);
  return <View style={step ? styles.among : null}><Answer live={live} onOpen={go} /></View>;
});

/** A thought that is thought now: folded, its newest words. */
const Thinking = memo(function Thinking({ row: { coming, open, key } }: { row: RowOf<"coming"> }) {
  const c = useColors();
  const { chat } = useHere();
  const words = useStore(coming.now, (now) => now.words);
  return (
    <>
      <Press state={{ expanded: open }} onPress={() => chat.turn(key)} style={styles.line}>
        <Dot tone="purple"><Arc size={13} color={c.purple} /></Dot>
        <Words size={14.5} weight={600}>Thinking</Words>
        <Words size={13.5} tone="l3" numberOfLines={1} ellipsizeMode="head" style={styles.fill}>{open ? "" : lastThinkingLine(words)}</Words>
        <Chevron open={open} />
      </Press>
      {open ? <View style={styles.opened}><Words selectable size={14} line={21} tone="l2">{words}</Words></View> : null}
    </>
  );
});

/** Work that its machine has not said yet: asked for as this comes near the screen. */
const Unread = memo(function Unread({ row: { said, turn } }: { row: RowOf<"reading"> }) {
  const c = useColors();
  const { chat } = useHere();
  useEffect(() => { if (said.more) chat.words(turn); }, [chat, said.more, turn]);
  return (
    <View style={styles.line}>
      {said.action ? null : <Arc size={14} color={c.l3} />}
      <Words size={13.5} line={19} tone="l3" style={styles.shrink}>{said.words}</Words>
      {said.action ? <Link onPress={() => chat.words(turn)}>{said.action}</Link> : null}
    </View>
  );
});

/** The room made is given back: only where the chat is written to. */
function Uncompact({ id }: { id: number }) {
  const { acts } = useTalk();
  return <View style={styles.undo}><Link label="Undo this compaction" onPress={() => acts.uncompact(id)}>Undo</Link></View>;
}

const Said = memo(function Said({ row: { note, open, key, step } }: { row: RowOf<"note"> }) {
  const c = useColors();
  const { chat, go, viewOnly } = useHere();
  const { icon, tone, head, words, facts, under, called, goes, undo } = note;
  const tint = tone === "ok" ? c.green : tone === "warn" ? c.needs : tone === "err" ? c.err : tone === "accent" ? c.blue : c.l3;
  // A few words are read at a glance; more of them take the lines they need once the row is opened, where it opens.
  const lines = under && !goes && !open ? 3 : undefined;
  return (
    <>
      <Press state={under ? { expanded: open } : undefined} onPress={goes ? () => go(goes) : under ? () => chat.turn(key) : undefined} style={[styles.note, step ? null : styles.apart]}>
        <View style={styles.sign}>{icon ? <Icon name={icon} size={15} color={tint} /> : <Words size={13.5} line={20} weight={600} color={tint}>·</Words>}</View>
        <Words size={13.5} line={20} tone="l2" numberOfLines={lines} style={styles.fill}>
          {head ? <Words size={13.5} weight={600} color={tone === "accent" ? c.blue : c.l1}>{head}{words ? "  " : ""}</Words> : null}
          {words}
          {facts ? <Words size={13} tone="l3">{`  ${facts}`}</Words> : null}
        </Words>
        {goes ? <Icon name="chevronRight" size={14} color={c.l3} /> : under ? <View accessibilityLabel={called ? `Show ${called}` : undefined}><Chevron open={open} size={14} /></View> : null}
      </Press>
      {undo !== undefined && !viewOnly ? <Uncompact id={undo} /> : null}
      {open && under?.trim() ? <View style={styles.opened}><Code id={key} text={under} tone="l2" /></View> : null}
    </>
  );
});

const styles = StyleSheet.create({
  rail: { marginLeft: 3, paddingLeft: 15, borderLeftWidth: 2 },
  further: { paddingLeft: 29 },
  fold: { alignSelf: "flex-start", maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 7, minHeight: 32, marginLeft: -4, paddingLeft: 4, paddingRight: 10, borderRadius: 16 },
  shrink: { flexShrink: 1 },
  fill: { flex: 1, minWidth: 0 },
  among: { paddingVertical: 6 },
  line: { flexDirection: "row", alignItems: "center", gap: 9, minHeight: 34, marginLeft: -6, marginRight: -8, paddingLeft: 6, paddingRight: 8, borderRadius: 10 },
  opened: { paddingTop: 3, paddingBottom: 9 },
  undo: { alignItems: "flex-start", paddingLeft: 33, paddingBottom: 6 },
  note: { flexDirection: "row", gap: 9, minHeight: 32, marginLeft: -6, marginRight: -8, paddingLeft: 6, paddingRight: 8, paddingVertical: 6, borderRadius: 10 },
  broke: { paddingVertical: 7 },
  apart: { marginLeft: 0, marginRight: 0, paddingLeft: 2, paddingRight: 2 },
  sign: { width: 22, height: 20, alignItems: "center", justifyContent: "center" },
});
