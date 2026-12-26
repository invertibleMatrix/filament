// @ts-check
// Qoder cloud's upstream and its route, as Settings › Providers' Add a provider makes them at once: Qoder's cloud models
// over a Qoder account, with no agent and no key to paste — its page signs in.
import { QODER_MODELS } from "../../core/catalogues.js";

/** The upstream as it is added: signed in with the device flow, its models the built-in list until its account's lands. */
const QODER_UPSTREAM = Object.freeze({
  id: "qoder-cloud",
  name: "Qoder cloud",
  type: "qoder",
  baseUrl: "",
  apiKey: "",
  authStyle: "auto",
  discoverModels: true,
  models: QODER_MODELS.map(([id]) => id),
  qoder: { authMethod: "device" },
});
const QODER_ROUTE = Object.freeze({ match: "qd/*", upstream: QODER_UPSTREAM.id, upstreamModel: "{1}", format: "auto" });

/**
 * A configuration with Qoder cloud in it. One that has it keeps it as it is, its sign-in with it, and gets the route
 * alone where that is gone. A route that catches everything stays the last. @param {any} cfg
 */
export function withQoder(cfg) {
  const out = structuredClone(cfg);
  out.upstreams ||= [];
  out.routes ||= [];
  if (!out.upstreams.some((/** @type {any} */ u) => u.id === QODER_UPSTREAM.id)) out.upstreams.push(structuredClone(QODER_UPSTREAM));
  if (!out.routes.some((/** @type {any} */ r) => r.match === QODER_ROUTE.match && r.upstream === QODER_ROUTE.upstream)) out.routes.push({ ...QODER_ROUTE });
  out.routes = [...out.routes].sort((a, b) => Number(a.match === "*") - Number(b.match === "*"));
  return out;
}
