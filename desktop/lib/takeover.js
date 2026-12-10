// @ts-check
// The app takes over the Filament the JetBrains plugin runs on its data folder (the owner's of 12-11: "a lot of users
// might just come to full desktop gui after experiencing the filament in jetbrains so that process must not break
// them"). The plugin installs Filament's server build and starts it (FILAMENT_SUPERVISOR=plugin); once the app is
// installed, the app runs Filament — its updates, its key, its tray. Found at the app's launch, or at a look while it is
// attached, that Filament is asked to stop once no turn runs, again while one does; the app starts its own as soon as
// that one has ended (its port free, its start lock let go), on the same data folder: the same chats, settings and keys.
// One newer than the app is left running, the app attached to it, until the app's own update reaches it. Plain Node:
// no Electron here.
import { newerVersion } from "../../src/core/util.js";

/** How often a Filament that would not stop yet — a turn runs — is asked again; and how long one that said it stops may take to end before it is asked again. */
export const TAKEOVER_ASK_MS = 30_000;

/**
 * Whether the app takes over the Filament it found on its port: the JetBrains plugin's, on its own data folder (start.js
 * `foundAt` refuses another folder's), and no newer than the app.
 * @param {import("./start.js").Found} found @param {string} appVersion
 */
export const takesOver = (found, appVersion) => found.kind === "attach" && found.supervisor === "plugin" && !newerVersion(found.version, appVersion);

/**
 * The takeover, a step at each of the app's looks (main.js `look`): the plugin's Filament asked to stop once idle —
 * asked again every TAKEOVER_ASK_MS while a turn runs, or where it said it stops and still has not ended —, then, once
 * it has ended, the app's own started.
 * @param {{ ask: (path: string, init?: RequestInit) => Promise<Response>, ended: () => Promise<boolean>, start: () => void, log: (line: string) => void, now?: () => number }} o
 *   `ask`: the app's call to its Filament, with the owner key; `ended`: that Filament's port free and its start lock let go
 * @returns {{ step: () => Promise<"asked" | "busy" | "waits" | "started" | "idle"> }}
 */
export function createTakeover({ ask, ended, start, log, now = Date.now }) {
  /** When it was last asked to stop; 0 before the first ask. */
  let asked = 0;
  /** Whether it said it stops, and is waited for to end. */
  let stopping = false;
  /** Whether a turn it ran was said: once, in the log. */
  let saidBusy = false;
  return {
    async step() {
      if (stopping) {
        if (await ended()) {
          stopping = false;
          log("the JetBrains plugin's Filament has ended: the app starts its own on the same data folder");
          start();
          return "started";
        }
        if (now() - asked < TAKEOVER_ASK_MS) return "waits";
        // Still not ended: started again meanwhile, or slow to end. Asked again.
        stopping = false;
      }
      if (asked && now() - asked < TAKEOVER_ASK_MS) return "idle";
      asked = now();
      const r = await ask("/api/shutdown", { method: "POST", body: JSON.stringify({ ifIdle: true }) }).catch(() => null);
      if (r?.ok) {
        stopping = true;
        log("asked the JetBrains plugin's Filament to stop once idle: the app runs Filament from now on");
        return "asked";
      }
      if (r?.status === 409) {
        if (!saidBusy) log("the JetBrains plugin's Filament runs a turn: it is asked again once that ends");
        saidBusy = true;
        return "busy";
      }
      return "idle";
    },
  };
}
