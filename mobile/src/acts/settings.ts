// A settings document of a machine's — what its new chats start with, what one chat is set to —, read, and changed from
// the phone. What is pressed stands at once; what the machine refuses goes back to how it was.
import type { SaidStore } from "../store/said";
import { createStore, derive, steady } from "../store/store";
import type { Send } from "./send";

/** `patch`: settings nested as the document nests them; `unset`: those given back to what stands without them, by their paths. */
export type Change = { patch?: object; unset?: readonly string[] };
/** As its machine says it. `flat`: each setting in force by its path; `effective`: the same, nested; `sources`: whose each is. */
export type Doc = { flat?: Readonly<Record<string, unknown>>; effective?: any; sources?: Readonly<Record<string, string>>; [more: string]: any };

const isSection = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
export const leaves = (patch: object, at = ""): [string, unknown][] =>
  Object.entries(patch).flatMap(([key, value]) => (isSection(value) ? leaves(value, `${at}${key}.`) : [[at + key, value] as [string, unknown]]));
const merged = (was: any, patch: unknown): unknown =>
  isSection(patch) ? { ...(isSection(was) ? was : {}), ...Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, merged(was?.[key], value)])) } : patch;

/** What stands without a setting is its machine's to say: until it has, one that is given back is none here, and its section as it was. */
export function laidOver(doc: Doc, { patch = {}, unset = [] }: Change): Doc {
  const set = leaves(patch);
  return {
    ...doc, flat: { ...doc.flat, ...Object.fromEntries(unset.map((path) => [path, undefined])), ...Object.fromEntries(set) },
    ...(doc.effective ? { effective: merged(doc.effective, patch) } : {}),
    ...(doc.sources ? { sources: { ...doc.sources, ...Object.fromEntries(set.map(([path]) => [path, "session"])) } } : {}),
  };
}

const NONE: Doc = {};
function createDoc({ send, said }: { send: Send; said: SaidStore }, machine: string, path: string) {
  /** What was pressed and is not answered yet, the oldest first. */
  const laid = createStore<{ all: readonly Change[] }>({ all: [] });
  let last: Promise<unknown> = Promise.resolve();
  return {
    now: derive<Doc>([said.now, laid], (was) => {
      const doc: Doc = said.of(machine, path).body ?? NONE;
      const { all } = laid.get();
      return all.length ? steady(was, all.reduce(laidOver, doc)) : doc;
    }),
    ask: () => said.ask(machine, path),
    /** Two changes go one after another, and the last one stands. */
    async write(change: Change) {
      laid.set(({ all }) => ({ all: [...all, change] }));
      const done = last.then(() => send(machine, path, { method: "PATCH", body: change, again: {} }));
      last = done.catch(() => {});
      try {
        said.keep(machine, path, (await done).said);
      } finally {
        laid.set(({ all }) => ({ all: all.filter((one) => one !== change) }));
      }
    },
  };
}
export type SettingsDoc = ReturnType<typeof createDoc>;

/** Where a chat's own are, on its machine. */
export const settingsAt = (chain: string) => `/sessions/${encodeURIComponent(chain)}/settings`;

/** Each document, one for as long as the app runs: a page that is opened again finds what is still on its way. */
export function docsOf(by: { send: Send; said: SaidStore }) {
  const all = new Map<string, SettingsDoc>();
  return (machine: string, path: string) => {
    const key = `${machine} ${path}`;
    const one = all.get(key) ?? createDoc(by, machine, path);
    all.set(key, one);
    return one;
  };
}
export type Docs = ReturnType<typeof docsOf>;
