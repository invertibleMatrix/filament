// What the agent of a chat asks its person for as a turn ends, answered by the next message, as on the desktop: to plan
// the work first, a go for the plan it made, its message drawn as a workflow; and the chat on another machine.
import { memo, useState, type ReactNode } from "react";
import { FLOW_WORD } from "../../../src/ui/harness/lib/flow-words.js";
import { JUST_DO_TEXT, PLAN_DEPTH_CHOICES, PLAN_GO_TEXT, PLAN_WORD, planSendText } from "../../../src/ui/harness/lib/plan-ask.js";
import { Buttons, Option, Options, Question } from "../asks/parts";
import { useDesk, useLists } from "../chats/desk";
import { useMine } from "../machines/mine";
import { Button } from "../parts/Button";
import { useToast } from "../parts/Toast";
import { useStore } from "../store/store";
import { useHere } from "./here";
import type { RowOf } from "./rows";

export const Offer = memo(function Offer({ row: { offer, stands } }: { row: RowOf<"offer"> }) {
  const { chat: { place }, key, viewOnly, write } = useHere();
  const { box, send } = useMine();
  const { acts } = useLists();
  const say = useToast();
  const runs = useDesk((desk) => !!desk.chats[key]?.running);
  // It is answered once: what the person wrote is on its way until the chat has it.
  const answered = useStore(box.words, () => box.sending(place).length + box.queue(place).items.length > 0);
  const [depth, setDepth] = useState(offer.what === "plan" ? offer.depth : "");
  const post = (words: string) => () => box.post(place, words, runs ? "when-done" : undefined);
  const buttons = (some: ReactNode) => (stands && !answered && !viewOnly ? <Buttons>{some}</Buttons> : null);
  switch (offer.what) {
    case "flow": return (
      <Question icon="waypoints" title="Run this as a workflow?" words="Your agent offers to draw your message as a workflow of your agents. Nothing runs until you press Start.">
        {buttons(<Button main grow onPress={post(`${FLOW_WORD} ${offer.words}`)}>Run as a workflow</Button>)}
      </Question>
    );
    case "plan": return (
      <Question icon="listTodo" title="Your agent offers to plan this first" words="It changes nothing while it plans, and the plan waits for your Approve.">
        <Options>{PLAN_DEPTH_CHOICES.map((one) => <Option key={one.key} choice={{ label: one.label, line: one.key === depth ? one.what : "", best: false }} on={one.key === depth} onPress={() => setDepth(one.key)} />)}</Options>
        {buttons(<><Button onPress={post(JUST_DO_TEXT)}>Just do it</Button><Button main grow onPress={post(planSendText(depth))}>Plan</Button></>)}
      </Question>
    );
    case "ready": return (
      <Question icon="listTodo" title={offer.words} words="">
        {buttons(<><Button onPress={() => (/^\/plan\b/.test(box.draft(place).trimStart()) ? write("", "") : write(`${PLAN_WORD} `, ""))}>Amend</Button><Button main grow onPress={post(PLAN_GO_TEXT)}>Approve</Button></>)}
      </Question>
    );
    case "move": return (
      <Question icon="laptop" title={`Your agent offers to go on with this chat on ${offer.words}`} words="">
        {buttons(<><Button onPress={() => void send(place.machine, `/sessions/${encodeURIComponent(place.chain)}/move-offer`, { method: "DELETE", again: {} }).catch((why: Error) => say(why.message))}>Not now</Button><Button main grow onPress={() => acts.ask("move-on", key)}>See how it moves</Button></>)}
      </Question>
    );
  }
});
