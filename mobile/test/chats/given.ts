// The left bar's desk as the app makes it, of machines and feeds that a test holds in its hand.
import type { Machine } from "../../modules/filament-transport";
import type { moveTargets } from "../../../src/ui/harness/lib/project-move.js";
import type { ProjectAt } from "../../src/acts/acts";
import { createChanges } from "../../src/acts/changes";
import type { Acts } from "../../src/chats/desk";
import { createDesk } from "../../src/chats/gather";
import { FIRST_VIEW, type View } from "../../src/chats/types";
import { MACHINES, sampleRows } from "../../src/sample/desk";
import { createInbox } from "../../src/inbox/gather";
import type { Row } from "../../src/store/disk";
import type { Feed } from "../../src/store/feeds";
import type { Known } from "../../src/store/library";
import type { Lacks } from "../../src/store/shelf";
import { createStore, derive } from "../../src/store/store";
import type { Phone } from "../../src/wire/phone";

export const fakeActs = () => ({
  about: jest.fn(() => ABOUT), pin: jest.fn(), archive: jest.fn(), unread: jest.fn(), clearDone: jest.fn(), projects: jest.fn((): ProjectAt[] => []), inProject: jest.fn(), ask: jest.fn(),
  seen: jest.fn(), agent: jest.fn(), agents: jest.fn(), askSaved: jest.fn(async () => {}), artifact: jest.fn(), browser: jest.fn(), changes: jest.fn(), files: jest.fn(), plan: jest.fn(), threads: jest.fn(), terminal: jest.fn(), write: jest.fn(), drawing: jest.fn(), answer: jest.fn(), always: jest.fn(), keep: jest.fn(async () => {}), offer: jest.fn(), left: jest.fn(async () => null), worker: jest.fn(async () => { throw new Error("No."); }), again: jest.fn(async () => {}), goOn: jest.fn(async () => {}), reset: jest.fn(async () => true), forkAt: jest.fn(), copy: jest.fn(),
}) satisfies Acts;
/** What the acts say of a chat that nothing stands in the way of. */
export const ABOUT = { folder: "C:/work", away: "", noChild: null as string | null, viewOnly: false, threads: false, led: false, row: { native: true, project: "p", cwd: "C:/work" } as Record<string, any>, targets: [] as ReturnType<typeof moveTargets> };
export const feedOf = (rows: readonly Row[], more: Partial<Feed> = {}): Feed => ({ rows: Object.fromEntries(rows.map((row) => [row.id, row])), version: "a.1", current: true, at: 0, ...more });
export const SPACES: Known = { spaces: [{ project: "launch-week", name: "Launch week" }], counts: { agents: 6, skills: 19, memory: 214, plugins: 3, artifacts: 47 }, countedAt: 1 };

export function given({ all = MACHINES, rows = sampleRows(Date.now(), 0), view: set = {} }: { all?: readonly Machine[]; rows?: Record<string, readonly Row[]>; view?: Partial<View> } = {}) {
  const machines = createStore<{ all: readonly Machine[] | null }>({ all });
  const feeds = createStore<{ by: Readonly<Record<string, Feed>> }>({ by: Object.fromEntries(Object.entries(rows).map(([id, one]) => [id, feedOf(one)])) });
  const library = createStore<{ by: Readonly<Record<string, Known>> }>({ by: { pc: SPACES } });
  const view = createStore<View>({ ...FIRST_VIEW, ...set });
  let sight = (_shown: boolean) => {};
  const phone: Phone = { touchedAt: () => 0, sight: (heard) => { sight = heard; heard(true); return () => {}; }, network: () => () => {} };
  const changes = createChanges(feeds);
  const lacks = createStore<{ by: Readonly<Record<string, Lacks>> }>({ by: {} });
  const { desk, clear, close } = createDesk({ machines, feeds: changes.now, library, view, phone, lacks: derive([lacks], () => lacks.get().by) });
  return {
    inbox: createInbox({ feeds: changes.now, desk, view }),
    desk, clear, view, machines, feeds, changes, library, lacks,
    close() {
      close();
      changes.close();
    },
    sight: (shown: boolean) => sight(shown),
    /** A machine's feed says these rows anew, and lets go of those. */
    say(machine: string, changed: readonly (Partial<Row> & { id: string })[], gone: readonly string[] = []) {
      feeds.set(({ by }) => {
        const next = { ...by[machine]!.rows };
        for (const id of gone) delete next[id];
        for (const row of changed) next[row.id] = { ...next[row.id], ...row };
        return { by: { ...by, [machine]: { ...by[machine]!, rows: next } } };
      });
    },
    stand: (machine: string, current: boolean) => feeds.set(({ by }) => ({ by: { ...by, [machine]: { ...by[machine]!, current } } })),
  };
}
