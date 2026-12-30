// The cards that hold no turn up: sub-agents that wait for a yes, tasks to run side by side, and a sub-agent that needs
// an answer about its account. Most of them answer themselves within a minute, and count it down.
import { useEffect, useReducer, useState } from "react";
import { StyleSheet, View } from "react-native";
import { prettyModel } from "../../../src/ui/harness/lib/families.js";
import { allInCopies, heldClockWords, heldLaunchSub } from "../../../src/ui/harness/lib/held-words.js";
import { NO_MODEL_WORDS, sideClockWords, writesWords } from "../../../src/ui/harness/lib/side-offer.js";
import { useLists } from "../chats/desk";
import { digits, Words } from "../look/Words";
import { Button } from "../parts/Button";
import { LOOKS_ONLY, type BodyProps } from "./AskBody";
import type { Offer } from "./offer";
import { Buttons, More, Small, toChat } from "./parts";

/** Past its end by this much, a card that still stands waits for the person: its machine let it wait. */
const GRACE_MS = 10_000;
/** How long it waits yet, in ms: null for one that waits for the person alone, undefined until its machine said. */
function useLeft(offer: Offer): number | null | undefined {
  const { acts } = useLists();
  const [ends, setEnds] = useState<number | null>();
  const [, tick] = useReducer((n: number) => n + 1, 0);
  /** Its clock is stopped, goes on, or begins anew as another launch joins. */
  const clock = offer.kind === "held" ? `${offer.held.until} ${!!offer.held.paused}` : "";
  useEffect(() => {
    let gone = false;
    acts.left(offer).then((left) => { if (!gone) setEnds(left === null ? null : Date.now() + left); }, () => { if (!gone) setEnds(undefined); });
    return () => { gone = true; };
  }, [acts, offer.id, clock]);
  useEffect(() => {
    if (!ends) return;
    const clock = setInterval(tick, 1000);
    return () => clearInterval(clock);
  }, [ends]);
  return ends ? ends - Date.now() : ends;
}

export function OfferBody({ offer, said, where, viewOnly, does, onOpen }: BodyProps & { offer: Offer }) {
  const { acts } = useLists();
  const left = useLeft(offer);
  const answer = (how: "accept" | "decline" | "always") => () => does(() => acts.offer(offer, how));
  const foot = viewOnly ? <Small>{LOOKS_ONLY}</Small> : null;
  if (offer.kind === "held") {
    const { held } = offer;
    // Where work is kept from a sub-agent, or done in the folder itself, its clock warns.
    const warns = held.onTimeout !== "accept" || !allInCopies(held);
    return (
      <>
        <Tasks all={held.launches.map((launch) => ({ id: String(launch.n), name: launch.description, sub: heldLaunchSub(launch) }))} />
        {where}
        {held.paused || (left != null && left > -GRACE_MS) ? <View accessibilityRole="timer"><Words size={13} tone={warns ? "needs" : "l2"} line={18.5} style={[digits, styles.clock]}>{heldClockWords(held, left ?? 0)}</Words></View> : null}
        {foot ?? (
          <Buttons>
            <Button onPress={answer("decline")}>{held.launches.length > 1 ? "One at a time" : "Keep it with the agent"}</Button>
            <Button main grow onPress={answer("accept")}>Accept</Button>
            <More items={[{ label: "Always accept in this chat", icon: "shieldCheck", desc: "Sub-agents start without this card", onPress: () => acts.offer(offer, "always") }, ...toChat(onOpen)]} />
          </Buttons>
        )}
      </>
    );
  }
  if (offer.kind === "side") {
    const { side } = offer;
    const clock = left != null && left > -GRACE_MS ? sideClockWords(side, left) : "";
    return (
      <>
        <Tasks all={side.tasks.map(({ id, name, writes }) => ({ id, name, sub: writes.length ? `writes ${writesWords(writes)}` : "reads only" }))} />
        {where}
        <Small warns={!side.model}>{side.model ? `On ${prettyModel(side.model)}, your agent's model. Each result comes to your agent as a report, and your agent applies it.` : NO_MODEL_WORDS}</Small>
        {clock ? <View accessibilityRole="timer"><Words size={13} tone={side.onTimeout === "accept" ? "l2" : "needs"} line={18.5} style={[digits, styles.clock]}>{clock}</Words></View> : null}
        {foot ?? (
          <Buttons>
            <Button onPress={answer("decline")}>Ignore</Button>
            <Button main grow disabled={!side.model} onPress={answer("accept")}>Accept</Button>
            <More items={toChat(onOpen)} />
          </Buttons>
        )}
      </>
    );
  }
  const { worker } = offer;
  return (
    <>
      {said.includes(worker.task) ? null : <Words size={15} line={21.5} style={styles.task}>{worker.task}</Words>}
      {where}
      <Small>{`It would run on ${worker.account && worker.account !== "Codex" ? `Codex · ${worker.account}` : "Codex"}. Say on that computer where its thread goes, or leave it out here.`}</Small>
      {foot ?? <Buttons><Button grow onPress={answer("decline")}>Cancel the sub-agent</Button><More items={toChat(onOpen)} /></Buttons>}
    </>
  );
}

const Tasks = ({ all }: { all: readonly { id: string; name: string; sub: string }[] }) => (
  <View style={styles.tasks}>
    {all.map(({ id, name, sub }) => (
      <View key={id} accessible accessibilityLabel={[name, sub].join(", ")}>
        <Words size={14.5} weight={600} line={20.5}>{name}</Words>
        <Words size={13} tone="l2" line={18}>{sub}</Words>
      </View>
    ))}
  </View>
);

const styles = StyleSheet.create({
  tasks: { marginTop: 10, gap: 8 },
  clock: { marginTop: 8 },
  task: { marginTop: 10 },
});
