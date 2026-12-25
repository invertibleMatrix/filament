// @ts-check
// This computer about to sleep, and awake again, as the desktop app hears it from the system and says it to the
// Filament it runs, over its utility process's port. Nobody says it to one no app runs.

/** @typedef {"suspend" | "resume"} PowerMove */

/** @param {(move: PowerMove) => void} fn @param {import("./group/person-port.js").Port | undefined} [port] */
export function onPower(fn, port = /** @type {any} */ (process).parentPort) {
  port?.on?.("message", (e) => {
    const move = e?.data?.power;
    if (move === "suspend" || move === "resume") fn(move);
  });
}
