// @ts-check
// The ask to join Filament's community (the owner's of 12-11: "add another one asking people to join discord
// community"): the card at the left bar's foot shows while `ui.community.card` is on and an invite is known
// (services/community.js, read from the public repository so it changes without a release). GET /community: whether it
// shows, and the invite. POST /community/seen: Join or Don't show again pressed; it shows no more for the data folder.
// Nothing is read from GitHub once the card is off.
import { sendJson } from "../../app/pipeline/respond.js";
import { changeFields } from "../../app/config-fields.js";

/**
 * @param {any} a  the admin context: `config`, and `community` (services/community.js `createCommunity`)
 * @returns {import("../router.js").RouteRow[]}
 */
export function communityRoutes(a) {
  const { config, community } = a;
  /** @returns {Promise<{ shows: boolean, discord: string }>} */
  const view = async () => {
    if (config.get()?.ui?.community?.card === false) return { shows: false, discord: "" };
    const { discord } = await community.links();
    return { shows: !!discord, discord };
  };
  return [
    ["GET", "/community", async (r) => sendJson(r.res, 200, await view())],
    [
      "POST",
      "/community/seen",
      (r) => {
        changeFields(config, { set: { "ui.community.card": false } });
        return sendJson(r.res, 200, { shows: false, discord: "" });
      },
    ],
  ];
}
