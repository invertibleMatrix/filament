// What an ask says and the ways to answer it, for a card that names its chat over it.
import { useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Icon } from "../look/Icon";
import { soft } from "../look/colors";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { SURE } from "../move/settle";
import { Button } from "../parts/Button";
import { MenuItems, rectOf, useMenu, type MenuItem } from "../parts/Menu";
import { Press } from "../parts/Press";
import { useSheet } from "../parts/Sheet";
import { isPress, type Answer, type Ask, type Choice } from "./ask";
import { WordsSheet } from "./WordsSheet";

/** Longer than this, a command is folded: nobody allows what they have not had before them whole. */
const LONG = 700;
const LINES = 12;

type Given = {
  ask: Ask;
  /** What stands under the ask's own words: the machine it runs on. */
  where?: ReactNode;
  /** The phone may only look at its machine. */
  viewOnly?: boolean;
  onAnswer: (answer: Answer) => void;
  onOpen: () => void;
};

export function AskBody({ ask, where, viewOnly, onAnswer, onOpen }: Given) {
  const [unfolded, setUnfolded] = useState({ command: "", at: 0 });
  const whole = unfolded.command === ask.command || (ask.command.length <= LONG && ask.command.split("\n").length <= LINES);
  const unfold = () => setUnfolded({ command: ask.command, at: Date.now() });
  /** A second tap on what unfolded it is no answer to what nobody has read yet. */
  const read = (answer: Answer) => { if (Date.now() - unfolded.at >= SURE) onAnswer(answer); };
  const why = ask.apart || (viewOnly ? "This phone may only look there. Answer it on that computer." : "");
  return (
    <>
      {ask.question && !(ask.kind === "permission" && ask.command) ? <Words size={15} line={21.5} style={styles.says}>{ask.question}</Words> : null}
      {ask.command ? <Command words={ask.command} whole={whole} /> : null}
      {where}
      {ask.always && !why ? <Words size={13} tone="l2" line={18.5} style={styles.note}>Its agent asks once: allowed, it runs calls like this one without asking again this session.</Words> : null}
      {why ? <Apart why={why} onOpen={onOpen} />
        : isPress(ask) ? <Permit ask={ask} whole={whole} onWhole={unfold} onAnswer={read} onOpen={onOpen} />
          : <Choose ask={ask} whole={whole} onWhole={unfold} onAnswer={read} />}
    </>
  );
}

export const Buttons = ({ children }: { children: ReactNode }) => <View style={styles.buttons}>{children}</View>;

function Apart({ why, onOpen }: { why: string; onOpen: () => void }) {
  return (
    <>
      <Words size={13} tone="l2" line={18.5} style={styles.note}>{why}</Words>
      <Buttons><Button grow onPress={onOpen}>Open the chat</Button></Buttons>
    </>
  );
}

function Command({ words, whole }: { words: string; whole: boolean }) {
  const c = useColors();
  return (
    <View style={[styles.command, { backgroundColor: c.code, borderColor: c.hair }]}>
      <Words code size={13} line={19.5} accessibilityLabel={words} numberOfLines={whole ? undefined : LINES}><Words code size={13} tone="l3">$ </Words>{words}</Words>
    </View>
  );
}

function Permit({ ask, whole, onWhole, onAnswer, onOpen }: { ask: Ask; whole: boolean; onWhole: () => void; onAnswer: Given["onAnswer"]; onOpen: () => void }) {
  const menu = useMenu();
  const { open } = useSheet();
  const more = useRef<View>(null);
  const why = () => open(<WordsSheet of={ask.id} title="Deny, and say why" sub={ask.command || ask.question} label="What should it do instead?" yes="Deny" onSay={(words) => onAnswer({ choice: "deny", words })} />);
  const items: MenuItem[] = [
    ...(ask.words ? [{ label: "Deny, and say why…", icon: "pencil" as const, onPress: why }] : []),
    { label: "Open the chat", icon: "messagesSquare", onPress: onOpen },
  ];
  return (
    <Buttons>
      <Button onPress={() => onAnswer({ choice: "deny" })}>Deny</Button>
      {whole ? <Button main grow onPress={() => onAnswer({ choice: "allow" })}>{ask.always ? "Allow" : "Allow once"}</Button> : <Button grow onPress={onWhole}>Show all of it</Button>}
      <Button ref={more} icon="ellipsis" label="More ways" onPress={() => menu.open({ at: rectOf(more.current), body: <MenuItems items={items} /> })} />
    </Buttons>
  );
}

/** One of its choices, the recommended one chosen as it comes, or the person's own words. */
function Choose({ ask, whole, onWhole, onAnswer }: { ask: Ask; whole: boolean; onWhole: () => void; onAnswer: Given["onAnswer"] }) {
  const { open } = useSheet();
  const [picked, setPicked] = useState(() => ask.choices.find((choice) => choice.best)?.id ?? "");
  const write = () => open(<WordsSheet of={ask.id} title="Answer in words" sub={ask.question} label="Your answer" yes="Answer" onSay={(words) => onAnswer({ words })} />);
  const alone = !ask.choices.length;
  return (
    <>
      {alone ? null : (
        <View accessibilityRole="radiogroup" style={styles.choices}>
          {ask.choices.map((choice) => <Option key={choice.id} choice={choice} on={choice.id === picked} onPress={() => setPicked(choice.id)} />)}
        </View>
      )}
      <Buttons>
        {ask.words ? <Button main={alone} grow={alone} onPress={write}>Answer in words</Button> : null}
        {alone ? null : whole ? <Button main grow disabled={!picked} onPress={() => onAnswer({ choice: picked })}>Answer</Button> : <Button grow onPress={onWhole}>Show all of it</Button>}
      </Buttons>
    </>
  );
}

function Option({ choice: { label, line, best }, on, onPress }: { choice: Choice; on: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Press label={[label, best ? "recommended" : "", line].filter(Boolean).join(", ")} state={{ checked: on }} onPress={onPress} style={[styles.option, on ? { backgroundColor: soft(c.blue, 0.14) } : null]}>
      <View style={[styles.radio, on ? { borderWidth: 6, borderColor: c.blue, backgroundColor: "#fff" } : { borderColor: c.l3 }]} />
      <View style={styles.fill}>
        <View style={styles.named}>
          <Words size={15} weight={600} line={21} style={styles.cuts}>{label}</Words>
          {best ? <View style={[styles.best, { backgroundColor: soft(c.blue, 0.16) }]}><Words size={11} weight={600} tone="blue">Recommended</Words></View> : null}
        </View>
        {line ? <Words size={13} tone="l2" line={18}>{line}</Words> : null}
      </View>
    </Press>
  );
}

/** The machine it waits on, and the folder there. */
export function OnMachine({ icon, color, words }: { icon: Parameters<typeof Icon>[0]["name"]; color: string; words: string }) {
  return (
    <View style={styles.where}>
      <Icon name={icon} size={14} color={color} />
      <Words size={13} tone="l2" numberOfLines={1} ellipsizeMode="middle" style={styles.cuts}>{words}</Words>
    </View>
  );
}

const styles = StyleSheet.create({
  says: { marginTop: 10 },
  note: { marginTop: 8 },
  command: { marginTop: 10, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 13, borderWidth: 1 },
  where: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 },
  buttons: { flexDirection: "row", gap: 8, marginTop: 12 },
  choices: { marginTop: 8, marginHorizontal: -4 },
  option: { flexDirection: "row", gap: 11, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 13 },
  radio: { width: 20, height: 20, marginTop: 1, borderRadius: 10, borderWidth: 1.7 },
  fill: { flex: 1, minWidth: 0 },
  cuts: { flexShrink: 1, minWidth: 0 },
  named: { flexDirection: "row", alignItems: "center", gap: 7 },
  best: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 5 },
});
