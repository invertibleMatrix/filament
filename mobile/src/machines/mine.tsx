// The machines as the screens reach them.
import { createContext, use, type ReactNode } from "react";
import type { Machine, Notes as NativeNotes, Transport } from "../../modules/filament-transport";
import { createActs, type Acts } from "../acts/acts";
import { createChanges } from "../acts/changes";
import { tidyDrafts } from "../asks/drafts";
import { createWaits } from "../asks/waiting";
import { createFresh, type FreshChat } from "../chat/fresh";
import { createOpenChats, movedBy, type OpenChats } from "../chat/open";
import type { Pieces } from "../composer/attach";
import { createOutbox, type Outbox } from "../composer/outbox";
import { createSend, type Send } from "../acts/send";
import { docsOf, type Docs } from "../acts/settings";
import { knobsOf } from "../around/knobs";
import { createDesk } from "../chats/gather";
import { createInbox, type Inbox } from "../inbox/gather";
import { createOutcomes, type Outcomes } from "../inbox/outcomes";
import type { Desk, View } from "../chats/types";
import { keptView } from "../chats/view";
import { keptPrefs, prefsOnly } from "../look/prefs";
import { createNotes, type Notes } from "../notes/notes";
import type { Files } from "../store/disk";
import { createKept, type Kept } from "../store/kept";
import { createOpened } from "../store/opened";
import { createSaid, type SaidStore } from "../store/said";
import { createShelf } from "../store/shelf";
import { useStore, type Reads, type Store } from "../store/store";
import type { Standing } from "../wire/line";
import { phone } from "../wire/phone";
import { createWire, type Wire } from "../wire/wire";
import { createMade, type Made } from "../panes/artifact/made";
import { createMachines, type Machines, type Now } from "./machines";

export type Mine = { machines: Machines; wire: Wire; kept: Kept; desk: Reads<Desk>; view: Store<View>; acts: Acts; chats: OpenChats; box: Outbox; pieces: Pieces; fresh: FreshChat; inbox: Reads<Inbox>; waits: ReturnType<typeof createWaits>; outcomes: Outcomes; opened: Pick<ReturnType<typeof createOpened>, "open">; said: SaidStore; send: Send; docs: Docs; knobs: ReturnType<typeof knobsOf>; prefs: ReturnType<typeof keptPrefs>; /** Null where the phone cannot be told of a chat while the app is out of sight. */ notes: Notes | null; made: Made };
const Current = createContext<Mine | null>(null);
export const MineProvider = ({ mine, children }: { mine: Mine; children: ReactNode }) => <Current value={mine}>{children}</Current>;

/** Everything between the phone and its machines, from the app's start to its end. */
export function start(transport: Transport, files: Files, pieces: Pieces, native: NativeNotes | null = null): Mine {
  const wire = createWire({ transport, phone, tab: `phone-${Math.random().toString(36).slice(2, 10)}` });
  const machines = createMachines({ transport, wire });
  const kept = createKept({ files, wire, machines: machines.now, phone });
  const { view } = keptView(kept, machines.now);
  const shelf = createShelf({ wire, feeds: kept.feeds, view });
  const opened = createOpened({ wire, feeds: shelf.now, view });
  const changes = createChanges(opened.now);
  const { desk, clear } = createDesk({ machines: machines.now, feeds: changes.now, library: kept.library, view, phone, lacks: shelf.lacks });
  const send = createSend({ wire, machines: machines.now });
  const said = createSaid(send);
  const prefs = keptPrefs(kept);
  machines.now.subscribe(() => {
    const paired = machines.now.get().all?.map(({ id }) => id);
    if (!paired) return;
    said.only(paired);
    prefsOnly(prefs, paired);
  });
  const docs = docsOf({ send, said });
  const box = createOutbox({ written: kept.written, send, feeds: changes.now, moved: movedBy, pieces });
  const acts = createActs({ send, changes, box, desk: { clear }, machines: machines.now, library: kept.library, lists: { again(machine) { shelf.again(machine); opened.again(machine); } } });
  const chats = createOpenChats({ wire, kept, feeds: opened.now });
  tidyDrafts(changes.now);
  const notes = native && createNotes({ native, prefs, wire, feeds: kept.feeds, phone });
  void machines.load().catch(() => {});
  return { machines, wire, kept, desk, view, acts, chats, box, pieces, fresh: createFresh({ said, send, machines: machines.now, desk, view, box, written: kept.written }), inbox: createInbox({ feeds: changes.now, desk, view }), waits: createWaits(changes.now), outcomes: createOutcomes(acts.outcome), opened, said, send, docs, knobs: knobsOf(docs), prefs, notes, made: createMade({ wire, machines: machines.now, shows: !!transport.pages }) };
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
export const useStanding = (machine: Pick<Machine, "id">) => useStore(useMine().wire.at(machine.id)?.standing ?? none, whole);
