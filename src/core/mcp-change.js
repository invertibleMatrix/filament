// @ts-check
// The note a chat's MCP servers changed since the agent's last turn (HarnessV4_Settings_Plan HS-D25, TS-04): one text
// for Filament's own loop (agent/turn.js) and the coding agents whose session opened again with the chat's servers as
// they are now (acp/bridge.js). Pure.

/** The note's block among a coding agent's prompt blocks (context.js `ContextBlock`). */
export const MCP_CHANGE_BLOCK = "mcp-change";

/** How the loop names a server's tools, as Claude Code names them too. @param {string} n */
export const LOOP_TOOLS_OF = (n) => `its tools (mcp__${n}__…)`;

/**
 * The note the first turn after a change in a chat's MCP servers carries, on its newest message alone: whose tools are
 * gone — switched off or removed, or not answering this turn — and whose are new. Without it a model that called a
 * server's tools earlier goes on claiming them from the conversation. Null when the set is the same.
 * @param {readonly string[]} seen  the servers whose tools the agent's last turn had
 * @param {readonly string[]} now  the servers whose tools this turn offers
 * @param {readonly { name: string, conn?: unknown, problem?: string | null }[]} servers  this turn's, connected or not:
 *   one named here that did not connect is said as not answering — none for an agent that connects to them itself
 * @param {(name: string) => string} [toolsOf]  a server's tools in words, as the agent names them
 * @returns {{ gone: string[], added: string[], text: string } | null}
 */
export function mcpChangeNote(seen, now, servers, toolsOf = LOOP_TOOLS_OF) {
  const gone = seen.filter((n) => !now.includes(n));
  const added = now.filter((n) => !seen.includes(n));
  if (!gone.length && !added.length) return null;
  const lines = [
    ...gone.map((n) => {
      const failed = servers.find((s) => s.name === n && !s.conn);
      return failed
        ? `- ${n} did not answer this turn (${String(failed.problem || "no reason given").split("\n")[0].slice(0, 200)}): ${toolsOf(n)} are not offered now.`
        : `- ${n} was switched off or removed: ${toolsOf(n)} are gone.`;
    }),
    ...added.map((n) => `- ${n} was added: ${toolsOf(n)} are offered from this turn.`),
  ];
  return { gone, added, text: `[Filament: the MCP servers changed since your last turn. Go by the tools you have now, not by earlier turns:\n${lines.join("\n")}]` };
}
