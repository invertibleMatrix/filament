// The rows of the left bar. Each reads its own chat, so what one chat does draws one row again; each draws its own
// piece of the lines that join a lead to its threads, so a row that comes or goes leaves none hanging.
import { memo, useEffect, useRef, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import type { Machine as Paired } from "../../modules/filament-transport";
import { chipTone } from "../../../src/ui/harness/lib/bar-rows.js";
import { soft, type Tone } from "../look/colors";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Arc, Mark, makerOf, Tile, type Badge } from "../look/Mark";
import type { IconName } from "../look/shapes";
import { digits, Words } from "../look/Words";
import { MachineSheet } from "../machines/MachineSheet";
import { useMachines, useStanding } from "../machines/mine";
import { PairSheet } from "../machines/PairSheet";
import { standingWords } from "../machines/words";
import { SPRING } from "../move/settle";
import { Button, Count } from "../parts/Button";
import { rectOf, useMenu } from "../parts/Menu";
import { Press } from "../parts/Press";
import { useSheet } from "../parts/Sheet";
import { foldFinished, foldNow, foldProject, foldThreads, showOlder, useAge, useDesk, useLists, useView } from "./desk";
import { ROWS_SHOWN, type Branch, type Line } from "./lines";
import { FilterMenu } from "./menus";
import type { Chat, Group, RunsOn, Told } from "./types";

/** What a press or a hold on a row does. `row` is what was held. */
export type Touch = { open: (chat: string) => void; hold: (line: string, row: View | null) => void; holdProject: (project: string, row: View | null) => void };
type Of<K extends Line["kind"]> = Extract<Line, { kind: K }>;
type Held<K extends Line["kind"]> = { line: Of<K>; touch?: Touch; lifted?: boolean };

export const Row = memo(function Row({ line, touch }: { line: Line; touch: Touch }) {
  switch (line.kind) {
    case "section": return <Section line={line} />;
    case "alone": return <Alone />;
    case "unheard": return <Unheard id={line.machine} />;
    case "group": return <GroupHead group={line.group} />;
    case "now": return <NowRow line={line} touch={touch} />;
    case "under": return <Under line={line} touch={touch} />;
    case "earlier": return <Earlier n={line.n} />;
    case "chat": return <ChatRow line={line} touch={touch} />;
    case "finished": return <Finished line={line} />;
    case "time": return <Words accessibilityRole="header" size={12.5} weight={600} tone="l3" style={styles.under}>{line.name}</Words>;
    case "machine": return <MachineHead id={line.machine} />;
    case "none": return <Words size={13.5} tone="l3" style={styles.none}>{line.words}</Words>;
    case "project": return <ProjectRow line={line} touch={touch} />;
    case "older": return <Older line={line} />;
    case "space": return <SpaceRow id={line.space} />;
    case "library": return <LibraryRow id={line.entry} />;
  }
});

/** What a chat is up to, for one who hears its row and does not see its mark. */
const STATE = { needs: "waits for you", err: "failed", unread: "not read yet" } as const;
export const heard = (title: string, { badge, running }: { badge?: Badge; running: boolean }, ...more: string[]) =>
  [title, badge ? STATE[badge] : running ? "at work" : "", ...more].filter(Boolean).join(", ");
export const where = (runs: RunsOn | null) => (runs ? `${runs.going ? "going to" : "on"} ${runs.name}` : "");
const SILENT = "its machine does not answer";
const INSIDE = { round: "a round's", agent: "an agent's" } as const;

/** What was said of a chat, now or last: while a finger is on the list it still shows a row whose chat has left it. */
function useLast<T>(key: string, said: T | undefined) {
  const last = useRef({ key, said });
  if (said || last.current.key !== key) last.current = { key, said };
  return last.current.said;
}
const useChat = (key: string) => useLast(key, useDesk((desk) => desk.chats[key] as Chat | undefined));
const useTold = (key: string) => useLast(key, useDesk((desk) => desk.told[key] as Told | undefined));
/** Whether the machine that says this of its chat does not answer: the row is as it last stood. */
const useAway = (machine = "") => useDesk((desk) => !!desk.machines?.find((m) => m.id === machine)?.away);

export function On({ runs, size = 15 }: { runs: RunsOn | null; size?: number }) {
  const c = useColors();
  if (!runs) return null;
  const icon = <Icon name={runs.icon} size={size} color={runs.off ? c.l3 : c[runs.tone]} />;
  return runs.going ? <View style={styles.going}><Icon name="arrowRight" size={11} color={c.l3} />{icon}</View> : icon;
}
/** `slim`: beside a machine's icon that stands in no column. */
const Age = ({ children, slim }: { children: ReactNode; slim?: boolean }) => <Words size={12.5} tone="l3" numberOfLines={1} style={[digits, slim ? null : styles.age]}>{children}</Words>;

/** From one step of threads to the next. */
const STEP = 30;
/**
 * The lines that join a lead to its threads, as far as one row draws them: those that go past it to a later row, its own
 * down to its mark and across, and the start of those under it. `x`: the first step's.
 */
function Rails({ at: { step, lead, last, past }, x, y, across }: { at: Branch; x: number; y: number; across: number }) {
  const { tree } = useColors();
  const down = (key: string, left: number, ends: object) => <View key={key} style={[styles.line, { left, backgroundColor: tree }, ends]} />;
  const own = x + STEP * (step - 1);
  const by = Array.from({ length: step }, (_, i) => i).filter((s) => past & (1 << s));
  return (
    <>
      {by.map((s) => down(`past${s}`, x + STEP * (s - 1), styles.whole))}
      {step ? down("own", own, last ? { top: 0, height: y } : styles.whole) : null}
      {step ? <View style={[styles.line, { left: own, top: y, width: across, height: 1.5, backgroundColor: tree }]} /> : null}
      {lead ? down("lead", own + STEP, { top: y + 14, bottom: 0 }) : null}
    </>
  );
}

/** The machine a chat runs on, by its name in its own color. */
function OnNamed({ runs }: { runs: RunsOn }) {
  const c = useColors();
  const color = runs.off ? c.l3 : c[runs.tone];
  return (
    <>
      {runs.going ? <Icon name="arrowRight" size={11} color={c.l3} /> : null}
      <Icon name={runs.icon} size={13} color={color} />
      <Words size={12.5} weight={500} color={color} numberOfLines={1} style={styles.cuts}>{runs.name}</Words>
    </>
  );
}
/** A line under a row's title: whose thread it is, whose agents began it, where it works. */
function Beside({ icon, words, children }: { icon: IconName; words: string; children?: ReactNode }) {
  const c = useColors();
  return (
    <View style={styles.beside}>
      <Icon name={icon} size={13} color={c.l3} />
      <Words size={12.5} tone="l3" numberOfLines={1} style={styles.cuts}>{words}</Words>
      {children}
    </View>
  );
}
/** What its place holds that is not on main yet. */
function Apart({ words }: { words: string }) {
  const c = useColors();
  return <View style={[styles.apart, { backgroundColor: soft(c.yellow, 0.17) }]}><Words size={11} weight={600} tone="yellow" style={digits}>{words}</Words></View>;
}
function Places({ project = "", of = "", from, chat, runs = null }: { project?: string; of?: string; from: string; chat: Chat; runs?: RunsOn | null }) {
  return (
    <>
      {project ? <Beside icon="folder" words={project} /> : null}
      {from ? <Beside icon="bot" words={from} /> : null}
      {of ? <Beside icon="messagesSquare" words={of} /> : null}
      {runs || chat.where ? (
        <View style={styles.at}>
          {runs ? <View style={[styles.beside, styles.on]}><OnNamed runs={runs} /></View> : null}
          {chat.where ? <Beside icon="gitBranch" words={chat.where}>{chat.apart ? <Apart words={chat.apart.text} /> : null}</Beside> : null}
        </View>
      ) : null}
    </>
  );
}

export function ChatRow({ line, touch, lifted }: Held<"chat">) {
  const c = useColors();
  const { view } = useLists();
  const row = useRef<View>(null);
  const chat = useChat(line.chat);
  const away = useAway(chat?.machine);
  const current = useView((v) => v.chat === line.chat);
  const age = useAge(chat?.at ?? 0);
  if (!chat) return <View style={styles.row} />;
  const { threads, lead, of } = line;
  const step = lifted ? 0 : line.step;
  // Under the chat that began it, whose agents did needs no saying.
  const from = line.step ? "" : chat.from;
  const project = line.dated ? chat.project : "";
  const more = !!(project || from || of || chat.where);
  const kind = [chat.inside, chat.archived ? "archived" : ""].filter(Boolean).join(", ");
  const over = lifted ? c.panel : c.bar;
  return (
    <View>
      {lifted ? null : <Rails at={line} x={28} across={11} y={more ? 21 : 22} />}
      <Press
        ref={row}
        testID={`chat-${line.chat}`}
        label={heard(chat.title, chat, chat.inside ? `${INSIDE[chat.inside]} transcript` : "", chat.archived ? "archived" : "", line.said, project, from, of, chat.where, chat.apart?.title ?? "", where(chat.runs), age, away ? SILENT : "")}
        state={{ selected: current }}
        onPress={touch && (() => touch.open(line.chat))}
        onHold={touch && (() => touch.hold(line.id, row.current))}
        style={[styles.row, more ? styles.more : null, lifted ? styles.lifted : null, step ? { paddingLeft: 11 + STEP * step } : null, threads ? styles.folds : null, away ? styles.away : null, current && !lifted ? { backgroundColor: c.ctl } : null]}
      >
        <View style={more ? styles.markMore : null}>
          <Mark maker={makerOf(chat.on)} running={chat.running} badge={chat.badge} over={over} />
        </View>
        <View style={styles.fill}>
          <View style={styles.first}>
            <Words weight={chat.badge === "unread" ? 600 : 400} numberOfLines={1} style={styles.cuts}>{chat.title}</Words>
            {kind ? <Words size={12} tone="l3">{kind}</Words> : null}
          </View>
          <Places project={project} from={from} of={of} chat={chat} />
        </View>
        {line.stack.length ? <Stack chats={line.stack} over={over}>{threads}</Stack> : null}
        <View style={[styles.end, more ? styles.endMore : null]}>
          <On runs={chat.runs} />
          {threads ? null : <Age>{age}</Age>}
        </View>
      </Press>
      {threads ? <Fold chat={line.chat} open={lead} name={chat.title} onPress={touch && (() => foldThreads(view, line.chat))} lifted={lifted} more={more} /> : null}
    </View>
  );
}

/** The marks of chats that are folded away, and a number after them. */
function Stack({ chats, over, children }: { chats: readonly string[]; over: string; children?: ReactNode }) {
  return (
    <View style={styles.stack}>
      {chats.map((key) => <Small key={key} chat={key} over={over} />)}
      {children ? <Words size={12} weight={500} tone="l3" style={digits}>{children}</Words> : null}
    </View>
  );
}
function Small({ chat: key, over }: { chat: string; over: string }) {
  const chat = useChat(key);
  // One that finished since you looked says nothing here.
  return chat ? <Mark size={16} maker={makerOf(chat.on)} running={chat.running} badge={chat.badge === "unread" ? undefined : chat.badge} over={over} /> : null;
}

/** Beside the row and not in it: it is a button of its own, for a finger and for a screen reader. */
function Fold({ chat, open, name, onPress, lifted, more }: { chat: string; open: boolean; name: string; onPress?: () => void; lifted?: boolean; more: boolean }) {
  const c = useColors();
  const turn = useTurn(open, chat);
  return (
    <Press label={`${open ? "Fold" : "Show"} the threads of ${name}`} state={{ expanded: open }} onPress={onPress} style={[styles.fold, more ? styles.foldMore : null, lifted ? styles.foldLifted : null]}>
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

function Finished({ line }: { line: Of<"finished"> }) {
  const c = useColors();
  const { view } = useLists();
  const turn = useTurn(line.open, line.id);
  return (
    <View>
      <Rails at={line} x={line.now ? 30 : 28} across={line.now ? 14 : 11} y={line.now ? 18 : 19} />
      <Press label={`${line.n} finished`} state={{ expanded: line.open }} onPress={() => foldFinished(view, line.chat)} style={line.now ? styles.thread : [styles.row, styles.finished]}>
        <Icon name="check" size={16} />
        <Words size={13.5} tone="l2" style={styles.fill}>{line.n} finished</Words>
        <Animated.View style={turn}><Icon name="chevronRight" size={16} color={c.l3} /></Animated.View>
      </Press>
    </View>
  );
}

export function NowRow({ line, touch, lifted }: Held<"now">) {
  const row = useRef<View>(null);
  const chat = useChat(line.chat);
  const told = useTold(line.chat);
  const away = useAway(chat?.machine);
  const age = useAge(told?.at ?? 0, told?.due);
  const { tree } = useColors();
  if (!chat || !told) return <View style={styles.now} />;
  return (
    <View>
      <Press
        ref={row}
        testID={`now-${line.chat}`}
        label={heard(chat.title, told, told.fact, chat.project, chat.from, chat.where, chat.apart?.title ?? "", where(chat.runs), age, away ? SILENT : "")}
        onPress={touch && (() => touch.open(line.chat))}
        onHold={touch && !chat.agent ? () => touch.hold(line.id, row.current) : undefined}
        style={[styles.now, away ? styles.away : null, lifted ? styles.lifted : null]}
      >
        <View style={styles.nowTile}><Tile maker={makerOf(chat.on)} /></View>
        <View style={styles.fill}>
          <View style={styles.first}>
            <Words weight={told.badge === "unread" ? 600 : 400} line={22} numberOfLines={1} style={styles.fill}>{chat.title}</Words>
            <Age slim>{age}</Age>
          </View>
          <View style={styles.second}>
            {chat.project ? <Chip name={chat.project} /> : null}
            <Fact told={told} size={13.5} />
          </View>
          <Places from={chat.from} chat={chat} runs={chat.runs} />
        </View>
      </Press>
      {line.lead && !lifted ? <View style={[styles.line, styles.stem, { backgroundColor: tree }]} /> : null}
    </View>
  );
}

export function Chip({ name }: { name: string }) {
  const c = useColors();
  const color = c[chipTone(name) as Tone];
  return <View style={[styles.chip, { backgroundColor: soft(color, 0.17) }]}><Words size={11.5} weight={600} color={color} numberOfLines={1}>{name}</Words></View>;
}
function Fact({ told, size, tone = "l2" }: { told: Told; size: number; tone?: "l2" | "l3" }) {
  return <Words size={size} line={20} tone={told.tone || tone} numberOfLines={1} style={[digits, styles.cuts]}>{told.fact}</Words>;
}

export function Under({ line, touch, lifted }: Held<"under">) {
  const c = useColors();
  const row = useRef<View>(null);
  const chat = useChat(line.chat);
  const told = useTold(line.chat);
  const away = useAway(chat?.machine);
  const age = useAge(told?.at ?? 0);
  if (!chat || !told) return <View style={styles.thread} />;
  const { of } = line;
  const says = told.tone || told.running ? told.fact : "";
  return (
    <View>
      {lifted ? null : <Rails at={line} x={30} across={14} y={18} />}
      <Press
        ref={row}
        testID={`under-${line.chat}`}
        label={heard(chat.title, told, says || age, of, where(chat.runs), away ? SILENT : "")}
        onPress={touch && (() => touch.open(line.chat))}
        onHold={touch && !chat.agent ? () => touch.hold(line.id, row.current) : undefined}
        style={[styles.thread, of ? styles.threadOf : null, away ? styles.away : null, lifted ? styles.lifted : { marginLeft: 14 + STEP * line.step }]}
      >
        <View style={of ? styles.markOf : null}><Mark size={16} maker={makerOf(chat.on)} running={told.running} badge={told.badge} over={lifted ? c.panel : c.bar} /></View>
        <View testID="thread-name" style={styles.name}>
          <Words size={14.5} numberOfLines={1}>{chat.title}</Words>
          {of ? <Beside icon="messagesSquare" words={of} /> : null}
        </View>
        {says ? <View testID="thread-fact" style={styles.says}><Fact told={told} size={13} tone="l3" /></View> : <Age slim>{age}</Age>}
        <On runs={chat.runs} size={14} />
      </Press>
    </View>
  );
}

/** What asks for more of a list than it shows. */
function More({ words, onPress, id }: { words: string; onPress: () => void; id: string }) {
  return <Press testID={id} onPress={onPress} style={[styles.row, styles.ask]}><Words size={13.5} weight={500} tone="l2">{words}</Words></Press>;
}
function Earlier({ n }: { n: number }) {
  const { view } = useLists();
  return <More id="earlier" words={`Earlier (${n})`} onPress={() => view.set({ earlier: true })} />;
}
function Older({ line: { project, n, shown } }: { line: Of<"older"> }) {
  const { view } = useLists();
  return <More id={`older-${project}`} words={`Show older (${n})`} onPress={() => showOlder(view, project, shown + ROWS_SHOWN)} />;
}

function Section({ line: { title, waiting, open, quiet } }: { line: Of<"section"> }) {
  const c = useColors();
  const { view, acts } = useLists();
  const menu = useMenu();
  const filter = useRef<View>(null);
  const words = <Words accessibilityRole="header" size={11.5} weight={600} tone="l3" style={styles.caps}>{title}</Words>;
  if (title === "Now" && quiet) return <View style={styles.section}>{words}<Words size={12.5} tone="l3" numberOfLines={1} style={styles.quiet}>Nothing running</Words></View>;
  if (title === "Now")
    return (
      <Press label={`Now${waiting ? `, ${waiting} waiting for you` : ""}`} state={{ expanded: open }} onPress={() => foldNow(view)} lit="transparent" style={styles.section}>
        {words}
        {waiting ? <View style={styles.waiting}><Count n={waiting} /></View> : null}
        <View style={styles.sectionEnd}><View style={styles.act}><Icon name={open ? "chevronDown" : "chevronRight"} /></View></View>
      </Press>
    );
  const add = (label: string, what: string) => <Press label={label} onPress={() => acts.ask(what, "")} style={styles.act}><Icon name="plus" color={c.l2} /></Press>;
  return (
    <View style={styles.section}>
      {words}
      <View style={styles.sectionEnd}>
        {title === "Spaces" ? add("New Space", "new-space") : null}
        {title === "Projects" || title === "Chats" ? (
          <>
            {add("Add a project", "add-project")}
            <Press ref={filter} label="Filter and sort" onPress={() => menu.open({ at: rectOf(filter.current), body: <FilterMenu /> })} style={styles.act}><Icon name="listFilter" color={c.l2} /></Press>
          </>
        ) : null}
      </View>
    </View>
  );
}

function MachineHead({ id }: { id: string }) {
  const c = useColors();
  const machine = useDesk((desk) => desk.machines?.find((m) => m.id === id));
  if (!machine) return <View style={styles.group} />;
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={[machine.name, machine.away ? "does not answer" : ""].filter(Boolean).join(", ")} style={styles.machine}>
      <Icon name={machine.icon} size={15} color={machine.away ? c.l3 : c[machine.tone]} />
      <Words size={12.5} weight={600} tone="l3" numberOfLines={1} style={styles.cuts}>{machine.name}</Words>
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
      <Words accessibilityRole="header" size={12.5} weight={600} tone="l3">{GROUP[group]}</Words>
      {group === "done" ? <Press label="Clear what is done" slop={8} onPress={() => acts.clearDone()} style={styles.clear}><Words size={12.5} weight={500} tone="l2">Clear</Words></Press> : null}
    </View>
  );
}

/** The first thing the app shows: with no computer there is nothing to list. */
export function Alone() {
  const { open } = useSheet();
  return (
    <View style={styles.alone}>
      <Tile icon="monitor" tone="indigo" size={56} />
      <Words size={19} weight={600} style={styles.middle}>Pair this phone with a computer</Words>
      <Words tone="l2" line={21} style={styles.middle}>It does the work, and its chats come here. On the computer, open Filament's Settings, then Machines, and make a code.</Words>
      <Button main icon="plus" onPress={() => open(<PairSheet />)}>Pair a machine</Button>
    </View>
  );
}
/** A machine that has told no chat yet, and why. */
export function Unheard({ id }: { id: string }) {
  const machine = useMachines((now) => now.all?.find((one) => one.id === id));
  return machine ? <UnheardOf machine={machine} /> : null;
}
function UnheardOf({ machine }: { machine: Paired }) {
  const c = useColors();
  const { open } = useSheet();
  const { id, name } = machine;
  const old = useMachines((now) => !!now.about[id]?.old);
  const standing = useStanding(machine);
  const look = useDesk((desk) => desk.machines?.find((m) => m.id === id));
  const words = standing.state === "live" && !old ? "Reading its chats" : standingWords(machine, standing, old);
  return (
    <Press testID={`unheard-${id}`} label={`${name}, ${words}`} onPress={() => open(<MachineSheet id={id} />)} style={[styles.row, styles.two]}>
      <Icon name={look?.icon ?? "monitor"} size={20} color={look ? c[look.tone] : c.l2} />
      <View style={styles.fill}>
        <Words numberOfLines={1}>{name}</Words>
        <Words size={12.5} tone="l2">{words}</Words>
      </View>
      <Icon name="chevronRight" size={16} color={c.l3} />
    </Press>
  );
}

export function ProjectRow({ line: { project: id, open }, touch, lifted }: Held<"project">) {
  const c = useColors();
  const { view } = useLists();
  const row = useRef<View>(null);
  const project = useDesk((desk) => desk.projects.find((p) => p.id === id));
  const machines = useDesk((desk) => desk.machines);
  if (!project) return <View style={styles.project} />;
  const on = (machines ?? []).filter((m) => project.on.includes(m.id));
  return (
    <Press
      ref={row}
      testID={`project-${id}`}
      label={[project.name, `${project.chats} chat${project.chats === 1 ? "" : "s"}`, open ? "" : project.said, ...on.map((m) => `on ${m.name}`)].filter(Boolean).join(", ")}
      state={{ expanded: open }}
      onPress={touch && (() => foldProject(view, id, !open))}
      onHold={touch && (() => touch.holdProject(id, row.current))}
      style={[styles.row, styles.project, lifted ? styles.lifted : null]}
    >
      <Icon name={open ? "folderOpen" : "folder"} size={20} color={c[project.tone]} />
      <View style={styles.named}>
        <Words weight={600} numberOfLines={1} style={styles.cuts}>{project.name}</Words>
        {on.map((m) => <Icon key={m.id} name={m.icon} size={14} color={m.away ? c.l3 : c[m.tone]} />)}
      </View>
      {open || !project.stack.length ? null : <Stack chats={project.stack} over={lifted ? c.panel : c.bar}>{project.more ? `+${project.more}` : null}</Stack>}
      <Age>{project.chats}</Age>
    </Press>
  );
}

function SpaceRow({ id }: { id: string }) {
  const c = useColors();
  const { acts } = useLists();
  const space = useDesk((desk) => desk.spaces.find((one) => one.id === id));
  if (!space) return <View style={styles.row} />;
  return (
    <Press testID={`space-${id}`} label={[space.name, space.said].filter(Boolean).join(", ")} onPress={() => acts.ask("space", id)} style={styles.row}>
      <Icon name="layoutGrid" size={20} color={c[space.tone]} />
      <Words numberOfLines={1} style={styles.fill}>{space.name}</Words>
      {space.stack.length ? <Stack chats={space.stack} over={c.bar}>{space.more ? `+${space.more}` : null}</Stack> : null}
    </Press>
  );
}
function LibraryRow({ id }: { id: string }) {
  const { acts } = useLists();
  const entry = useDesk((desk) => desk.library.find((x) => x.id === id));
  if (!entry) return <View style={styles.row} />;
  const n = entry.n?.toLocaleString("en-US") ?? "";
  return (
    <Press label={[entry.name, n].filter(Boolean).join(", ")} onPress={() => acts.ask("library", id)} style={styles.row}>
      <Icon name={entry.icon} size={20} />
      <Words numberOfLines={1} style={styles.fill}>{entry.name}</Words>
      <Age>{n}</Age>
    </Press>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44, marginHorizontal: 8, paddingLeft: 11, paddingRight: 8, borderRadius: 13 },
  two: { minHeight: 56 },
  more: { minHeight: 58, alignItems: "flex-start", paddingTop: 9, paddingBottom: 9 },
  markMore: { marginTop: 2 },
  endMore: { marginTop: 3 },
  away: { opacity: 0.5 },
  lifted: { marginLeft: 0, marginRight: 0 },
  folds: { paddingRight: 36 },
  finished: { minHeight: 38, paddingLeft: 41 },
  ask: { minHeight: 38, paddingLeft: 43 },
  fill: { flex: 1, minWidth: 0 },
  cuts: { flexShrink: 1, minWidth: 0 },
  named: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 },
  end: { flexDirection: "row", alignItems: "center", gap: 12 },
  going: { flexDirection: "row", alignItems: "center", gap: 2 },
  age: { minWidth: 26, textAlign: "right" },
  beside: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 1, flexShrink: 1, minWidth: 0 },
  at: { flexDirection: "row", alignItems: "center", gap: 10 },
  // The branch is cut before the machine's name is.
  on: { flexShrink: 0, maxWidth: "60%" },
  apart: { minHeight: 17, paddingHorizontal: 6, borderRadius: 5.5, justifyContent: "center" },
  stack: { flexDirection: "row", alignItems: "center", gap: 7 },
  fold: { position: "absolute", right: 10, top: 2, width: 34, height: 40, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  foldMore: { top: 0 },
  foldLifted: { right: 2 },
  line: { position: "absolute", width: 1.5, pointerEvents: "none" },
  whole: { top: 0, bottom: 0 },
  stem: { left: 30, bottom: 0, height: 8 },
  now: { flexDirection: "row", gap: 12, minHeight: 61, marginHorizontal: 8, paddingTop: 8, paddingBottom: 9, paddingLeft: 11, paddingRight: 10, borderRadius: 13 },
  nowTile: { marginTop: 1, marginLeft: -3 },
  first: { flexDirection: "row", alignItems: "center", gap: 8 },
  second: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 2 },
  chip: { minHeight: 18, paddingHorizontal: 7, borderRadius: 6, maxWidth: 130, justifyContent: "center" },
  thread: { flexDirection: "row", alignItems: "center", gap: 11, minHeight: 36, marginLeft: 44, marginRight: 8, paddingLeft: 9, paddingRight: 10, borderRadius: 11 },
  threadOf: { minHeight: 52, alignItems: "flex-start", paddingTop: 8 },
  // The name has the room it takes, and what its work is at is cut before it, down to a few words.
  name: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  says: { flexShrink: 1000, minWidth: 88, alignItems: "flex-end" },
  markOf: { marginTop: 2 },
  section: { flexDirection: "row", alignItems: "center", minHeight: 34, marginTop: 10, paddingLeft: 18, paddingRight: 10 },
  caps: { letterSpacing: 0.7, textTransform: "uppercase" },
  waiting: { marginLeft: 8 },
  quiet: { flexShrink: 1, marginLeft: 10 },
  sectionEnd: { flexDirection: "row", marginLeft: "auto" },
  act: { width: 40, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  group: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 28, paddingTop: 8, paddingHorizontal: 20, paddingBottom: 2 },
  machine: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 32, paddingTop: 10, paddingHorizontal: 20 },
  under: { minHeight: 28, paddingTop: 10, paddingHorizontal: 20 },
  none: { paddingHorizontal: 20, paddingVertical: 8 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  clear: { marginLeft: "auto", marginVertical: -4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  project: { minHeight: 42, marginTop: 4 },
  alone: { alignItems: "center", gap: 14, paddingTop: 96, paddingHorizontal: 36 },
  middle: { textAlign: "center" },
});
