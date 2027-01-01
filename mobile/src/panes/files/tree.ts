// A chat's folder as it stands on its machine, a folder at a time: read as the person opens it, and again where it stands.
// Beside each name, what git says of it.
import { statusLetter } from "../../../../src/ui/harness/panes/pane-data.js";
import { createStore, steady, type Reads } from "../../store/store";

export type Entry = { name: string; path: string; kind: string; size?: number; mtimeMs?: number };
/** What is known of a folder: null while it is read for the first time, and why where it could not be. */
type Kids = { entries: readonly Entry[]; cut: boolean } | { wrong: string } | null;
type Now = {
  kids: Readonly<Record<string, Kids>>; open: ReadonlySet<string>;
  /** What git says of each file that moved, in a letter, and the folders such a file is in. */
  letters: Readonly<Record<string, string>>; within: ReadonlySet<string>;
  reading: boolean;
};
/** A line of the tree: a file or a folder, or words in place of what a folder holds. */
export type Branch = { key: string; depth: number } & ({ entry: Entry; open: boolean; letter: string; within: boolean } | { said: string; wrong: boolean; of: string });
export type Tree = ReturnType<typeof createTree>;

const q = encodeURIComponent;
/** git's names carry Windows' slashes in no answer but an old one's. */
const slashed = (path: string) => path.replace(/\\/g, "/");

export function createTree({ ask, folder, chain }: { ask: (path: string) => Promise<any>; folder: string; chain: string }) {
  const now = createStore<Now>({ kids: {}, open: new Set(), letters: {}, within: new Set(), reading: false });
  let round = 0;

  async function read(path: string) {
    const kids = await ask(`/files/tree?cwd=${q(folder)}&path=${q(path)}&depth=1`).then(
      (said): Kids => ({ entries: (said?.entries ?? []).map((one: Entry) => ({ ...one, path: slashed(one.path) })), cut: !!said?.truncated }),
      (why: Error): Kids => ({ wrong: why.message }),
    );
    now.set(({ kids: was }) => {
      const before = was[path];
      // What stood stays where it cannot be read again.
      return { kids: { ...was, [path]: kids && "wrong" in kids && before && "entries" in before ? before : steady(before, kids) } };
    });
  }
  async function letters() {
    const said = await ask(`/git/status?cwd=${q(folder)}&chain=${q(chain)}`).catch(() => null);
    const found: Record<string, string> = {};
    const within = new Set<string>();
    for (const file of said?.ok ? said.files ?? [] : []) {
      const path = slashed(String(file.path)).replace(/\/$/, "");
      found[path] = statusLetter(file).letter;
      for (let cut = path.lastIndexOf("/"); cut > 0; cut = path.lastIndexOf("/", cut - 1)) within.add(path.slice(0, cut));
    }
    now.set(({ letters }) => ({ letters: steady(letters, found), within }));
  }

  return {
    now: now as Reads<Now>,
    /** All that is open, read where it stands. */
    async again() {
      const mine = ++round;
      now.set({ reading: true });
      await Promise.all([letters(), read(""), ...[...now.get().open].map(read)]);
      if (mine === round) now.set({ reading: false });
    },
    turn(path: string) {
      const opens = !now.get().open.has(path);
      now.set(({ kids, open }) => {
        const next = new Set(open);
        if (!next.delete(path)) next.add(path);
        // One that could not be read is read anew as it is opened.
        return { open: next, kids: opens && kids[path] && "wrong" in kids[path] ? { ...kids, [path]: null } : kids };
      });
      if (opens) void read(path);
    },
    retry: read,
    search: async (words: string): Promise<{ files: { path: string; name: string }[]; total: number }> => {
      const said = await ask(`/files/search?cwd=${q(folder)}&q=${q(words)}&limit=100`);
      return { files: (said?.files ?? []).map((one: { path: string; name: string }) => ({ ...one, path: slashed(one.path) })), total: said?.total ?? 0 };
    },
  };
}

/** The tree from its top, each open folder's own under it. */
export function branchesOf(now: Pick<Now, "kids" | "open" | "letters" | "within">, path = "", depth = 0, into: Branch[] = []): Branch[] {
  const { kids, open, letters, within } = now;
  const of = kids[path];
  const says = (said: string, wrong = false) => into.push({ key: `${path}/…${said}`, depth, said, wrong, of: path });
  if (!of) says("Reading…");
  else if ("wrong" in of) says(of.wrong, true);
  else {
    if (!of.entries.length) says("Nothing here.");
    for (const entry of of.entries) {
      const opened = entry.kind === "dir" && open.has(entry.path);
      into.push({ key: entry.path, depth, entry, open: opened, letter: letters[entry.path] ?? "", within: entry.kind === "dir" && within.has(entry.path) });
      if (opened) branchesOf(now, entry.path, depth + 1, into);
    }
    if (of.cut) says("There is more here than the phone is shown.");
  }
  return into;
}
