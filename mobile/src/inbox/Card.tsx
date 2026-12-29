// A card of the Inbox: what waits for the person, whose it is, and what can be done about it here.
import { memo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { AskBody, Buttons, OnMachine } from "../asks/AskBody";
import type { Answer } from "../asks/ask";
import { useAge, useDesk, useLists } from "../chats/desk";
import { ChatMenu } from "../chats/menus";
import { soft, type Colors } from "../look/colors";
import { useColors } from "../look/Look";
import { makerOf, Tile } from "../look/Mark";
import { digits, Words } from "../look/Words";
import { useMachines } from "../machines/mine";
import { Button } from "../parts/Button";
import { MenuItems, rectOf, useMenu } from "../parts/Menu";
import { Press } from "../parts/Press";
import type { Card } from "./gather";

/** `sure`: whether what stands under the finger stood there long enough to be what was meant. `sent`: something was asked for. */
export type Hand = { open: (chat: string) => void; sure: () => boolean; sent: () => void };

const TONES: Record<"needs" | "asks" | "failed", (c: Colors) => { backgroundColor: string; borderColor: string }> = {
  needs: (c) => ({ backgroundColor: c.askBg, borderColor: c.askLine }),
  asks: (c) => ({ backgroundColor: c.panel, borderColor: soft(c.blue, 0.34) }),
  failed: (c) => ({ backgroundColor: c.panel, borderColor: soft(c.red, 0.34) }),
};

export const CardOf = memo(function CardOf({ card, hand }: { card: Card; hand: Hand }) {
  const { acts } = useLists();
  const machine = useDesk((desk) => desk.machines?.find((m) => m.id === card.machine));
  const viewOnly = useMachines((now) => now.all?.find((m) => m.id === card.machine)?.scope !== "full");
  const c = useColors();
  const open = () => hand.open(card.chat);
  /** A press on what only just came to stand there was meant for something else. */
  const meant = <A extends unknown[]>(act: (...given: A) => void) => (...given: A) => {
    if (!hand.sure()) return;
    act(...given);
    hand.sent();
  };
  const where = (folder: string) => machine && (
    <OnMachine icon={machine.icon} color={machine.away ? c.l3 : c[machine.tone]} words={[machine.name, machine.away ? "does not answer now" : "", folder].filter(Boolean).join(" · ")} />
  );
  const whose = card.of || card.project;
  if (card.kind === "ask") {
    const { ask } = card;
    const says = ask.kind === "permission" ? (ask.command ? "asks to run a command" : "asks for your yes") : ask.kind === "question" ? "has a question" : "waits for you";
    return (
      <Frame card={card} tone={ask.kind === "question" ? "asks" : "needs"} whose={whose} says={says} onOpen={open}>
        <AskBody ask={ask} where={where(ask.kind === "permission" ? card.folder : "")} viewOnly={viewOnly} onOpen={open} onAnswer={meant((answer: Answer) => acts.answer(ask, answer))} />
      </Frame>
    );
  }
  if (card.kind === "waits")
    return (
      <Frame card={card} tone="needs" whose={whose} says={card.fact} onOpen={open}>
        {where("")}
        <Buttons><Button grow onPress={open}>Open the chat</Button></Buttons>
      </Frame>
    );
  return (
    <Frame card={card} tone="failed" whose={whose} says={card.agent ? "its agent failed" : "the last run failed"} onOpen={open}>
      <Words size={15} line={21.5} style={styles.why}>{card.why}</Words>
      {where("")}
      <Failed card={card} viewOnly={viewOnly} open={open} meant={meant} />
    </Frame>
  );
});

function Failed({ card, viewOnly, open, meant }: { card: Card & { kind: "failed" }; viewOnly: boolean; open: () => void; meant: (act: () => void) => () => void }) {
  const { acts } = useLists();
  const menu = useMenu();
  const more = useRef<View>(null);
  const [busy, setBusy] = useState(false);
  const seen = () => acts.seen(card, card.agent);
  const again = () => {
    setBusy(true);
    void acts.again(card, card.turn).finally(() => setBusy(false));
  };
  if (viewOnly) return <Buttons><Button grow onPress={open}>Open the chat</Button></Buttons>;
  return (
    <Buttons>
      <Button grow={!card.turn} onPress={open}>Open</Button>
      {card.turn ? (
        <>
          <Button grow icon="rotateCcw" disabled={busy} onPress={meant(again)}>{busy ? "Sending…" : "Retry"}</Button>
          <Button ref={more} icon="ellipsis" label="More ways" onPress={() => menu.open({ at: rectOf(more.current), body: <MenuItems items={[{ label: "Mark as seen", icon: "check", onPress: seen }]} /> })} />
        </>
      ) : <Button grow onPress={meant(seen)}>Mark as seen</Button>}
    </Buttons>
  );
}

/** Whose card it is, over what it says. Where there is little room, `whose` is cut before `says`. Its head opens the chat, and held it opens the chat's menu. */
function Frame({ card, tone, whose, says, onOpen, children }: { card: Card; tone: keyof typeof TONES; whose: string; says: string; onOpen: () => void; children: ReactNode }) {
  const c = useColors();
  const { open } = useMenu();
  const head = useRef<View>(null);
  const age = useAge(card.at);
  return (
    <View testID={`card-${card.id}`} style={[styles.card, TONES[tone](c), { boxShadow: c.lift }]}>
      {tone === "needs" ? null : <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.tint, { backgroundColor: soft(tone === "asks" ? c.blue : c.red, 0.07) }]} />}
      <Press
        ref={head}
        label={[card.title, [whose, says].filter(Boolean).join(" · "), age].filter(Boolean).join(", ")}
        onPress={onOpen}
        onHold={card.agent ? undefined : () => open({ at: rectOf(head.current), body: <ChatMenu chat={card.chat} /> })}
        style={styles.head}
      >
        <Tile maker={makerOf(card.on)} size={30} />
        <View style={styles.fill}>
          <Words size={15} weight={600} numberOfLines={1}>{card.title}</Words>
          <View style={styles.sub}>
            {whose ? <Words size={13} tone="l2" numberOfLines={1} style={styles.whose}>{whose}</Words> : null}
            <Words size={13} tone="l2" numberOfLines={1} style={styles.says}>{whose ? `· ${says}` : says}</Words>
          </View>
        </View>
        <Words size={12.5} tone="l3" style={[digits, styles.age]}>{age}</Words>
      </Press>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: 8, marginHorizontal: 12, paddingTop: 13, paddingHorizontal: 14, paddingBottom: 12, borderRadius: 22, borderWidth: 1 },
  tint: { borderRadius: 21 },
  head: { flexDirection: "row", alignItems: "center", gap: 11, margin: -6, padding: 6, borderRadius: 14 },
  fill: { flex: 1, minWidth: 0 },
  sub: { flexDirection: "row", gap: 4 },
  whose: { flexShrink: 1 },
  says: { flexShrink: 0, maxWidth: "75%" },
  age: { alignSelf: "flex-start", marginTop: 2 },
  why: { marginTop: 10 },
});
