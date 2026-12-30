import { StyleSheet, View } from "react-native";
import { switchRunsLine } from "../../../src/ui/harness/lib/switch-ask.js";
import type { OpenChat } from "../chat/open";
import { useTalk } from "../chat/talk";
import { Note } from "../parts/Group";
import { useStore } from "../store/store";

const styles = StyleSheet.create({ line: { marginBottom: 12 } });

/** When a change of what the chat runs on reaches the turn that runs in it. */
export function RunsLine() {
  const { chat } = useTalk();
  return chat ? <Its beside={chat.beside} /> : null;
}
function Its({ beside: { now } }: Pick<OpenChat, "beside">) {
  const words = useStore(now, ({ switching }) => switchRunsLine({ runs: null, sw: switching }));
  return words ? <View style={styles.line}><Note>{words}</Note></View> : null;
}
