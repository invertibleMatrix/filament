// The third page: what was said, under the chat's own bar. Its composer rides the keyboard over the end of it.
import { useCallback, useEffect, useMemo, useRef, type ComponentType, type RefObject } from "react";
import { Linking, StyleSheet, View, type TextInputInstance } from "react-native";
import { useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { chatKey } from "../../../src/ui/rules/family.js";
import { AskDock } from "../asks/AskDock";
import { ownAsk } from "../asks/waiting";
import { useDesk, useLists, useView } from "../chats/desk";
import type { Asked } from "../composer/agents";
import { BOX, Strip, STRIP } from "../composer/Composer";
import { EffortSheet } from "../composer/EffortSheet";
import { ModelSheet } from "../composer/ModelSheet";
import { ModeSheet } from "../composer/ModeSheet";
import type { Row } from "../composer/outbox";
import { SendSheet } from "../composer/SendSheet";
import type { Opens } from "../composer/types";
import { Waiting } from "../composer/Waiting";
import { Writing, type Said as Written } from "../composer/Writing";
import { soft } from "../look/colors";
import { useColors } from "../look/Look";
import { Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { usePages } from "../move/Pages";
import { Riding, useRide } from "../move/Riding";
import { linkTo } from "../panes/artifact/frame";
import { useSheet } from "../parts/Sheet";
import { useToast } from "../parts/Toast";
import { Top } from "../parts/Top";
import { useStore } from "../store/store";
import { ChatHead } from "./ChatHead";
import { ContextSheet } from "./ContextSheet";
import { NEW } from "./fresh";
import { HereProvider, useHere, type Here } from "./here";
import { NewChat } from "./NewChat";
import { Seen } from "./Seen";
import { SoFarSheet } from "./SoFarSheet";
import { StatusSheet } from "./StatusSheet";
import { useFacts, useTalk, useTalks } from "./talk";
import { Transcript } from "./Transcript";
import { Watch } from "./Watch";

/** The chat's page and its panes: on either, the chat is before the person. */
const CHAT_PAGE = 2;

export function ChatPage() {
  const opened = useView((view) => view.chat);
  // One that went on on another machine is read there.
  const key = useDesk((desk) => desk.chats[opened]?.key);
  if (opened === NEW) return <NewChat />;
  if (!key) return <None />;
  return <Open key={key} chat={key} />;
}

function None() {
  return <View style={styles.none}><Words tone="l2">No chat is open.</Words></View>;
}

function Open({ chat: key }: { chat: string }) {
  const { box, chats, notes, wire } = useMine();
  const { acts } = useLists();
  const shown = usePages().here >= CHAT_PAGE;
  const on = useDesk((desk) => desk.machines?.find((machine) => machine.id === desk.chats[key]?.machine)?.name) ?? "its computer";
  const input = useRef<TextInputInstance>(null);
  const here = useMemo<Here | null>(() => {
    const chat = chats.at(key);
    if (!chat) return null;
    const { machine } = chat.place;
    const write = (words: string, between = "\n\n") => {
      const was = box.draft(chat.place);
      box.write(chat.place, was.trim() ? words + between + was : words);
      input.current?.focus();
    };
    return {
      chat, key, on, viewOnly: wire.at(machine)?.machine().scope !== "full",
      go(goes) {
        const to = "web" in goes ? linkTo(goes.web) : null;
        if (to && "artifact" in to) acts.artifact(machine, to.artifact, { place: chat.place, turn: null, piece: "" });
        else if ("web" in goes) void Linking.openURL(goes.web).catch(() => {});
        else if ("agent" in goes) acts.agent(chat.place, goes.agent);
        else acts.ask("chat", chatKey(machine, goes.chat));
      },
      copy: (words) => acts.copy(words, "the answer"),
      write,
      back({ text, files = [] }) {
        box.attach(chat.place, [...files, ...box.files(chat.place)]);
        write(text);
      },
      fork: (turn) => acts.forkAt(key, turn.n),
    };
  }, [acts, box, chats, key, on, wire]);
  useEffect(() => {
    const show = (chat: string) => {
      chats.show(chat);
      notes?.show(chat);
    };
    show(shown ? key : "");
    return () => show("");
  }, [chats, key, notes, shown]);
  if (!here) return <None />;
  return (
    <HereProvider value={here}>
      <View style={styles.whole}>
        {shown ? <Watch /> : null}
        <Said input={input} />
        <Top><ChatHead chat={key} /></Top>
      </View>
    </HereProvider>
  );
}

function Said({ input }: { input: RefObject<TextInputInstance | null> }) {
  const { chat, on, viewOnly } = useHere();
  const gone = useStore(chat.now, (now) => now.state === "gone");
  if (viewOnly || gone) return <Looks words={gone ? "" : `${on} lets this phone look, not write`} />;
  return <Writes input={input} />;
}

/** A card came to stand over the foot, or went: that much is no line of words more or less. */
const A_CARD = 44;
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

/** The turns among which one that was begun here just now is. */
const NEWEST = 12;
function Writes({ input }: { input: RefObject<TextInputInstance | null> }) {
  const { chat, key } = useHere();
  const { box } = useMine();
  const { up, part, under } = useRide(STRIP);
  const [high, setHigh] = useHigh(0);
  const sending = useStore(box.words, () => box.sending(chat.place));
  const turns = useStore(chat.now, (now) => now.turns);
  const known = useMemo(() => {
    const last = turns.at(-1)?.n ?? 0;
    return new Set<string>([...turns.slice(-NEWEST).flatMap((turn) => turn.sends ?? []), ...sending.filter((m) => m.over && m.turn! <= last).map(({ id }) => id)]);
  }, [sending, turns]);
  useEffect(() => box.shown(chat.place, known), [box, chat, known, sending]);
  const after = useMemo(() => sending.filter(({ id }) => !known.has(id)), [sending, known]);
  // By the chat's record, by its machine's feed until that is read, or because it was just begun here.
  const read = useStore(chat.now, (now) => !!now.live);
  const works = useDesk((desk) => !!desk.chats[key]?.running);
  const live = read || works || sending.some((m) => m.state === "taken" && !m.over);
  return (
    <>
      <Transcript high={high} foot={BOX + STRIP} under={under} up={up} after={after} />
      <Riding up={up} part={part} foot={<Under live={live} />} onHigh={setHigh}><Box input={input} live={live} /></Riding>
    </>
  );
}

const LOOKS = 44;
/** A chat the phone can only read, and why. */
function Looks({ words }: { words: string }) {
  const c = useColors();
  const { bottom } = useSafeAreaInsets();
  const [high, setHigh] = useHigh(LOOKS + bottom);
  return (
    <>
      <Transcript high={high} foot={LOOKS} under={0} />
      <View pointerEvents="box-none" onLayout={(e) => setHigh(e.nativeEvent.layout.height)} style={styles.looks}>
        <View pointerEvents="none" style={[styles.back, { backgroundImage: `linear-gradient(180deg, ${soft(c.bg, 0)}, ${c.bg} 26px)` }]} />
        <AskDock />
        <Seen />
        <View pointerEvents="none" style={[styles.later, { height: LOOKS + bottom, paddingBottom: bottom }]}>
          <Words size={13} tone="l3">{words}</Words>
        </View>
      </View>
    </>
  );
}

const SHEETS: Partial<Record<Opens, ComponentType>> = { mode: ModeSheet, model: ModelSheet, effort: EffortSheet, context: ContextSheet, status: StatusSheet, "so-far": SoFarSheet };
/** The composer's own sheets; what else its buttons open is the page's to ask for. */
function useOpens() {
  const { acts } = useTalk();
  const { open } = useSheet();
  return useCallback((what: Opens) => {
    const Its = SHEETS[what];
    if (Its) open(<Its />);
    else acts.ask(what as Parameters<typeof acts.ask>[0]);
  }, [acts, open]);
}

function Box({ input, live }: { input: RefObject<TextInputInstance | null>; live: boolean }) {
  const { chat } = useHere();
  const { place } = chat;
  const { acts: does, box, waits } = useMine();
  const { askSaved } = useLists().acts;
  const say = useToast();
  const { open } = useSheet();
  const setup = useTalks((now) => now.setup);
  const facts = useFacts((now) => now);
  const folder = useDesk((desk) => (desk.chats[chatKey(place.machine, place.chain)] ? does.about(place).folder : ""));
  const run = useStore(chat.now, ({ turns }) => (setup.family?.codingAgent ? String(turns.findLast(({ runId }) => runId)?.runId ?? "") : ""));
  const stopping = useStore(box.stops, () => box.stopping(place));
  const acts = useMemo(() => {
    const told = (done: void | Promise<void>) => void Promise.resolve(done).catch((why: Error) => say(why.message));
    return {
      send({ text, ...beside }: Written, row?: Row) {
        box.write(place, "");
        box.attach(place, []);
        // The question that stands over the box is one they saw: these words are its answer, where no turn takes them.
        told(box.post(place, text, row, { ...beside, answers: ownAsk(waits(place).get()) }));
      },
      ask(asked: Asked, { files = [] }: Written) {
        box.write(place, "");
        box.attach(place, []);
        void askSaved(place, asked, files);
      },
      stop: (force = false) => told(box.stop(place, force)),
    };
  }, [askSaved, box, place, say, waits]);
  return (
    <Writing
      at={place}
      on={{ ...place, folder, run }}
      over={<><AskDock /><Waiting live={live} /><Seen /></>}
      input={input}
      facts={facts}
      live={live}
      stopping={stopping}
      hint={stopping ? "Stopping…" : live ? "Write to it while it works" : "Ask for follow-up changes"}
      onSend={acts.send}
      onAsk={acts.ask}
      onWays={(said) => open(<SendSheet at={place} onSend={(row) => acts.send(said(), row)} onStop={acts.stop} />)}
      onStop={acts.stop}
      onOpen={useOpens()}
    />
  );
}

function Under({ live }: { live: boolean }) {
  const facts = useFacts((now) => now);
  return <Strip facts={facts} live={live} onOpen={useOpens()} />;
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  none: { flex: 1, alignItems: "center", justifyContent: "center" },
  looks: { position: "absolute", left: 0, right: 0, bottom: 0 },
  back: { position: "absolute", left: 0, right: 0, top: -22, bottom: 0 },
  later: { alignItems: "center", justifyContent: "center" },
});
