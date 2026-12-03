// @ts-check
// Each MCP tool a coding agent is served, shaped to what its own program does with it (s6 g-shape; the owner's decision
// of 11-27: no agent's own limits reach the person), by its limits as probed on its version (core/tool-limits.js):
// - its name one the program takes: the tool's own where it takes that, else Filament's for it where the program would
//   leave the tool out (a character it drops a tool for, a name past its cap) or two would meet as one — mapped back to
//   the tool's own as a call comes (`ShapedServer.own`);
// - its words whole, or, past what the program reads of them, as much as it reads and where the rest is: Filament's door
//   (core/mcp-door.js), which loads a tool whole;
// - the schema keywords its model never reads said in words beside them, and each `$ref` written out where its program
//   drops `$defs`;
// - for a program whose servers' tools share a budget, the set it declares kept within it — Filament's core set first,
//   then the lightest — and the rest left to the door, which reaches every tool of the session's under its own name.
// The same tools shape the same way, so a session's shape holds from its open. Pure: core/model-tools.js plays the
// agent's program on what it gives, which the tests and the parity judge hold to the tools whole.
import { shortHash } from "./hash.js";
import { MCP_DOOR } from "./mcp-door.js";
import { toolWeight } from "./tool-budget.js";
import { descriptionCapOf, schemaCapOf } from "./tool-limits.js";

/** @typedef {import("./tool-limits.js").ToolLimits} ToolLimits */
/** A tool as its server lists it. @typedef {{ name: string, description?: string, inputSchema?: any, _meta?: any, [k: string]: any }} ServerTool */
/**
 * A server's tools to shape. `core`: the names of those declared ahead of the rest within a budget (Filament's core set
 * and its door, agent-tools.js `CORE_TOOLS`), each loaded up front where the program defers the others; `first`: those
 * declared ahead of every other (Filament's door, which reaches the rest).
 * @typedef {{ name: string, tools: readonly ServerTool[], core?: readonly string[], first?: readonly string[] }} ShapeServer
 */
/**
 * A server's tools as the agent is served them: `tools`, those it declares, each as its server listed it but for what
 * Filament shaped (its name, its words, its schema); `door`, those left to Filament's door, and why; `own`, the tool's own
 * name for each name Filament gave one, to call it by; `shaped`, what Filament did to each tool, by its own name; `cut`,
 * the declared ones whose words or schema the agent's model reads only in part, by their own names (the rest is at the
 * door, where their words say).
 * @typedef {{ name: string, tools: ServerTool[], door: { tool: string, why: string }[], own: Record<string, string>, shaped: Record<string, string[]>, cut: string[] }} ShapedServer
 */
/**
 * The session's tools as its agent is served them, server by server. `bytes`: what the declared set weighs against the
 * program's budget (null where it has none), `room` what of the budget it may take, `over` where the core set alone
 * passes it — its lightest declared then, the rest at the door with the others, so the program never leaves one out
 * unseen; the test of the core set's share says it first. `declared`: by server, the own names of the tools it declares.
 * @typedef {{ servers: ShapedServer[], bytes: number | null, room: number | null, over: boolean, declared: Record<string, string[]> }} Shape
 */

/** The most of a budget Filament's core set may take (agent-tools.js `CORE_TOOLS`): a third stays for the rest. */
export const CORE_SHARE = 2 / 3;

/** The characters every program's names take: a name with others is written in these by Filament. */
const TAKEN = /^[A-Za-z0-9_-]$/;

/** What the agent's program does with a character of a name, as probed: kept, written as `_` or `-`, lowered, the tool left out, or changed otherwise. @param {ToolLimits["names"]} names @param {string} c */
const ruleOf = (names, c) => (c === "." ? names.chars["."] : c === "-" ? names.chars["-"] : /[A-Z]/.test(c) ? names.chars.A : "kept") || "kept";
/** A character Filament writes as `_`: one the program leaves a tool out for, or one no probe saw it take. @param {ToolLimits["names"]} names @param {string} c */
const unfit = (names, c) => ruleOf(names, c) === "left out" || (c !== "." && !TAKEN.test(c));
/** A character as the agent's model sees it: as the program writes it, else `_` where no probe saw how. @param {ToolLimits["names"]} names @param {string} c */
const seenChar = (names, c) => {
  const rule = ruleOf(names, c);
  return rule === "_" || rule === "-" ? rule : !TAKEN.test(c) ? "_" : rule === "lowered" ? c.toLowerCase() : c;
};
/** A name as the agent's model sees it, by the program's rules: what two names meet as. @param {ToolLimits["names"]} names @param {string} name */
const seenAs = (names, name) => [...name].map((c) => seenChar(names, c)).join("");

/**
 * The name each of a server's tools is served by, for the agent: its own where the program takes it whole, else
 * Filament's — each character it would leave the tool out for written `_`, cut to what its cap leaves after its prefix
 * with a mark of the whole name (so two cut alike stay apart) — and where two names would meet as one in the model's
 * eyes, the one its program changes gets Filament's too. Null for a tool no name of the server's can hold: its prefix,
 * the server's own name, leaves no room, or holds a character the program leaves a tool out for.
 * @param {ToolLimits} limits @param {string} server @param {readonly string[]} tools
 * @returns {Map<string, string | null>} each own name's name as served
 */
export function servedNames(limits, server, tools) {
  const { names } = limits;
  const prefix = (names.prefix || "").replace("<server>", server);
  const room = names.max === null || names.past !== "left out" ? Infinity : names.max - prefix.length;
  /** @type {Map<string, string | null>} */
  const out = new Map();
  if ([...prefix].some((c) => ruleOf(names, c) === "left out")) {
    for (const t of tools) out.set(t, null);
    return out;
  }
  const fits = (/** @type {string} */ n) => n.length <= room && ![...n].some((c) => unfit(names, c));
  // Kept as they are: those that fit, one of each name the model would see — the one its program leaves as it is first.
  /** @type {Map<string, string>} */
  const seen = new Map();
  const order = [...tools].filter(fits).sort((a, b) => Number(seenAs(names, b) === b) - Number(seenAs(names, a) === a) || (a < b ? -1 : a > b ? 1 : 0));
  for (const t of order) if (!seen.has(seenAs(names, t))) seen.set(seenAs(names, t), t);
  const kept = new Set(seen.values());
  // Filament's for the rest: in its own order, so the same tools get the same names whatever order a server lists them in.
  for (const t of [...tools].filter((t) => !kept.has(t)).sort()) {
    const base = [...t].map((c) => (unfit(names, c) ? "_" : c)).join("");
    let name = base.length <= room && !seen.has(seenAs(names, base)) ? base : "";
    // A mark and the `_` before it need room of their own: a prefix that leaves less leaves the tool no name.
    for (let mark = 8; !name && mark <= 16 && room > mark + 1; mark += 4) {
      const tried = `${base.slice(0, Math.min(base.length, room - mark - 1))}_${shortHash(t, mark)}`;
      if (!seen.has(seenAs(names, tried))) name = tried;
    }
    if (name) seen.set(seenAs(names, name), name);
    out.set(t, name || null);
  }
  for (const t of kept) out.set(t, t);
  return out;
}

/**
 * How the door's load reads a tool whole, in words for its model. @param {string} server @param {string} tool
 */
export const doorLoad = (server, tool) => `Filament's ${MCP_DOOR} tool reads it whole (action load, server ${JSON.stringify(server)}, tools [${JSON.stringify(tool)}])`;

/**
 * Words within a program's cap: whole where they fit, else as much as fits, cut at a line or a sentence where one ends
 * near the cap, and where the rest is. @param {string} text @param {number | null} cap @param {string} rest  where the rest is, in words
 */
export function wordsWithin(text, cap, rest) {
  if (cap === null || text.length <= cap) return text;
  const tail = (/** @type {number} */ n) => `\n\n[Filament: ${n.toLocaleString("en-US")} more characters of this description are not shown here; ${rest}.]`;
  // The tail's count is never longer than the whole's, so the head that leaves room for that one fits.
  const room = Math.max(0, cap - tail(text.length).length);
  let head = text.slice(0, room);
  const at = Math.max(head.lastIndexOf("\n"), head.lastIndexOf(". ") + 1);
  if (at > room * 0.8) head = head.slice(0, at);
  head = head.trimEnd();
  return `${head}${tail(text.length - head.length)}`;
}

/** A keyword the model never reads, in words: its name and its value as JSON. @param {string} k @param {unknown} v */
const keywordWords = (k, v) => `${k} ${JSON.stringify(v)}`;
/** Whether a schema's description says its title already (as one made from a property's name is). @param {unknown} words @param {unknown} title */
export const titleSaid = (words, title) => typeof words === "string" && typeof title === "string" && words.toLowerCase().includes(title.toLowerCase());

/** The schemas a schema holds, by the key that holds them: those a keyword's words are said beside. */
const HOLDS_ONE = ["items", "additionalProperties", "not", "if", "then", "else", "contains", "propertyNames", "unevaluatedItems", "unevaluatedProperties"];
const HOLDS_MANY = ["anyOf", "oneOf", "allOf", "prefixItems"];
const HOLDS_BY_NAME = ["properties", "patternProperties", "dependentSchemas", "$defs", "definitions"];

/**
 * A schema with the keywords of `drops` said in words in each one's description — kept too, for whatever validates by
 * them — and the root's said apart (`root`), for the tool's own words: a program that drops them hands its model the
 * root's description, if any, least of all. `said`: the keywords said. `$defs` and `definitions` are no words'
 * (`refsWritten`), nor a `title` its description says already (`titleSaid`), nor the root's, which the tool's name says.
 * @param {any} schema @param {ReadonlySet<string>} drops
 * @returns {{ schema: any, root: string[], said: Set<string> }}
 */
export function keywordsSaid(schema, drops) {
  /** @type {Set<string>} */
  const said = new Set();
  /** @param {any} node @param {boolean} [root] @returns {{ node: any, words: string[] }} */
  const walk = (node, root = false) => {
    if (Array.isArray(node)) return { node: node.map((n) => say(n)), words: [] };
    if (!node || typeof node !== "object") return { node, words: [] };
    /** @type {Record<string, any>} */
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      if (HOLDS_BY_NAME.includes(k) && v && typeof v === "object" && !Array.isArray(v)) out[k] = Object.fromEntries(Object.entries(v).map(([n, s]) => [n, say(s)]));
      else if (HOLDS_ONE.includes(k) || HOLDS_MANY.includes(k)) out[k] = Array.isArray(v) ? v.map((s) => say(s)) : say(v);
      else out[k] = v;
    }
    const words = Object.entries(node)
      .filter(([k, v]) => drops.has(k) && k !== "$defs" && k !== "definitions" && !(k === "title" && (root || titleSaid(node.description, v))))
      .map(([k, v]) => (said.add(k), keywordWords(k, v)));
    return { node: out, words };
  };
  /** @param {any} node */
  const say = (node) => {
    const { node: out, words } = walk(node);
    if (!words.length) return out;
    // The server's words as it wrote them, the keywords' after them.
    const had = typeof out.description === "string" ? out.description : "";
    return { ...out, description: `${had}${had.trim() ? " " : ""}(${words.join("; ")})` };
  };
  const { node, words } = walk(schema, true);
  return { schema: node, root: words, said };
}

/** A JSON pointer's name, unescaped. @param {string} s */
const unescaped = (s) => s.replace(/~1/g, "/").replace(/~0/g, "~");

/**
 * The most nodes a schema's references are written out to (`refsWritten`): a definition used twice in another, used
 * twice in the next, doubles at each level. Far past any program's cap on a schema.
 */
const REFS_NODES_MAX = 5000;

/**
 * A schema with each `$ref` into its own `$defs` (or `definitions`) written out where it stands, its own words over the
 * definition's, and those keys gone: for a program that drops `$defs`, whose model would read a reference to nothing. A
 * definition that holds itself is written out once on each path, then named; past REFS_NODES_MAX nodes written, each
 * reference is named. A reference elsewhere stays as it is.
 * @param {any} schema
 */
export function refsWritten(schema) {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return schema;
  /** @type {Map<string, { name: string, schema: any }>} */
  const defs = new Map();
  for (const [at, held] of [["$defs", schema.$defs], ["definitions", schema.definitions]])
    if (held && typeof held === "object") for (const [n, s] of Object.entries(held)) defs.set(`#/${at}/${n}`, { name: n, schema: s });
  if (!defs.size) return schema;
  let nodes = 0;
  /** @param {any} node @param {readonly string[]} path @returns {any} */
  const walk = (node, path) => {
    if (Array.isArray(node)) return (nodes++, node.map((n) => walk(n, path)));
    if (!node || typeof node !== "object") return node;
    nodes++;
    const ref = typeof node.$ref === "string" ? defs.get(node.$ref) || defs.get(unescaped(node.$ref)) : null;
    if (ref) {
      const { $ref: _r, ...rest } = node;
      const holds = path.includes(ref.name);
      if (holds || nodes > REFS_NODES_MAX) {
        const had = typeof rest.description === "string" ? rest.description : typeof ref.schema?.description === "string" ? ref.schema.description : "";
        return { ...rest, ...(ref.schema?.type !== undefined && rest.type === undefined ? { type: ref.schema.type } : {}), description: `${had ? `${had} ` : ""}(the same shape as ${ref.name}${holds ? ", which holds it" : ""})` };
      }
      // Its own words over the definition's; properties and what is required beside a reference join the definition's.
      const def = ref.schema && typeof ref.schema === "object" ? ref.schema : {};
      const joined = { ...def, ...rest };
      if (def.properties && rest.properties) joined.properties = { ...def.properties, ...rest.properties };
      if (Array.isArray(def.required) && Array.isArray(rest.required)) joined.required = [...new Set([...def.required, ...rest.required])];
      return walk(joined, [...path, ref.name]);
    }
    /** @type {Record<string, any>} */
    const out = {};
    for (const [k, v] of Object.entries(node)) if (!(path.length === 0 && node === schema && (k === "$defs" || k === "definitions"))) out[k] = walk(v, path);
    return out;
  };
  return walk(schema, []);
}

/**
 * One server's tools shaped for the agent's program, its budget aside (`shapeTools`): each tool's name, its words and
 * its schema. `door`: whether the session has Filament's door — without it, words past the program's cap are served
 * whole (nothing else would reach its model), and a tool no name can hold is listed as it is. A cut Filament lifts for
 * the program (the limits' `lifts`, core/tool-limits.js `withLifts`) holds no more.
 * @param {ToolLimits} limits @param {string} server @param {readonly ServerTool[]} tools
 * @param {{ core?: readonly string[], door?: boolean }} [o]
 * @returns {ShapedServer}
 */
export function shapeServer(limits, server, tools, { core = [], door = true } = {}) {
  const drops = new Set(limits.schema.drops);
  const up = new Set(core);
  const names = servedNames(limits, server, tools.map((t) => t.name));
  /** @type {ShapedServer} */
  const out = { name: server, tools: [], door: [], own: {}, shaped: {}, cut: [] };
  for (const t of tools) {
    /** @type {string[]} */
    const shaped = [];
    let name = names.get(t.name) ?? null;
    if (name === null) {
      if (door) {
        out.door.push({ tool: t.name, why: `${server}'s name leaves no name for it its agent's program takes` });
        continue;
      }
      name = t.name;
    }
    if (name !== t.name) {
      out.own[name] = t.name;
      shaped.push(`named ${name}: its own name is one its agent's program leaves out`);
    }
    // Its schema: each `$ref` written out where the program drops `$defs`; the keywords it drops said in words — each
    // only where the schema stays within what the program declares whole, as the server's own was: what Filament adds
    // never makes a tool its program declared typed an untyped one.
    const listed = t.inputSchema ?? { type: "object" };
    const schemaCap = schemaCapOf(limits);
    const sizeOf = (/** @type {any} */ x) => Buffer.byteLength(JSON.stringify(x), "utf8");
    /** @type {number | null} */
    let listedBytes = null;
    const listedSize = () => (listedBytes ??= sizeOf(listed));
    const within = (/** @type {any} */ x) => schemaCap === null || sizeOf(x) <= schemaCap || listedSize() > schemaCap;
    const sayOf = (/** @type {any} */ x) => (drops.size ? keywordsSaid(x, drops) : { schema: x, root: /** @type {string[]} */ ([]), said: new Set() });
    const refs = drops.has("$defs") && listed && typeof listed === "object" && (listed.$defs || listed.definitions) ? refsWritten(listed) : null;
    let said = sayOf(refs ?? listed);
    let wrote = !!refs;
    if (!within(said.schema) && refs) {
      said = sayOf(listed);
      wrote = false;
      shaped.push(`its schema's references left as listed: written out, it would pass the ${schemaCap?.toLocaleString("en-US")} bytes its agent's program declares`);
    }
    if (!within(said.schema)) {
      if (said.said.size) shaped.push(`its schema's ${[...said.said].join(", ")} left unsaid: said, it would pass the ${schemaCap?.toLocaleString("en-US")} bytes its agent's program declares`);
      said = { schema: listed, root: [], said: new Set() };
    }
    if (wrote) shaped.push("its schema's references written out");
    if (said.said.size) shaped.push(`its schema's ${[...said.said].join(", ")} said in words`);
    const schema = wrote || said.said.size ? said.schema : listed;
    let words = String(t.description ?? "");
    if (said.root.length) words = `${words}${words ? "\n\n" : ""}Its input: ${said.root.join("; ")}.`;
    // A schema past what the program declares: its words say where it is whole, where the session has the door.
    if (schemaCap !== null && door) {
      const bytes = schema === listed ? listedSize() : sizeOf(schema);
      if (bytes > schemaCap) {
        if (limits.schema.past === "left out") {
          out.door.push({ tool: t.name, why: `its schema, ${bytes.toLocaleString("en-US")} bytes, is past the ${schemaCap.toLocaleString("en-US")} its agent's program declares` });
          continue;
        }
        words = `${words}\n\n[Filament: its input schema, ${bytes.toLocaleString("en-US")} bytes, is past what this program declares; ${doorLoad(server, t.name)}.]`;
        shaped.push("its schema's place at the door said");
        out.cut.push(t.name);
      }
    }
    // Its words: whole within the cap where the program reads them — up front, or once its search loads the tool.
    const upfront = up.has(t.name) || t._meta?.["anthropic/alwaysLoad"] === true;
    const cap = descriptionCapOf(limits, !!limits.deferral && !upfront);
    if (door) {
      const within = wordsWithin(words, cap, doorLoad(server, t.name));
      if (within !== words) {
        shaped.push(`its description, ${words.length.toLocaleString("en-US")} characters, shown to ${cap?.toLocaleString("en-US")} with where the rest is`);
        if (!out.cut.includes(t.name)) out.cut.push(t.name);
      }
      words = within;
    }
    out.tools.push({ ...t, name, ...(words || t.description !== undefined ? { description: words } : {}), inputSchema: schema });
    if (shaped.length) out.shaped[t.name] = shaped;
  }
  return out;
}

/**
 * The session's tools shaped for the agent's program (`shapeServer`, each server), and where its servers' tools share a
 * budget, the set it declares kept within what of it they may take (`reserve`: what the caller knows the program spends
 * of it besides, its skills): the door first, then the core set, then the rest, each the lightest first, weighed as that
 * program weighs it (core/tool-budget.js `toolWeight`), and none past it — the rest left to the door, which reaches every one
 * under its own name. A program past its budget leaves its heaviest tools out without a word: none goes so. Where its
 * request takes so many tools at most (`maxTools`), the set is kept within what the caller's own leave of them
 * (`reserveTools`), in the same order — the servers' own after the lighter, or as they list them where no budget
 * weighs them. Null limits (no probe measured the program) give null: served as they are.
 * @param {ToolLimits | null} limits @param {readonly ShapeServer[]} servers
 * @param {{ reserve?: number, reserveTools?: number }} [o]
 * @returns {Shape | null}
 */
export function shapeTools(limits, servers, { reserve = 0, reserveTools = 0 } = {}) {
  if (!limits) return null;
  const shaped = servers.map((s) => shapeServer(limits, s.name, s.tools, { core: s.core }));
  const declaredOf = () => Object.fromEntries(shaped.map((s) => [s.name, s.tools.map((t) => s.own[t.name] ?? t.name)]));
  const most = typeof limits.maxTools === "number" ? Math.max(0, limits.maxTools - reserveTools) : Infinity;
  if (!limits.budget && most === Infinity) return { servers: shaped, bytes: null, room: null, over: false, declared: declaredOf() };
  const budget = limits.budget;
  const room = budget ? Math.max(0, budget.bytes - reserve) : null;
  const rank = (/** @type {ShapeServer} */ s, /** @type {string} */ own) => ((s.first || []).includes(own) ? 0 : (s.core || []).includes(own) ? 1 : 2);
  const prefixOf = (/** @type {string} */ server) => (limits.names.prefix || "").replace("<server>", server);
  const weight = (/** @type {string} */ server, /** @type {any} */ t) => (budget ? toolWeight(budget, { name: String(t.name), declared: `${prefixOf(server)}${t.name}`, description: String(t.description ?? ""), schema: t.inputSchema ?? { type: "object" } }) : 0);
  const all = shaped.flatMap((s, si) => s.tools.map((t, ti) => ({ s, t, si, ti, bytes: weight(s.name, t), rank: rank(servers[si], s.own[t.name] ?? t.name) })));
  const first = all.filter((x) => x.rank < 2);
  const over = (room !== null && first.reduce((n, x) => n + x.bytes, 0) > room) || first.length > most;
  let bytes = 0;
  let count = 0;
  /** @type {Set<ServerTool>} */
  const behind = new Set();
  for (const x of all.sort((a, b) => a.rank - b.rank || a.bytes - b.bytes || a.si - b.si || a.ti - b.ti)) {
    const fits = room === null || bytes + x.bytes <= room;
    if (fits && count < most) {
      bytes += x.bytes;
      count++;
      continue;
    }
    behind.add(x.t);
    const own = x.s.own[x.t.name] ?? x.t.name;
    const order = x.rank < 2 ? "Filament's core set declared first, the lightest of it first" : "Filament's core set and then the lighter ones declared first";
    x.s.door.push({
      tool: own,
      why: !fits
        ? `past its agent's program's budget for its servers' tools (${Number(room).toLocaleString("en-US")} bytes), ${order}`
        : `past the ${limits.maxTools} tools its provider takes in one request, ${reserveTools} of them Filament's own${budget ? `, ${order}` : ""}`,
    });
  }
  for (const s of shaped) s.tools = s.tools.filter((t) => !behind.has(t));
  return { servers: shaped, bytes: room === null ? null : bytes, room, over, declared: declaredOf() };
}
