// The third page: what was said, under the chat's own bar, with the composer riding the keyboard over its end.
import { useCallback } from "react";
import { StyleSheet, View } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import { useDesk, useView } from "../chats/desk";
import { Composer, Strip, STRIP } from "../composer/Composer";
import { EffortSheet } from "../composer/EffortSheet";
import { ModelSheet } from "../composer/ModelSheet";
import { ModeSheet } from "../composer/ModeSheet";
import type { Opens } from "../composer/types";
import { Riding, useRide } from "../move/Riding";
import { useSheet } from "../parts/Sheet";
import { Top } from "../parts/Top";
import { ChatHead } from "./ChatHead";
import { useTalk, useTalks } from "./talk";
import { Transcript } from "./Transcript";

export function ChatPage() {
  const chat = useView((view) => view.chat);
  const there = useDesk((desk) => !!desk.chats[chat]);
  const { up, part, under } = useRide(STRIP);
  const high = useSharedValue(0);
  if (!there) return null;
  return (
    <View style={styles.whole}>
      <Transcript key={chat} high={high} under={under} />
      <Riding up={up} part={part} foot={<Under />} onHigh={(points) => { high.value = points; }}><Box /></Riding>
      <Top><ChatHead chat={chat} /></Top>
    </View>
  );
}

/** The sheets the composer has itself; what else its buttons open is the page's to ask for. */
function useOpens() {
  const { acts } = useTalk();
  const { open } = useSheet();
  return useCallback((what: Opens) => {
    if (what === "mode") open(<ModeSheet />);
    else if (what === "model") open(<ModelSheet />);
    else if (what === "effort") open(<EffortSheet />);
    else acts.ask(what);
  }, [acts, open]);
}

function Box() {
  const { talk, acts } = useTalk();
  const setup = useTalks((now) => now.setup);
  const facts = useTalks((now) => now.facts);
  const draft = useTalks((now) => now.draft);
  const open = useOpens();
  return (
    <Composer
      setup={setup}
      facts={facts}
      hint={facts.live ? "Write to it while it works" : "Ask for follow-up changes"}
      draft={draft}
      onDraft={(words) => talk.set({ draft: words })}
      onSend={acts.send}
      onStop={acts.stop}
      onOpen={open}
    />
  );
}

function Under() {
  const facts = useTalks((now) => now.facts);
  return <Strip facts={facts} onOpen={useOpens()} />;
}

const styles = StyleSheet.create({ whole: { flex: 1 } });
