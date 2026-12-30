// What the person answered so far of the questions that wait, by the machine and the name of what asks them: the Inbox,
// the chat and the sheet show the same one.
import type { Feed } from "../store/feeds";
import { createStore, useStore, type Reads } from "../store/store";
import type { Pick as Picked, Questions } from "./ask";

export type Draft = { at: number; picks: Readonly<Record<string, Picked>> };
const drafts = createStore<{ by: Readonly<Record<string, Draft>> }>({ by: {} });
const NONE: Draft = { at: 0, picks: {} };

const nameOf = ({ machine, id }: Pick<Questions, "machine" | "id">) => `${machine}/${id}`;
export const useDraft = (ask: Questions) => useStore(drafts, ({ by }) => by[nameOf(ask)] ?? NONE);
export const putDraft = (ask: Questions, next: Draft) => drafts.set(({ by }) => ({ by: { ...by, [nameOf(ask)]: next } }));

/** Each goes with what asked it, wherever that was answered: some hold words that were hidden as they were typed. */
export const tidyDrafts = (feeds: Reads<{ by: Readonly<Record<string, Pick<Feed, "rows">>> }>) =>
  feeds.subscribe(() => {
    const all = Object.entries(drafts.get().by);
    const waits = (name: string) => {
      const cut = name.indexOf("/");
      return !!feeds.get().by[name.slice(0, cut)]?.rows[`ask:${name.slice(cut + 1)}`];
    };
    if (all.some(([name]) => !waits(name))) drafts.set({ by: Object.fromEntries(all.filter(([name]) => waits(name))) });
  });
