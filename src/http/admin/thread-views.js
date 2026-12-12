// @ts-check
import { sendJson } from "../../app/pipeline/respond.js";
import { pageBefore } from "../../app/sessions/thread-views.js";
import { agentsDevice, deviceCaller } from "../guards.js";

/** @param {any} r */
function noStore(r) {
  r.res.setHeader("cache-control", "no-store");
}
/** @param {any} r */
function owner(r) {
  noStore(r);
  return r.who?.kind === "local" && r.who.owner === true;
}
/** @param {any} r */
const refused = (r) => sendJson(r.res, 403, { error: "Manage thread views as the owner on this computer." });
/** @param {any} r */
const lost = (r) => sendJson(r.res, 403, { state: "lost", error: "You do not have access to this thread." });
/** @param {any} r */
const invalid = (r) => sendJson(r.res, 400, { error: "Request a view of this thread or read a page by its turn number." });
/** @param {any} body */
const empty = (body) => body && typeof body === "object" && !Array.isArray(body) && !Object.keys(body).length;

/**
 * @param {{threadViews: ReturnType<typeof import("../../app/sessions/thread-views.js").createThreadViews>,
 * devices: ReturnType<typeof import("../../services/devices.js").createDevices>}} a
 * @returns {import("../router.js").RouteRow[]}
 */
export function threadViewRoutes({ threadViews, devices }) {
  /** @param {any} r */
  async function view(r) {
    noStore(r);
    const caller = r.who?.kind === "device" ? r.who : deviceCaller(r.req, devices);
    if (!caller || agentsDevice(caller)) return lost(r);
    const request = r.method === "POST";
    const query = r.url.searchParams;
    if (request && !empty(await r.json())) return invalid(r);
    const raw = query.get("before");
    const before = raw === null ? null : Number(raw);
    if (!pageBefore(before) || (raw !== null && String(before) !== raw) ||
        [...query.keys()].length !== (request || before == null ? 0 : 1)) return invalid(r);
    const stop = new AbortController();
    r.res.on("close", () => stop.abort());
    const reply = await threadViews.watch(r.params.id, caller.device.id, request, before, stop.signal);
    if (stop.signal.aborted) return true;
    switch (reply.state) {
      case "watching": return sendJson(r.res, 200, reply);
      case "pending": return sendJson(r.res, 202, reply);
      case "full": return sendJson(r.res, 429, { state: reply.state, error: "The host has too many requests. Try later." });
      case "offline": return sendJson(r.res, 503, { state: reply.state, error: "The host is offline." });
      case "unsupported": return sendJson(r.res, 409, { state: reply.state, error: "The host needs a newer Filament to share this thread." });
      default: return lost(r);
    }
  }
  return [
    ["GET", "/sessions/:id/thread-view", view],
    ["POST", "/sessions/:id/thread-view", view],
    ["POST", "/sessions/:id/thread-view-read", async (r) => {
      noStore(r);
      if (!agentsDevice(r.who) || r.url.search) return lost(r);
      const reply = threadViews.read(r.params.id, r.who.device.id, await r.json());
      return reply.state === "lost" ? lost(r) : sendJson(r.res, 200, reply);
    }],
    ["GET", "/thread-views", (r) => owner(r) ? sendJson(r.res, 200, { views: threadViews.list() }) : refused(r)],
    ["POST", "/thread-views/:id", async (r) => {
      if (!owner(r)) return refused(r);
      if (!empty(await r.json())) return invalid(r);
      return threadViews.approve(r.params.id) ? sendJson(r.res, 200, { ok: true })
        : sendJson(r.res, 409, { error: "This request is no longer pending." });
    }],
    ["DELETE", "/thread-views/:id", (r) => {
      if (!owner(r)) return refused(r);
      return threadViews.revoke(r.params.id) ? sendJson(r.res, 200, { ok: true })
        : sendJson(r.res, 404, { error: "This thread view has ended." });
    }],
  ];
}
