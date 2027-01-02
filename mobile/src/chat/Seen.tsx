// Over the box, for the whole chat: its browser while an agent works in it or a page stands open there, and what its
// agents made and what they looked at, each a button with how many, and the list it opens. What is taken off a list stays in the chat, and is put back from what was cleared. Which are there, in
// what order and words, is the desktop's (lib/seen-words.js, conversation/seen-line.js).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Image, StyleSheet, View } from "react-native";
import { browserLineOf, usingWords } from "../../../src/ui/harness/lib/browser-words.js";
import { markOf } from "../../../src/ui/harness/lib/artifacts.js";
import { chatTagWords, firstLine } from "../../../src/ui/harness/lib/labels.js";
import { clears, count, countOf, countWords, emptyWords, goneWords, madeKind, madeName, newestFirst, newsOf, putsBack, sees, standingOf, type LookedAt, type MadeArtifact, type MadePicture, type Mark, type Which } from "../../../src/ui/harness/lib/seen-words.js";
import { useAge, useDesk, useLists } from "../chats/desk";
import { Icon } from "../look/Icon";
import { useColors } from "../look/Look";
import { Arc, Tile } from "../look/Mark";
import type { IconName } from "../look/shapes";
import { digits, Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { Label, Note, Well } from "../parts/Group";
import { MenuItems, rectOf, useMenu } from "../parts/Menu";
import { Press } from "../parts/Press";
import { Sheet, SheetScroll, useSheet } from "../parts/Sheet";
import { useToast } from "../parts/Toast";
import { useStore } from "../store/store";
import { HereProvider, useAsked, useHere } from "./here";
import { Chevron } from "./parts";
import { Shots } from "./Shots";

type Thing = MadeArtifact | MadePicture;
const NONE = { made: [], looked: [] };
const useMadeLists = () => {
  const { chat } = useHere();
  return useStore(chat.beside.now, (now) => now.seen) ?? NONE;
};

/** The buttons. None is there for a chat that made nothing, looked at nothing and opened no page. */
export function Seen() {
  const c = useColors();
  const here = useHere();
  const { acts } = useLists();
  const running = useDesk((desk) => !!desk.chats[here.key]?.running);
  const use = useStore(here.chat.beside.now, (now) => now.browser);
  const line = browserLineOf(use, running, Date.now());
  const browses = !here.viewOnly && !!use?.available && (!!line || use.tabs > 0);
  const { open } = useSheet();
  const lists = useMadeLists();
  const made = standingOf(lists.made).standing.length;
  const looked = standingOf(lists.looked).standing;
  const news = newsOf(lists).length > 0;
  if (!lists.made.length && !lists.looked.length && !browses) return null;
  // A sheet stands outside the chat's page: it is given the chat.
  const show = (sheet: ReactNode) => () => open(<HereProvider value={here}>{sheet}</HereProvider>);
  return (
    <View style={styles.line}>
      {browses ? (
        <Chip label={line ? `Watch the browser live. ${usingWords(line)}` : "Browser"} onPress={() => acts.browser(here.chat.place)}>
          {line ? <Arc size={15} color={c.teal} /> : <Icon name="globe" size={15} color={c.teal} />}
          <Words size={13.5} weight={500} tone="l2">{line ? "Watch live" : "Browser"}</Words>
        </Chip>
      ) : null}
      {lists.made.length ? (
        <Chip label={`Made ${made}${news ? ", something new" : ""}`} onPress={show(<MadeSheet />)}>
          <Icon name="sparkles" size={15} color={c.purple} />
          <Words size={13.5} weight={500} tone="l2">Made</Words>
          <Words size={13.5} weight={600} style={digits}>{made}</Words>
          {news ? <View style={[styles.new, { backgroundColor: c.blue }]} /> : null}
        </Chip>
      ) : null}
      {lists.looked.length ? (
        <Chip label={`Looked at ${countWords("looked", looked)}`} onPress={show(<LookedSheet />)}>
          {looked.length ? <View style={styles.stack}>{newestFirst(looked).slice(0, 3).map(({ ref, name }) => <Thumb key={ref} of={ref} alt={name} />)}</View> : <Icon name="image" size={15} color={c.l2} />}
          <Words size={13.5} weight={500} tone="l2">Looked at</Words>
          <Words size={13.5} weight={600} style={digits}>{countOf("looked", looked)}</Words>
        </Chip>
      ) : null}
    </View>
  );
}

function Chip({ label, onPress, children }: { label: string; onPress: () => void; children: ReactNode }) {
  const c = useColors();
  return <Press sinks label={label} slop={4} onPress={onPress} style={[styles.chip, { backgroundColor: c.panel, borderColor: c.hair, boxShadow: c.lift }]}>{children}</Press>;
}
/** One picture as the button wears it; nothing where its machine has it no more. */
function Thumb({ of, alt }: { of: string; alt: string }) {
  const c = useColors();
  const { said } = useAsked(useHere().chat.behind.picture({ alt, ref: of }));
  if (said && !said.uri) return null;
  return <View style={[styles.thumb, { backgroundColor: c.ctl2, borderColor: c.panel }]}>{said ? <Image source={{ uri: said.uri }} accessibilityIgnoresInvertColors resizeMode="cover" style={StyleSheet.absoluteFill} /> : null}</View>;
}

/** What the person does with a list: what goes off it has its Undo, and what was refused says why. */
function useMarks() {
  const { chat } = useHere();
  const { acts } = useMine();
  const say = useToast();
  const mark = (one: Mark) => chat.beside.mark(one, (change) => acts.markSeen(chat.place, change));
  const told = (done: Promise<void>, then = () => {}) => void done.then(then, (why: Error) => say(why.message));
  const back = (keys: readonly string[]) => told(mark(putsBack(keys)));
  return {
    back,
    clear: (things: readonly (Thing | LookedAt)[], words: string) => told(mark(clears(things)), () => say(`Cleared ${words}`, () => back(things.map(({ key }) => key)))),
    /** Nobody pressed for it: refused, it is news again the next time. */
    see: (to: number) => void mark(sees(to)).catch(() => {}),
  };
}

/** A list with what was cleared off it under the rest, once that is asked for. */
function List<T extends Thing | LookedAt>({ which, all, children }: { which: Which; all: readonly T[]; children: (one: T) => ReactNode }) {
  const { viewOnly } = useHere();
  const { clear } = useMarks();
  const menu = useMenu();
  const more = useRef<View>(null);
  const [too, setToo] = useState(false);
  const { standing, cleared } = standingOf(all);
  const items = [
    ...(cleared.length ? [{ label: `${too ? "Hide" : "Show"} cleared (${cleared.length})`, icon: "eye" as const, onPress: () => setToo(!too) }] : []),
    ...(standing.length && !viewOnly ? [{ label: "Clear the list", icon: "x" as const, desc: "It all stays in the chat", onPress: () => clear(standing, countWords(which, standing)) }] : []),
  ];
  return (
    <Sheet
      title={which === "made" ? "Made" : "Looked at"} sub={standing.length ? countWords(which, standing) : undefined}
      end={items.length ? <Press ref={more} sinks label="More" onPress={() => menu.open({ at: rectOf(more.current), body: <MenuItems items={items} /> })} style={styles.more}><Icon name="ellipsis" size={20} /></Press> : undefined}
    >
      <SheetScroll>
        {standing.length ? <Well>{standing.map(children)}</Well> : <Note>{emptyWords(which)}</Note>}
        {too && cleared.length ? <><Label>Cleared</Label><Well>{cleared.map(children)}</Well></> : null}
      </SheetScroll>
    </Sheet>
  );
}

function MadeSheet() {
  const { chat, viewOnly } = useHere();
  const { acts } = useLists();
  const { made } = useMadeLists();
  const { see } = useMarks();
  const { close } = useSheet();
  /** What was new as it came to stand here keeps its dot while the list is open. */
  const [news, setNews] = useState<ReadonlySet<string>>(new Set());
  const seen = useRef(-1);
  useEffect(() => {
    const fresh = newsOf({ made: [...made], looked: [] });
    if (!fresh.length) return;
    setNews((was) => (fresh.every(({ key }) => was.has(key)) ? was : new Set([...was, ...fresh.map(({ key }) => key)])));
    const to = Math.max(...fresh.map(({ at }) => at));
    if (viewOnly || to <= seen.current) return;
    seen.current = to;
    see(to);
  }, [made, see, viewOnly]);
  const show = (x: Thing) => {
    close();
    if (x.kind === "artifact") acts.artifact(chat.place.machine, x.name, { place: chat.place, turn: x.turn, piece: x.visual ?? x.call ?? "" });
    else acts.drawing({ place: chat.place, turn: x.turn, piece: x.id }, x.title);
  };
  return (
    <List which="made" all={made}>
      {(x) => <MadeRow key={x.key} x={x} fresh={!x.closed && news.has(x.key)} onPress={() => show(x)} />}
    </List>
  );
}
function MadeRow({ x, fresh, onPress }: { x: Thing; fresh: boolean; onPress: () => void }) {
  const c = useColors();
  const age = useAge(x.at);
  const name = madeName(x);
  const sub = [madeKind(x), age].filter(Boolean).join(" · ");
  return (
    <View style={styles.row}>
      <Press label={[name, fresh ? "new" : "", sub].filter(Boolean).join(", ")} onPress={onPress} style={[styles.thing, x.closed ? styles.closed : null]}>
        <Tile icon={x.kind === "artifact" ? (markOf(x.icon) as IconName) : "palette"} tone={x.kind === "artifact" ? "blue" : "purple"} size={34} />
        <View style={styles.fill}>
          <View style={styles.named}>
            <Words weight={500} numberOfLines={2} style={styles.cuts}>{name}</Words>
            {fresh ? <View style={[styles.new, { backgroundColor: c.blue }]} /> : null}
          </View>
          <Words size={13} tone="l2" style={digits}>{sub}</Words>
        </View>
      </Press>
      <Off one={x} words={name} />
    </View>
  );
}
/** Takes it off the list, or puts it back. A phone that may only look does neither. */
function Off({ one, words }: { one: Thing | LookedAt; words: string }) {
  const c = useColors();
  const { viewOnly } = useHere();
  const { back, clear } = useMarks();
  if (viewOnly) return null;
  return one.closed
    ? <Press label={`Put ${words} back`} onPress={() => back([one.key])} style={styles.back}><Words size={14} weight={600} tone="blue">Put back</Words></Press>
    : <Press label={`Take ${words} off this list`} onPress={() => clear([one], words)} style={styles.off}><Icon name="x" size={17} color={c.l3} /></Press>;
}

function LookedSheet() {
  const { looked } = useMadeLists();
  /** The message whose pictures stand open: the newest's until one is chosen, "" for none. */
  const [chosen, choose] = useState<string | null>(null);
  const shown = chosen ?? standingOf(looked).standing[0]?.key;
  return (
    <List which="looked" all={looked}>
      {(g) => <Group key={g.key} g={g} open={g.key === shown} onPress={() => choose(g.key === shown ? "" : g.key)} />}
    </List>
  );
}
function Group({ g, open, onPress }: { g: LookedAt; open: boolean; onPress: () => void }) {
  const { chat } = useHere();
  const age = useAge(g.at);
  const turn = useStore(chat.now, (now) => now.turns.find(({ n }) => n === g.turn));
  const said = firstLine(chatTagWords(String(turn?.brief ? turn.brief.text ?? "" : turn?.userText ?? ""))) || "An earlier message";
  const pictures = count(g.pictures.length, "picture");
  const sub = [pictures, age].filter(Boolean).join(" · ");
  return (
    <View style={g.closed ? styles.closed : null}>
      <View style={styles.row}>
        <Press label={[said, sub].join(", ")} state={{ expanded: open }} onPress={onPress} style={styles.thing}>
          <Chevron open={open} />
          <View style={styles.fill}>
            <Words weight={500} numberOfLines={open ? 3 : 1}>{said}</Words>
            <Words size={13} tone="l2" style={digits}>{sub}</Words>
          </View>
        </Press>
        <Off one={g} words={pictures} />
      </View>
      {open ? (
        <View style={styles.pictures}>
          <Shots id={g.key} pictures={g.pictures.map(({ ref, name }) => ({ ref, alt: name }))} inset />
          {g.gone ? <Words size={12.5} tone="l3">{goneWords(g)}</Words> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", gap: 7, marginHorizontal: 10, marginBottom: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 34, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1 },
  new: { width: 7, height: 7, borderRadius: 4 },
  stack: { flexDirection: "row", paddingLeft: 7 },
  thumb: { width: 22, height: 22, marginLeft: -7, borderRadius: 7, borderWidth: 1.5, overflow: "hidden" },
  more: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center" },
  thing: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 9, paddingLeft: 13, paddingRight: 6 },
  closed: { opacity: 0.6 },
  fill: { flex: 1, minWidth: 0 },
  named: { flexDirection: "row", alignItems: "center", gap: 7 },
  cuts: { flexShrink: 1, minWidth: 0 },
  off: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  back: { minHeight: 44, paddingHorizontal: 13, borderRadius: 14, justifyContent: "center" },
  pictures: { gap: 7, paddingHorizontal: 13, paddingBottom: 12 },
});
