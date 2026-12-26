// The app with sample chats and no computer: what its motion and its look are judged by on a phone.
import { useEffect, useMemo, type ReactNode } from "react";
import { ListsProvider, type Acts } from "../chats/desk";
import type { Desk, View } from "../chats/types";
import { useToast } from "../parts/Toast";
import { createStore } from "../store/store";
import { live, sampleDesk, sampleView } from "./desk";

export function Sample({ children }: { children: ReactNode }) {
  const say = useToast();
  const desk = useMemo(() => createStore<Desk>(sampleDesk()), []);
  const view = useMemo(() => createStore<View>(sampleView()), []);
  useEffect(() => live(desk), [desk]);
  const acts = useMemo<Acts>(() => {
    /** Does it at once, and says so with an Undo that puts back what it changed. */
    const change = (words: string, next: (now: Desk) => Partial<Desk>) => {
      const { now, pinned, projects, chats } = desk.get();
      desk.set(next);
      say(words, () => desk.set({ now, pinned, projects, chats }));
    };
    const dropped = (from: Desk, gone: (chat: string) => boolean): Partial<Desk> => ({
      now: from.now.filter((row) => !gone(row.chat)).map((row) => ({ ...row, under: row.under.filter((x) => !gone(x)) })),
      pinned: from.pinned.filter((x) => !gone(x)),
      projects: from.projects.map((p) => ({ ...p, rows: p.rows.filter((x) => !gone(x)) })),
      chats: Object.fromEntries(Object.entries(from.chats).filter(([key]) => !gone(key)).map(([key, chat]) => [key, chat.threads?.some(gone) ? { ...chat, threads: chat.threads.filter((x) => !gone(x)) } : chat])),
    });
    return {
      pin: (chat, on) => desk.set(({ pinned }) => ({ pinned: on ? [chat, ...pinned] : pinned.filter((x) => x !== chat) })),
      archive: (chat) => change("Archived", (now) => dropped(now, (x) => x === chat)),
      unread: (chat) => desk.set(({ chats }) => ({ chats: { ...chats, [chat]: { ...chats[chat], badge: "unread" } } })),
      clearDone: () => change("Cleared", ({ now }) => ({ now: now.filter((row) => row.group !== "done") })),
      ask: (what) => say(`“${what}” comes with a later part`),
    };
  }, [desk, say]);
  return <ListsProvider desk={desk} view={view} acts={acts}>{children}</ListsProvider>;
}
