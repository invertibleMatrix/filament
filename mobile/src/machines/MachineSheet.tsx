// The computers this phone is paired with: how loaded each is, whose chats are listed, and one of them with the ways to it.
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { gaugesOf, readLoad, type Gauge } from "../../../src/services/machines/gauges.js";
import type { Machine } from "../../modules/filament-transport";
import { useDesk, useView } from "../chats/desk";
import type { Tone } from "../look/colors";
import { Icon } from "../look/Icon";
import { useColors, useLook } from "../look/Look";
import { Tile } from "../look/Mark";
import type { IconName } from "../look/shapes";
import { digits, Words } from "../look/Words";
import { Button, Round } from "../parts/Button";
import { Item, Note, Well } from "../parts/Group";
import { Press } from "../parts/Press";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import { useToast } from "../parts/Toast";
import { useStore } from "../store/store";
import { useMachines, useMine, useStanding } from "./mine";
import { PairSheet } from "./PairSheet";
import { Ways } from "./Ways";
import { iconOf, may, standingWords } from "./words";

export function MachinesSheet() {
  const { view } = useMine();
  const { open, close } = useSheet();
  const all = useMachines((now) => now.all);
  const only = useView((now) => now.machine);
  const pair = () => open(<PairSheet />);
  const several = (all?.length ?? 0) > 1;
  const one = all?.some(({ id }) => id === only) ? only : "";
  const list = (machine: string) => {
    view.set({ machine });
    close("seen");
  };
  return (
    <Sheet title="Machines" end={all?.length ? <Button small icon="plus" onPress={pair}>Add</Button> : undefined}>
      <SheetScroll>
        {several ? <Card icon="layers" tone="gray" name="All machines" words="One list of every chat" picked={!one} onPress={() => list("")} /> : null}
        {all?.map((machine) => {
          const more = () => open(<MachineSheet id={machine.id} />);
          return <MachineCard key={machine.id} machine={machine} picked={several && one === machine.id} onPress={several ? () => list(machine.id) : more} onMore={several ? more : undefined} />;
        })}
        {several ? <Note>Tap one to see only its chats. The rest keep running, and still reach your Inbox.</Note> : null}
        {all?.length ? null : (
          <>
            <Note>Pair this phone with a computer that runs Filament. Its chats then come here, and it does the work.</Note>
            <View style={styles.acts}><Button main grow icon="plus" onPress={pair}>Pair a machine</Button></View>
          </>
        )}
      </SheetScroll>
    </Sheet>
  );
}

const useWords = (machine: Machine) => standingWords(machine, useStanding(machine), useMachines((now) => !!now.about[machine.id]?.old));

/** A machine: how it is reached, what works there, and how loaded it is while it answers. */
function MachineCard({ machine, picked, onPress, onMore }: { machine: Machine; picked: boolean; onPress: () => void; onMore?: () => void }) {
  const { kept } = useMine();
  const live = useStanding(machine).state === "live";
  const said = useStore(kept.feeds, (all) => all.by[machine.id]?.rows.load);
  const platform = useMachines((now) => now.about[machine.id]?.platform);
  const works = useDesk((desk) => desk.apart.works[machine.id] ?? 0);
  const load = readLoad(said && { ...said, platform }) ?? null;
  const system = readLoad({ cpu: {}, memory: {}, platform })?.system;
  return (
    <Card
      icon={iconOf(machine.name)} name={machine.name} words={[system, useWords(machine), live && works ? `${works} at work` : ""].filter(Boolean).join(" · ")}
      picked={picked} onPress={onPress} onMore={onMore} gauges={live && load ? gaugesOf(load) : undefined}
    />
  );
}

function Card({ icon, tone = "indigo", name, words, picked, onPress, onMore, gauges }: { icon: IconName; tone?: Tone; name: string; words: string; picked?: boolean; onPress: () => void; onMore?: () => void; gauges?: readonly Gauge[] }) {
  const { c, dark } = useLook();
  return (
    <View style={styles.around}>
      <Press onPress={onPress} label={[name, words, ...(gauges ?? []).map((gauge) => gauge.title)].join(", ")} state={{ selected: !!picked }} style={[styles.card, { backgroundColor: c.card }, dark ? null : { boxShadow: `0 0 0 1px ${c.hair}` }]}>
        <View style={[styles.row, onMore ? styles.spare : null]}>
          <Tile icon={icon} tone={tone} size={38} />
          <View style={styles.fill}>
            <Words weight={600} numberOfLines={1}>{name}</Words>
            <Words size={13} tone="l2" style={digits}>{words}</Words>
          </View>
          {picked ? <Icon name="check" size={20} color={c.blue} /> : null}
        </View>
        {gauges?.length ? <View style={styles.gauges}>{gauges.map((gauge) => <GaugeOf key={gauge.id} gauge={gauge} />)}</View> : null}
      </Press>
      {onMore ? <Round icon="ellipsis" label={`More about ${name}`} size={34} iconSize={18} onPress={onMore} style={styles.more} /> : null}
    </View>
  );
}

function GaugeOf({ gauge: { name, used, short } }: { gauge: Gauge }) {
  const c = useColors();
  const full = Math.round(Math.max(0, Math.min(100, used ?? 0)));
  return (
    <View style={styles.gauge}>
      <View style={styles.named}>
        <Words size={12} tone="l2" numberOfLines={1} style={styles.fill}>{name}</Words>
        <Words size={12} weight={600} tone={short ? "needs" : "l1"} style={digits}>{full}%</Words>
      </View>
      <View style={[styles.bar, { backgroundColor: c.ctl2 }]}><View style={[styles.full, { width: `${full}%`, backgroundColor: short ? c.fill : c.blue }]} /></View>
    </View>
  );
}

export function MachineSheet({ id }: { id: string }) {
  const machine = useMachines((now) => now.all?.find((one) => one.id === id));
  return machine ? <One machine={machine} /> : <Sheet title="Machines"><Note>This phone is not paired with it.</Note><View style={styles.foot} /></Sheet>;
}

function One({ machine }: { machine: Machine }) {
  const { machines } = useMine();
  const { open, close } = useSheet();
  const say = useToast();
  const words = useWords(machine);
  const [asks, setAsks] = useState(false);
  const [going, setGoing] = useState(false);
  const forget = async () => {
    setGoing(true);
    try {
      const told = await machines.forget(machine.id);
      say(told ? `${machine.name} is forgotten` : `Forgotten here. ${machine.name} still lists this phone`);
      close();
    } catch (e) {
      say((e as Error).message);
      setGoing(false);
    }
  };
  return (
    <Sheet lead={<Tile icon={iconOf(machine.name)} tone="indigo" size={38} />} title={asks ? `Forget ${machine.name}?` : machine.name} sub={asks ? undefined : words}>
      <SheetScroll>
        {asks ? <Note>Its chats go from this phone, and stay on the computer. To come back it takes a new code from there.</Note> : (
          <>
            <Well><Item lead={<Tile icon="smartphone" tone="gray" size={30} />} title="This phone" sub={may(machine.scope)} /></Well>
            <Ways machine={machine} />
          </>
        )}
        <View style={styles.acts}>
          {asks ? <Button grow onPress={() => setAsks(false)} disabled={going}>Keep it</Button> : <Button grow onPress={() => open(<PairSheet />)}>Pair again</Button>}
          <Button grow bad icon="unlink" disabled={going} onPress={asks ? forget : () => setAsks(true)}>{asks ? "Forget it" : "Forget it…"}</Button>
        </View>
      </SheetScroll>
    </Sheet>
  );
}

/** Opens over whatever is on screen as a machine lets the phone in no more. */
export function Gone() {
  const { machines } = useMine();
  const { open } = useSheet();
  const gone = useMachines((now) => now.gone);
  useEffect(() => {
    if (!gone) return;
    open(<GoneSheet machine={gone} />);
    machines.read();
  }, [gone, machines, open]);
  return null;
}
function GoneSheet({ machine }: { machine: Machine }) {
  const { open, close } = useSheet();
  return (
    <Sheet lead={<Tile icon="unlink" tone="orange" size={38} />} title={`${machine.name} let this phone go`}>
      <SheetScroll>
        <Note>It was signed out there, or was not used for too long. Its chats are gone from this phone, and stay on the computer.</Note>
        <View style={styles.acts}>
          <Button grow onPress={() => close()}>Close</Button>
          <Button main grow onPress={() => open(<PairSheet />)}>Pair again</Button>
        </View>
      </SheetScroll>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  around: { marginBottom: 8 },
  card: { gap: 12, paddingVertical: 13, paddingHorizontal: 14, borderRadius: 20 },
  row: { flexDirection: "row", alignItems: "center", gap: 11 },
  /** The room its button stands in. */
  spare: { paddingRight: 44 },
  more: { position: "absolute", right: 12, top: 15 },
  gauges: { flexDirection: "row", gap: 12 },
  gauge: { flex: 1, minWidth: 0, gap: 5 },
  named: { flexDirection: "row", gap: 5 },
  bar: { height: 5, borderRadius: 3 },
  full: { height: 5, borderRadius: 3 },
  fill: { flex: 1, minWidth: 0 },
  acts: { flexDirection: "row", gap: 8, marginTop: 14 },
  foot: { height: 18 },
});
