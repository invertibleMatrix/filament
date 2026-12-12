// @ts-check
import { sendJson } from "../../app/pipeline/respond.js";
import { eventTypes } from "../../core/mcp-events.js";
import { EventReadError } from "../../services/mcp-event-journal.js";

/**
 * @param {{mcpEvents: ReturnType<typeof import("../../app/sessions/mcp-events.js").createChatEvents>}} a
 * @returns {import("../router.js").RouteRow[]}
 */
export function mcpEventRoutes({ mcpEvents }) {
  /** @param {import("../../core/mcp-events.js").EventGrant} grant */
  function ownerGrant({ webhook, ...grant }) {
    if (!webhook) return grant;
    const subscriptions = mcpEvents.webhooks.list(grant.id);
    return { ...grant, webhook: { origin: webhook.origin, ...(subscriptions.length ? { subscriptions } : {}) } };
  }
  /** @param {any} r */
  function refused(r) {
    r.res.setHeader("cache-control", "no-store");
    if (r.who?.kind !== "local" || !r.who.owner)
      return sendJson(r.res, 403, { error: "Manage event access as the owner on this computer." });
    if (!mcpEvents) return sendJson(r.res, 503, { error: "Event access is unavailable." });
    return false;
  }
  return [
    ["GET", "/mcp-events", (r) => refused(r) || sendJson(r.res, 200, { grants: mcpEvents.list().map(ownerGrant), types: eventTypes() })],
    ["POST", "/mcp-events", async (r) => {
      if (refused(r)) return true;
      const body = await r.json();
      const invalid = () => sendJson(r.res, 400, { error: "Choose who to follow, which events to share and when access ends." });
      if (!body || Object.keys(body).some((k) => !["projectId", "chatId", "events", "hours", "callbackUrl"].includes(k)) ||
          ![1, 24, 168].includes(body.hours)) return invalid();
      // Only an explicit null means the project. Keep a missing or mistyped chat out.
      const { projectId, chatId, events, hours, callbackUrl } = body;
      try {
        const made = mcpEvents.prepare({ projectId, chatId, events, callbackUrl, lifetimeMs: hours * 3600000 });
        return sendJson(r.res, 201, { ...made, grant: ownerGrant(made.grant) });
      } catch (e) {
        if (!(e instanceof EventReadError)) throw e;
        if (e.reason === "limit") return sendJson(r.res, 429, { error: "Too many pending grants. Try again in five minutes." });
        return e.reason === "access" ? sendJson(r.res, 403, { error: "This project or chat cannot share events." }) : invalid();
      }
    }],
    ["POST", "/mcp-events/:id/activate", (r) => {
      if (refused(r)) return true;
      try {
        const grant = mcpEvents.activate(r.params.id);
        return grant ? sendJson(r.res, 200, { grant: ownerGrant(grant) }) : sendJson(r.res, 404, { error: "The grant expired or was cancelled." });
      } catch (e) {
        if (!(e instanceof EventReadError)) throw e;
        return sendJson(r.res, 403, { error: "This project or chat cannot share events." });
      }
    }],
    ["DELETE", "/mcp-events/:id", (r) => {
      if (refused(r)) return true;
      return mcpEvents.revoke(r.params.id)
        ? sendJson(r.res, 200, { revoked: r.params.id })
        : sendJson(r.res, 404, { error: "This event grant no longer exists." });
    }],
  ];
}
