// @ts-check
// Two machines introduced to each other by whoever may press at both: the desktop app, at a machine its window just
// paired with (desktop/lib/machine-group.js), and `filament machines add` (cli/group-tools.js). Each takes the other's
// introduction, so each lets the other in from then on; a machine removed before takes new keys first.
import { isMark, markOf } from "./keys.js";
import { cleanName } from "../machine.js";

/** How long a machine is waited on while it takes the other. */
export const JOIN_MS = 15_000;

/** @typedef {{ status: number, json: any }} Answer */
/** @typedef {(path: string, o?: { method?: string, body?: any, ms?: number }) => Promise<Answer>} Ask  a machine's admin API, a refusal answered and not thrown */

/** A refusal's words, as the machine said it: one line, cut. @param {Answer} r */
export const refusal = (r) => (r.json?.error ? cleanName(r.json.error, 300) : "") || `HTTP ${r.status}`;

/**
 * The machine at `there` made one of the person's (`own`), or a server they rent (`rented`), which the others open and
 * which opens none. → its mark; or why not, in words.
 * @param {{ here: Ask, there: Ask, as: "own" | "rented", name: string, mark: string, gone?: readonly string[] }} o
 *   `name` and `mark`: the machine there, as it says; `gone`: the marks of the machines this one knows as removed
 * @returns {Promise<{ ok: true, mark: string } | { ok: false, words: string }>}
 */
export async function introduce({ here, there, as, name, mark, gone = [] }) {
  /** @param {string} words @returns {{ ok: false, words: string }} */
  const no = (words) => ({ ok: false, words });
  if (!isMark(mark)) return no(`${name} did not say which machine it is: update Filament on it`);
  const who = await here("/group/introduction", { method: "POST", body: as === "rented" ? { to: mark } : {} });
  if (who.status !== 200) return no(`Not added: ${refusal(who)}`);
  // Known here as removed: it takes new keys before anything else, or hears it was removed while it is introduced.
  for (const renew of gone.includes(mark) ? [true] : [false, true]) {
    const joined = await there("/group/join", { method: "POST", body: { who: who.json, as, ...(renew ? { renew } : {}) }, ms: JOIN_MS });
    if (joined.status !== 200) return no(`${name} did not take this computer: ${refusal(joined)}`);
    // Its new keys give it another mark; else it is the one that was asked, whatever it says it is.
    const is = markOf(String(joined.json?.who?.key));
    if (!renew && is !== mark) return no(`Not added: ${name} said who another machine is, not who it is itself`);
    const taken = await here("/group/machines", { method: "POST", body: { who: joined.json.who, role: as }, ms: JOIN_MS });
    if (taken.status === 200) return { ok: true, mark: is };
    if (renew || taken.status !== 409 || !taken.json?.gone) return no(`${name} took this computer, and this one did not take ${name}: ${refusal(taken)}`);
  }
  return no(`Not added: ${name} is still known here as removed`);
}
