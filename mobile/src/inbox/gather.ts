// What the Inbox holds: a card for each thing that waits for the person, whichever machine it is on, and the chats that
// are done and not read. Which chats those are is Now's own word (chats/gather.ts); what an ask says and a chat's last
// words come with its machine's feed.
import { chatKey } from "../../../src/ui/rules/family.js";
import { askOf, type Ask } from "../asks/ask";
import type { Alone, Desk, View } from "../chats/types";
import type { Row } from "../store/disk";
import type { Feed } from "../store/feeds";
import { derive, steady, type Reads } from "../store/store";
import { plain } from "../words/plain";

/** Whose it is. `chat`: what it opens, by its key; `id`: its own, among all of them. */
type Of = Omit<Alone, "key" | "fact" | "failed"> & { id: string };
export type Card = Of &
  /** `folder`: where the chat works. */
  (| { kind: "ask"; ask: Ask; folder: string }
  /** `turn`: the one that failed, 0 for an agent's. */
  | { kind: "failed"; why: string; turn: number }
  /** What waits there and no card answers. */
  | { kind: "waits"; fact: string });
/** `turn`: the one that ended, 0 where it is not known yet. `words`: the first of what it said. `fact`: how it ended. */
export type Finished = Of & { turn: number; words: string; fact: string };
export type Inbox = {
  cards: readonly Card[];
  done: readonly Finished[];
  /** The chats that wait for you on every machine, and of the machines shown. */
  needs: number;
  waits: number;
  /** How many are at work, on how many machines. */
  works: number;
  on: number;
  /** The machines left out on which a chat waits, and how many chats do. */
  elsewhere: { chats: number; on: readonly string[] };
};

const isAsk = (row: Row) => row.id.startsWith("ask:");
const count = (all: readonly { chat: string }[]) => new Set(all.map((one) => one.chat)).size;
const newest = (a: Of, b: Of) => b.at - a.at;

export function createInbox({ feeds, desk, view }: { feeds: Reads<{ by: Readonly<Record<string, Feed>> }>; desk: Reads<Desk>; view: Reads<View> }) {
  /** A feed's rows are looked through once for its asks, however often another machine's move. */
  const found = new WeakMap<Feed["rows"], Row[]>();
  const asksOf = (rows: Feed["rows"]) => {
    if (!found.has(rows)) found.set(rows, Object.values(rows).filter(isAsk));
    return found.get(rows)!;
  };
  /**
   * Whose asks were told, and when each came to ask. Answered, an ask goes from its feed before Now says that the chat
   * goes on: what Now still says of that time was told already.
   */
  const told = new Map<string, number>();
  return derive<Inbox>([feeds, desk, view], (was) => {
    const { machines, chats, apart } = desk.get();
    const { by } = feeds.get();
    const all = (machines ?? []).map(({ id }) => id);
    const { machine } = view.get();
    const shown = (at: { machine: string }) => !all.includes(machine) || at.machine === machine;
    const rowsOf = (id: string) => by[id]?.rows ?? {};
    const of = ({ key, fact: _fact, failed: _failed, ...one }: Alone): Of => ({ ...one, id: key });
    const said = new Map(apart.needs.map((one) => [`${one.chat}/${one.agent ?? ""}`, one]));

    const cards: Card[] = [];
    for (const id of all)
      for (const row of asksOf(rowsOf(id))) {
        const ask = askOf(id, row);
        if (!ask) continue;
        const chat = chatKey(id, ask.chain);
        const who = `${chat}/${ask.agent ?? ""}`;
        const [its, here] = [said.get(who), chats[chat]];
        told.set(who, Math.max(ask.at, its?.at ?? 0));
        if (row.answered) continue;
        cards.push({
          ...(its ? of(its) : { chat, machine: id, chain: ask.chain, agent: ask.agent, title: here?.title ?? "A chat", project: here?.project ?? "", of: "", on: here?.on ?? {}, at: 0 }),
          kind: "ask", id: `${id}/${row.id}`, ask, folder: String(rowsOf(id)[`chat:${ask.chain}`]?.cwd ?? ""), at: ask.at || its?.at || 0,
        });
      }
    for (const one of apart.needs) {
      if (one.failed) {
        const end = one.agent ? undefined : rowsOf(one.machine)[`end:${one.chain}`];
        cards.push({ ...of(one), kind: "failed", why: String(end?.why || one.fact), turn: end?.failed ? Number(end.turn) : 0 });
      } else if (one.key.includes("/flow:") || one.at > (told.get(`${one.chat}/${one.agent ?? ""}`) ?? -1)) cards.push({ ...of(one), kind: "waits", fact: one.fact });
    }
    const done = apart.done.map((one): Finished => {
      const end = rowsOf(one.machine)[`end:${one.chain}`];
      return { ...of(one), turn: Number(end?.turn) || 0, words: plain(String(end?.text ?? "")) || one.fact, fact: one.fact };
    });
    const here = cards.filter(shown);
    const left = cards.filter((card) => !shown(card));
    const working = all.filter((id) => shown({ machine: id }) && apart.works[id]);
    return steady(was, {
      // What failed stands under what holds a chat up.
      cards: here.sort((a, b) => Number(a.kind === "failed") - Number(b.kind === "failed") || newest(a, b)),
      done: done.filter(shown).sort(newest),
      needs: count(cards),
      waits: count(here),
      works: working.reduce((n, id) => n + apart.works[id]!, 0),
      on: working.length,
      elsewhere: { chats: count(left), on: all.filter((id) => left.some((card) => card.machine === id)) },
    });
  });
}
