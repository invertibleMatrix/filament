// @ts-check
// A Filament in a process of its own, for a test that kills it (two-machines.js `machineProcess`, kill-points.js).
import { startApp } from "./app.js";

/** @type {{ dataDir: string, name: string, upstream: string, overrides: Record<string, unknown> }} */
const o = JSON.parse(String(process.env.FILAMENT_TEST_MACHINE));
process.on("disconnect", () => process.exit(0));
const app = await startApp({
  dataDir: o.dataDir,
  keep: true,
  memory: true,
  configure: (cfg) => {
    cfg.server.lan = { enabled: true, port: 0 };
    cfg.upstreams = [{ id: "m", name: "m", type: "anthropic", baseUrl: o.upstream, apiKey: "s", enabled: true }];
    cfg.routes = [{ match: "m-*", upstream: "m", upstreamModel: "{model}", enabled: true }];
  },
  overrides: { lanHost: "127.0.0.1", ...o.overrides },
});
const lan = app.started.lan;
if (!lan?.listening || !lan.fingerprint) throw new Error(`${o.name}: its network listener is not on (${lan?.error || "server.lan is off"})`);
process.send?.({ url: app.url, headers: app.headers, port: lan.listening.port, fingerprint: lan.fingerprint });
