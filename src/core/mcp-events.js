// @ts-check
// The public shapes for the MCP Events extension. Only these facts cross the boundary.
// A grant is a separate read permission issued by the owner. An MCP turn never supplies one.
import { randomUUID } from "node:crypto";
import { FLOW_STATES } from "./flow.js";
import { sha256, shortHash } from "./hash.js";
import { NO_PROJECT_ID } from "./project-id.js";

/**
 * @typedef {{ id: string, projectId: string, chatId: string | null, events: readonly string[], issuedAt: number, expiresAt: number, webhook?: { origin: string, digest: string } }} EventGrant
 * @typedef {{ name: string, chatId: string | null }} EventFilter
 * @typedef {{ projectId: string, chatId: string, child: boolean }} Audience
 * @typedef {NonNullable<ReturnType<typeof turnEvent> | ReturnType<typeof inputEvent> | ReturnType<typeof flowEvent>>} Fact
 * @typedef {{ name: string, data: Fact["data"] }} EventFact
 * @typedef {EventFact & { eventId: string, timestamp: string }} Occurrence
 * @typedef {{ grantId: string, audience: Audience, event: Occurrence }} EventRecord
 */
export const EVENTS_EXTENSION = "io.modelcontextprotocol/events";
export const EVENTS_PROTOCOL = "2026-07-28";

const CHAT = /^[a-z0-9]{8}$/;
const FLOW = /^fl-[0-9a-f]{8}$/;
const STATES = [...FLOW_STATES, "removed"];
const OUTCOMES = ["done", "failed", "stopped"];
const chat = { type: "string", pattern: CHAT.source };
const inputSchema = { type: "object", properties: { chatId: chat }, additionalProperties: false };

/** @param {string} name @param {string} description @param {Record<string, unknown>} fields */
function descriptor(name, description, fields) {
  const properties = { chatId: chat, ...fields };
  return {
    name, description, delivery: ["poll", "push"], inputSchema,
    payloadSchema: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
  };
}

const inputId = { type: "string", pattern: "^[0-9a-f]{32}$" };
const types = [
  descriptor("turn.settled", "A chat turn finished, failed or was stopped.", { turn: { type: "integer", minimum: 0 }, outcome: { type: "string", enum: OUTCOMES } }),
  descriptor("input.needed", "A chat is waiting for the person's input.", { inputId }),
  descriptor("input.resolved", "A request for the person's input is no longer open.", { inputId }),
  descriptor("flow.changed", "A flow entered a new state or was removed.", { flowId: { type: "string", pattern: FLOW.source }, state: { type: "string", enum: STATES } }),
];

/** @param {unknown} id @returns {id is string} */
const isChat = (id) => typeof id === "string" && CHAT.test(id);
/** @param {unknown} id @returns {id is string} */
const isProject = (id) => typeof id === "string" && !!id && id !== NO_PROJECT_ID;

/** @param {EventGrant | null} grant @param {number} now @returns {grant is EventGrant} */
function active(grant, now) {
  return !!grant && !!grant.id && isProject(grant.projectId) && (grant.chatId === null || isChat(grant.chatId)) &&
    Array.isArray(grant.events) && Number.isSafeInteger(grant.issuedAt) && grant.issuedAt <= now &&
    Number.isSafeInteger(grant.expiresAt) && now < grant.expiresAt;
}

/** @param {EventGrant | null} grant @param {number} now */
export function eventCatalog(grant, now) {
  if (!active(grant, now)) return [];
  const offered = structuredClone(types.filter((t) => grant.events.includes(t.name)));
  if (grant.webhook) for (const type of offered) type.delivery.push("webhook");
  return offered;
}

export const eventTypes = () => types.map(({ name, description }) => ({ name, description }));

/** The owner authorizes an exact address. Store only its origin for display
 * and a digest to compare when the client supplies the address.
 * @param {unknown} address */
export function eventCallback(address) {
  if (typeof address !== "string" || address.length > 2048 || !/^https:\/\/[^/?#@]+(?:[/?]|$)/.test(address) ||
      /[\s\\#\u0000-\u001f\u007f]/.test(address)) return null;
  try {
    const url = new URL(address);
    if (!url.hostname || url.username || url.password || url.port === "0") return null;
    return { origin: url.origin, digest: sha256(address) };
  } catch { return null; }
}

/** @param {string} name */
export const knownEvent = (name) => types.some((t) => t.name === name);

/** @param {unknown} args @returns {args is {chatId?: string} | undefined} */
export function eventArguments(args) {
  return args === undefined || (!!args && typeof args === "object" && !Array.isArray(args) &&
    Object.keys(args).every((k) => k === "chatId") && (!("chatId" in args) || isChat(args.chatId)));
}

/** A request can narrow a grant to one chat. The project always comes from the grant.
 * @param {EventGrant | null} grant @param {string} name @param {unknown} args @param {number} now
 * @returns {EventFilter | null}
 */
export function eventFilter(grant, name, args, now) {
  if (!active(grant, now) || !grant.events.includes(name) || !knownEvent(name) || !eventArguments(args)) return null;
  if (grant.chatId && args?.chatId && args.chatId !== grant.chatId) return null;
  return { name, chatId: args?.chatId ?? grant.chatId };
}

const EXCLUDED = ["archived", "hidden", "routine", "ask", "agentDevice", "namedApart", "remoteThread"];
const KEYS = [...EXCLUDED, "flowBox", "beside", "fork"];

/**
 * Read only the visibility facts. `quiet` includes a chat kept to itself and its most recent turn
 * kept apart. A lookup failure must never make a chat public.
 * @param {string} chatId
 * @param {{ eventChat: (id: string, keys: string[]) => { id: string, project_id: string | null, kind: string, child: boolean, meta: any } | null, agentsChat: (id: string) => boolean }} archive
 * @param {(id: string) => boolean} quiet
 * @returns {Audience | null}
 */
export function eventAudience(chatId, archive, quiet) {
  if (!isChat(chatId)) return null;
  try {
    const row = archive.eventChat(chatId, KEYS);
    if (!row || row.id !== chatId || !isProject(row.project_id) || !["interactive", "fork"].includes(row.kind)) return null;
    const meta = row.meta;
    if (!meta || typeof meta !== "object" || Array.isArray(meta) || typeof row.child !== "boolean") return null;
    if (EXCLUDED.some((k) => meta[k]) || archive.agentsChat(chatId) !== false || quiet(chatId) !== false) return null;
    const child = row.child || row.kind === "fork" || !!(meta.fork || meta.flowBox || meta.beside);
    return { chatId, projectId: row.project_id, child };
  } catch {
    return null;
  }
}

/** @param {string} chatId @param {{turn: number | null, failed?: boolean, stopped?: boolean, paused?: boolean}} t */
export function turnEvent(chatId, t) {
  const turn = t.turn;
  if (!isChat(chatId) || turn === null || !Number.isSafeInteger(turn) || turn < 0 || t.paused) return null;
  return { name: "turn.settled", data: { chatId, turn, outcome: t.stopped ? "stopped" : t.failed ? "failed" : "done" } };
}

/** One opaque reference for both changes. A request id can contain an upstream's own words.
 * @param {string} chatId @param {{ id: string, open: boolean, kind?: string, to?: string }} ask
 */
export function inputEvent(chatId, ask) {
  if (!isChat(chatId) || ask.kind === "lead" || ask.to === "lead" || typeof ask.open !== "boolean" || typeof ask.id !== "string" || !ask.id) return null;
  return { name: ask.open ? "input.needed" : "input.resolved", data: { chatId, inputId: shortHash(JSON.stringify([chatId, ask.id]), 32) } };
}

/** @param {string} chatId @param {{ id: string, state: string }} flow */
export function flowEvent(chatId, flow) {
  if (!isChat(chatId) || typeof flow.id !== "string" || !FLOW.test(flow.id) || !STATES.includes(flow.state)) return null;
  return { name: "flow.changed", data: { chatId, flowId: flow.id, state: flow.state } };
}

/** A record read back from storage must still have exactly the public fields and values.
 * @param {EventFact} fact
 */
function publicFact({ name, data }) {
  if (!isChat(data?.chatId) || Array.isArray(data)) return false;
  const size = Object.keys(data).length;
  if (name === "turn.settled" && "turn" in data)
    return size === 3 && Number.isSafeInteger(data.turn) && data.turn >= 0 && OUTCOMES.includes(data.outcome);
  if (name === "flow.changed" && "flowId" in data)
    return size === 3 && typeof data.flowId === "string" && FLOW.test(data.flowId) && STATES.includes(data.state);
  return (name === "input.needed" || name === "input.resolved") && size === 2 && "inputId" in data &&
    typeof data.inputId === "string" && /^[0-9a-f]{32}$/.test(data.inputId);
}

/** Assign once before recording, never on replay or separately for each transport.
 * @param {EventFact} fact @param {number} at @returns {Occurrence}
 */
export function eventOccurrence(fact, at) {
  if (!publicFact(fact)) throw new TypeError("Invalid public event");
  return { eventId: randomUUID(), name: fact.name, timestamp: new Date(at).toISOString(), data: { ...fact.data } };
}

/**
 * Captured scope and present scope must both allow this record. In particular, detaching a
 * thread does not turn its old events into project-wide history. Pass the current grant on
 * every delivery, or null after revocation.
 * @param {EventGrant | null} grant @param {EventFilter} filter @param {EventRecord} record
 * @param {Audience | null} current @param {number} now
 */
export function eventVisible(grant, filter, record, current, now) {
  if (!active(grant, now) || !current || grant.id !== record?.grantId) return false;
  const { event, audience } = record;
  const { chatId, projectId } = current;
  if (!audience || !event || typeof event.timestamp !== "string") return false;
  if (event.name !== filter.name || !grant.events.includes(event.name) || !publicFact(event)) return false;
  const at = Date.parse(event.timestamp);
  // A clock correction can put a committed record ahead of now. Its grant window still applies.
  return at >= grant.issuedAt && at < grant.expiresAt && new Date(at).toISOString() === event.timestamp &&
    Object.keys(event).length === 4 && typeof event.eventId === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(event.eventId) &&
    projectId === grant.projectId && projectId === audience.projectId && isChat(chatId) && chatId === audience.chatId &&
    chatId === event.data.chatId && (filter.chatId === null || filter.chatId === chatId) &&
    (grant.chatId === chatId || (grant.chatId === null && current.child === false && audience.child === false));
}
