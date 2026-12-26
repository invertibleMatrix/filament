// The rows of the left bar. Each reads its own chat, so what one chat does draws one row again; each draws its own
// piece of the lines that join a lead to its threads, so a row that comes or goes leaves none hanging.
import { memo, useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { soft } from "../look/colors";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Arc, Mark, makerOf, Tile } from "../look/Mark";
import { digits, Words } from "../look/Words";
import { SPRING } from "../move/settle";
import { Count } from "../parts/Button";
import { Press } from "../parts/Press";
import { foldNow, foldProject, foldThreads, useAge, useDesk, useLists, useView } from "./desk";
import type { Line, Place } from "./lines";
import type { Chat, Group, Machine } from "./types";

/** What a press or a hold on a row does. `row` is what was held. */
export type Touch = { open: (chat: string) => void; hold: (chat: string, row: View | null) => void; holdProject: (project: string, row: View | null) => void };

export const Row = memo(function Row({ line, touch }: { line: Line; touch: Touch }) {
  switch (line.kind) {
    case "section": return <Section line={line} />;
    case "group": return <GroupHead group={line.group} />;
    case "now": return <NowRow line={line} touch={touch} />;
    case "under": return <Under line={line} touch={touch} />;
    case "chat": return <ChatRow line={line} touch={touch} />;
    case "finished": return <Finished chat={line.chat} />;
    case "project": return <ProjectRow line={line} touch={touch} />;
    case "space": return <SpaceRow id={line.space} />;
    case "library": return <LibraryRow id={line.entry} />;
    case "limits": return <LimitsRow />;
  }
});

/** What a chat is up to, for one who hears its row and does not see its mark. */
const STATE = { needs: "waits for you", err: "failed", unread: "not read yet" } as const;
const told = (chat: Chat, age: string, machine?: Machine, more = "") =>
  [chat.title, chat.badge ? STATE[chat.badge] : chat.running ? "at work" : "", more, chat.branch, machine && `on ${machine.name}`, age].filter(Boolean).join(", ");

const useChat = (key: string) => useDesk((desk) => desk.chats[key] as Chat | undefined);
/** The machine a row wears: none while the bar shows one machine's chats alone. */
function useMachine(id = "") {
  const all = useView((view) => !view.machine);
  return useDesk((desk) => (all ? (desk.machines[id] as Machine | undefined) : undefined));
}

function On({ machine }: { machine?: Machine }) {
  const c = useColors();
  return machine ? <Icon name={machine.icon} size={15} color={c[machine.tone]} /> : null;
}
/** `slim`: beside a machine's icon that stands in no column. */
const Age = ({ children, slim }: { children: string | number; slim?: boolean }) => <Words size={12.5} tone="l3" numberOfLines={1} style={[digits, slim ? null : styles.age]}>{children}</Words>;

/** The piece of the lines a row under its lead draws: down its left side, and across to its mark. */
function Joint({ place, x, across, y }: { place: Place; x: number; across: number; y: number }) {
  const { tree } = useColors();
  return (
    <>
      <View style={[styles.line, { left: x, top: 0, backgroundColor: tree }, place === "last" ? { height: y } : styles.down]} />
      <View style={[styles.line, { left: x, top: y, width: across, height: 1.5, backgroundColor: tree }]} />
    </>
  );
}
/** The start of them, under the lead's own mark. */
function Stem({ x }: { x: number }) {
  const { tree } = useColors();
  return <View style={[styles.line, styles.stem, { left: x, backgroundColor: tree }]} />;
}

export function ChatRow({ line, touch, lifted }: { line: Extract<Line, { kind: "chat" }>; touch?: Touch; lifted?: boolean }) {
  const c = useColors();
  const { view } = useLists();
  const row = useRef<View>(null);
  const chat = useChat(line.chat);
  const current = useView((v) => v.chat === line.chat);
  const machine = useMachine(chat?.machine);
  const age = useAge(chat?.at ?? 0);
  if (!chat) return <View style={styles.row} />;
  const { place, threads } = line;
  const under = place === "thread" || place === "last";
  const open = place === "lead";
  const unread = chat.badge === "unread";
  const two = !!chat.branch;
  return (
    <View>
      {under && !lifted ? <Joint place={place} x={28} across={11} y={two ? 21 : 22} /> : null}
      <Press
        ref={row}
        testID={`chat-${line.chat}`}
        label={told(chat, age, machine, threads.length ? `${threads.length} thread${threads.length > 1 ? "s" : ""}` : "")}
        state={{ selected: current }}
        onPress={touch && (() => touch.open(line.chat))}
        onHold={touch && (() => touch.hold(line.chat, row.current))}
        style={[styles.row, two ? styles.two : null, lifted ? styles.lifted : null, under && !lifted ? styles.under : null, threads.length ? styles.folds : null, current && !lifted ? { backgroundColor: c.ctl } : null]}
      >
        <View style={two ? styles.markTwo : null}>
          <Mark maker={makerOf(chat.on)} running={chat.running} badge={chat.badge} over={lifted ? c.panel : c.bar} />
        </View>
        <View style={styles.fill}>
          <Words weight={unread ? 600 : 400} numberOfLines={1}>{chat.title}</Words>
          {two ? <Branch name={chat.branch!} ahead={chat.ahead} /> : null}
        </View>
        {threads.length && !open ? <Stack threads={threads} over={lifted ? c.panel : c.bar} /> : null}
        <View style={[styles.end, two ? styles.endTwo : null]}>
          <On machine={machine} />
          {threads.length ? null : <Age>{age}</Age>}
        </View>
      </Press>
      {open && !lifted ? <Stem x={28} /> : null}
      {threads.length ? <Fold chat={line.chat} open={open} name={chat.title} onPress={touch && (() => foldThreads(view, line.chat))} lifted={lifted} two={two} /> : null}
    </View>
  );
}

function Branch({ name, ahead }: { name: string; ahead?: number }) {
  const c = useColors();
  return (
    <View style={styles.branch}>
      <Icon name="gitBranch" size={13} color={c.l3} />
      <Words size={12.5} tone="l3" numberOfLines={1} style={styles.cuts}>{name}</Words>
      {ahead ? <View style={[styles.ahead, { backgroundColor: soft(c.yellow, 0.17) }]}><Words size={11} weight={600} tone="yellow" style={digits}>↑{ahead}</Words></View> : null}
    </View>
  );
}

/** The marks of threads that are folded away, three at most, and how many there are. */
function Stack({ threads, over }: { threads: readonly string[]; over: string }) {
  return (
    <View style={styles.stack}>
      {threads.slice(0, 3).map((key) => <Small key={key} chat={key} over={over} />)}
      <Words size={12} weight={500} tone="l3" style={digits}>{threads.length}</Words>
    </View>
  );
}
function Small({ chat: key, over }: { chat: string; over: string }) {
  const chat = useChat(key);
  return chat ? <Mark size={16} maker={makerOf(chat.on)} running={chat.running} badge={chat.badge} over={over} /> : null;
}

/** Beside the row and not in it: it is a button of its own, for a finger and for a screen reader. */
function Fold({ chat, open, name, onPress, lifted, two }: { chat: string; open: boolean; name: string; onPress?: () => void; lifted?: boolean; two: boolean }) {
  const c = useColors();
  const turn = useTurn(open, chat);
  return (
    <Press label={`${open ? "Fold" : "Show"} the threads of ${name}`} state={{ expanded: open }} onPress={onPress} style={[styles.fold, two ? styles.foldTwo : null, lifted ? styles.foldLifted : null]}>
      <Animated.View style={turn}><Icon name="chevronRight" size={16} color={c.l3} /></Animated.View>
    </Press>
  );
}
/** A chevron on its way round. Where the list has given its row to another chat meanwhile, it is there at once. */
function useTurn(open: boolean, chat: string) {
  const at = useSharedValue(open ? 1 : 0);
  const of = useRef(chat);
  useEffect(() => {
    at.value = of.current === chat ? withSpring(open ? 1 : 0, SPRING) : open ? 1 : 0;
    of.current = chat;
  }, [at, open, chat]);
  return useAnimatedStyle(() => ({ transform: [{ rotate: `${at.value * 90}deg` }] }));
}

function Finished({ chat }: { chat: string }) {
  const c = useColors();
  const { acts } = useLists();
  const n = useDesk((desk) => desk.chats[chat]?.finished ?? 0);
  return (
    <View>
      <Joint place="last" x={28} across={11} y={19} />
      <Press onPress={() => acts.ask("finished", chat)} style={[styles.row, styles.under, styles.finished]}>
        <Icon name="check" size={16} />
        <Words size={13.5} tone="l2" style={styles.fill}>{n} finished</Words>
        <Icon name="chevronRight" size={16} color={c.l3} />
      </Press>
    </View>
  );
}

export function NowRow({ line, touch, lifted }: { line: Extract<Line, { kind: "now" }>; touch?: Touch; lifted?: boolean }) {
  const row = useRef<View>(null);
  const chat = useChat(line.chat);
  const machine = useMachine(chat?.machine);
  const age = useAge(chat?.at ?? 0);
  const project = useDesk((desk) => desk.projects.find((p) => p.id === chat?.project));
  if (!chat) return <View style={styles.now} />;
  return (
    <View>
      <Press
        ref={row}
        testID={`now-${line.chat}`}
        label={told(chat, age, machine, [chat.fact, project?.name].filter(Boolean).join(", "))}
        onPress={touch && (() => touch.open(line.chat))}
        onHold={touch && (() => touch.hold(line.chat, row.current))}
        style={[styles.now, lifted ? styles.lifted : null]}
      >
        <View style={styles.nowTile}><Tile maker={makerOf(chat.on)} /></View>
        <View style={styles.grow}>
          <View style={styles.first}>
            <Words weight={chat.badge === "unread" ? 600 : 400} line={22} numberOfLines={1} style={styles.fill}>{chat.title}</Words>
            <On machine={machine} />
            <Age slim>{age}</Age>
          </View>
          <View style={styles.second}>
            {project ? <Chip project={project} /> : null}
            <Fact chat={chat} size={13.5} />
          </View>
        </View>
      </Press>
      {line.place === "lead" && !lifted ? <Stem x={30} /> : null}
    </View>
  );
}

function Chip({ project }: { project: { name: string; tone: Machine["tone"] } }) {
  const c = useColors();
  return (
    <View style={[styles.chip, { backgroundColor: soft(c[project.tone], 0.17) }]}>
      <Words size={11.5} weight={600} color={c[project.tone]} numberOfLines={1}>{project.name}</Words>
    </View>
  );
}
function Fact({ chat, size, tone = "l2" }: { chat: Chat; size: number; tone?: "l2" | "l3" }) {
  return <Words size={size} line={20} tone={chat.badge === "needs" ? "needs" : chat.badge === "err" ? "err" : tone} numberOfLines={1} style={[digits, styles.cuts]}>{chat.fact}</Words>;
}

export function Under({ line, touch, lifted }: { line: Extract<Line, { kind: "under" }>; touch?: Touch; lifted?: boolean }) {
  const c = useColors();
  const row = useRef<View>(null);
  const chat = useChat(line.chat);
  if (!chat) return <View style={styles.thread} />;
  return (
    <View>
      {lifted ? null : <Joint place={line.place} x={30} across={14} y={18} />}
      <Press
        ref={row}
        testID={`under-${line.chat}`}
        label={told(chat, "", undefined, chat.fact)}
        onPress={touch && (() => touch.open(line.chat))}
        onHold={touch && (() => touch.hold(line.chat, row.current))}
        style={[styles.thread, lifted ? styles.lifted : null]}
      >
        <Mark size={16} maker={makerOf(chat.on)} running={chat.running} badge={chat.badge} over={lifted ? c.panel : c.bar} />
        <Words size={14.5} numberOfLines={1} style={styles.fill}>{chat.title}</Words>
        <Fact chat={chat} size={13} tone="l3" />
      </Press>
    </View>
  );
}

function Section({ line: { title, waiting, open } }: { line: Extract<Line, { kind: "section" }> }) {
  const c = useColors();
  const { view, acts } = useLists();
  const words = <Words accessibilityRole="header" size={11.5} weight={600} tone="l3" style={styles.caps}>{title}</Words>;
  if (title === "Now")
    return (
      <Press label={`Now${waiting ? `, ${waiting} waiting for you` : ""}`} state={{ expanded: open }} onPress={() => foldNow(view)} lit="transparent" style={styles.section}>
        {words}
        {waiting ? <View style={styles.waiting}><Count n={waiting} /></View> : null}
        <View style={styles.sectionEnd}><View style={styles.act}><Icon name={open ? "chevronDown" : "chevronRight"} /></View></View>
      </Press>
    );
  const act = (icon: "plus" | "listFilter", label: string, what: string) => <Press key={what} label={label} onPress={() => acts.ask(what, "")} style={styles.act}><Icon name={icon} color={c.l2} /></Press>;
  return (
    <View style={styles.section}>
      {words}
      <View style={styles.sectionEnd}>
        {title === "Spaces" ? act("plus", "New Space", "new-space") : null}
        {title === "Projects" ? [act("plus", "Add a project", "add-project"), act("listFilter", "How the list is grouped and sorted", "filter")] : null}
      </View>
    </View>
  );
}

const GROUP: Record<Group, string> = { needs: "Needs you", works: "Working", done: "Done" };
function GroupHead({ group }: { group: Group }) {
  const c = useColors();
  const { acts } = useLists();
  return (
    <View style={styles.group}>
      {group === "works" ? <Arc size={10} width={1.6} color={c.l3} /> : <View style={[styles.dot, { backgroundColor: group === "needs" ? c.fill : c.green }]} />}
      <Words size={12.5} weight={600} tone="l3">{GROUP[group]}</Words>
      {group === "done" ? <Press label="Clear what is done" slop={8} onPress={acts.clearDone} style={styles.clear}><Words size={12.5} weight={500} tone="l2">Clear</Words></Press> : null}
    </View>
  );
}

export function ProjectRow({ line: { project: id, open }, touch, lifted }: { line: Extract<Line, { kind: "project" }>; touch?: Touch; lifted?: boolean }) {
  const c = useColors();
  const { view } = useLists();
  const row = useRef<View>(null);
  const project = useDesk((desk) => desk.projects.find((p) => p.id === id));
  if (!project) return <View style={styles.project} />;
  return (
    <Press
      ref={row}
      testID={`project-${id}`}
      label={`${project.name}, ${project.chats} chats`}
      state={{ expanded: open }}
      onPress={touch && (() => foldProject(view, id))}
      onHold={touch && (() => touch.holdProject(id, row.current))}
      style={[styles.row, styles.project, lifted ? styles.lifted : null]}
    >
      <Icon name={open ? "folderOpen" : "folder"} size={20} color={c[project.tone]} />
      <Words weight={600} numberOfLines={1} style={styles.fill}>{project.name}</Words>
      <Age>{project.chats}</Age>
    </Press>
  );
}

function SpaceRow({ id }: { id: string }) {
  const c = useColors();
  const { acts } = useLists();
  const name = useDesk((desk) => desk.spaces.find((space) => space.id === id)?.name);
  return (
    <Press onPress={() => acts.ask("space", id)} style={styles.row}>
      <Icon name="squareKanban" size={20} color={c.indigo} />
      <Words numberOfLines={1} style={styles.fill}>{name}</Words>
    </Press>
  );
}
function LibraryRow({ id }: { id: string }) {
  const { acts } = useLists();
  const entry = useDesk((desk) => desk.library.find((x) => x.id === id));
  if (!entry) return <View style={styles.row} />;
  return (
    <Press label={`${entry.name}, ${entry.n}`} onPress={() => acts.ask("library", id)} style={styles.row}>
      <Icon name={entry.icon} size={20} />
      <Words numberOfLines={1} style={styles.fill}>{entry.name}</Words>
      <Age>{entry.n}</Age>
    </Press>
  );
}
function LimitsRow() {
  const c = useColors();
  const { acts } = useLists();
  const limits = useDesk((desk) => desk.limits);
  return (
    <Press label={`Accounts and limits, ${limits.length}, the fullest at ${Math.max(...limits)} percent`} onPress={() => acts.ask("limits", "")} style={styles.row}>
      <Icon name="gauge" size={20} />
      <Words numberOfLines={1} style={styles.fill}>Accounts & limits</Words>
      <View style={styles.bars}>
        {limits.slice(0, 5).map((used, i) => <View key={i} style={[styles.bar, { height: 3 + (Math.min(100, used) / 100) * 11, backgroundColor: used > 80 ? c.fill : c.l3 }]} />)}
      </View>
      <Age>{limits.length}</Age>
    </Press>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44, marginHorizontal: 8, paddingLeft: 11, paddingRight: 8, borderRadius: 13 },
  two: { minHeight: 58, alignItems: "flex-start", paddingTop: 9 },
  markTwo: { marginTop: 2 },
  endTwo: { marginTop: 3 },
  under: { paddingLeft: 41 },
  lifted: { marginLeft: 0, marginRight: 0 },
  folds: { paddingRight: 36 },
  finished: { minHeight: 38 },
  fill: { flex: 1, minWidth: 0 },
  grow: { flex: 1, minWidth: 0 },
  cuts: { flexShrink: 1, minWidth: 0 },
  end: { flexDirection: "row", alignItems: "center", gap: 12 },
  age: { minWidth: 26, textAlign: "right" },
  branch: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 1 },
  ahead: { height: 17, paddingHorizontal: 6, borderRadius: 5.5, justifyContent: "center" },
  stack: { flexDirection: "row", alignItems: "center", gap: 7 },
  fold: { position: "absolute", right: 10, top: 2, width: 34, height: 40, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  foldTwo: { top: 0 },
  foldLifted: { right: 2 },
  line: { position: "absolute", width: 1.5, pointerEvents: "none" },
  down: { bottom: 0 },
  stem: { bottom: 0, height: 8 },
  now: { flexDirection: "row", gap: 12, minHeight: 61, marginHorizontal: 8, paddingTop: 8, paddingBottom: 9, paddingLeft: 11, paddingRight: 10, borderRadius: 13 },
  nowTile: { marginTop: 1, marginLeft: -3 },
  first: { flexDirection: "row", alignItems: "center", gap: 8 },
  second: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 2 },
  chip: { height: 18, paddingHorizontal: 7, borderRadius: 6, maxWidth: 130, justifyContent: "center" },
  thread: { flexDirection: "row", alignItems: "center", gap: 11, minHeight: 36, marginLeft: 44, marginRight: 8, paddingLeft: 9, paddingRight: 10, borderRadius: 11 },
  section: { flexDirection: "row", alignItems: "center", minHeight: 34, marginTop: 10, paddingLeft: 18, paddingRight: 10 },
  caps: { letterSpacing: 0.7, textTransform: "uppercase" },
  waiting: { marginLeft: 8 },
  sectionEnd: { flexDirection: "row", marginLeft: "auto" },
  act: { width: 40, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  group: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 28, paddingTop: 8, paddingHorizontal: 20, paddingBottom: 2 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  clear: { marginLeft: "auto", marginVertical: -4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  project: { minHeight: 42, marginTop: 4 },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 3, height: 14 },
  bar: { width: 4, borderRadius: 1.5 },
});
