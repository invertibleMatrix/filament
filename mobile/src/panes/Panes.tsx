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
import { usePages, useShown } from "../move/Pages";
import { Round } from "../parts/Button";
import { Item, Well } from "../parts/Group";
import { Scroll } from "../parts/Scroll";
import { Top, TOP_ROOM } from "../parts/Top";
import { useStore } from "../store/store";
import { besideNone, browserSub } from "./browser/words";
import { agentsSub } from "./agents/AgentsPage";
import { changesSub } from "./changes/words";
import { usePlanCount } from "./plan/PlanPage";
import { terminalsSub, useTerminals } from "./terminal/terminals";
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
  const { chats, wire } = useMine();
  const { acts } = useLists();
  const chat = chats.at(key);
  const running = useDesk((desk) => !!desk.chats[key]?.running);
  const use = useStore(chat?.beside.now ?? besideNone, (now) => now.browser);
  const changed = useStore(chat?.beside.now ?? besideNone, changesSub);
  const agents = useStore(chat?.beside.now ?? besideNone, agentsSub);
  const threads = useDesk((desk) => threadsSub(desk.chats, key));
  const plan = usePlanCount(chat);
  const shown = useShown();
  const full = wire.at(chat?.place.machine ?? "")?.machine().scope === "full";
  const { rows } = useTerminals(chat?.place.machine ?? "", shown && full);
  if (!chat) return null;
  return (
    <>
      <Well>
        <Item title="Plan" sub={plan ? `${plan.done} of ${plan.all} done` : ""} lead={<Tile icon="listTodo" tone="purple" size={30} />} goes onPress={() => acts.plan(chat.place)} />
        <Item title="Agents" sub={agents} lead={<Tile icon="bot" tone="indigo" size={30} />} goes onPress={() => acts.agents(chat.place)} />
        {threads ? <Item title="Threads" sub={threads} lead={<Tile icon="gitFork" tone="orange" size={30} />} goes onPress={() => acts.threads(chat.place)} /> : null}
        <Item title="Changes" sub={changed} lead={<Tile icon="fileDiff" tone="green" size={30} />} goes onPress={() => acts.changes(chat.place)} />
        <Item title="Files" sub={placeName(chat.folder()) || "What its agents wrote"} lead={<Tile icon="folder" tone="blue" size={30} />} goes onPress={() => acts.files(chat.place)} />
        <Item title="Browser" sub={browserSub(use, browserLineOf(use, running, Date.now()))} lead={<Tile icon="globe" tone="teal" size={30} />} goes onPress={() => acts.browser(chat.place)} />
        <Item title="Terminal" sub={terminalsSub(rows)} lead={<Tile icon="squareTerminal" tone="gray" size={30} />} goes onPress={() => acts.terminal(chat.place)} />
      </Well>
    </>
  );
}

const styles = StyleSheet.create({ whole: { flex: 1 }, none: { textAlign: "center", paddingTop: 200 } });
