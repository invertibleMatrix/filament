// The person told of a chat while the app is out of sight. Each machine tells this phone itself, by way of Apple; the
// phone says to each of them where it is found and what it wants to hear of, and takes down what it was told that stands
// no more. What comes meanwhile is opened, shown and answered by the connection's own side
// (modules/filament-transport/ios/Notes.swift), whether this script runs or not.
import type { Notes as Native } from "../../modules/filament-transport";
import { notesOf } from "../../../src/ui/harness/lib/phone-notes.js";
import { chatKey } from "../../../src/ui/rules/family.js";
import { chainIn } from "../acts/changes";
import type { Prefs } from "../look/prefs";
import type { Feed } from "../store/feeds";
import { createStore, type Reads, type Store } from "../store/store";
import type { Phone } from "../wire/phone";
import type { Wire } from "../wire/wire";

/** How a machine took it: `ready`, it tells; `key`, it has no push key of Apple's yet; `old`, its Filament tells no phone; `lost`, it did not hear. */
export type Took = "ready" | "key" | "old" | "lost";
export type Now = {
  /** Whether the person lets the app tell them: `ask` until they were asked, null until the phone said. */
  may: "yes" | "no" | "ask" | null;
  took: Readonly<Record<string, Took>>;
};
export type Notes = ReturnType<typeof createNotes>;

/** What stands is said at most this often. */
const STAND_MS = 1_500;
let names = 0;

export function createNotes({ native, prefs, wire, feeds, phone }: { native: Native; prefs: Store<Prefs>; wire: Pick<Wire, "lines">; feeds: Reads<{ by: Readonly<Record<string, Feed>> }>; phone: Pick<Phone, "sight"> }) {
  const now = createStore<Now>({ may: null, took: {} });
  /** What each machine was told last, on the line it was told over. */
  const said = new Map<string, string>();
  const stood = new Map<string, string>();
  const standing = new Map<string, () => void>();
  /** The chat a pressed note is of, until a page takes it there. */
  const pressed = createStore<{ key: string }>({ key: "" });
  const wanted = () => { const { needs, finished } = prefs.get().notes; return needs || finished; };

  async function tell(machine: string, way: string, held: string) {
    const { needs, finished } = prefs.get().notes;
    const on = wanted();
    // One never told has nothing to forget.
    if (on ? now.get().may !== "yes" : !prefs.get().noted.includes(machine)) return;
    const what = `${held} ${on} ${needs} ${finished}`;
    if (said.get(machine) === what) return;
    said.set(machine, what);
    const took = await native.tellMe(`note-${++names}`, machine, way, on ? { needs, finished } : null).then(
      ({ status, body }): Took => (status === 200 ? (!on || JSON.parse(body).ready ? "ready" : "key") : status === 404 ? "old" : "lost"),
      (): Took => "lost",
    );
    if (took === "lost") said.delete(machine);
    else if (on !== prefs.get().noted.includes(machine)) prefs.set(({ noted }) => ({ noted: on ? [...noted, machine] : noted.filter((id) => id !== machine) }));
    now.set(({ took: was }) => ({ took: { ...was, [machine]: took } }));
  }
  const telling = new Set<Promise<void>>();
  const look = () => {
    for (const line of wire.lines.get().all) {
      const { state, way, since } = line.standing.get();
      if (state !== "live" || !way) continue;
      const over = tell(line.id, way, `${since}`).finally(() => telling.delete(over));
      telling.add(over);
    }
  };
  const hear = () => {
    const { all } = wire.lines.get();
    for (const [id, stop] of standing) if (!all.some((line) => line.id === id) && standing.delete(id)) stop();
    for (const line of all) if (!standing.has(line.id)) standing.set(line.id, line.standing.subscribe(look));
    look();
  };
  const may = async () => {
    const { may: was } = now.get();
    const is = await native.mayTell();
    if (is !== was) now.set({ may: is });
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  /** What each machine was heard to have standing: whatever else of its is shown on the phone was answered or read elsewhere. */
  const stand = () => {
    timer = undefined;
    for (const [machine, { rows, current }] of Object.entries(feeds.get().by)) {
      if (!current) continue;
      const ids = notesOf(new Map(Object.entries(rows)), "").map(({ id }) => id);
      if (stood.get(machine) === ids.join("\n")) continue;
      stood.set(machine, ids.join("\n"));
      void native.notesStand(machine, ids).catch(() => {});
    }
  };
  const take = async () => {
    const note = await native.noteOpened();
    if (note) pressed.set({ key: chatKey(note.machine, note.chat) });
  };

  const stops = [
    wire.lines.subscribe(hear),
    prefs.subscribe(look),
    now.subscribe(look),
    feeds.subscribe(() => { timer ??= setTimeout(stand, STAND_MS); }),
    // What came while the app was away is not in what was said to stand before.
    phone.sight((shown) => { if (shown) { stood.clear(); timer ??= setTimeout(stand, STAND_MS); void may().catch(() => {}); } }),
  ];
  const ear = native.addListener("note", () => void take().catch(() => {}));
  hear();
  void take().catch(() => {});

  return {
    now: now as Reads<Now>,
    pressed: pressed as Reads<{ key: string }>,
    /** A page took the person to it. */
    taken: () => pressed.set({ key: "" }),
    /** The person wants to hear of this, or no more. The phone asks them once whether the app may tell them at all. → whether it may, once the machines that answer were told. */
    async want(what: Partial<Prefs["notes"]>) {
      const on = Object.values(what).some(Boolean);
      prefs.set(({ notes }) => ({ notes: { ...notes, ...what }, notesOffered: true }));
      if (!on) return true;
      const yes = await native.askToTell();
      await may();
      await Promise.all(telling);
      return yes;
    },
    /** The chat on screen, by its key, "" for none: what happens there is seen. */
    show(key: string) {
      const at = chainIn(key);
      void native.chatShown(at ? `${at.machine}/${at.chain}` : "").catch(() => {});
    },
    close() {
      stops.forEach((stop) => stop());
      ear.remove();
      standing.forEach((stop) => stop());
      clearTimeout(timer);
    },
  };
}
