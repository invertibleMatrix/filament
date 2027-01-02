// What goes on for the open chat: its turn, what waits for the person, its goal and its plan, who and what works for it,
// and what comes later. What can be ended is ended from here. The parts, their order and their words are the desktop's
// (conversation/status-panel.js, lib/status-words.js).
import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { agentTaskRows } from "../../../src/ui/harness/lib/agent-tasks.js";
import { rowWords, yourAsk } from "../../../src/ui/harness/lib/agent-words.js";
import { cancelTitle, comeBackRow, DROP_AGAIN_TITLE, idleWakeRow, wakeAgainLeft, wakeAgainWhen } from "../../../src/ui/harness/lib/come-back.js";
import { commandRows } from "../../../src/ui/harness/lib/commands.js";
import { compactingParts } from "../../../src/ui/harness/lib/compacting-words.js";
import { agentRow, askingRows, elapsed, nowWords, planAround, stillOpenRows, type StatusModel } from "../../../src/ui/harness/lib/status-words.js";
import { chatKey } from "../../../src/ui/rules/family.js";
import type { Done } from "../acts/acts";
import { SureSheet } from "../acts/sheets";
import { useDesk, useLists } from "../chats/desk";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Arc } from "../look/Mark";
import { digits, Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { Button } from "../parts/Button";
import { Label, Note, Well } from "../parts/Group";
import { Press } from "../parts/Press";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import { useToast } from "../parts/Toast";
import { useStore } from "../store/store";
import type { OpenChat } from "./open";
import { capsuleOf } from "./runs";
import { useStands, useTalk } from "./talk";

/** How often the newest lines of its commands are read while they are seen. */
const COMMANDS_MS = 2000;

export function StatusSheet() {
  const { chat } = useTalk();
  return chat ? <Its chat={chat} /> : null;
}

function useSecond() {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const each = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(each);
  }, []);
  return now;
}

/** Where its turn runs that this phone does not follow, "" for one that has only begun; null where none does. */
function useElsewhere({ now, place }: OpenChat) {
  const works = useDesk((desk) => !!desk.chats[chatKey(place.machine, place.chain)]?.running);
  const at = useStore(now, ({ rest }) => (rest.live?.window && rest.live.window !== "harness" ? String(rest.windows?.find((one: any) => one.window === rest.live.window)?.clientLabel || "another program") : ""));
  return works || at ? at : null;
}

function Its({ chat }: { chat: OpenChat }) {
  const { beside } = chat;
  const { place } = useTalk();
  const { box } = useMine();
  const say = useToast();
  const now = useSecond();
  const runs = useStands((state) => state.runs);
  const stopping = useStore(box.stops, () => !!box.stopping(place));
  useEffect(() => {
    beside.look("agents", "commands", "goal");
    const each = setInterval(() => { if (beside.now.get().commands?.length) beside.look("commands"); }, COMMANDS_MS);
    return () => clearInterval(each);
  }, [beside]);
  const { lead, more } = capsuleOf(runs, now);
  const { turn, compacting } = runs;
  const live = turn?.phase === "running" || turn?.phase === "asks";
  const elsewhere = useElsewhere(chat);
  // One that a turn makes stops with that turn.
  const alone = !!compacting?.stoppable;
  const stop = () => void (alone ? box.stopRoom(place) : box.stop(place)).catch((why: Error) => say(why.message));
  const parts = partsOf(runs, now);
  return (
    <Sheet
      title={lead || (elsewhere === null ? "Nothing runs now" : "Working")} sub={live && turn.startedAt ? `This turn, ${elapsed(now - turn.startedAt)} so far` : /\D/.test(more) ? more : undefined}
      end={live || alone ? <Button small icon="square" disabled={stopping} onPress={stop}>{stopping ? "Stopping…" : "Stop"}</Button> : undefined}
    >
      <SheetScroll>{parts.length ? parts : <Note>{!elsewhere ? "Nothing else runs for this chat now." : `Its turn runs in ${elsewhere}: what it does is shown there.`}</Note>}</SheetScroll>
    </Sheet>
  );
}

const partsOf = (runs: StatusModel, now: number): ReactNode[] => {
  const agents: any[] = [...(runs.subagents ?? [])];
  const asking = askingRows(agents);
  const at = agents.filter((row) => row.status === "running" && !yourAsk(row.progress));
  const open = stillOpenRows(agents);
  const plan = planAround(runs, { atWork: runs.turn?.phase === "running" });
  const { turn, compacting, wakeAgain, goal, agentTasks, commands, idleWake, comeBack, subagentsQueued: queued = 0 } = runs;
  const says = nowWords(runs, now);
  return [
    says ? <Well key="now"><Row name={says.title} does={compacting ? compactingParts({ ...compacting, since: compacting.since ?? now }, now).join(" · ") : says.facts} tone={says.tone === "error" ? "err" : says.tone === "warn" ? "needs" : says.still ? "still" : "runs"} /></Well> : null,
    asking.length ? <Asks key="asks" rows={asking} now={now} /> : null,
    open.length ? <Open key="open" rows={open} /> : null,
    wakeAgain ? <Again key="again" wake={wakeAgain} now={now} /> : null,
    goal ? <Goal key="goal" goal={goal} /> : null,
    plan && plan.done < plan.all ? <Plan key="plan" plan={plan} live={turn?.phase === "running"} now={now} /> : null,
    at.length || queued ? <Agents key="agents" rows={at} queued={queued} now={now} /> : null,
    agentTasks?.tasks.length ? <Tasks key="tasks" who={agentTasks.who} tasks={agentTasks.tasks} now={now} /> : null,
    commands?.length ? <Commands key="commands" runs={runs} now={now} /> : null,
    idleWake ? <Checks key="idle" wake={idleWake} now={now} /> : null,
    comeBack ? <Back key="back" back={comeBack} now={now} /> : null,
  ].filter(Boolean);
};

type RowProps = { name: string; does?: string; /** Its newest line, as it wrote it. */ line?: string; since?: number | null; now?: number; tone: "runs" | "still" | "needs" | "err"; end?: ReactNode; /** What a press on it opens. */ onPress?: () => void };
function Row({ name, does, line, since, now = 0, tone, end, onPress }: RowProps) {
  const c = useColors();
  const color = tone === "err" ? c.err : tone === "needs" ? c.needs : tone === "still" ? c.l3 : c.blue;
  const took = since ? elapsed(now - since) : "";
  return (
    <View style={styles.row}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Press disabled={!onPress} onPress={onPress} label={[name, does, line, took].filter(Boolean).join(", ")} style={styles.said}>
        <View style={styles.named}>
          <Words size={15} weight={500} line={20.5} numberOfLines={2} style={styles.fill}>{name}</Words>
          {took ? <Words size={13} tone="l2" style={digits}>{took}</Words> : null}
        </View>
        {does ? <Words size={13} tone="l2" line={18} numberOfLines={3}>{does}</Words> : null}
        {line ? <Words size={12} code tone="l3" line={17} numberOfLines={1}>{line}</Words> : null}
      </Press>
      {end}
    </View>
  );
}

/** Ends one of them, once: it says so until it is gone from the list, or could not be ended. */
function useHalts() {
  const { acts } = useTalk();
  const [halts, setHalts] = useState<readonly string[]>([]);
  const halt = (id: string, does: () => Promise<Done>) => {
    setHalts((was) => [...was, id]);
    void acts.run(does()).then((done) => { if (!done) setHalts((was) => was.filter((one) => one !== id)); });
  };
  return (id: string, name: string, does: () => Promise<Done>, first?: (go: () => void) => void) => (halts.includes(id)
    ? <Words size={13} tone="l2">stopping…</Words>
    : <Button small icon="square" label={`Stop ${name}`} onPress={() => (first ? first(() => halt(id, does)) : halt(id, does))} />);
}

/** An agent's own page. The sheet goes: it would lie over it. */
function useShown() {
  const { place } = useTalk();
  const { acts } = useLists();
  const { close } = useSheet();
  return (id: string) => {
    close();
    acts.agent(place, String(id));
  };
}

function Open({ rows }: { rows: ReturnType<typeof stillOpenRows> }) {
  const show = useShown();
  return (
    <View>
      <Label end={String(rows.length)}>Still open</Label>
      <Well>{rows.map(({ row, fact, tone }) => <Row key={row.id} onPress={() => show(row.id)} name={rowWords(row).name} does={fact} tone={tone === "error" ? "err" : "needs"} />)}</Well>
    </View>
  );
}

function Asks({ rows, now }: { rows: ReturnType<typeof askingRows>; now: number }) {
  const show = useShown();
  const { place } = useTalk();
  const { acts: does } = useMine();
  const stop = useHalts();
  return (
    <View>
      <Label end={String(rows.length)}>Waits for you</Label>
      <Well>{rows.map(({ id, name, since, asks }) => <Row key={id} onPress={() => show(id)} name={name} does={asks} since={since} now={now} tone="needs" end={stop(id, name, () => does.stopAgent(place, id))} />)}</Well>
    </View>
  );
}

function Agents({ rows, queued, now }: { rows: readonly any[]; queued: number; now: number }) {
  const show = useShown();
  const { place } = useTalk();
  const { acts: does } = useMine();
  const stop = useHalts();
  return (
    <View>
      <Label end={rows.length ? `${rows.length} running` : undefined}>Agents</Label>
      {rows.length ? <Well>{rows.map((row) => { const said = agentRow(row); return <Row key={row.id} onPress={() => show(row.id)} name={said.name} does={said.does} since={said.since} now={now} tone="runs" end={stop(String(row.id), said.name, () => does.stopAgent(place, String(row.id)))} />; })}</Well> : null}
      {queued ? <Note>{`${queued} message${queued === 1 ? "" : "s"} from agents open${queued === 1 ? "s" : ""} your next turn`}</Note> : null}
    </View>
  );
}

/** What its coding agent runs by itself. */
function Tasks({ who, tasks, now }: { who: string; tasks: readonly any[]; now: number }) {
  const { place } = useTalk();
  const { acts: does } = useMine();
  const stop = useHalts();
  const rows = agentTaskRows([...tasks]);
  return (
    <View>
      <Label end={`${rows.length} running`}>{`${who}’s tasks`}</Label>
      <Well>{rows.map(({ id, name, meta, since, said, stop: can }) => <Row key={id} name={name} does={[meta, said].filter(Boolean).join("\n")} since={since} now={now} tone="runs" end={can ? stop(id, name, () => does.stopTask(place, id)) : undefined} />)}</Well>
    </View>
  );
}

function Commands({ runs, now }: { runs: StatusModel; now: number }) {
  const { place } = useTalk();
  const { acts: does } = useMine();
  const { open } = useSheet();
  const stop = useHalts();
  const rows = commandRows(runs.commands, { cwd: runs.cwd, nameOf: runs.nameOf });
  const sure = (command: string) => (go: () => void) => open(
    <SureSheet title={`Stop “${command}”?`} sub="" read={async () => "It stops now, with everything it started. Its agent is told you stopped it, with its next turn; it is not woken for it."} yes="Stop" icon="square" onYes={go} />,
  );
  return (
    <View>
      <Label end={`${rows.length} running`}>Commands</Label>
      <Well>{rows.map(({ id, command, facts, line, since }) => <Row key={id} name={command} does={facts} line={line} since={since} now={now} tone="runs" end={stop(id, command, () => does.stopCommand(place, id, command), sure(command))} />)}</Well>
    </View>
  );
}

function Later({ label, row: { at, note, left }, end }: { label: string; row: { at: string; note: string; left: string }; end?: ReactNode }) {
  return <View><Label end={at}>{label}</Label><Well><Row name={note} does={left} tone="still" end={end} /></Well></View>;
}

function Checks({ wake, now }: { wake: Parameters<typeof idleWakeRow>[0]; now: number }) {
  const { at, words, left } = idleWakeRow(wake, now);
  return <Later label="Checks in" row={{ at, note: words, left }} />;
}

function Again({ wake, now }: { wake: Parameters<typeof wakeAgainWhen>[0]; now: number }) {
  const { acts, place } = useTalk();
  const { acts: does } = useMine();
  return (
    <View>
      <Later label="Tries again" row={{ at: wakeAgainWhen(wake, now), note: "Filament sends its turn again", left: wakeAgainLeft(wake, now) }} />
      <View style={styles.does}><Button small onPress={() => void acts.run(does.dropAgain(place))}>Don’t try again</Button></View>
      <Note>{DROP_AGAIN_TITLE.replace(/^Don't try again: this/, "This")}</Note>
    </View>
  );
}

function Back({ back, now }: { back: Parameters<typeof comeBackRow>[0]; now: number }) {
  const { acts, place } = useTalk();
  const { acts: does } = useMine();
  return <Later label="Comes back" row={comeBackRow(back, now)} end={<Button small label={cancelTitle(back)} onPress={() => void acts.run(does.cancelBack(place))}>Cancel</Button>} />;
}

function Goal({ goal }: { goal: any }) {
  const { acts, place } = useTalk();
  const { acts: does, box } = useMine();
  const { open, close } = useSheet();
  const [whole, setWhole] = useState(false);
  const { status = "active", revision, instructions, drive } = goal;
  const tell = (word: string) => {
    close();
    void box.post(place, `/goal ${word}${revision && word !== "status" ? ` @${revision}` : ""}`);
  };
  const [proposed, active] = [status === "proposed", status === "active"];
  const clear = () => open(
    <SureSheet title="Abandon this goal?" sub="" read={async () => "This ends the goal and stops future rounds. The conversation stays in your history."} yes="Abandon goal" onYes={() => tell("abandon")} />,
  );
  const facts = [goal.sizeClass && `Estimate for the original request · ${goal.sizeClass}`, goal.assumptions?.length && `Assumes ${goal.assumptions.join(" · ")}`, goal.warning, drive?.words].filter(Boolean);
  return (
    <View>
      <Label end={status.charAt(0).toUpperCase() + status.slice(1)}>Goal</Label>
      <Well>
        <View style={styles.goal}>
          <Words size={15} line={21}>{goal.slice || goal.text || ""}</Words>
          {instructions ? <Words size={13} tone="l2" line={18.5} numberOfLines={whole ? undefined : 4} onPress={() => setWhole(!whole)}>{instructions}</Words> : null}
          {facts.map((words) => <Words key={words} size={13} tone="l2" line={18.5}>{words}</Words>)}
        </View>
      </Well>
      {proposed || active ? (
        <View style={styles.does}>
          {!revision || !instructions ? <Button small onPress={() => tell("status")}>Review goal</Button> : null}
          {proposed && revision && instructions ? <Button small main onPress={() => tell("accept")}>Accept</Button> : null}
          {active && revision && instructions && drive?.halted ? <Button small main onPress={() => tell("go")}>Go on</Button> : null}
          {active && revision && drive && !drive.halted ? <Button small onPress={() => void acts.run(does.holdGoal(place, revision))}>Hold</Button> : null}
          {revision ? <Button small onPress={clear}>Clear</Button> : null}
        </View>
      ) : null}
    </View>
  );
}

/** The most parts a plan's strip draws one by one. */
const MARKS = 28;
function Plan({ plan: { done, all, items, more, marks }, live, now }: { plan: NonNullable<ReturnType<typeof planAround>>; live: boolean; now: number }) {
  const c = useColors();
  const colors = { done: c.green, doing: c.blue, next: c.ctl2 };
  const strip = marks.length <= MARKS ? marks.map((state) => ({ state, n: 1 })) : (["done", "doing", "next"] as const).map((state) => ({ state, n: marks.filter((one) => one === state).length })).filter(({ n }) => n);
  return (
    <View>
      <Label end={`${done} of ${all}`}>Progress</Label>
      <Well>
        <View style={styles.plan}>
          <View style={styles.strip} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>{strip.map(({ state, n }, i) => <View key={i} style={[styles.part, { flexGrow: n, backgroundColor: colors[state] }]} />)}</View>
          {items.map(({ text, state, since, step, id }) => (
            <View key={id ?? text} accessible accessibilityLabel={[text, step, state === "doing" ? "in progress" : state === "done" ? "done" : "to come"].filter(Boolean).join(", ")} style={styles.item}>
              <View style={styles.sign}>{state === "doing" && live ? <Arc size={15} color={c.blue} /> : <Icon name={state === "done" ? "circleCheck" : "circle"} size={16} color={state === "done" ? c.green : state === "doing" ? c.blue : c.l3} />}</View>
              <View style={styles.fill}>
                <Words size={14.5} line={20} tone={state === "doing" ? "l1" : "l2"} numberOfLines={2}>{text}</Words>
                {step ? <Words size={13} tone="l3" line={18} numberOfLines={1}>{step}</Words> : null}
              </View>
              {since ? <Words size={13} tone="l2" style={digits}>{elapsed(now - since)}</Words> : null}
            </View>
          ))}
        </View>
      </Well>
      {more ? <Note>{`${more} more to come`}</Note> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  said: { flex: 1, minWidth: 0, borderRadius: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 54, paddingVertical: 9, paddingLeft: 14, paddingRight: 10 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  named: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  does: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10, paddingHorizontal: 2 },
  goal: { gap: 6, paddingVertical: 12, paddingHorizontal: 14 },
  plan: { gap: 8, paddingVertical: 12, paddingHorizontal: 14 },
  strip: { flexDirection: "row", gap: 3, marginBottom: 3 },
  part: { flexBasis: 0, height: 5, borderRadius: 2.5 },
  item: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  sign: { width: 18, height: 20, alignItems: "center", justifyContent: "center" },
});
