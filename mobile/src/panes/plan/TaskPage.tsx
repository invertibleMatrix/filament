// One task of the plan, whole, as it moves: what it needs of the person first, then what it is for, its steps, how it is
// known to be done, what came of it, and where it stands among the others. What it says is the desktop's (lib/graph-words.js).
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usd } from "../../../../src/ui/lib/figures.js";
import { askWords, repeatWords, whoOfTask } from "../../../../src/ui/harness/lib/agent-words.js";
import { stepsOf } from "../../../../src/ui/harness/lib/graph-boxes.js";
import { doerOf, filesWords, gateWords, mergedWords, minutesWords, PLANNER_WORDS, roundWords, threadLine, verdictWords, whenWords, whoWords } from "../../../../src/ui/harness/lib/graph-words.js";
import { askerOf, askingOf, drawnState, WORDS } from "../../../../src/ui/harness/lib/plan-state.js";
import { chatKey } from "../../../../src/ui/rules/family.js";
import type { Place } from "../../acts/changes";
import { Checklist } from "../../chat/Call";
import { useDesk, useLists } from "../../chats/desk";
import { useColors } from "../../look/Look";
import { Words } from "../../look/Words";
import { useMine } from "../../machines/mine";
import { useDeep } from "../../move/Deep";
import { Button, Round } from "../../parts/Button";
import { Press } from "../../parts/Press";
import { Scroll } from "../../parts/Scroll";
import { useToast } from "../../parts/Toast";
import { useStore } from "../../store/store";
import { Answer } from "../../words/Answer";
import { useGoes } from "../goes";
import { KeptRows } from "./Kept";
import type { PlanStore, Stands } from "./plan";
import { useMinute, usePlan } from "./PlanPage";
import { StateMark } from "./Row";

const FILES = 12;

export function TaskPage({ place, store, first }: { place: Place; store: PlanStore; first: string }) {
  const c = useColors();
  const { top, bottom } = useSafeAreaInsets();
  const { close } = useDeep();
  const stands = usePlan(place, store);
  const now = useMinute();
  const key = chatKey(place.machine, place.chain);
  const runs = useDesk((desk) => !!desk.chats[key]?.running);
  useEffect(() => store.start(() => runs), [runs, store]);
  /** The tasks gone through from the first, the one shown last. */
  const [path, setPath] = useState<readonly string[]>([first]);
  const id = path.at(-1)!;
  const byId = useMemo(() => new Map<string, any>((stands.graph?.tasks ?? []).map((t: any) => [t.id, t])), [stands.graph]);
  const t = byId.get(id);
  const go = useCallback((to: string) => setPath((was) => (was.at(-1) === to ? was : [...was, to])), []);
  return (
    <View testID="task" style={styles.whole}>
      <View style={[styles.head, { paddingTop: top + 4, borderBottomColor: c.hair }]}>
        <Round icon="chevronLeft" label={path.length > 1 ? `Back to ${path.at(-2)}` : "Back"} onPress={() => (path.length > 1 ? setPath(path.slice(0, -1)) : close())} />
        <Words code size={14} tone="l2" style={styles.fill} numberOfLines={1}>{id}</Words>
        {t ? <View style={styles.state}><StateMark state={drawnState(t, stands.progress)} still={!!t.between} /><Words size={14} weight={600} tone="l2">{t.between ? "between turns" : WORDS[drawnState(t, stands.progress)]}</Words></View> : null}
      </View>
      <Scroll key={id} contentContainerStyle={{ padding: 18, paddingBottom: bottom + 40 }}>
        {t ? <Task t={t} byId={byId} stands={stands} store={store} place={place} now={now} go={go} /> : <Words tone="l2">It is not in the plan any more.</Words>}
      </Scroll>
    </View>
  );
}

function Part({ name, end, children }: { name: string; end?: string; children: ReactNode }) {
  return (
    <View style={styles.part}>
      <View style={styles.named}><Words accessibilityRole="header" size={13} weight={600} tone="l3" style={styles.fill}>{name}</Words>{end ? <Words size={13} tone="l3">{end}</Words> : null}</View>
      {children}
    </View>
  );
}
const Plain = ({ children, tone = "l1" }: { children: string; tone?: "l1" | "l2" }) => <Words selectable size={15} line={21.5} tone={tone}>{children}</Words>;
const Mono = ({ children }: { children: string }) => <Words selectable code size={12.5} line={18} tone="l2">{children}</Words>;
const List = ({ of, all = of.length }: { of: readonly string[]; all?: number }) => <>{of.slice(0, FILES).map((one) => <Mono key={one}>{one}</Mono>)}{all > FILES ? <Words size={13} tone="l3">{`and ${all - FILES} more`}</Words> : null}</>;

type Shown = { t: any; byId: Map<string, any>; stands: Stands; store: PlanStore; place: Place; now: number; go: (id: string) => void };
function Task({ t, byId, stands, store, place, now, go }: Shown) {
  const c = useColors();
  const { acts } = useLists();
  const { wire } = useMine();
  const goes = useGoes(place.machine);
  const { graph, progress } = stands;
  const w = PLANNER_WORDS;
  const state = drawnState(t, progress);
  const written = (words: string) => <Answer words={words} onOpen={goes} />;
  const can = wire.at(place.machine)?.machine().scope === "full" && !graph.closed;
  const open = (agent: string, words = `Open ${agent}`) => <Button small label={words} onPress={() => acts.agent(place, agent)}>{words}</Button>;
  const after: string[] = graph.tasks.filter((x: any) => x.needs.includes(t.id) && x.state !== "dropped").map((x: any) => x.id);
  const kids: string[] = stepsOf(graph.tasks).get(t.id) ?? [];
  const live = kids.filter((id) => byId.get(id)?.state !== "dropped");
  const as = doerOf(t);
  const who = t.by === "you" ? "Your agent" : whoOfTask(as).worker ? whoOfTask(as).word : as === "command" ? "Filament runs its commands" : capital(whoWords(as));
  const asking = state === "asking" ? askingOf(t, progress) : null;
  const asker = askerOf(t);
  const said = asking && askWords(asking as any);
  const files = Number(t.report?.totals?.files ?? t.report?.files?.length ?? 0);
  const stuck = state === "failed" && t.failures?.cause === "merge" && t.agent;
  const report = t.state === "waiting" && t.stopped ? t.earlier?.report : t.report;
  const list = (t.list ?? []) as { text: string; status: string }[];
  const rows: [string, string][] = [
    ...(t.by === "command" ? [["Runs", (t.run ?? []).join(", then ")], ["Items", (t.items ?? []).slice(0, FILES).join(", ") || "none: it runs once"]] as [string, string][] : []),
    ["Writes", (t.writes ?? []).join(", ")], ["Folder", t.gate ? gateWords(t.gate, t.overruledBy === "planner" ? `${w.planner}'s` : "the lead's").words : ""],
    ["Review", t.review ? "a reviewer reads its change before it merges" : ""], ["Note", t.note ?? ""], ["Memory", threadLine(t) ?? ""],
  ];
  return (
    <>
      <Words accessibilityRole="header" size={21} line={27} weight={700}>{t.name}</Words>
      <Words size={13.5} line={19} tone="l2" style={styles.who}>{`${who}${t.tries > 1 ? ` · try ${t.tries}` : ""} · ${whenWords(t, now, w)}`}</Words>
      {said ? <Calls name="It asks you"><Plain>{`${capital(said.verb)}${said.what ? ` ${said.what}` : ""}`}</Plain>{asker ? <Button main onPress={() => acts.agent(place, String(asker))}>Answer it</Button> : null}</Calls> : null}
      {state === "yours" && t.agent ? <Calls name="Ready to apply"><Plain>{`${filesWords(files)} in its copy. Nothing goes into your folder until your agent applies them, or you do.`}</Plain><Button main onPress={() => acts.agent(place, String(t.agent))}>Look at its change</Button></Calls> : null}
      {stuck ? <Calls name="Its change did not apply"><Plain>It waits in its copy, over files that changed here too.</Plain><Button main onPress={() => acts.agent(place, String(t.agent))}>Look at its change</Button></Calls> : null}
      <Again t={t} state={state} store={store} can={can} stuck={!!stuck} />
      {kids.length ? <Part name="Its tasks" end={`${live.filter((id) => byId.get(id)?.state === "done").length} of ${live.length} done`}>{kids.map((id) => <One key={id} t={byId.get(id)} stands={stands} go={go} />)}</Part> : null}
      {t.state === "paused" && t.checkpoint ? <Part name={t.checkpoint.title}><Checkpoint store={store} task={t.id} title={t.checkpoint.title}>{written}</Checkpoint></Part> : null}
      {t.by === "you" && (state === "done" || state === "checking") && t.summary ? <Part name="What was done">{written(t.summary)}</Part> : null}
      {state === "dropped" && t.why ? <Part name="Why it was dropped"><Plain>{t.why}</Plain></Part> : null}
      {t.goal ? <Part name="Goal">{written(t.goal)}</Part> : null}
      {list.length ? <Part name="Steps" end={`${list.filter((one) => one.status === "done").length} of ${list.length} done`}><Checklist items={list} live={!t.between && state === "running"} /></Part>
        : t.steps?.length ? <Part name="Steps">{t.steps.map((one: string, i: number) => <View key={i} style={styles.step}><Words size={15} line={21.5} tone="l3">{`${i + 1}.`}</Words><View style={styles.fill}><Plain>{one}</Plain></View></View>)}</Part> : null}
      {t.acceptance || t.evidence || t.check?.length || t.verdict ? (
        <Part name="Done when">
          {t.acceptance ? <Plain>{t.acceptance}</Plain> : null}
          {t.evidence ? <View style={[styles.well, { backgroundColor: c.code }]}><Words size={12.5} weight={600} tone="l3">Shown by</Words>{written(t.evidence)}</View> : null}
          {t.check?.length ? <View style={[styles.well, { backgroundColor: c.code }]}><Words size={12.5} weight={600} tone="l3">{t.verdict ? "Its check" : "Its check, which Filament runs once it is done"}</Words><Mono>{t.check.join("\n")}</Mono></View> : null}
          {t.verdict ? <Came {...verdictWords(t.verdict)} /> : null}
        </Part>
      ) : null}
      {report ? (
        <Part name={t.stopped ? "What it did before it was stopped" : "Its report"}>
          {written((report.status ? report.did : report.words) || "It said nothing.")}
          {report.left ? <Plain tone="l2">{`Left: ${report.left}`}</Plain> : null}
          {report.evidence ? <Plain tone="l2">{report.evidence}</Plain> : null}
          {t.merged ? <Plain tone="l2">{`Applied ${mergedWords(t.merged)}`}</Plain> : report.files?.length ? <List of={report.files.map((f: any) => `${f.path} (+${f.added} −${f.removed})`)} all={report.totals?.files} /> : null}
          {(report.ran ?? []).map((ran: any, i: number) => <Mono key={i}>{`${ran.command} → ${ran.exit === null ? "no exit" : `exit ${ran.exit}`}`}</Mono>)}
          {report.ms ? <Words size={13} tone="l3">{`${usd(report.spentUsd)} · ${minutesWords(report.ms)}`}</Words> : null}
        </Part>
      ) : null}
      {t.reviews?.length ? <Part name="Its reviews">{t.reviews.map((one: any) => <View key={one.round} style={styles.review}><Plain>{`${one.round}. ${roundWords(one)}`}</Plain>{one.agent ? open(one.agent) : null}</View>)}</Part> : null}
      {t.by === "command" && t.result ? <Part name="Its runs" end={`${t.result.runs.filter((one: any) => one.passed).length} of ${t.result.of} passed`}>{t.result.runs.filter((one: any) => !one.passed).slice(0, FILES).map((one: any, i: number) => <Mono key={i}>{`${one.item === null ? "" : `${one.item}: `}${one.command} → ${one.exit === null ? "no exit" : `exit ${one.exit}`}`}</Mono>)}</Part> : null}
      {t.by === "you" && t.changed?.length ? <Part name={state === "running" ? "Changed so far" : "Changed"} end={`${t.changedMore ? "over " : ""}${filesWords(t.changed.length)}`}><List of={t.changed} />{t.beyond?.length ? <Words size={13} line={18} tone="l3">{`${filesWords(t.beyond.length)} of them beyond what it said it writes`}</Words> : null}</Part> : null}
      {t.agent && !asking && state !== "yours" && !stuck ? <View style={styles.agent}>{open(String(t.agent), "Open its agent")}</View> : null}
      {t.needs.length ? <Part name="Needs">{t.needs.map((id: string) => <One key={id} t={byId.get(id)} stands={stands} go={go} />)}</Part> : null}
      {after.length ? <Part name="Needed by">{after.map((id) => <One key={id} t={byId.get(id)} stands={stands} go={go} />)}</Part> : null}
      {t.under && byId.get(t.under) ? <Part name="Part of"><One t={byId.get(t.under)} stands={stands} go={go} /></Part> : null}
      {t.kept ? <Part name="Kept with it"><KeptRows key={`${t.id} ${t.kept.notes} ${t.kept.files}`} store={store} task={t.id} but={t.state === "paused" ? t.checkpoint?.title : undefined} /></Part> : null}
      {rows.filter(([, words]) => words).map(([name, words]) => <Part key={name} name={name}>{name === "Writes" || name === "Runs" ? <Mono>{words}</Mono> : <Plain tone="l2">{words}</Plain>}</Part>)}
    </>
  );
}
const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** What calls for the person. */
function Calls({ name, children }: { name: string; children: ReactNode }) {
  const c = useColors();
  return <View style={[styles.calls, { backgroundColor: c.askBg, borderColor: c.askLine }]}><Words accessibilityRole="header" size={14.5} weight={600} tone="needs">{name}</Words>{children}</View>;
}
const Came = ({ words, output }: { words: string; output: string }) => <><Plain tone="l2">{capital(words)}</Plain>{output ? <Mono>{output.slice(-4000)}</Mono> : null}</>;

/** Why it came to nothing or was stopped, and its work begun again. */
function Again({ t, state, store, can, stuck }: { t: any; state: string; store: PlanStore; can: boolean; stuck: boolean }) {
  const c = useColors();
  const say = useToast();
  const [busy, setBusy] = useState(false);
  const stopped = t.state === "waiting" && !!(t.stopped || t.result?.cut);
  if (state !== "failed" && !stopped) return null;
  const why = state === "failed";
  const again = (fresh: boolean) => {
    setBusy(true);
    void store.again(t.id, fresh).then((words) => say(words || "On its way"), (why: Error) => say(why.message)).finally(() => setBusy(false));
  };
  return (
    <View style={[styles.calls, { backgroundColor: c.panel, borderColor: why ? c.red : c.hair2 }]}>
      <Words accessibilityRole="header" size={14.5} weight={600} tone={why ? "err" : "l1"}>{why ? "Why it failed" : t.stopped === "lead" ? "Stopped by its lead" : t.stopped === "agent" ? "Stopped by your agent" : "Stopped by you"}</Words>
      {why ? <Plain>{[t.why, repeatWords(t)].filter(Boolean).join("\n\n")}</Plain> : null}
      {can && t.by !== "you" ? (
        <View style={styles.ways}>
          {t.by === "command" ? <Button main grow disabled={busy} onPress={() => again(false)}>Run again</Button> : (
            <>
              <Button disabled={busy} grow={stuck} onPress={() => again(true)}>Start fresh</Button>
              {stuck ? null : <Button main grow disabled={busy} onPress={() => again(false)}>{stopped ? "Start again" : "Send back"}</Button>}
            </>
          )}
        </View>
      ) : null}
    </View>
  );
}

/** The words of its newest checkpoint. */
function Checkpoint({ store, task, title, children }: { store: PlanStore; task: string; title: string; children: (words: string) => ReactNode }) {
  const [said, setSaid] = useState<{ words: string } | { wrong: string } | null>(null);
  useEffect(() => {
    let left = false;
    void store.note(task, title).then((words) => { if (!left) setSaid({ words }); }, (why: Error) => { if (!left) setSaid({ wrong: why.message }); });
    return () => { left = true; };
  }, [store, task, title]);
  return !said ? <Words size={13.5} tone="l3">Reading…</Words> : "wrong" in said ? <Words size={13.5} tone="l3">{said.wrong}</Words> : children(said.words);
}

/** Another task of the plan, which a press goes to. */
function One({ t, stands, go }: { t: any; stands: Stands; go: (id: string) => void }) {
  if (!t) return null;
  const state = drawnState(t, stands.progress);
  return (
    <Press label={`${t.id} ${t.name}, ${t.between ? "running, between turns" : WORDS[state]}`} onPress={() => go(t.id)} style={styles.one}>
      <StateMark state={state} still={!!t.between} size={16} />
      <Words size={14.5} line={20} style={styles.fill} numberOfLines={2}>{t.name}</Words>
      <Words code size={12} tone="l3">{t.id}</Words>
    </Press>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  fill: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingBottom: 9, borderBottomWidth: 1 },
  state: { flexDirection: "row", alignItems: "center", gap: 7 },
  who: { marginTop: 5 },
  part: { marginTop: 22, gap: 7 },
  named: { flexDirection: "row", alignItems: "center", gap: 10 },
  step: { flexDirection: "row", gap: 8 },
  well: { borderRadius: 12, paddingHorizontal: 13, paddingVertical: 10, gap: 4 },
  calls: { marginTop: 16, borderRadius: 16, borderWidth: 1, padding: 14, gap: 10 },
  ways: { flexDirection: "row", gap: 8 },
  review: { gap: 7, alignItems: "flex-start" },
  agent: { marginTop: 18, alignItems: "flex-start" },
  one: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 42, marginHorizontal: -8, paddingHorizontal: 8, borderRadius: 10 },
});
