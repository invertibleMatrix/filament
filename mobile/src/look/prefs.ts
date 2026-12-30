// What the person set on this phone alone, from one start of the app to the next: its look and feel, and what their
// sub-agents start on.
import type { WorkerWay } from "../../../src/ui/harness/lib/worker-ways.js";
import { feelsLike } from "../parts/feel";
import type { Kept } from "../store/kept";
import { createStore } from "../store/store";

export type Prefs = {
  /** As the phone is, where neither. */
  theme: "dark" | "light" | "";
  haptics: boolean;
  /** How the next sub-agent that waits for an answer about its account starts, by its machine and what it runs on. */
  workers: Readonly<Record<string, { account: string; way: WorkerWay; model: string }>>;
};
const FIRST: Prefs = { theme: "", haptics: true, workers: {} };
const NAME = "phone";

export function keptPrefs({ settings, set }: Pick<Kept, "settings" | "set">) {
  const prefs = createStore<Prefs>({ ...FIRST, ...(settings[NAME] as Partial<Prefs> | undefined) });
  const tell = () => feelsLike(prefs.get().haptics);
  prefs.subscribe(() => {
    tell();
    void set(NAME, prefs.get()).catch(() => {});
  });
  tell();
  return prefs;
}
