// @ts-check
// A pack Filament started with, as the rest of it reads one (app/provision.js loads it from its folder): where its
// settings ride the live configuration, the agent a chat the person starts opens with, and what its lock refuses.

/**
 * Where the live configuration carries the settings of the pack, flat, as `readLayer` (services/session-settings.js)
 * gives them: laid there by the configuration's store at each change, and by its name in no file, copy or page.
 */
export const PACK_LAYER = Symbol("filament.pack.settings");

/**
 * What a pack says of the agent chats run as: `agent`, the tag a chat the person starts opens with; `lock`, whether it
 * stays on that agent and its models (`true`), or on that agent with any model (`"agent"`).
 * @typedef {{ name: string, agent: string | null, lock: boolean | "agent" }} PackAgent
 */

/** What a pack's `lock` may say. @type {readonly unknown[]} */
export const PACK_LOCKS = Object.freeze([true, false, "agent"]);

/** The pack's agent and its lock, as a line of the log or the command line ends. @param {Pick<PackAgent, "lock">} pack */
export const lockWords = ({ lock }) => (lock === "agent" ? ", kept on it with any model" : lock ? ", the model picker locked to it" : "");

/**
 * The parts of the message box and its row a pack's `composer` may show, as `pack.json` names them: `commands`, the `+`
 * menu and the lists `/`, `@`, `#` and `$` open; `limits`, a subscription's; `ways`, the ⌄ beside Send while a turn runs;
 * `status`, Working and its step; `place`, the branch and what it changed.
 */
export const COMPOSER_PARTS = Object.freeze(["commands", "permissions", "limits", "context", "model", "effort", "ways", "status", "overview", "place", "speed", "cache", "cost"]);

/**
 * What a pack says of the message box, as the page reads it: `hides`, each part its `shows` leaves out, so one a later
 * Filament adds is not shown unasked; `words`, what an empty box says in a new chat, and `greeting`, what stands over it
 * there, each "" for Filament's own.
 * @typedef {{ hides: string[], words: string, greeting: string }} PackComposer
 */
/** @param {{ shows?: readonly string[], words?: string, greeting?: string }} v @returns {PackComposer} */
export const composerOf = (v) => ({ hides: v.shows ? COMPOSER_PARTS.filter((p) => !v.shows?.includes(p)) : [], words: v.words?.trim() ?? "", greeting: v.greeting?.trim() ?? "" });

/** What is wrong with a pack's `composer`, in words. @param {unknown} v @returns {string[]} */
export function composerProblems(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return ["composer is an object: { \"shows\": [parts], \"words\": \"…\", \"greeting\": \"…\" }"];
  const { shows, words, greeting, ...more } = /** @type {Record<string, any>} */ (v);
  const strange = Array.isArray(shows) ? shows.filter((p) => !COMPOSER_PARTS.includes(p)) : [];
  return [
    ...Object.keys(more).map((k) => `composer has no \`${k}\`: it takes shows, words and greeting`),
    ...(shows !== undefined && !Array.isArray(shows) ? ["composer's shows is a list of parts"] : []),
    ...strange.map((p) => `composer shows ${JSON.stringify(p)}, which is no part of the message box: ${COMPOSER_PARTS.join(", ")}`),
    ...Object.entries({ words, greeting }).filter(([, v]) => v !== undefined && (typeof v !== "string" || v.length > 120 || /[\r\n]/.test(v))).map(([k]) => `composer's ${k} ${k === "words" ? "are" : "is"} one line, up to 120 characters`),
  ];
}

/** A tag as compared. @param {unknown} v */
const bareTag = (v) => String(v ?? "").trim().replace(/^(@|agent\/)/, "").toLowerCase();

/**
 * Whether a chat the person starts with `flat`, its settings by their dotted names, opens on the pack's agent: where
 * they name none and no model either. Under the lock one that names a model alone does too: `lockProblem` judges it.
 * @param {PackAgent | null | undefined} pack @param {Record<string, any>} flat
 */
export const opensOnPack = (pack, flat) => !!pack?.agent && flat["model.meta"] === undefined && (pack.lock || !flat["model.name"]);

/**
 * Why a change of a chat's settings is refused by the pack's lock, or null: one that takes the chat off the pack's
 * agent, or onto a model that agent's card does not name (`models`; a card that names none takes any, as does a lock on
 * the agent alone).
 * @param {PackAgent | null | undefined} pack
 * @param {{ flat?: Record<string, any>, unset?: readonly unknown[], models?: readonly string[] }} change  `flat`: the change by its
 *   settings' dotted names, as its writer reads it
 * @returns {{ status: 403, message: string } | null}
 */
export function lockProblem(pack, { flat = {}, unset = [], models = [] }) {
  if (!pack?.lock || !pack.agent) return null;
  const { "model.meta": meta, "model.name": name } = flat;
  const off = unset.some((p) => p === "model" || p === "model.meta") || (meta !== undefined && bareTag(meta) !== pack.agent);
  const other = pack.lock !== "agent" && name != null && name !== "" && models.length > 0 && !models.includes(String(name).trim().replace(/^agent\//, ""));
  return off || other ? { status: 403, message: `The pack ${pack.name} keeps every chat on its agent \`@${pack.agent}\`${other && !off ? " and that agent's models" : ""}: this is not changed here.` } : null;
}
