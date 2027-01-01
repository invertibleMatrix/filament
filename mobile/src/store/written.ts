// What the person wrote and no machine has yet: a draft, what waits its turn, what was sent and not heard of since. It is
// held in memory and written down behind it, as one text for each kind a chat has.
import type { Disk, Words } from "./disk";
import { createStore, type Reads } from "./store";

/** `files`: what goes with the draft. `asked`: what a new chat was asked to be made as. */
export type Kind = "draft" | "files" | "queue" | "sending" | "asked";
type Place = Omit<Words, "value">;
const keyOf = ({ machine, chat, kind }: Place) => JSON.stringify([machine, chat, kind]);

export function createWritten(disk: Disk) {
  const now = createStore<Record<string, unknown>>(Object.fromEntries(disk.words.map((one) => [keyOf(one), one.value])));
  const places = new Map<string, Place>(disk.words.map((one) => [keyOf(one), one]));
  const moved = new Set<string>();
  let last: Promise<void> = Promise.resolve();
  let next: Promise<void> | null = null;
  /** What moves while one write is under way goes with the next: a fast typist makes no line of them. */
  const save = () =>
    (next ??= last = last.then(async () => {
      next = null;
      const all = [...moved];
      moved.clear();
      try {
        await disk.write(all.map((key) => ({ ...places.get(key)!, value: now.get()[key] })));
      } catch {
        // Held in memory still, it is tried again with whatever is written next.
        for (const key of all) moved.add(key);
      }
    }));

  return {
    whole: disk.whole,
    /** The chats with words of these kinds. */
    chats: (kinds: readonly Kind[]) => [...places].flatMap(([key, { machine, chat, kind }]) => (kinds.includes(kind as Kind) && now.get()[key] !== undefined ? [{ machine, chat }] : [])),
    now: now as Reads<Record<string, unknown>>,
    get: <T>(machine: string, chat: string, kind: Kind) => now.get()[keyOf({ machine, chat, kind })] as T | undefined,
    /** Resolves once it is on the disk, or could not be. Undefined takes it away. */
    put(machine: string, chat: string, kind: Kind, value: unknown): Promise<void> {
      const key = keyOf({ machine, chat, kind });
      places.set(key, { machine, chat, kind });
      moved.add(key);
      now.set({ [key]: value });
      return save();
    },
    /** Forgets what was written to any machine but these; what is for none yet stays. The disk is told of it by itself. */
    only(machines: readonly string[]) {
      for (const [key, { machine }] of places) {
        if (!machine || machines.includes(machine)) continue;
        places.delete(key);
        moved.delete(key);
        now.set({ [key]: undefined });
      }
    },
  };
}

export type Written = ReturnType<typeof createWritten>;
