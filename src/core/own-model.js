// @ts-check
// Pure: a coding agent's own row that a model's name is, spelled another way. An agent lists its models under names of
// its own — Claude Code's `opus`, "Opus 5.6" in its words — and a person types or keeps the model's id
// (claude-opus-5-6, claude-opus-5.6): the same model, never two rows, and never a name no list holds (the owner's of
// 12-22). Strict, where `matchOffered` finds the closest: the same model at the same version or none, since a near one
// would run another model under the name. The page's copy is ui/lib/own-model.js, pinned equal by test/own-model.test.js.

/**
 * The version a model's name, or an agent's words for a model, carry ("claude-opus-5-5", "grok-4.6", "Opus 5 with 1M
 * context": 5.5, 4.6, 5): its first number, with the one after a dot or dash. A size ("1M", "[1m]") is none.
 * @param {unknown} text
 * @returns {string | null}
 */
export function versionOf(text) {
  const m = /\b(\d{1,2})(?:[-.](\d{1,2}))?\b/.exec(String(text ?? ""));
  return m ? (m[2] ? `${m[1]}.${m[2]}` : m[1]) : null;
}

/**
 * A name, or an agent's words for a model, taken apart: its words but "claude", its version, its snapshot's date and
 * its bracketed hint ("claude-haiku-4-5-20251001": haiku, 4.5, 20251001; "opus[1m]": opus, no version, 1m).
 * @param {unknown} text
 */
function partsOf(text) {
  const low = String(text ?? "").toLowerCase();
  const bare = low.replace(/\[.*?\]|\(.*?\)/g, " ");
  const date = /(?:^|[^\d])(20\d{6})(?!\d)/.exec(bare)?.[1] || "";
  const undated = date ? bare.replace(date, " ") : bare;
  const version = versionOf(undated);
  const words = (version ? undated.replace(new RegExp(`\\b${version.replace(".", "[-.]")}\\b`), " ") : undated).split(/[^a-z0-9]+/).filter((w) => w && w !== "claude");
  return { words, version, date, hint: /\[(.*?)\]/.exec(low)?.[1] || "" };
}

/** The window a bracketed hint names, in tokens ("1m": 1,000,000); null for any other hint. @param {string} hint */
function sizeOf(hint) {
  const m = /^(\d+(?:\.\d+)?)([km])$/.exec(hint);
  return m ? Math.round(Number(m[1]) * (m[2] === "m" ? 1_000_000 : 1000)) : null;
}

/**
 * The agent's own row that a name is: the name itself, case aside; else the row of the same model at the same version,
 * the row's version read off its id or, for an id that names none (`fable`), off the agent's words for it, which must
 * start with the id's own. The same window hint and the same snapshot's date, where the name says one: "[1m]" and a
 * dated id each run something of their own — but a row that names no window and is known to run in the one the name
 * says (`windowOf`) is that very model. Null for any other, a name with no version among them.
 * @param {unknown} name @param {readonly unknown[] | null | undefined} rows  the names the agent lists itself
 * @param {Record<string, { label?: string, note?: string }> | null} [labels]  the agent's words for them
 * @param {((id: string) => number | null | undefined) | null} [windowOf]  the window a row runs in, where it is known
 * @returns {string | null}
 */
export function ownModelOf(name, rows, labels = null, windowOf = null) {
  const low = String(name ?? "").trim().toLowerCase();
  const list = (rows || []).map(String);
  if (!low) return null;
  const exact = list.find((x) => x.toLowerCase() === low);
  if (exact) return exact;
  const want = partsOf(low);
  if (!want.version || !want.words.length) return null;
  const size = sizeOf(want.hint);
  /** @type {string | null} */
  let dated = null;
  /** @type {string | null} */
  let sized = null;
  for (const id of list) {
    const row = partsOf(id);
    const runsIn = row.hint !== want.hint && !row.hint && !!size && windowOf?.(id) === size;
    if ((row.hint !== want.hint && !runsIn) || row.words.join(" ") !== want.words.join(" ")) continue;
    if (want.date && row.date !== want.date) continue;
    const said = row.version ? null : [labels?.[id]?.label, labels?.[id]?.note].map(partsOf).find((p) => p.version && row.words.every((w, i) => p.words[i] === w));
    if ((row.version ?? said?.version) !== want.version) continue;
    if (runsIn) sized ??= id;
    else if (!row.date) return id;
    else dated ??= id;
  }
  return dated ?? sized;
}

/**
 * The row an agent lists under a name of its own (`fable`, an id that says no version) that another name it lists is as
 * well: Claude Code lists a model its settings name (claude-fable-5-2[1m]) beside the `fable` that model is by now, and
 * they are one model, never two rows (the owner's of 12-25). Null where it is a model of its own.
 * @param {unknown} name @param {readonly unknown[] | null | undefined} rows
 * @param {Record<string, { label?: string, note?: string }> | null} [labels]
 * @param {((id: string) => number | null | undefined) | null} [windowOf]
 * @returns {string | null}
 */
export function aliasOf(name, rows, labels = null, windowOf = null) {
  if (!partsOf(name).version) return null;
  return ownModelOf(name, (rows || []).filter((x) => !partsOf(x).version), labels, windowOf);
}
