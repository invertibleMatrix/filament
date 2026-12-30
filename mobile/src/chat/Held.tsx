// The card of a message that its machine stopped with a question: whether room is made first and how, what a new session
// starts from, or the account it goes on with. The questions, their ways and their words are the desktop's
// (lib/room-ask.js, lib/switch-ask.js, lib/fallback-words.js). The message waits on the phone until one is chosen.
import { useMemo, useReducer, useState } from "react";
import { goOnWords, noneWords, rowNames, stopWords } from "../../../src/ui/harness/lib/fallback-words.js";
import { askNever, askOf, askQuestion, type Ask, type AskKept } from "../../../src/ui/harness/lib/room-ask.js";
import { switchAsked, switchChoices, switchSends, type SwitchKept } from "../../../src/ui/harness/lib/switch-ask.js";
import { Buttons, More, Option, Options, Question, Small } from "../asks/parts";
import { useNow } from "../chats/desk";
import type { Going, With } from "../composer/outbox";
import { useMine } from "../machines/mine";
import { Button } from "../parts/Button";
import type { MenuItem } from "../parts/Menu";
import { useSheet } from "../parts/Sheet";
import { useToast } from "../parts/Toast";
import { useAsked, useHere } from "./here";
import { PaidSheet } from "./PaidSheet";
import { RoomWays, roomOf, useRoomCard } from "./Room";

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

function Room({ m, ask, go, leave, notNow }: Shown & { ask: Ask }) {
  const { chat } = useHere();
  const { send } = useMine();
  const say = useToast();
  const words = String(m.asks.error || m.why);
  const room = useRoomCard({ words, ask, can: CAN, kept: keptOf(m.asks), behind: chat.behind, who: ask.reads?.name });
  const { card, face } = room;
  const carry = ask.kind === "lost" ? card.carries() : ask.carry;
  const act = () => (card.sends() ? go({ sendAsIs: true, carry }) : go({ carry: ask.kind === "lost" ? card.compacts().carry : ask.carry, room: { ...roomOf(card), words: card.working() } }));
  const never = () => {
    const { keeps, sends, said } = askNever(ask.kind);
    void send(chat.place.machine, `/sessions/${encodeURIComponent(chat.place.chain)}/settings`, { method: "PATCH", body: { patch: { context: { compaction: keeps } } }, again: {} })
      .then(() => { say(said); go(sends ? { sendAsIs: true, carry } : {}); }, (why: Error) => say(why.message));
  };
  return (
    <Question icon="scale" title={card.title} words={face.sentence} note={m.why === words ? "" : m.why}>
      <RoomWays {...room} />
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
