// @ts-check
// A skill's file, SKILL.md, read into its front matter and its body: Filament's skills (app/agent/skills.js) and those a
// coding agent reads by itself, which its budget for its servers' tools may share (adapters/agents/acp/agent-skills.js,
// s6 g-agy). Pure.

/**
 * A front matter value without its quotes: a double-quoted one's escaped quote and backslash read, a single-quoted
 * one's doubled quote one.
 * @param {string} value
 */
export const unquoted = (value) => {
  if (/^".*"$/s.test(value)) return value.slice(1, -1).replace(/\\(["\\])/g, "$1");
  if (/^'.*'$/s.test(value)) return value.slice(1, -1).replace(/''/g, "'");
  return value;
};

/**
 * A skill's line as an agent's prompt lists it, by the template its probe recorded (core/tool-limits.js
 * `budget.skills.line`: Antigravity's `- <name> (<path>): <description>`), ended with its line break.
 * @param {string} template @param {{ name: string, path: string, description: string }} skill
 */
export const listedLine = (template, skill) => `${template.replace(/<(name|path|description)>/g, (_, k) => String(skill[/** @type {"name" | "path" | "description"} */ (k)] ?? ""))}\n`;

/**
 * Split a SKILL.md into its front matter and body. The front matter is the simple form: `key: value` lines, a list
 * either inline (`[a, b]` or `a, b`) or as `- item` lines under the key, and a value written as YAML's block \u2014 `>`
 * folds its indented lines into one, a blank line a break; `|` keeps them.
 * @param {string} text
 * @returns {{ meta: Record<string, string | string[]>, body: string }}
 */
export function parseSkillFile(text) {
  const src = String(text || "").replace(/^\uFEFF/, "");
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(src);
  if (!m) return { meta: {}, body: src.trim() };
  /** @type {Record<string, string | string[]>} */
  const meta = {};
  let listKey = null;
  /** A block value being read: its key, whether it folds, its lines. @type {{ key: string, folds: boolean, lines: string[] } | null} */
  let block = null;
  const endBlock = () => {
    if (!block) return;
    const lines = block.lines.map((l) => l.trim());
    meta[block.key] = block.folds ? lines.join("\n").replace(/([^\n])\n(?=[^\n])/g, "$1 ").replace(/\n+/g, "\n").trim() : lines.join("\n").trim();
    block = null;
  };
  for (const raw of m[1].split(/\r?\n/)) {
    if (block && (!raw.trim() || /^\s/.test(raw))) {
      block.lines.push(raw);
      continue;
    }
    endBlock();
    const line = raw.replace(/\s+$/, "");
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item && listKey) {
      /** @type {string[]} */ (meta[listKey]).push(item[1].trim().replace(/^["']|["']$/g, ""));
      continue;
    }
    const kv = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    const value = kv[2].trim();
    if (!value) {
      meta[key] = [];
      listKey = key;
      continue;
    }
    listKey = null;
    const blockAt = /^([>|])[+-]?\d*$/.exec(value);
    if (blockAt) {
      block = { key, folds: blockAt[1] === ">", lines: [] };
      continue;
    }
    if (/^\[.*\]$/.test(value)) meta[key] = value.slice(1, -1).split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
    else meta[key] = unquoted(value);
  }
  endBlock();
  return { meta, body: src.slice(m[0].length).trim() };
}
