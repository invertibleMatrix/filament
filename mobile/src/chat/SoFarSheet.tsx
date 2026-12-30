import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { lineOf, nameOf, planAt } from "../around/limits";
import { LimitsSheet, usePlans } from "../around/LimitsSheet";
import { useNow } from "../chats/desk";
import { Icon } from "../look/Icon";
import { useLook } from "../look/Look";
import { makerOf, Tile } from "../look/Mark";
import { Ring } from "../look/Ring";
import { digits, Words } from "../look/Words";
import { Item, Label, Note, Well } from "../parts/Group";
import { Bar, Legend } from "../parts/Shares";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import { useStore } from "../store/store";
import { farOf, type Tally } from "./far";
import type { OpenChat } from "./open";
import { useStands, useTalk, useTalks } from "./talk";

/** What the open chat has cost, how much of it came from the cache, how fast it writes and how long it has worked. */
export function SoFarSheet() {
  const { acts, chat } = useTalk();
  useEffect(acts.look, [acts]);
  return chat ? <Its chat={chat} /> : null;
}

function Its({ chat }: { chat: OpenChat }) {
  // Its cache is said by the minute.
  useNow();
  const stands = useStands((now) => now);
  const read = useStore(chat.now, (now) => now);
  const { sub, tallies, went, models, who, saved, left } = farOf(stands, read);
  return (
    <Sheet title="This chat so far" sub={sub || undefined}>
      <SheetScroll>
        <View style={styles.tallies}>{tallies.map((one) => <One key={one.label} {...one} />)}</View>
        <Plan />
        {went.parts.length ? (
          <>
            <Label end={went.sum}>Where it went</Label>
            <Bar parts={went.parts} />
            <Legend parts={went.parts} />
            {went.guessed ? <Note>Estimated at the price of the chat’s model now.</Note> : null}
          </>
        ) : null}
        {saved ? <View style={styles.apart}><Well><Item lead={<Tile icon="zap" tone={saved.good ? "green" : "gray"} size={30} />} title={saved.label} value={saved.words} /></Well></View> : null}
        {models.length ? (
          <>
            <Label>By model</Label>
            <Well>{models.map(({ name, sub, figure }) => <Item key={name} title={name} sub={sub} value={figure} />)}</Well>
          </>
        ) : null}
        {who.length ? (
          <>
            <Label>Who spent it</Label>
            <Well>{who.map(({ icon, tone, name, sub, figure }) => <Item key={name} lead={<Tile icon={icon} tone={tone} size={30} />} title={name} sub={sub} value={figure} />)}</Well>
          </>
        ) : null}
        {left ? <Note>{left}</Note> : null}
      </SheetScroll>
    </Sheet>
  );
}

function One({ icon, tone, label, figure, words }: Tally) {
  const { c, dark } = useLook();
  return (
    <View accessible accessibilityLabel={`${label}: ${figure}, ${words}`} style={[styles.one, { backgroundColor: c.card }, dark ? null : { boxShadow: `0 0 0 1px ${c.hair}` }]}>
      <View style={styles.named}><Icon name={icon} size={15} color={c[tone]} /><Words size={13} weight={600} tone="l2">{label}</Words></View>
      <Words size={21} weight={600} numberOfLines={1} adjustsFontSizeToFit style={digits}>{figure}</Words>
      <Words size={12.5} tone="l2" line={17}>{words}</Words>
    </View>
  );
}

/** How the plan stands that its next message is paid from. */
function Plan() {
  const { place: { machine } } = useTalk();
  const { open } = useSheet();
  const now = useNow();
  const upstream = useTalks(({ setup }) => setup.family?.upstream ?? "");
  const plan = planAt(usePlans(machine).all, { machine, upstream });
  if (!plan) return null;
  const { words, used } = lineOf(plan, now, false);
  return (
    <>
      <Label>Plan</Label>
      <Well><Item lead={<Tile maker={makerOf({ agent: plan.row.agent })} size={30} />} title={nameOf(plan)} sub={words} end={<Ring used={used} size={22} />} goes onPress={() => open(<LimitsSheet />)} /></Well>
    </>
  );
}

const styles = StyleSheet.create({
  tallies: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  one: { flexGrow: 1, flexBasis: "45%", gap: 4, padding: 13, borderRadius: 18 },
  named: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 2 },
  apart: { marginTop: 14 },
});
