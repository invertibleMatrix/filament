// @ts-check
// Filament's checks that just passed: while what they ran on is the same, one counts again without running. Held in
// memory alone: a restart runs each again.

/** How long a pass counts: past it, what a check reads besides the files may have moved. */
export const COUNTS_MS = 30 * 60_000;
const KEPT_KEYS = 50;
const KEPT_OUTPUT = 8_000;

/**
 * @typedef {{ at: number, ms: number, output: string, after: string[] }} Pass  `after`: the commands before it in its copy
 * @typedef {{ command: string, after: string[], settled: Promise<void>, settle: () => void }} Going
 * @typedef {object} Taken
 * @property {string[]} run  the commands to run, in order
 * @property {import("./check.js").CheckRun[]} counted  the ones after them, which count as they passed
 * @property {(r: import("./check.js").CheckRun) => void} ran  one of `run` ended
 * @property {() => void} end  none of `run` runs any more
 */

/** @param {{ now?: () => number }} [o] */
export function createPassedChecks({ now = Date.now } = {}) {
  /** @type {Map<string, Map<string, Pass>>} */
  const passed = new Map();
  /** The commands under way, by what they run on. @type {Map<string, Set<Going>>} */
  const going = new Map();

  /** Whether every command `after` names comes before `list[i]`. @param {string[]} after @param {string[]} list @param {number} i */
  const inPlace = (after, list, i) => after.every((c) => list.slice(0, i).includes(c));
  /** @param {string} key @param {string[]} list @param {number} i */
  const passOf = (key, list, i) => {
    const p = passed.get(key)?.get(list[i]);
    return p && now() - p.at <= COUNTS_MS && inPlace(p.after, list, i) ? p : null;
  };
  /** @param {string} key @param {import("./check.js").CheckRun} r @param {string[]} after */
  const keep = (key, r, after) => {
    const of = passed.get(key) || new Map();
    if (r.exit === 0 && !r.stopped && !r.first) of.set(r.command, { at: now(), ms: r.ms, output: r.output.slice(-KEPT_OUTPUT), after });
    else if (!r.stopped) of.delete(r.command);
    passed.delete(key);
    if (of.size) passed.set(key, of);
    for (const old of passed.keys()) {
      if (passed.size <= KEPT_KEYS) break;
      passed.delete(old);
    }
  };

  /**
   * What of a check's commands runs, and what counts: those at its end that passed on the same files. One before a
   * command that must run is run too, which may need what it builds. The same command under way on the same files is
   * waited for, unless `signal` stops it.
   * @param {string | null} key  what the check runs on; null where that cannot be told, and everything runs
   * @param {readonly string[]} commands @param {AbortSignal} signal @returns {Promise<Taken>}
   */
  const take = async (key, commands, signal) => {
    const list = [...commands];
    if (key === null) return { run: list, counted: [], ran() {}, end() {} };
    /** @type {Pass[]} */
    let counting = [];
    let from = list.length;
    for (;;) {
      counting = [];
      from = list.length;
      for (let p; from > 0 && (p = passOf(key, list, from - 1)); from--) counting.unshift(p);
      const last = from - 1;
      const same = last < 0 || signal.aborted ? null : [...(going.get(key) || [])].find((g) => g.command === list[last] && inPlace(g.after, list, last));
      if (!same) break;
      await Promise.race([same.settled, new Promise((done) => signal.addEventListener("abort", done, { once: true }))]);
    }
    const counted = counting.map((p, i) => ({ command: list[from + i], exit: 0, ms: p.ms, output: p.output, stopped: false, first: null, ago: now() - p.at }));
    const under = going.get(key) || new Set();
    const mine = list.slice(0, from).map((command, i) => {
      let settle = () => {};
      /** @type {Promise<void>} */
      const settled = new Promise((done) => (settle = done));
      return { command, after: list.slice(0, i), settled, settle };
    });
    for (const m of mine) under.add(m);
    if (under.size) going.set(key, under);
    /** @param {Going} m */
    const over = (m) => {
      under.delete(m);
      if (!under.size && going.get(key) === under) going.delete(key);
      m.settle();
    };
    return {
      run: list.slice(0, from),
      counted,
      ran(r) {
        const m = mine.find((x) => x.command === r.command && under.has(x));
        if (!m) return;
        keep(key, r, m.after);
        over(m);
      },
      end() {
        for (const m of mine) if (under.has(m)) over(m);
      },
    };
  };
  return { take };
}
