// @ts-check
// Findings from parallel hunts and claim checks (the plan's p6): the fixed list format (`findingsFormat`), parsing a
// report's list (`findingsOf`), locating a finding in a file (`spotOf`), matching two findings that name the same bug
// (`sameBug`), merging several workers' hunt lists into one deduplicated ranked list (`mergeFindings`), and formatting
// that merged list for the agent that launched them (`mergedWords`). Pure.

/** @param {unknown} s */
const clean = (s) => String(s ?? "").replace(/\r\n?/g, "\n").trim();

/** Text cut to `n` characters, an ellipsis where it was cut. @param {string} s @param {number} n */
const shortOf = (s, n) => {
  const t = clean(s).replace(/\s+/g, " ");
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

/**
 * The kinds a finding is, as a hunt or claim check writes them under Findings: a hunt's Found, Plausible, Dismissed
 * and Not covered; a check's Confirmed, Plausible and Dismissed. Their order is the order the page counts them in.
 */
export const FINDING_KINDS = Object.freeze(/** @type {const} */ (["found", "confirmed", "plausible", "uncovered", "dismissed"]));
/** @typedef {typeof FINDING_KINDS[number]} FindingKind */
/** A finding's first part as written → its kind. */
const KIND_WORDS = Object.freeze({ found: "found", confirmed: "confirmed", plausible: "plausible", "not covered": "uncovered", uncovered: "uncovered", dismissed: "dismissed" });
/** Each kind as a finding's first part says it. */
const KIND_TITLES = Object.freeze({ found: "Found", confirmed: "Confirmed", plausible: "Plausible", uncovered: "Not covered", dismissed: "Dismissed" });
/** How much of a result's findings a card or a pane carries. */
export const FINDING_LIMITS = Object.freeze({ items: 100, title: 200, where: 160, note: 400, top: 3 });
/**
 * How near two findings' lines are for them to be one bug (the plan's p6): in the same file, this many lines apart at
 * most. Two Hunters reading one bug cite the statement, its condition or the call beside it — a line or two apart, a
 * statement written over a few lines at most three — while two bugs in separate statements of a function sit further
 * apart than that.
 */
export const NEAR_LINES = 3;
/** "found by N" as a finding's last part carries it, with the words around it that go with it. */
const FOUND_BY = /[\s(;,—–-]*\bfound by (\d+)(?: (?:of \d+ )?(?:hunters?|workers?))?\)?\.?\s*$/i;

/**
 * The fixed list a hunt or claim check ends its result with, for a hunt and a check alike: a line `Findings:`, then a
 * line per finding — `- Found | the bug | file:line | its evidence`. A finding's last part holds whatever else is said
 * of it, and "found by N" where Filament merged it from N workers' reports.
 */
export function findingsFormat() {
  return [
    'End your result with a line that says only "Findings:" and, under it, one line per finding, in this form, with nothing after the list: a hunt\'s ranked by harm, the worst first, as Found, Plausible, Dismissed and Not covered; a check\'s each claim once, as Confirmed, Plausible or Dismissed:',
    "- Found | <the bug, in a few words> | <file>:<line> | <its evidence: which Hunter found it, how it shows, and why the Checker confirmed it>; found by <N>",
    "- Confirmed | <the claim, in a few words> | <file>:<line> | <why it holds>",
    "- Plausible | <the bug or the claim> | <file>:<line>, or - | <what is missing to show it either way>",
    "- Dismissed | <the bug or the claim> | <file>:<line>, or - | <why it does not hold>",
    "- Not covered | <the area> | - | <why it was not covered>",
    'A finding several Hunters reported keeps Filament\'s "found by N" at the end of its last part.',
  ].join("\n");
}

/**
 * @typedef {{ kind: FindingKind, title: string, where: string, note: string, foundBy?: number }} Finding  one line of a
 *   findings list: `foundBy`, how many Hunters reported it, where it says so (2 or more)
 */

/** A path as two findings' places compare it: forward slashes, no leading `./`, no doubled slash. @param {string} p */
const pathOf = (p) => p.trim().replace(/\\/g, "/").replace(/\/{2,}/g, "/").replace(/^(?:\.\/)+/, "");
/** An absolute path's drive letter in one case, the rest as written. @param {string} p */
const driveCased = (p) => p.replace(/^([A-Za-z]):\//, (_, d) => `${d.toLowerCase()}:/`);

/**
 * Where a finding is, as a file and a line: `file:line` — `src/a.js:12`, `a.js:12-14` — or `file line 12`, the file's
 * path as written, with forward slashes and no leading `./`; an absolute one inside one of `roots` (the folders its
 * workers read in) from that folder, as git names it there. Case is kept: `Foo.js` and `foo.js` are two files. Null
 * where it names no line. @param {unknown} where @param {readonly string[]} [roots]
 * @returns {{ file: string, line: number } | null}
 */
export function spotOf(where, roots = []) {
  const w = String(where ?? "").replace(/`/g, "").trim();
  const m = /^(.+?)(?::|#L|,?\s+line\s+)(\d+)\b/i.exec(w);
  if (!m) return null;
  let file = pathOf(m[1]);
  if (/^(?:[A-Za-z]:)?\//.test(file))
    for (const root of roots) {
      const top = driveCased(pathOf(root)).replace(/\/$/, "");
      if (top && driveCased(file).startsWith(`${top}/`)) {
        file = driveCased(file).slice(top.length + 1);
        break;
      }
    }
  return file ? { file, line: Number(m[2]) } : null;
}
/** Whether two findings' kinds say one claim: the same, or a hunt's Found and Plausible, which only weigh it apart. @param {FindingKind} a @param {FindingKind} b */
const kindsMeet = (a, b) => a === b || ((a === "found" || a === "plausible") && (b === "found" || b === "plausible"));
/**
 * Whether two findings are one bug: their kinds meet, and they sit in one file — the same path, as `spotOf` reads it —
 * NEAR_LINES lines apart at most. A bare name and a path are two files. @param {Finding} a @param {Finding} b
 * @param {readonly string[]} [roots]
 */
export function sameBug(a, b, roots = []) {
  if (!kindsMeet(a.kind, b.kind)) return false;
  const x = spotOf(a.where, roots);
  const y = spotOf(b.where, roots);
  return !!x && !!y && x.file === y.file && Math.abs(x.line - y.line) <= NEAR_LINES;
}
/** The kinds a hunt's list holds: a list with any other — a check's Confirmed or Dismissed — is a check's. */
const HUNT_KINDS = Object.freeze(/** @type {FindingKind[]} */ (["found", "plausible", "uncovered"]));
/** Whether a findings list is a hunt's: each of its findings Found, Plausible or Not covered. @param {{ items: Finding[] }} f */
export const huntList = (f) => f.items.every((x) => HUNT_KINDS.includes(x.kind));
/** The stronger of two kinds that meet: Found over Plausible. @param {FindingKind} a @param {FindingKind} b */
const stronger = (a, b) => (FINDING_KINDS.indexOf(b) < FINDING_KINDS.indexOf(a) ? b : a);

/**
 * A result as its fixed list says it (`findingsFormat`): each finding's kind, title, where and note, in the writer's
 * order, how many Hunters reported it where its last part says "found by N" (`foundBy`, said apart from its note), and
 * how many of each kind — or null where the result has no such list. A list is its writer's own: each of its lines is
 * a finding, however near another. The last `Findings:` line wins; a line of another shape ends the list. Pure.
 * @param {unknown} text
 * @returns {{ items: Finding[], counts: Record<FindingKind, number> } | null}
 */
export function findingsOf(text) {
  const lines = clean(text).split("\n");
  let at = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/^\s*(?:#{1,6}\s*)?[*_]*findings[*_]*\s*:?[*_]*\s*$/i.test(lines[i])) {
      at = i;
      break;
    }
  }
  if (at < 0) return null;
  /** @type {Finding[]} */
  const items = [];
  for (const line of lines.slice(at + 1)) {
    if (!line.trim()) continue;
    const m = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (!m) break;
    // A part ends at a single bar: a title's `a || b` stays whole.
    const parts = m[1].split(/\s*(?<!\|)\|(?!\|)\s*/);
    const word = parts[0].replace(/[*_`[\]]/g, "").trim().toLowerCase();
    const kind = /** @type {FindingKind | undefined} */ (KIND_WORDS[/** @type {keyof typeof KIND_WORDS} */ (word)]);
    if (!kind || parts.length < 2) break;
    const where = parts[2]?.replace(/`/g, "").trim() || "";
    const rest = parts.slice(3).join(" | ");
    const by = FOUND_BY.exec(rest);
    const n = by ? Number(by[1]) : 0;
    /** @type {Finding} */
    const f = {
      kind,
      title: shortOf(parts[1].replace(/^\*\*|\*\*$/g, ""), FINDING_LIMITS.title),
      where: where === "-" || where === "—" ? "" : shortOf(where, FINDING_LIMITS.where),
      note: shortOf(by ? rest.slice(0, by.index) : rest, FINDING_LIMITS.note),
      ...(n > 1 ? { foundBy: n } : {}),
    };
    items.push(f);
    if (items.length >= FINDING_LIMITS.items) break;
  }
  if (!items.length) return null;
  const counts = /** @type {Record<FindingKind, number>} */ (Object.fromEntries(FINDING_KINDS.map((k) => [k, items.filter((x) => x.kind === k).length])));
  return { items, counts };
}

/**
 * The findings of several workers' hunts as one list (the plan's p6): each report's fixed list read (`findingsOf`) — a
 * hunt's alone (`huntList`): a check's verdicts are never merged — and a finding that is one bug with another worker's
 * (`sameBug`: one file, NEAR_LINES lines apart, kinds that meet) merged into the first, the stronger kind kept, `by`
 * naming every worker that reported it and `foundBy` how many. Two findings of one worker's list stay two: a list is its
 * writer's own. Ranked by kind, then by how many found it, then in the order they came. `workers`: how many of the
 * reports carried a hunt's list. `roots`: the folders the workers read in, from which an absolute path is read. Pure.
 * @param {readonly { by: string, text: string }[]} reports @param {{ roots?: readonly string[] }} [o]
 * @returns {{ items: (Finding & { foundBy: number, by: string[] })[], workers: number }}
 */
export function mergeFindings(reports, { roots = [] } = {}) {
  /** @type {(Finding & { foundBy: number, by: string[] })[]} */
  const items = [];
  /** @type {Set<string>} */
  const listed = new Set();
  for (const r of reports) {
    const f = findingsOf(r.text);
    if (!f || !huntList(f)) continue;
    listed.add(r.by);
    for (const x of f.items) {
      // The nearest of the other workers' findings it is one bug with.
      const line = spotOf(x.where, roots)?.line ?? 0;
      const same = items
        .filter((y) => !y.by.includes(r.by) && sameBug(y, x, roots))
        .sort((p, q) => Math.abs((spotOf(p.where, roots)?.line ?? 0) - line) - Math.abs((spotOf(q.where, roots)?.line ?? 0) - line))[0];
      if (!same) {
        items.push({ ...x, by: [r.by], foundBy: 1 });
        continue;
      }
      same.kind = stronger(same.kind, x.kind);
      if (!same.by.includes(r.by)) same.by.push(r.by);
      same.foundBy = same.by.length;
    }
  }
  const order = (/** @type {Finding & { foundBy: number }} */ x) => FINDING_KINDS.indexOf(x.kind);
  const ranked = items.map((x, i) => ({ x, i })).sort((a, b) => order(a.x) - order(b.x) || b.x.foundBy - a.x.foundBy || a.i - b.i).map((p) => p.x);
  return { items: ranked, workers: listed.size };
}

/**
 * Filament's words once every worker of one role in a run has reported (the plan's p6): their findings merged
 * (`mergeFindings`), in the fixed list's form, each with "found by N" where N of them reported it.
 * @param {{ role: string, workers: number, items: readonly (Finding & { foundBy: number, by: string[] })[] }} o
 */
export function mergedWords({ role, workers, items }) {
  const twice = items.filter((x) => x.foundBy > 1).length;
  return [
    `[Filament: the ${workers} ${role} workers of this run have reported. Their findings, merged by file and nearby line — one file, ${NEAR_LINES} lines apart at most — in ${items.length} line${items.length === 1 ? "" : "s"}${twice ? `, ${twice} of them reported by more than one ("found by N": by how many)` : ""}; each worker's report above has the rest of what it said:`,
    "Findings:",
    ...items.map((x) => `- ${KIND_TITLES[x.kind]} | ${x.title} | ${x.where || "-"} | ${x.note}${x.foundBy > 1 ? ` — found by ${x.foundBy}` : ""}`),
    "]",
  ].join("\n");
}
