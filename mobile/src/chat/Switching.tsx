// What becomes of a change of the chat's model or effort made while its turn runs: a line that says so, or the card that
// asks when the turn follows it. Its answers and their words are the desktop's (lib/switch-ask.js).
import { useReducer, useState } from "react";
import { StyleSheet, View } from "react-native";
import { switchNow, type SwitchNowKept, type SwitchState } from "../../../src/ui/harness/lib/switch-ask.js";
import { Buttons, Option, Options, Question, Small } from "../asks/parts";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { Button } from "../parts/Button";
import { useStore } from "../store/store";
import { useAsked, useHere } from "./here";
import type { Read } from "./reading";
import { Forms, SideModel, Weighs } from "./Room";
import { useTalk } from "./talk";

/** What the turn does now, by which its next step comes sooner or later. */
const doing = ({ live, turns }: Read) => (!live ? null : live.asks ? "asks" : turns.at(-1)?.aligned?.turnState?.to === "acting" ? "acting" : "thinking");

export function Switching() {
  const { chat, viewOnly } = useHere();
  const sw = useStore(chat.beside.now, ({ switching }) => switching);
  // The turn that goes on after a move says in its first row who took over.
  const told = useStore(chat.now, ({ live, turns }) => !!live && turns.at(-1)?.by === "switch");
  return sw && !viewOnly ? <Its key={sw.pending?.id ?? ""} sw={sw} told={told} /> : null;
}

function Its({ sw, told }: { sw: SwitchState; told: boolean }) {
  const c = useColors();
  const { chat, chat: { behind, beside, place } } = useHere();
  const { acts } = useTalk();
  const { acts: does } = useMine();
  const now = useStore(chat.now, doing);
  const [kept] = useState<SwitchNowKept>(() => ({}));
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const [going, setGoing] = useState(false);
  const { line, card } = switchNow(sw, kept, { told }) ?? {};
  const { said, failed } = useAsked(card?.weighs ? behind.weights(sw.pending!.id) : null);
  if (line) return <View style={styles.line}><Icon name="arrowRightLeft" size={15} color={c.l3} /><Words accessibilityLiveRegion="polite" size={13.5} line={20} tone="l2" style={styles.fill}>{line}</Words></View>;
  if (!card) return null;
  const weights = said ?? null;
  const weighed = said !== undefined || failed;
  const { title, words, ways, carry, act, acts: more, facts } = card.face(weights);
  const waits = card.waits(weights, now);
  const picks = (pick: (id: any) => void) => (id: string) => { pick(id); draw(); };
  const answer = (how: Parameters<typeof does.followSwitch>[2]) => () => {
    setGoing(true);
    kept.open = false;
    void acts.run(does.followSwitch(place, sw.pending!.id, how).then((done) => { beside.switched(done.switch); return done; })).then(() => setGoing(false));
  };
  const presses = { change: () => { card.reopen(); draw(); }, again: answer(card.before()), stepAgain: answer(card.before()), instead: answer({ when: "next", carry: null, sideModel: null }) };
  return (
    <Question icon="arrowRightLeft" title={title} words={words}>
      {ways ? <Options>{ways.map(({ id, label, line, recommended, disabled, on }) => <Option key={id} choice={{ label, line, best: recommended }} on={on} off={disabled} onPress={() => picks(card.pick)(id)} />)}</Options> : null}
      {carry ? <View style={styles.apart}><Small>{carry.lead}</Small>{carry.ways ? <Forms ways={carry.ways} onPick={picks(card.pickCarry)} /> : weighed ? null : <Weighs>Weighing what each way carries…</Weighs>}{carry.writes ? <SideModel what="switch" writer={carry.writer} onPick={(model) => { if (card.pickWriter(model)) draw(); }} /> : null}</View> : null}
      {waits ? <Small>{waits}</Small> : null}
      {facts.length ? <Small>{facts.join(" · ")}</Small> : null}
      {act || more.length ? (
        <Buttons>
          {more.map((id) => <Button key={id} grow={id !== "change"} disabled={going} onPress={presses[id]}>{card.ways[id].label}</Button>)}
          {act ? <Button main grow disabled={going || card.held(weighed)} onPress={answer(card.answers(weights))}>{act.label}</Button> : null}
        </Buttons>
      ) : null}
    </Question>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  line: { flexDirection: "row", gap: 9, paddingVertical: 2 },
  apart: { marginTop: 4 },
});
