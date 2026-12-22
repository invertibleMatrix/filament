// @ts-check
// How fast a turn's model writes, one figure for the composer's gauge and the tray: what the provider counted each
// model call wrote, over the time it was writing (the run's `round-written`), averaged over the newest minute of
// writing. The stream shows about a seventh of what a coding agent's model writes — its thinking and its calls' input
// go unseen — so a call that will be counted is never rated on it; only an agent that says no counts is
// (services/records.js `writingRate`). The figure goes on the turn's run as `speed`: as a call is counted, and as the
// next one's progress is said, so the gauge knows the model still writes.
import { writingRate } from "../services/records.js";

/** How much of the newest writing the figure averages (ms), and the least it is said on. */
const SPAN_MS = 60_000;
const LEAST_MS = 2000;

/**
 * @param {{ getRun: (id: string) => { endedAt?: number | null } | null }} runs  the run log
 * @param {{ publish: (topic: string, payload: any) => void, subscribe: (topic: string, fn: (payload: any, entry: any) => void) => () => void }} events
 */
export function createLiveSpeed(runs, events) {
  /** Each open run's newest counted calls. @type {Map<string, { output: number, ms: number }[]>} */
  const counted = new Map();
  /** @param {string} id */
  const rateOf = (id) => {
    const calls = counted.get(id) || [];
    const ms = calls.reduce((n, c) => n + c.ms, 0);
    return ms >= LEAST_MS ? Math.round((calls.reduce((n, c) => n + c.output, 0) / (ms / 1000)) * 10) / 10 : null;
  };
  /** @param {string} id @param {number | null} tps */
  const say = (id, tps) => {
    const run = tps ? runs.getRun(id) : null;
    if (run && run.endedAt == null) events.publish(`run:${id}`, { type: "speed", tps });
  };
  const off = events.subscribe("*", (e, entry) => {
    if (e?.type !== "round-written" && e?.type !== "run-end") return;
    const topic = String(entry?.topic || "");
    if (!topic.startsWith("run:")) return;
    const id = topic.slice(4);
    if (e.type === "run-end") return void counted.delete(id);
    if (!(e.output > 0) || !(e.ms > 0)) return;
    const calls = counted.get(id) || [];
    calls.push({ output: e.output, ms: e.ms });
    while (calls.length > 1 && calls.slice(1).reduce((n, c) => n + c.ms, 0) >= SPAN_MS) calls.shift();
    counted.set(id, calls);
    say(id, rateOf(id));
  });
  return {
    /** The speed of the turn a request in flight is of: null until one of its calls is counted. @param {any} rec */
    of: (rec) => (rec.agentOf || rec._counts ? rateOf(String(rec.agentOf || rec.id)) : writingRate(rec._writing)),
    /** Hears the records' events. @param {any} ev */
    heard(ev) {
      if (ev?.type === "progress" && ev.record) say(String(ev.record.agentOf || ev.record.id || ""), Number(ev.tps) || null);
    },
    off,
  };
}
