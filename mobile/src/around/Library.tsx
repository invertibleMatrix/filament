// A page of the Library: what each machine holds of it, to read. Changing it is done on the computer.
import { useState } from "react";
import { View } from "react-native";
import { LIBRARY, LIBRARY_COUNTS } from "../../../src/ui/harness/lib/library-rows.js";
import { useLists } from "../chats/desk";
import type { Machine } from "../chats/types";
import { Tile } from "../look/Mark";
import { Words } from "../look/Words";
import { Item, Label, Note, Well } from "../parts/Group";
import { GROUPS, type Group } from "./holdings";
import { Page, saidWords, useListed, useSaid } from "./parts";

export type LibraryId = keyof typeof LIBRARY_COUNTS;
/** What each page says of itself under its name, and over a machine that has none. */
const WORDS: Readonly<Record<LibraryId, { sub: string; none: string }>> = {
  agents: { sub: "Who leads a chat, and who your agent may ask.", none: "No agents yet." },
  skills: { sub: "What every agent knows how to do.", none: "No skills yet." },
  memory: { sub: "How much Filament remembers, and of what.", none: "Nothing yet." },
  plugins: { sub: "The tools your chats reach.", none: "Nothing is connected yet." },
  artifacts: { sub: "The pages your agents made.", none: "No artifacts yet." },
};
/** A long list opens on its first few. */
const FIRST = 60;

export function LibraryPage({ id }: { id: LibraryId }) {
  const machines = useListed();
  return (
    <Page title={LIBRARY.find((one) => one.id === id)!.label} sub={WORDS[id].sub}>
      {machines.map((machine) => <Held key={machine.id} id={id} machine={machine} named={machines.length > 1} />)}
      <Note>{id === "artifacts" ? "They are renamed, pinned and deleted on the computer." : "These are changed on the computer."}</Note>
    </Page>
  );
}

function Held({ id, machine, named }: { id: LibraryId; machine: Machine; named: boolean }) {
  // Which lists a page reads never changes while it is open, so its hooks keep their order.
  const said = LIBRARY_COUNTS[id].reads.map((path) => useSaid([machine.id], path)[0]!);
  const lacks = said.map((one) => saidWords(one, machine)).find(Boolean) ?? "";
  const groups = said.every(({ body, shut }) => body !== undefined && !shut) ? GROUPS[id](...said.map(({ body }) => body)).filter(({ entries }) => entries.length) : null;
  return (
    <View>
      {named ? <Words accessibilityRole="header" size={20} weight={700} line={26} style={{ paddingTop: 20, paddingHorizontal: 6 }}>{machine.name}</Words> : null}
      {lacks ? <View accessibilityLiveRegion="polite"><Note>{lacks}</Note></View> : null}
      {groups?.map((group) => <Some key={group.name} machine={machine.id} {...group} />)}
      {groups && !groups.length ? <Note>{WORDS[id].none}</Note> : null}
    </View>
  );
}

function Some({ machine, name, entries }: Group & { machine: string }) {
  const { acts } = useLists();
  const [most, setMost] = useState(FIRST);
  const left = entries.length - most;
  return (
    <>
      {name ? <Label end={String(entries.length)}>{name}</Label> : <View style={{ height: 10 }} />}
      <Well>
        {entries.slice(0, most).map(({ key, name: title, words, icon, tone, value, artifact }) => <Item key={key} lead={<Tile icon={icon} tone={tone} size={30} />} title={title} sub={words || undefined} value={value} goes={!!artifact} onPress={artifact ? () => acts.artifact(machine, artifact) : undefined} />)}
        {left > 0 ? <Item title={`Show ${Math.min(left, FIRST)} more`} value={`${left} left`} onPress={() => setMost(most + FIRST)} /> : null}
      </Well>
    </>
  );
}
