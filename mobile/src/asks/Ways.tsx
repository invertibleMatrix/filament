// The ways to answer an ask: at the foot of its card, and of the sheet that shows it whole.
import { useState, type ReactNode } from "react";
import { Linking } from "react-native";
import { useLists } from "../chats/desk";
import { Button } from "../parts/Button";
import { useSheet } from "../parts/Sheet";
import { useToast } from "../parts/Toast";
import { denied, planAnswer, type Ask, type Leads, type Permission, type Plan, type Secret, type Way } from "./ask";
import { Buttons, More, Option, Options, Small, toChat, type Does } from "./parts";
import { Asked } from "./Questions";
import { RuleSheet, SecretSheet } from "./sheets";
import { headOf } from "./words";
import { WordsSheet } from "./WordsSheet";

/** `does` runs what a press on a card answers; what a sheet asks for more answers by itself. `onOpen`: its chat, where it is not before the person. */
type Given<A> = { ask: A; does: Does; onOpen?: () => void };

/** `said` and `where`: as on its card (AskBody.tsx), for the questions, which say themselves what they ask. */
export function Ways({ ask, said, where, ...rest }: Given<Ask> & { said: readonly string[]; where?: ReactNode }) {
  switch (ask.kind) {
    case "permission": return <Permit ask={ask} {...rest} />;
    case "question": return <Asked ask={ask} said={said} where={where} {...rest} />;
    case "plan": return <Decide ask={ask} {...rest} />;
    case "link": return <Follow ask={ask} {...rest} />;
    case "secret": return <Enter ask={ask} {...rest} />;
    default: return null;
  }
}

function Permit({ ask, does, onOpen }: Given<Permission>) {
  const { acts } = useLists();
  const { open } = useSheet();
  const { rule } = ask;
  const why = () => open(<WordsSheet of={ask.id} title="Deny, and say why" sub={ask.command || ask.changes.map((change) => change.file).join("\n") || ask.says} label="What should it do instead?" yes="Deny" onSay={(words) => acts.answer(ask, denied(ask, words))} />);
  return (
    <Buttons>
      <Button onPress={() => does(() => acts.answer(ask, { choice: "deny" }))}>Deny</Button>
      <Button main grow onPress={() => does(() => acts.answer(ask, { choice: "allow" }))}>{ask.always ? "Allow always" : "Allow once"}</Button>
      <More items={[
        ...(rule ? [{ label: `Always allow in this ${rule.project ? "project" : "chat"}…`, icon: "shieldCheck" as const, onPress: () => open(<RuleSheet rule={rule} onYes={() => acts.always(ask)} />) }] : []),
        ...(ask.words ? [{ label: "Deny, and say why…", icon: "pencil" as const, onPress: why }] : []),
        ...toChat(onOpen),
      ]} />
    </Buttons>
  );
}

/** Its agent's own ways on, the first yes chosen as it comes, or a yes and a no. A no takes the person's words, but to a sub-agent that would not read them. */
function Decide({ ask, does, onOpen }: Given<Plan>) {
  const { acts } = useLists();
  const { open } = useSheet();
  const { ways } = ask;
  const [picked, setPicked] = useState(() => (ways.find((way) => !way.back) ?? ways[0])?.id ?? "");
  const way = ways.find((one) => one.id === picked);
  const take = (by: Way | "yes" | "no", words?: string) => acts.answer(ask, planAnswer(ask, by, words), ask.lifts && (typeof by === "string" ? by === "yes" : !by.back));
  const say = (by: Way | "no") => open(<WordsSheet of={ask.id} title="What should change?" sub={headOf(ask).title} label="What should change?" yes="Send it back" may onSay={(words) => take(by, words)} />);
  const lifts = ask.lifts && !way?.back ? <Small>This chat only reads now, and that would refuse its edits: a yes also moves it to Ask before changes.</Small> : null;
  if (!way)
    return (
      <>
        {lifts}
        <Buttons>
          <Button onPress={() => say("no")}>Send it back</Button>
          <Button main grow onPress={() => does(() => take("yes"))}>Go on</Button>
          <More items={toChat(onOpen)} />
        </Buttons>
      </>
    );
  return (
    <>
      {ask.says ? <Small>{ask.says}</Small> : null}
      <Options>{ways.map((one) => <Option key={one.id} choice={one} on={one === way} onPress={() => setPicked(one.id)} />)}</Options>
      {lifts}
      <Buttons>
        <Button main grow onPress={() => (way.back && (way.hears || !ask.agent) ? say(way) : does(() => take(way)))}>{way.back ? "Send it back" : "Go on"}</Button>
        <More items={toChat(onOpen)} />
      </Buttons>
    </>
  );
}

function Follow({ ask, does }: Given<Leads>) {
  const { acts } = useLists();
  const say = useToast();
  // What the phone could not open was not opened.
  const follow = () => void Linking.openURL(ask.url).then(() => acts.answer(ask, { outcome: "accepted" }), () => say("This phone could not open it"));
  return (
    <Buttons>
      <Button onPress={() => does(() => acts.answer(ask, { outcome: "declined" }))}>Decline</Button>
      <Button main grow icon="externalLink" onPress={() => does(follow)}>Open</Button>
    </Buttons>
  );
}

function Enter({ ask, does }: Given<Secret>) {
  const { acts } = useLists();
  const { open } = useSheet();
  return (
    <Buttons>
      <Button onPress={() => does(() => acts.answer(ask, { outcome: "declined" }))}>Not now</Button>
      <Button main grow icon="lock" onPress={() => open(<SecretSheet ask={ask} />)}>Enter it…</Button>
    </Buttons>
  );
}
