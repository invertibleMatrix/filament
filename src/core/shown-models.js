// @ts-check
// Pure: which of the models an upstream lists the pickers leave out. The names the person took out (`hiddenModels`)
// and, on a coding agent's account whose list the person changed, the models that came since: a list someone chose from
// stays what they chose, and a new model waits in Settings › Coding agents, marked New, until they tick it (the owner's
// of 12-25). `knownModels` says which came since: every name the account's list held when the person last changed it.
import { parseVariant } from "./model-variant.js";
import { isAgentUpstream } from "./schema.js";

/** @param {unknown} s */
const low = (s) => String(s ?? "").toLowerCase();

/**
 * Whether two names of one list are one model on two settings (gpt-6-sol and gpt-6-sol-max), as model-families.js folds
 * them: an effort word is a setting only where the model is listed under two of them, so qwen3-max is no qwen3.
 * @param {ReturnType<typeof parseVariant>} of @param {ReturnType<typeof parseVariant>[]} kin
 */
const isSetting = (of, kin) => kin.length > 0 && (!of.effort || new Set([of, ...kin].map((v) => v.effort).filter(Boolean)).size >= 2);

/**
 * Why the pickers leave out a model an upstream lists: "hidden", the person took it out; "new", it came since they last
 * changed the list; null, they offer it. A new level of a model the list held goes as that model does. The names typed
 * on the upstream are the person's own, so never new.
 * @param {any} up  an upstream's entry, or null
 * @returns {(name: unknown) => "hidden" | "new" | null}
 */
export function leftOutOf(up) {
  const hidden = new Set((up?.hiddenModels || []).map(low));
  const known = isAgentUpstream(up) && hidden.size ? (up.knownModels || []).map(low) : [];
  if (!known.length) return (name) => (hidden.has(low(name)) ? "hidden" : null);
  const seen = new Set([...known, ...(up.models || []).map(low)]);
  /** @type {Map<string, { name: string, variant: ReturnType<typeof parseVariant> }[]>} */
  const byModel = new Map();
  for (const name of seen) {
    const variant = parseVariant(name);
    byModel.set(variant.base, [...(byModel.get(variant.base) || []), { name, variant }]);
  }
  return (name) => {
    const n = low(name);
    if (hidden.has(n)) return "hidden";
    if (seen.has(n)) return null;
    const variant = parseVariant(n);
    const kin = byModel.get(variant.base) || [];
    if (!isSetting(variant, kin.map((k) => k.variant))) return "new";
    return kin.every((k) => hidden.has(k.name)) ? "hidden" : null;
  };
}

/**
 * The two lists after the person says which models an account leaves out: what it lists by now is known from here on, and
 * a list that leaves nothing out follows its agent again, new models with it. `listed`: the names its agent lists, or
 * null while it was never asked.
 * @param {any} up @param {string[]} hiddenModels @param {readonly string[] | null | undefined} listed
 * @returns {{ hiddenModels: string[], knownModels: string[] }}
 */
export function leaveOut(up, hiddenModels, listed) {
  return { hiddenModels, knownModels: hiddenModels.length ? [...new Set([...(up?.knownModels || []), ...(listed || [])].map(String))] : [] };
}

/**
 * What an account's list held (`knownModels`) once the person takes names they typed off it: one its agent lists itself is
 * no new model by that, it stays as they had it.
 * @param {any} up  as it was @param {readonly string[]} models  the typed names that are left @param {readonly string[] | null | undefined} listed
 * @returns {string[]}
 */
export function knownWithout(up, models, listed) {
  const known = up?.knownModels || [];
  if (!known.length) return known;
  const left = new Set(models.map(low));
  const off = new Set((up.models || []).map(low).filter((/** @type {string} */ n) => !left.has(n)));
  return [...new Set([...known, ...(listed || []).filter((n) => off.has(low(n)))])];
}
