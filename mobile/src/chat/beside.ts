// What stands beside an open chat's words and is asked of its machine while the chat is looked at: the agents at work for
// it, the commands they left running, its goal, where it works in git, what it made and looked at, and a change of its
// model that its turn may follow.
// What cannot be read stands as it last did.
import { useOf, type BrowserUse } from "../../../src/ui/harness/lib/browser-use.js";
import type { Lists, Mark } from "../../../src/ui/harness/lib/seen-words.js";
import type { SwitchState } from "../../../src/ui/harness/lib/switch-ask.js";
import { createStore, steady, type Reads } from "../store/store";

export type Beside = {
  /** The answer of `/subagents`: its agents, how many reports wait, and how its cache stands; `agentsAt`: when it came. */
  agents: any; agentsAt: number;
  commands: readonly any[] | null;
  goal: any;
  /** Its folder's place as `/git/place` says it. */
  place: any;
  /** What its agents made and what they looked at, over all of its turns. */
  seen: Lists | null;
  /** What its agents do with its browser, and how many pages stand open in it; null where it has none this phone sees. */
  browser: (BrowserUse & { tabs: number }) | null;
  /** What its turn runs on, the change it may follow, and the move to another agent that it ends for; null where no turn runs and none is owed. */
  switching: SwitchState | null;
};
export type Part = "agents" | "commands" | "goal" | "place" | "seen" | "browser" | "switching";

/** The machine's word for it as the desktop's page keeps it. A move stands from the step its turn ends at until the next one began there. */
const switchingOf = (said: any): SwitchState | null => said && {
  on: said.on ?? null, takes: said.takes ?? null, pending: said.pending ?? null, switchFrom: said.switchFrom ?? said.owed?.switchFrom ?? null,
  move: said.moving ? { ...said.moving, phase: "moving" } : said.owed ? { ...said.owed, phase: "owed" } : null,
};

export function createBeside({ ask, chain, folder }: { ask: (path: string) => Promise<any>; chain: string; folder: () => string }) {
  const now = createStore<Beside>({ agents: null, agentsAt: 0, commands: null, goal: null, place: null, seen: null, browser: null, switching: null });
  /** How often the person marked its lists, how many of those marks are on their way, and whether a reading was missed for them. */
  const marks = { n: 0, out: 0, missed: false };
  const root = `/api/sessions/${encodeURIComponent(chain)}`;
  const reads: Record<Part, () => Promise<Partial<Beside>>> = {
    agents: async () => ({ agents: await ask(`${root}/subagents`), agentsAt: Date.now() }),
    commands: async () => ({ commands: (await ask(`${root}/commands`))?.commands ?? [] }),
    goal: async () => ({ goal: (await ask(`${root}/goal`))?.goal ?? null }),
    async browser() {
      const said = await ask(`${root}/browser`);
      return { browser: { ...useOf(said), tabs: said?.tabs?.length ?? 0 } };
    },
    switching: async () => ({ switching: switchingOf((await ask(`${root}/switch`))?.switch) }),
    async seen() {
      const { n, out } = marks;
      const said: Lists = await ask(`${root}/made`);
      if (!out && n === marks.n) return { seen: said };
      // What was read while a mark was on its way may not have it.
      if (marks.out) marks.missed = true;
      else void read("seen");
      return {};
    },
    place: async () => ({ place: folder() ? await ask(`/api/git/place?cwd=${encodeURIComponent(folder())}&chain=${encodeURIComponent(chain)}`) : null }),
  };
  /** What is being read, and whether it moved since. */
  const going = new Map<Part, boolean>();
  async function read(part: Part) {
    if (going.has(part)) return void going.set(part, true);
    going.set(part, false);
    await reads[part]().then((said) => now.set((was) => Object.fromEntries(Object.entries(said).map(([key, one]) => [key, steady(was[key as keyof Beside], one)]))), () => {});
    const again = going.get(part);
    going.delete(part);
    if (again) await read(part);
  }
  return {
    now: now as Reads<Beside>,
    look: (...parts: readonly Part[]) => { for (const part of parts) void read(part); },
    /** The person's mark on what it made and looked at: there at once, and then as `send` brings the lists back. Fails with why it was not taken. */
    async mark({ change, as }: Mark, send: (change: Mark["change"]) => Promise<Lists>) {
      const mine = ++marks.n;
      marks.out++;
      now.set(({ seen }) => ({ seen: seen && { made: seen.made.map(as), looked: seen.looked.map(as) } }));
      try {
        const said = await send(change);
        if (mine === marks.n) now.set(({ seen }) => ({ seen: steady(seen, said) }));
      } catch (why) {
        marks.missed = true;
        throw why;
      } finally {
        if (!--marks.out && marks.missed) {
          marks.missed = false;
          void read("seen");
        }
      }
    },
    /** Its machine said how that stands now. */
    switched: (said: unknown) => now.set({ switching: switchingOf(said) }),
  };
}
