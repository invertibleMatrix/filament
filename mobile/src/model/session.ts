import { idOf } from "../../../src/ui/rules/family.js";
import type { Reply } from "../../modules/filament-transport";

export function record(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid session");
  return value as Record<string, unknown>;
}

export function sessionPath(chain: string) {
  if (!idOf(chain)) throw new Error("Invalid session address");
  return `/api/sessions/${encodeURIComponent(chain)}` as const;
}

// The session inspector can still read a chat's local copy after it moved.
export function verifyOwner(reply: Reply, chain: string, archived = false) {
  if (reply.status !== 200 || reply.body.length > 1024 * 1024) throw new Error("Owner unavailable");
  const { sessions } = record(JSON.parse(reply.body));
  if (!Array.isArray(sessions) || sessions.length !== 1) throw new Error("Chat unavailable");
  const row = record(sessions[0]);
  if (row.id !== chain || (archived ? row.archived !== true : !!row.archived) || row.away || "there" in row) throw new Error("Wrong owner");
}

export function readSession(reply: Reply, chain: string) {
  if (reply.status !== 200 || reply.body.length > 4 * 1024 * 1024) throw new Error("Session unavailable");
  const data = record(JSON.parse(reply.body));
  const session = record(data.inForce);
  if (record(data.identity).chainId !== chain || session.archived || data.away || data.remote)
    throw new Error("Unexpected session");
  return { data, session };
}

function count(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Error("Invalid count");
  return value;
}

export function readUsage(reply: Reply, chain: string) {
  const { data } = readSession(reply, chain);
  const activity = record(data.activity);
  const cost = record(data.cost);
  const groups = [cost, record(cost.children), record(cost.cheap)];
  const requests = groups.map((group) => count(group.requests));
  const tokens = (key: string) => count(groups.reduce((n, group) => n + count(record(group.tokens)[key]), 0));
  const capped = record(cost.coverage).ringCapped;
  let priced = 0, unpriced = 0, pending = 0;
  for (const [i, group] of groups.entries()) {
    const known = count(group.pricedRequests);
    const missing = count(group.unpricedRequests);
    priced = count(priced + known);
    unpriced = count(unpriced + missing);
    pending = count(pending + count(requests[i] - known - missing));
  }
  if (typeof capped !== "boolean" || typeof cost.totalUsd !== "number" ||
      !Number.isFinite(cost.totalUsd) || cost.totalUsd < 0) throw new Error("Invalid usage");
  return {
    turns: count(activity.turns), toolRounds: count(activity.toolLegs), capped,
    direct: requests[0], agents: requests[1], memory: requests[2],
    input: tokens("input"), output: tokens("output"), cacheRead: tokens("cacheRead"), cacheWrite: tokens("cacheWrite"),
    usd: priced ? cost.totalUsd : null, unpriced, pending,
  };
}
