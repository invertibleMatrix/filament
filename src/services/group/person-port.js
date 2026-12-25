// @ts-check
// The person's key as the desktop app hands it to the Filament it starts (one group of machines, 12-25): over its
// utility process's port, beside the key its presses carry (http/guards.js `hearPressKey`) — never an environment
// variable, a file or a request, which other programs of the person's could read. The app may hand another later: the
// one it kept speaks for a machine since removed (services/group/index.js `takePerson`). Listened for as this file
// loads, with the server's, so the port's first words are heard.

/** @typedef {{ on: (event: "message", fn: (e: any) => void) => unknown, postMessage?: (m: unknown) => void }} Port */

let kept = "";
/** @type {Set<(key: string) => void>} */
const heard = new Set();
/** @param {Port | undefined} port */
export function hearPersonKey(port) {
  if (typeof port?.on !== "function") return;
  port.on("message", (e) => {
    const key = e?.data?.personKey;
    if (typeof key !== "string" || !key) return;
    kept = key;
    for (const fn of [...heard]) fn(key);
  });
}
/** Each key the app hands, the one handed already at once. @param {(key: string) => void} fn @returns {() => void} */
export function onPersonKey(fn) {
  heard.add(fn);
  if (kept) fn(kept);
  return () => void heard.delete(fn);
}
/** The app told that the person's machines are others now: its window follows them (desktop/lib/machine-group.js). @param {Port | undefined} [port] */
export const sayGroupMoved = (port = /** @type {any} */ (process).parentPort) => port?.postMessage?.({ groupMoved: true });
/** The app asked for another key: the others know the one it keeps as a removed machine's. Nothing where no app runs this Filament. @param {Port | undefined} [port] */
export const wantPersonKey = (port = /** @type {any} */ (process).parentPort) => port?.postMessage?.({ personKey: "another" });
hearPersonKey(/** @type {any} */ (process).parentPort);
