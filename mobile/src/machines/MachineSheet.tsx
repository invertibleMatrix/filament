// Settings › Machines on the phone: the computers it is paired with, and one of them with the ways to it.
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { Machine } from "../../modules/filament-transport";
import { Icon } from "../look/Icon";
import { useLook } from "../look/Look";
import { Tile } from "../look/Mark";
import { Words } from "../look/Words";
import { Button } from "../parts/Button";
import { Item, Note, Well } from "../parts/Group";
import { Press } from "../parts/Press";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import { useToast } from "../parts/Toast";
import { useMachines, useMine, useStanding } from "./mine";
import { PairSheet } from "./PairSheet";
import { Ways } from "./Ways";
import { iconOf, may, standingWords } from "./words";

export function MachinesSheet() {
  const { open } = useSheet();
  const all = useMachines((now) => now.all);
  const pair = () => open(<PairSheet />);
  return (
    <Sheet title="Machines" end={all?.length ? <Button small icon="plus" onPress={pair}>Add</Button> : undefined}>
      <SheetScroll>
        {all?.map((machine) => <Card key={machine.id} machine={machine} onPress={() => open(<MachineSheet id={machine.id} />)} />)}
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

function Card({ machine, onPress }: { machine: Machine; onPress: () => void }) {
  const { c, dark } = useLook();
  const words = useWords(machine);
  return (
    <Press onPress={onPress} label={`${machine.name}, ${words}`} style={[styles.card, { backgroundColor: c.card }, dark ? null : { boxShadow: `0 0 0 1px ${c.hair}` }]}>
      <Tile icon={iconOf(machine.name)} tone="indigo" size={38} />
      <View style={styles.fill}>
        <Words weight={600} numberOfLines={1}>{machine.name}</Words>
        <Words size={13} tone="l2">{words}</Words>
      </View>
      <Icon name="chevronRight" size={16} color={c.l3} />
    </Press>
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
  card: { flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 13, paddingHorizontal: 14, borderRadius: 20, marginBottom: 8 },
  fill: { flex: 1, minWidth: 0 },
  acts: { flexDirection: "row", gap: 8, marginTop: 14 },
  foot: { height: 18 },
});
