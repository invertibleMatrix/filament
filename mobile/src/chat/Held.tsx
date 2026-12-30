// The card of a message that its machine stopped with a question: whether room is made first and how, what a new session
// starts from, or the account it goes on with. The questions, their ways and their words are the desktop's
// (lib/room-ask.js, lib/switch-ask.js, lib/fallback-words.js). The message waits on the phone until one is chosen.
import { useEffect, useMemo, useReducer, useState } from "react";
import { StyleSheet, View } from "react-native";
import { goOnWords, noneWords, rowNames, stopWords } from "../../../src/ui/harness/lib/fallback-words.js";
import { askNever, askOf, askQuestion, roomCard, type Ask, type AskKept, type RoomRow } from "../../../src/ui/harness/lib/room-ask.js";
import { choiceCompaction, roomOptions } from "../../../src/ui/harness/lib/room-ways.js";
import { carryChoices, switchAsked, switchChoices, switchSends, type SwitchKept } from "../../../src/ui/harness/lib/switch-ask.js";
import { Buttons, More, Option, Options, Question, Small } from "../asks/parts";
import { useNow } from "../chats/desk";
import type { Going, With } from "../composer/outbox";
import { useColors } from "../look/Look";
import { Arc } from "../look/Mark";
import { Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { Button } from "../parts/Button";
import type { MenuItem } from "../parts/Menu";
import { useSheet } from "../parts/Sheet";
import { useToast } from "../parts/Toast";
import { useAsked, useHere } from "./here";
import { PaidSheet } from "./PaidSheet";
import { Link } from "./parts";

const CAN = { options: true, sendAsIs: true, neverAsk: true, carryOptions: true };
/** What the person chose on a card, by the question it was asked with: a card that comes back with why it could not be done stands as it was left. */
const kept = new WeakMap<object, AskKept & SwitchKept>();
const keptOf = (asks: object) => kept.get(asks) ?? kept.set(asks, {}).get(asks)!;

type Shown = {
  m: Going;
  /** Sends it, by what was chosen. */
  go: (more: With) => void;
  /** The ways the card ends with, for a message that is not sent now. */
  leave: readonly MenuItem[];
  notNow: () => void;
};

export function Held({ m }: { m: Going }) {
  const { chat, write } = useHere();
  const { box } = useMine();
  const ask = useMemo(() => askOf(m.asks, null), [m.asks]);
  const take = (then: (text: string) => void) => () => { const one = box.take(chat.place, m.id); if (one) then(one.text); };
  const shown: Shown = {
    m, go: (more) => box.again(chat.place, m.id, more), notNow: take(write),
    leave: [{ label: "Delete the message", icon: "trash2", bad: true, onPress: take(() => {}) }],
  };
  return !ask ? <Next {...shown} /> : ask.kind === "switched" ? <Switch {...shown} ask={ask} /> : <Room {...shown} ask={ask} />;
}

/** What a way leaves, costs and takes; the one that is chosen says what it does too. */
const Way = ({ row: { label, tag, line, title, figures, on, off }, onPress }: { row: RoomRow; onPress: () => void }) => {
  const brief = off ? "" : title || figures.join(" · ");
  return <Option choice={{ label, best: tag === "Recommended", tag, line: (on || !brief ? [line, brief] : [brief]).filter(Boolean).join("\n") }} on={on} off={off} onPress={onPress} />;
};

function Room({ m, ask, go, leave, notNow }: Shown & { ask: Ask }) {
  const c = useColors();
  const { chat } = useHere();
  const { send } = useMine();
  const say = useToast();
  const words = String(m.asks.error || m.why);
  const [card] = useState(() => {
    const card = roomCard(words, ask, CAN, keptOf(m.asks));
    if (card.weighsForms && ask.forms) card.tookForms(carryChoices(null, ask));
    return card;
  });
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const [more, setMore] = useState(false);
  const { said, failed, again } = useAsked(chat.behind.room());
  useEffect(() => {
    const ways = said && roomOptions(said.preview, ask, { agentName: ask.reads?.name, chosen: said.chosen, now: Date.now() });
    if (!ways) return;
    card.took(ways);
    draw();
  }, [ask, card, said]);
  const pick = (id: string) => { card.pick(id); draw(); };
  const face = card.face();
  const carry = ask.kind === "lost" ? card.carries() : ask.carry;
  const act = () => {
    if (card.sends()) return go({ sendAsIs: true, carry });
    const { way: chosen, once: by, carry: form } = card.compacts();
    const { method, way, once } = choiceCompaction(chosen, by?.model);
    go({ carry: ask.kind === "lost" ? form : ask.carry, room: { ...(method ? { method } : {}), ...(way ? { way } : {}), ...(once ? { once } : {}), words: card.working() } });
  };
  const never = () => {
    const { keeps, sends, said } = askNever(ask.kind);
    void send(chat.place.machine, `/sessions/${encodeURIComponent(chat.place.chain)}/settings`, { method: "PATCH", body: { patch: { context: { compaction: keeps } } }, again: {} })
      .then(() => { say(said); go(sends ? { sendAsIs: true, carry } : {}); }, (why: Error) => say(why.message));
  };
  return (
    <Question icon="scale" title={card.title} words={face.sentence} note={m.why === words ? "" : m.why}>
      {face.forms.length ? <Small>The new session carries the turns as</Small> : null}
      {face.forms.length ? <Options>{face.forms.map((form) => <Option key={form.id} choice={{ label: form.label, line: form.sub, best: false, tag: form.tag }} on={form.on} onPress={() => { card.pickForm(form.id); draw(); }} />)}</Options> : null}
      <Options>{[...face.ways, ...(more ? face.rest : [])].map((row) => <Way key={row.id} row={row} onPress={() => pick(row.id)} />)}</Options>
      {said ? null : failed ? <View style={styles.line}><Small>What each way leaves and costs could not be read.</Small><Link onPress={again}>Try again</Link></View>
        : <View style={styles.weighs}><Arc size={14} color={c.l3} /><Words accessibilityLiveRegion="polite" size={13} tone="l2" line={18} style={styles.fill}>{card.weighing()}</Words></View>}
      {face.rest.length ? <View style={styles.line}><Link onPress={() => setMore(!more)}>{more ? "Fewer ways" : face.more!}</Link></View> : null}
      {face.facts.length ? <Small>{face.facts.join(" · ")}</Small> : null}
      <Buttons>
        <Button onPress={notNow}>Not now</Button>
        <Button main grow disabled={face.act.off} onPress={act}>{face.act.label}</Button>
        <More items={[...(card.never ? [{ label: card.never.label, desc: card.never.title, icon: "bell" as const, onPress: never }] : []), ...leave]} />
      </Buttons>
    </Question>
  );
}

function Switch({ m, ask, go, leave, notNow }: Shown & { ask: Ask }) {
  const words = String(m.asks.error || m.why);
  const [card] = useState(() => {
    const card = switchAsked(ask, keptOf(m.asks));
    card.took(switchChoices(ask, ask.switch!));
    return card;
  });
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const { ways } = card.face();
  const act = () => {
    const { form, sideModel } = card.answers()!;
    const { room, ...sends } = switchSends(form, ask.switch, sideModel);
    go(room ? { room: { ...room, words: "Making room. Your message goes when it's done." } } : sends);
  };
  return (
    <Question icon="arrowRightLeft" title={askQuestion(ask)} words={words} note={m.why === words ? "" : m.why}>
      <Small>{card.lead}</Small>
      <Options>{ways.map((way) => <Option key={way.id} choice={{ label: way.label, line: way.on ? way.sub : way.sub.split(" · ")[0]!, best: way.recommended }} on={way.on} off={way.disabled} onPress={() => { card.pick(way.id); draw(); }} />)}</Options>
      <Buttons>
        <Button onPress={notNow}>Not now</Button>
        <Button main grow disabled={!card.answers()} onPress={act}>{card.act(true).label}</Button>
        <More items={leave} />
      </Buttons>
    </Question>
  );
}

/** Its account ran out: what is next in the order the chat runs by, or that nothing is. */
function Next({ m, go, leave, notNow }: Shown) {
  const { chat } = useHere();
  const { open } = useSheet();
  const now = useNow();
  const { said: book, failed } = useAsked(chat.behind.names());
  const q = m.asks.fallbackQuestion;
  const out = m.asks.fallback?.out ?? [];
  const names = rowNames({ accounts: [], ...book, rows: q ? [...(q.out?.length ? q.out : q.ranOut ? [q.ranOut] : []), q.next] : out });
  if (!book && !failed) return null;
  const said = q ? stopWords(q, names, now) : noneWords(out, names, now);
  const on = () => go({ fallback: q.confirm });
  return (
    <Question icon="hourglass" title={said.title} words={["next" in said ? `Next in your order: ${said.next}.` : "", said.how].filter(Boolean).join(" ")}>
      <Buttons>
        {q ? <Button main grow onPress={() => (q.next.paid && !q.next.allowed ? open(<PaidSheet asked={chat.behind.paid(q.next)} behind={chat.behind} machine={chat.place.machine} row={q.next} who={names.full(q.next)} facts={{ model: names.model(q.next), cost: q.cost }} onYes={on} />) : on())}>{goOnWords(q, names)}</Button> : null}
        {q ? null : <Button main grow onPress={() => go({})}>Try again</Button>}
      </Buttons>
      <Buttons>
        <Button grow onPress={notNow}>Not now</Button>
        <More items={[...(q ? [{ label: "Try again", desc: "On the account it runs on, where that has room again", icon: "rotateCcw" as const, onPress: () => go({}) }] : []), ...leave]} />
      </Buttons>
    </Question>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  line: { alignItems: "flex-start", marginTop: 6 },
  weighs: { flexDirection: "row", alignItems: "center", gap: 9, marginTop: 9 },
});
