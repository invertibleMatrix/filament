// @ts-check
// A chat of another machine's shown in place (lib/desk-guest.js) covers this page's own column, so what is done to "this
// chat" here — by Ctrl+K, by a key pressed in the left bar — is that one's. This computer's page asks that chat's page for
// it, through the desktop app (desktop/lib/chat-asks.js): what Ctrl+K may offer of the chat (`part`), its changes and its
// folder's files for what is typed (`changes`, `files`), and to do one of them (`act`, `set`, `insert`) or a key's action
// (`key`). command-center.js `answer` answers them there. Every word that comes back is that machine's: read as text,
// each field by its kind, cut short.
import { ICONS } from "./icons.js";

/** The keys that act on the chat, by their shortcut's id: pressed here over another machine's, they are run on its page. */
export const CHAT_KEYS = Object.freeze(["find", "view-chat", "view-overview", "view-plan", "view-side", "pane", "pane-float", "changes", "terminal", "model", "mode", "effort", "subagent", "fork"]);

/** The most of each that is read. */
const MOST = Object.freeze({ actions: 80, rows: 40, why: 8, examples: 24 });
const TONE = /^var\(--color-sys-[a-z]+\)$/;

/** @param {unknown} v @param {number} [most] */
const words = (v, most = 300) => (typeof v === "string" ? v : "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, most);
/** @param {unknown} v @param {number} most @returns {any[]} */
const list = (v, most) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object").slice(0, most) : []);
/** @param {any} v */
const look = (v) => ({ icon: typeof v.icon === "string" && Object.hasOwn(ICONS, v.icon) ? v.icon : "arrowRight", tone: TONE.test(v.tone) ? String(v.tone) : "var(--color-sys-gray)" });

/**
 * The chat shown in place, as this page asks it. `key`: which it is; `name`: its machine's; `ask`: null where its page
 * does not answer; `act`: a thing done by its page, the keys given it, and said where it was not.
 * @typedef {{ key: string, name: string, ask: (p: any) => Promise<any>, act: (p: any) => void }} ChatThere
 */

/**
 * What Ctrl+K may offer of that chat.
 * @param {any} a  its page's answer to `part`
 * @returns {{ actions: { id: string, label: string, icon: string, tone: string, shortcut: string }[], settings: ReturnType<typeof import("../command-center.js").settingsSaid> | null }}
 */
export function readChatPart(a) {
  const s = a?.settings;
  return {
    actions: list(a?.actions, MOST.actions).map((x) => ({ id: words(x.id), label: words(x.label), shortcut: words(x.shortcut, 40), ...look(x) })).filter((x) => x.id && x.label),
    settings: s && typeof s === "object" ? {
      chat: s.chat === true,
      rows: list(s.rows, MOST.rows).map((r) => ({ id: words(r.id), label: words(r.label), now: words(r.now), effect: words(r.effect), change: r.change, ...look(r) })).filter((r) => r.label && r.change && typeof r.change === "object"),
      why: (Array.isArray(s.why) ? s.why : []).slice(0, MOST.why).map((/** @type {unknown} */ w) => words(w)).filter(Boolean),
      examples: list(s.examples, MOST.examples).map((e) => ({ code: words(e.code, 60), words: words(e.words) })).filter((e) => e.code),
    } : null,
  };
}

/** The files its page answers with, `most` of them. @param {any} a @param {number} most */
export const readChatFiles = (a, most) =>
  list(a?.files, most).map((f) => ({ path: words(f.path, 1000), status: words(f.status, 20), added: Number(f.added) || 0, removed: Number(f.removed) || 0 })).filter((f) => f.path);
