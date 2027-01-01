// What the chat runs on: its model, or an agent of the person's that a model runs, and where it goes on from there.
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { NEW } from "../chat/fresh";
import { useTalk, useTalks } from "../chat/talk";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { Button } from "../parts/Button";
import { pickTap } from "../parts/feel";
import { Sheet, useSheet } from "../parts/Sheet";
import { Falls } from "./Falls";
import { Picker } from "./Picker";
import { RunsLine } from "./RunsLine";
import { CardTile } from "./SetupTile";
import { Unread } from "./Unread";

/** `words`: what is searched for as it opens. */
export function ModelSheet({ words }: { words?: string }) {
  const c = useColors();
  const { acts, place } = useTalk();
  const { close } = useSheet();
  const setup = useTalks((now) => now.setup);
  const picks = useTalks((now) => now.picks);
  const book = useTalks((now) => now.book);
  useEffect(acts.look, [acts]);
  const { family, card } = setup;
  const standard = () => {
    pickTap();
    acts.card(null);
    close("seen");
  };
  return (
    <Sheet tall>
      <Picker words={words}
        picks={picks} book={book} family={family} card={card} missing={setup.settings && !family ? setup.model : ""} hint="Models, orchestrators, agents, or fast, 1M…" reads={<Unread />}
        onModel={acts.model} onCard={acts.card} onDefault={() => acts.model(null)}
      >
        <RunsLine />
        {card ? (
          <View style={[styles.card, { backgroundColor: c.card }]}>
            <CardTile card={card} size={30} />
            <View style={styles.fill}>
              <Words size={14.5} weight={600} numberOfLines={1}>{card.name}</Words>
              <Words size={12.5} tone="l2" line={17}>A model below runs it: it stays the chat's agent</Words>
            </View>
            <Button small onPress={standard}>Standard agent</Button>
          </View>
        ) : null}
      </Picker>
      {place.chain === NEW ? null : <Falls />}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  card: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 14, marginBottom: 10, paddingVertical: 9, paddingLeft: 11, paddingRight: 9, borderRadius: 16 },
});
