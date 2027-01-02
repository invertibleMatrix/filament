// The third page for a chat that has not begun: where it is to start, and its box. Its first message makes it.
import { useRef } from "react";
import { StyleSheet, View, type TextInputInstance } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { greetingAt } from "../../../src/ui/harness/lib/labels.js";
import { chatKey } from "../../../src/ui/rules/family.js";
import type { Place } from "../acts/changes";
import { useDesk, useLists, useNow } from "../chats/desk";
import { BOX, Strip, STRIP } from "../composer/Composer";
import { EffortSheet } from "../composer/EffortSheet";
import { ModelSheet } from "../composer/ModelSheet";
import { ModeSheet } from "../composer/ModeSheet";
import type { Facts, Opens } from "../composer/types";
import { Writing, type Said } from "../composer/Writing";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import type { IconName } from "../look/shapes";
import { Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { usePages } from "../move/Pages";
import { Riding, useRide } from "../move/Riding";
import { Round } from "../parts/Button";
import { Press } from "../parts/Press";
import { useSheet } from "../parts/Sheet";
import { useToast } from "../parts/Toast";
import { Top, TOP_ROOM } from "../parts/Top";
import { useStore } from "../store/store";
import { DRAFT, NEW } from "./fresh";
import { MachinesSheet, ProjectsSheet, WorksInSheet } from "./StartSheets";
import { useTalks } from "./talk";

const NOTHING: Facts = {};
const NO_KEY = () => {};

export function NewChat() {
  const c = useColors();
  const { go } = usePages();
  const { open } = useSheet();
  const { acts, view } = useLists();
  const say = useToast();
  const { fresh } = useMine();
  const input = useRef<TextInputInstance>(null);
  const { up, part } = useRide(STRIP);
  const start = useStore(fresh.now, (now) => now);
  const model = useTalks((now) => now.setup.model);
  const machines = useDesk((desk) => desk.machines);
  const on = machines?.find(({ id }) => id === start.machine);
  const now = new Date(useNow());
  const worked = useDesk(({ chats }) => Object.values(chats).some(({ at }) => new Date(at).toDateString() === now.toDateString()));
  const rises = useAnimatedStyle(() => ({ transform: [{ translateY: -up.value / 2 }] }));

  const opens = (what: Opens) => {
    if (start.busy) return;
    if (what === "place") open(<WorksInSheet />);
    else if (what === "model") open(<ModelSheet />);
    else if (what === "effort") open(<EffortSheet />);
    else if (what === "mode") open(<ModeSheet />);
  };
  const send = ({ text, ...beside }: Said, first?: (chat: Place) => void) => {
    if (fresh.now.get().busy) return;
    // The person may have gone to another chat meanwhile, and stays there.
    fresh.begin(text, beside, model, ({ machine, chain }) => chatKey(machine, chain), first).then((chat) => { if (view.get().chat === NEW) view.set({ chat }); }, (why: Error) => say(why.message));
  };
  return (
    <View style={styles.whole}>
      <Animated.View pointerEvents="box-none" style={[styles.hello, rises]}>
        <Words accessibilityRole="header" size={25} weight={600} line={31} style={styles.middle}>{greetingAt(now.getHours(), worked)}</Words>
        {start.machine ? (
          <>
            <View style={styles.line}>
              <Words size={15.5} tone="l2">Start a new chat in</Words>
              <Pick icon={start.project ? "folder" : "layers"} name={start.project?.name ?? "No Project"} label="Its project" onPress={() => open(<ProjectsSheet />)} />
            </View>
            {(machines?.length ?? 0) > 1 ? (
              <View style={styles.line}>
                <Words size={15.5} tone="l2">on</Words>
                <Pick icon={on?.icon ?? "laptop"} name={on?.name ?? "A computer"} label="Its computer" onPress={() => open(<MachinesSheet />)} />
              </View>
            ) : null}
            {on?.away ? <Words size={13.5} tone="needs" style={styles.middle}>{`${on.name} does not answer. What you write stays here until it does.`}</Words> : null}
          </>
        ) : <Words size={15} tone="l2" line={21} style={styles.middle}>No computer lets this phone start a chat. Pair one with Full access in Machines.</Words>}
      </Animated.View>
      {start.machine ? (
        <Riding up={up} part={part} onHigh={NO_KEY} foot={<Strip facts={NOTHING} fresh={!start.project ? "In no project" : start.own ? "In a worktree of its own" : "In the project's folder"} onOpen={opens} />}>
          <Writing
            at={DRAFT} on={{ machine: start.machine, chain: "", folder: start.project?.cwd ?? "", run: "" }} input={input} facts={NOTHING} fresh busy={start.busy}
            hint="Ask anything: @ for files, / for commands" onSend={(what) => send(what)}
            onAsk={(asked, { files = [] }) => send({ text: asked.question, files }, (chat) => void acts.askSaved(chat, asked, files))} onStop={NO_KEY} onOpen={opens}
          />
        </Riding>
      ) : null}
      <Top>
        <Round icon="chevronLeft" label="Back" onPress={() => go(1)} />
        <View style={[styles.cap, { backgroundColor: c.glass, borderColor: c.hair }]}><Words size={15} weight={600}>New chat</Words></View>
      </Top>
    </View>
  );
}

function Pick({ icon, name, label, onPress }: { icon: IconName; name: string; label: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Press sinks label={`${label}: ${name}`} onPress={onPress} style={[styles.pick, { backgroundColor: c.ctl }]}>
      <Icon name={icon} size={16} color={c.blue} />
      <Words size={15} weight={600} numberOfLines={1} style={styles.cuts}>{name}</Words>
      <Icon name="chevronDown" size={14} color={c.l3} />
    </Press>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  hello: { position: "absolute", left: 22, right: 22, top: TOP_ROOM, bottom: BOX + STRIP, alignItems: "center", justifyContent: "center", gap: 12 },
  middle: { textAlign: "center" },
  line: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 9, maxWidth: "100%" },
  pick: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 36, maxWidth: 260, paddingHorizontal: 12, borderRadius: 18 },
  cuts: { flexShrink: 1, minWidth: 0 },
  cap: { minHeight: 42, paddingHorizontal: 16, borderRadius: 21, borderWidth: 1, alignItems: "center", justifyContent: "center" },
});
