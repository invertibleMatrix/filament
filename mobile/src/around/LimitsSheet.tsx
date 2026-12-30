// Accounts & limits: how much of each coding agent's plan is left, on every machine at once, and what spends it now.
import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { barOf, footOf, quietWords, readsWindows, resetLine, STALE_MS, whoWords } from "../../../src/ui/harness/lib/limits.js";
import { accountState, type AgentRow, type WindowView } from "../../../src/ui/lib/accounts.js";
import { useLists } from "../chats/desk";
import type { Machine } from "../chats/types";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Mark, makerOf, Tile } from "../look/Mark";
import { Ring } from "../look/Ring";
import type { IconName } from "../look/shapes";
import { digits, Words } from "../look/Words";
import { useMine, type Mine } from "../machines/mine";
import { Button } from "../parts/Button";
import { Item, Label, Note, Well, Wrong } from "../parts/Group";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import { derive, steady, useStore } from "../store/store";
import { ACCOUNTS, checkAccount, lineOf, nameOf, planAt, plansOf, spending, tagWords, type Plan, type Spends } from "./limits";
import { namesOf, saidWords, useListed, useSaid } from "./parts";

/** The plans of the machines that are listed now, or of the one named, and what each has to say where it did not tell them. */
export function usePlans(at?: string) {
  const machines = useListed(at);
  const said = useSaid(machines.map(({ id }) => id), ACCOUNTS);
  const { said: store } = useMine();
  const ids = machines.map(({ id }) => id).join(" ");
  const plans = useMemo(() => derive<ReturnType<typeof plansOf>>([store.now], (was) => steady(was, plansOf(ids.split(" ").map((machine) => ({ machine, rows: (store.of(machine, ACCOUNTS).body?.agents ?? []) as AgentRow[] }))))), [ids, store]);
  const { shown, quiet } = useStore(plans, whole);
  return { machines, said, shown, all: useMemo(() => [...shown, ...quiet], [shown, quiet]), quiet };
}
const whole = <T,>(all: T) => all;

/** What spends these plans, drawn again as that changes and not with every step of a chat. */
function useSpending(plans: readonly Plan[]) {
  const { kept: { feeds } } = useMine();
  return useStore(useMemo(() => derive<Spends[]>([feeds], (was) => steady(was, spending(plans, feeds.get().by))), [feeds, plans]), whole);
}

/** The clock its words are read by: they are about hours and days. */
function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function LimitsSheet() {
  const { open } = useSheet();
  const now = useNow();
  const { machines, said, shown, quiet, all: plans } = usePlans();
  useFresh(plans);
  const spends = useSpending(plans);
  const lacks = machines.flatMap((machine, i) => saidWords(said[i]!, machine) || []);
  const row = (plan: Plan) => {
    const name = nameOf(plan);
    const { words, used } = lineOf(plan, now, plans.filter((one) => nameOf(one) === name).length > 1);
    const elsewhere = machines.length > 1 && plan.everywhere.length < machines.length ? `on ${namesOf(plan.everywhere.map((at) => at.machine), machines)}` : "";
    return (
      <Item
        key={plan.key} lead={<Tile maker={makerOf({ agent: plan.row.agent })} size={30} />} title={name} sub={[words.replace(/\.$/, ""), elsewhere].filter(Boolean).join(" · ")}
        end={used ? <Ring used={used} size={24} /> : undefined} onPress={() => open(<AccountSheet machine={plan.machine} upstream={plan.row.upstream} />)}
      />
    );
  };
  return (
    <Sheet title="Accounts & limits">
      <SheetScroll>
        {shown.length ? <Well>{shown.map(row)}</Well> : null}
        {quiet.length ? <>{shown.length ? <Label>Plans that show no limit</Label> : null}<Well>{quiet.map(row)}</Well></> : null}
        {plans.length || lacks.length ? null : <Note>No coding agent is connected yet. Settings › Coding agents on the computer connects one.</Note>}
        <View accessibilityLiveRegion="polite">{lacks.map((words) => <Note key={words}>{words}</Note>)}</View>
        {spends.length ? <Spending all={spends} machines={machines} named /> : null}
      </SheetScroll>
    </Sheet>
  );
}

function Spending({ all, machines, named }: { all: readonly Spends[]; machines: readonly Machine[]; named?: boolean }) {
  const { acts } = useLists();
  const { close } = useSheet();
  const open = (chat: string) => {
    close();
    acts.ask("chat", chat);
  };
  return (
    <>
      <Label end={String(all.length)}>What spends it now</Label>
      <Well>
        {all.map(({ key, chat, title, on, waits, plan }) => (
          <Item
            key={key} lead={<View style={styles.mark}><Mark maker={makerOf(on)} running={!waits} badge={waits ? "needs" : undefined} /></View>} title={title} onPress={() => open(chat)}
            sub={[named ? nameOf(plan) : "", waits ? "waits for you" : "", machines.length > 1 ? `on ${namesOf([key.slice(0, key.indexOf("/"))], machines)}` : ""].filter(Boolean).join(" · ") || undefined}
          />
        ))}
      </Well>
    </>
  );
}

/** Asks each account whose figures are old anew, once while the sheet is open, as the desktop's page does. */
function useFresh(plans: readonly Plan[]) {
  const mine = useMine();
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const plan of plans) {
      const { key, row } = plan;
      const at = checkedAt(mine, plan);
      const stale = !row.account?.at || Date.now() - row.account.at > STALE_MS;
      if (!stale || asked.current.has(key) || !readsWindows(row) || row.here === false || accountState(row) !== "in" || !at?.live) continue;
      asked.current.add(key);
      void checkAccount(mine, at).catch(() => {});
    }
  }, [mine, plans]);
}
/** Where its agent can be asked: of the machines that are signed in to it one that this phone may drive, and one that answers first. */
function checkedAt({ machines, wire }: Mine, { everywhere }: Plan) {
  const drives = everywhere.filter(({ machine, row }) => row.here !== false && machines.now.get().all?.find((one) => one.id === machine)?.scope === "full");
  const at = drives.map((one) => ({ ...one, live: wire.at(one.machine)?.standing.get().state === "live" }));
  return at.find(({ live }) => live) ?? at[0];
}

/** One account: each window of its plan, what matters most of it, and what spends it. */
export function AccountSheet({ machine: on, upstream, alone }: { machine: string; upstream: string; /** Opened from that machine's own page: the others are left out. */ alone?: boolean }) {
  const mine = useMine();
  const now = useNow();
  const { machines, shown, all } = usePlans(alone ? on : undefined);
  const [state, setState] = useState<{ busy: boolean; wrong: string }>({ busy: false, wrong: "" });
  const plan = planAt(all, { machine: on, upstream });
  const spends = useSpending(useMemo(() => (plan ? [plan] : []), [plan]));
  if (!plan) return <Sheet title="Accounts & limits"><SheetScroll><Note>This account is signed in on none of these machines any more.</Note></SheetScroll></Sheet>;
  const { row, rows } = plan;
  const account = row.account;
  const windows = shown.includes(plan) ? account!.windows.filter((window) => window.state !== "reset") : [];
  const foot = shown.includes(plan) ? footOf(rows, row, now) : null;
  const asked = checkedAt(mine, plan);
  const check = async (at: NonNullable<typeof asked>) => {
    setState({ busy: true, wrong: "" });
    const wrong = await checkAccount(mine, at).then(() => "", (why: Error) => why.message);
    setState({ busy: false, wrong });
  };
  const sub = [tagWords(plan), accountState(row) === "in" ? whoWords(row) : "", machines.length > 1 ? `on ${namesOf(plan.everywhere.map((at) => at.machine), machines)}` : ""].filter(Boolean).join(" · ");
  return (
    <Sheet lead={<Tile maker={makerOf({ agent: row.agent })} size={38} />} title={nameOf(plan)} sub={sub || undefined}>
      <SheetScroll>
        {windows.length ? <Well>{windows.map((window) => <Window key={window.id} plan={plan} window={window} now={now} />)}</Well> : foot ? null : <Note>{quietWords(row)}</Note>}
        {foot ? <Foot {...foot} /> : null}
        {spends.length ? <Spending all={spends} machines={machines} /> : null}
        {state.wrong ? <Wrong words={state.wrong} /> : null}
        {asked && accountState(row) !== "signing" ? (
          <View style={styles.acts}><Button grow disabled={state.busy} onPress={() => void check(asked)}>{state.busy ? "Checking…" : "Check now"}</Button></View>
        ) : null}
        <Note>Signing in, a key and the order of accounts to fall back to are set on the computer.</Note>
      </SheetScroll>
    </Sheet>
  );
}

function Window({ plan: { row }, window, now }: { plan: Plan; window: WindowView; now: number }) {
  const c = useColors();
  const { share, pace, figure, tone } = barOf(row.account!, window, now);
  const reset = resetLine(row.account!, window, now);
  const color = tone === "error" ? c.red : tone === "warn" ? c.fill : c.blue;
  return (
    <View accessible accessibilityLabel={[window.label, `${figure} used`, pace == null ? "" : `an even pace would be at ${Math.round(pace * 100)}%`, reset].filter(Boolean).join(", ")} style={styles.window}>
      <View style={styles.line}>
        <Words weight={500} numberOfLines={1} style={styles.fill}>{window.label}</Words>
        <Words weight={600} style={digits} color={tone ? color : undefined}>{figure}</Words>
      </View>
      <View style={[styles.bar, { backgroundColor: c.ctl2 }]}>
        <View style={[styles.full, { width: `${share}%`, backgroundColor: color }]} />
        {pace == null ? null : <View style={[styles.pace, { left: `${pace * 100}%`, backgroundColor: c.l1 }]} />}
      </View>
      {reset ? <Words size={13} tone="l2" style={digits}>{reset}</Words> : null}
    </View>
  );
}

function Foot({ icon, tone, text }: { icon: string; tone: string; text: string }) {
  const c = useColors();
  const color = tone === "error" ? c.red : tone === "warn" ? c.orange : c.l3;
  return <View style={styles.foot}><Icon name={icon as IconName} size={16} color={color} /><Words size={14} tone="l2" line={20} style={styles.fill}>{text}</Words></View>;
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  mark: { width: 30, alignItems: "center" },
  acts: { flexDirection: "row", marginTop: 14 },
  window: { gap: 7, paddingVertical: 11, paddingHorizontal: 13 },
  line: { flexDirection: "row", alignItems: "center", gap: 10 },
  bar: { height: 7, borderRadius: 4 },
  full: { height: 7, borderRadius: 4 },
  pace: { position: "absolute", top: -3, width: 2, height: 13, marginLeft: -1, borderRadius: 1, opacity: 0.55 },
  foot: { flexDirection: "row", gap: 9, paddingTop: 11, paddingHorizontal: 6 },
});
