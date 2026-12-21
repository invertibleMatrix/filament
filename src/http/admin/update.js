// @ts-check
// The admin API's update area, `updateRoutes` (the remote desk's s3d): this Filament updated on the person's word from
// another machine's desktop app — its Update Filament, one machine or all. An installed app uses its desktop updater,
// a service uses `filament update --wait` (cli/update.js `createSelfUpdate`). Another machine's agents and a view
// device reach neither row (remote.js AGENT_ROUTES, VIEW_ROUTES), and the update is a press (press.js).
import { sendJson } from "../../app/pipeline/respond.js";
import { guard } from "./guard.js";

// A status request carries no version. A start always carries one (null when omitted).
/** @param {any} port @param {any} res @param {string | null} [version] */
async function askDesktop(port, res, version) {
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
      port.postMessage({ deskUpdate: { id, version } });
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
  return [
    // Whether it can update itself here, and why not (`can`, `why`, its `version`); whether an update runs now, and
    // how the last one went (`last`: the version asked, when, its exit code — null while it runs —, what it said).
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
        if (a.updatePort) return askDesktop(a.updatePort, r.res, version);
        if (!a.selfUpdate) return sendJson(r.res, 409, { error: none.why });
        try {
          return sendJson(r.res, 202, await a.selfUpdate.start(version));
        } catch (/** @type {any} */ e) {
          if (!e?.status) throw e;
          return sendJson(r.res, e.status, { error: String(e.message) });
        }
      }),
    ],
  ];
}
