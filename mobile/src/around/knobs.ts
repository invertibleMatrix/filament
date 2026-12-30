// What new chats on a machine start with, as its Settings › New chats keep it, one setting at a time.
import type { Docs } from "../acts/settings";
import { derive } from "../store/store";

export const DEFAULTS = "/defaults/settings";
export type Knobs = Readonly<Record<string, unknown>>;
const NONE: Knobs = {};

/** `{ "loop.permissions": "ask" }` as the settings nest it. */
const nested = (path: string, value: unknown) => path.split(".").reduceRight<unknown>((inner, key) => ({ [key]: inner }), value) as object;

export function knobsOf(docs: Docs) {
  const make = (machine: string) => {
    const doc = docs(machine, DEFAULTS);
    return {
      now: derive<Knobs>([doc.now], () => doc.now.get().flat ?? NONE),
      /** Sets one; `undefined` gives it back to what stands without it. */
      set: (path: string, value: unknown) => doc.write(value === undefined ? { unset: [path] } : { patch: nested(path, value) }),
    };
  };
  const all = new Map<string, ReturnType<typeof make>>();
  return (machine: string) => {
    const one = all.get(machine) ?? make(machine);
    all.set(machine, one);
    return one;
  };
}
