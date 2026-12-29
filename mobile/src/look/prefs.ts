// What the person set of the phone's own look and feel, from one start of the app to the next.
import { feelsLike } from "../parts/feel";
import type { Kept } from "../store/kept";
import { createStore } from "../store/store";

export type Prefs = { /** As the phone is, where neither. */ theme: "dark" | "light" | ""; haptics: boolean };
const FIRST: Prefs = { theme: "", haptics: true };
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
