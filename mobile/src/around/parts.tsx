// What the pages round the chats share: a page over the others, and what is said while a machine has not answered.
import { useEffect, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useDesk, useView } from "../chats/desk";
import type { Machine } from "../chats/types";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { useDeep } from "../move/Deep";
import { Round } from "../parts/Button";
import { Scroll } from "../parts/Scroll";
import { Top, TOP_ROOM } from "../parts/Top";
import { UNSAID, type Said } from "../store/said";
import { useStore } from "../store/store";

/** "Main PC", "Main PC and MacBook Pro", "Main PC, MacBook Pro and build-1". */
export function namesOf(ids: readonly string[], machines: readonly { id: string; name: string }[]) {
  const names = ids.flatMap((id) => machines.find((machine) => machine.id === id)?.name ?? []);
  return names.length < 2 ? names[0] ?? "" : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

const NONE: readonly Machine[] = [];
/** The machines whose chats are listed now, or the one named. */
export function useListed(at?: string) {
  const all = useDesk((desk) => desk.machines) ?? NONE;
  const listed = useView((view) => view.machine);
  const only = at ?? listed;
  return all.some(({ id }) => id === only) ? all.filter(({ id }) => id === only) : all;
}

/** A page that lies over the others, its name large at its head. */
export function Page({ title, sub, end, children }: { title: string; sub?: string; end?: ReactNode; children: ReactNode }) {
  const c = useColors();
  const { close } = useDeep();
  const { top, bottom } = useSafeAreaInsets();
  return (
    <View style={styles.whole}>
      <Scroll testID="page" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: top + TOP_ROOM, paddingHorizontal: 14, paddingBottom: Math.max(bottom, 14) + 24 }}>
        <View style={styles.head}>
          <Words accessibilityRole="header" size={31} weight={700} line={36}>{title}</Words>
          {sub ? <Words size={15} tone="l2" line={21}>{sub}</Words> : null}
        </View>
        {children}
      </Scroll>
      <Top over={c.bar}><Round icon="chevronLeft" label="Back" onPress={close} /><View style={styles.end}>{end}</View></Top>
    </View>
  );
}

/** What each of these machines says at a path, asked for as the page opens and as a machine comes back. */
export function useSaid(machines: readonly string[], path: string): readonly Said[] {
  const { said, wire } = useMine();
  const ids = machines.join(" ");
  useEffect(() => {
    const stops = ids.split(" ").map((id) => {
      const line = wire.at(id);
      let live = false;
      const look = () => {
        const was = live;
        live = line?.standing.get().state === "live";
        if (live && !was) void said.ask(id, path);
      };
      look();
      return line?.standing.subscribe(look);
    });
    return () => { for (const stop of stops) stop?.(); };
  }, [ids, path, said, wire]);
  const by = useStore(said.now, (now) => now.by);
  return machines.map((id) => by[`${id} ${path}`] ?? UNSAID);
}

/** Why a machine's list is not here, or not as it is now; "" where it is. */
export function saidWords({ body, why, shut }: Said, { name, away }: { name: string; away: boolean }) {
  if (shut) return `This phone only looks at ${name}. That is shown on the computer.`;
  if (away) return body === undefined ? `${name} does not answer.` : `${name} does not answer. This is what it said last.`;
  return why || (body === undefined ? `Asking ${name}…` : "");
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  head: { gap: 4, paddingTop: 2, paddingHorizontal: 6, paddingBottom: 6 },
  end: { marginLeft: "auto" },
});
