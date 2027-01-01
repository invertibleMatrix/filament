// What the person set on this phone alone, from one start of the app to the next: its look and feel, and what their
// sub-agents start on.
import type { WorkerWay } from "../../../src/ui/harness/lib/worker-ways.js";
import { feelsLike } from "../parts/feel";
import type { Kept } from "../store/kept";
import { createStore, type Store } from "../store/store";

export type Prefs = {
  /** As the phone is, where neither. */
  theme: "dark" | "light" | "";
  haptics: boolean;
  /** How the next sub-agent that waits for an answer about its account starts, by its machine and what it runs on. */
  workers: Readonly<Record<string, { account: string; way: WorkerWay; model: string }>>;
  /** What they want to hear of while the app is out of sight, and whether they were offered it. */
  notes: { needs: boolean; finished: boolean };
  notesOffered: boolean;
  /** The machines that were told so, which are to hear where it is over. */
  noted: readonly string[];
};
const FIRST: Prefs = { theme: "", haptics: true, workers: {}, notes: { needs: false, finished: false }, notesOffered: false, noted: [] };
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
/** What was set for a machine goes with its pairing. */
export function prefsOnly(prefs: Store<Prefs>, machines: readonly string[]) {
  const all = Object.entries(prefs.get().workers);
  const left = all.filter(([account]) => machines.includes(account.slice(0, account.indexOf("/"))));
  if (left.length < all.length) prefs.set({ workers: Object.fromEntries(left) });
  const { noted } = prefs.get();
  if (!noted.every((id) => machines.includes(id))) prefs.set({ noted: noted.filter((id) => machines.includes(id)) });
}
