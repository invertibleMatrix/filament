// @ts-check
// The person's rules on how to work, held word for word through every compaction of a chat. A summary writes only those
// given since the one before it, under `<new_rules>` (summary.js `CHAT_KEEPS`); the block after it (app/sessions/
// reattach.js) hands back the rest under `<rules>`. The two together are the whole record, so it needs no store of its
// own. A summary that lists its rules elsewhere leaves them off the record: the next one, told to leave out only what
// stands under those two names, writes them again.

/** One rule, as it is held: its words, their line breaks kept. @typedef {string} Rule */

/** First words shorter than this name no rule. */
const LEAST = 12;

/** A rule's words with nothing of how they were set: what tells two of them apart. @param {string} s */
const bare = (s) => s.toLowerCase().replace(/[*_`"“”'‘’]/g, "").replace(/\s+/g, " ").trim();

/** A line that opens an item: its indent, and its words. */
const ITEM = /^([ \t]*)(?:[-*•]|\d+[.)])[ \t]+(.*\S)[ \t]*$/;

/** Whether each line stands in quoted code; none does where the fences do not pair up. @param {readonly string[]} lines */
function quotedIn(lines) {
  let fence = "";
  const quoted = lines.map((line) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (!mark) return !!fence;
    if (!fence) fence = mark;
    else if (mark.startsWith(fence)) fence = "";
    return true;
  });
  return fence ? lines.map(() => false) : quoted;
}

/**
 * The lists between each pair of tags that open a line of their own, outside quoted code; with no end, the list right
 * under it. `at`: the lines each takes in the text, its tags' own among them.
 * @param {readonly string[]} lines @param {string} tag @returns {{ lines: string[], at: { from: number, to: number } }[]}
 */
function listsIn(lines, tag) {
  const opens = new RegExp(`^\\s*<${tag}>[ \\t]*(-[ \\t].*)?$`), ends = new RegExp(`^(.*?)[ \\t]*</${tag}>\\s*$`);
  const quoted = quotedIn(lines);
  /** @type {ReturnType<typeof listsIn>} */
  const out = [];
  /** @type {ReturnType<typeof listsIn>[number] | null} */
  let open = null;
  lines.forEach((line, i) => {
    const end = open && ends.exec(line);
    if (open) {
      open.lines.push(end ? end[1] : line);
      open.at.to = i + 1;
    }
    if (end) open = null;
    const start = open || end || quoted[i] ? null : opens.exec(line);
    if (start) out.push((open = { lines: start[1] ? [start[1]] : [], at: { from: i, to: i + 1 } }));
  });
  if (open) {
    const last = /** @type {ReturnType<typeof listsIn>[number]} */ (open), stop = last.lines.findIndex((l) => l.trim() && !/^(?:[ \t]*[-*•][ \t]|[ \t]{2,})/.test(l));
    if (stop >= 0) {
      last.at.to -= last.lines.length - stop;
      last.lines.length = stop;
    }
  }
  return out;
}

/** The items of a list, the lines that go on with one kept with it; of lines with no mark, each. @param {readonly string[]} lines @returns {Rule[]} */
function itemsOf(lines) {
  const marked = lines.some((l) => ITEM.test(l));
  /** @type {Rule[]} */
  const out = [];
  let indent = 0;
  for (const line of lines) {
    const item = ITEM.exec(line);
    if (item && !out.length) indent = item[1].length;
    if (!line.trim()) continue;
    if (item ? item[1].length <= indent + 1 : !marked) out.push(item ? item[2] : line.trim());
    else if (out.length) out[out.length - 1] += `\n${line.trim()}`;
  }
  return out.filter((r) => !/^none\.?$/i.test(r));
}

/** What a summary says of the rules: those given since the one before it, and any taken back, each by its number or its words. @param {string | null | undefined} summary */
export const rulesSaid = (summary) => {
  const lines = String(summary ?? "").split("\n");
  const said = (/** @type {string} */ tag) => listsIn(lines, tag).flatMap((l) => itemsOf(l.lines));
  return { given: said("new_rules"), gone: said("old_rules") };
};

/** A summary without its lists of rules, for words that go with a block that hands every rule back. @param {string} summary */
export const withoutRules = (summary) => {
  const lines = summary.split("\n"), gone = new Set();
  for (const tag of ["new_rules", "old_rules"]) for (const { at } of listsIn(lines, tag)) for (let i = at.from; i < at.to; i++) gone.add(i);
  return gone.size ? lines.filter((_, i) => !gone.has(i)).join("\n").replace(/\n{3,}/g, "\n\n").trim() : summary;
};

/** A summary's lists of rules with the rest left out, for a log that keeps it cut. @param {string | null | undefined} summary */
export const rulesOnly = (summary) => {
  const { given, gone } = rulesSaid(summary);
  const list = (/** @type {string} */ tag, /** @type {readonly Rule[]} */ rules) => (rules.length ? [`<${tag}>`, ...rules.map((r) => `- ${r.replace(/\n/g, "\n   ")}`), `</${tag}>`] : []);
  return [...list("new_rules", given), ...list("old_rules", gone)].join("\n");
};

/** How the lead of a block that holds rules names them (app/sessions/reattach.js): the parts after it may quote anything. */
export const RULES_NAMED = "the person's rules on how to work, word for word";

/** The rules a block handed back (`rulesPart`), in its order. @param {string | null | undefined} text */
export function rulesInBlock(text) {
  const s = String(text ?? ""), lead = s.split("\n", 1)[0];
  const m = lead.startsWith("[Filament") && lead.includes(RULES_NAMED) ? /\n\n<rules>\n([\s\S]*?)\n<\/rules>/.exec(s) : null;
  /** @type {Rule[]} */
  const out = [];
  for (const line of m ? m[1].split("\n") : []) {
    const item = /^\d+\. (.*)$/.exec(line);
    if (item) out.push(item[1]);
    else if (out.length && line.startsWith("   ")) out[out.length - 1] += `\n${line.slice(3)}`;
  }
  return out;
}

/** The rules as a block says them, numbered; a rule's own lines set under it, so none reads as a part of the block. @param {readonly Rule[]} rules */
export const rulesPart = (rules) => `<rules>\n${rules.map((r, i) => `${i + 1}. ${r.replace(/\s*\n\s*/g, "\n   ")}`).join("\n")}\n</rules>`;

/**
 * The rules through a run of summaries, each written after the one before it: `held`, all that stand; `said`, those the
 * newest summary leaves to the block after it. One an agent kept to itself ("") leaves every rule to the block.
 * @param {readonly Rule[]} held  the rules held before the first of them @param {readonly string[]} summaries
 */
export function rulesThrough(held, summaries) {
  let all = [...held], said = all;
  for (const summary of summaries) {
    const { given, gone } = rulesSaid(summary);
    const out = new Set(gone.map((words) => named(words, all))), again = new Set(given.map(bare));
    said = all.filter((rule, i) => !out.has(i) && !again.has(bare(rule)));
    all = withNew(said, given);
  }
  return { held: all, said };
}

/** Which rule a line under `<old_rules>` names: by its words, its number in the block, or first words no other rule has; -1 for none. @param {string} words @param {readonly Rule[]} rules */
function named(words, rules) {
  const keys = rules.map(bare);
  const plain = (/** @type {string} */ s) => bare(s).replace(/(?:…|\.\.\.)$/, "").trim();
  const find = (/** @type {string} */ w) => {
    const at = keys.flatMap((k, i) => (k.startsWith(w) ? [i] : []));
    return w.length >= LEAST && at.length === 1 ? at[0] : keys.indexOf(w);
  };
  const at = find(plain(words));
  const [, n, rest = ""] = /^#?(\d+)[.):]?(?:\s+([\s\S]+))?$/.exec(words.trim()) || [];
  if (at >= 0 || !n) return at;
  return keys[Number(n) - 1]?.startsWith(plain(rest)) ? Number(n) - 1 : find(plain(rest));
}

/**
 * The rules a chat holds, from its compactions in force, oldest first: the newest with a block says those before it, and
 * its summary and any after it the rest. `said`: those the newest left to the block after it. An instant fold writes
 * none (app/sessions/instant-fold.js): its words are the chat's own, and may quote any.
 * @param {readonly { text?: string | null, attached?: string | null, method?: string | null }[]} rows
 */
export function rulesKept(rows) {
  const words = (/** @type {(typeof rows)[number] | undefined} */ r) => (r?.method === "fold" ? null : r?.text);
  const at = rows.findLastIndex((r) => !!r.attached);
  const said = rulesInBlock(rows[at]?.attached);
  const after = rows.slice(at + 1).flatMap((r) => words(r) || []);
  const held = withNew(said, rulesSaid(words(rows[at])).given);
  return after.length ? rulesThrough(held, after) : { held, said };
}

/** @param {readonly Rule[]} rules @param {readonly Rule[]} given */
function withNew(rules, given) {
  const known = new Set(rules.map(bare));
  return [...rules, ...given.filter((r) => !known.has(bare(r)) && known.add(bare(r)))];
}
