// The questions of an ask, one before the person at a time, and what they answered so far.
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { useLists } from "../chats/desk";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { Button } from "../parts/Button";
import { Press } from "../parts/Press";
import { useSheet } from "../parts/Sheet";
import { answerOf, firstPick, problemOf, type Pick, type Question, type Questions } from "./ask";
import { putDraft, useDraft, type Draft } from "./drafts";
import { Buttons, Exact, More, Option, Options, Small, toChat, type Does } from "./parts";
import { Speech } from "./Says";
import { WordsSheet } from "./WordsSheet";

/** Its choices, and a line for the person's own words where those may stand beside one, or are one answer of several. */
export function Asked({ ask, said, where, does, onOpen }: { ask: Questions; said: readonly string[]; where?: ReactNode; does: Does; onOpen?: () => void }) {
  const { acts } = useLists();
  const { open } = useSheet();
  const { questions, form } = ask;
  const name = `${ask.machine}/${ask.id}`;
  const draft = useDraft(ask);
  const put = (next: Draft) => putDraft(ask, next);
  const picks = Object.fromEntries(questions.map((one) => [one.id, draft.picks[one.id] ?? firstPick(one)]));
  const at = Math.min(draft.at, questions.length - 1);
  const q = questions[at]!;
  const pick = picks[q.id]!;
  const set = (next: Pick) => put({ at, picks: { ...draft.picks, [q.id]: next } });
  const choose = (id: string) => {
    const on = pick.chosen.includes(id);
    if (q.several) set({ ...pick, chosen: on ? pick.chosen.filter((one) => one !== id) : [...pick.chosen, id] });
    // The one that was chosen goes on a second press, where an answer may be left out.
    else set({ chosen: on && !q.required && form ? [] : [id], words: q.beside ? pick.words : "" });
  };
  const send = (now: Draft["picks"]) => acts.answer(ask, answerOf(ask, now));
  const last = at === questions.length - 1;
  const alone = questions.length === 1;
  /** Words that are the whole answer to the only question are sent as they are said. */
  const straight = alone && !q.several && !q.beside;
  const write = () => open(
    <WordsSheet of={`${name} ${q.id}`} title={straight ? "Answer in words" : q.choices.length ? own(q) : "Your answer"} sub={q.says} label="Your answer" hint={q.hint} yes={straight ? "Answer" : "Keep it"}
      was={pick.words} may={!straight} check={(words) => problemOf(q, { chosen: q.beside ? pick.chosen : [], words })} hides={q.words === "secret"} counts={q.words === "number" || q.words === "integer"}
      onSay={(words) => {
        const next = { chosen: q.beside || !words ? pick.chosen : [], words };
        if (straight) send({ ...picks, [q.id]: next });
        else set(next);
      }} />,
  );
  const shows = q.choices.find((choice) => pick.chosen.includes(choice.id))?.shows;
  const says = said.includes(q.says) ? "" : q.says;
  const shown = q.words === "secret" ? (pick.words ? "Written" : "") : pick.words.trim();
  const more = [...(form ? [{ label: alone ? "Skip it" : "Skip all of them", icon: "cornerDownRight" as const, onPress: () => does(() => acts.answer(ask, { outcome: "skipped" })) }] : []), ...toChat(onOpen)];
  return (
    <>
      {alone && !q.head ? null : <Words size={12.5} weight={600} tone="l3" style={styles.head}>{[alone ? "" : `${at + 1} of ${questions.length}`, q.head].filter(Boolean).join(" · ")}</Words>}
      {q.asIs && says ? <Exact words={says} /> : <Speech words={says} />}
      {where}
      {q.several ? <Small>Choose as many as you like.</Small> : null}
      {q.choices.length ? (
        <Options>
          {q.choices.map((choice) => <Option key={choice.id} choice={choice} several={q.several} on={pick.chosen.includes(choice.id)} onPress={() => choose(choice.id)} />)}
          {q.words && !straight ? <Option choice={{ label: `${own(q)}…`, line: shown, best: false }} several={q.several || q.beside} on={!!shown} onPress={write} /> : null}
        </Options>
      ) : straight ? null : <Written words={shown} hint={q.hint} onPress={write} />}
      {shows ? <Exact words={shows} /> : null}
      <Buttons>
        {alone ? (straight && q.words && q.choices.length ? <Button onPress={write}>Answer in words</Button> : null) : at ? <Button onPress={() => put({ ...draft, at: at - 1 })}>Back</Button> : null}
        {straight && !q.choices.length ? <Button main grow onPress={write}>Answer in words</Button>
          : last ? <Button main grow disabled={!!problemOf(q, pick)} onPress={() => does(() => send(picks))}>Answer</Button>
            : <Button main grow disabled={!!problemOf(q, pick)} onPress={() => put({ ...draft, at: at + 1 })}>Next</Button>}
        {form ? <More items={more} /> : null}
      </Buttons>
    </>
  );
}
/** What the person's own words are called, as one of the choices. */
const own = (q: Question) => (q.asIs ? q.hint : "In your own words");

/** What was written for a question that has nothing to choose from: a press writes on. */
function Written({ words, hint, onPress }: { words: string; hint: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Press label={words ? `Your answer: ${words}` : hint} onPress={onPress} style={[styles.written, { backgroundColor: c.ctl }]}>
      <Words size={15} line={21} tone={words ? "l1" : "l3"} style={styles.fill}>{words || hint}</Words>
      <Icon name="pencil" size={15} color={c.l3} />
    </Press>
  );
}

const styles = StyleSheet.create({
  head: { marginTop: 10 },
  written: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 46, marginTop: 10, paddingVertical: 9, paddingHorizontal: 13, borderRadius: 14 },
  fill: { flex: 1, minWidth: 0 },
});
