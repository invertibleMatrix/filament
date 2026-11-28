// @ts-check
// An agent's traits for the parity program: what its own program does with what Filament sends it, recorded by live
// probes (scripts/parity-probe.mjs) per agent and version in test/fixtures/agent-traits/<agent>@<version>.json, never
// assumed. The conformance harness plays an agent from them; the score of an agent is read against them. Pure: which of
// an agent's records holds at a version, and one trait's value; the harness reads the records from disk
// (test/parity/records.js).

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
 * Which of an agent's records holds at a version: the record for that version, else the newest kept below it (a trait
 * holds until a probe of a later version says otherwise), else null.
 * @template {{ version: string }} R  a record, or anything kept by version as records are (core/tool-limits.js)
 * @param {readonly R[]} records  oldest version first
 * @param {string} [version] Left out: the newest kept.
 * @returns {R | null}
 */
export function recordAt(records, version) {
  if (!version) return records[records.length - 1] || null;
  const upTo = records.filter((r) => versionOrder(r.version, version) <= 0);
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
