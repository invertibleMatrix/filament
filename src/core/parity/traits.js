// @ts-check
// An agent's traits for the parity program: what its own program does with what Filament sends it, recorded by live
// probes (scripts/parity-probe.mjs) per agent and version in test/fixtures/agent-traits/<agent>@<version>.json, never
// assumed. The conformance harness plays an agent from them; the score of an agent is read against them. Pure: which of
// an agent's records holds at a version, one trait's value, and a record fit to keep (no folder of the machine probed
// on); the harness reads the records from disk (test/parity/records.js).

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

/**
 * A record fit to keep, which names no folder of the machine it was probed on: each of `places` (a folder and the
 * label it is written as) is written as its label wherever a trait's words, values or keys name it, spelled any way an
 * agent's words give a path — its own separators or the other kind, escaped once or more inside JSON, in a file URL,
 * from a shell's `/c/` drive, or flattened into one folder's name (Claude Code and Cursor name a project's folder after
 * its path: `C--Users-…`, `C-Users-…`). The longest first, so a folder inside another keeps its own label.
 * @template {{ traits: Record<string, unknown> }} R
 * @param {R} record @param {readonly (readonly [string, string])[]} places
 * @returns {R}
 */
export function withoutPlaces(record, places) {
  const each = places
    .filter(([at]) => /[\p{L}\p{N}]/u.test(at))
    .sort((a, b) => b[0].length - a[0].length)
    .map(([at, label]) => /** @type {const} */ ([placeOf(at), label]));
  /** @param {unknown} v @returns {unknown} */
  const scrub = (v) => {
    if (typeof v === "string") return each.reduce((s, [at, label]) => s.replace(at, () => label), v);
    if (Array.isArray(v)) return v.map(scrub);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [scrub(k), scrub(x)]));
    return v;
  };
  return { ...record, traits: /** @type {R["traits"]} */ (scrub(record.traits)) };
}

/**
 * A folder as a pattern of each spelling `withoutPlaces` names: its runs of letters and digits in order, case aside,
 * with a run of separators, colons, dashes or the folder's own such characters between each two (a backslash escaped
 * any number of times is a run of them). Never a part of a longer name: no letter or digit on either side, but for an
 * escape's letter before it (`\n` ahead of a path in a JSON string).
 * @param {string} at
 */
function placeOf(at) {
  const words = at.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const own = [...new Set(`\\/:-${at.replace(/[\p{L}\p{N}]/gu, "")}`)].map((c) => (/[\\\]\[^-]/.test(c) ? `\\${c}` : c)).join("");
  const between = `[${own}]+`;
  const lead = /^[^\p{L}\p{N}]/u.test(at) ? between : "";
  return new RegExp(`(?:(?<![\\p{L}\\p{N}])|(?<=\\\\[nrt]))${lead}${words.join(between)}(?![\\p{L}\\p{N}])`, "giu");
}
