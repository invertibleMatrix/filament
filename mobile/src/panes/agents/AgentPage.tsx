// One of a chat's agents by itself: what it was asked, its work and its answers, as a chat's are drawn, with a box of its
// own and what its copy waits with. It lies over whatever it was opened from, and goes back there.
import { useEffect, useMemo, useRef, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { useSharedValue, withTiming } from "react-native-reanimated";
import { copyFact, effortAt, mayFact, startedWords } from "../../../../src/ui/harness/lib/agent-facts.js";
import { machineWords, statusTone, statusWord, yourAsk } from "../../../../src/ui/harness/lib/agent-words.js";
import { prettyModel } from "../../../../src/ui/harness/lib/families.js";
import { subagentOn } from "../../../../src/ui/harness/lib/makers.js";
import { taskOf } from "../../../../src/ui/harness/lib/side-row.js";
import { chatKey } from "../../../../src/ui/rules/family.js";
import type { Place } from "../../acts/changes";
import { HereProvider, useHere, type Here } from "../../chat/here";
import type { OpenAgent } from "../../chat/open";
import { Transcript } from "../../chat/Transcript";
import { useDesk, useLists } from "../../chats/desk";
import { Icon } from "../../look/Icon";
import { useColors } from "../../look/Look";
import { makerOf, Mark } from "../../look/Mark";
import { Words } from "../../look/Words";
import { useMine } from "../../machines/mine";
import { useDeep } from "../../move/Deep";
import { Riding, useRide } from "../../move/Riding";
import { Round } from "../../parts/Button";
import { MenuItems, rectOf, useMenu, type MenuItem } from "../../parts/Menu";
import { Press } from "../../parts/Press";
import { useToast } from "../../parts/Toast";
import { Top } from "../../parts/Top";
import { useStore } from "../../store/store";
import { linkTo } from "../artifact/frame";
import { Ask, FOOT, LOW } from "./Ask";
import { Changes } from "./Changes";
import { Onward } from "./Onward";

/** It runs, or its run has only begun: what its machine's feed does not tell of is asked for this often. */
const LOOK_MS = 5000;

export function AgentPage({ place, agent }: { place: Place; agent: string }) {
  const { chats, wire } = useMine();
  const { acts } = useLists();
  const on = useDesk((desk) => desk.machines?.find((machine) => machine.id === place.machine)?.name) ?? "its computer";
  const [chat] = useState(() => chats.agent(place, agent));
  const viewOnly = wire.at(place.machine)?.machine().scope !== "full";
  const here = useMemo<Here | null>(() => chat && {
    chat, on, viewOnly, agent, key: `m:${place.machine}/thread:${agent}`,
    go: (goes) => {
      const to = "web" in goes ? linkTo(goes.web) : null;
      if (to && "artifact" in to) acts.artifact(place.machine, to.artifact);
      else if ("web" in goes) void Linking.openURL(goes.web).catch(() => {});
      else if ("agent" in goes) acts.agent(place, goes.agent);
      else acts.ask("chat", chatKey(place.machine, goes.chat));
    },
    copy: (words) => acts.copy(words, "the answer"),
    write: (words, between = "\n\n") => chat.draft.set(({ text }) => ({ text: text.trim() ? words + between + text : words })),
    back() {},
    fork() {},
  }, [acts, agent, chat, on, place, viewOnly]);
  useEffect(() => (chat ? chats.showAgent(chat) : undefined), [chat, chats]);
  if (!here || !chat) return <View style={styles.none}><Words tone="l2">{`This phone has no ${on} any more.`}</Words></View>;
  return (
    <HereProvider value={here}>
      <View testID="agent" style={styles.whole}>
        <Looks chat={chat} />
        <Said chat={chat} />
        <Top><Head chat={chat} /></Top>
      </View>
    </HereProvider>
  );
}

const rowOf = <T,>({ row }: { row: T }) => row;

/** Reads it again while it runs, and marks one that failed as seen: it stands before the person. */
function Looks({ chat }: { chat: OpenAgent }) {
  const { acts } = useLists();
  const { viewOnly } = useHere();
  const runs = useStore(chat.its, ({ row }) => row?.status === "running");
  useEffect(() => {
    if (!runs) return;
    const each = setInterval(chat.again, LOOK_MS);
    return () => clearInterval(each);
  }, [chat, runs]);
  const failed = useDesk((desk) => desk.told[`m:${chat.place.machine}/thread:${chat.agent}`]?.tone === "err");
  useEffect(() => { if (failed && !viewOnly) acts.seen(chat.place, chat.agent); }, [acts, chat, failed, viewOnly]);
  return null;
}

/** Back, whose it is and how it stands, and what can be done with it. */
function Head({ chat: { agent, its, place } }: { chat: OpenAgent }) {
  const c = useColors();
  const { acts } = useLists();
  const { viewOnly } = useHere();
  const { acts: does } = useMine();
  const { close } = useDeep();
  const { open } = useMenu();
  const say = useToast();
  const cap = useRef<View>(null);
  const row = useStore(its, rowOf);
  const listed = useDesk((desk) => desk.chats[`m:${place.machine}/thread:${agent}`]);
  const from = useDesk((desk) => desk.chats[chatKey(place.machine, place.chain)]?.title);
  const title = (row && taskOf(row)) || listed?.title || "A sub-agent";
  const running = row ? row.status === "running" : !!listed?.running;
  const asks = running && !!yourAsk(row?.progress);
  const state = !row ? "" : asks ? "waits for you" : statusWord(row.status);
  const tone = asks ? "needs" : statusTone(row?.status) === "error" ? "err" : "l2";
  const run = (done: Promise<{ words: string }>) => void done.then(({ words }) => { if (words) say(words); }, (why: Error) => say(why.message));
  const facts = row ? [
    `${prettyModel(row.model)}${effortAt(row.effort)}${row.provider ? ` on ${row.provider}` : ""}`, machineWords(row), copyFact(row)?.words ?? mayFact(row), startedWords(row),
  ].filter(Boolean) : [];
  const items = (): MenuItem[] => [
    ...facts.map((label): MenuItem => ({ type: "label", label: label.charAt(0).toUpperCase() + label.slice(1) })),
    ...(facts.length ? [{ type: "separator" } as const] : []),
    { label: "Open its chat", icon: "messagesSquare", desc: from, onPress: () => acts.ask("chat", chatKey(place.machine, place.chain)) },
    ...(running && !viewOnly ? [
      ...(row && !row.background && row.origin === "agent" ? [
        { label: "Run in background", desc: "Its report goes to the main agent", onPress: () => run(does.freeAgent(place, agent, true)) },
        { label: "Run in background, for me", desc: "Its report comes to you", onPress: () => run(does.freeAgent(place, agent, false)) },
      ] : []),
      { label: "Stop it", icon: "square" as const, desc: "What it finished is kept as its report", bad: true, onPress: () => run(does.stopAgent(place, agent)) },
    ] : []),
  ];
  return (
    <>
      <Round icon="chevronLeft" label="Back" onPress={close} />
      <Press
        ref={cap} sinks label={`${title}. ${[row?.card?.name, state].filter(Boolean).join(", ")}. Show its menu`} onPress={() => open({ at: rectOf(cap.current), body: <MenuItems items={items()} /> })}
        style={[styles.cap, { backgroundColor: c.glass, borderColor: c.hair, boxShadow: `inset 0 1px 0 ${c.edge}, 0 6px 18px -8px rgba(0,0,0,0.5)` }]}
      >
        <Mark maker={makerOf(row ? subagentOn(row) : listed?.on ?? {})} running={running} badge={asks ? "needs" : undefined} over={c.glass} />
        <View style={styles.fill}>
          <Words size={14.5} weight={600} line={18} numberOfLines={1}>{title}</Words>
          <View style={styles.sub}>
            <Words size={12} line={15} tone="l2" numberOfLines={1} style={styles.cuts}>{row?.card?.name || "Sub-agent"}</Words>
            {state ? <Words size={12} line={15} tone={tone} numberOfLines={1}>{`· ${state}`}</Words> : null}
          </View>
        </View>
        <Icon name="chevronDown" size={14} color={c.l3} />
      </Press>
    </>
  );
}

const A_CARD = 44;
function Said({ chat }: { chat: OpenAgent }) {
  const { up, part, under } = useRide(FOOT);
  const high = useSharedValue(0);
  const last = useRef(0);
  const setHigh = (points: number) => {
    high.value = last.current && Math.abs(points - last.current) >= A_CARD ? withTiming(points, { duration: 220 }) : points;
    last.current = points;
  };
  return (
    <>
      <Transcript high={high} foot={LOW + FOOT} under={under} up={up} end={<><Onward chat={chat} /><Changes chat={chat} /></>} />
      <Riding up={up} part={part} foot={<View style={styles.foot} />} onHigh={setHigh}><Ask chat={chat} /></Riding>
    </>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  none: { flex: 1, alignItems: "center", justifyContent: "center", padding: 40 },
  cap: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10, minHeight: 42, paddingHorizontal: 14, paddingVertical: 3, borderRadius: 21, borderWidth: 1 },
  fill: { flex: 1, minWidth: 0 },
  sub: { flexDirection: "row", gap: 4 },
  cuts: { flexShrink: 1, minWidth: 0 },
  foot: { height: FOOT },
});
