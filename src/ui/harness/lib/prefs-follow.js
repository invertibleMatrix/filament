// @ts-check
// The person's preferences on every machine's page the desktop app shows (desktop/lib/page-keep.js): a size, a key or a
// switch set on one is so on this computer's page and on each other machine's, at once. In a browser there is no app to
// carry them: the page keeps its own.
import { FOLLOWED, prefs } from "../prefs.js";

/** @param {any} [bridge]  the app's */
export function followPrefs(bridge = /** @type {any} */ (globalThis).filamentMachines) {
  if (typeof bridge?.prefs !== "function" || typeof bridge.onPrefs !== "function") return;
  bridge.onPrefs((/** @type {Record<string, string | null>} */ values) => prefs.hear(values));
  bridge.prefs(prefs.rawOf(FOLLOWED), true);
  prefs.onChange((key, _value, heard) => void (!heard && FOLLOWED.includes(key) && bridge.prefs(prefs.rawOf([key]), false)));
}
