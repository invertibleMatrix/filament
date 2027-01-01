// An answer that was kept for the person: to the chat's own agent, now or with their next message.
import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { ACT_ON_REPORT, sendChoices } from "../../../../src/ui/harness/lib/agent-facts.js";
import { chatKey } from "../../../../src/ui/rules/family.js";
import { ownAsk } from "../../asks/waiting";
import { useHere } from "../../chat/here";
import type { OpenAgent } from "../../chat/open";
import { useDesk, useLists } from "../../chats/desk";
import { useMine } from "../../machines/mine";
import { Button } from "../../parts/Button";
import { MenuItems, rectOf, useMenu } from "../../parts/Menu";
import { useToast } from "../../parts/Toast";
import { useStore } from "../../store/store";

export function Onward({ chat }: { chat: OpenAgent }) {
  const { place, agent, its } = chat;
  const { viewOnly } = useHere();
  const { acts: does, box, waits } = useMine();
  const { acts } = useLists();
  const { open } = useMenu();
  const say = useToast();
  const at = useRef<View>(null);
  const [busy, setBusy] = useState(false);
  const last = useStore(its, ({ row }) => (row ? row.exchanges.length - 1 : -1));
  const kept = useStore(its, ({ row }) => { const one = row?.exchanges.at(-1); return !!one && one.status !== "running" && one.delivery === "held" && !!one.report; });
  const key = chatKey(place.machine, place.chain);
  const works = useDesk((desk) => !!desk.chats[key]?.running);
  if (!kept || viewOnly) return null;
  const send = (when: "now" | "next", line: boolean) => {
    setBusy(true);
    void does.passAgent(place, agent, last, when).then(({ words }) => {
      if (!line) return say(words);
      // Its turn starts with a line of theirs: it stands in the chat's box, to change and to send.
      if (!box.draft(place).trim()) box.write(place, ACT_ON_REPORT);
      acts.ask("chat", key);
    }).catch((why: Error) => say(why.message)).finally(() => {
      setBusy(false);
      chat.again();
    });
  };
  const ways = () => sendChoices(ownAsk(waits(place).get()) ? "asks" : works ? "works" : "idle");
  return (
    <View style={styles.row}>
      <Button ref={at} small icon="cornerUpRight" disabled={busy} onPress={() => open({ at: rectOf(at.current), body: <MenuItems items={ways().map(({ label, desc, when, line }) => ({ label, desc, onPress: () => send(when, line) }))} /> })}>{busy ? "Sending…" : "Send to main agent"}</Button>
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: "row" } });
