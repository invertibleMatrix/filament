// @ts-check
// How loaded each machine of the window is while someone looks: its Filament asked every few seconds (GET
// /machine/load), read into gauges (services/machines/gauges.js) for the machines menu and Settings › Machines. Nothing is
// asked while neither shows. A figure is shown while it is new: a machine that stopped answering has none, never its last.
import { gaugesOf, readLoad } from "../../src/services/machines/gauges.js";

/** How often a machine looked at is asked. */
export const LOOK_MS = 3000;
/** How long a page that asks waits for them all: one that is slow has no figure yet, and holds back no other's. */
export const READ_MS = 1500;
/** How long an answer is shown for: past it, it says how loaded the machine was, not how loaded it is. */
export const NEW_MS = 10_000;
/** What a Filament from before GET /machine/load is said to need. */
export const OLD_WORDS = "Update Filament there to see its load";

/**
 * `system`: "" where it was never said; `gauges`: null while no answer is new; `words`: why there will be none.
 * @typedef {{ system: string, gauges: import("../../src/services/machines/gauges.js").Gauge[] | null, words: string }} LoadView
 */

/**
 * @param {{ ask: (id: string) => Promise<{ load: any } | { old: true } | null>, now?: () => number, readMs?: number, every?: typeof setInterval, stopEvery?: typeof clearInterval }} o
 *   `ask`: a machine's answer; `old`, its Filament has none to give; null, it did not answer;
 *   `now`: the time that passes, which no clock set anew moves
 */
export function createLoads({ ask, now = () => performance.now(), readMs = READ_MS, every = setInterval, stopEvery = clearInterval }) {
  /** Each machine's last answer. @type {Map<string, LoadView & { at: number }>} */
  const last = new Map();
  /** Each one's ask on its way: whoever looks meanwhile waits for it. @type {Map<string, Promise<void>>} */
  const asking = new Map();

  /** @param {string} id @returns {LoadView} */
  const of = (id) => {
    const l = last.get(id);
    return { system: l?.system ?? "", gauges: l && now() - l.at < NEW_MS ? l.gauges : null, words: l?.words ?? "" };
  };
  /** @param {string} id */
  const look = (id) => {
    const under = asking.get(id);
    if (under) return under;
    const p = Promise.resolve(ask(id))
      .catch(() => null)
      .then((r) => {
        const load = r && "load" in r ? readLoad(r.load) : null;
        last.set(id, { at: now(), system: load?.system || last.get(id)?.system || "", gauges: load ? gaugesOf(load) : null, words: r && "old" in r ? OLD_WORDS : "" });
      })
      .finally(() => void asking.delete(id));
    asking.set(id, p);
    return p;
  };

  return {
    /** A machine's load as it is known now. */
    of,
    /** These machines asked now, each by its id once all answered or did not, or `readMs` passed. @param {readonly string[]} ids @returns {Promise<Record<string, LoadView>>} */
    async read(ids) {
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let timer;
      await Promise.race([Promise.all(ids.map(look)), new Promise((r) => (timer = setTimeout(r, readMs)))]);
      clearTimeout(timer);
      return Object.fromEntries(ids.map((id) => [id, of(id)]));
    },
    /**
     * The machines asked now and every `LOOK_MS`, `landed` called as each answers — one that is slow holds back no
     * other —, until the function given back is called. @param {() => readonly string[]} ids @param {() => void} landed
     */
    watch(ids, landed) {
      let over = false;
      const all = () => {
        for (const id of ids()) void look(id).then(() => void (!over && landed()));
      };
      all();
      const timer = every(all, LOOK_MS);
      return () => {
        over = true;
        stopEvery(timer);
      };
    },
  };
}
