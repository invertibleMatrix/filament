// What the open chat holds of its model's window, where it counts as full, and how room is made in it. A step of it opens
// in its place, with the way back.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { foldOfferWords, isClientView } from "../../../src/ui/harness/lib/room-ways.js";
import { lineFromWords, windowTokensOf } from "../../../src/ui/harness/lib/context-figures.js";
import type { Ask, AskKept } from "../../../src/ui/harness/lib/room-ask.js";
import { tok } from "../../../src/ui/lib/figures.js";
import { PickOne } from "../composer/PickModel";
import { useColors } from "../look/Look";
import { Ring } from "../look/Ring";
import { digits, Words } from "../look/Words";
import { Button } from "../parts/Button";
import { pickTap } from "../parts/feel";
import { Item, Label, Line, Note, Well, Wrong } from "../parts/Group";
import { Bar, Legend } from "../parts/Shares";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import type { Behind } from "./behind";
import { contextOf, type Context } from "./context";
import { useAskedOf } from "./here";
import type { OpenChat } from "./open";
import { RoomWays, roomOf, sideFor, useRoomCard } from "./Room";
import { useStands, useTalk, useTalks } from "./talk";
import { useStore } from "../store/store";

/** How long what fills an agent's window is let stand while its count moves. */
const INSIDE_MS = 5000;
type Step = "line" | "way" | "window" | "compact" | { side: string } | null;

export function ContextSheet() {
  const { chat } = useTalk();
  return chat ? <Its chat={chat} /> : null;
}

function Its({ chat }: { chat: OpenChat }) {
  const [step, go] = useState<Step>(null);
  const { setup, book } = useTalks((now) => now);
  const now = useStands((state) => state);
  const windows = useStore(chat.now, ({ rest }) => rest.windows);
  const { newest, agent, face: { tokens: held } } = now;
  const { said: inside, again } = useAskedOf(chat.behind, agent ? chat.behind.window() : null);
  const read = useRef({ held, at: Date.now() });
  useEffect(() => {
    if (!agent || held === read.current.held) return;
    const due = setTimeout(() => {
      read.current = { held, at: Date.now() };
      again();
    }, Math.max(0, read.current.at + INSIDE_MS - Date.now()));
    return () => clearTimeout(due);
  }, [agent, held]);
  const { said: record } = useAskedOf(chat.behind, !agent && newest ? chat.behind.record(newest) : null);
  const context = contextOf(now, { setup, book, windows, inside, record, asks: now.runs.turn?.phase === "asks" });
  /** How room is to be made, while the person chooses. */
  const chosen = useRef<AskKept>({});
  const back = <Button icon="chevronLeft" small label="Back to the context" onPress={() => go(null)} />;
  if (step === "line" && context.line) return <Sheet title="Your line" sub="Where the chat counts as full" lead={back}><LineStep context={context} done={() => go(null)} /></Sheet>;
  if (step === "way" && context.way) return <Sheet title="Makes room by" sub="How the earlier turns give way" lead={back}><WayStep context={context} done={() => go(null)} /></Sheet>;
  if (step === "window" && context.window) return <Sheet title={`${context.windowOf.name}’s window`} lead={back}><WindowStep context={context} done={() => go(null)} /></Sheet>;
  if (step === "compact") return <Sheet title="Compact now" lead={back}><CompactStep chat={chat} kept={chosen.current} onSide={(side) => go({ side })} /></Sheet>;
  if (step && typeof step === "object") return (
    <Sheet tall title="Side model" sub={sideFor("compaction")} lead={<Button icon="chevronLeft" small label="Back to Compact now" onPress={() => go("compact")} />}>
      <PickOne book={book} model={step.side} onPick={(model) => { chosen.current.model = model; }} onDone={() => go("compact")} />
    </Sheet>
  );
  return (
    <Sheet title="Context" sub={context.title}>
      <SheetScroll key="whole">
        <Held context={context} />
        <Sets context={context} go={go} />
        {context.cut ? (
          <>
            <Label end={context.cut.when}>Last compaction</Label>
            <Well><Item title={context.cut.figures} sub={context.cut.words} /></Well>
          </>
        ) : null}
        {context.does && setup.settings && !isClientView(now.view) ? <Offer behind={chat.behind} context={context} who={now.who} /> : null}
        <Does context={context} go={go} />
      </SheetScroll>
    </Sheet>
  );
}

/** The figure, what it is made of, and what comes next of it. */
function Held({ context: { figure, of, fill, tone, line, parts, left, says, notes } }: { context: Context }) {
  const c = useColors();
  // The line is another reader's while the next message moves the chat: it has no place on this one's window.
  const far = line && !line.on ? line.far : null;
  const counted = parts.length > 0;
  return (
    <>
      <View style={styles.head} accessible accessibilityLabel={[figure, of].filter(Boolean).join(", ")}>
        <Ring used={(fill ?? 0) * 100} size={58} width={3} tone={tone} line={far} />
        <View style={styles.fill}>
          <Words size={/^[≈<]?[\d.]+[%KM]?$/.test(figure) ? 30 : 20} weight={600} style={digits}>{figure}</Words>
          {of ? <Words size={14} tone="l2" style={digits}>{of}</Words> : null}
        </View>
      </View>
      {fill === null ? null : <Bar mark={far} parts={counted ? parts : [{ label: "held", far: fill, tone: "", color: tone === "error" ? c.red : tone === "warn" ? c.fill : c.blue }]} />}
      {counted ? <Legend unit="tokens" parts={left ? [...parts, { label: "Room to your line", ...left, tone: "" }] : parts} /> : null}
      {says ? <Words size={14} line={20} tone={tone === "error" ? "err" : tone === "warn" ? "needs" : "l1"} style={styles.says}>{says}</Words> : null}
      {notes.map(({ words, tone }) => <Words key={words} size={13} line={19} tone={tone ?? "l2"} style={styles.note}>{words}</Words>)}
    </>
  );
}

/** What of it the person sets: for this chat, and the window for every chat on its model. */
function Sets({ context: { line, way, askFirst, window, windowOf }, go }: { context: Context; go: (step: Step) => void }) {
  const { acts } = useTalk();
  const rows: ReactNode[] = [
    line ? <Item key="line" title={line.on ? `Your line on ${line.on}` : "Your line"} value={line.words} goes onPress={() => go("line")} /> : null,
    way ? <Item key="way" title="Makes room by" value={way.name} goes onPress={() => go("way")} /> : null,
    askFirst === null ? null : (
      <Item key="ask" title="Ask before making room" sub={askFirst ? "A message past the line waits, and a card asks how" : "Room is made by itself, then the message goes"} on={askFirst}
        onPress={() => { pickTap(); acts.set({ patch: { context: { compaction: { mode: askFirst ? "auto" : "ask" } } } }); }} />
    ),
    window ? <Item key="window" title="The model’s window" sub={`For every chat on ${windowOf.name}`} value={windowOf.words} goes onPress={() => go("window")} /> : null,
  ].filter(Boolean);
  return rows.length ? <View style={styles.apart}><Well>{rows}</Well></View> : null;
}

/** The instant fold, by what it would leave now. */
function Offer({ behind, context: { agent, running }, who }: { behind: Behind; context: Context; who: string }) {
  const { acts } = useTalk();
  const { close } = useSheet();
  const { said } = useAskedOf(behind, behind.room());
  const plan = said?.preview?.compaction?.native ? said.preview.compaction : null;
  const fold = plan?.methods?.fold;
  const offer = foldOfferWords(fold, plan?.instantTokens);
  if (!offer) return null;
  const can = fold?.possible && (fold.instant || Number(plan.instantTokens) > 0);
  return (
    <View style={styles.offer}>
      <Words size={13.5} line={19} tone="l2" style={styles.fill}>{agent ? `${offer} — ${who} starts a fresh session from it` : offer}</Words>
      {can ? <Button small disabled={running} onPress={() => { close(); acts.compact({ method: "fold" }); }}>Fold now</Button> : null}
    </View>
  );
}

function Does({ context: { does, running, agent }, go }: { context: Context; go: (step: Step) => void }) {
  const { acts } = useTalk();
  const { close } = useSheet();
  if (!does) return null;
  const leave = (act: () => void) => () => { close(); act(); };
  const stop = <Button key="stop" grow main={does.stop === "instead"} icon="square" onPress={leave(acts.stopAndCompact)}>Stop and compact</Button>;
  return (
    <>
      <View style={styles.does}>
        {does.stop === "instead" ? stop : <Button grow main={!running} disabled={!!does.compact} onPress={() => go("compact")}>Compact now…</Button>}
        {does.stop === "beside" ? stop : null}
        {agent && !does.stop ? <Button disabled={!does.reset} icon="rotateCcw" onPress={leave(acts.afresh)}>Reset</Button> : null}
      </View>
      {does.compact ? <Note>{does.compact}</Note> : null}
    </>
  );
}

function LineStep({ context: { line, stops }, done }: { context: Context; done: () => void }) {
  const { acts } = useTalk();
  const [typed, setTyped] = useState("");
  const [wrong, setWrong] = useState("");
  const { window, percent } = line!;
  const set = (thresholdPercent: number) => {
    pickTap();
    acts.set({ patch: { context: { compaction: { thresholdPercent } } } });
    done();
  };
  const save = () => {
    const to = lineFromWords(typed, window);
    if (to === null) setWrong(window ? "A line is a percent of the window (15–95%) or tokens: 40%, 400k" : "A line is a percent of the window: 15–95%");
    else set(to);
  };
  return (
    <SheetScroll key="line">
      <Well>{stops.map((stop) => <Item key={stop} title={`${stop}%`} value={window ? tok(Math.floor((window * stop) / 100)) : undefined} picked={stop === percent} onPress={() => set(stop)} />)}</Well>
      <Label>Your own</Label>
      <Well><Line label="A percent of the window, or tokens" placeholder={`${percent}%`} value={typed} onChange={(words) => { setTyped(words); setWrong(""); }} onDone={save} plain /></Well>
      {wrong ? <Wrong words={wrong} /> : null}
      <View style={styles.does}><Button grow main disabled={!typed.trim()} onPress={save}>Set the line</Button></View>
    </SheetScroll>
  );
}

function WayStep({ context: { way }, done }: { context: Context; done: () => void }) {
  const { acts } = useTalk();
  return (
    <SheetScroll key="way">
      <Well>
        {way!.ways.map(({ id, label, desc, patch }) => (
          <Item key={id} title={label} sub={desc} picked={id === way!.id} onPress={() => { pickTap(); if (id !== way!.id) acts.set({ patch: { context: { compaction: patch } } }); done(); }} />
        ))}
      </Well>
    </SheetScroll>
  );
}

function WindowStep({ context: { window }, done }: { context: Context; done: () => void }) {
  const { acts } = useTalk();
  const [typed, setTyped] = useState("");
  const [wrong, setWrong] = useState("");
  const { state, words } = window!;
  const save = () => {
    const tokens = windowTokensOf(typed);
    if (tokens === null) return setWrong("A window is a number of tokens: 200k, 1m, 128000");
    acts.window(tokens);
    done();
  };
  return (
    <SheetScroll key="window">
      <Note>{words}</Note>
      <View style={styles.apart}><Well><Line label="Its window, in tokens" placeholder="200k" value={typed} onChange={(words) => { setTyped(words); setWrong(""); }} onDone={save} plain /></Well></View>
      {wrong ? <Wrong words={wrong} /> : null}
      <View style={styles.does}>
        {state === "yours" ? <Button onPress={() => { acts.window(null); done(); }}>Take back</Button> : null}
        <Button grow main disabled={!typed.trim()} onPress={save}>{state === "unknown" ? "Save" : "Change"}</Button>
      </View>
    </SheetScroll>
  );
}

const CAN = { options: true };
/** The card that asks how, brought up by the person: nothing is made before the press at its end. */
function CompactStep({ chat, kept, onSide }: { chat: OpenChat; kept: AskKept; onSide: (writer: string) => void }) {
  const { acts } = useTalk();
  const { close } = useSheet();
  const now = useStands((state) => state);
  const [ask] = useState<Ask>(() => {
    const { face, live, agent } = now;
    return { kind: "summoned", sends: false, ...(live.streaming && !agent ? { midTurn: true } : {}), tokens: face.known || face.tokens > 0 ? face.tokens : null, estimated: face.estimated || !face.known, window: face.window, usable: face.line?.tokens ?? null };
  });
  const room = useRoomCard({ words: "", ask, can: CAN, kept, behind: chat.behind, who: now.who });
  const act = () => {
    close();
    (ask.midTurn ? acts.compactAtStep : acts.compact)(roomOf(room.card));
  };
  return (
    <SheetScroll key="compact">
      <Words size={14.5} line={20}>{room.face.sentence}</Words>
      <RoomWays {...room} onSide={onSide} />
      <View style={styles.does}><Button grow main disabled={room.face.act.off || (room.card.listed && !room.said)} onPress={act}>{room.face.act.label}</Button></View>
    </SheetScroll>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  head: { flexDirection: "row", alignItems: "center", gap: 16, paddingHorizontal: 6, paddingBottom: 14 },
  says: { marginTop: 12, paddingHorizontal: 6 },
  note: { marginTop: 8, paddingHorizontal: 6 },
  apart: { marginTop: 14 },
  offer: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 14, paddingLeft: 6 },
  does: { flexDirection: "row", gap: 8, marginTop: 14 },
});
