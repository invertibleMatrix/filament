// @ts-check
// The admin API's update area, `updateRoutes` (the remote desk's s3d): this Filament updated on the person's word from
// another machine's desktop app — its Update Filament, one machine or all. An installed app uses its desktop updater,
// a service uses `filament update --wait` (cli/update.js `createSelfUpdate`). Another machine's agents and a view
// device reach neither row (remote.js AGENT_ROUTES, VIEW_ROUTES), and the update is a press (press.js).
import { sendJson } from "../../app/pipeline/respond.js";
import { guard } from "./guard.js";

// A status request carries nothing. A start always carries a version (null when omitted). `by`: the computer that asks.
/** @param {any} port @param {any} res @param {{ version?: string | null, cancel?: true, by?: string }} [ask] */
async function askDesktop(port, res, ask = {}) {
  const id = crypto.randomUUID();
  const reply = await new Promise(resolve => {
    const timer = setTimeout(() => finish({ status: 502, body: { error: "The Filament app did not answer the update request." } }), 5000);
    const finish = result => {
      clearTimeout(timer);
      port.off("message", heard);
      resolve(result);
    };
    const heard = ({ data }) => {
      if (data?.deskReply?.id === id) finish(data.deskReply);
    };
    port.on("message", heard);
    try {
      port.postMessage({ deskUpdate: { id, ...ask } });
    } catch {
      finish({ status: 502, body: { error: "The Filament app could not be reached." } });
    }
  });
  sendJson(res, reply.status, reply.body);
}

/**
 * @param {any} a  the admin context: `selfUpdate` (cli/update.js `createSelfUpdate`), null where nothing wired it
 * @returns {import("../router.js").RouteRow[]}
 */
export function updateRoutes(a) {
  /** Where nothing wired it — a test's Filament —: it cannot. */
  const none = { can: false, why: "This Filament does not update itself on request: filament update there updates it.", version: null };
  /** @param {any} r */
  const asker = (r) => String(r.who?.device?.name || "");
  return [
    // Whether it can update itself here, and why not (`can`, `why`, its `version`); whether an update runs now, and
    // how the last one went (`last`: the version asked, when, its exit code — null while it runs —, what it said);
    // `cancels` where DELETE calls the one under way off.
    ["GET", "/update", guard(async (r) => {
      if (a.updatePort) return askDesktop(a.updatePort, r.res);
      sendJson(r.res, 200, a.selfUpdate ? { ...a.selfUpdate.can(), ...(await a.selfUpdate.state()) } : { ...none, running: false, last: null });
    })],
    // `{ version? }`: an update started → 202 `{ ok, version }`; refused in words — 409 where it cannot or one runs, 400
    // for a version that is none, 502 where systemd did not start it.
    [
      "POST",
      "/update",
      guard(async (r) => {
        const b = await r.json();
        const version = b?.version == null || b.version === "" ? null : String(b.version);
        if (a.updatePort) return askDesktop(a.updatePort, r.res, { version, by: asker(r) });
        if (!a.selfUpdate) return sendJson(r.res, 409, { error: none.why });
        try {
          return sendJson(r.res, 202, await a.selfUpdate.start(version));
        } catch (/** @type {any} */ e) {
          if (!e?.status) throw e;
          return sendJson(r.res, e.status, { error: String(e.message) });
        }
      }),
    ],
    // The update another computer asked for called off before it installs (200 `{ ok, version }`), in the app alone: a
    // service's has pointed its install at the new version by the time it waits.
    ["DELETE", "/update", guard(async (r) => {
      if (a.updatePort) return askDesktop(a.updatePort, r.res, { cancel: true, by: asker(r) });
      sendJson(r.res, 409, { error: "An update under way here cannot be cancelled from another machine." });
    })],
  ];
}
