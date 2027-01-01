// A tool call among a turn's work: its line, and what it opens to. What it says is the desktop's (lib/tool-row.js).
import { memo, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { describeCall, describeGroup, type CallRow, type RowBlock, type RowWords } from "../../../src/ui/harness/lib/tool-row.js";
import { soft, type Tone } from "../look/colors";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Arc } from "../look/Mark";
import type { IconName } from "../look/shapes";
import { digits, Words } from "../look/Words";
import { Press } from "../parts/Press";
import { Answer } from "../words/Answer";
import type { ChangeSaid } from "./behind";
import { useAsked, useHere } from "./here";
import { Card, Chevron, Code, Dot, Link, Marked, Patch } from "./parts";
import type { Goes, RowOf } from "./rows";
import { Shots } from "./Shots";

const TONES: Record<string, Tone> = { explore: "blue", changes: "orange", terminal: "green", memory: "pink", agent: "purple" };
type Given = Pick<CallRow, "icon" | "kind" | "tone" | "primary" | "secondary"> & Partial<CallRow>;

/** The line of a call, or of several. */
function Line({ said, open, onPress, change, agent }: { said: Given; open?: boolean; onPress?: () => void; change?: ChangeSaid; /** The one of Filament's that it asked. */ agent?: string }) {
  const c = useColors();
  const { go } = useHere();
  const { kind, primary, secondary, running, status, outcome } = said;
  const beside = typeof secondary === "string" ? (secondary ? [secondary] : []) : secondary;
  const leads = agent ? { agent } : leadsTo([...primary, ...beside]);
  const words = (some: readonly RowWords[]) => some.map((p, i) => <Part key={i} p={p} change={change} />);
  // Its own end says how it went; the status that would say it again is for those that never ran, or were stopped.
  const end = outcome && !outcome.ok ? { words: `✕ ${outcome.word}`, tone: "red" as const } : status ? { words: status.word, tone: status.soft ? ("gray" as const) : ("red" as const) } : outcome?.word ? { words: `✓ ${outcome.word}`, tone: "green" as const } : null;
  return (
    <View>
      <Press onPress={onPress} state={{ expanded: open }} style={styles.line}>
        <Dot icon={said.icon as IconName} tone={TONES[said.tone] ?? "gray"}>{running ? <Arc size={13} color={c[TONES[said.tone] ?? "gray"]} /> : null}</Dot>
        <Words size={14.5} numberOfLines={1} style={styles.words}>
          <Words size={14.5} weight={600}>{kind}</Words>
          {primary.length ? <> {words(primary)}</> : null}
          {beside.length ? <Words size={13.5} tone="l3">{"  "}{words(beside)}</Words> : null}
        </Words>
        {end ? <Pill words={end.words} tone={end.tone} /> : null}
        {leads ? <View style={styles.lead} /> : null}
        {onPress ? <Chevron open={!!open} /> : null}
      </Press>
      {/* Beside the press, not in it: a screen reader finds no button in a button. */}
      {leads ? <Press label={"agent" in leads ? "Open the agent" : "chat" in leads ? "Open its chat" : "Open its page"} slop={8} sinks lit="transparent" onPress={() => go(leads)} style={[styles.lead, styles.over, onPress ? styles.beside : null]}><Icon name={"web" in leads ? "externalLink" : "arrowRight"} size={15} color={c.l2} /></Press> : null}
    </View>
  );
}
function leadsTo(words: readonly RowWords[]): Goes | null {
  for (const p of words) if (typeof p !== "string") {
    if (p.is === "chat") return { chat: p.id };
    if (p.is === "link") return { web: p.url };
  }
  return null;
}
function Part({ p, change }: { p: RowWords; change?: ChangeSaid }) {
  const c = useColors();
  if (typeof p === "string") return p;
  if (p.is === "file") return p.path.split(/[\\/]/).pop() || p.path;
  if (p.is === "counts") {
    const [added, removed] = change?.counts ?? [0, 0];
    return <Words size={13} style={digits}>{added ? <Words size={13} color={c.green}>{` +${added.toLocaleString("en-US")}`}</Words> : null}{removed ? <Words size={13} color={c.red}>{` −${removed.toLocaleString("en-US")}`}</Words> : null}</Words>;
  }
  if (p.is === "link") return p.url.replace(/^https?:\/\//, "");
  if (p.is === "chat") return <Words size={14.5} tone="indigo">{p.title}</Words>;
  if (p.is === "marks") return <Marked text={p.text} size={14.5} />;
  if (p.is === "errors" || p.is === "exit") return <Words size={13.5} tone="err">{p.text}</Words>;
  return p.text;
}
function Pill({ words, tone }: { words: string; tone: "green" | "red" | "gray" }) {
  const c = useColors();
  return <View style={[styles.pill, { backgroundColor: soft(c[tone], 0.15) }]}><Words size={11.5} weight={600} color={tone === "gray" ? c.l2 : c[tone]} numberOfLines={1} style={digits}>{words}</Words></View>;
}

const EDIT = (said: Given) => said.primary.find((p) => typeof p !== "string" && p.is === "file") as { path: string } | undefined;
const holdsCounts = (said: Given) => said.primary.some((p) => typeof p !== "string" && p.is === "counts");

/** Its chat sent the head of its result alone. */
const isCut = (call: any) => call.source === "archive" && call.id != null && !call.idless && !!call.preview && Number(call.chars) > String(call.preview).length;
const holdsResult = (b: RowBlock): boolean => b.is === "result" || b.is === "output" || ("parts" in b && b.parts.some(holdsResult));

export const Call = memo(function Call({ row }: { row: RowOf<"call"> }) {
  const { chat } = useHere();
  const { call, rev, live, open, turn, round } = row;
  // A call's record is moved in place: `rev` tells that it was.
  const said = useMemo(() => describeCall(call, { outcomes: true, live, change: true }), [call, rev, live]);
  const rest = useAsked(open && isCut(call) && said.body && holdsResult(said.body) ? chat.behind.result(turn, String(call.id)) : null);
  // Read whole, it is drawn as its head was.
  const whole = rest.said?.text;
  const body = useMemo(() => (whole ? describeCall({ ...call, preview: whole, chars: whole.length }, { outcomes: true, live, change: true }).body : said.body), [call, whole, live, said]);
  const path = holdsCounts(said) && call.state === "done" ? EDIT(said)?.path ?? "" : "";
  const change = useAsked(path ? chat.behind.change(turn, String(call.id), path, round) : null);
  return (
    <>
      <Line said={said} open={open} onPress={said.body && (() => chat.turn(row.key))} change={change.said} agent={call.sub?.agentId ? String(call.sub.agentId) : undefined} />
      {open && body ? (
        <View style={styles.body}>
          <Block b={body} row={row} change={change} />
          {rest.said ? (rest.said.words ? <Words size={13} line={19} tone="l3">{rest.said.words}</Words> : null) : rest.failed ? <Link onPress={rest.again}>The rest could not be read. Try again</Link> : rest.asks ? <Words size={13} tone="l3">Reading the whole result…</Words> : null}
        </View>
      ) : null}
    </>
  );
});

export const Group = memo(function Group({ row }: { row: RowOf<"group"> }) {
  const { chat } = useHere();
  const { calls, rev, family, open, key } = row;
  const said = useMemo(() => describeGroup(calls, family), [calls, rev, family]);
  return <Line said={said} open={open} onPress={() => chat.turn(key)} />;
});

export const Plan = memo(function Plan({ row: { items, live } }: { row: RowOf<"plan"> }) {
  return <View style={styles.body}><Card><Checklist items={items} live={live} /></Card></View>;
});
/** An agent's checklist, as it sent it. */
export const Checklist = ({ items, live }: { items: readonly any[]; live: boolean }) => (
  <Steps items={items.map((it) => ({ text: String(it?.text ?? it?.content ?? ""), state: it?.status === "done" || it?.status === "completed" ? "done" : it?.status === "doing" || it?.status === "in_progress" ? "doing" : "pending" }))} live={live} />
);
function Steps({ items, live }: { items: readonly { text: string; state: "done" | "doing" | "pending" }[]; live: boolean }) {
  const c = useColors();
  return items.map(({ text, state }, i) => (
    <View key={i} style={styles.item} accessible accessibilityLabel={`${text}, ${state === "pending" ? "to do" : state}`}>
      <View style={styles.sign}>{state === "doing" && live ? <Arc size={15} color={c.blue} /> : <Icon name={state === "done" ? "circleCheck" : "circle"} size={15} color={state === "done" ? c.green : state === "doing" ? c.blue : c.l3} />}</View>
      <Words size={14} line={20} tone={state === "done" ? "l2" : "l1"} style={styles.grow}>{text}</Words>
    </View>
  ));
}

type Inside = { row: RowOf<"call">; change: ReturnType<typeof useAsked<ChangeSaid>> };
const Blocks = ({ parts, ...inside }: { parts: readonly RowBlock[] } & Inside) => parts.map((b, i) => <Block key={i} b={b} {...inside} />);

/** A block of what a call opens to. */
function Block({ b, ...inside }: { b: RowBlock } & Inside) {
  const { go, chat } = useHere();
  const { key } = inside.row;
  switch (b.is) {
    case "box": return b.look === "stack" ? <Blocks parts={b.parts} {...inside} /> : <Card tight={b.look === "pictures"}><Blocks parts={b.parts} {...inside} /></Card>;
    case "result": return <Code id={`${key} result`} text={b.text} bad={b.fail} />;
    case "output": return <Code id={`${key} out`} text={b.text} bad={b.fail} tail />;
    case "live": return <Code id={`${key} live`} text={b.text} tail />;
    case "command": return <Code id={`${key} ran`} text={b.text} lead="$ " />;
    case "given":
    case "asked": return <Code id={`${key} given`} text={b.text} tone="l2" />;
    case "rest":
    case "note":
    case "none": return <Words size={13} line={19} tone="l3">{b.text}</Words>;
    case "label": return <Words size={12.5} weight={600} tone="l3">{b.text}</Words>;
    case "words":
    case "answer": return <Words size={14.5} line={21} selectable>{b.text}</Words>;
    case "question": return <Words size={14.5} line={21} weight={b.marks ? 400 : 500}>{b.marks ? <Marked text={b.text} size={14.5} /> : b.text}</Words>;
    case "markdown": return <Answer words={b.text} onOpen={go} />;
    case "more": return <More title={b.title} parts={b.parts} {...inside} />;
    case "plan": return <Steps items={b.items} live={b.live} />;
    case "tasks": return b.list.map(({ id, text }, i) => <Words key={i} size={14} line={20}><Words code size={12.5} tone="l3">{`${id}  `}</Words>{text}</Words>);
    case "errors": return (
      <>
        {b.list.map(({ at, text }, i) => <Words key={i} size={13.5} line={19}>{at ? <Words code size={12.5} tone="err">{`${at}  `}</Words> : null}{text}</Words>)}
        {b.more ? <Words size={13} tone="l3">{b.more}</Words> : null}
      </>
    );
    case "pictures": return b.away ? <Words size={13} line={19} tone="l3">{b.away}</Words> : (
      <>
        {b.list.length ? <Shots id={`${key} shots`} pictures={b.list} inset /> : null}
        {b.lost ? <Words size={13} line={19} tone="l3">{b.lost}</Words> : null}
      </>
    );
    case "image": return b.away ? <Words size={13} line={19} tone="l3">{b.away}</Words> : <Shots id={`${key} made`} pictures={[{ alt: b.alt || "A picture", ...standsIn(b.path, chat.folder()) }]} inset />;
    case "change": return <Change {...inside} />;
  }
}

/** A file its agent made, by the folder it is read in: its own, or the chat's where it is named from there. */
function standsIn(path: string, folder: string) {
  const cut = /^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(path) ? Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) : -1;
  return cut < 0 ? { cwd: folder, file: path } : { cwd: path.slice(0, cut) || "/", file: path.slice(cut + 1) };
}

function More({ title, parts, ...inside }: { title: string; parts: readonly RowBlock[] } & Inside) {
  // What stands folded in an open call unfolds with it: a phone has no room for a fold in a fold.
  return parts.length ? <View style={styles.more}><Words size={12.5} weight={600} tone="l3">{title}</Words><Blocks parts={parts} {...inside} /></View> : null;
}

function Change({ row, change: { said, failed, again } }: Inside) {
  if (!said) return failed ? <Link onPress={again}>The change could not be read. Try again</Link> : <Words size={13} tone="l3">Reading what it changed…</Words>;
  return (
    <Card>
      {said.patch ? <Patch id={row.key} patch={said.patch} /> : null}
      {said.words.map((words) => <Words key={words} size={13} line={19} tone="l3">{words}</Words>)}
    </Card>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: 9, minHeight: 34, marginLeft: -6, marginRight: -8, paddingLeft: 6, paddingRight: 8, borderRadius: 10 },
  words: { flex: 1, minWidth: 0 },
  lead: { width: 30, height: 30, alignItems: "center", justifyContent: "center" },
  over: { position: "absolute", top: 2, right: 0 },
  beside: { right: 24 },
  pill: { paddingHorizontal: 7, minHeight: 18, borderRadius: 9, justifyContent: "center", flexShrink: 0, maxWidth: 134 },
  body: { paddingTop: 3, paddingBottom: 9, gap: 8 },
  item: { flexDirection: "row", gap: 9 },
  sign: { width: 15, paddingTop: 2.5 },
  grow: { flex: 1 },
  more: { gap: 6 },
});
