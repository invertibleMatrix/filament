// What the phone keeps of its machines from one start of the app to the next, and lets go of with their pairing.
import type { Machine } from "../../modules/filament-transport";
import type { Phone } from "../wire/phone";
import type { Wire } from "../wire/wire";
import { openDisk, type Files } from "./disk";
import { createFeeds } from "./feeds";
import { createLibrary } from "./library";
import type { Reads } from "./store";
import { createWritten } from "./written";

/** @param machines those the phone is paired with, null until it has read which */
export function createKept({ files, wire, machines, phone }: { files: Files; wire: Wire; machines: Reads<{ all: readonly Machine[] | null }>; phone: Phone }) {
  const disk = openDisk(files);
  const feeds = createFeeds({ disk, wire });
  const library = createLibrary({ disk, wire, feeds: feeds.now, phone });
  const written = createWritten(disk);
  let last = "";
  const only = () => {
    const ids = machines.get().all?.map((machine) => machine.id);
    if (!ids || String(ids) === last) return;
    last = String(ids);
    feeds.only(ids);
    library.only(ids);
    written.only(ids);
    void disk.only(ids).catch(() => { last = ""; });
  };
  const stops = [machines.subscribe(only), phone.sight((shown) => { if (!shown) void feeds.save(); })];
  only();
  return {
    feeds: feeds.now,
    library: library.now,
    written,
    /** What the person set on this phone, by its name, as the app began. */
    settings: disk.settings,
    set: disk.set,
    page: disk.page,
    keepPage: disk.keepPage,
    async close() {
      for (const stop of stops) stop();
      feeds.close();
      library.close();
      await feeds.save();
      await disk.close();
    },
  };
}

export type Kept = ReturnType<typeof createKept>;
