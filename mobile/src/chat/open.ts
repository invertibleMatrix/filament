// The chats that are open on this phone, or were a moment ago: each with its words, the parts of them that stand
// unfolded, and the rows they make. The one on screen is read again as its machine's feed says that it moved, and as the
// machine is there again; the others wait until they are looked at.
import { chainIn, rowIn, type Place } from "../acts/changes";
import { createAgentSource, type Agent } from "../panes/agents/source";
import type { Feed } from "../store/feeds";
import type { Kept } from "../store/kept";
import { createStore, derive, type Reads, type Store } from "../store/store";
import type { Wire } from "../wire/wire";
import { createBehind, type Behind } from "./behind";
import { createBeside } from "./beside";
import { createLaying, keyOf } from "./lay";
import { createReading, type Read, type Turn } from "./reading";
import type { Row } from "./rows";
import { createWeighing } from "./weigh";

/** How many are held: going back to a chat shows it as it was left. */
const HELD = 4;

export type OpenChat = Pick<ReturnType<typeof createReading>, "gauge" | "older" | "near" | "words" | "again" | "left"> & {
  place: Place;
  now: Reads<Read>;
  rows: Reads<readonly Row[]>;
  behind: Behind;
  beside: ReturnType<typeof createBeside>;
  weighing: ReturnType<typeof createWeighing>;
  /** What the person wants shown in it: a turn, and what of it. None: turn 0. */
  sought: Store<Sought>;
  /** The folder it works in. */
  folder: () => string;
  /** The parts of it that stand unfolded, by their rows' keys. `mine`: the person did it last. */
  unfolded: Reads<Unfolded>;
  /** Unfolds a part of it by its row's key, or folds it. */
  turn: (key: string) => void;
};
/** One of a chat's agents, which is read as a chat is. */
export type OpenAgent = OpenChat & { agent: string; its: Reads<Agent>; draft: Store<{ text: string }> };
export type Sought = { turn: number; piece: string };
type Unfolded = { keys: ReadonlySet<string>; mine: boolean };
type By = Readonly<Record<string, Feed>>;

/** What a feed says of a chat that its words may have moved with. The step it is at is none of it. */
export function movedBy(rows: Feed["rows"], chain: string) {
  const row = rowIn(rows, chain);
  const asks = Object.values(rows).filter((one) => one.chain === chain && one.id.startsWith("ask:")).map((one) => one.id).sort();
  return [row?.when, row?.last?.at, rows[`now:chat:${chain}`]?.group, rows[`end:${chain}`]?.at, ...asks].join("\n");
}

/** An agent's name among what is open: its chat's key, and its own. */
export const agentKey = ({ machine, chain }: Place, agent: string) => `m:${machine}/chat:${chain}/thread:${agent}`;
function placeIn(key: string): (Place & { agent?: string }) | null {
  const [, chat = key, agent] = /^(m:[^/]+\/chat:[^/]+)\/thread:([^/]+)$/.exec(key) ?? [];
  const place = chainIn(chat);
  return place && { ...place, agent };
}
/** The same of an agent: when it is at work again or waits for the person, which its chat's row tells. */
const agentMoved = (rows: Feed["rows"], chain: string, agent: string) =>
  [movedBy(rows, chain), (rows[`now:chat:${chain}`]?.under as any[] | undefined)?.some(({ thread }) => thread === agent), rows[`now:thread:${agent}`]?.at].join("\n");

export function createOpenChats({ wire, kept, feeds }: { wire: Pick<Wire, "at" | "show">; kept: Pick<Kept, "page" | "keepPage">; feeds: Reads<{ by: By }> }) {
  /** Those looked at last come last. */
  const held = new Map<string, OpenChat & { close: () => void }>();
  let shown = "";
  let unwatch: (() => void) | null = null;
  /** Those the person has before them: a chat, and an agent's page over it. */
  const watched = new Set<string>();

  function make(key: string, { machine, chain, agent }: Place & { agent?: string }) {
    const source = agent ? createAgentSource(chain, agent) : undefined;
    const unfolded = createStore<Unfolded>({ keys: new Set(), mine: false });
    /** The work of the turn that ran last: it stands open as it comes, and until the next turn begins, unless the person folds it. */
    let work = "";
    const began = (turn: Turn) => {
      const was = work;
      work = `${keyOf(turn)}|fold`;
      unfolded.set(({ keys }) => ({ keys: new Set([...keys, work].filter((key) => key === work || key !== was)), mine: false }));
    };
    const reading = createReading({
      at: () => wire.at(machine), chain, began, source,
      page: source ? { read: async () => null, keep() {} } : { read: () => kept.page(machine, chain), keep: (page) => void kept.keepPage(machine, chain, page).catch(() => {}) },
    });
    const rows = derive([reading.now, unfolded], createLaying(reading.now, unfolded));
    const folder = () => String(rowIn(feeds.get().by[machine]?.rows ?? {}, chain)?.cwd ?? "");
    return {
      ...reading, rows, unfolded, folder, sought: createStore<Sought>({ turn: 0, piece: "" }), ...(source ? { agent, its: source.now, draft: source.draft } : {}),
      /** What moved in a chat that was left is read as it is looked at again. */
      again: () => { if (watched.has(key)) reading.again(); }, place: { machine, chain }, behind: createBehind({ at: () => wire.at(machine), chain, agent }),
      beside: createBeside({ ask: reading.ask, chain, folder }), weighing: createWeighing((path) => reading.ask(`/api/sessions/${encodeURIComponent(chain)}${path}`)),
      turn(key: string) {
        if (key === work) work = "";
        const opens = !unfolded.get().keys.has(key);
        const row = opens ? rows.get().find((one) => one.key === key) : null;
        // What it said while it worked is read as any part of the work is opened, whichever part the words are in.
        if (row?.kind === "fold" && row.turn.held?.next === 0) reading.words(row.turn);
        unfolded.set(({ keys }) => {
          const next = new Set(keys);
          if (!next.delete(key)) next.add(key);
          return { keys: next, mine: true };
        });
      },
    };
  }
  /** A chat by its key; null for a key that names none. */
  function at(key: string): OpenChat | null {
    const place = placeIn(key);
    if (!place) return null;
    const chat = held.get(key) ?? make(key, place);
    held.delete(key);
    held.set(key, chat);
    for (const [old, one] of held) {
      if (held.size <= HELD) break;
      if (old === key || watched.has(old)) continue;
      held.delete(old);
      one.close();
    }
    return chat;
  }
  /** It is read as it moves, until what this hands back is called. */
  function watch(key: string, chat: OpenChat, movedIn: (rows: Feed["rows"]) => string) {
    const { machine } = chat.place;
    const says = () => movedIn(feeds.get().by[machine]?.rows ?? {});
    let said = says();
    const heard = () => {
      const now = says();
      if (now === said) return;
      said = now;
      chat.again();
    };
    const standing = wire.at(machine)?.standing;
    let live = standing?.get().state === "live";
    const back = () => {
      const now = standing!.get().state === "live";
      if (now && !live) chat.again();
      live = now;
    };
    const stops = [feeds.subscribe(heard), ...(standing ? [standing.subscribe(back)] : [])];
    watched.add(key);
    chat.again();
    return () => {
      for (const stop of stops) stop();
      watched.delete(key);
      held.get(key)?.left();
    };
  }
  function leave() {
    unwatch?.();
    unwatch = null;
    if (shown) void wire.show(null, null);
    shown = "";
  }
  return {
    at,
    agent: (place: Place, agent: string) => at(agentKey(place, agent)) as OpenAgent | null,
    /** An agent's page is before the person, until what this hands back is called. */
    showAgent({ place, agent, ...chat }: OpenAgent) {
      return watch(agentKey(place, agent), { place, ...chat }, (rows) => agentMoved(rows, place.chain, agent));
    },
    /** The chat the person has before them, by its key, "" for none. Its machine hears of it once there are words of it on screen: it is read then. */
    show(key: string) {
      if (key === shown) return;
      leave();
      const chat = at(key);
      if (!chat) return;
      shown = key;
      const { machine, chain } = chat.place;
      let told = false;
      const tell = () => {
        if (told || chat.now.get().state !== "there") return;
        told = true;
        void wire.show(machine, chain);
      };
      const stops = [chat.now.subscribe(tell), watch(key, chat, (rows) => movedBy(rows, chain))];
      unwatch = () => { for (const stop of stops) stop(); };
      tell();
    },
    close() {
      leave();
      watched.clear();
      for (const chat of held.values()) chat.close();
      held.clear();
    },
  };
}
export type OpenChats = ReturnType<typeof createOpenChats>;
