// @ts-check
// An agent's traits for the parity program: what its own program does with what Filament sends it, recorded by live
// probes (scripts/parity-probe.mjs) per agent and version in test/fixtures/agent-traits/<agent>@<version>.json, never
// assumed. The conformance harness plays an agent from them; the score of an agent is read against them.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const TRAITS_DIR = fileURLToPath(new URL("../../../test/fixtures/agent-traits/", import.meta.url));

/**
 * What a probe records as a code word's sender where the word reached the model and it named no sender: nothing of
 * who it read the word as, which a reading of the trait takes as unprobed (harness.js `readingOf`).
 */
export const SENDER_NOT_SAID = "reached, sender not said";

/**
 * @typedef {{ value: unknown, probe: string, seen?: string, at?: string }} Trait
 * @typedef {{ agent: string, version: string, model: string, probedAt: string, traits: Record<string, Trait> }} TraitRecord
 */

/** Compares dotted versions as numbers ("0.93.0" < "0.110.0"). @param {string} a @param {string} b */
export function versionOrder(a, b) {
  const pa = String(a).split(/[.-]/).map((x) => Number(x) || 0);
  const pb = String(b).split(/[.-]/).map((x) => Number(x) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

/**
 * Every record kept for an agent, oldest version first.
 * @param {string} agent
 * @param {string} [dir]
 * @returns {TraitRecord[]}
 */
export function recordsOf(agent, dir = TRAITS_DIR) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.startsWith(`${agent}@`) && f.endsWith(".json"))
    .map((f) => /** @type {TraitRecord} */ (JSON.parse(readFileSync(join(dir, f), "utf8"))))
    .sort((a, b) => versionOrder(a.version, b.version));
}

/**
 * An agent's traits at a version: the record for that version, else the newest kept below it (a trait holds until a
 * probe of a later version says otherwise), else null.
 * @param {string} agent
 * @param {string} [version] Left out: the newest kept.
 * @param {string} [dir]
 * @returns {TraitRecord | null}
 */
export function traitsOf(agent, version, dir = TRAITS_DIR) {
  const all = recordsOf(agent, dir);
  if (!version) return all[all.length - 1] || null;
  const upTo = all.filter((r) => versionOrder(r.version, version) <= 0);
  return upTo[upTo.length - 1] || null;
}

/**
 * One trait's value, or `fallback` where no probe recorded it.
 * @param {TraitRecord | null} record
 * @param {string} name
 * @param {unknown} [fallback]
 */
export function trait(record, name, fallback = undefined) {
  const t = record?.traits?.[name];
  return t ? t.value : fallback;
}
