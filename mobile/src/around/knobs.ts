// What new chats on a machine start with, as its Settings › New chats keep it: read, and changed from the phone. A switch
// moves under the finger; what the machine refuses goes back to how it was.
import type { Send } from "../acts/send";
import type { SaidStore } from "../store/said";
import { createStore, derive, steady, type Reads } from "../store/store";

export const DEFAULTS = "/defaults/settings";
export type Knobs = Readonly<Record<string, unknown>>;
const NONE: Knobs = {};

/** `{ "loop.permissions": "ask" }` as the settings nest it. */
const nested = (path: string, value: unknown) => path.split(".").reduceRight<unknown>((inner, key) => ({ [key]: inner }), value) as object;

function createKnobs({ send, said }: { send: Send; said: SaidStore }, machine: string) {
  /** What was pressed and is not answered yet, and the newest press of each. */
  const laid = createStore<{ by: Knobs }>({ by: {} });
  const newest = new Map<string, number>();
  let presses = 0;
  let last: Promise<unknown> = Promise.resolve();
  return {
    now: derive<Knobs>([said.now, laid], (was) => {
      const flat: Knobs = said.of(machine, DEFAULTS).body?.flat ?? NONE;
      const { by } = laid.get();
      return Object.keys(by).length ? steady(was, { ...flat, ...by }) : flat;
    }) as Reads<Knobs>,
    /** Sets one; `undefined` gives it back to what stands without it. Two presses go one after another, and the last one stands. */
    async set(path: string, value: unknown) {
      const mine = ++presses;
      newest.set(path, mine);
      laid.set(({ by }) => ({ by: { ...by, [path]: value } }));
      const done = last.then(() => send(machine, DEFAULTS, { method: "PATCH", body: value === undefined ? { unset: [path] } : { patch: nested(path, value) }, again: {} }));
      last = done.catch(() => {});
      try {
        said.keep(machine, DEFAULTS, (await done).said);
      } finally {
        if (newest.get(path) === mine) laid.set(({ by: { [path]: _, ...others } }) => ({ by: others }));
      }
    },
  };
}

/** Each machine's, one set for as long as the app runs: a page that is opened again finds what is still on its way. */
export function knobsOf(by: { send: Send; said: SaidStore }) {
  const all = new Map<string, ReturnType<typeof createKnobs>>();
  return (machine: string) => {
    const one = all.get(machine) ?? createKnobs(by, machine);
    all.set(machine, one);
    return one;
  };
}
