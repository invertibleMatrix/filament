// A chat's plan: its task graph down the screen, what is over folded at its top, each task opening whole; or the
// checklist its agent keeps. A plan that waits for the person is approved here, or changed with words of theirs.
import { FlashList } from "@shopify/flash-list";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { headFigures, nowLine, PLANNER_WORDS, tookWords } from "../../../../src/ui/harness/lib/graph-words.js";
import { PLAN_GO_TEXT, PLAN_WORD } from "../../../../src/ui/harness/lib/plan-ask.js";
import { drawnState } from "../../../../src/ui/harness/lib/plan-state.js";
import { chatKey } from "../../../../src/ui/rules/family.js";
import type { Place } from "../../acts/changes";
import { Buttons, Question } from "../../asks/parts";
import { Checklist } from "../../chat/Call";
import type { OpenChat } from "../../chat/open";
import type { Read } from "../../chat/reading";
import { Link } from "../../chat/parts";
import { useDesk, useLists } from "../../chats/desk";
import { useColors } from "../../look/Look";
import { Arc } from "../../look/Mark";
import { digits, Words } from "../../look/Words";
import { useMine } from "../../machines/mine";
import { useDeep } from "../../move/Deep";
import { Button, Round } from "../../parts/Button";
import { Press } from "../../parts/Press";
import { Scroll } from "../../parts/Scroll";
import { createStore, useStore } from "../../store/store";
import { besideNone } from "../browser/words";
import { KeptRows } from "./Kept";
import { foldable, rowsOf, widest, type PlanRow, type Task } from "./lanes";
import { createPlan, standsOf, type PlanStore, type Stands } from "./plan";
import { StateMark, TaskRow } from "./Row";
import { TaskPage } from "./TaskPage";

const NONE: readonly any[] = [];
const UNREAD = createStore<Pick<Read, "turns" | "live">>({ turns: [], live: null });

/** A chat's plan as it moves while it is looked at. */
export function usePlan(place: Place, store: PlanStore, older = false): Stands {
  const { chats } = useMine();
  const chat = chats.at(chatKey(place.machine, place.chain));
  const said = useStore(store.now, ({ graph }) => graph);
  const turns = useStore(chat?.now ?? UNREAD, ({ turns }) => turns);
  const live = useStore(chat?.now ?? UNREAD, ({ live }) => live);
  const agents: readonly any[] = useStore(chat?.beside.now ?? besideNone, ({ agents }) => agents?.subagents) ?? NONE;
  return useMemo(() => standsOf(said, { turns, live }, agents, older), [agents, live, older, said, turns]);
}
/** How far its plan is, as its turns tell it; null for none they told. */
export function usePlanCount(chat: OpenChat | null) {
  const turns = useStore(chat?.now ?? UNREAD, ({ turns }) => turns);
  const live = useStore(chat?.now ?? UNREAD, ({ live }) => live);
  return useMemo(() => {
    const { graph, steps, shows } = standsOf(undefined, { turns, live }, NONE, false);
    return shows === "graph" ? { done: graph.counts.done, all: graph.counts.total - graph.counts.dropped } : shows ? { done: steps.filter(isDone).length, all: steps.length } : null;
  }, [live, turns]);
}
const isDone = ({ status }: { status: string }) => status === "done" || status === "completed";

/** A minute's clock for what says how long. */
export function useMinute() {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const each = setInterval(() => tick(Date.now()), 30_000);
    return () => clearInterval(each);
  }, []);
  return now;
}

export function PlanPage({ place }: { place: Place }) {
  const c = useColors();
  const { send } = useMine();
  const { top } = useSafeAreaInsets();
  const { close } = useDeep();
  const key = chatKey(place.machine, place.chain);
  const [store] = useState(() => createPlan({ place, send }));
  const [older, showOlder] = useState(false);
  const stands = usePlan(place, store, older);
  const { graph, steps, shows, other } = stands;
  const now = useMinute();
  const read = useStore(store.now, ({ graph }) => graph !== undefined);
  const why = useStore(store.now, ({ why }) => why);
  // It is read again as a turn begins or ends, and while one runs.
  const runs = useDesk((desk) => !!desk.chats[key]?.running);
  const works = runs || !!graph?.tasks?.some((t: any) => t.agent && (t.state === "running" || t.state === "review" || t.state === "checking"));
  useEffect(() => store.start(() => works), [store, works]);
  const figures = shows === "graph" ? headFigures(graph, stands.progress, now) : [];
  const done = steps.filter(isDone).length;
  return (
    <View testID="plan" style={styles.whole}>
      <View style={[styles.head, { paddingTop: top + 4, borderBottomColor: c.hair }]}>
        <Round icon="chevronLeft" label="Back" onPress={close} />
        <View style={styles.fill}>
          <Words accessibilityRole="header" size={17} weight={600}>Plan</Words>
          <Words size={13} tone="l2" numberOfLines={1} style={digits}>
            {shows === "checklist" ? `${done} of ${steps.length} done` : figures.map(({ text, call }, i) => <Words key={text} size={13} tone={call === "failed" ? "err" : call ? "needs" : "l2"} style={digits}>{`${i ? " · " : ""}${text}`}</Words>)}
          </Words>
        </View>
        {other ? <Button small onPress={() => showOlder(!older)}>{shows === "graph" ? "Show the checklist" : "Show the graph"}</Button> : null}
      </View>
      {shows === "graph" ? <Graph stands={stands} store={store} place={place} now={now} />
        : shows === "checklist" ? <Scroll contentContainerStyle={styles.steps}><Checklist items={steps} live={stands.atWork} /></Scroll>
        : (
          <View style={styles.none} accessibilityLiveRegion="polite">
            {!read && !why ? <Arc size={22} color={c.l3} /> : <Words tone="l2" line={22} style={styles.middle}>{why || "No plan yet. Ask your agent for one with /plan and what to plan."}</Words>}
            {why ? <Button small onPress={() => void store.look()}>Try again</Button> : null}
          </View>
        )}
    </View>
  );
}

function factOf(t: any, byId: Map<string, any>, graph: any, stands: Stands, now: number): string {
  const state = drawnState(t, stands.progress);
  if (state === "done" && t.startedAt && t.endedAt) return tookWords(t.endedAt - t.startedAt);
  const kids = (t.subtasks ?? []).map((id: string) => byId.get(id)).filter((one: any) => one && one.state !== "dropped");
  const counted = kids.length ? `${kids.filter((one: any) => one.state === "done").length} of ${kids.length} done` : "";
  return [t.blocked ? "blocked" : "", counted, counted && state !== "underway" ? "" : nowLine(t, byId, now, graph, stands.progress, PLANNER_WORDS)].filter(Boolean).join(" · ");
}

type Entry = { key: string } & ({ fold: number } | { row: PlanRow });
function Graph({ stands, store, place, now }: { stands: Stands; store: PlanStore; place: Place; now: number }) {
  const { bottom } = useSafeAreaInsets();
  const { open } = useDeep();
  const { graph } = stands;
  const tasks: readonly Task[] = graph.tasks;
  const byId = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);
  /** The steps the person folded or unfolded. One is open as long as it is not over. */
  const [turned, setTurned] = useState<Readonly<Record<string, boolean>>>({});
  const [past, showPast] = useState(false);
  const rows = useMemo(() => rowsOf(tasks, (step) => turned[step.id] ?? !(step.state === "done" || step.state === "dropped")), [tasks, turned]);
  const over = foldable(rows);
  const wide = widest(rows);
  const innerWide = Math.max(1, ...rows.map(({ inner }) => (inner ? Math.max(inner.at, ...inner.by) + 1 : 1)));
  const entries = useMemo<readonly Entry[]>(() => [
    ...(over ? [{ key: "past", fold: rows.slice(0, over).reduce((n, { task }) => n + (task.subtasks?.length || 1), 0) }] : []),
    ...rows.slice(past ? 0 : over).map((row) => ({ key: row.task.id, row })),
  ], [over, past, rows]);
  const show = useCallback((id: string) => open(<TaskPage place={place} store={store} first={id} />), [open, place, store]);
  const turn = useCallback((id: string) => setTurned((was) => ({ ...was, [id]: !(was[id] ?? !["done", "dropped"].includes(byId.get(id)?.state ?? "")) })), [byId]);
  return (
    <FlashList
      testID="graph" data={entries} keyExtractor={({ key }) => key} getItemType={(one) => ("fold" in one ? "fold" : "row")} extraData={[stands, now, wide, innerWide]}
      ListHeaderComponent={<Head stands={stands} store={store} place={place} />}
      renderItem={({ item }) => {
        if ("fold" in item) return <Past n={item.fold} open={past} onPress={() => showPast(!past)} />;
        const { task, lanes, inner, open } = item.row;
        return <TaskRow id={task.id} name={task.name} state={drawnState(task, stands.progress)} still={!!task.between} fact={factOf(task, byId, graph, stands, now)} lanes={lanes} inner={inner} wide={wide} innerWide={innerWide} open={open} onOpen={show} onTurn={turn} />;
      }}
      overScrollMode="never" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: bottom + 40 }}
    />
  );
}

const Past = ({ n, open, onPress }: { n: number; open: boolean; onPress: () => void }) => (
  <Press state={{ expanded: open }} onPress={onPress} style={styles.past}><StateMark state="done" /><Words size={14} tone="l2">{open ? `Fold the ${n} done first` : `${n} done before`}</Words></Press>
);

/** What the graph is for, and what it waits for the person for. */
function Head({ stands: { graph, atWork }, store, place }: { stands: Stands; store: PlanStore; place: Place }) {
  const { box, chats, wire } = useMine();
  const { acts } = useLists();
  const { closed, planning, held, goal, kept } = graph;
  const [whole, showWhole] = useState(false);
  const [notes, showNotes] = useState(false);
  const viewOnly = wire.at(place.machine)?.machine().scope !== "full";
  const answered = useStore(box.words, () => box.sending(place).length + box.queue(place).items.length > 0);
  const paused = useStore(chats.at(chatKey(place.machine, place.chain))?.now ?? UNREAD, ({ turns }) => !!turns.at(-1)?.paused);
  const amend = () => {
    const was = box.draft(place);
    if (!was.trimStart().startsWith(PLAN_WORD)) box.write(place, `${PLAN_WORD} ${was}`);
    acts.ask("chat", chatKey(place.machine, place.chain));
  };
  const many = (Number(kept?.notes) || 0) + (Number(kept?.files) || 0);
  return (
    <View style={styles.top}>
      <Press disabled={goal.length < 120} label={goal} onPress={() => showWhole(!whole)} lit="transparent"><Words size={15} line={21.5} numberOfLines={whole ? undefined : 3}>{goal || "The agent's checklist"}</Words></Press>
      {closed ? <Words size={13.5} line={19} tone="l2">{`Closed: ${closed.reason}`}</Words> : null}
      {planning && !closed ? (
        <Question icon="listTodo" title="Waits for your approval" words={atWork ? "You can approve it once your agent’s turn ends." : "None of its agents starts until you approve it."}>
          {atWork || answered || paused || viewOnly ? null : (
            <Buttons>
              <Button onPress={amend}>Amend</Button>
              <Button main grow onPress={() => box.post(place, PLAN_GO_TEXT)}>Approve</Button>
            </Buttons>
          )}
        </Question>
      ) : null}
      {held && !planning && !closed ? <Words size={13.5} line={19} tone="needs">Held since your stop: no agent starts a task until yours goes on with the plan.</Words> : null}
      {many ? <Link onPress={() => showNotes(!notes)}>{notes ? "Fold what is kept with it" : `Kept with it: ${many} note${many === 1 ? "" : "s"}`}</Link> : null}
      {notes ? <KeptRows store={store} task={null} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  fill: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingBottom: 9, borderBottomWidth: 1 },
  steps: { padding: 18, gap: 4 },
  none: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14, padding: 40 },
  middle: { textAlign: "center" },
  top: { paddingHorizontal: 4, paddingTop: 13, paddingBottom: 8, gap: 9 },
  past: { flexDirection: "row", alignItems: "center", gap: 9, minHeight: 42, paddingHorizontal: 1, borderRadius: 10 },
});
