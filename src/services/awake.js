// @ts-check
// Whether this machine is held awake: while chats work on it, as `server.awake` says — plugged in alone, on battery too,
// or never —, so that a turn, a sub-agent's or a copy to another machine is not cut by the system going to sleep for
// want of a person at it. Looked at twice a minute, more often than any system sleeps; asked of the system by one
// program that ends with Filament (adapters/tools/keep-awake.js) and let go a few minutes after the last work.
import { stateWords } from "../core/running-state.js";

/** How often it is looked at: the shortest time a system can be set to sleep after is a minute. */
export const LOOK_MS = 30_000;
/** How long it is held past the last work: another machine's agent thinks between two commands here, a person between two turns. */
export const LINGER_MS = 5 * 60_000;
/** A command of the background counts for this long: one still running then serves, and would hold it for ever. */
export const COMMAND_MS = 2 * 60 * 60_000;
/** What a chat has set itself to do this soon is work still. */
export const SOON_MS = 10 * 60_000;
/** On battery it is let go with less than this left, in %. */
export const LOW = 20;
/** How long what it runs on stands, where it has no battery. */
export const PLUGGED_MS = 10 * 60_000;
/** How long nothing is asked of a system that took no such ask. */
export const AGAIN_MS = 10 * 60_000;

/** @typedef {import("../core/running-state.js").Hold} Hold */
/** @typedef {import("../core/running-state.js").Timer} Timer */
/** @typedef {import("../core/ports.js").Power} Power */
/** @typedef {import("../core/ports.js").HeldAwake} Held */
/**
 * `held` while it is; else why it is not: nothing works (`idle`), it runs on battery (`battery`), on one all but empty
 * (`low`), its system took no such ask (`refused`), it is not to be (`off`). `work`: what works now, in words.
 * @typedef {{ state: "held" | "idle" | "battery" | "low" | "refused" | "off", work: string }} Awake
 */

/**
 * @param {{ mode: () => "power" | "always" | "off", work: () => { holds: readonly Hold[], next: Timer | null },
 *   system: { power: () => Promise<Power>, hold: () => Promise<Held> }, log?: (level: string, text: string) => void, now?: () => number }} o
 *   `work`: what works here, the person's own terminals left out
 */
export function createAwake({ mode, work, system, log = () => {}, now = Date.now }) {
  /** @type {Held | null} */
  let held = null;
  /** @type {Awake["state"]} */
  let state = "idle";
  /** What works, as last looked. @type {Hold[]} */
  let holds = [];
  let lastWork = -Infinity;
  /** @type {{ at: number, power: Power } | null} */
  let read = null;
  let refusedAt = -Infinity;
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;
  /** @type {Promise<void> | null} */
  let looking = null;

  const letGo = () => {
    held?.release();
    held = null;
  };
  const working = () => {
    const at = now();
    const { holds: all, next } = work();
    holds = all.filter((h) => h.kind !== "command" || h.since === null || at - h.since < COMMAND_MS);
    if (holds.length || ((next?.kind === "come-back" || next?.kind === "try-again") && next.at - at < SOON_MS)) lastWork = at;
    return at - lastWork < LINGER_MS;
  };
  const power = async () => {
    if (!read || read.power.battery !== null || now() - read.at >= PLUGGED_MS) read = { at: now(), power: await system.power() };
    return read.power;
  };
  /** Why it is not to be held now; null where it is. @returns {Promise<Exclude<Awake["state"], "held"> | null>} */
  const against = async () => {
    if (mode() === "off") return "off";
    if (!working()) return "idle";
    if (!held && now() - refusedAt < AGAIN_MS) return "refused";
    const { plugged, battery } = await power();
    if (plugged !== false) return null;
    return mode() !== "always" ? "battery" : battery !== null && battery < LOW ? "low" : null;
  };
  const look = async () => {
    const why = await against();
    if (!timer) return;
    if (why) {
      letGo();
      state = why;
      return;
    }
    if (!held) {
      const mine = await system.hold();
      if (!timer) return mine.release();
      held = mine;
      void mine.over.then((said) => {
        if (held !== mine) return;
        held = null;
        state = "refused";
        if (refusedAt === -Infinity) log("warn", `this machine may sleep while chats work: it could not be held awake (${said})`);
        refusedAt = now();
      });
    }
    state = "held";
  };
  /** Looked at now, or as the look under way ends; a look that fails lets it go, and the next one asks again. @returns {Promise<void>} */
  const soon = () =>
    (looking = (looking ?? Promise.resolve()).then(look).catch((e) => {
      letGo();
      log("warn", `whether this machine is held awake could not be told (${e?.message || e})`);
    }));

  return {
    start() {
      if (timer) return;
      timer = setInterval(() => void soon(), LOOK_MS);
      timer.unref?.();
    },
    /** What it is held by changed: `server.awake`. */
    look: () => (timer ? soon() : Promise.resolve()),
    /** @returns {Awake} */
    said: () => (mode() === "off" ? { state: "off", work: "" } : { state: state === "off" ? "idle" : state, work: stateWords({ holds, waits: [] }) }),
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
      letGo();
    },
  };
}
/** @typedef {ReturnType<typeof createAwake>} AwakeKeeper */
