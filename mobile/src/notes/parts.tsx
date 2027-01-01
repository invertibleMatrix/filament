// Notifications as the person turns them on: in Settings, and offered once in the Inbox.
import { Linking, StyleSheet, View } from "react-native";
import { Buttons, Small } from "../asks/parts";
import { soft } from "../look/colors";
import { useColors } from "../look/Look";
import { Tile } from "../look/Mark";
import { Words } from "../look/Words";
import { useMachines, useMine } from "../machines/mine";
import { Button } from "../parts/Button";
import { Item, Label, Note, Well } from "../parts/Group";
import { useToast } from "../parts/Toast";
import { useStore } from "../store/store";
import type { Notes, Now } from "./notes";
import { lacking } from "./words";

const whole = (now: Now) => now;
const NONE: readonly never[] = [];

export function NotesPart() {
  const { notes } = useMine();
  return notes ? <Kinds notes={notes} /> : null;
}
function Kinds({ notes }: { notes: Notes }) {
  const { needs, finished } = useStore(useMine().prefs, (now) => now.notes);
  const { may, took } = useStore(notes.now, whole);
  const machines = useMachines((now) => now.all) ?? NONE;
  const shut = may === "no" && (needs || finished);
  const lacks = may === "yes" && (needs || finished) && lacking(took, machines);
  return (
    <>
      <Label>Notifications</Label>
      <Well>
        <Item lead={<Tile icon="bell" tone="orange" size={30} />} title="Needs you" sub="A question, something to allow, or a failed run" on={needs} onPress={() => void notes.want({ needs: !needs })} />
        <Item lead={<Tile icon="check" tone="green" size={30} />} title="Finished" sub="A chat is done while you are not looking at it" on={finished} onPress={() => void notes.want({ finished: !finished })} />
        {shut ? <Item title="Turned off for Filament in iOS" sub="Allow notifications there first" goes onPress={() => void Linking.openSettings().catch(() => {})} /> : null}
      </Well>
      {lacks ? <Note>{lacks}</Note> : null}
    </>
  );
}

export function NotesOffer() {
  const { notes } = useMine();
  return notes ? <Offer notes={notes} /> : null;
}
function Offer({ notes }: { notes: Notes }) {
  const { prefs, machines } = useMine();
  const c = useColors();
  const say = useToast();
  const offered = useStore(prefs, (now) => now.notesOffered);
  const may = useStore(notes.now, (now) => now.may);
  if (offered || may !== "ask") return null;
  const on = async () => {
    if (await notes.want({ needs: true, finished: true })) say(lacking(notes.now.get().took, machines.now.get().all ?? NONE) ?? "Notifications are on");
  };
  return (
    <View testID="notes-offer" style={[styles.card, { backgroundColor: c.panel, borderColor: soft(c.blue, 0.34), boxShadow: c.lift }]}>
      <Words size={15} weight={600}>Get a notification when a chat needs you or is done?</Words>
      <Small>Your computers send it, and only your iPhone can read it.</Small>
      <Buttons>
        <Button main grow onPress={() => void on()}>Turn on</Button>
        <Button grow onPress={() => prefs.set({ notesOffered: true })}>Not now</Button>
      </Buttons>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: 8, marginHorizontal: 12, paddingTop: 13, paddingHorizontal: 14, paddingBottom: 12, borderRadius: 22, borderWidth: 1 },
});
