// What an ask says, on its card and whole in its sheet.
import { useCallback } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { Marked } from "../chat/parts";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { Answer } from "../words/Answer";
import type { Place } from "../words/places";
import type { Ask, Plan } from "./ask";
import { Changes, Exact, Small } from "./parts";
import { LINES } from "./whole";

/** `said`: what its card's head says already. `cut`: the head of what is long. */
export function Says({ ask, said, cut }: { ask: Ask; said: readonly string[]; cut: boolean }) {
  const once = (words: string) => (said.includes(words) ? "" : words);
  switch (ask.kind) {
    case "permission": {
      const { command, changes } = ask;
      const shown = !!command || !!changes.length;
      const says = once(ask.says);
      return (
        <>
          {changes.length ? <Changes changes={changes} cut={cut} /> : command ? <Exact words={command} lead="$ " cut={cut} /> : null}
          {ask.more ? <Small>{ask.more}</Small> : null}
          {!says ? null : shown ? <Small>{says}</Small> : <Speech words={says} cut={cut} />}
          {ask.only && !ask.stuck ? <Small warns>{ask.only}</Small> : null}
        </>
      );
    }
    case "question": return <><Speech words={once(ask.says)} cut={cut} />{ask.detail ? <Small>{cut ? first(ask.detail) : ask.detail}</Small> : null}</>;
    case "plan": return <Proposed plan={ask} said={once(ask.name)} cut={cut} />;
    case "link": return (
      <>
        <Speech words={once(ask.says)} cut={cut} />
        {ask.detail ? <Small>{cut ? first(ask.detail) : ask.detail}</Small> : null}
        <Exact words={ask.url} cut={cut} />
        {ask.there ? <Small warns>It leads back to that computer itself, which this phone is not: open it there where it does not work here.</Small> : null}
      </>
    );
    case "secret": return (
      <>
        <Speech words={once(ask.label)} cut={cut} />
        {ask.why ? <Small>{`${ask.who || "Its agent"}: “${ask.why}”`}</Small> : null}
        {ask.host ? <Small>{`It is sent to ${ask.host}`}</Small> : null}
        {ask.note ? <Small>{ask.note}</Small> : null}
        {ask.replaces ? <Small>It replaces the one kept there now.</Small> : null}
      </>
    );
    default: return <Speech words={once(ask.says)} cut={cut} />;
  }
}
const first = (words: string) => (words.length > 220 ? `${words.slice(0, 220).trimEnd()}…` : words);

export const Speech = ({ words, cut }: { words: string; cut?: boolean }) => (words ? <Words size={15} line={21.5} numberOfLines={cut ? LINES : undefined} style={styles.says}><Marked text={words} size={15} /></Words> : null);

const STATES = { done: { icon: "circleCheck", tone: "green" }, doing: { icon: "loader", tone: "blue" }, pending: { icon: "circle", tone: "l3" } } as const;
function Proposed({ plan: { overview, text, todos }, said, cut }: { plan: Plan; said: string; cut: boolean }) {
  const c = useColors();
  const go = useCallback((place: Place) => { if ("web" in place) void Linking.openURL(place.web).catch(() => {}); }, []);
  const steps = `${todos.length} ${todos.length === 1 ? "step" : "steps"}`;
  return (
    <>
      {said ? <Words size={15} weight={600} line={21.5} style={styles.says}>{said}</Words> : null}
      {overview ? <Words size={14.5} tone="l2" line={21} numberOfLines={cut ? 4 : undefined} style={styles.says}><Marked text={overview} size={14.5} /></Words> : null}
      {cut ? (todos.length ? <Small>{steps}</Small> : null) : (
        <>
          {text ? <View style={styles.plan}><Answer words={text} onOpen={go} /></View> : null}
          {todos.length ? <Words accessibilityRole="header" size={13} weight={600} tone="l3" style={styles.steps}>{steps}</Words> : null}
          {todos.map(({ text, state }, i) => (
            <View key={i} style={styles.step} accessible accessibilityLabel={`${text}${state === "pending" ? "" : `, ${state}`}`}>
              <View style={styles.tick}><Icon name={STATES[state].icon} size={16} color={c[STATES[state].tone]} /></View>
              <Words size={14.5} line={21} style={styles.fill}>{text}</Words>
            </View>
          ))}
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  says: { marginTop: 10 },
  plan: { marginTop: 12 },
  steps: { marginTop: 14, marginBottom: 4 },
  step: { flexDirection: "row", gap: 10, paddingVertical: 5 },
  tick: { height: 21, justifyContent: "center" },
  fill: { flex: 1, minWidth: 0 },
});
