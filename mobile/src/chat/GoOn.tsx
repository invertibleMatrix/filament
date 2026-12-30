// The ways on from a chat's last turn where it failed: its message sent again, and where a plan's limit stopped it, the
// other accounts and agents there with room. The words are the desktop's (lib/limit-ask.js).
import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { limitGroups, limitSaid, type LimitGroup, type PlanLimit } from "../../../src/ui/harness/lib/limit-ask.js";
import { summaryWords } from "../../../src/ui/lib/accounts.js";
import { SureSheet } from "../acts/sheets";
import { useLists, useNow } from "../chats/desk";
import { useMine } from "../machines/mine";
import { Button } from "../parts/Button";
import { MenuItems, rectOf, useMenu } from "../parts/Menu";
import { useSheet } from "../parts/Sheet";
import { createStore, useStore } from "../store/store";
import { useAsked, useHere } from "./here";
import type { Turn } from "./reading";

const NONE: LimitGroup["rows"] = [];
/** The limits that a credit freed, by the machine and the account: a card that comes back to the screen still says so. */
const freed = createStore<{ all: ReadonlySet<string> }>({ all: new Set() });
/** What a limit card says now. Its plan has room again once its reset has passed, or a credit was spent on it. */
export const limitNow = (limit: PlanLimit, now: number, rows = NONE, credited = false, busy = false) =>
  limitSaid(limit, { rows, at: now, now, armed: null, taken: null, going: busy ? "retry" : null, credited, can: { credit: true, retry: true } });

/** @param again whether its message may go again: one that was cut at its work goes on from there instead, by the person's words. */
export function GoOn({ turn, limit, again }: { turn: Turn; limit: PlanLimit | null; again: boolean }) {
  const { acts } = useLists();
  const { chat } = useHere();
  const { box } = useMine();
  const { open } = useSheet();
  const now = useNow();
  // Its machine asks something before it goes again: that card has the ways on.
  const goes = useStore(box.words, () => box.sending(chat.place).some((m) => m.continues === turn.n));
  const { said: rows = NONE } = useAsked(limit ? chat.behind.accounts() : null);
  const [busy, setBusy] = useState(false);
  const name = `${chat.place.machine}/${limit?.upstream} ${limit?.freeAt}`;
  const credited = useStore(freed, ({ all }) => all.has(name));
  const run = (going: Promise<void>) => {
    setBusy(true);
    void going.finally(() => setBusy(false));
  };
  const said = limit && limitNow(limit, now, rows, credited, busy);
  const groups = limit && again ? limitGroups(limit, rows, now) : [];
  const credit = said?.credit;
  const spend = () => open(
    <SureSheet title="Use a reset credit?" sub={rows.find((row) => row.upstream === credit!.upstream)?.name ?? ""} icon="rotateCcw" yes="Use it"
      read={async () => `It resets the plan's windows now. ${credit!.title.split(":")[0]}, and one that is used can't be taken back.`}
      onYes={() => run(acts.reset(chat.place.machine, credit!.upstream).then((free) => { if (free) freed.set(({ all }) => ({ all: new Set([...all, name]) })); }))} />,
  );
  const retry = again && (!limit || said?.retry);
  /** A plan that was just reset: the same message there is the way on. */
  const leads = !!said?.retry?.primary;
  if (goes || (!groups.length && !retry && !credit)) return null;
  return (
    <View style={styles.ways}>
      {groups.map((group) => <Go key={group.went} group={group} main={group.primary && !leads} now={now} busy={busy} onGo={(row) => run(acts.goOn(chat.place, turn.n, { upstream: row.upstream, name: row.name, went: `${group.went} ${row.name}` }))} />)}
      {retry ? <Button main={leads || !groups.length} icon="rotateCcw" disabled={busy} onPress={() => run(acts.again(chat.place, turn.n))}>{busy ? "Sending…" : "Retry"}</Button> : null}
      {credit ? <Button disabled={busy} onPress={spend}>Use a reset credit</Button> : null}
    </View>
  );
}

/** One account is named on its button; of several, a menu says how much room each has. */
function Go({ group: { rows, label }, main, now, busy, onGo }: { group: LimitGroup; main: boolean; now: number; busy: boolean; onGo: (row: LimitGroup["rows"][number]) => void }) {
  const menu = useMenu();
  const at = useRef<View>(null);
  const press = () => {
    if (rows.length === 1) onGo(rows[0]!);
    else menu.open({ at: rectOf(at.current), body: <MenuItems items={rows.map((row) => ({ label: row.name, desc: summaryWords(row, now), icon: "gauge" as const, onPress: () => onGo(row) }))} /> });
  };
  return <Button ref={at} main={main} disabled={busy} onPress={press}>{label}</Button>;
}

const styles = StyleSheet.create({ ways: { gap: 8, marginTop: 4 } });
