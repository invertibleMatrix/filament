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
 * stays on that agent and its models.
 * @typedef {{ name: string, agent: string | null, lock: boolean }} PackAgent
 */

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
 * agent, or onto a model that agent's card does not name (`models`; a card that names none takes any).
 * @param {PackAgent | null | undefined} pack
 * @param {{ flat?: Record<string, any>, unset?: readonly unknown[], models?: readonly string[] }} change  `flat`: the change by its
 *   settings' dotted names, as its writer reads it
 * @returns {{ status: 403, message: string } | null}
 */
export function lockProblem(pack, { flat = {}, unset = [], models = [] }) {
  if (!pack?.lock || !pack.agent) return null;
  const { "model.meta": meta, "model.name": name } = flat;
  const off = unset.some((p) => p === "model" || p === "model.meta") || (meta !== undefined && bareTag(meta) !== pack.agent);
  const other = name != null && name !== "" && models.length > 0 && !models.includes(String(name).trim());
  return off || other ? { status: 403, message: `The pack ${pack.name} keeps every chat on its agent \`@${pack.agent}\`${other && !off ? " and that agent's models" : ""}: this is not changed here.` } : null;
}
