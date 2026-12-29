// The third page while the app cannot read a chat's words yet: its head, and where they can be read.
import { StyleSheet, View } from "react-native";
import { useDesk, useView } from "../chats/desk";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { Top } from "../parts/Top";
import { ChatHead } from "./ChatHead";

export function ChatLater() {
  const c = useColors();
  const key = useView((view) => view.chat);
  const chat = useDesk((desk) => desk.chats[key]);
  const machine = useDesk((desk) => desk.machines?.find((m) => m.id === chat?.machine)?.name);
  return (
    <View style={styles.whole}>
      <View style={styles.words}>
        <Icon name="messagesSquare" size={34} color={c.l3} />
        <Words tone="l2" line={22} style={styles.middle}>
          {chat ? `Reading and writing in a chat comes with the next part of this app. Until then, open it on ${machine ?? "its computer"}.` : "No chat is open."}
        </Words>
      </View>
      {chat ? <Top><ChatHead chat={key} /></Top> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  words: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, paddingHorizontal: 44 },
  middle: { textAlign: "center" },
});
