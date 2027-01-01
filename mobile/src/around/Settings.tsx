// Settings: this phone's own, the machines it is paired with, and what each of those may be told from here.
import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { possessive } from "../../../src/ui/harness/lib/labels.js";
import type { Machine } from "../../modules/filament-transport";
import type { Tone } from "../look/colors";
import { Tile } from "../look/Mark";
import type { IconName } from "../look/shapes";
import { Words } from "../look/Words";
import { MachineSheet } from "../machines/MachineSheet";
import { useMachines, useMine, useStanding } from "../machines/mine";
import { PairSheet } from "../machines/PairSheet";
import { iconOf, may, standingWords } from "../machines/words";
import { useDeep } from "../move/Deep";
import { Item, Label, Note, Segments, Well } from "../parts/Group";
import { MenuItems, rectOf, useMenu } from "../parts/Menu";
import { Press } from "../parts/Press";
import { useSheet } from "../parts/Sheet";
import { NotesPart } from "../notes/parts";
import { useStore } from "../store/store";
import { MACHINE_PAGES, MachinePage } from "./MachinePage";
import { Page } from "./parts";

const THEMES = [{ id: "", label: "As the phone" }, { id: "light", label: "Light" }, { id: "dark", label: "Dark" }] as const;
export const lead = (icon: IconName, tone: Tone) => <Tile icon={icon} tone={tone} size={30} />;

export function Settings() {
  const { view } = useMine();
  const { open } = useSheet();
  const deep = useDeep();
  const machines = useMachines((now) => now.all) ?? [];
  const [picked, pick] = useState(() => view.get().machine);
  const machine = machines.find(({ id }) => id === picked) ?? machines[0];
  return (
    <Page title="Settings">
      <Label>This phone</Label>
      <OfPhone />
      <NotesPart />
      <Label>Machines</Label>
      <Well>
        {machines.map((one) => <Paired key={one.id} machine={one} />)}
        <Item lead={lead("plus", "gray")} title={machines.length ? "Pair another machine" : "Pair a machine"} onPress={() => open(<PairSheet />)} />
      </Well>
      {machine ? (
        <>
          <Whose machine={machine} machines={machines} onPick={pick} />
          <Well>
            {MACHINE_PAGES.map(({ id, name, icon, tone }) => <Item key={id} lead={lead(icon, tone)} title={name} goes onPress={() => deep.open(<MachinePage page={id} machine={machine.id} />)} />)}
          </Well>
          <Note>{`What ${machine.name} does for every chat that has not chosen its own. Its other settings are on the computer.`}</Note>
        </>
      ) : null}
    </Page>
  );
}

function OfPhone() {
  const { prefs } = useMine();
  const { theme, haptics } = useStore(prefs, (now) => now);
  return (
    <>
      <Well><Item lead={lead("smartphone", "pink")} title="Haptics" sub="A tap you feel as something is held or decided" on={haptics} onPress={() => prefs.set({ haptics: !haptics })} /></Well>
      <View style={styles.gap} />
      <Segments label="Appearance" options={THEMES} value={theme} onPick={(id) => prefs.set({ theme: id })} />
    </>
  );
}

function Paired({ machine }: { machine: Machine }) {
  const { open } = useSheet();
  const old = useMachines((now) => !!now.about[machine.id]?.old);
  const words = standingWords(machine, useStanding(machine), old);
  return <Item lead={lead(iconOf(machine.name), "indigo")} title={machine.name} sub={machine.scope === "full" ? words : `${words} · ${may(machine.scope).toLowerCase()}`} goes onPress={() => open(<MachineSheet id={machine.id} />)} />;
}

/** Whose settings stand under it, and the way to another's. */
function Whose({ machine, machines, onPick }: { machine: Machine; machines: readonly Machine[]; onPick: (id: string) => void }) {
  const { open, close } = useMenu();
  const at = useRef<View>(null);
  const choose = () => open({
    at: rectOf(at.current),
    body: <MenuItems items={machines.map(({ id, name }) => ({ label: name, icon: iconOf(name), picked: id === machine.id, onPress: () => { onPick(id); close(); } }))} />,
  });
  return (
    <View style={styles.whose}>
      <View style={styles.fill}><Label>{`${possessive(machine.name)} settings`}</Label></View>
      {machines.length > 1 ? <Press ref={at} label="Another machine's settings" slop={8} onPress={choose} style={styles.other}><Words size={13.5} weight={600} tone="blue">Another machine</Words></Press> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  gap: { height: 10 },
  whose: { flexDirection: "row", alignItems: "flex-end" },
  other: { minHeight: 30, justifyContent: "center", paddingHorizontal: 6, borderRadius: 10 },
});
