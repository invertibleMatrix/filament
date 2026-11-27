// @ts-check
// The system's clock for Filament's wake timers (core/ports.js `WakeClock`): a chat's come-back and its idle check-in
// wait on it, and the start reads it to arm a kept one again.

/**
 * `Date.now` and Node's timers, each read as it is called (a test's mocked timers stand in for them), a timer unref'd
 * so a wait holds no process open.
 * @type {import("../../core/ports.js").WakeClock}
 */
export const SYSTEM_WAKE_CLOCK = Object.freeze({
  now: () => Date.now(),
  setTimeout: (fn, ms) => {
    const t = setTimeout(fn, ms);
    t.unref?.();
    return t;
  },
  clearTimeout: (t) => clearTimeout(/** @type {ReturnType<typeof setTimeout>} */ (t)),
});
