// The app's lists over a real Filament on scratch data (test/transport/real.mjs), with what the person does to a chat.
import { rmSync } from "node:fs";
import { pieces } from "../composer/pieces";
import type { Machine } from "../../modules/filament-transport";
import { createActs } from "../../src/acts/acts";
import { createChanges } from "../../src/acts/changes";
import { createSend } from "../../src/acts/send";
import { createDesk } from "../../src/chats/gather";
import { keptView } from "../../src/chats/view";
import { movedBy } from "../../src/chat/open";
import { createOutbox } from "../../src/composer/outbox";
import { createInbox } from "../../src/inbox/gather";
import { createKept } from "../../src/store/kept";
import { createOpened } from "../../src/store/opened";
import { createShelf } from "../../src/store/shelf";
import { createStore } from "../../src/store/store";
import type { Phone } from "../../src/wire/phone";
import { createWire } from "../../src/wire/wire";
import { onDisk } from "../store/files";
import { filament } from "../wire/filament";
import { overNode } from "../wire/node";

const phone: Phone = { touchedAt: () => 0, sight: (heard) => (heard(true), () => {}), network: () => () => {} };
type Filament = Awaited<ReturnType<typeof filament>>;

/** The app paired with these, as one that does all or one that only looks. */
export async function app(there: readonly Filament[], code: "/code" | "/code-view" = "/code") {
  const net = overNode();
  const files = onDisk();
  const all: Machine[] = [];
  for (const one of there) all.push((await net.transport.pair("pair", one, await one.tell(code), "Galaxy")).machine!);
  const machines = createStore<{ all: readonly Machine[] | null }>({ all });
  const wire = createWire({ transport: net.transport, phone, tab: "phone" });
  const kept = createKept({ files, wire, machines, phone });
  const { view } = keptView(kept, machines);
  const shelf = createShelf({ wire, feeds: kept.feeds, view });
  const opened = createOpened({ wire, feeds: shelf.now, view });
  const changes = createChanges(opened.now);
  const { desk, clear, close } = createDesk({ machines, feeds: changes.now, library: kept.library, view, phone, lacks: shelf.lacks });
  const send = createSend({ wire, machines });
  const box = createOutbox({ written: kept.written, send, feeds: changes.now, moved: movedBy, pieces: pieces().here });
  const acts = createActs({ send, changes, box, desk: { clear }, machines, library: kept.library, lists: { again(machine) { shelf.again(machine); opened.again(machine); } } });
  wire.machines(all);
  // Lost this often in a row, a line waits longer each time before it opens itself again. The person's next press opens it at once: this is theirs.
  for (const { id } of all) {
    const line = wire.at(id)!;
    line.standing.subscribe(() => { if (line.standing.get().state === "off") setTimeout(() => void line.call("/api/spaces").catch(() => {}), 50); });
  }
  return {
    acts, desk, view, wire, send, net, machines, all, opened, kept, inbox: createInbox({ feeds: changes.now, desk, view }),
    /** A chat's row as the lists have it, what it is made of there, and as its machine's own feed has it. */
    row: (chain: string, machine = all[0]!.id) => desk.get().chats[`m:${machine}/chat:${chain}`],
    changed: (chain: string, machine = all[0]!.id) => changes.now.get().by[machine]?.rows[`chat:${chain}`],
    fed: (chain: string, machine = all[0]!.id) => kept.feeds.get().by[machine]?.rows[`chat:${chain}`],
    async close() {
      close();
      changes.close();
      opened.close();
      shelf.close();
      wire.close();
      await kept.close();
      rmSync(files.folder, { recursive: true, force: true });
    },
  };
}
export type App = Awaited<ReturnType<typeof app>>;
