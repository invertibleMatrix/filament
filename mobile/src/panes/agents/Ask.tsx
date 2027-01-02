// The foot of an agent's page: what it asks the person, its own box, one line of it at rest, and why there is none.
import { useRef, useState } from "react";
import { StyleSheet, TextInput, View, type TextInputInstance } from "react-native";
import { noBoxWhy } from "../../../../src/ui/harness/lib/agent-facts.js";
import { AskDock } from "../../asks/AskDock";
import { Send, Stop } from "../../composer/Composer";
import { useHere } from "../../chat/here";
import type { OpenAgent } from "../../chat/open";
import { useLook } from "../../look/Look";
import { face, Words } from "../../look/Words";
import { useMine } from "../../machines/mine";
import { Button } from "../../parts/Button";
import { useToast } from "../../parts/Toast";
import { useStore } from "../../store/store";

/** What stands under the box, and how high that is at rest. */
export const FOOT = 8;
export const LOW = 56;

export function Ask({ chat }: { chat: OpenAgent }) {
  const { on, viewOnly } = useHere();
  const row = useStore(chat.its, ({ row }) => row);
  const gone = useStore(chat.now, ({ state }) => state === "gone");
  return (
    <>
      <AskDock />
      {!row || gone ? null : viewOnly ? <Why words={`${on} lets this phone look, not write`} /> : <Writes chat={chat} row={row} />}
    </>
  );
}

const Why = ({ words }: { words: string }) => <View style={styles.why}><Words size={13} line={19} tone="l3" style={styles.middle}>{words}</Words></View>;

function Writes({ chat, row }: { chat: OpenAgent; row: any }) {
  const { c, dark } = useLook();
  const { on } = useHere();
  const { acts } = useMine();
  const say = useToast();
  const input = useRef<TextInputInstance>(null);
  const { text } = useStore(chat.draft, (now) => now);
  const [busy, setBusy] = useState("");
  const running = row.status === "running";
  const failed = row.status === "failed" || row.status === "aborted";
  /** Its words stay in the box until they went. */
  async function does(what: string, act: () => Promise<{ words: string }>) {
    setBusy(what);
    try {
      const { words } = await act();
      if (words) say(words);
      return true;
    } catch (why) {
      say((why as Error).message);
      return false;
    } finally {
      setBusy("");
      chat.again();
    }
  }
  const words = text.trim();
  const send = async () => {
    if (!words || busy) return;
    const went = await does("send", () => (running ? acts.tellAgent(chat.place, row, words) : acts.askAgent(chat.place, chat.agent, words)));
    // What was written meanwhile stays.
    if (went) chat.draft.set((now) => ({ text: now.text === text ? "" : now.text }));
  };
  const no = running ? null : noBoxWhy(row);
  if (no && !failed) return <Why words={no.ask ? no.words.replace(/, open a new thread:$/, `, ask @${no.ask} in the chat's box.`) : no.words} />;
  return (
    <View style={styles.all}>
      {failed ? (
        <View style={[styles.failed, { backgroundColor: c.panel, borderColor: c.hair }]}>
          <Words says size={14} line={19} tone="l2" style={styles.fill}>{row.status === "aborted" ? "It was cut off before it answered." : "It failed before it answered."}</Words>
          <Button small icon="rotateCcw" disabled={!!busy} onPress={() => void does("retry", () => acts.retryAgent(chat.place, chat.agent))}>{busy === "retry" ? "Asking…" : "Retry"}</Button>
        </View>
      ) : null}
      {no ? <Why words={no.words} /> : (
        <View style={[styles.box, { backgroundColor: c.raised, borderColor: c.hair, boxShadow: `inset 0 1px 0 ${c.edge}, ${c.lift}` }]}>
          <TextInput
            ref={input} testID="ask-agent" multiline value={text} onChangeText={(now) => chat.draft.set({ text: now })} editable={busy !== "send"}
            placeholder={running ? "Write to it while it works" : row.asked ? `Ask ${row.card.name} again` : "Ask it more"} accessibilityLabel="Message to this agent"
            placeholderTextColor={c.l3} selectionColor={c.blue} keyboardAppearance={dark ? "dark" : "light"} maxFontSizeMultiplier={1.4} style={[face(), styles.words, { color: c.l1 }]}
          />
          {running && !words ? <Stop stopping={busy === "stop" ? { late: false, forced: false } : undefined} onPress={() => void does("stop", () => acts.stopAgent(chat.place, chat.agent))} /> : <Send lit={!!words} busy={busy === "send"} onPress={() => void send()} />}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  all: { gap: 8 },
  why: { minHeight: LOW, justifyContent: "center", paddingHorizontal: 34 },
  middle: { textAlign: "center" },
  fill: { flex: 1, minWidth: 0 },
  failed: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 50, marginHorizontal: 10, paddingLeft: 15, paddingRight: 8, paddingVertical: 7, borderRadius: 25, borderWidth: 1 },
  box: { flexDirection: "row", alignItems: "flex-end", gap: 8, minHeight: LOW, marginHorizontal: 10, paddingVertical: 8, paddingRight: 8, paddingLeft: 17, borderRadius: 28, borderWidth: 1 },
  words: { flex: 1, minWidth: 0, minHeight: 26, maxHeight: 150, padding: 0, marginVertical: 6, fontSize: 16, lineHeight: 24, textAlignVertical: "top" },
});
