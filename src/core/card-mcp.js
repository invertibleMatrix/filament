// @ts-check
// Which of a chat's MCP servers an agent's card gives it (`servers`): a list of their names, or null for every one the
// chat has. Its MCP switch (`toolsOff`) stands above the list. Held where a card's switches are: a sub-agent is not
// given the others, and a chat held to its card (core/meta-words.js `cardHold`) keeps its tools listed, for its cache,
// and is refused each call of one; a website's visitor, who cannot change the agent, is not given them either.

/** The most servers a card names. */
export const CARD_SERVERS_MOST = 50;
/** An MCP server's name, as services/session-settings.js `mcpServerProblem` takes one. */
export const SERVER_NAME_RE = /^[a-z][a-z0-9-]{0,31}$/;

/**
 * The servers a card gives its agent, by name: none with its MCP switch off, null for every one of the chat's.
 * @param {{ toolsOff?: readonly string[] | null, servers?: readonly string[] | null } | null | undefined} card
 * @returns {readonly string[] | null}
 */
export const cardServers = (card) => (card?.toolsOff?.includes("mcp") ? [] : Array.isArray(card?.servers) ? card.servers : null);

/** Whether a card's servers (`cardServers`) hold one. @param {readonly string[] | null} servers @param {unknown} name */
export const givesServer = (servers, name) => servers === null || servers.includes(String(name));

/**
 * What two cards both leave an agent: neither one's tools off, and the servers each gives.
 * @param {{ toolsOff?: readonly string[] | null, servers?: readonly string[] | null } | null | undefined} a
 * @param {{ toolsOff?: readonly string[] | null, servers?: readonly string[] | null } | null | undefined} b
 * @returns {{ toolsOff: string[], servers: readonly string[] | null }}
 */
export function bothCards(a, b) {
  const [mine, theirs] = [cardServers(a), cardServers(b)];
  return { toolsOff: [...new Set([...(a?.toolsOff || []), ...(b?.toolsOff || [])])], servers: mine === null ? theirs : theirs === null ? mine : mine.filter((n) => theirs.includes(n)) };
}

/** The server of a tool's whole name (`mcp__<server>__<tool>`), or null for any other tool. @param {unknown} tool */
export const serverOfTool = (tool) => /^mcp__([a-z][a-z0-9-]{0,31})__/i.exec(String(tool ?? ""))?.[1].toLowerCase() ?? null;
