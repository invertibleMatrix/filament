// The open chat of the samples. Each keeps its words and its settings while the app runs; nothing is sent anywhere.
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { TalkProvider, type Talk, type TalkActs } from "../chat/talk";
import { useLists, useView } from "../chats/desk";
import { useToast } from "../parts/Toast";
import { createStore, type Store } from "../store/store";
import { sampleTalk, setupOn } from "./talk";

const NONE = createStore<Talk>({ said: [], draft: "", sources: [], setup: { on: null, model: "", name: "", short: "", levels: [], level: "", mode: "ask" }, facts: { running: 0, live: false, used: 0 } });
const ANSWERS_AFTER = 1900;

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
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const all = timers.current;
    return () => all.forEach(clearTimeout);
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
        timers.current.add(setTimeout(() => {
          talk.set(({ said }) => ({ said: [...said, { id: `s${said.length}`, words: "These are sample chats, so nothing ran." }] }));
          live(false);
        }, ANSWERS_AFTER));
      },
      stop: () => {
        live(false);
        say("Stopped. What finished stays");
      },
      ask: (what) => say(`“${what}” comes with a later part`),
    };
  }, [say, talk]);
  return <TalkProvider talk={talk} acts={acts}>{children}</TalkProvider>;
}
