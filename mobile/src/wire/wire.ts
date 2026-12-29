// The phone's lines to all its machines, one each, kept while the app is in sight. They come back together as the phone
// wakes or changes network.
import type { Machine, Transport } from "../../modules/filament-transport";
import { createStore, type Reads } from "../store/store";
import { createLine, type Line } from "./line";
import type { Phone } from "./phone";

/** @param tab the phone's name among a machine's open windows: its own, and the same for as long as the app runs */
export function createWire({ transport, phone, tab }: { transport: Transport; phone: Phone; tab: string }) {
  const lines = createStore<{ all: readonly Line[] }>({ all: [] });
  let shown = true;
  const wake = () => {
    void transport.refresh().catch(() => {});
    for (const line of lines.get().all) line.wake();
  };
  const stops = [
    phone.sight((now) => {
      if (now && !shown) void transport.refresh().catch(() => {});
      shown = now;
      for (const line of lines.get().all) line.rest(!now);
    }),
    phone.network(wake),
  ];
  const at = (machine: string) => lines.get().all.find((line) => line.id === machine);
  return {
    lines: lines as Reads<{ all: readonly Line[] }>,
    at,
    /** The machines the phone is paired with, as they are known now. One no longer among them is let go of. */
    machines(now: readonly Machine[]) {
      for (const line of lines.get().all) if (!now.some((machine) => machine.id === line.id)) line.close();
      lines.set({
        all: now.map((machine) => {
          const line = at(machine.id) ?? createLine(transport, machine, tab, phone.touchedAt);
          line.rest(!shown);
          line.known(machine);
          return line;
        }),
      });
    },
    /** The chat on screen: on every other machine there is none. */
    show(machine: string | null, chat: string | null, take = false) {
      for (const line of lines.get().all) if (line.id !== machine) void line.show(null);
      return (machine && at(machine)?.show(chat, take)) || Promise.resolve(null);
    },
    close() {
      for (const stop of stops) stop();
      for (const line of lines.get().all) line.close();
      lines.set({ all: [] });
    },
  };
}

export type Wire = ReturnType<typeof createWire>;
