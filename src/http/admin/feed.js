// @ts-check
// The feed of this machine's chats (services/chat-feed.js), its one row: GET /feed?since=<version> — every row its chats
// list, its Now and its inbox are made of, or, from a version this start of Filament knows, only those that moved since.
// The run socket tells the same as it moves (http/admin/run-socket.js `feed`); this is a reader's first look, and one's
// that holds no socket. It only reads: a view-only device reads it, as it reads the lists its rows are made of.
import { sendJson } from "../../app/pipeline/respond.js";
import { guard } from "./guard.js";

/**
 * @param {any} a  the admin context: `chatFeed`, the feed
 * @returns {import("../router.js").RouteRow[]}
 */
export function feedRoutes(a) {
  /** @type {import("../../services/chat-feed.js").ChatFeed | null} */
  const feed = a.chatFeed ?? null;
  return [
    [
      "GET",
      "/feed",
      guard(async (r) => {
        if (!feed) return sendJson(r.res, 503, { error: "the feed of this machine's chats is not wired in this Filament" });
        try {
          return sendJson(r.res, 200, await feed.since(r.url.searchParams.get("since")));
        } catch (/** @type {any} */ e) {
          if (Number.isInteger(e?.status)) return sendJson(r.res, e.status, { error: e.message });
          throw e;
        }
      }),
    ],
  ];
}
