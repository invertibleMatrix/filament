// The machines as the screens reach them.
import { createContext, use, type ReactNode } from "react";
import type { Machine, Transport } from "../../modules/filament-transport";
import { createDesk } from "../chats/gather";
import type { Desk, View } from "../chats/types";
import { keptView } from "../chats/view";
import type { Files } from "../store/disk";
import { createKept, type Kept } from "../store/kept";
import { useStore, type Reads, type Store } from "../store/store";
import type { Standing } from "../wire/line";
import { phone } from "../wire/phone";
import { createWire, type Wire } from "../wire/wire";
import { createMachines, type Machines, type Now } from "./machines";

export type Mine = { machines: Machines; wire: Wire; kept: Kept; desk: Reads<Desk>; view: Store<View> };
const Current = createContext<Mine | null>(null);
export const MineProvider = ({ mine, children }: { mine: Mine; children: ReactNode }) => <Current value={mine}>{children}</Current>;

/** Everything between the phone and its machines, from the app's start to its end. */
export function start(transport: Transport, files: Files): Mine {
  const wire = createWire({ transport, phone, tab: `phone-${Math.random().toString(36).slice(2, 10)}` });
  const machines = createMachines({ transport, wire });
  const kept = createKept({ files, wire, machines: machines.now, phone });
  const { view } = keptView(kept, machines.now);
  const { desk } = createDesk({ machines: machines.now, feeds: kept.feeds, library: kept.library, view, phone });
  void machines.load().catch(() => {});
  return { machines, wire, kept, desk, view };
}

export function useMine() {
  const mine = use(Current);
  if (!mine) throw new Error("No machines around this");
  return mine;
}
export const useMachines = <P,>(pick: (now: Now) => P) => useStore(useMine().machines.now, pick);

const OFF: Standing = { state: "off", since: 0, why: null, way: null, out: false };
const none: Reads<Standing> = { get: () => OFF, subscribe: () => () => {} };
const whole = (standing: Standing) => standing;
export const useStanding = (machine: Machine) => useStore(useMine().wire.at(machine.id)?.standing ?? none, whole);
