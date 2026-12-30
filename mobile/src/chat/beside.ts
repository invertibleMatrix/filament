// What stands beside an open chat's words and is asked of its machine while the chat is looked at: the agents at work for
// it, the commands they left running, its goal, and where it works in git. What cannot be read stands as it last did.
import { createStore, steady, type Reads } from "../store/store";

export type Beside = {
  /** The answer of `/subagents`: its agents, how many reports wait, and how its cache stands; `agentsAt`: when it came. */
  agents: any; agentsAt: number;
  commands: readonly any[] | null;
  goal: any;
  /** Its folder's place as `/git/place` says it. */
  place: any;
};
export type Part = "agents" | "commands" | "goal" | "place";

export function createBeside({ ask, chain, folder }: { ask: (path: string) => Promise<any>; chain: string; folder: () => string }) {
  const now = createStore<Beside>({ agents: null, agentsAt: 0, commands: null, goal: null, place: null });
  const root = `/api/sessions/${encodeURIComponent(chain)}`;
  const reads: Record<Part, () => Promise<Partial<Beside>>> = {
    agents: async () => ({ agents: await ask(`${root}/subagents`), agentsAt: Date.now() }),
    commands: async () => ({ commands: (await ask(`${root}/commands`))?.commands ?? [] }),
    goal: async () => ({ goal: (await ask(`${root}/goal`))?.goal ?? null }),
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
  return { now: now as Reads<Beside>, look: (...parts: readonly Part[]) => { for (const part of parts) void read(part); } };
}
