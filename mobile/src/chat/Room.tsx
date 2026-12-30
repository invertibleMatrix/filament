// The ways to make room in a chat, each weighed by its machine: on the card of a message that needs it, and where the
// person makes room themselves. The question, its ways and their words are the desktop's (lib/room-ask.js, lib/room-ways.js).
import { useEffect, useReducer, useState } from "react";
import { StyleSheet, View } from "react-native";
import { roomCard, type Ask, type AskKept, type RoomRow } from "../../../src/ui/harness/lib/room-ask.js";
import { choiceCompaction, roomOptions } from "../../../src/ui/harness/lib/room-ways.js";
import { carryChoices, type SwitchChoice } from "../../../src/ui/harness/lib/switch-ask.js";
import type { How } from "../acts/room";
import { Option, Options, Small } from "../asks/parts";
import { PickModel } from "../composer/PickModel";
import { useColors } from "../look/Look";
import { Arc } from "../look/Mark";
import { Words } from "../look/Words";
import type { Behind } from "./behind";
import { useAskedOf } from "./here";
import { Link } from "./parts";
import { useTalks } from "./talk";

/** `kept`: what the person chose, where that outlives the card. `who`: the coding agent it is made in. */
export function useRoomCard({ words, ask, can, kept, behind, who }: { words: string; ask: Ask; can: Parameters<typeof roomCard>[2]; kept?: AskKept; behind: Behind; who?: string }) {
  const [card] = useState(() => {
    const card = roomCard(words, ask, can, kept);
    if (card.weighsForms && ask.forms) card.tookForms(carryChoices(null, ask));
    return card;
  });
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const { said, failed, again } = useAskedOf(behind, card.listed ? behind.room(card.once()?.model) : null);
  useEffect(() => {
    const ways = said && roomOptions(said.preview, ask, { agentName: who, chosen: said.chosen, now: Date.now() });
    if (!ways) return;
    card.took(ways);
    draw();
  }, [ask, card, said, who]);
  return { card, face: card.face(), draw, said, failed, again };
}

/** What a side model or a new session is handed, one of a few; the one that is chosen says more of itself. */
export const Forms = ({ ways, onPick }: { ways: readonly (SwitchChoice & { on: boolean })[]; onPick: (id: string) => void }) => (
  <Options>{ways.map((way) => <Option key={way.id} choice={{ label: way.label, line: way.on ? way.sub : way.sub.split(" · ")[0]!, best: way.recommended }} on={way.on} off={way.disabled} onPress={() => onPick(way.id)} />)}</Options>
);

/** Who writes a side model's summary, for this once alone. */
export function SideModel({ what, writer, onPick, onOpen }: { what: "compaction" | "switch"; writer: string; onPick: (model: string) => void; onOpen?: () => void }) {
  const book = useTalks((now) => now.book);
  return <PickModel title="Side model" sub={sideFor(what)} book={book} words={`Side model, for this ${what} only`} model={writer} onPick={onPick} onOpen={onOpen} />;
}
export const sideFor = (what: string) => `For this ${what} only: nothing is saved to the chat's settings`;

/** While its machine weighs the ways. */
export function Weighs({ children }: { children: string }) {
  const c = useColors();
  return <View style={styles.weighs}><Arc size={14} color={c.l3} /><Words accessibilityLiveRegion="polite" size={13} tone="l2" line={18} style={styles.fill}>{children}</Words></View>;
}

/** The compaction it asks for, as its machine takes it. */
export function roomOf(card: ReturnType<typeof roomCard>): How {
  const { way: chosen, once: by } = card.compacts();
  const { method, way, once } = choiceCompaction(chosen, by?.model);
  return { ...(method ? { method } : {}), ...(way ? { way } : {}), ...(once ? { once } : {}) };
}

/** What a way leaves, costs and takes; the one that is chosen says what it does too. */
const Way = ({ row: { label, tag, line, title, figures, on, off }, onPress }: { row: RoomRow; onPress: () => void }) => {
  const brief = off ? "" : title || figures.join(" · ");
  return <Option choice={{ label, best: tag === "Recommended", tag, line: (on || !brief ? [line, brief] : [brief]).filter(Boolean).join("\n") }} on={on} off={off} onPress={onPress} />;
};

/** `onSide`: opens the picker of its side model in the sheet that these stand in. */
export function RoomWays({ card, face, draw, said, failed, again, onSide }: ReturnType<typeof useRoomCard> & { onSide?: (writer: string) => void }) {
  const [more, setMore] = useState(false);
  const pick = (id: string) => { card.pick(id); draw(); };
  const onWriter = (model: string) => { if (card.pickWriter(model)) draw(); };
  return (
    <>
      {face.forms.length ? <Small>The new session carries the turns as</Small> : null}
      {face.forms.length ? <Options>{face.forms.map((form) => <Option key={form.id} choice={{ label: form.label, line: form.sub, best: false, tag: form.tag }} on={form.on} onPress={() => { card.pickForm(form.id); draw(); }} />)}</Options> : null}
      <Options>{[...face.ways, ...(more ? face.rest : [])].map((row) => <Way key={row.id} row={row} onPress={() => pick(row.id)} />)}</Options>
      {said || !card.listed ? null : failed ? <View style={styles.line}><Small>What each way leaves and costs could not be read.</Small><Link onPress={again}>Try again</Link></View>
        : <Weighs>{card.weighing()}</Weighs>}
      {face.rest.length ? <View style={styles.line}><Link onPress={() => setMore(!more)}>{more ? "Fewer ways" : face.more!}</Link></View> : null}
      {card.writes && face.writerFor ? <SideModel what="compaction" writer={card.writer()} onPick={onWriter} onOpen={onSide && (() => onSide(card.writer()))} /> : null}
      {face.facts.length ? <Small>{face.facts.join(" · ")}</Small> : null}
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  line: { alignItems: "flex-start", marginTop: 6 },
  weighs: { flexDirection: "row", alignItems: "center", gap: 9, marginTop: 9 },
});
