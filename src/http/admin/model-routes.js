// @ts-check
// The admin API's models-across-providers area (HarnessV4_Settings_Plan HS-5): every model you can pick with the provider
// it goes to first, and the routes written by hand, as Settings' search and `filament routes` read them.
import { sendJson } from "../../app/pipeline/respond.js";
import { aggregateModels } from "../../core/routing.js";
import { modelRoutesView } from "../../app/model-routes.js";

/**
 * @param {any} a  the admin context
 * @returns {import("../router.js").RouteRow[]}
 */
export function modelRouteRoutes(a) {
  const { config, cfgForModels, discover } = a;
  return [
    ["GET", "/model-routes", async (r) => {
      // Read from the catalogue as last listed: a read never asks a provider for its models.
      const read = await cfgForModels(false);
      const base = { ...read, upstreams: (read.upstreams || []).map((/** @type {any} */ u) => ({ ...u, hiddenModels: [] })) };
      return sendJson(r.res, 200, { ...modelRoutesView(config.get(), base, await aggregateModels(base, { discover })), version: config.version() });
    }],
  ];
}
