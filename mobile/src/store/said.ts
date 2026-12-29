// What a machine answers when a page asks it: the page's own list, kept while the app runs. A page opened again shows
// at once what it last showed, and asks anew behind it.
import { Refused, type Send } from "../acts/send";
import { createStore, type Reads } from "./store";

/** `body`: its last answer, undefined before one came. `why`: why there is no newer one. `shut`: it does not let this phone read it. */
export type Said = { body: any; why: string; shut: boolean; asking: boolean };
export const UNSAID: Said = { body: undefined, why: "", shut: false, asking: false };
const at = (machine: string, path: string) => `${machine} ${path}`;

export function createSaid(send: Send) {
  const store = createStore<{ by: Readonly<Record<string, Said>> }>({ by: {} });
  const of = (machine: string, path: string) => store.get().by[at(machine, path)] ?? UNSAID;
  /** How often an act of the person's was answered with it. */
  const acted = new Map<string, number>();
  const put = (machine: string, path: string, change: Partial<Said>) => store.set(({ by }) => ({ by: { ...by, [at(machine, path)]: { ...(by[at(machine, path)] ?? UNSAID), ...change } } }));
  return {
    now: store as Reads<{ by: Readonly<Record<string, Said>> }>,
    of,
    /** Asks for it, unless that is under way. */
    async ask(machine: string, path: string) {
      if (of(machine, path).asking) return;
      const before = acted.get(at(machine, path));
      put(machine, path, { asking: true });
      await send(machine, path, { again: {} }).then(
        // Asked before such an act and answered after it, it may be of the time before.
        ({ said }) => put(machine, path, acted.get(at(machine, path)) === before ? { body: said, why: "", shut: false, asking: false } : { asking: false }),
        (why: Error) => put(machine, path, { why: why.message, shut: why instanceof Refused && why.status === 403, asking: false }),
      );
    },
    /** What an act of the person's answered it is now. */
    keep(machine: string, path: string, body: any) {
      acted.set(at(machine, path), (acted.get(at(machine, path)) ?? 0) + 1);
      put(machine, path, { body, why: "", shut: false });
    },
    /** Forgets every machine but these. */
    only: (machines: readonly string[]) => store.set(({ by }) => ({ by: Object.fromEntries(Object.entries(by).filter(([key]) => machines.includes(key.slice(0, key.indexOf(" "))))) })),
  };
}
export type SaidStore = ReturnType<typeof createSaid>;
