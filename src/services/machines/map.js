// @ts-check
// The connections visible from this computer. An incoming pairing and the app's way out to a machine are
// independent. Only the machine id joins them. Older, unnamed pairings remain on the devices list.
import { deskMachineId, deskMachineName } from "../../core/desk-hidden.js";
import { GRANTS, heldGrant, machineIdOf } from "../devices.js";

/** @param {unknown} n */
const count = (n) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;
/** @param {unknown} n */
const measure = (n) => typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null;

/** The systems a machine's card names, in Node's words for them. */
const SYSTEMS = new Set(["win32", "darwin", "linux"]);

/**
 * Now reads at ten-second intervals. Past three of them, its counts no longer describe this machine.
 * A peer from before the models list marked who answers cannot report how many answer.
 * @param {{ activity?: any, caps?: any, models?: any }} data @param {number} now
 */
export function machineSummary({ activity, caps, models }, now) {
  const at = count(activity?.at);
  const works = count(activity?.works);
  const needs = count(activity?.needs);
  const busy = measure(caps?.cpu?.busyPercent);
  const cpus = count(caps?.cpu?.count);
  const totalBytes = count(caps?.memory?.totalBytes);
  const free = count(caps?.memory?.freeBytes);
  const gpus = Array.isArray(caps?.gpus) ? caps.gpus.length : null;
  const agents = Array.isArray(caps?.codingAgents) ? caps.codingAgents.filter((/** @type {any} */ n) => typeof n === "string" && n).slice(0, 8).map((/** @type {string} */ n) => n.slice(0, 40)) : null;
  /** @type {any[] | null} */
  const rows = Array.isArray(models?.models) ? models.models : null;
  return {
    system: SYSTEMS.has(caps?.platform) ? /** @type {string} */ (caps.platform) : null, agents,
    activity: at !== null && at <= now && now - at <= 30000 && works !== null && needs !== null ? { at, works, needs } : null,
    resources: cpus || totalBytes || gpus !== null ? {
      cpus, busyPercent: busy !== null && busy <= 100 ? busy : null, load1: measure(caps?.cpu?.load1),
      freeBytes: free !== null && totalBytes !== null && free <= totalBytes ? free : null, totalBytes, gpus,
    } : null,
    models: rows && (!rows.length || rows.some((r) => typeof r?.answers === "boolean")) ? rows.filter((r) => r?.answers === true).length : null,
  };
}

/** @param {any} d */
const grantsOf = (d) => d?.scope !== "agent" || d.revokedAt != null ? [] : GRANTS.filter((key) =>
  key === "copies" && heldGrant(d, "agents") || heldGrant(d, key) && (key !== "full" || heldGrant(d, "agents"))
);

/**
 * @typedef {{ access: string, grants: string[], lastSeenAt: number | null }} Incoming
 * @typedef {{ id: string, name: string, incoming: Incoming[], outgoing: ReturnType<typeof outgoing> | null }} Node
 * @typedef {{ state: "offline" | "online" | "update" | "refused" | "unknown", at: number, via?: string, connectMs?: number,
 *   access?: "view" | "full", agent?: any, caps?: any, models?: any, activity?: any }} Check
 */

/** @param {boolean} off @param {Check | undefined} check @param {number} now */
function outgoing(off, check, now) {
  const state = off ? "disconnected" : check?.state ?? "unknown";
  const online = state === "online" ? check : undefined;
  const full = online?.access === "full" ? online : undefined;
  return {
    state, checkedAt: off ? null : count(check?.at), via: online?.via ?? null, connectMs: count(online?.connectMs),
    access: online?.access ?? null, grants: full && full.agent !== undefined ? grantsOf(full.agent) : null,
    ...machineSummary(full ?? {}, now),
  };
}

/**
 * Only for the local owner. No network reads here. Without checks (the command line), an outgoing
 * entry describes a machine the app keeps, with no claim about its availability or access.
 * @param {{ here: { name: string, id?: string, caps?: any, models?: any, activity?: any }, machines?: { id: string, name: string, off?: boolean }[],
 *   devices?: any[] | null, checks?: Map<string, Check>, now?: number }} o
 */
export function machineMap({ here, machines = [], devices, checks, now = Date.now() }) {
  /** @type {Map<string, Node>} */
  const nodes = new Map();
  const own = deskMachineId(here.id);
  for (const m of machines) {
    const id = deskMachineId(m.id);
    if (id && id !== own && !nodes.has(id)) nodes.set(id, { id, name: deskMachineName(m.name, id), incoming: [], outgoing: outgoing(m.off === true, checks?.get(id), now) });
  }
  const list = Array.isArray(devices) ? devices : [];
  const agents = list.filter((d) => d?.scope === "agent" && d.revokedAt == null);
  /** The agents' device of a full device's machine: the one it minted, or the one its machine's key was given. @param {any} d */
  const agentOf = (d) => agents.find((a) => a.of === d.id) ?? (d.member ? agents.find((a) => a.member === d.member) : null) ?? null;
  for (const d of list) {
    const id = machineIdOf(d?.machine);
    if (!id || id === own || !d.id || d.revokedAt != null || (d.scope !== "view" && d.scope !== "full")) continue;
    const agent = d.scope === "full" ? agentOf(d) : null;
    // Expiry stops the app alone. Its agent can still use its own grants until revoked.
    const expired = d.expiresAt != null && (count(d.expiresAt) ?? 0) <= now;
    if (expired && !agent) continue;
    const name = agent?.from || String(d.name ?? "").replace(/^Filament app on /, "");
    /** @type {Node} */
    const node = nodes.get(id) ?? { id, name: deskMachineName(name, id), incoming: [], outgoing: null };
    node.incoming.push({ access: expired ? "expired" : d.scope, lastSeenAt: count(d.lastSeenAt), grants: grantsOf(agent) });
    nodes.set(id, node);
  }
  return { at: now, here: { name: deskMachineName(here.name, "This computer"), ...machineSummary(here, now) }, incomingKnown: Array.isArray(devices), nodes: [...nodes.values()] };
}
