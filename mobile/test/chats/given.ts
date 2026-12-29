// The left bar's desk as the app makes it, of machines and feeds that a test holds in its hand.
import type { Machine } from "../../modules/filament-transport";
import { createDesk } from "../../src/chats/gather";
import { FIRST_VIEW, type View } from "../../src/chats/types";
import { MACHINES, sampleRows } from "../../src/sample/desk";
import type { Row } from "../../src/store/disk";
import type { Feed } from "../../src/store/feeds";
import type { Known } from "../../src/store/library";
import { createStore } from "../../src/store/store";
import type { Phone } from "../../src/wire/phone";

export const feedOf = (rows: readonly Row[], more: Partial<Feed> = {}): Feed => ({ rows: Object.fromEntries(rows.map((row) => [row.id, row])), version: "a.1", current: true, at: 0, ...more });
export const SPACES: Known = { spaces: [{ project: "launch-week", name: "Launch week" }], counts: { agents: 6, skills: 19, memory: 214, plugins: 3, artifacts: 47 }, countedAt: 1 };

export function given({ all = MACHINES, rows = sampleRows(Date.now(), 0), view: set = {} }: { all?: readonly Machine[]; rows?: Record<string, readonly Row[]>; view?: Partial<View> } = {}) {
  const machines = createStore<{ all: readonly Machine[] | null }>({ all });
  const feeds = createStore<{ by: Readonly<Record<string, Feed>> }>({ by: Object.fromEntries(Object.entries(rows).map(([id, one]) => [id, feedOf(one)])) });
  const library = createStore<{ by: Readonly<Record<string, Known>> }>({ by: { pc: SPACES } });
  const view = createStore<View>({ ...FIRST_VIEW, ...set });
  let sight = (_shown: boolean) => {};
  const phone: Phone = { touchedAt: () => 0, sight: (heard) => { sight = heard; heard(true); return () => {}; }, network: () => () => {} };
  const { desk, close } = createDesk({ machines, feeds, library, view, phone });
  return {
    desk, view, machines, feeds, library, close,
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
