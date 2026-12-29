// The machines as the screens reach them.
import { createContext, use, type ReactNode } from "react";
import type { Machine, Transport } from "../../modules/filament-transport";
import { createActs, type Acts } from "../acts/acts";
import { createChanges } from "../acts/changes";
import { createSend } from "../acts/send";
import { createDesk } from "../chats/gather";
import { createInbox, type Inbox } from "../inbox/gather";
import { createOutcomes, type Outcomes } from "../inbox/outcomes";
import type { Desk, View } from "../chats/types";
import { keptView } from "../chats/view";
import type { Files } from "../store/disk";
import { createKept, type Kept } from "../store/kept";
import { createShelf } from "../store/shelf";
import { useStore, type Reads, type Store } from "../store/store";
import type { Standing } from "../wire/line";
import { phone } from "../wire/phone";
import { createWire, type Wire } from "../wire/wire";
import { createMachines, type Machines, type Now } from "./machines";

export type Mine = { machines: Machines; wire: Wire; kept: Kept; desk: Reads<Desk>; view: Store<View>; acts: Acts; inbox: Reads<Inbox>; outcomes: Outcomes };
const Current = createContext<Mine | null>(null);
export const MineProvider = ({ mine, children }: { mine: Mine; children: ReactNode }) => <Current value={mine}>{children}</Current>;

/** Everything between the phone and its machines, from the app's start to its end. */
export function start(transport: Transport, files: Files): Mine {
  const wire = createWire({ transport, phone, tab: `phone-${Math.random().toString(36).slice(2, 10)}` });
  const machines = createMachines({ transport, wire });
  const kept = createKept({ files, wire, machines: machines.now, phone });
  const { view } = keptView(kept, machines.now);
  const shelf = createShelf({ wire, feeds: kept.feeds, view });
  const changes = createChanges(shelf.now);
  const { desk, clear } = createDesk({ machines: machines.now, feeds: changes.now, library: kept.library, view, phone, lacks: shelf.lacks });
  const acts = createActs({ send: createSend({ wire, machines: machines.now }), changes, desk: { clear }, machines: machines.now, library: kept.library, shelf });
  void machines.load().catch(() => {});
  return { machines, wire, kept, desk, view, acts, inbox: createInbox({ feeds: changes.now, desk, view }), outcomes: createOutcomes(acts.outcome) };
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
