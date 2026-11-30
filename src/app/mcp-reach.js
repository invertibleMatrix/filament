// @ts-check
// What each chat's agent was last given of its MCP servers (s6 g-ui), for the chat's MCP servers panel: each server
// reached or not, and of its tools how many the agent has in its own list, how many through Filament's lookup and how
// many no way. A coding agent's turns hear it at Filament's door (http/mcp-connector.js), the loop's as they offer the
// servers' tools (app/agent/turn.js). Kept in memory until Filament stops, as a server's test is.
import { redactSecrets } from "../core/redact.js";

/** @typedef {import("../core/ports.js").McpReach} McpReach */
/**
 * A server as the chat's agent was last given it (`McpReach`): `agent`, whose; `tools`, null where it was never
 * listed to it; `at`, when it was heard of.
 * @typedef {{ agent: string, tools: number | null, direct: number, door: number, left: number, problem: string | null, stale: boolean, at: number }} Reached
 */

/** The most chats kept, the one heard of longest ago let go first. */
const CHATS_MOST = 500;

/**
 * A server the chat's agent could not reach, on the chat's page (the run's `agent-notice`, a line of its own beside the
 * reply): what the agent was given of it, and why.
 * @param {McpReach} r @param {string} agent
 */
export const unreachedNotice = (r, agent) => ({
  type: "agent-notice",
  severity: "warning",
  title: r.stale
    ? `MCP server ${r.server} did not answer: ${agent} was given the tools it last listed, and each call of them says it is down`
    : `MCP server ${r.server} could not be reached: ${agent} has none of its tools`,
  ...(r.problem ? { description: redactSecrets(r.problem) } : {}),
});

/** @param {{ now?: () => number }} [o] */
export function createMcpReach({ now = Date.now } = {}) {
  /**
   * Each chat's servers, and by server the agent its page said it down for since it last answered (`said`), oldest heard
   * of first. @type {Map<string, { servers: Map<string, Reached>, said: Map<string, string> }>}
   */
  const chats = new Map();
  return {
    /**
     * What a turn of the chat met of one of its servers, kept: the counts as they were where it names none, and the
     * same agent's. → whether it is down and the chat's page has not said so to this agent since it last answered —
     * whatever its words, which a server's own output may change at each try —, which the turn then says (`said`).
     * @param {string} chat @param {string} agent @param {McpReach} r @returns {{ down: boolean }}
     */
    note(chat, agent, r) {
      const c = chats.get(chat) ?? { servers: new Map(), said: new Map() };
      chats.delete(chat);
      chats.set(chat, c);
      for (const k of chats.keys()) {
        if (chats.size <= CHATS_MOST) break;
        chats.delete(k);
      }
      const was = c.servers.get(r.server);
      const problem = r.problem ? redactSecrets(r.problem) : null;
      const kept = r.tools == null && was?.agent === agent ? was : null;
      c.servers.set(r.server, {
        agent,
        tools: r.tools ?? kept?.tools ?? null,
        direct: r.tools != null ? (r.direct ?? 0) : (kept?.direct ?? 0),
        door: r.tools != null ? (r.door ?? 0) : (kept?.door ?? 0),
        left: r.tools != null ? (r.left ?? 0) : (kept?.left ?? 0),
        problem,
        stale: !!problem && !!r.stale,
        at: now(),
      });
      if (!problem) c.said.delete(r.server);
      return { down: !!problem && c.said.get(r.server) !== agent };
    },
    /**
     * A server the chat's page owes this agent a line for (`note`'s `down`), as it stands now — asked as the line is
     * shown, which may be well after it was met: null where it answered since, or the line was said.
     * @param {string} chat @param {string} server @param {string} agent @returns {McpReach | null}
     */
    owed(chat, server, agent) {
      const c = chats.get(chat);
      const r = c?.servers.get(server);
      return c && r?.problem && c.said.get(server) !== agent ? { server, problem: r.problem, stale: r.stale } : null;
    },
    /**
     * The chat's page said the server down to this agent, where it showed the line (`unreachedNotice`): not again until
     * it answers. One that answered since is not marked. @param {string} chat @param {string} server @param {string} agent
     */
    said(chat, server, agent) {
      const c = chats.get(chat);
      if (c?.servers.get(server)?.problem) c.said.set(server, agent);
    },
    /** The chat's servers as its agent was last given them, by name: none for a chat none was heard of. @param {string} chat */
    of(chat) {
      return /** @type {ReadonlyMap<string, Reached>} */ (chats.get(chat)?.servers ?? new Map());
    },
  };
}
