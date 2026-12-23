// @ts-check
import { CliError } from "./client.js";

const pageSize = 500;
export const cacheReasons = new Set(["settings", "fork settings", "update", "upgrade", "machine", "destination", "remote access", "agent", "prefix missing", "history missing", "worker", "archive gap", "archive restored",
  "results", "view", "media", "project move", "compaction", "undo compaction", "fork", "rewind", "undo rewind", "cleared", "rounds", "declined", "effort", "rules", "thinking off", "window", "unexplained"]);
const location = /^(?:thinking|tool_choice|output_config\.effort|(?:tools|system|messages|input)(?:\.\d{1,9}(?:\.content\.\d{1,9})?)?)$/;

// Old servers can return unrelated events. Project only counters and known addresses, including for JSON.
function cacheEvent(e) {
  if (!["input-check", "round-cache", "prompt-rewrite", "thinking-refusal"].includes(e.type)) return null;
  const out = { type: e.type };
  if (e.type === "input-check") {
    for (const k of ["round", "projected", "counted", "ms"]) if (Number.isSafeInteger(e[k]) && e[k] >= 0) out[k] = e[k];
    if (e.counted === null) out.counted = null;
    if (["Claude", "OpenAI"].includes(e.provider)) out.provider = e.provider;
    if (["over", "large", "changed", "near"].includes(e.reason)) out.reason = e.reason;
    out.reused = e.reused === true;
    return out;
  }
  for (const key of ["round", "input", "cacheRead", "cacheWrite", "removed"])
    if (Number.isSafeInteger(e[key]) && e[key] >= 0) out[key] = e[key];
  for (const key of ["cost", "writeCost"]) if (Number.isFinite(e[key]) && e[key] >= 0) out[key] = e[key];
  for (const key of ["at", "changed"]) if (typeof e[key] === "string" && location.test(e[key])) out[key] = e[key];
  if (e.type === "prompt-rewrite" && cacheReasons.has(e.event)) out.event = e.event;
  if (e.type === "thinking-refusal") {
    out.retry = e.retryStatus === "failed" || e.retryStatus === "declined" ? e.retryStatus
      : e.retry ? "accepted" : out.removed ? "failed" : "none";
    out.verified = e.verified === true;
  }
  return out;
}

export async function savedCache(client, id) {
  const { turns } = await client.get("/sessions/" + encodeURIComponent(id) + "/transcript?limit=1&work=0");
  const latest = turns.at(-1);
  const events = [];
  let partial = false;
  for (const run of new Set(latest?.requestIds || [])) {
    let since = 0;
    for (;;) {
      let page;
      try {
        page = await client.get("/runs/" + encodeURIComponent(String(run)) + "/events?cache=1&limit=" + pageSize + "&since=" + since);
      } catch (e) {
        if (!e || typeof e !== "object" || !("status" in e) || e.status !== 404) throw e;
        partial = true;
        break;
      }
      if (page.gap) partial = true;
      for (const row of page.events) {
        const event = cacheEvent(row);
        if (event) events.push(event);
      }
      if (page.events.length < pageSize) break;
      const next = page.events.at(-1).n;
      if (!Number.isSafeInteger(next) || next <= since) throw new CliError("Invalid cache event page.");
      since = next;
    }
  }
  return { turn: latest?.n ?? null, partial, events };
}

export function cacheLine(e) {
  const parts = ["Round " + (e.round ?? "?")];
  if (e.type === "input-check") {
    parts.push("Local projection " + e.projected, (e.provider || "Provider") + " input count " + (e.counted ?? "unavailable"), e.reason, e.ms + " ms", e.reused && "reused");
    return parts.filter(Boolean).join(" · ");
  }
  if (e.type === "thinking-refusal") {
    parts.push("Reasoning refused", e.at && (e.verified ? e.at : e.at + " (unverified)"));
    parts.push(e.retry === "accepted" ? "Retry accepted" : e.retry === "declined" ? "Retry declined" : e.retry === "failed" ? "Retry failed" : "No retry");
  }
  if (e.type === "prompt-rewrite" && e.event === "thinking off") parts.push("This chat’s settings exclude earlier reasoning.");
  else if (e.type === "prompt-rewrite") parts.push("History changed", e.event === "upgrade" ? "The earlier version kept no record of this chat’s tools and instructions, so Filament wrote them again once." :
    e.event === "fork settings" ? "The fork reset Parallelize tasks to its inherited setting." :
    e.event === "machine" ? "The chat continued on another machine." :
    e.event === "remote access" ? "Full control changed on the paired machine." :
    e.event === "agent" ? "The agent this chat runs as, or its words, changed." :
    e.event === "rules" ? "The operator’s rules changed reasoning or tool choice." :
    e.event === "window" ? "The window had no room left for this round’s reasoning." :
    e.event === "unexplained" ? "Unexplained change. Please report the round and address." : e.event);
  if (e.changed) parts.push("First change at " + e.changed);
  if (e.removed != null) parts.push(e.removed + (e.removed === 1 ? " reasoning block omitted" : " reasoning blocks omitted"));
  if (e.input != null) parts.push(e.input + " new input");
  if (e.cacheRead != null) parts.push(e.cacheRead + " read");
  if (e.cacheWrite != null) parts.push(e.cacheWrite + " written");
  if (e.cost != null) parts.push("$" + e.cost.toFixed(6) + " request total");
  if (e.writeCost != null) parts.push("$" + e.writeCost.toFixed(6) + " writes at list price");
  return parts.filter(Boolean).join(" · ");
}
