// @ts-check
// What a coding agent's own program puts before its model of the MCP tools it was served, by its measured limits
// (core/tool-limits.js, s6 g-contract): each tool declared, left to its tool search, or dropped, under the name its
// program gives it, with what of its words and its schema the model reads. The parity harness's judge plays each agent
// so from its traits on what its fake was served (parity/harness.js `modelToolsOf`), and the contract's TL-02, TL-03,
// TL-06 and TL-20 to TL-22 hold what Filament holds to it; the gateway's shaping (g-shape) is checked by it. Pure.

/** @typedef {import("./tool-limits.js").ToolLimits} ToolLimits */

/**
 * A tool as a server served it to the agent: its name and words as served, and whether the agent loads it up front
 * where it defers the others (its mark, or its server's entry, as its program reads them).
 * @typedef {{ name: string, description?: string, inputSchema?: any, upfront?: boolean }} ServedTool
 */
/** @typedef {{ name: string, tools: ServedTool[] }} ServedServer */

/**
 * One tool as the agent's model has it. `reach`: declared in its requests, left to its tool search (`deferred`), or
 * dropped where its model can reach it no way. `name`: the name its model calls it by (null where dropped), `own` the
 * name its program would give it untouched — its prefix, the server's name, the tool's — and `renamed` where they
 * differ. `description` and `schema`: what its model reads of them, declared or once its search loads the tool.
 * `cut`: what of the tool its model does not read whole (its description, schema keywords, its schema), with how.
 * `why`: in words.
 * @typedef {{ server: string, tool: string, reach: "declared" | "deferred" | "dropped", name: string | null, own: string, renamed: boolean,
 *   description: string | null, schema: any, cut: string[], why: string }} ModelTool
 */

/** A short stable hash of a name, in hex (FNV-1a), as an agent that cuts a name marks it. @param {string} s */
const hashOf = (s) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return (h.toString(16) + ((h ^ 0x5bd1e995) >>> 0).toString(16)).padStart(12, "0").slice(0, 12);
};

/**
 * A name as the agent's program writes it, by its rule for a dot, a hyphen and a capital (`names.chars`): null where a
 * character it has leaves the tool out. @param {string} name @param {Record<string, string>} chars
 */
function writtenName(name, chars) {
  let out = "";
  for (const c of name) {
    const rule = c === "." ? chars["."] : c === "-" ? chars["-"] : /[A-Z]/.test(c) ? chars.A : "kept";
    if (rule === "left out") return null;
    out += rule === "_" ? "_" : rule === "lowered" ? c.toLowerCase() : c;
  }
  return out;
}

/** A schema without the keywords the agent's model never reads. @param {any} schema @param {Set<string>} drops */
function withoutKeywords(schema, drops) {
  if (Array.isArray(schema)) return schema.map((s) => withoutKeywords(s, drops));
  if (!schema || typeof schema !== "object") return schema;
  /** @type {Record<string, any>} */
  const out = {};
  for (const [k, v] of Object.entries(schema)) {
    if (drops.has(k)) continue;
    // A property's own name is no keyword: only its schema is read for them.
    out[k] = k === "properties" && v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([p, s]) => [p, withoutKeywords(s, drops)])) : withoutKeywords(v, drops);
  }
  return out;
}

/** The keywords of `drops` a schema holds anywhere. @param {any} schema @param {Set<string>} drops @param {Set<string>} [found] */
function keywordsHeld(schema, drops, found = new Set()) {
  if (Array.isArray(schema)) for (const s of schema) keywordsHeld(s, drops, found);
  else if (schema && typeof schema === "object")
    for (const [k, v] of Object.entries(schema)) {
      if (drops.has(k)) found.add(k);
      if (k === "properties" && v && typeof v === "object") for (const s of Object.values(v)) keywordsHeld(s, drops, found);
      else keywordsHeld(v, drops, found);
    }
  return found;
}

/**
 * What an agent's model has of the tools its servers served, by its program's limits. Null limits (no probe recorded
 * them) give null: what an unprobed program does is not known, and is not taken to be nothing.
 * @param {ToolLimits | null} limits @param {ServedServer[]} servers
 * @returns {ModelTool[] | null}
 */
export function modelTools(limits, servers) {
  if (!limits) return null;
  const { names, description, schema, deferral, budget } = limits;
  const drops = new Set(schema.drops);
  /** @type {(ModelTool & { weight: number })[]} */
  const out = [];
  for (const server of servers) {
    for (const t of server.tools) {
      const prefix = (names.prefix || "").replace("<server>", server.name);
      const own = `${prefix}${t.name}`;
      const words = String(t.description || "");
      const served = t.inputSchema ?? { type: "object" };
      /** @type {string[]} */
      const cut = [];
      /** @type {string[]} */
      const why = [];
      // Its name: each character by its rule, then its length against the cap.
      let name = writtenName(own, names.chars);
      if (name === null) why.push(`a character of its name leaves it out`);
      else if (names.max !== null && name.length > names.max) {
        if (names.past === "left out") {
          why.push(`its name, ${name.length} characters, passes the ${names.max} its program takes`);
          name = null;
        } else if (names.past === "cut") name = `${name.slice(0, names.max - 13)}_${hashOf(name)}`;
      }
      // Its words, up front, or once its search loads it: what its search cuts is its cap there (`deferredMax`, which a
      // search a probe saw hand a description cut keeps), so words within it reach whole either way.
      const deferred = !!deferral && !t.upfront;
      const cap = deferred ? description.deferredMax : description.max;
      const read = cap !== null && words.length > cap ? words.slice(0, cap) : words;
      if (read !== words) cut.push(`its description, ${words.length} characters, to ${cap}`);
      // Its schema: the keywords its model never reads, then its size against the cap.
      const held = [...keywordsHeld(served, drops)];
      let shown = held.length ? withoutKeywords(served, drops) : served;
      if (held.length) cut.push(`its schema's ${held.join(", ")}`);
      const bytes = new TextEncoder().encode(JSON.stringify(served)).length;
      if (schema.wholeUpTo !== null && bytes > schema.wholeUpTo) {
        if (schema.past === "left out") {
          why.push(`its schema, ${bytes} bytes, passes the ${schema.wholeUpTo} its program declares`);
          name = null;
        } else {
          cut.push(`its schema, ${bytes} bytes, past the ${schema.wholeUpTo} its program declares (${schema.past})`);
          shown = null;
        }
      }
      // What a budget weighs it by: its name as its program counts it, its words and its schema's JSON, and more.
      const weight = budget ? new TextEncoder().encode(`${budget.prefixCounted === false ? t.name : name ?? own}${read}${JSON.stringify(shown ?? {})}`).length + budget.overhead : 0;
      out.push({ server: server.name, tool: t.name, reach: name === null ? "dropped" : deferred ? "deferred" : "declared", name, own, renamed: name !== null && name !== own, description: name === null ? null : read, schema: name === null ? null : shown, cut: name === null ? [] : cut, why: why.join("; "), weight });
    }
  }
  // A budget its servers' tools share: the lightest kept first, the rest left out unseen. Where the program counts the
  // workspace's own skills against it too (`sharedWithSkills`), what they weigh is not among what was served: the play
  // keeps what a workspace with skills would see dropped, so it errs toward a tool reaching.
  if (budget) {
    let left = budget.bytes;
    for (const t of [...out].filter((x) => x.reach === "declared").sort((a, b) => a.weight - b.weight)) {
      if (t.weight <= left) left -= t.weight;
      else Object.assign(t, { reach: "dropped", name: null, description: null, schema: null, cut: [], renamed: false, why: `past its ${budget.bytes}-byte budget for its servers' tools, the lighter ones kept first` });
    }
  }
  return out.map(({ weight: _w, ...t }) => t);
}

/**
 * What an agent's model reads of a tool's answer of `text`, by its program's limits: whole, or how its program cut it
 * (`past`: saved to a file, cut in the middle, cut), with what of it its model reads then. Null limits give null.
 * @param {ToolLimits | null} limits @param {string} text
 * @returns {{ whole: boolean, past: string | null, read: string } | null}
 */
export function modelReads(limits, text) {
  if (!limits) return null;
  const { wholeUpTo, past } = limits.results;
  if (wholeUpTo === null || text.length <= wholeUpTo) return { whole: true, past: null, read: text };
  if (past === "middle cut") {
    const half = Math.floor(wholeUpTo / 2);
    return { whole: false, past, read: `${text.slice(0, half)}\n…\n${text.slice(-half)}` };
  }
  // Saved to a file or cut: its model reads a head (a file's path where it saved one, which is its program's own).
  return { whole: false, past, read: text.slice(0, Math.min(wholeUpTo, 2000)) };
}
