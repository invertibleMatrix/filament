// @ts-check
// The way to a phone for a machine with no push key of its own: Filament's relay (push.filamentdev.com), which holds the
// key the App Store's app is signed by. It is handed where Apple finds the phone and the note as index.js sealed it, which
// neither it nor Apple can read, and answers what Apple said. What it shows where a phone can't open a note is its own.
import { saidOf } from "./apns.js";

const RELAY_URL = "https://push.filamentdev.com/v1/note";
/** The Apple team Filament's own app is signed by, and the app's names: of no other may the relay tell a phone. */
const APP_TEAM = "P35FZH78FU";
const APP = /^com\.filamentdev\.mobile(?:\.dev)?$/;
const AGAIN_MS = 3000;
const ANSWER_MS = 20_000;

/** @param {{ url?: string, fetchImpl?: typeof fetch, againMs?: number }} [o] */
export function createRelay({ url = RELAY_URL, fetchImpl = fetch, againMs = AGAIN_MS } = {}) {
  return {
    /** Whether a phone's app is one the relay carries notes to. @param {{ team: string, topic: string }} phone */
    serves: ({ team, topic }) => team === APP_TEAM && APP.test(topic),
    /** @param {import("./apns.js").ApnsNote} note @returns {Promise<import("./apns.js").ApnsSaid>} */
    async send({ token, env, topic, kind, collapse, until, payload }) {
      const { k, n } = JSON.parse(payload);
      const body = JSON.stringify({ token, env, topic, kind, collapse, until, k, n });
      for (let again = false; ; again = true) {
        let why = "";
        let busy = true;
        try {
          const r = await fetchImpl(url, { method: "POST", headers: { "content-type": "application/json" }, body, redirect: "error", signal: AbortSignal.timeout(ANSWER_MS) });
          const said = /** @type {any} */ (await r.json().catch(() => null));
          if (r.status === 200 && Number.isInteger(said?.status)) {
            const of = saidOf(said.status, String(said.reason || ""));
            // The relay's key is the app maker's to mend, not this person's.
            if (of.key) return { ok: false, why: "Filament's notification relay can't reach Apple just now" };
            if (!of.again) return of;
            why = of.why;
          } else {
            why = `Filament's notification relay did not take it (${String(said?.why || r.status)})`;
            busy = r.status >= 500;
          }
        } catch (/** @type {any} */ e) {
          why = `Filament's notification relay was not reached (${e?.cause?.code || e?.name || e})`;
        }
        if (again || !busy) return { ok: false, why };
        await new Promise((go) => setTimeout(go, againMs).unref());
      }
    },
  };
}
/** @typedef {ReturnType<typeof createRelay>} Relay */
