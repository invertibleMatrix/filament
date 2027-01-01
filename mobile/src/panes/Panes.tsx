// What stands beside the open chat, each opened from here. What is not on the phone yet comes to this list as it is.
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { browserLineOf } from "../../../src/ui/harness/lib/browser-words.js";
import { placeName } from "../../../src/ui/harness/lib/labels.js";
import { NEW } from "../chat/fresh";
import { useDesk, useLists, useView } from "../chats/desk";
import { Tile } from "../look/Mark";
import { Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { usePages } from "../move/Pages";
import { Round } from "../parts/Button";
import { Item, Note, Well } from "../parts/Group";
import { Scroll } from "../parts/Scroll";
import { Top, TOP_ROOM } from "../parts/Top";
import { useStore } from "../store/store";
import { besideNone, browserSub } from "./browser/words";
import { changesSub } from "./changes/words";
import { usePlanCount } from "./plan/PlanPage";
import { threadsSub } from "./plan/ThreadsPage";

export function Panes() {
  const { go } = usePages();
  const { top } = useSafeAreaInsets();
  const opened = useView((view) => view.chat);
  const chat = useDesk((desk) => desk.chats[opened]);
  return (
    <View style={styles.whole}>
      <Scroll contentContainerStyle={{ paddingTop: top + TOP_ROOM + 8, paddingHorizontal: 14, paddingBottom: 40 }}>
        {chat && opened !== NEW ? <List chat={chat.key} /> : <Words tone="l2" style={styles.none}>No chat is open.</Words>}
      </Scroll>
      <Top>
        <Round icon="chevronLeft" label="Back to the chat" onPress={() => go(2)} />
        <Words accessibilityRole="header" size={17} weight={600}>Panes</Words>
      </Top>
    </View>
  );
}

function List({ chat: key }: { chat: string }) {
  const { chats } = useMine();
  const { acts } = useLists();
  const chat = chats.at(key);
  const running = useDesk((desk) => !!desk.chats[key]?.running);
  const use = useStore(chat?.beside.now ?? besideNone, (now) => now.browser);
  const changed = useStore(chat?.beside.now ?? besideNone, changesSub);
  const threads = useDesk((desk) => threadsSub(desk.chats, key));
  const plan = usePlanCount(chat);
  if (!chat) return null;
  return (
    <>
      <Well>
        <Item title="Plan" sub={plan ? `${plan.done} of ${plan.all} done` : ""} lead={<Tile icon="listTodo" tone="purple" size={30} />} goes onPress={() => acts.plan(chat.place)} />
        {threads ? <Item title="Threads" sub={threads} lead={<Tile icon="gitFork" tone="orange" size={30} />} goes onPress={() => acts.threads(chat.place)} /> : null}
        <Item title="Changes" sub={changed} lead={<Tile icon="fileDiff" tone="green" size={30} />} goes onPress={() => acts.changes(chat.place)} />
        <Item title="Files" sub={placeName(chat.folder()) || "What its agents wrote"} lead={<Tile icon="folder" tone="blue" size={30} />} goes onPress={() => acts.files(chat.place)} />
        <Item title="Browser" sub={browserSub(use, browserLineOf(use, running, Date.now()))} lead={<Tile icon="globe" tone="teal" size={30} />} goes onPress={() => acts.browser(chat.place)} />
      </Well>
      <Note>The chat’s agents and terminal come here with later parts.</Note>
    </>
  );
}

const styles = StyleSheet.create({ whole: { flex: 1 }, none: { textAlign: "center", paddingTop: 200 } });
