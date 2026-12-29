// @ts-check
// The Library's rows at the foot of the left bar: each page's name and glyph, and how many it holds, from which lists.
// Without a document and without a request: the desktop's bar (sidebar.js) and the phone's app read the lists each its way.
import { AGENTS_LABEL } from "../../lib/agents-page.js";
import { listedSkills } from "./labels.js";

/**
 * The Library's six (proposal_ux §4.1, §4.15; Plugins, HarnessV4_SpacesPlugins_Plan B5, and Connectors, the
 * Designer's of 10-26, one row since the owner's of 11-09; Accounts & limits, the owner's design of 12-01): each
 * page's name, glyph and what it holds.
 */
export const LIBRARY = /** @type {const} */ ([
  { id: "agents", label: AGENTS_LABEL, icon: "atSign", tip: "Your orchestrators and worker agents, and the models each runs on by default" },
  { id: "skills", label: "Skills", icon: "wandSparkles", tip: "What every agent knows how to do" },
  { id: "memory", label: "Memory", icon: "brain", tip: "What Filament knows" },
  { id: "plugins", label: "Plugins & Connectors", icon: "puzzle", tip: "Your connectors (MCP servers) and Claude Code's and Codex's plugins: the tools your chats reach" },
  { id: "artifacts", label: "Artifacts", icon: "shapes", tip: "The pages your agents made" },
  { id: "accounts", label: "Accounts & limits", icon: "gauge", tip: "How much of each coding agent's plan is left, when it resets, and what is spending it" },
]);

/**
 * How many agents the Library holds, as the left bar counts them: each once, a plugin's agents too, which the page
 * lists (the Designer's of 10-26: a count is the rows its page shows). Null where the agents were not read.
 * @param {{ shipped?: any[], saved?: any[], plugins?: any[] } | null | undefined} agents
 * @returns {number | null}
 */
export function agentsCount(agents) {
  if (!agents) return null;
  const n = (/** @type {unknown} */ x) => (Array.isArray(x) ? x.length : 0);
  return n(agents.shipped) + n(agents.saved) + n(agents.plugins);
}

/**
 * Plugins & Connectors' count: the plugins installed, and the connectors its page lists that are no plugin's, those of
 * all chats and those only some Spaces and projects hold — a plugin's come with it, so each thing counts once (the
 * owner's of 11-09); a switch left for a server that is gone (`orphan`) is no connector. Null where a list was not read.
 * @param {any} plugins  `GET /api/plugins/installed` @param {any} connectors  `GET /api/mcp-servers?scope=all`
 * @param {any} where  `GET /api/mcp-servers/where`
 * @returns {number | null}
 */
export const pluginsCount = (plugins, connectors, where) =>
  plugins && connectors && where
    ? (Array.isArray(plugins.plugins) ? plugins.plugins.length : 0) + (Array.isArray(connectors.servers) ? connectors.servers.filter((/** @type {any} */ s) => s && !s.plugin && !s.orphan).length : 0) + (Array.isArray(where.held) ? where.held.length : 0)
    : null;

/** @param {any} list @returns {any[]} */
const rowsIn = (list) => (Array.isArray(list) ? list : []);
/**
 * The lists each page's count is read from, under /api, and the count of them: null where one was not read, never a guess.
 * @type {Readonly<Record<"agents" | "skills" | "memory" | "plugins" | "artifacts", { reads: readonly string[], count: (...read: any[]) => number | null }>>}
 */
export const LIBRARY_COUNTS = Object.freeze({
  agents: { reads: ["/agents"], count: agentsCount },
  skills: { reads: ["/skills?place=all"], count: (/** @type {any} */ s) => (s ? listedSkills(rowsIn(s.skills)).length : null) },
  // The claims of every scope.
  memory: { reads: ["/memory/claims/scopes"], count: (/** @type {any} */ s) => (s ? rowsIn(s.scopes).reduce((n, scope) => n + (Number(scope.claims) || 0), 0) : null) },
  // The connectors' rows its page opens on: all chats', yours and the plugins' on everywhere (the Designer's of 10-26).
  plugins: { reads: ["/plugins/installed", "/mcp-servers?scope=all", "/mcp-servers/where"], count: pluginsCount },
  artifacts: { reads: ["/artifacts"], count: (/** @type {any} */ a) => (a ? rowsIn(a.artifacts).length : null) },
});
