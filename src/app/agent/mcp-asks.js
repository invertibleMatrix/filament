// @ts-check
// What a chat's MCP servers ask of its native turn (s6 g-asks): their roots, the folder they work in, said again to a
// server when a turn works in another (the chat moved, a worker's worktree); a question one asks in the middle of a
// call of its tools, put on that call's card and its answer sent back as MCP has it; one asked outside any call, which
// no card can take, cancelled. Sampling is not served, so not said in initialize (g-sampling).
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { fromElicitation, toElicitation } from "../../adapters/agents/asks.js";

/** @typedef {import("../../adapters/tools/mcp-client.js").McpHandlers} McpHandlers */
/** @typedef {NonNullable<McpHandlers["requests"]>} McpServed */
/** @typedef {import("../../adapters/agents/asks.js").AskForm} AskForm @typedef {import("../../adapters/agents/asks.js").AskAnswer} AskAnswer */

/** The roots a server is given: the one folder it works in. @param {string} folder */
export const rootsOf = (folder) => ({ roots: [{ uri: pathToFileURL(folder).href, name: basename(folder) || folder }] });

/**
 * A turn's handlers for its servers' connections: their roots, and a question asked outside any call, cancelled and
 * said (`said`, a line for the turn's changes). `asks: false` (a worker's servers of its own, whose questions nobody
 * answers yet): no question is said to be answered at all, so a server that carries on without asking does.
 * @param {string} folder @param {(line: string) => void} said @param {{ asks?: boolean }} [o] @returns {McpHandlers}
 */
export function turnHandlers(folder, said, { asks = true } = {}) {
  return {
    requests: {
      "roots/list": async () => rootsOf(folder),
      ...(asks
        ? {
            "elicitation/create": async (/** @type {any} */ params) => {
              said(`agent: an MCP server asked “${String(params?.message || "a question").slice(0, 80)}” outside any call of its tools, where no card can take it: cancelled`);
              return { action: "cancel" };
            },
          }
        : {}),
    },
  };
}

/**
 * What a call of an MCP tool serves of its server's questions: its form, or a link to open, put on the call's card
 * (`ask`), and the person's answer sent back as MCP has it — none, cancelled. One the card cannot draw is declined, said.
 * @param {string} server @param {(form: AskForm, gone: AbortSignal) => Promise<AskAnswer | null>} ask
 * @param {(line: string) => void} said @returns {McpServed}
 */
export function callServes(server, ask, said) {
  return {
    "elicitation/create": async (params, { signal: gone }) => {
      const form = fromElicitation(params, { agent: server });
      if (typeof form === "string") {
        said(`agent: the MCP server ${server} asked “${String(params?.message || "a question").slice(0, 80)}” in a way the card cannot draw (${form}): declined`);
        return { action: "decline" };
      }
      form.detail = "an MCP server, asking in the middle of its tool's call";
      return toElicitation(form, (await ask(form, gone)) ?? { outcome: "cancelled" });
    },
  };
}

/**
 * Each live connection told its roots changed where the folder it was last given (`told`) is not this turn's. One
 * this turn made (`fresh`) asks for them as it needs them: it is only noted. One made otherwise — behind an earlier
 * turn, from that turn's folder — is told too, as nobody knows which folder it was given.
 * @param {WeakMap<object, string>} told
 * @param {{ conn: { alive: () => boolean, notify?: (method: string, params?: any) => Promise<void> } | null, fresh: boolean }[]} servers
 * @param {string} folder
 */
export function tellRoots(told, servers, folder) {
  for (const { conn: c, fresh } of servers) {
    if (!c?.alive() || !c.notify) continue;
    const was = told.get(c);
    told.set(c, folder);
    if (was === undefined ? !fresh : was !== folder) void c.notify("notifications/roots/list_changed").catch(() => {});
  }
}
