// What was said to an agent, by the person, by Filament or by another chat's agent, and the threads it started.
import { Fragment, memo } from "react";
import { StyleSheet, View } from "react-native";
import type { Capsule } from "../../../src/ui/harness/lib/turn-words.js";
import { exactWords } from "../../../src/ui/harness/lib/thread-letters.js";
import { MAYBE, type Refused } from "../acts/send";
import type { Colors } from "../look/colors";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { makerOf, Mark } from "../look/Mark";
import type { IconName } from "../look/shapes";
import { Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { Press } from "../parts/Press";
import { useToast } from "../parts/Toast";
import { useHere, useUnfolded } from "./here";
import { useReader } from "../move/reader";
import { Card, Chevron, Dot, headOf, Link } from "./parts";
import type { RowOf } from "./rows";
import { Shots } from "./Shots";

/** Words of anyone's, whole where they are short: a pasted log is not laid out before it is asked for. */
const LINES = 18;
export function Said({ id, text, size = 15.5, line = 23, tone }: { id: string; text: string; size?: number; line?: number; tone?: keyof Colors }) {
  const [all, showAll] = useUnfolded(`${id} whole`);
  const head = headOf(text, LINES);
  return (
    <>
      <Words selectable size={size} line={line} tone={tone}>{all ? text : head.whole ? text : `${head.text.trimEnd()}…`}</Words>
      {head.whole || all ? null : <Link onPress={showAll}>Show all of it</Link>}
    </>
  );
}
const Files = ({ files }: { files: readonly string[] }) => {
  const c = useColors();
  return files.map((name, i) => (
    <View key={i} style={[styles.file, { backgroundColor: c.ctl }]}>
      <Icon name="paperclip" size={13} color={c.l2} />
      <Words size={13} tone="l2" numberOfLines={1} style={styles.shrink}>{name}</Words>
    </View>
  ));
};

/** Whose words these are, which their side and their bubble alone say. A heading: a screen reader goes from one to the next. */
export const Yours = () => <View accessible accessibilityRole="header" accessibilityLabel="You said" pointerEvents="none" style={StyleSheet.absoluteFill} />;

export const Mine = memo(function Mine({ row: { said, key } }: { row: RowOf<"mine"> }) {
  const c = useColors();
  return (
    <View style={styles.mine}>
      {said.pictures.length ? <Shots id={key} pictures={said.pictures} inset /> : null}
      {said.text || said.files.length ? (
        <View style={[styles.bubble, { backgroundColor: c.bubble }]}>
          <Yours />
          {said.text ? <Said id={key} text={said.text} /> : null}
          <Files files={said.files} />
        </View>
      ) : null}
      {said.marks.map((words) => <Words key={words} size={12} line={17} tone="l3" style={styles.mark}>{words}</Words>)}
    </View>
  );
});

/** A message sent into its work. */
export const Steer = memo(function Steer({ row: { said, key, turn } }: { row: RowOf<"steer"> }) {
  const c = useColors();
  const { agent, chat: { place }, viewOnly, write } = useHere();
  const { box } = useMine();
  const say = useToast();
  const take = () => box.back(place, turn.runId!, said.id);
  const told = (why: Error) => say(why.message);
  const edit = () => void take().then(() => write(said.text), (why: Refused) => {
    // It may be taken back, and is shown no more then: its words are not lost with it.
    if (MAYBE.has(why.lost)) write(said.text);
    told(why);
  });
  if (said.action) return <View style={styles.note}><Icon name="cornerDownLeft" size={14} color={c.l3} /><Words size={13.5} tone="l2">{said.text}</Words><Words size={13} tone="l3" style={styles.shrink}>{said.state}</Words></View>;
  return (
    <View style={styles.mine}>
      {said.from ? <Words size={12} tone="l3" style={styles.mark}>{said.from}</Words> : null}
      {said.pictures.length ? <Shots id={key} pictures={said.pictures} inset /> : null}
      <View style={[styles.bubble, { backgroundColor: c.bubble }]}>
        <Yours />
        <Said id={key} text={said.text} />
        <Files files={said.files} />
      </View>
      <Words size={12} line={17} tone={said.tone === "unread" || said.tone === "undelivered" ? "needs" : "l3"} style={styles.mark}>{said.state}</Words>
      {said.waits && !viewOnly && !agent ? (
        <View style={styles.ways}>
          <Link onPress={edit}>Edit</Link>
          <Link onPress={() => void take().catch(told)}>Delete</Link>
        </View>
      ) : null}
      {said.left && !viewOnly ? <View style={styles.ways}><Link onPress={() => write(said.text)}>Write it again</Link></View> : null}
      {said.answer ? <Card><Said id={`${key} answer`} text={said.answer} size={14.5} line={21} /></Card> : null}
    </View>
  );
});

/** What began a turn that no message of the person's did. */
export const Began = memo(function Began({ row: { capsule, open, key } }: { row: RowOf<"capsule"> }) {
  const c = useColors();
  const { chat, go } = useHere();
  const reads = useReader();
  const { read, lines = [], guide } = capsule;
  const named = typeof capsule.words === "string" ? [capsule.words] : capsule.words;
  const more = !!read || lines.some((line) => line.words.length > 100 || line.words.includes("\n")) || !!capsule.title;
  return (
    <View style={styles.began}>
      <Press state={{ expanded: open }} onPress={more ? () => chat.turn(key) : undefined} style={[styles.capsule, { backgroundColor: c.ctl }]}>
        <Icon name={capsule.icon as IconName} size={15} color={c.l2} />
        <Words size={13.5} line={19} weight={500} tone="l2" style={styles.shrink}>
          {named.map((run, i) => (typeof run === "string" ? <Fragment key={i}>{run}</Fragment> : <Words key={i} size={13.5} weight={500} tone="indigo" onPress={() => go({ chat: run.chain })}>{run.name}</Words>))}
        </Words>
        {more ? <Chevron open={open} size={14} /> : null}
      </Press>
      {/* To a screen reader the capsule is one button, its names in it. */}
      {more && reads ? named.map((run, i) => (typeof run === "string" ? null : <Link key={i} onPress={() => go({ chat: run.chain })}>{`Open ${run.name}`}</Link>)) : null}
      {guide?.text ? <Card><Said id={`${key} guide`} text={guide.text} size={14.5} line={21} /></Card> : null}
      {lines.map((line, i) => <Told key={i} line={line} whole={open} />)}
      {open && capsule.title ? <Words size={13} line={19} tone="l3" style={styles.about}>{capsule.title}</Words> : null}
      {open && read ? <Card><Words size={12.5} weight={600} tone="l3">{read.label}</Words><Said id={`${key} read`} text={read.text} size={14} line={20.5} tone="l2" /></Card> : null}
    </View>
  );
});
function Told({ line, whole }: { line: NonNullable<Capsule["lines"]>[number]; whole: boolean }) {
  const tone = line.tone === "ok" ? "green" : line.tone === "error" ? "err" : line.tone === "warn" ? "needs" : "l3";
  return (
    <View style={styles.told}>
      <Words size={13} weight={600} tone={tone}>{line.glyph}</Words>
      <Words size={13.5} line={19} tone="l2" numberOfLines={whole ? undefined : 2} style={styles.shrink}>{line.words}</Words>
    </View>
  );
}

/** The first words of a thread, written by the agent that started it. */
export const Brief = memo(function Brief({ row: { said, key } }: { row: RowOf<"brief"> }) {
  const { go } = useHere();
  return (
    <Card>
      <Sender icon="messagesSquare" head={`From ${said.from}`} sub={said.machine ? `on ${said.machine}` : ""} onPress={said.chat ? () => go({ chat: said.chat }) : undefined} />
      <Said id={key} text={said.text} size={15} line={22} />
    </Card>
  );
});

export const LetterCard = memo(function LetterCard({ row: { letter, open, key } }: { row: RowOf<"letter"> }) {
  const { chat, go } = useHere();
  return (
    <Card>
      <Press state={{ expanded: open }} onPress={() => chat.turn(key)} style={styles.sender}>
        <Dot icon={open ? "mailOpen" : "mail"} tone="indigo" />
        <View style={styles.fill}>
          <Words size={14.5} weight={600} numberOfLines={1}>{`${letter.way} ${letter.name}`.trim()}</Words>
          <Words size={13.5} tone="l2" numberOfLines={open ? undefined : 1}>{letter.subject}</Words>
        </View>
        <Chevron open={open} />
      </Press>
      {open ? (
        <>
          {letter.text ? <Said id={key} text={letter.text} size={14.5} line={21.5} /> : null}
          {letter.note ? <Words size={13} line={19} tone="l3">{letter.note}</Words> : null}
          <Words size={12.5} tone="l3">{[letter.machine && `on ${letter.machine}`, letter.at && exactWords(letter.at)].filter(Boolean).join(" · ")}</Words>
          {letter.chat ? <Link onPress={() => go({ chat: letter.chat })}>Open its chat</Link> : null}
        </>
      ) : null}
    </Card>
  );
});

/** The threads a turn started. */
export const StartedCard = memo(function StartedCard({ row: { started } }: { row: RowOf<"threads"> }) {
  const c = useColors();
  const { go } = useHere();
  return (
    <Card>
      <View>
        <Words size={14.5} weight={600}>{started.head}</Words>
        {started.mode ? <Words size={13} line={18} tone="l3">{started.mode}</Words> : null}
      </View>
      {started.threads.map(({ id, title, sub, on }) => (
        <Press key={id} onPress={() => go({ chat: id })} style={styles.sender}>
          <Mark maker={makerOf(on)} size={20} />
          <View style={styles.fill}>
            <Words size={14.5} weight={500} numberOfLines={1}>{title}</Words>
            {sub ? <Words size={13} tone="l2" numberOfLines={1}>{sub}</Words> : null}
          </View>
          <Icon name="chevronRight" size={15} color={c.l3} />
        </Press>
      ))}
    </Card>
  );
});

function Sender({ icon, head, sub, onPress }: { icon: IconName; head: string; sub: string; onPress?: () => void }) {
  const c = useColors();
  return (
    <Press onPress={onPress} style={styles.sender}>
      <Dot icon={icon} tone="indigo" />
      <View style={styles.fill}>
        <Words size={14.5} weight={600} numberOfLines={1}>{head}</Words>
        {sub ? <Words size={13} tone="l2" numberOfLines={1}>{sub}</Words> : null}
      </View>
      {onPress ? <Icon name="chevronRight" size={15} color={c.l3} /> : null}
    </Press>
  );
}

const styles = StyleSheet.create({
  mine: { alignSelf: "flex-end", alignItems: "flex-end", maxWidth: "84%", gap: 6 },
  bubble: { paddingVertical: 10, paddingHorizontal: 15, borderRadius: 20, gap: 7 },
  mark: { textAlign: "right", paddingHorizontal: 4 },
  file: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", maxWidth: "100%", gap: 6, minHeight: 28, paddingHorizontal: 10, borderRadius: 14 },
  shrink: { flexShrink: 1 },
  ways: { flexDirection: "row", gap: 18, paddingHorizontal: 4 },
  fill: { flex: 1, minWidth: 0 },
  note: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 30 },
  began: { gap: 8 },
  capsule: { alignSelf: "center", maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 8, minHeight: 34, paddingVertical: 7, paddingHorizontal: 14, borderRadius: 17 },
  about: { textAlign: "center", paddingHorizontal: 10 },
  told: { flexDirection: "row", gap: 8, paddingHorizontal: 6 },
  sender: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 36, borderRadius: 10 },
});
