// What the person set of the lists on this phone, from one start of the app to the next.
import type { Machine } from "../../modules/filament-transport";
import type { Kept } from "../store/kept";
import { createStore, type Reads } from "../store/store";
import { FIRST_VIEW, type View } from "./types";

const NAME = "lists";
/** Asked for as one looks, and folded again at the next start. */
const WHILE_OPEN = { earlier: FIRST_VIEW.earlier, older: FIRST_VIEW.older, archived: FIRST_VIEW.archived };
const machineIn = (key: string) => /^m:([^/]+)\//.exec(key)?.[1];

export function keptView({ settings, set }: Pick<Kept, "settings" | "set">, machines: Reads<{ all: readonly Machine[] | null }>) {
  const view = createStore<View>({ ...FIRST_VIEW, ...(settings[NAME] as Partial<View> | undefined), ...WHILE_OPEN });
  let kept = JSON.stringify(view.get());
  const keep = () => {
    const now = { ...view.get(), ...WHILE_OPEN };
    const said = JSON.stringify(now);
    if (said === kept) return;
    kept = said;
    void set(NAME, now).catch(() => {});
  };
  /** Nothing is kept of a machine this phone let go of. */
  const only = () => {
    const { all } = machines.get();
    if (!all) return;
    const has = (key: string) => !machineIn(key) || all.some((machine) => machine.id === machineIn(key));
    const { machine, chat, open, finished, projects } = view.get();
    if (![chat, ...open, ...finished, ...Object.keys(projects)].every(has) || (machine && !all.some(({ id }) => id === machine)))
      view.set({
        machine: all.some(({ id }) => id === machine) ? machine : "", chat: has(chat) ? chat : "", open: open.filter(has), finished: finished.filter(has),
        projects: Object.fromEntries(Object.entries(projects).filter(([key]) => has(key))),
      });
  };
  const stops = [view.subscribe(keep), machines.subscribe(only)];
  only();
  return { view, close: () => stops.forEach((stop) => stop()) };
}
