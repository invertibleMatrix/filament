// What the person chose so far on what waits, by its machine and the row that says it: the Inbox, the chat and the sheet
// show the same one, and a card that was away meanwhile comes back with it.
import type { WorkerWay } from "../../../src/ui/harness/lib/worker-ways.js";
import type { Feed } from "../store/feeds";
import { createStore, useStore, type Reads } from "../store/store";
import type { Pick as Picked, Questions } from "./ask";
import type { Offer } from "./offer";
import { rowOf, type Waits } from "./waiting";

export type Draft = { at: number; picks: Readonly<Record<string, Picked>> };
/** How a held sub-agent is to start. `remember`: the next ones of its account too. */
export type Start = { way: WorkerWay; model: string; remember: boolean };
const drafts = createStore<{ by: Readonly<Record<string, Draft | Start>> }>({ by: {} });
const NONE: Draft = { at: 0, picks: {} };

const nameOf = (one: Waits) => `${one.machine}/${rowOf(one)}`;
const useKept = (one: Waits) => useStore(drafts, ({ by }) => by[nameOf(one)]);
const put = (one: Waits, next: Draft | Start) => drafts.set(({ by }) => ({ by: { ...by, [nameOf(one)]: next } }));
export const useDraft = (ask: Questions) => (useKept(ask) as Draft | undefined) ?? NONE;
export const putDraft = (ask: Questions, next: Draft) => put(ask, next);
/** Undefined until the person chose something of it. */
export const useStart = (offer: Offer) => useKept(offer) as Start | undefined;
export const putStart = (offer: Offer, next: Start) => put(offer, next);

/** Each goes with what asked it, wherever that was answered: some hold words that were hidden as they were typed. */
export const tidyDrafts = (feeds: Reads<{ by: Readonly<Record<string, Pick<Feed, "rows">>> }>) =>
  feeds.subscribe(() => {
    const all = Object.entries(drafts.get().by);
    const waits = (name: string) => {
      const cut = name.indexOf("/");
      return !!feeds.get().by[name.slice(0, cut)]?.rows[name.slice(cut + 1)];
    };
    if (all.some(([name]) => !waits(name))) drafts.set({ by: Object.fromEntries(all.filter(([name]) => waits(name))) });
  });
