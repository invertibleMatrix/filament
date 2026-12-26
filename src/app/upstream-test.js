// @ts-check
// One upstream's connection test (Settings › Providers and Coding agents, a key typed on a card): what its Destination
// answers.
import { isAgentUpstream } from "../core/schema.js";
import { normalizeConfig } from "../services/config/store.js";

/**
 * @param {any} u  the upstream, its credentials in it
 * @param {(u: any) => any} destinationFor
 */
export async function testUpstream(u, destinationFor) {
  // An agent's test reads the defaults of what its `acp` leaves out.
  return destinationFor(isAgentUpstream(u) ? normalizeConfig({ upstreams: [u] }).upstreams[0] : u).test();
}
