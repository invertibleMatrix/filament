// The third page: what was said, under the chat's own bar. Where the phone can write in the chat, its composer rides the
// keyboard over the end of it.
import { useCallback, useEffect, useMemo, useRef } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { chatKey } from "../../../src/ui/rules/family.js";
import { AskDock } from "../asks/AskDock";
import { useDesk, useLists, useView } from "../chats/desk";
import { BOX, Composer, Strip, STRIP } from "../composer/Composer";
import { EffortSheet } from "../composer/EffortSheet";
import { ModelSheet } from "../composer/ModelSheet";
import { ModeSheet } from "../composer/ModeSheet";
import type { Opens } from "../composer/types";
import { soft } from "../look/colors";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { usePages } from "../move/Pages";
import { Riding, useRide } from "../move/Riding";
import { useSheet } from "../parts/Sheet";
import { Top } from "../parts/Top";
import { ChatHead } from "./ChatHead";
import { HereProvider, type Here } from "./here";
import { useMaybeTalk, useTalk, useTalks } from "./talk";
import { Transcript } from "./Transcript";

/** The chat's page and its panes: on either, the chat is before the person. */
const CHAT_PAGE = 2;

export function ChatPage() {
  const key = useView((view) => view.chat);
  const there = useDesk((desk) => !!desk.chats[key]);
  if (!there) return <None />;
  return <Open key={key} chat={key} />;
}

function None() {
  return <View style={styles.none}><Words tone="l2">No chat is open.</Words></View>;
}

function Open({ chat: key }: { chat: string }) {
  const { chats, wire } = useMine();
  const { acts } = useLists();
  const shown = usePages().here >= CHAT_PAGE;
  const on = useDesk((desk) => desk.machines?.find((machine) => machine.id === desk.chats[key]?.machine)?.name) ?? "its computer";
  const writes = !!useMaybeTalk();
  const here = useMemo<Here | null>(() => {
    const chat = chats.at(key);
    if (!chat) return null;
    const { machine } = chat.place;
    return {
      chat, key, on, viewOnly: wire.at(machine)?.machine().scope !== "full",
      go: (goes) => ("web" in goes ? void Linking.openURL(goes.web).catch(() => {}) : acts.ask("chat", chatKey(machine, goes.chat))),
      copy: (words) => acts.copy(words, "the answer"),
      fork: (turn) => acts.forkAt(key, turn.n),
    };
  }, [acts, chats, key, on, wire]);
  useEffect(() => {
    chats.show(shown ? key : "");
    return () => chats.show("");
  }, [chats, key, shown]);
  if (!here) return <None />;
  return (
    <HereProvider value={here}>
      <View style={styles.whole}>
        {writes ? <Writes /> : <Looks />}
        <Top><ChatHead chat={key} /></Top>
      </View>
    </HereProvider>
  );
}

/** A card came to stand over the foot, or went: that much is no line of words more or less. */
const A_CARD = 48;
const GLIDE_MS = 220;
/** How much of the page its foot takes, as it is laid out: what stands over it glides to where that leaves it. */
function useHigh(first: number): [SharedValue<number>, (points: number) => void] {
  const high = useSharedValue(first);
  const last = useRef(first);
  return [high, (points) => {
    const glides = last.current && Math.abs(points - last.current) >= A_CARD;
    last.current = points;
    high.value = glides ? withTiming(points, { duration: GLIDE_MS }) : points;
  }];
}

function Writes() {
  const { up, part, under } = useRide(STRIP);
  const [high, setHigh] = useHigh(0);
  const after = useTalks((now) => now.said);
  return (
    <>
      <Transcript high={high} foot={BOX + STRIP} under={under} up={up} after={after} />
      <Riding up={up} part={part} foot={<Under />} onHigh={setHigh}><AskDock /><Box /></Riding>
    </>
  );
}

const LOOKS = 44;
/** Until the phone can write in a chat. */
function Looks() {
  const c = useColors();
  const { bottom } = useSafeAreaInsets();
  const [high, setHigh] = useHigh(LOOKS + bottom);
  return (
    <>
      <Transcript high={high} foot={LOOKS} under={0} />
      <View pointerEvents="box-none" onLayout={(e) => setHigh(e.nativeEvent.layout.height)} style={styles.looks}>
        <View pointerEvents="none" style={[styles.back, { backgroundImage: `linear-gradient(180deg, ${soft(c.bg, 0)}, ${c.bg} 26px)` }]} />
        <AskDock />
        <View pointerEvents="none" style={[styles.later, { height: LOOKS + bottom, paddingBottom: bottom }]}>
          <Words size={13} tone="l3">Writing in a chat comes with the next part</Words>
        </View>
      </View>
    </>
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

const styles = StyleSheet.create({
  whole: { flex: 1 },
  none: { flex: 1, alignItems: "center", justifyContent: "center" },
  looks: { position: "absolute", left: 0, right: 0, bottom: 0 },
  back: { position: "absolute", left: 0, right: 0, top: -22, bottom: 0 },
  later: { alignItems: "center", justifyContent: "center" },
});
