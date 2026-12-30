// @ts-check
// A website's messages for its visitors' chats (http/embed-door.js), each taken once by the id its website gives it: into
// the turn at work as a note, else as the chat's next turn. A note its turn ended without reading goes as the next turn,
// by the name every window that follows the chat sends it by, so whoever is first sends it. Kept with the chat, a restart
// or not: `siteSends`, the ids taken; `siteNotes`, the notes not known to be read.
import { TicketRefused } from "../services/embed.js";

/** A message's id as the website makes it, and how many of a chat's are kept. */
const SEND = /^[A-Za-z0-9_-]{8,56}$/;
export const SENDS_KEPT = 200;
/** A message that meets a turn as it starts or ends is tried again this often, this many times. */
const SEND_TRIES = 20;
const SEND_AGAIN_MS = 250;
/** What a run says of a note of its. */
const NOTE_NEWS = Object.freeze(["steer-read", "steer-unread", "steer-return", "steer-drop", "steer-edit"]);

/** The name an unread note's send goes by: a window's (ui/harness/lib/queue-rules.js `noteSendId`). @param {string} run @param {string} note */
export const noteSendId = (run, note) => `note-${note}-${run}`.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 64);

/** @typedef {{ run: string, note: string, text: string, images?: { mediaType: string, ref: string }[] }} SiteNote */

/** @param {number} status @param {string} message */
const refused = (status, message) => new TicketRefused(message, status);

/**
 * @param {{
 *   archive: () => any, sessions: () => any, runs: import("../services/runs.js").RunLog,
 *   events: { subscribe: (topic: string, fn: (p: any, entry: { topic: string }) => void) => () => void },
 *   call: (path: string, body: unknown) => Promise<Response>, plain: (content: unknown) => boolean,
 *   ready: () => boolean, log?: (level: string, msg: string) => void, againMs?: number,
 * }} o  `call`: a POST to Filament's own admin API as this computer; `plain`: whether a message's content is one a visitor may send
 */
export function createSiteMessages({ archive, sessions, runs, events, call, plain, ready, log = () => {}, againMs = SEND_AGAIN_MS }) {
  /** The chats with a note not known to be read. @type {Set<string>} */
  const waiting = new Set();
  /** Each such chat's look at its notes, one after another. @type {Map<string, Promise<void>>} */
  const looks = new Map();
  /** @type {(() => void) | null} */
  let stopHearing = null;
  let closed = false;
  const open = () => !closed && ready();

  /** @param {string} chat @returns {SiteNote[]} */
  const notesOf = (chat) => {
    const kept = archive()?.metaOf(chat, ["siteNotes"])?.siteNotes;
    return Array.isArray(kept) ? kept : [];
  };
  /** @param {string} chat @param {SiteNote} n */
  const known = (chat, n) => {
    const left = archive().updateMeta(chat, (/** @type {any} */ m) => {
      m.siteNotes = (Array.isArray(m.siteNotes) ? m.siteNotes : []).filter((/** @type {SiteNote} */ x) => x.run !== n.run || x.note !== n.note);
      if (!m.siteNotes.length) delete m.siteNotes;
    }, ["siteNotes"]);
    if (!left?.siteNotes) waiting.delete(chat);
    if (waiting.size) return;
    stopHearing?.();
    stopHearing = null;
  };
  /** @param {string} chat */
  const wait = (chat) => {
    waiting.add(chat);
    stopHearing ||= events.subscribe("*", (p, { topic }) => {
      if (p?.type !== "run-end" || !topic.startsWith("run:")) return;
      const of = String(runs.getRun(topic.slice(4))?.meta?.chain ?? "");
      if (waiting.has(of)) void look(of);
    });
  };

  /** What its run said last of a note, and the words it holds now. @param {SiteNote} n */
  const newsOf = (n) => {
    let said = "";
    let text = n.text;
    for (const e of /** @type {any[]} */ (runs.events(n.run, { types: [...NOTE_NEWS], limit: 50_000 })?.events || [])) {
      if (e.type === "steer-edit" && e.id === n.note) text = String(e.text || "");
      else if (Array.isArray(e.ids) && e.ids.includes(n.note)) said = e.type;
    }
    return { said, text };
  };
  /** A message as the chat's next turn, answered as it is taken. @param {string} chat @param {unknown} content @param {string} sendId */
  const asTurn = async (chat, content, sendId) => {
    const r = await call(`sessions/${encodeURIComponent(chat)}/turns`, { content, stream: true, sendId, sendAsIs: true, commands: false });
    if (r.ok) {
      void drained(r);
      return { ok: true, busy: false, sent: true, status: r.status, why: "" };
    }
    const j = await r.json().catch(() => null);
    return { ok: false, busy: r.status === 409 && (j?.busy === true || !!j?.holder), sent: j?.sent === true, status: r.status, why: String(j?.error?.message || j?.error || `Filament answered ${r.status}`) };
  };

  /**
   * The chat's notes whose turn ended: what it read, handed back or let go of is done with; what it never read goes as
   * the next turn, one a turn, in the order sent. A turn that has the chat meanwhile is waited for. One a stop of
   * Filament's cut off is told with the chat's next turn (sessions/cut-turns.js `tellUnreadNotes`).
   * @param {string} chat
   */
  const lookNow = async (chat) => {
    for (const n of notesOf(chat)) {
      if (!open()) return;
      const run = runs.getRun(n.run);
      if (run && run.endedAt == null) return;
      const { said, text } = newsOf(n);
      if (said !== "steer-unread") {
        known(chat, n);
        continue;
      }
      const images = (n.images || []).flatMap(({ mediaType, ref }) => {
        const data = runs.imageBytes(ref);
        return data ? [{ type: "image", source: { type: "base64", media_type: mediaType, data: data.toString("base64") } }] : [];
      });
      const content = [...images, ...(text ? [{ type: "text", text }] : [])];
      for (let tries = 0; ; tries++) {
        const out = content.length ? await asTurn(chat, content, noteSendId(n.run, n.note)) : { ok: false, busy: false, sent: true, status: 200, why: "" };
        if (!open()) return;
        if (out.sent) {
          known(chat, n);
          if (out.ok) return;
          break;
        }
        if (!out.busy) return log("warn", `embed: a website's message its turn never read could not go as the next one in ${chat} (${out.why}); it is tried again as a turn there ends`);
        if (tries >= SEND_TRIES) return;
        await new Promise((r) => setTimeout(r, againMs));
      }
    }
  };
  /** @param {string} chat @returns {Promise<void>} */
  const look = (chat) => {
    const next = (looks.get(chat) || Promise.resolve())
      .then(() => (open() ? lookNow(chat) : undefined))
      .catch((/** @type {any} */ e) => {
        if (open()) log("warn", `embed: the messages ${chat} has not read could not be looked at (${e?.message || e})`);
      })
      .finally(() => void (looks.get(chat) === next && looks.delete(chat)));
    looks.set(chat, next);
    return next;
  };

  /** Whether the chat took a message by this id. @param {string} chat @param {string} id */
  const taken = (chat, id) => {
    const kept = archive().metaOf(chat, ["siteSends"])?.siteSends;
    return (Array.isArray(kept) && kept.includes(id)) || archive().getTurns(chat, { last: 20 }).some((/** @type {any} */ t) => t.meta?.sends?.includes(id));
  };

  return {
    /**
     * A message for its visitor: taken once, whatever it is asked again. @param {string} chat @param {any} b  its `id`, and its `text` or `content`
     * @returns {Promise<{ ok: true, id: string, as?: "note" | "turn", again?: true }>}
     */
    async send(chat, b) {
      if (typeof b.id !== "string" || !SEND.test(b.id)) throw refused(400, "id is your own name for the message, 8 to 56 letters, digits, - and _: sent again by it, it is taken once");
      const content = b.content ?? b.text;
      if (!plain(content)) throw refused(400, "a message is its text, or content: blocks of text, and pictures or documents carried whole (base64)");
      if (taken(chat, b.id)) return { ok: true, id: b.id, again: true };
      const blocks = typeof content === "string" ? [{ type: "text", text: content }] : content;
      const note = blocks.every((/** @type {any} */ x) => x.type !== "document")
        ? {
            kind: "note",
            text: blocks.filter((/** @type {any} */ x) => x.type === "text").map((/** @type {any} */ x) => x.text).join("\n\n"),
            images: blocks.filter((/** @type {any} */ x) => x.type === "image").map((/** @type {any} */ x) => ({ mediaType: x.source.media_type, data: x.source.data })),
          }
        : null;
      /** @param {SiteNote | null} left */
      const keep = (left) => {
        archive().updateMeta(chat, (/** @type {any} */ m) => {
          m.siteSends = [...(Array.isArray(m.siteSends) ? m.siteSends : []), b.id].slice(-SENDS_KEPT);
          if (left) m.siteNotes = [...(Array.isArray(m.siteNotes) ? m.siteNotes : []), left];
        }, ["siteSends", "siteNotes"]);
        if (!left) return;
        wait(chat);
        if (runs.getRun(left.run)?.endedAt != null) void look(chat);
      };
      let why = "";
      for (let n = 0; n < SEND_TRIES; n++) {
        if (n) await new Promise((r) => setTimeout(r, againMs));
        const run = sessions().liveState(chat).live?.requestId;
        if (run && note) {
          const r = await call(`runs/${encodeURIComponent(run)}/steer`, note);
          const j = await r.json().catch(() => null);
          if (r.ok) {
            const images = (j?.message?.images || []).filter((/** @type {any} */ p) => p.ref).map((/** @type {any} */ p) => ({ mediaType: p.mediaType, ref: p.ref }));
            keep({ run, note: String(j?.message?.id || ""), text: note.text.trim(), ...(images.length ? { images } : {}) });
            return { ok: true, id: b.id, as: "note" };
          }
          // A turn that takes no such note while it runs says so with 400: the message goes once that turn ended.
          if (r.status !== 409 && r.status !== 404) throw refused(r.status === 400 ? 409 : r.status, String(j?.error || `Filament answered ${r.status}`));
          why = String(j?.error || "");
          continue;
        }
        const out = await asTurn(chat, content, b.id);
        if (out.ok) {
          keep(null);
          return { ok: true, id: b.id, as: "turn" };
        }
        if (!out.busy) throw refused(out.status, out.why);
        why = out.why;
      }
      throw refused(409, why || "a turn of the chat's is starting or ending: send it again in a moment");
    },
    /** What the last Filament here left unread, looked at once the archive is open. */
    start() {
      if (!open()) return;
      for (const { id } of archive().visitorChats()) {
        if (waiting.has(id) || !notesOf(id).length) continue;
        wait(id);
        void look(id);
      }
    },
    /** Every look under way, done (the tests'). */
    settled: async () => {
      while (looks.size) await Promise.all([...looks.values()]);
    },
    close() {
      closed = true;
      stopHearing?.();
    },
  };
}
/** @typedef {ReturnType<typeof createSiteMessages>} SiteMessages */

/** A streamed answer read to its end, so its turn is never hung up on. @param {Response} r */
async function drained(r) {
  try {
    for await (const _ of /** @type {any} */ (r.body)) void _;
  } catch {}
}
