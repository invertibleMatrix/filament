// What a chat's folder and its agents' copies hold uncommitted, as their machine reads it: asked as the page opens, as a
// turn ends, as an agent's work moves, and now and then while it is looked at. What stood stays where a reading fails.
import type { PlaceBlock, PlaceFile } from "../../../../src/ui/harness/panes/changes-places.js";
import type { Facts } from "../../../../src/ui/harness/lib/place-words.js";
import type { Place } from "../../acts/changes";
import type { Send } from "../../acts/send";
import { createStore, steady, type Reads } from "../../store/store";

/** A file's change, or why there is none to show. `lines`: how many it has where it was cut. */
export type Diff = { patch?: string; binary?: boolean; size?: number; truncated?: boolean; lines?: number; error?: string };
type Now = {
  /** The answer of `/git/changes`. */
  answer: any; at: number; reading: boolean; why: string;
  /** What its branch is on the remote, for its folder. */
  facts: Facts | null;
};
export type Places = ReturnType<typeof createPlaces>;

const EVERY_MS = 30_000;
const q = encodeURIComponent;

/** `agents`: reads again what the chat's agents hold for an Apply, which stands in no folder's answer. */
export function createPlaces({ place: { machine, chain }, folder, send, agents }: { place: Place; folder: () => string; send: Send; agents: () => void }) {
  const now = createStore<Now>({ answer: null, at: 0, reading: false, why: "", facts: null });
  let round = 0;
  let each: ReturnType<typeof setInterval> | undefined;
  const ask = async (path: string) => (await send(machine, path, { again: {} })).said;

  /** `fresh`: past what its machine keeps for a few seconds. */
  async function look(fresh = false) {
    const cwd = folder();
    if (!cwd) return;
    const mine = ++round;
    now.set({ reading: true });
    agents();
    void ask(`/git/place/facts?cwd=${q(cwd)}`).then((facts) => now.set(({ facts: was }) => ({ facts: steady(was, facts) })), () => {});
    try {
      const said = await ask(`/git/changes?cwd=${q(cwd)}&chain=${q(chain)}${fresh ? "&fresh=1" : ""}`);
      if (mine === round) now.set(({ answer }) => ({ answer: steady(answer, said), at: Date.now(), reading: false, why: "" }));
    } catch (why) {
      if (mine === round) now.set({ reading: false, why: (why as Error).message });
    }
  }

  return {
    now: now as Reads<Now>,
    look,
    start() {
      void look();
      each = setInterval(() => void look(), EVERY_MS);
      return () => {
        clearInterval(each);
        round++;
      };
    },
    /** A file's change: what waits in an agent's copy as that agent made it, any other against the last commit there. */
    async diff(block: PlaceBlock, file: PlaceFile): Promise<Diff> {
      const { sub } = block;
      const set = now.get().answer?.setId;
      if (block.kind === "copy" && sub?.work?.pending && !file.gitPath) {
        const patch = String((await ask(`/sessions/${q(chain)}/subagents/${q(sub.id)}/changes?path=${q(file.path)}`))?.diff ?? "");
        return patch && !patch.startsWith("diff --git ") ? { error: patch } : { patch };
      }
      const old = file.oldPath ? `&old=${q(file.oldPath)}` : "";
      const of = set ? `&chain=${q(chain)}&set=${q(set)}${file.gitPath && sub ? `&worker=${q(sub.id)}` : ""}` : "";
      return ask(`/git/branch?cwd=${q(folder())}&place=${q(file.place || block.path)}&part=uncommitted&path=${q(file.gitPath || file.path)}${old}${of}`);
    },
  };
}
