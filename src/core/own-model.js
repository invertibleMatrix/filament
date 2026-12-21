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

/**
 * The agent's own row that a name is: the name itself, case aside; else the row of the same model at the same version,
 * the row's version read off its id or, for an id that names none (`fable`), off the agent's words for it, which must
 * start with the id's own. The same window hint and the same snapshot's date, where the name says one: "[1m]" and a
 * dated id each run something of their own. Null for any other, a name with no version among them.
 * @param {unknown} name @param {readonly unknown[] | null | undefined} rows  the names the agent lists itself
 * @param {Record<string, { label?: string, note?: string }> | null} [labels]  the agent's words for them
 * @returns {string | null}
 */
export function ownModelOf(name, rows, labels = null) {
  const low = String(name ?? "").trim().toLowerCase();
  const list = (rows || []).map(String);
  if (!low) return null;
  const exact = list.find((x) => x.toLowerCase() === low);
  if (exact) return exact;
  const want = partsOf(low);
  if (!want.version || !want.words.length) return null;
  /** @type {string | null} */
  let dated = null;
  for (const id of list) {
    const row = partsOf(id);
    if (row.hint !== want.hint || row.words.join(" ") !== want.words.join(" ")) continue;
    if (want.date && row.date !== want.date) continue;
    const said = row.version ? null : [labels?.[id]?.label, labels?.[id]?.note].map(partsOf).find((p) => p.version && row.words.every((w, i) => p.words[i] === w));
    if ((row.version ?? said?.version) !== want.version) continue;
    if (!row.date) return id;
    dated ??= id;
  }
  return dated;
}
