// @ts-check
// The MCP servers a coding agent's session opens with besides Filament's own (HarnessV4_Overnight_Plan OV-D15, OV-D16):
// its upstream's own `mcpServers` and the harness chat's (`plugins.mcp`), on one name the chat's. One list here, then
// each agent's own field: ACP's session params, Codex's config keys, Cursor's SDK option. The chat's come as Filament's
// MCP door gives them (http/mcp-connector.js, s6 g-gateway): an address each, under the server's own name, which an
// agent that takes MCP over stdio alone reaches through Filament's relay. The record's words name what was given and
// what was left out, and why — a name and a transport, never a value of an env or a header. A session of another
// machine's agents' chat is given none.

import { shortHash } from "../../core/hash.js";
import { isList, listOf } from "../../core/lists.js";
import { MCP_CONNECT_TIMEOUT_MS } from "../tools/mcp-client.js";
import { atDoor, withShape } from "./turn-bridge.js";

/** @typedef {import("./turn-bridge.js").ChatServer} ChatServer */
/**
 * A server as an agent is given it: stdio (`command`, `args`, `env` as a map, `cwd` where its field carries one) or
 * over HTTP (`url`, `headers` as a map; `type` "sse" for the older HTTP+SSE, else streamable HTTP). The person's clocks
 * (`startupTimeoutSec`, `toolTimeoutSec`) for an agent that keeps clocks of its own around a server (Codex).
 * @typedef {{ name: string, command?: string, args: string[], env: Record<string, string>, cwd?: string, url?: string, type?: "http" | "sse", headers: Record<string, string>,
 *   startupTimeoutSec?: number, toolTimeoutSec?: number }} Given
 */
/** The person's clocks of a chat's server, where they set them. @param {ChatServer} s */
const clocksOf = (s) => ({
  ...(Number(s.startupTimeoutSec) > 0 ? { startupTimeoutSec: Number(s.startupTimeoutSec) } : {}),
  ...(Number(s.toolTimeoutSec) > 0 ? { toolTimeoutSec: Number(s.toolTimeoutSec) } : {}),
});
/**
 * How long Codex waits for a server to start, s, over the door's or its own start: the person's clock, else the
 * door's time to connect (MCP_CONNECT_TIMEOUT_MS), and a margin for the door between — Codex's own is 10 s, which a
 * server the door starts as the agent connects may outlast.
 */
const CODEX_START_MARGIN_S = 5;
/**
 * The clock Codex is told to keep on a server's calls where the person set none, s: Codex keeps one of its own on every
 * call (60 s unless told), which a long call of the person's would meet — a day, the longest a person's own limit goes
 * (`toolTimeoutSec`), so the call ends when the server answers or the chat is stopped, as it does in Filament's own loop.
 */
const CODEX_CALL_CLOCK_S = 86_400;
/** The clock Codex is told to keep on a server's calls, s: the person's, or a day's, with the door's margin. @param {{ toolTimeoutSec?: number }} s */
const codexCallClockS = (s) => (Number(s.toolTimeoutSec) > 0 ? Number(s.toolTimeoutSec) : CODEX_CALL_CLOCK_S) + CODEX_START_MARGIN_S;
/**
 * The largest tool schema Codex is told to declare typed, bytes, on every server entry Filament gives it
 * (`tool_input_schema_max_bytes`): past its own (45,691 bytes on 0.163, `tools.schemaWholeUpTo`) it declares a tool
 * untyped, its model left to guess its input. As the probe lifted it (`tools.schemaLifted`): past any schema a server
 * serves, so a tool's own size is what the agent's budget weighs.
 */
export const CODEX_SCHEMA_BYTES = 100_000_000;
/** The ways of lifting a cut of Codex's that its server entries set (core/tool-limits.js `withLifts`): the schema's cap. */
export const CODEX_LIFTS = Object.freeze({ schema: Object.freeze(["server"]) });

/** A map of strings from an upstream's env, which may be written as ACP's own list. @param {any} env */
const mapOf = (env) =>
  Array.isArray(env)
    ? Object.fromEntries(env.filter((e) => e && typeof e.name === "string").map((e) => [e.name, String(e.value ?? "")]))
    : env && typeof env === "object"
      ? Object.fromEntries(Object.entries(env).map(([k, v]) => [k, String(v)]))
      : {};

/**
 * The agent's own servers, its upstream's `mcpServers` (Settings › Coding agents), as the chat's list holds a server:
 * stdio alone, each by its name, else its command. A turn gives them through Filament's MCP door with the chat's (app/
 * acp-turn.js, s6 g-agy), so their tools are shaped for the agent's program and weighed with the rest where it keeps
 * only so much of them. @param {any} acp @returns {ChatServer[]}
 */
export const upstreamServersOf = (acp) =>
  (Array.isArray(acp?.mcpServers) ? acp.mcpServers : [])
    .filter((/** @type {any} */ x) => x && typeof x.command === "string" && x.command)
    .map((/** @type {any} */ x) => ({ name: String(x.name || x.command), command: String(x.command), args: Array.isArray(x.args) ? x.args.map(String) : [], env: mapOf(x.env) }));

/**
 * The servers an agent's session opens with, in one shape, and the record's words for the chat's. One of the chat's
 * marked `own` is the agent's own at Filament's door (`upstreamServersOf`), given there in place of its stdio entry.
 * @param {any} acp  the upstream's agent settings: its own `mcpServers` (stdio entries)
 * @param {readonly ChatServer[] | null | undefined} chat  the chat's own (`plugins.mcp`), as its settings hold them
 * @param {{ title: string, http: boolean, cwd: boolean, fenced?: boolean, relay?: ((s: { name: string, url: string }) => Given) | null, clocks?: boolean, shape?: { limits: { agent: string, probedOn: string } | null | undefined, base: string, door?: boolean } | null }} o
 *   `title`: the agent's name in the words; `http`: it takes MCP over HTTP; `cwd`: its field carries a stdio server's
 *   folder; `fenced`: a session of another machine's agents' chat (app/acp-turn.js), given none of this machine's
 *   servers, its upstream's nor the chat's; `relay`: for an agent without `http`, a server at an address of Filament's
 *   (one that names no header) as the agent starts Filament's relay to it over stdio (acp/toolset.js); `clocks`: the
 *   agent is given the person's clocks (Codex), so a change of them is one of what it holds; `shape`: the agent's probed
 *   limits and Filament's own address, so a server at Filament's MCP door is reached at an address that names them, and
 *   the door shapes its tools for the agent's program (turn-bridge.js `withShape`, s6 g-shape) — `door`, for a session
 *   that has Filament's door too (s6 g-door)
 * @returns {{ servers: Given[], words: string[], key: string, door: string[] }}  `key`: the chat's list as the session
 *   holds it, which a change of opens the session again (OV-D18); `door`: the names of the chat's servers given at
 *   Filament's MCP door (`shape.base`'s), over HTTP or through the relay
 */
export function serversFor(acp, chat, { title, http, cwd, fenced = false, relay = null, clocks = false, shape = null }) {
  if (fenced) {
    const own = Array.isArray(acp?.mcpServers) ? acp.mcpServers.filter((x) => x && typeof x.command === "string" && x.command).length : 0;
    return { servers: [], words: own ? [`mcp: ${title}'s own MCP servers (its upstream's mcpServers) are not given: the session is another machine's agents' chat`] : [], key: "", door: [] };
  }
  // The agent's own, but those the door gives in their place.
  const ownAtDoor = new Set(listOf(chat).filter((e) => e.own === true).map((e) => e.name));
  /** @type {Given[]} */
  const servers = upstreamServersOf(acp)
    .filter((x) => !ownAtDoor.has(x.name))
    .map((x) => ({ name: x.name, command: String(x.command), args: x.args || [], env: x.env || {}, headers: {} }));
  /** @type {string[]} */
  const given = [];
  /** @type {string[]} */
  const words = [];
  /** @type {string[]} */
  const door = [];
  for (const entry of listOf(chat)) {
    const doored = !!entry.url && !entry.command && !!shape?.base && atDoor(shape.base, entry.url);
    // Where the agent keeps the person's clocks (Codex), its address names the one it is told, which the door hands a
    // long call back by (s6 g-time).
    const s = doored && (shape?.limits || shape?.door === true) ? { ...entry, url: withShape(String(entry.url), shape?.limits, shape?.door === true, clocks ? codexCallClockS(entry) : null) } : entry;
    const relayed = s.url && !s.command && !http && relay && !Object.keys(s.headers || {}).length ? relay({ name: s.name, url: String(s.url) }) : null;
    if (s.url && !s.command && !http && !relayed) {
      words.push(`mcp: the chat's server ${s.name} is not given to ${title}: it is reached over HTTP, and ${title} takes MCP over stdio only (mcpCapabilities.http)`);
      continue;
    }
    const at = servers.findIndex((x) => x.name === s.name);
    if (at >= 0) {
      words.push(`mcp: the chat's server ${s.name} is given in place of ${title}'s own of that name (its upstream's mcpServers)`);
      servers.splice(at, 1);
    }
    if (doored) door.push(s.name);
    const its = s.own === true ? `, ${title}'s own` : "";
    if (relayed) {
      servers.push({ ...relayed, ...clocksOf(s) });
      given.push(`${s.name} (stdio, through Filament's relay${its})`);
    } else if (s.command) {
      const folder = typeof s.cwd === "string" && s.cwd.trim() ? s.cwd.trim() : "";
      servers.push({ name: s.name, command: s.command, args: Array.isArray(s.args) ? s.args.map(String) : [], env: mapOf(s.env), ...(folder && cwd ? { cwd: folder } : {}), headers: {}, ...clocksOf(s) });
      if (folder && !cwd) words.push(`mcp: the chat's server ${s.name} starts where ${title} starts it: its folder (${folder}) has no place in what ${title} is given`);
      given.push(`${s.name} (stdio${its})`);
    } else {
      const sse = s.type === "sse";
      servers.push({ name: s.name, url: String(s.url), ...(sse ? { type: /** @type {const} */ ("sse") } : {}), args: [], env: {}, headers: mapOf(s.headers), ...clocksOf(s) });
      given.push(`${s.name} (${sse ? "sse" : "http"}${its})`);
    }
  }
  if (given.length) words.unshift(`mcp: the chat's MCP server${given.length === 1 ? "" : "s"} given to ${title}: ${given.join(", ")}`);
  return { servers, words, key: chatKeyOf(chat, { clocks }), door };
}

/**
 * The chat's list as a session holds it (OV-D18): a change of it opens the session again. At Filament's MCP door that
 * is each server's name and address, and the count of the person's edits that changed its tools (`edits`): a renewal,
 * or an edit that leaves its tools as they were, opens nothing again. Its clocks count for an agent given them
 * (`clocks`: Codex, whose thread opens again by resuming it, its history whole) and for no other, which is never told
 * them. A hash, since a list given with no door may carry a secret in an env or a header, and a session's record is
 * kept on disk; "" for none. A server's `load` is Filament's own loop's (E49) and no agent is given it, and its `note`
 * reaches the agent in its standing context (app/agent-context.js), so a change of either alone opens nothing again.
 * @param {readonly ChatServer[] | null | undefined} chat @param {{ clocks?: boolean }} [o]
 */
export const chatKeyOf = (chat, { clocks = false } = {}) =>
  isList(chat) && chat.length
    ? shortHash(JSON.stringify(chat.map(({ load: _loop, note: _said, toolTimeoutSec, startupTimeoutSec, ...s }) => (clocks ? { ...s, toolTimeoutSec, startupTimeoutSec } : s))))
    : "";

/**
 * ACP's `mcpServers` (session/new, load, resume, fork): stdio as `{ name, command, args, env: [{ name, value }] }`,
 * HTTP as `{ type: "http", name, url, headers: [{ name, value }] }` (`type: "sse"` for the older transport).
 * @param {readonly Given[]} servers
 */
export const acpServers = (servers) =>
  servers.map((s) =>
    s.url
      ? { type: s.type || "http", name: s.name, url: s.url, headers: Object.entries(s.headers).map(([name, value]) => ({ name, value })) }
      : { name: s.name, command: String(s.command), args: s.args, env: Object.entries(s.env).map(([name, value]) => ({ name, value })) },
  );

/**
 * Codex's config, one dotted key per server (`mcp_servers.<name>`) so the person's own Codex servers stay: stdio as
 * `{ command, args, env, cwd }`, streamable HTTP as `{ url, http_headers }`. Codex's own clocks around each: its time
 * to start, the person's or the door's own (`CODEX_START_MARGIN_S`), and its calls', the person's or a day's
 * (`CODEX_CALL_CLOCK_S`), each with the margin for the door between; and the size of a schema it declares typed
 * (`CODEX_SCHEMA_BYTES`).
 * @param {readonly Given[]} servers
 * @returns {Record<string, any>}
 */
export const codexServers = (servers) =>
  Object.fromEntries(
    servers.map((s) => [
      `mcp_servers.${s.name}`,
      {
        ...(s.url
          ? { url: s.url, ...(Object.keys(s.headers).length ? { http_headers: s.headers } : {}) }
          : { command: s.command, args: s.args, ...(Object.keys(s.env).length ? { env: s.env } : {}), ...(s.cwd ? { cwd: s.cwd } : {}) }),
        startup_timeout_sec: (s.startupTimeoutSec || MCP_CONNECT_TIMEOUT_MS / 1000) + CODEX_START_MARGIN_S,
        tool_timeout_sec: codexCallClockS(s),
        tool_input_schema_max_bytes: CODEX_SCHEMA_BYTES,
      },
    ]),
  );

/**
 * Cursor's SDK option `mcpServers`, by name: stdio as `{ command, args, env, cwd }`, HTTP as `{ type: "http", url,
 * headers }` (`type: "sse"` for the older transport).
 * @param {readonly Given[]} servers
 * @returns {Record<string, any>}
 */
export const cursorServers = (servers) =>
  Object.fromEntries(
    servers.map((s) => [
      s.name,
      s.url
        ? { type: s.type || "http", url: s.url, ...(Object.keys(s.headers).length ? { headers: s.headers } : {}) }
        : { command: s.command, args: s.args, ...(Object.keys(s.env).length ? { env: s.env } : {}), ...(s.cwd ? { cwd: s.cwd } : {}) },
    ]),
  );
