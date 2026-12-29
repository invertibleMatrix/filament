// What the person just did to a chat, laid over what its machine's feed says of it: its row moves under the finger, not
// one trip to the machine later. What came to nothing is lifted off again, and the row is as it was.
import type { Row } from "../store/disk";
import type { Feed } from "../store/feeds";
import { createStore, derive, steady, type Reads } from "../store/store";

type By = Readonly<Record<string, Feed>>;
type Rows = Feed["rows"];
/**
 * `row`: what its row says now, and `beside` it the rows of it that had gone and are back. `seen`: finished or failed, and read.
 * `gone`: it left the lists. `back`: it is in them again, as it was. `answered`: an ask of its, which waits no more. `agent`:
 * one of its that failed, and was seen.
 * `project`: one, by its id in the chat's place, was archived with its chats, or stands in the lists again, or went with them.
 */
export type Change = { row: Readonly<Record<string, unknown>>; beside?: readonly Row[] } | { seen: true } | { answered: string } | { agent: string } | { gone: true } | { back: Row } | { project: "shelved" | "listed" | "gone" };
/** A chat, by the machine whose record it is. */
export type Place = { machine: string; chain: string };
/** `early`: the feed said it before it was done, of a time before the last press: its word is no answer to this one yet. */
type Laid = Place & { change: Change; done: boolean; early: boolean };

/** Once done there, how long its feed may take to say so. */
const SAID_MS = 5_000;
/** …and what it had to say of the presses before. */
const CAUGHT_UP_MS = 1_500;

const chatId = (chain: string) => `chat:${chain}`;
const projectId = (project: string) => `project:${project}`;
/** Among the archived ones, and among the transcripts of rounds and agents (store/shelf.ts). */
const shelfId = (chain: string) => `shelf:${chain}`;
const insideId = (chain: string) => `inside:${chain}`;
/** Open, and in no list (store/opened.ts). */
const openId = (chain: string) => `open:${chain}`;
/** A chat's row, wherever its machine's lists have it. */
export const rowIn = (rows: Rows, chain: string): Row | undefined => rows[chatId(chain)] ?? rows[shelfId(chain)] ?? rows[insideId(chain)] ?? rows[openId(chain)];
/** The machine and the chat there that a chat's key names (rules/family.js `chatKey`). */
export function chainIn(key: string): Place | null {
  const [, machine, chain] = /^m:([^/]+)\/chat:(.+)$/.exec(key) ?? [];
  return machine && chain ? { machine, chain } : null;
}
const nowId = (chain: string) => `now:chat:${chain}`;
const agentId = (agent: string) => `now:thread:${agent}`;
const askId = (ask: string) => `ask:${ask}`;
/** A chat's row in Now that goes once the person has read what it says. */
const isRead = (row: Row | undefined) => row?.group === "done" || (row?.group === "needs" && row.tone === "error");
/** What of a chat goes and comes back with its unread mark: its row in Now, and its last words. */
export const besideIn = (rows: Rows, chain: string): Row[] => [rows[nowId(chain)], rows[`end:${chain}`]].filter((row) => !!row);
const alike = (a: Place, b: Place) => a.machine === b.machine && a.chain === b.chain;
const is = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Whether the feed itself says it. */
function said(rows: Rows, { chain, change }: Laid) {
  if ("project" in change) return !rows[projectId(chain)] || (change.project !== "gone" && !!rows[projectId(chain)]!.archived === (change.project === "shelved"));
  if ("answered" in change) return !rows[askId(change.answered)];
  if ("agent" in change) return !rows[agentId(change.agent)];
  const row = rowIn(rows, chain);
  if ("gone" in change) return !row;
  if ("back" in change) return !!rows[chatId(chain)];
  if ("seen" in change) return !row?.unread && !isRead(rows[nowId(chain)]);
  return !row || (Object.entries(change.row).every(([key, value]) => is(row[key], value)) && (change.beside ?? []).every(({ id }) => rows[id]));
}

/** What of a chat's row a change is about: a newer word on it stands alone. */
const about = (change: Change) =>
  "row" in change ? Object.keys(change.row) : "seen" in change ? ["unread"] : "project" in change ? ["project"] : "answered" in change ? [askId(change.answered)] : "agent" in change ? [agentId(change.agent)] : ["listed"];

function laidOver(rows: Rows, all: readonly Laid[], was: Rows | undefined): Rows {
  const next = { ...rows };
  const put = (id: string, change: Readonly<Record<string, unknown>>) => { if (next[id]) next[id] = steady(was?.[id], { ...next[id], ...change }); };
  // Now's own row of a chat says some of what its row in the lists does.
  const putBoth = (chain: string, change: Readonly<Record<string, unknown>>) => {
    for (const id of [chatId(chain), shelfId(chain), insideId(chain), openId(chain)]) put(id, change);
    const now = next[nowId(chain)];
    if (now) put(nowId(chain), Object.fromEntries(Object.entries(change).filter(([key]) => key in now)));
  };
  const drop = (goes: (row: Row) => boolean) => { for (const [id, row] of Object.entries(next)) if (goes(row)) delete next[id]; };
  for (const { chain, change } of all) {
    if ("gone" in change) drop((row) => row.chain === chain);
    else if ("project" in change) {
      const its = Object.values(next).filter((row) => row.projectId === chain).map((row) => row.chain);
      if (change.project === "gone") drop((row) => row.id === projectId(chain) || its.includes(row.chain));
      else {
        const shelved = change.project === "shelved";
        put(projectId(chain), { archived: shelved });
        for (const one of its) for (const id of [chatId(one), insideId(one)]) put(id, { shelved });
        // Those the archive had for its sake alone.
        if (!shelved) drop((row) => row.id.startsWith("shelf:") && row.projectId === chain && !row.archived);
      }
    }
    else if ("back" in change) {
      next[chatId(chain)] ??= change.back;
      delete next[shelfId(chain)];
      delete next[openId(chain)];
    }
    else if ("seen" in change) {
      put(chatId(chain), { unread: false });
      if (isRead(next[nowId(chain)])) delete next[nowId(chain)];
    }
    // Kept, and said to be answered: its chat's row in Now still says that it asks, and would stand for another ask.
    else if ("answered" in change) put(askId(change.answered), { answered: true });
    else if ("agent" in change) delete next[agentId(change.agent)];
    else {
      for (const row of change.beside ?? []) next[row.id] ??= row;
      putBoth(chain, change.row);
    }
  }
  return next;
}

export function createChanges(feeds: Reads<{ by: By }>) {
  const laid = createStore<{ all: readonly Laid[] }>({ all: [] });
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const lift = (those: readonly Laid[]) => laid.set(({ all }) => (all.some((one) => those.includes(one)) ? { all: all.filter((one) => !those.includes(one)) } : { all }));
  const stop = feeds.subscribe(() => {
    const { by } = feeds.get();
    lift(laid.get().all.filter((one) => one.done && !one.early && said(by[one.machine]?.rows ?? {}, one)));
  });
  /** The feed is given its time to say it, from when it is heard again. */
  function wait(those: readonly Laid[], ms: number, over: (those: readonly Laid[]) => void) {
    if (!those.length) return;
    const timer = setTimeout(() => {
      timers.delete(timer);
      const { by } = feeds.get();
      const deaf = those.filter((one) => laid.get().all.includes(one) && by[one.machine] && !by[one.machine]!.current);
      over(those.filter((one) => !deaf.includes(one)));
      wait(deaf, ms, over);
    }, ms);
    timers.add(timer);
  }
  /** Those done that the feed says are so leave it to say so. */
  function settle(those: readonly Laid[]) {
    const { by } = feeds.get();
    lift(those.filter((one) => !one.early && said(by[one.machine]?.rows ?? {}, one)));
  }

  const over = new Map<string, { of: Feed; as: readonly Laid[]; feed: Feed }>();
  const now = derive<{ by: By }>([feeds, laid], (was) => {
    const { by } = feeds.get();
    const { all } = laid.get();
    const changed = [...new Set(all.map((one) => one.machine))].filter((machine) => by[machine]);
    for (const machine of over.keys()) if (!changed.includes(machine)) over.delete(machine);
    if (!changed.length) return was?.by === by ? was : { by };
    const next = { ...by };
    for (const machine of changed) {
      const of = by[machine]!;
      const as = all.filter((one) => one.machine === machine);
      const had = over.get(machine);
      const feed = had?.of === of && had.as.length === as.length && as.every((one, i) => one === had.as[i]) ? had.feed : { ...of, rows: laidOver(of.rows, as, had?.feed.rows) };
      over.set(machine, { of, as, feed });
      next[machine] = feed;
    }
    return { by: next };
  });

  return {
    /** Every machine's feed as the person left it. */
    now: now as Reads<{ by: By }>,
    /** Lays a change over some chats, until each is `done` and its feed says it, or it is `undone`. All of them, where none is named. */
    lay(chats: readonly Place[], change: (chain: string) => Change) {
      const { by } = feeds.get();
      const those = chats.map(({ machine, chain }): Laid => {
        const one = { machine, chain, change: change(chain), done: false, early: false };
        return { ...one, early: said(by[machine]?.rows ?? {}, one) };
      });
      const newer = (was: Laid) => those.some((one) => alike(one, was) && about(was.change).every((what) => about(one.change).includes(what)));
      laid.set(({ all }) => ({ all: [...all.filter((was) => !newer(was)), ...those] }));
      const named = (chat?: Place) => (chat ? those.filter((one) => alike(one, chat)) : those);
      return {
        done(chat?: Place) {
          const some = named(chat);
          for (const one of some) one.done = true;
          settle(some);
          wait(some.filter((one) => one.early), CAUGHT_UP_MS, (those) => {
            for (const one of those) one.early = false;
            settle(those);
          });
          wait(some, SAID_MS, lift);
        },
        undone: (chat?: Place) => lift(named(chat)),
      };
    },
    close() {
      stop();
      for (const timer of timers) clearTimeout(timer);
    },
  };
}
export type Changes = ReturnType<typeof createChanges>;
