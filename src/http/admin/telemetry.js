// @ts-check
// Anonymous telemetry's door (services/telemetry.js): what Settings › Data and privacy reads and says. GET /telemetry:
// whether it sends, and why not (not armed: a test's Filament; off by the environment, the setting, or the default of a
// build that is not official), whether it sends where the person chose nothing, with the body last sent as it went.
import { sendJson } from "../../app/pipeline/respond.js";

/**
 * @param {any} a  the admin context: `telemetry()`, the service
 * @returns {import("../router.js").RouteRow[]}
 */
export function telemetryRoutes(a) {
  const service = () => /** @type {import("../../services/telemetry.js").Telemetry | null} */ (a.telemetry?.() || null);
  const view = () => service()?.view() || { on: false, why: "not-armed", armed: false, onByDefault: false, last: null, waiting: 0 };
  return [["GET", "/telemetry", (r) => sendJson(r.res, 200, view())]];
}
