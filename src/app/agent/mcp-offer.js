// @ts-check
// What the native loop offers of a connected MCP server (s6 g-client). The client carries a server whole — every tool it
// lists, each with its whole description — and the loop's own request takes, as it always took, the first
// NATIVE_TOOLS_MAX of them, each description to NATIVE_DESCRIPTION_MAX characters, a later tool whose model-facing name
// meets an earlier one's left out: the bytes a chat's prompt cache holds stay as they were. What it leaves out is said
// on the turn's record. g-native replaces this view with the gateway's shaping.

/** The tools of one server the native loop's request carries at most. */
export const NATIVE_TOOLS_MAX = 100;
/** The characters of a tool's description the native loop's request carries at most. */
export const NATIVE_DESCRIPTION_MAX = 2000;

/**
 * What a server lists past the tools the loop offers of one (`at`): the names past it, and whether its listing ended
 * before its last page (`more`: a page with none, one asked already, or past the client's page limit).
 * @typedef {{ at: number, names: string[], more: boolean }} Capped
 */

/**
 * A connection's tools as the native loop offers them: `tools` in the server's order, `dropped` the server's names of
 * those whose model-facing name met an earlier one's, `capped` what is past NATIVE_TOOLS_MAX, or null.
 * @param {{ tools: import("../../adapters/tools/mcp-client.js").McpTool[], more?: boolean }} conn
 * @returns {{ tools: import("../../adapters/tools/mcp-client.js").McpTool[], dropped: string[], capped: Capped | null }}
 */
export function nativeOffer(conn) {
  /** @type {import("../../adapters/tools/mcp-client.js").McpTool[]} */
  const tools = [];
  /** @type {string[]} */
  const dropped = [];
  /** @type {string[]} */
  const over = [];
  const seen = new Set();
  for (const t of conn.tools) {
    if (tools.length >= NATIVE_TOOLS_MAX) {
      over.push(t.tool);
      continue;
    }
    if (seen.has(t.name)) {
      dropped.push(t.tool);
      continue;
    }
    seen.add(t.name);
    tools.push(t.description.length > NATIVE_DESCRIPTION_MAX ? { ...t, description: t.description.slice(0, NATIVE_DESCRIPTION_MAX) } : t);
  }
  return { tools, dropped, capped: over.length || conn.more ? { at: NATIVE_TOOLS_MAX, names: over, more: !!conn.more } : null };
}
