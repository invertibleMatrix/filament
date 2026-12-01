// @ts-check
// What a coding agent's own program does to an MCP server's tools and to their calls (s6 g-probe), in one shape that
// what Filament gives the agent is shaped by: the longest name it takes and what it does past it, how much of a
// description it keeps, the schema keywords it drops, the budget its servers' tools share, what it does with a long or
// a binary result, how long a call may run. Each is measured, never assumed: probes of the agent's own program on a
// stand-in model (scripts/parity-probe.mjs `limits` and `slow`) keep their traits per agent and version in
// test/fixtures/agent-traits, and the table this reads (tool-limits-probed.js) is built from those records by
// `node scripts/tool-limits.mjs --write`, which the probes' --write runs too; test/tool-limits.test.js holds the two
// alike. Pure.

import { PROBED_TOOL_LIMITS } from "./tool-limits-probed.js";
import { recordAt } from "./parity/traits.js";

/**
 * What an agent does to a server's tools and calls. `names`: the longest name it declares a tool by, its own and the
 * server's together (`max`), what it puts before a tool's name (`prefix`, the server's name as `<server>`), what it does
 * with a name past `max` (`past`: leaves the tool out, cuts the name, or keeps it whole where no cap was met), and what
 * it does with a dot, a hyphen and a capital (`chars`: kept, written as `_` or `-`, lowered, left out — the tool with
 * it —, or changed otherwise). `description`:
 * the characters of a description it keeps, declared up front (`max`) and once its tool search loads the tool
 * (`deferredMax`), null where whole; what it did with the probe's long one (`past`: its tail, middle or head cut, or
 * its tool left out, its cap then not found; null: kept it whole). `schema`: the JSON Schema keywords its model never
 * reads (`drops`), the bytes of the largest schema it declares whole (`wholeUpTo`, null where none was cut) and what
 * it declares past that (`past`). `deferral`: how its model reaches a tool it leaves to a search, and whether that
 * hands the tool's words whole; null where it declares every tool. `budget`: the bytes its servers' tools share (the
 * least the probe found them to), each weighing its name as declared (its own alone where `prefixCounted` is false;
 * null: not told apart), its description and its schema's JSON, and `overhead` bytes more (the most it was found to
 * count; less where negative); whether its own skills take of it (`sharedWithSkills`), and where they do, the folders
 * it reads them from (`skills.folders`: `<workspace>`, `<added folder>`, `<gemini-dir>` and `<app-data-dir>` standing
 * for the session's), the line its prompt lists each by (`skills.line`: `<name>`, `<path>` and `<description>` standing
 * for its own) and what each listed whole weighs beyond that line (`skills.perLine`, the most it was found to); null
 * where none. `results`: the longest result its
 * model reads whole, in characters of the probe's plain words (an agent that cuts by its own count of tokens, as
 * Codex does, cuts denser words sooner), and what it does past that (null: none was cut). `binary`: where each kind
 * of binary part of a result ends up for its model. `calls`: how long a call runs before it ends it, ms, without
 * progress from the server (`silentMs`) and with it (`progressMs`), null where no call the probe made was ended;
 * whether its calls ask for progress, and whether progress holds its clock off; how the probe reached it (`over`).
 * Each cut's `liftedBy`: the ways of setting it, as its probe names them, that the probe found lift it (`config`: the
 * agent's own config as Filament opens it; `server`, `tool`: a server's entry, or one tool's in it; `env`: the
 * variables its session is started with; `pragma`: words its model would have to write; joined by `And` where only
 * together), none where none did, null where none was tried. `lifts`: the ways of those Filament sets for the agent,
 * by cut (`withLifts`), none where it sets none. `maxTools`: the most tools one request may declare, its own among
 * them, past which the provider refuses it whole (a request's limits, `requestToolLimits`); none where unbounded.
 * @typedef {{
 *   names: { max: number | null, prefix: string | null, past: "left out" | "cut" | "whole", chars: Record<string, string> },
 *   description: { max: number | null, deferredMax: number | null, past: string | null, liftedBy: string[] | null },
 *   schema: { drops: string[], wholeUpTo: number | null, past: string | null, liftedBy: string[] | null },
 *   deferral: { via: string, whole: boolean } | null,
 *   budget: { bytes: number, overhead: number, sharedWithSkills: boolean, prefixCounted: boolean | null, skills: { folders: string[], line: string, perLine: number } | null } | null,
 *   results: { wholeUpTo: number | null, past: string | null, liftedBy: string[] | null },
 *   binary: Record<string, "inline" | "file" | "text" | "dropped"> | null,
 *   calls: { silentMs: number | null, progressMs: number | null, asksProgress: boolean, progressHolds: boolean, over: string, liftedBy: string[] | null } | null,
 *   lifts?: Lifts,
 *   maxTools?: number | null,
 * }} ToolLimits
 */
/** The ways Filament sets to lift a cut, by the cut. @typedef {{ schema: string[], description: string[] }} Lifts */
/** The cuts a way of Filament's can lift, in the order `limitsKey` names them. */
const LIFTABLE = /** @type {const} */ (["schema", "description"]);
/** An agent's limits at a version it was probed on. @typedef {{ version: string, limits: ToolLimits }} ProbedLimits */

/** @param {unknown} v @returns {any} */
const valueOf = (v) => (v && typeof v === "object" ? /** @type {any} */ (v).value : null);

/**
 * The limits a record of an agent's traits holds, or null where it holds none of its tools' shapes: no `limits` probe
 * ran on that version, or one that kept them in an older shape (its names without what happens past their cap), which
 * read as this one would say none held.
 * @param {import("./parity/traits.js").TraitRecord} record
 * @returns {ToolLimits | null}
 */
export function toolLimitsOf(record) {
  const t = record?.traits || {};
  const names = valueOf(t["tools.names"]);
  if (!names || typeof names.past !== "string") return null;
  const desc = valueOf(t["tools.description"]);
  const search = valueOf(t["tools.searchWhole"]);
  const budget = valueOf(t["tools.budget"]);
  const skillsAt = valueOf(t["skills.folders"]);
  const skillsWeigh = valueOf(t["skills.weighs"]);
  const perLine = Array.isArray(skillsWeigh?.perLine) ? Number(skillsWeigh.perLine[1]) : NaN;
  const skills = budget?.sharedWithSkills === true && Array.isArray(skillsAt?.folders) && typeof skillsAt.line === "string" && Number.isFinite(perLine) ? { folders: skillsAt.folders.map(String), line: skillsAt.line, perLine: Math.ceil(perLine) } : null;
  const whole = valueOf(t["results.wholeUpTo"]);
  const binary = valueOf(t["results.binary"]);
  const clocks = valueOf(t["calls.clocks"]);
  const schema = valueOf(t["tools.schemaWholeUpTo"]);
  /** A call's end, ms, from when the probe heard it. @param {any} ended */
  const endedMs = (ended) => (ended && typeof ended.after === "number" ? ended.after * 1000 : null);
  /** The ways a probe found to lift a cut, from its trait (each way and whether it did), null where none was tried. @param {string} name */
  const liftedBy = (name) => {
    const ways = valueOf(t[name]);
    return ways && typeof ways === "object" ? Object.keys(ways).filter((k) => ways[k] === true) : null;
  };
  return {
    names: { max: names.max ?? null, prefix: names.prefix ?? null, past: names.past, chars: { ...(names.chars || {}) } },
    description: {
      max: / cut$/.test(String(desc?.cut)) ? (desc.kept ?? null) : null,
      deferredMax: !search || search.whole ? null : (search.kept ?? null),
      past: desc && desc.cut !== "whole" ? String(desc.cut) : null,
      liftedBy: liftedBy("tools.descriptionLifted"),
    },
    schema: { drops: [...(valueOf(t["tools.schema"])?.dropped || [])], wholeUpTo: schema?.bytes ?? null, past: schema?.past ?? null, liftedBy: liftedBy("tools.schemaLifted") },
    deferral: search?.deferred ? { via: String(search.via || ""), whole: search.whole === true } : null,
    budget:
      typeof budget?.bytes === "number"
        ? { bytes: budget.bytes, overhead: Array.isArray(budget.overhead) && Number.isFinite(Number(budget.overhead[1])) ? Number(budget.overhead[1]) : 0, sharedWithSkills: budget.sharedWithSkills === true, prefixCounted: typeof budget.prefixCounted === "boolean" ? budget.prefixCounted : null, skills }
        : null,
    results: { wholeUpTo: whole?.chars ?? null, past: whole?.past ?? null, liftedBy: liftedBy("results.limitLifted") },
    binary: binary?.reaches ? { ...binary.reaches } : null,
    calls: clocks
      ? {
          silentMs: endedMs(clocks.silent),
          progressMs: endedMs(clocks.progress),
          asksProgress: clocks.asksProgress === true,
          progressHolds: clocks.progressHolds === true,
          over: String(clocks.over || ""),
          liftedBy: liftedBy("calls.clockLifted"),
        }
      : null,
  };
}

/**
 * An agent's tool limits at its program's version (`agent`: its catalogue id, as its records name it): those probed on
 * that version, else on the newest probed below it; an older program than any probed is held to the oldest probed, as
 * unknown is no warrant that none hold. `probedOn` says the version they were measured on, `agent` whose they are: what
 * names them where they cannot go whole (Filament's MCP door's address for the agent's session, `limitsKey`). Null for
 * an agent never probed for them.
 * @param {string} agent @param {string | null | undefined} version
 * @param {Readonly<Record<string, readonly ProbedLimits[]>>} [table]
 * @returns {(ToolLimits & { agent: string, probedOn: string }) | null}
 */
export function toolLimitsAt(agent, version, table = PROBED_TOOL_LIMITS) {
  const kept = table[agent] || [];
  if (!kept.length) return null;
  const at = recordAt(kept, version || undefined) || kept[0];
  return { ...at.limits, agent, probedOn: at.version };
}

/**
 * The most tools OpenAI's API takes in one request, as its own refusal of one past it says ("Invalid 'tools': array too
 * long. Expected an array with maximum length 128").
 */
export const OPENAI_TOOLS_MAX = 128;

/**
 * What a provider's API holds Filament's own loop's request's tools to, by the wires its route may go out on
 * (core/model-caps.js `routeWires`), for the shaping a coding agent's servers go through (core/tool-shape.js): one name
 * rule on every wire, letters, digits, `_` and `-`, 64 characters with the `mcp__<server>__` before a server's tool's
 * (OpenAI's refusal of a longer one: "Expected a string with maximum length 64"), which Anthropic's takes too — a name
 * past it or with another character is given Filament's, the call mapped back to the tool's own; and where one of them
 * is OpenAI's, or one whose provider Filament cannot name, its tool cap (`OPENAI_TOOLS_MAX`). Words and schemas go
 * whole, as no wire's provider says it cuts them.
 * @param {readonly ("anthropic" | "openai" | null)[]} wires
 * @returns {ToolLimits}
 */
export function requestToolLimits(wires) {
  return {
    names: { max: 64, prefix: "mcp__<server>__", past: "left out", chars: { ".": "left out", "-": "kept", A: "kept" } },
    description: { max: null, deferredMax: null, past: null, liftedBy: null },
    schema: { drops: [], wholeUpTo: null, past: null, liftedBy: null },
    deferral: null,
    budget: null,
    results: { wholeUpTo: null, past: null, liftedBy: null },
    binary: null,
    calls: null,
    maxTools: wires.some((w) => w !== "anthropic") ? OPENAI_TOOLS_MAX : null,
  };
}

/**
 * Probed limits by name, as `toolLimitsAt` gave them: `<agent>@<version>`, and `!<cut>:<way>,…` after it for each cut
 * Filament lifts (`withLifts`), in `LIFTABLE`'s order.
 * @param {{ agent: string, probedOn: string, lifts?: { readonly [cut in (typeof LIFTABLE)[number]]: readonly string[] } }} limits
 */
export const limitsKey = (limits) => `${limits.agent}@${limits.probedOn}${LIFTABLE.map((cut) => (limits.lifts?.[cut].length ? `!${cut}:${limits.lifts[cut].join(",")}` : "")).join("")}`;

/**
 * Limits with the ways Filament sets to lift a cut of them, by the cut — the schema's cap (`schema.liftedBy`: Codex's
 * `tool_input_schema_max_bytes` on each server entry its bridge gives it), a description's (`description.liftedBy`:
 * Claude Code's variable in its session's, acp/toolset.js `CLAUDE_LIFT`): the shapes its tools are given hold that cut
 * no more (`schemaCapOf`, `descriptionCapOf`). A way its probe never found to lift the cut is none.
 * @template {ToolLimits} L @param {L} limits @param {{ schema?: readonly string[], description?: readonly string[] }} ways
 * @returns {L & { lifts: Lifts }}
 */
export const withLifts = (limits, { schema = [], description = [] }) => ({
  ...limits,
  lifts: { schema: schema.filter((w) => (limits.schema.liftedBy || []).includes(w)), description: description.filter((w) => (limits.description.liftedBy || []).includes(w)) },
});

/**
 * The bytes of the largest schema the agent's program declares whole as it is given its servers: its probed cap, none
 * where Filament sets a way of lifting it (`lifts.schema`), null where it cuts none. @param {ToolLimits} limits
 */
export const schemaCapOf = (limits) => (limits.schema.wholeUpTo !== null && !limits.lifts?.schema.length ? limits.schema.wholeUpTo : null);

/**
 * The characters of a tool's description the agent's program keeps as it is given its servers, declared up front or
 * once its search loads the tool (`deferred`): its probed cap there, none where Filament sets a way of lifting it
 * (`lifts.description`), null where it keeps them whole. @param {ToolLimits} limits @param {boolean} deferred
 */
export const descriptionCapOf = (limits, deferred) => (limits.lifts?.description.length ? null : deferred ? limits.description.deferredMax : limits.description.max);

/**
 * The limits a name of `limitsKey`'s stands for, or null where it names none probed (a name made up, or a release of
 * Filament's that no longer ships them: the tools then go as they are). @param {unknown} key
 * @param {Readonly<Record<string, readonly ProbedLimits[]>>} [table]
 */
export function limitsNamed(key, table = PROBED_TOOL_LIMITS) {
  const m = /^([\w.-]+)@([\w.+-]+?)((?:!\w+:[\w,]+)*)$/.exec(String(key ?? ""));
  if (!m || !Object.hasOwn(table, m[1])) return null;
  const at = table[m[1]].find((r) => r.version === m[2]);
  if (!at) return null;
  const named = { ...at.limits, agent: m[1], probedOn: at.version };
  if (!m[3]) return named;
  const ways = Object.fromEntries([...m[3].matchAll(/!(\w+):([\w,]+)/g)].filter(([, cut]) => /** @type {readonly string[]} */ (LIFTABLE).includes(cut)).map(([, cut, w]) => [cut, w.split(",")]));
  return withLifts(named, ways);
}
