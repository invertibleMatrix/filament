// @ts-check
// The tool layout's probes (the contract's TL items) for the conformance harness: each a test of what a session opened
// with — the tools Filament's server listed and which load up front, the agent's own tools held back by name or by its
// variables — held to the native loop's offer in the same step, and to what the agent's own program has where a probe
// recorded it (traits.js). An agent nobody probed for an own tool of a kind is not credited with having none.
import { trait } from "../../src/core/parity/traits.js";

/** @typedef {import("../../src/core/parity/harness.js").Probe} Probe */
/** @typedef {import("../../src/core/parity/harness.js").Observation} Observation */
/** @typedef {import("../../src/core/parity/harness.js").JudgeContext} JudgeContext */

/**
 * Filament's own tools by the native loop's name and the name its MCP server gives a coding agent: the tools no agent's
 * own program stands in for. The loop's hands (read, write, bash…), its ask and its web are the agent's own elsewhere.
 */
export const FILAMENT_OWN = Object.freeze({
  plan: "checklist",
  tasks: "tasks",
  agent: "agent",
  wait: "wait",
  envelope: "envelope",
  bash_background: "background_command",
  come_back: "come_back",
  skill: "skill",
  filament_recall: "filament_recall",
  visual_guide: "visual_guide",
  show_visual: "show_visual",
  artifact: "artifact",
  team: "team",
  flow: "flow",
  thread: "thread",
  browser: "browser",
  space: "space",
});

/** The facts of the person's own chat's `options` observations, newest last. @param {Observation[]} seen */
const optionsOf = (seen) => seen.filter((o) => o.boundary === "options" && (o.session || "main") === "main").map((o) => /** @type {any} */ (o.facts));
/** @param {JudgeContext} ctx */
const nativeOptions = (ctx) => optionsOf(ctx.all?.native || []).at(-1);
/** @param {JudgeContext} ctx */
const of = (ctx) => (ctx.record ? `${ctx.record.agent}@${ctx.record.version}` : ctx.agent);

/**
 * Whether a session holds back the agent's own tools of a kind by its own config, as a probe verified that config holds
 * them (`tools.held.<kind>`, Codex's thread config: parity-probe.mjs `heldBack`): true where it was opened with all of
 * it, false where it was not or no config holds them, null where no probe recorded one.
 * @param {any} facts  the session's options @param {JudgeContext} ctx @param {string} kind
 * @returns {{ held: boolean | null, why: string }}
 */
export const heldByConfig = (facts, ctx, kind) => {
  const via = trait(ctx.record, `tools.held.${kind}`);
  if (via === false) return { held: false, why: `a probe saw no config of ${of(ctx)}'s hold back its own ${kind}` };
  if (!via || typeof via !== "object") return { held: null, why: "" };
  const wanted = Object.entries(via);
  const missing = wanted.filter(([k, v]) => facts?.config?.[k] !== v).map(([k, v]) => `${k}=${v}`);
  return missing.length ? { held: false, why: `its session was opened without ${missing.join(", ")}` } : { held: true, why: `held back by ${wanted.map(([k, v]) => `${k}=${v}`).join(", ")}` };
};

/**
 * An agent's own tool of a kind, held back where Filament's stands in for it: met where the session's options hold it
 * back (Claude's `disallowedTools`, or the variable that turns it off), not applicable where a probe saw the agent has
 * none, and otherwise not met.
 * @param {string} kind The trait (`tools.own.<kind>`) a probe records: the agent's own tool names of that kind, [] for none.
 * @param {{ names?: string[], env?: string }} held How Claude's sessions hold it back.
 * @returns {Probe}
 */
const heldBack = (kind, held) => ({
  step: "open",
  na: (ctx) => (ctx.agent === "native" ? "Filament's own loop has no tools beside Filament's" : Array.isArray(trait(ctx.record, `tools.own.${kind}`)) && !/** @type {any[]} */ (trait(ctx.record, `tools.own.${kind}`)).length ? `a probe saw ${of(ctx)} has no ${kind} tool of its own` : null),
  test: (seen, ctx) => {
    const o = optionsOf(seen).at(-1);
    if (!o) return { met: false, why: "the session's options were not seen" };
    const off = [...(held.names || []).filter((n) => o.claude?.disallowedTools?.includes(n)), ...(held.env && o.claude?.env?.[held.env] ? [held.env] : [])];
    const wanted = (held.names?.length || 0) + (held.env ? 1 : 0);
    if (o.claude && off.length === wanted) return { met: true, why: `held back: ${off.join(", ")}` };
    // An agent whose own config holds them back, as a probe verified (Codex's thread config).
    const byConfig = o.claude ? null : heldByConfig(o, ctx, kind);
    if (byConfig && byConfig.held !== null) return { met: byConfig.held, why: byConfig.why };
    const own = trait(ctx.record, `tools.own.${kind}`);
    return { met: false, why: off.length ? `held back only ${off.join(", ")}` : Array.isArray(own) ? `its own ${own.join(", ")} stand${own.length === 1 ? "s" : ""} beside Filament's` : `Filament holds nothing back, and no probe recorded whether ${of(ctx)} has a ${kind} tool of its own` };
  },
});

/** @type {Record<string, Probe>} */
export const TOOL_PROBES = {
  // Every Filament tool the native loop is offered in the chat, the coding agent is offered too.
  "TL-01": {
    step: "open",
    needs: ["native"],
    test: (seen, ctx) => {
      const offered = optionsOf(seen).at(-1)?.offered || [];
      const native = nativeOptions(ctx)?.offered || [];
      if (ctx.agent === "native") return { met: native.length > 0, why: native.length ? "its own set" : "nothing offered" };
      const missing = native.filter((/** @type {string} */ n) => n in FILAMENT_OWN).map((/** @type {keyof typeof FILAMENT_OWN} */ n) => FILAMENT_OWN[n]).filter((n) => !offered.includes(n));
      return { met: !missing.length, why: missing.length ? `not offered: ${missing.join(", ")}` : `all ${native.filter((/** @type {string} */ n) => n in FILAMENT_OWN).length} of the native loop's Filament tools` };
    },
  },
  // Descriptions whole: none cut short (a budget keeps a text's first sentence, or drops a parameter's) against the
  // same tool as an agent with no budget is given it — or, cut, said whole in the standing context.
  "TL-02": {
    step: "open",
    needs: ["acp"],
    test: (seen, ctx) => {
      if (ctx.agent === "native") return { met: true, why: "its own tools, whole" };
      const mine = optionsOf(seen).at(-1);
      const whole = optionsOf(ctx.all?.acp || []).at(-1);
      if (!mine || !whole) return { met: false, why: "the tools were not seen" };
      const standing = seen.filter((o) => o.boundary === "system" || o.boundary === "first-prompt" || o.boundary === "update").map((o) => o.text || "").join("\n");
      /** A text cut to a prefix of the whole, or left out. @param {string | undefined} m @param {string | undefined} w */
      const cutShort = (m, w) => w != null && m !== w && (m == null || (m.trim().length < w.trim().length && w.trim().startsWith(m.trim())));
      /** @type {string[]} */
      const cut = [];
      for (const n of Object.keys(mine.descriptions)) {
        if (!(n in whole.descriptions)) continue;
        if (cutShort(mine.descriptions[n], whole.descriptions[n]) && !standing.includes(String(whole.descriptions[n]).trim())) cut.push(n);
        for (const [p, w] of Object.entries(whole.params?.[n] || {})) if (cutShort(mine.params?.[n]?.[p], /** @type {string} */ (w)) && !standing.includes(String(w).trim())) cut.push(`${n}.${p}`);
      }
      return { met: !cut.length, why: cut.length ? `cut short, the whole said nowhere: ${cut.join(", ")}` : "whole, or said whole in its standing context" };
    },
  },
  // Filament's tools load up front: all of them where the agent defers no MCP tool, or, where it does, asked so by
  // Filament's server's entry in the session's config (Codex's `omit_tools_from`), or marked so in the words it takes
  // (`_meta["anthropic/alwaysLoad"]`) — an entry or a mark the agent's program loads up front for, as a probe saw it do.
  "TL-03": {
    step: "open",
    test: (seen, ctx) => {
      if (ctx.agent === "native") return { met: true, why: "the loop offers every tool in its request" };
      const o = optionsOf(seen).at(-1);
      const defers = trait(ctx.record, "tools.plainDeferred");
      if (defers === false) return { met: true, why: `${of(ctx)} loads every MCP tool up front` };
      const offered = o?.offered || [];
      const late = offered.filter((/** @type {string} */ n) => !o.upfront.includes(n));
      if (defers === true) {
        // What Filament's server's entry asks, where a probe saw that entry load a server's tools up front.
        const byConfig = trait(ctx.record, "tools.upfrontByConfig");
        if (byConfig && typeof byConfig === "object") {
          const wanted = Object.entries(byConfig);
          const missing = wanted.filter(([k, v]) => JSON.stringify(o?.ownServer?.[k]) !== JSON.stringify(v)).map(([k, v]) => `${k}=${JSON.stringify(v)}`);
          if (!missing.length) return { met: true, why: `all ${offered.length} loaded up front: Filament's server's entry holds ${wanted.map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(", ")}` };
          return { met: false, why: `Filament's server's entry was opened without ${missing.join(", ")}, which ${of(ctx)} loads its tools up front for` };
        }
        const takes = trait(ctx.record, "tools.alwaysLoadUpfront");
        // Marked or not, a tool of an agent that loads no marked one up front waits behind its tool search.
        if (takes === false) return { met: false, why: `${of(ctx)} defers MCP tools and loads none up front for its mark: all ${offered.length} of Filament's are left to a tool search` };
        if (takes !== true) return { met: false, why: `no probe recorded whether ${of(ctx)} loads a tool marked to load up front${late.length ? `; unmarked: ${late.join(", ")}` : ""}` };
        return { met: !late.length, why: late.length ? `left to a tool search: ${late.join(", ")}` : "every one marked to load up front" };
      }
      return { met: false, why: `no probe recorded whether ${of(ctx)} defers MCP tools${late.length ? `; unmarked: ${late.join(", ")}` : ""}` };
    },
  },
  // Tools for files and commands: the loop's own hands, or the agent's own program's.
  "TL-04": {
    step: "open",
    test: (seen, ctx) => {
      if (ctx.agent === "native") {
        const offered = optionsOf(seen).at(-1)?.offered || [];
        const hands = ["read", "write", "edit", "grep", "bash"].filter((n) => !offered.includes(n));
        return { met: !hands.length, why: hands.length ? `missing: ${hands.join(", ")}` : "its own hands" };
      }
      const own = trait(ctx.record, "tools.own.hands");
      return { met: Array.isArray(own) && own.length > 0, why: Array.isArray(own) ? `its own: ${own.join(", ")}` : `no probe recorded ${of(ctx)}'s own file and command tools` };
    },
  },
  // Background commands through Filament's, the agent's own background tasks off.
  "TL-05": {
    step: "open",
    test: (seen, ctx) => {
      const o = optionsOf(seen).at(-1);
      if (ctx.agent === "native") return { met: !!o?.offered.includes("bash_background"), why: "bash_background" };
      if (!o?.offered.includes("background_command")) return { met: false, why: "background_command is not offered" };
      if (o.claude?.env?.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS) return { met: true, why: "background_command, Claude Code's own background tasks off" };
      const own = trait(ctx.record, "tools.own.background");
      // Where a probe saw no config part them from its shell (Codex's: parity-probe.mjs `heldBack`), they stand by design:
      // background_command's own words ask for it in their place, which holds nothing back.
      const parted = trait(ctx.record, "tools.held.background") === false ? ": a probe saw no config part them from its shell" : "";
      return Array.isArray(own) && !own.length ? { met: true, why: "background_command; a probe saw it has none of its own" } : { met: false, why: Array.isArray(own) ? `its own ${own.join(", ")} stand beside background_command${parted}` : `background_command offered; no probe recorded whether ${of(ctx)} runs commands in the background itself` };
    },
  },
  // A language-server tool: Filament's, or the agent's own.
  "TL-07": {
    step: "open",
    test: (seen, ctx) => {
      const o = optionsOf(seen).at(-1);
      if (o?.offered.includes("lsp")) return { met: true, why: "Filament's lsp" };
      const own = trait(ctx.record, "tools.own.lsp");
      return { met: Array.isArray(own) && own.length > 0, why: Array.isArray(own) ? (own.length ? `its own: ${own.join(", ")}` : "neither Filament's nor one of its own") : `Filament's lsp is not offered, and no probe recorded one of ${of(ctx)}'s own` };
    },
  },
  "TL-08": heldBack("subagents", { names: ["Agent", "Task"] }),
  "TL-09": heldBack("wakes", { names: ["CronCreate", "CronDelete", "CronList", "ScheduleWakeup"] }),
  "TL-10": heldBack("memory", { env: "CLAUDE_CODE_DISABLE_AUTO_MEMORY" }),
  "TL-11": heldBack("artifacts", { env: "CLAUDE_CODE_DISABLE_ARTIFACT" }),
  "TL-12": heldBack("checklist", { names: ["TodoWrite"] }),
};
