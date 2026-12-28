// The open chat of the samples. Each keeps its words and its settings while the app runs; nothing is sent anywhere.
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { Linking } from "react-native";
import { TalkProvider, type Talk, type TalkActs } from "../chat/talk";
import { useLists, useView } from "../chats/desk";
import { useToast } from "../parts/Toast";
import { createStore, type Store } from "../store/store";
import { liveAnswer } from "../words/live";
import { LONG_ANSWER } from "./answer";
import { sampleTalk, setupOn } from "./talk";

const NONE = createStore<Talk>({ said: [], draft: "", sources: [], setup: { on: null, model: "", name: "", short: "", levels: [], level: "", mode: "ask" }, facts: { running: 0, live: false, used: 0 } });
const ANSWERS_AFTER = 1900;
/** An answer comes as it does on the computer: what was written in the last tenth of a second, at once. */
const EVERY = 100;
const AT_ONCE = 42;

export function SampleTalk({ children }: { children: ReactNode }) {
  const say = useToast();
  const { desk } = useLists();
  const chat = useView((view) => view.chat);
  const opened = useRef(new Map<string, Store<Talk>>());
  const talk = useMemo(() => {
    const row = desk.get().chats[chat];
    if (!row) return NONE;
    const kept = opened.current.get(chat) ?? createStore(sampleTalk(row));
    opened.current.set(chat, kept);
    return kept;
  }, [chat, desk]);
  /** What ends the answers that are being written, by their chat. */
  const writing = useRef(new Map<Store<Talk>, () => void>());
  useEffect(() => {
    const all = writing.current;
    return () => all.forEach((stop) => stop());
  }, []);
  const acts = useMemo<TalkActs>(() => {
    const live = (on: boolean) => talk.set(({ facts }) => ({ facts: { ...facts, live: on, running: on ? Math.max(1, facts.running) : 0 } }));
    return {
      tune: (change) => talk.set(({ setup }) => ({ setup: { ...setup, ...change } })),
      pick: (choice) => talk.set(({ setup }) => ({ setup: setupOn(choice, setup) })),
      send: (words) => {
        const busy = talk.get().facts.live;
        talk.set(({ said }) => ({ draft: "", said: [...said, { id: `s${said.length}`, mine: true, words: words.trim(), note: busy ? "It reads this at its next step" : undefined }] }));
        if (busy) return;
        live(true);
        const answer = liveAnswer();
        let told = 0;
        const wait = setTimeout(() => {
          talk.set(({ said }) => ({ said: [...said, { id: `s${said.length}`, words: "", live: answer }] }));
          told = 1;
        }, ANSWERS_AFTER);
        const write = setInterval(() => {
          if (!told) return;
          answer.say(LONG_ANSWER.slice(0, AT_ONCE * told++));
          if (AT_ONCE * told >= LONG_ANSWER.length + AT_ONCE) end();
        }, EVERY);
        const end = () => {
          clearTimeout(wait);
          clearInterval(write);
          answer.end();
          talk.set(({ said }) => ({ said: said.map((s) => (s.live === answer ? { ...s, words: answer.stream.getText(), live: undefined } : s)) }));
          writing.current.delete(talk);
          live(false);
        };
        writing.current.set(talk, end);
      },
      stop: () => {
        const end = writing.current.get(talk);
        if (end) end();
        else live(false);
        say("Stopped. What finished stays");
      },
      open: (place) => ("web" in place ? void Linking.openURL(place.web) : say("Tagged chats open with a later part")),
      ask: (what) => say(`“${what}” comes with a later part`),
    };
  }, [say, talk]);
  return <TalkProvider talk={talk} acts={acts}>{children}</TalkProvider>;
}
