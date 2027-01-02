// @ts-check
// The admin API's area for the person's phones as they are told of a chat while their app is out of sight, `pushRoutes`
// (services/push): a phone paired here says where Apple finds it and what it wants to hear of, or that it wants nothing
// any more — for itself alone, one that only looks on too —; and the push key of the person's Apple membership, given on
// a page that drives this machine and never shown again.
import { sendJson } from "../../app/pipeline/respond.js";
import { drives } from "../guards.js";
import { phoneProblem } from "../../services/push/index.js";
import { guard } from "./guard.js";

/** What a phone says of itself, its own row whatever it may do beside. */
export const PHONE_ROW = "/push/phone";

/**
 * @param {any} a  the admin context: `push`, the phones told
 * @returns {import("../router.js").RouteRow[]}
 */
export function pushRoutes(a) {
  /** @type {import("../../services/push/index.js").Push | null} */
  const push = a.push ?? null;
  const none = (/** @type {any} */ r) => sendJson(r.res, 503, { error: "this Filament tells no phone" });
  const managers = (/** @type {any} */ r) => (drives(r.who) ? null : sendJson(r.res, 403, { error: "only this computer, or a device that drives it, sees and changes what tells your phones" }));
  const phones = (/** @type {any} */ r) => (r.who?.kind === "device" ? null : sendJson(r.res, 403, { error: "a phone says this of itself, once it is paired" }));
  const said = () => {
    const names = new Map((a.devices?.list?.() ?? []).map((/** @type {any} */ d) => [d.id, d.name]));
    const { key, why, phones } = /** @type {import("../../services/push/index.js").Push} */ (push).state();
    return { key, why, phones: phones.map((p) => ({ ...p, name: names.get(p.device) ?? "A phone" })) };
  };
  return [
    ["GET", "/push", guard((r) => (push ? managers(r) || sendJson(r.res, 200, said()) : none(r)))],
    [
      // `{ token, env, topic, team, key: { id, bytes }, wants: { needs, finished } }` → whether it can be told: with a key here, or by the relay.
      "POST",
      PHONE_ROW,
      guard(async (r) => {
        if (!push) return none(r);
        const no = phones(r);
        if (no) return no;
        const b = await r.json();
        const problem = phoneProblem(b);
        if (problem) return sendJson(r.res, 400, { error: problem });
        push.take(r.who.device.id, b);
        return sendJson(r.res, 200, { ready: push.told().includes(r.who.device.id) });
      }),
    ],
    [
      "DELETE",
      PHONE_ROW,
      guard((r) => {
        if (!push) return none(r);
        const no = phones(r);
        if (no) return no;
        push.drop(r.who.device.id);
        return sendJson(r.res, 200, { ok: true });
      }),
    ],
    [
      // `{ text, name, id?, team? }`: the file Apple gave, by its words and its name. `unasked`: why Apple could not be
      // asked whether it takes it, which the first note then finds out.
      "POST",
      "/push/key",
      guard(async (r) => {
        if (!push) return none(r);
        const no = managers(r);
        if (no) return no;
        try {
          const unasked = await push.setKey((await r.json()) ?? {});
          return sendJson(r.res, 200, { ...said(), unasked });
        } catch (/** @type {any} */ e) {
          if (Number.isInteger(e?.status)) return sendJson(r.res, e.status, { error: e.message });
          throw e;
        }
      }),
    ],
    [
      "DELETE",
      "/push/key",
      guard((r) => {
        if (!push) return none(r);
        const no = managers(r);
        if (no) return no;
        push.dropKey();
        return sendJson(r.res, 200, said());
      }),
    ],
  ];
}
