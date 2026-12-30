// What the open chat of the samples runs on. Each keeps what was picked for it while the app runs.
import { useMemo, useRef, type ReactNode } from "react";
import { TalkProvider, type Talk, type TalkActs } from "../chat/talk";
import { useLists, useView } from "../chats/desk";
import { useToast } from "../parts/Toast";
import { createStore, type Store } from "../store/store";
import { sampleTalk, setupOn } from "./talk";

const NONE = createStore<Talk>({ sources: [], setup: { on: null, model: "", name: "", short: "", levels: [], level: "" }, facts: {} });

export function SampleSetup({ children }: { children: ReactNode }) {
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
  const acts = useMemo<TalkActs>(() => ({
    tune: (change) => talk.set(({ setup }) => ({ setup: { ...setup, ...change } })),
    pick: (choice) => talk.set(({ setup }) => ({ setup: setupOn(choice, setup) })),
    ask: (what) => say(`“${what}” comes with a later part`),
  }), [say, talk]);
  return <TalkProvider talk={talk} acts={acts}>{children}</TalkProvider>;
}
