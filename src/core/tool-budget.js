// @ts-check
// An agent that keeps only so much of its MCP servers' tools (Antigravity: one budget for every server's tools a
// session takes whole, filled smallest tool first, the rest left out of the model's prompt without a word — read live
// on agy 1.5.15, the owner's chat of 11-25, where Filament's seven largest tools went missing beside a GitHub server).
// A tool is measured as that agent measures it, and a list is fitted to an allowance: Filament's own shortened until it
// fits, another server's kept smallest first. Pure: Filament's server and the allowance relay (acp/mcp-allowance.js)
// both use it.

/**
 * A tool's size as Antigravity measures it: the bytes of `{ name, description, parameters }` as Go writes JSON, which
 * escapes `<`, `>` and `&` (the schemas agy saves for each server's tools, `<appDataDir>/mcp/<server>/<tool>.json`).
 * @param {{ name?: string, description?: string, inputSchema?: any }} tool
 */
export function toolBytes(tool) {
  const json = JSON.stringify({ name: tool?.name ?? "", description: tool?.description ?? "", parameters: tool?.inputSchema ?? {} }).replace(/[<>&]/g, (c) => `\\u00${c.charCodeAt(0).toString(16)}`);
  return new TextEncoder().encode(json).length;
}

/** Words that end in a full stop without ending a sentence. */
const NOT_ENDS = /(?:\be\.g|\bi\.e|\betc|\bvs|\bcf|\bNo|\bv\d+(?:\.\d+)*)\.$/i;

/**
 * The first sentence of a text: up to a `.`, `!` or `?` that a space and a new sentence follow, or the text's end.
 * @param {string} text
 */
export function firstSentence(text) {
  const s = String(text ?? "").trim();
  const ends = /[.!?](?=\s+[A-Z`"'(\[*_]|\s*$)/g;
  for (let m = ends.exec(s); m; m = ends.exec(s)) {
    const upTo = s.slice(0, m.index + 1);
    if (!NOT_ENDS.test(upTo)) return upTo;
  }
  return s;
}

/**
 * A schema with each property's description shortened: to its first sentence (`level` 1), or left out (2). The
 * schema's own words above its properties stay; every other key stays as it is.
 * @param {any} schema @param {1 | 2} level @returns {any}
 */
function shortenParams(schema, level) {
  if (Array.isArray(schema)) return schema.map((s) => shortenParams(s, level));
  if (!schema || typeof schema !== "object") return schema;
  /** @type {Record<string, any>} */
  const out = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === "properties" && v && typeof v === "object" && !Array.isArray(v))
      out[k] = Object.fromEntries(Object.entries(v).map(([name, p]) => [name, shortenProperty(p, level)]));
    else out[k] = shortenParams(v, level);
  }
  return out;
}
/** @param {any} p @param {1 | 2} level */
function shortenProperty(p, level) {
  const inner = shortenParams(p, level);
  if (!inner || typeof inner !== "object" || Array.isArray(inner) || typeof inner.description !== "string") return inner;
  if (level === 2) {
    const { description: _gone, ...rest } = inner;
    return rest;
  }
  return { ...inner, description: firstSentence(inner.description) };
}

/**
 * A tool shortened to `level`: 0 whole; 1 each parameter's description to its first sentence; 2 the parameters'
 * descriptions left out and the tool's own to its first sentence. Its name and the schema's shape never change.
 * @template {{ name: string, description?: string, inputSchema?: any }} T
 * @param {T} tool @param {0 | 1 | 2} level @returns {T}
 */
export function shortenTool(tool, level) {
  if (level === 0) return tool;
  return {
    ...tool,
    ...(level === 2 && typeof tool.description === "string" ? { description: firstSentence(tool.description) } : {}),
    ...(tool.inputSchema ? { inputSchema: shortenParams(tool.inputSchema, level) } : {}),
  };
}

/**
 * Filament's own tools fitted to an allowance: whole where they fit, else the largest shortened a step at a time
 * (`shortenTool`), each only as far as the list needs. Every tool stays listed: shortened words cost the agent less than
 * a tool it never sees. `shortened`: the names of those shortened; `over`: the list still exceeds the allowance with
 * every tool shortened all the way.
 * @template {{ name: string, description?: string, inputSchema?: any }} T
 * @param {readonly T[]} tools @param {number} allowance
 * @returns {{ tools: T[], bytes: number, shortened: string[], over: boolean }}
 */
export function fitTools(tools, allowance) {
  /** @type {(0 | 1 | 2)[]} */
  const levels = tools.map(() => 0);
  const now = tools.map((t) => t);
  const sizes = now.map(toolBytes);
  let total = sizes.reduce((a, b) => a + b, 0);
  while (total > allowance) {
    let at = -1;
    for (let i = 0; i < now.length; i++) if (levels[i] < 2 && (at < 0 || sizes[i] > sizes[at])) at = i;
    if (at < 0) break;
    levels[at] = /** @type {1 | 2} */ (levels[at] + 1);
    now[at] = shortenTool(tools[at], levels[at]);
    const size = toolBytes(now[at]);
    total += size - sizes[at];
    sizes[at] = size;
  }
  return { tools: now, bytes: total, shortened: tools.filter((_, i) => levels[i] > 0).map((t) => t.name), over: total > allowance };
}

/**
 * What the tools `names` say in full, for a list that shortened them (`fitTools`): each tool's own words, then each
 * parameter's, named by its path (`tasks[].goal` for a property of an array's items). The agent reads them in the
 * session's context, which no tool budget counts, so a shortened tool loses nothing it said (the owner's of 11-25: a
 * tool cut to its first sentence may be misread).
 * @param {readonly { name: string, description?: string, inputSchema?: any }[]} tools @param {readonly string[]} names
 */
export function toolGuide(tools, names) {
  const wanted = new Set(names);
  return tools
    .filter((t) => wanted.has(t.name))
    .map((t) => [`## ${t.name}`, String(t.description ?? "").trim(), ...paramLines(t.inputSchema, "")].filter(Boolean).join("\n"))
    .join("\n\n");
}
/** Each property's words in a schema, a line each, by its path. @param {any} schema @param {string} at @returns {string[]} */
function paramLines(schema, at) {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return [];
  const out = [];
  for (const [name, p] of Object.entries(schema.properties && typeof schema.properties === "object" ? schema.properties : {})) {
    const path = at ? `${at}.${name}` : name;
    if (typeof p?.description === "string" && p.description.trim()) out.push(`- \`${path}\`: ${p.description.trim()}`);
    out.push(...paramLines(p, path));
  }
  if (schema.items) out.push(...paramLines(schema.items, `${at}[]`));
  for (const k of ["anyOf", "oneOf", "allOf"]) if (Array.isArray(schema[k])) for (const s of schema[k]) out.push(...paramLines(s, at));
  return out;
}

/**
 * Another server's tools kept within an allowance as the agent itself would fill it, smallest first, in the server's
 * own order. `left`: the names of those left out.
 * @template {{ name: string, description?: string, inputSchema?: any }} T
 * @param {readonly T[]} tools @param {number} allowance
 * @returns {{ tools: T[], bytes: number, left: string[] }}
 */
export function keepSmallest(tools, allowance) {
  const sized = tools.map((t, i) => ({ i, size: toolBytes(t) })).sort((a, b) => a.size - b.size || a.i - b.i);
  const kept = new Set();
  let bytes = 0;
  for (const { i, size } of sized) {
    if (bytes + size > allowance) break;
    kept.add(i);
    bytes += size;
  }
  return { tools: tools.filter((_, i) => kept.has(i)), bytes, left: tools.filter((_, i) => !kept.has(i)).map((t) => t.name) };
}

/**
 * How a budget is shared in a session given Filament's server and others beside it: Filament's own tools first, a
 * third for the others, split evenly. With none beside it, Filament's own have all of it.
 * @param {number} budget @param {number} others  how many other servers the session is given
 * @returns {{ own: number, each: number }}  `each`: each other server's allowance
 */
export function shareBudget(budget, others) {
  if (!(others > 0)) return { own: budget, each: 0 };
  const rest = Math.floor(budget / 3);
  return { own: budget - rest, each: Math.floor(rest / others) };
}
