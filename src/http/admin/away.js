// @ts-check
// What a chat that is another machine's takes here (services/chat-owner.js, Continue on another machine): it is read as
// any chat, and no row writes in it but the few that see to its own row in this machine's lists, or make a chat of its
// own from it. Asked once, before any row that names a chat acts, so a row nobody thought of here refuses it too.
import { awayRefusal } from "../../services/chat-owner.js";

/** The rows that name a chat first in their address. */
const NAMES_CHAT = /^\/(?:memory\/)?sessions\/:id(?:\/|$)/;

/** Whether a settings write moves only where and how the chat's row is shown: pinned, archived, read. @param {any} b */
const shownOnly = (b) => {
  const { patch, unset } = b && typeof b === "object" && !("patch" in b || "unset" in b) ? { patch: b, unset: [] } : (b ?? {});
  const paths = [...Object.keys(patch ?? {}), ...(Array.isArray(unset) ? unset : [])];
  return paths.length > 0 && paths.every((p) => /^display(\.|$)/.test(String(p)));
};

/**
 * The writes a chat that is another machine's takes here, each with why. One on its way takes those that only read
 * (`held`): whatever else moved in it, the two machines would not agree on what went. `when`: by its body.
 * @type {Readonly<Record<string, { held?: true, when?: (b: any) => boolean }>>}
 */
export const AWAY_TAKES = Object.freeze({
  "POST /sessions/:id/recall": { held: true },
  // Its row in the left bar, and what the page told the person of it.
  "PATCH /sessions/:id/settings": { when: shownOnly },
  "POST /sessions/:id/archive": {},
  "POST /memory/sessions/:id/delete": {},
  "POST /sessions/:id/page": {},
  "POST /sessions/:id/made": {},
  // A chat of its own, made from its history here.
  "POST /sessions/:id/fork": {},
  "POST /sessions/:id/lines/:line/fork": {},
});

/**
 * Why a write to a chat is refused as it is another machine's, or null where it may go on.
 * @param {{ awayOf: (chat: string) => import("../../services/chat-owner.js").Away | null } | null | undefined} owners
 * @param {string} method @param {{ pattern: string, params: Record<string, string> }} m  the row that answers
 * @param {() => Promise<any>} json  its body, read where the row is weighed by it
 */
export async function awayNo(owners, method, m, json) {
  if (!owners || method === "GET" || !NAMES_CHAT.test(m.pattern)) return null;
  const away = owners.awayOf(decodeURIComponent(m.params.id));
  if (!away) return null;
  const row = `${method} ${m.pattern}`;
  const takes = Object.hasOwn(AWAY_TAKES, row) ? AWAY_TAKES[row] : null;
  if (takes && (takes.held || away.standing === "given") && (!takes.when || takes.when(await json()))) return null;
  return awayRefusal(away);
}
