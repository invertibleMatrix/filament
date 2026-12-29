// Every machine's chats as its feed says them (the computer's services/chat-feed.js): there as the app opens, from the
// disk, then followed over its line. A row that did not move stays the same object, by which the screen knows it.
import type { Line, News } from "../wire/line";
import type { Wire } from "../wire/wire";
import type { Disk, Row } from "./disk";
import { createStore, type Reads } from "./store";

export type Feed = {
  /** By id: `chat:<chain>`, `now:<key>`, `ask:<id>`, `end:<chain>`, `project:<id>`, `spaces`, `load`. */
  rows: Readonly<Record<string, Row>>;
  version: string | null;
  /** They are how things stand there now: its line is up, and has said what moved while it was not. */
  current: boolean;
  /** When they last were, for one that is not `current`. 0 for never. */
  at: number;
};

/** What moved is written down together, this long after the first of it. */
const SAVE_MS = 2_000;
const NEW: Feed = { rows: {}, version: null, current: false, at: 0 };
const same = (a: Row | undefined, b: Row) => a !== undefined && JSON.stringify(a) === JSON.stringify(b);

export function createFeeds({ disk, wire }: { disk: Disk; wire: Wire }) {
  const now = createStore<{ by: Readonly<Record<string, Feed>> }>({
    by: Object.fromEntries(disk.feeds.map(({ machine, version, at, rows }) => [machine, { rows: Object.fromEntries(rows.map((row) => [row.id, row])), version, at, current: false }])),
  });
  const of = (machine: string) => now.get().by[machine] ?? NEW;
  const put = (machine: string, feed: Partial<Feed>) => now.set(({ by }) => ({ by: { ...by, [machine]: { ...of(machine), ...feed } } }));

  /** The rows not written down yet, by machine. "all": every one it has. */
  const moved = new Map<string, Set<string> | "all">();
  let timer: ReturnType<typeof setTimeout> | undefined;
  function mark(machine: string, ids: readonly string[] | "all") {
    const was = moved.get(machine);
    moved.set(machine, ids === "all" || was === "all" ? "all" : new Set([...(was ?? []), ...ids]));
    timer ??= setTimeout(save, SAVE_MS);
  }
  let last = Promise.resolve();
  /** One write after another: what the one before could not write is known when the next begins. */
  function save() {
    clearTimeout(timer);
    timer = undefined;
    return (last = last.then(write));
  }
  async function write() {
    const all = [...moved];
    moved.clear();
    await Promise.all(all.map(async ([machine, ids]) => {
      const { rows, version, current, at } = of(machine);
      if (version === null) return;
      const kept = ids === "all" ? Object.values(rows) : [...ids].flatMap((id) => rows[id] ?? []);
      const gone = ids === "all" ? ids : [...ids].filter((id) => !rows[id]);
      // What the disk did not take it has as it was, version and all: the whole of it is written the next time.
      await disk.feed({ machine, version, at: current ? Date.now() : at, rows: kept, gone }).catch(() => moved.set(machine, "all"));
    }));
  }

  function hear(machine: string, { version, whole, rows: said, gone }: News) {
    const was = of(machine).rows;
    let rows = was;
    if (whole || said.length || gone.length) {
      const next: Record<string, Row> = whole ? {} : { ...was };
      for (const id of gone) delete next[id];
      // A machine that began anew says every row again, moved or not.
      for (const row of said) next[row.id] = whole && same(was[row.id], row) ? was[row.id]! : row;
      rows = next;
    }
    put(machine, { rows, version, current: true });
    mark(machine, whole ? "all" : [...gone, ...said.map((row) => row.id)]);
  }

  function follow(line: Line) {
    const { id } = line;
    let stop: (() => void) | null = null;
    const ask = () => { stop = line.feed(of(id).version, { news: (news) => hear(id, news), none: () => { stop = null; } }); };
    const look = () => {
      const live = line.standing.get().state === "live";
      if (!live && of(id).current) {
        put(id, { current: false, at: Date.now() });
        mark(id, []);
      }
      // It kept none before: the Filament that answers now may be a newer one.
      if (live && !stop) ask();
    };
    const off = line.standing.subscribe(look);
    ask();
    return () => {
      off();
      stop?.();
    };
  }
  const held = new Map<Line, () => void>();
  function followAll() {
    const lines = wire.lines.get().all;
    for (const [line, stop] of held) if (!lines.includes(line) && held.delete(line)) stop();
    for (const line of lines) if (!held.has(line)) held.set(line, follow(line));
  }
  const off = wire.lines.subscribe(followAll);
  followAll();

  return {
    now: now as Reads<{ by: Readonly<Record<string, Feed>> }>,
    /** Writes down now what moved, and that the rest still stood: the app may be gone at any time once it is out of sight. */
    save() {
      for (const [machine, { current }] of Object.entries(now.get().by)) if (current) mark(machine, []);
      return save();
    },
    /** Forgets every machine but these. The disk is told of it by itself. */
    only(machines: readonly string[]) {
      for (const machine of moved.keys()) if (!machines.includes(machine)) moved.delete(machine);
      now.set(({ by }) => (Object.keys(by).every((id) => machines.includes(id)) ? { by } : { by: Object.fromEntries(Object.entries(by).filter(([id]) => machines.includes(id))) }));
    },
    close() {
      off();
      for (const stop of held.values()) stop();
      held.clear();
      clearTimeout(timer);
    },
  };
}

export type Feeds = ReturnType<typeof createFeeds>;
