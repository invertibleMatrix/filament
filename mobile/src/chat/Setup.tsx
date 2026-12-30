// What the open chat's next message runs on, as its machine says it.
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { prettyModel } from "../../../src/ui/harness/lib/families.js";
import { useDesk, useLists, useView } from "../chats/desk";
import type { Chat } from "../chats/types";
import { MODES, type Mode, type Setup } from "../composer/types";
import { useMine } from "../machines/mine";
import { useToast } from "../parts/Toast";
import { createStore, type Store } from "../store/store";
import { TalkProvider, type Talk, type TalkActs } from "./talk";

const on = ({ on: ran }: Pick<Chat, "on">): Pick<Setup, "on" | "model" | "name" | "short"> => {
  const name = prettyModel(ran.model) || "Its model";
  return { on: ran, model: ran.model ?? "", name, short: name.replace(/^Claude /, "") };
};
const first = (chat?: Chat): Talk => ({ setup: { ...on(chat ?? { on: { model: "" } }), levels: [], level: "" }, facts: {}, sources: [] });
/** What each button the composer has opens once it can. */
const LATER: Record<string, string> = {
  add: "Files, pictures and commands come", mode: "What the agent may do is changed on the computer until then: this comes", model: "Another model comes", effort: "The effort comes",
  context: "What the chat holds comes", status: "What runs comes", changes: "What it changed comes", "so-far": "What it spent comes", place: "Where it works comes",
};

export function ChatSetup({ children }: { children: ReactNode }) {
  const say = useToast();
  const { send } = useMine();
  const { desk } = useLists();
  const key = useView((view) => view.chat);
  const chat = useDesk((now) => now.chats[key]);
  const held = useRef(new Map<string, Store<Talk>>());
  const talk = useMemo(() => {
    const one = held.current.get(key) ?? createStore(first(desk.get().chats[key]));
    held.current.set(key, one);
    return one;
  }, [desk, key]);
  useEffect(() => { if (chat) talk.set(({ setup }) => ({ setup: { ...setup, ...on(chat) } })); }, [chat, talk]);
  const [machine, chain, at] = [chat?.machine, chat?.chain, chat?.at];
  useEffect(() => {
    if (!machine || !chain) return;
    void send(machine, `/sessions/${encodeURIComponent(chain)}/settings`).then(({ said }) => {
      const mode = MODES.find(({ id }) => id === said?.effective?.loop?.permissions)?.id as Mode | undefined;
      talk.set(({ setup }) => ({ setup: { ...setup, mode } }));
    }, () => {});
  }, [send, machine, chain, at, talk]);
  const acts = useMemo<TalkActs>(() => ({ tune() {}, pick() {}, ask: (what) => say(`${LATER[what] ?? "This comes"} with a later part`) }), [say]);
  return <TalkProvider talk={talk} acts={acts}>{children}</TalkProvider>;
}
