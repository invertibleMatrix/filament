// The box as it is written in: the draft of a place with what goes with it, the list that opens on a word of it, and what
// the phone adds. A chat's page sends with it, and so does a new chat's.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Keyboard, StyleSheet, useWindowDimensions, View, type TextInputInstance } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { pdfRefused } from "../../../src/ui/harness/lib/attached.js";
import { planWordsOf } from "../../../src/ui/harness/lib/plan-ask.js";
import { usesIn } from "../../../src/ui/harness/lib/tag-words.js";
import type { Place } from "../acts/changes";
import { useTalks } from "../chat/talk";
import { Words } from "../look/Words";
import { useMine } from "../machines/mine";
import { useSheet } from "../parts/Sheet";
import { useToast } from "../parts/Toast";
import { TOP_ROOM } from "../parts/Top";
import { useStore } from "../store/store";
import { AddSheet, type Gives } from "./AddSheet";
import { askedOf, askedSays, type Asked } from "./agents";
import { overMuch, take, type Found } from "./attach";
import { Attached } from "./Attached";
import { Composer } from "./Composer";
import { createLists, type About, type Row as Entry } from "./lists";
import { ModelSheet } from "./ModelSheet";
import { notHere } from "./not-here";
import type { Beside, Stopping } from "./outbox";
import { picks as phone } from "./picks";
import { useSpeech } from "./speech";
import { TypedList } from "./TypedList";
import { cursorAfter, meant, put, shown, sign, tokenAt, type Sign, type Tags, type Written } from "./typed";
import type { Facts, Opens } from "./types";

/** What is sent: its words, and what goes with them. */
export type Said = { text: string } & Beside;
const PLAN = "/plan ";
/** What the keyboard, the box and the page's own bar leave for a list. */
const LIST_LEAST = 150;
const BOX_ROOM = 190;

/**
 * @param at whose draft it is @param on the chat's machine, its folder, and its agent's newest run there
 * @param over what stands over the box while no list does @param onSend takes it, and the box is empty from then on
 */
export function Writing({ at, on, over, input, facts, live, stopping, hint, fresh, busy, onSend, onAsk, onWays, onStop, onOpen }: {
  at: Place; on: { machine: string; chain: string; folder: string; run: string }; over?: ReactNode; input: RefObject<TextInputInstance | null>;
  facts: Facts; live?: boolean; stopping?: Stopping; hint: string; fresh?: boolean; busy?: boolean;
  onSend: (what: Said) => void; /** It is for saved agents, and not for the chat's. */ onAsk: (what: Asked, said: Said) => void; onWays?: (send: () => Said) => void; onStop: (force: boolean) => void; onOpen: (what: Opens) => void;
}) {
  const { box, pieces, send } = useMine();
  const say = useToast();
  const { open } = useSheet();
  const setup = useTalks((now) => now.setup);
  const picks = useTalks((now) => now.picks);
  const book = useTalks((now) => now.book);
  const [tags] = useState<Tags>(() => new Map());
  const draft = useStore(box.words, () => box.draft(at));
  const files = useStore(box.words, () => box.files(at));
  const reads = useStore(box.reads, () => box.reading(at));
  const text = shown(draft, tags);
  const cards = useMemo(() => (book.cards ?? []).filter(({ meta }) => !meta).map(({ raw }) => raw), [book]);

  const about: About = {
    chain: on.chain, folder: on.folder, run: on.run, cards, finds: (words) => !!picks?.find(words).length,
    memory: setup.settings?.effective?.memory?.enabled !== false && setup.settings?.effective?.memory?.tools !== false,
  };
  const last = useRef({ about, text, at: text.length, goes: false });
  useLayoutEffect(() => { Object.assign(last.current, { about, text }); });
  const lists = useMemo(() => createLists({ ask: async (path) => (await send(on.machine, path, { again: {} })).said, about: () => last.current.about }), [on.chain, on.machine, send]);
  const list = useStore(lists.now, ({ open }) => open);

  const look = () => lists.look(tokenAt(last.current.text, last.current.at));
  const looks = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The words and the cursor are told one after the other, in either order: it looks once both are. */
  const looksSoon = () => {
    clearTimeout(looks.current);
    looks.current = setTimeout(look);
  };
  useEffect(() => () => { clearTimeout(looks.current); lists.look(null); }, [lists]);
  const writes = (now: string, cursor: number) => {
    Object.assign(last.current, { text: now, at: cursor });
    box.write(at, meant(now, tags));
    looksSoon();
  };
  /** Puts words in the box by itself, with the cursor after them. */
  const puts = (next: Written) => {
    last.current.goes = true;
    writes(next.text, next.at);
    input.current?.focus();
  };
  useLayoutEffect(() => {
    if (!last.current.goes) return;
    last.current.goes = false;
    input.current?.setSelection(last.current.at, last.current.at);
  }, [draft, input]);

  const model = (words: string) => open(<ModelSheet words={words} />);
  const pick = (row: Entry) => {
    const now = { text: last.current.text, at: last.current.at };
    if (row.again) lists.anew();
    puts(put(now, { insert: shown(row.insert, tags), prefixLine: row.prefixLine }));
    if (row.picker !== undefined) model(row.picker);
  };

  const adds = (found: Promise<readonly Found[]>) => box.read(at, async () => {
    try {
      const picked = await found;
      const had = box.files(at).length;
      const { all, why } = await take(picked, box.files(at), pieces);
      // Another may have been added, or taken out, while these were read.
      box.attach(at, [...box.files(at), ...all.slice(had)]);
      if (why.length) say(why.join(". "));
    } catch (why) {
      say((why as Error).message);
    }
  });
  /** The box as it was when the person began to speak, and as it is with what they said. */
  const said = useRef({ before: "", after: "", now: "" });
  const speech = useSpeech({
    onWords(words) {
      const { before, after, now } = said.current;
      // Something else was written meanwhile, and stands.
      if (last.current.text !== now) return speech.drop();
      const text = before + (before && !/\s$/.test(before) ? " " : "") + words;
      last.current.goes = true;
      said.current.now = text + (after && !/^\s/.test(after) ? " " : "") + after;
      writes(said.current.now, text.length);
    },
    onWhy: say,
  });
  const give = (what: Gives) => {
    if (what !== "speak") return void adds(what === "photos" ? phone.photos(Math.max(1, 10 - files.length)) : phone[what]());
    const { text, at } = last.current;
    said.current = { before: text.slice(0, at), after: text.slice(at), now: text };
    void speech.start().catch(() => say("This phone writes down no speech now"));
  };
  const plans = planWordsOf(draft) != null;
  const whole = (): Said => {
    const words = box.draft(at).trim();
    const use = usesIn(words, cards).map(({ tag }) => tag);
    return { text: words, ...(files.length ? { files } : {}), ...(use.length ? { use } : {}) };
  };
  const asks = askedOf(draft.trim(), cards);
  /** It is done with what is in the box, which goes by `goes`, or to those it asks; where it does not go, that is said. */
  const settles = (goes: () => void) => {
    lists.look(null);
    speech.drop();
    const pdf = asks && files.find(({ kind }) => kind === "pdf");
    const why = notHere(draft) || (asks && !asks.question ? `Ask ${asks.names} something` : pdf ? pdfRefused(pdf.name) : "") || overMuch(box.files(at));
    if (why) return say(why);
    if (asks) onAsk(asks, whole());
    else goes();
  };
  const opens = (what: Opens) => {
    if (busy) return;
    if (what !== "add") return onOpen(what);
    Keyboard.dismiss();
    open(<Adds at={at} onGive={give} onSign={(what: Sign) => puts(sign(last.current, what))} onPlan={(on) => {
      const { text } = last.current;
      const next = on ? PLAN + text : text.replace(/^\s*\/plan\s*/i, "");
      writes(next, next.length);
      lists.look(null);
    }} />);
  };
  return (
    <>
      <View style={list ? { display: "none" } : null}>{over}</View>
      {list ? <Room>{(high) => <TypedList list={list} high={high} onPick={pick} onClose={lists.close} />}</Room> : null}
      <Composer
        setup={setup} facts={facts} live={live} stopping={stopping} hint={hint} fresh={fresh} box={input} busy={busy}
        draft={text} ready={(!!text.trim() && (!plans || !!planWordsOf(draft)?.trim())) || files.length > 0} reads={reads}
        over={
          <>
            {asks ? <Words accessibilityLiveRegion="polite" size={13} line={18} tone="l2" style={styles.asks}>{askedSays(asks)}</Words> : null}
            <Attached files={files} reads={reads} onOut={busy ? undefined : (id) => box.attach(at, box.files(at).filter((one) => one.id !== id))} />
          </>
        }
        hears={speech.hears} onHeard={speech.stop}
        onDraft={(now) => {
          speech.drop();
          writes(now, cursorAfter(last.current.text, now));
        }}
        onCursor={(cursor) => { last.current.at = cursor; looksSoon(); }}
        onBlur={() => lists.look(null)}
        onSend={() => settles(() => onSend(whole()))}
        onWays={onWays && (() => settles(() => onWays(whole)))}
        onStop={onStop} onOpen={opens}
      />
    </>
  );
}

function Adds({ at, ...rest }: { at: Place } & Omit<Parameters<typeof AddSheet>[0], "plan">) {
  const { box } = useMine();
  return <AddSheet plan={useStore(box.words, () => planWordsOf(box.draft(at)) != null)} {...rest} />;
}

/** How high a list may be, over the keyboard or the page's foot. */
function Room({ children }: { children: (high: number) => ReactNode }) {
  const { height } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const keyboard = useKeyboardState((now) => (now.isVisible ? now.height : 0));
  return children(Math.max(LIST_LEAST, Math.min(340, height - top - TOP_ROOM - Math.max(keyboard, bottom) - BOX_ROOM)));
}

const styles = StyleSheet.create({ asks: { marginBottom: 8, marginLeft: 1 } });
