// @ts-check
// The desk's bridge (the remote desk of 11-22): This computer's page acts on the window's other machines through here, in
// Electron main, by a short table of operations — never a path, never a token. Each operation names what it does (its
// chats, a search, a turn, a stop…); its request is made here — the machine's admin route, its ids encoded, its body's
// fields this module's own — and sent as this window's sign-in there (lib/reach.js). A write about a chat goes as the
// desk's own tab there (`x-filament-tab`, `x-filament-take`), so that machine's one-writer rule holds and its page says
// the chat is open for writing on this computer. A question waiting there is answered in its chat, which the window shows
// in place. And one events stream per machine kept and connected (its /api/events, as the desk's tab) says when
// something there moved: its hello, a turn's start or end, a chat's writer, an ask — each frame cut to the fields the desk
// reads, for main to look again. Plain Node (NA-D13).
import { randomBytes } from "node:crypto";
import { pickRoute } from "./machines.js";
import { deskChats } from "../../src/ui/harness/lib/chat-rows.js";
import { routeFetch, sameRoute } from "./watch.js";
import { ANSWER_MAX, CALL_MS, FOR, createReach } from "./reach.js";
import { LEARN_MS } from "./learn-routes.js";
import { bodyText } from "../../src/services/machines/client.js";
import { readSpells } from "../../src/services/machines/gauges.js";

/** How long a write waits on its answer: a chat made in its folder, a stop, a mode written. */
const WRITE_MS = 20_000;
/** How long a turn waits for its answer's head. */
const BEGIN_MS = 20_000;
/** How long a machine stays reached — its way asked, its /remote/me read — for the calls that follow. */
const REACHED_MS = 20_000;
/** How long its first bytes are waited on once the head came, before its stream is let go: the turn goes on there. */
const FIRST_MS = 3000;
/** The most calls one machine has under way from the desk at once: a page that asks past them is told so. */
export const CALLS_MOST = 8;
/** The longest message a turn carries, in characters. */
const CONTENT_MAX = 200_000;
/** The longest search, title and model's name; the longest folder, past which none is sent (a folder cut is another). */
const QUERY_MAX = 200;
const TITLE_MAX = 200;
const MODEL_MAX = 200;
const FOLDER_MAX = 400;
/** The most of a machine's words a refusal says. */
const SAID_MAX = 300;
/** …and of what a chat's last turn ended with, or what goes with a project. */
const LAST_MAX = 1000;
/** The archived chats one read asks for, and the most reads of them. */
const ARCHIVED_PAGE = 200;
const ARCHIVED_PAGES = 10;
/**
 * A chat's id, a run's: as the desk's other ids (main.js `filament:desk-seen`). A letter or a digit first:
 * an id of dots alone would be a step up the path its request goes to (`/sessions/../settings`).
 */
const ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,99}$/;
/** An ask's id (http/admin/sessions.js `asksIn`): its request's, or its run's or sub-agent's, a dot and its own. */
const ASK_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/;
/** The permission modes a chat takes (src/ui/harness/composer/mode.js `MODES`). */
export const DESK_MODES = Object.freeze(["read-only", "edit", "ask", "auto"]);
/** The kinds of chat the desk lists, as the watch reads them (watch.js `CHATS_PATH`). */
const KINDS = "interactive,fork,team";
/** How long a machine's events stream may say nothing — its pings come every 25 s — before it is taken for gone. */
const QUIET_MS = 70_000;
/**
 * Its reconnect waits: from `AGAIN_MS`, doubling to `AGAIN_MAX_MS`. One that stood `STOOD_MS` from its hello is joined again at once,
 * by the best way that answers now, and said down only where that fails: its way gave out under it — a better one
 * taken, its tunnel let go —, not its machine.
 */
const AGAIN_MS = 2000;
const AGAIN_MAX_MS = 60_000;
const STOOD_MS = 60_000;
/** The most an unfinished frame of its may hold before the stream is let go: no frame the desk reads is near it. */
const FRAME_MAX = 4 * 1024 * 1024;
/** The most chats one frame's word that the list moved is read for: the rest wait for the watch's whole read. */
const MOVED_MOST = 100;
/**
 * The frames the desk reads off a machine's events stream, by their `type`: each is cut to its fields (`frameOf`). An
 * ask's comes from a Filament that publishes one as an ask opens or closes (s1f); from one before, a chat's own ask
 * still says itself by its turn's end, and another's at the watch's next look.
 */
const HEARD = new Set(["hello", "turn", "writer", "ask", "sessions-moved", "overload"]);

/**
 * What a call came to, for the page: `json` the machine's answer where it took it — a list's cut to the desk's fields —,
 * else `words`, what stands in the way; `press`: it needs a Full device's press, which this window's sign-in there is
 * not or was refused; `unsure`: a write whose answer never came, so
 * it may have been done there; `away`: the machine itself is disconnected or does not answer; `sendId`: a turn's own name,
 * which the turn there keeps — its chat's live state finds it.
 * @typedef {{ ok: boolean, status: number, json?: any, words?: string, press?: true, unsure?: true, away?: "off" | "quiet", sendId?: string }} DeskAnswer
 * A frame of a machine's events stream, as main hears it: `hello` its stream (re)joined — what moved meanwhile is
 * read again, and what it is overloaded in now is `spells`, as `overload` says each time that moves —, `down` its stream lost; `turn` a chat's turn began or ended (`busy`); `writer` who writes a chat now —
 * this desk (`mine`), or a page elsewhere (`where`, its machine's name where one names it); `ask` an ask opened or closed
 * in a chat; `moved` chats its list moved: gone to another machine, come from one, deleted, forked — or a write of the
 * desk's own just now (`asked`), whose person looks at the row; `whole`: its projects moved, and with them any of its chats.
 * @typedef {{ machine: string, type: "down" } | { machine: string, type: "hello", spells?: import("../../src/services/machine-overload.js").Spell[] } | { machine: string, type: "overload", spells: import("../../src/services/machine-overload.js").Spell[] } | { machine: string, type: "moved", chains: string[], asked?: true, whole?: true } | { machine: string, type: "turn", chain: string, busy: boolean }
 *   | { machine: string, type: "writer", chain: string, mine: boolean, where: string | null }
 *   | { machine: string, type: "ask", chain: string, ask: string, open: boolean }} DeskFrame
 * One operation's request: its method and path under /api, its body; `chat` the chat it writes (the tab's heads),
 * `write` a write's longer wait, `stream` a turn's answer, let go once it begins,
 * `shape` its answer cut for the page, `rows` the chats whose rows on the desk it moved, by that machine's answer: they are
 * told as its events stream tells them (`moved`), for main to look at once; `whole`: it moved a project; `works`: a read that machine works out first,
 * waited on as a write is; `knows`: the body a machine takes instead whose Filament says this flag. Every route here is one a Filament from before the desk answers: what a machine's
 * Filament does for the desk beyond them its /remote/me says (`desk`, reach.js `flags`), and the desk greys what it lacks.
 * @typedef {{ method: string, path: string, body?: any, chat?: string, write?: boolean, stream?: boolean, shape?: (json: any) => any, rows?: (json: any) => string[], whole?: boolean, works?: boolean, knows?: { flag: string, body: any } }} Built
 * @typedef {import("./machines.js").Machine} Machine
 * @typedef {import("./reach.js").Reached} Reached
 */

/** Words another machine said, as the page may show them: one line, control characters out, clipped. @param {unknown} v @param {number} [max] */
const said = (v, max = SAID_MAX) => {
  const s = String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};
/** @param {any} e */
const why = (e) => said(e?.message || e, 200);
const enc = encodeURIComponent;
/** A request that cannot be made: its words. @param {string} error */
const bad = (error) => ({ error });
/** A list's rows: objects alone. @param {unknown} list @returns {any[]} */
const rowsOf = (list) => (Array.isArray(list) ? list.filter((r) => !!r && typeof r === "object") : []);
/** A chats' list cut to what the desk lists of each (chat-rows.js `deskChats`). @param {any} json */
const listed = (json) => ({ chats: deskChats(rowsOf(json?.sessions)) });
/** A send's own name, as the page makes one (src/ui/harness/lib/api.js `newSendId`): the turn there keeps it. */
const newSendId = () => randomBytes(16).toString("hex");

/**
 * The operation on a chat named by its id: its request, or why none. @param {any} p
 * @param {(chat: string) => Built | { error: string }} fn
 */
const onChat = (p, fn) => {
  const chat = String(p.chat ?? "");
  return ID.test(chat) ? fn(chat) : bad("chat is the id of a chat there");
};

/** A list of chats' ids as a machine answered it: those that are ids. @param {unknown} list @returns {string[]} */
const idsOf = (list) => (Array.isArray(list) ? list.filter((c) => typeof c === "string" && ID.test(c)).slice(0, MOVED_MOST) : []);

/**
 * What a chat's menu in the desk's left bar writes of it there: its row moved with it. As that machine's own list's write
 * of a chat it does not show, it names no tab — the chat stays with the page that writes it.
 * @param {string} chat @param {string} path  under the chat's own @param {any} body @param {Partial<Built>} [o] @returns {Built}
 */
const listWrite = (chat, path, body, o = {}) => ({ method: "POST", path: `/sessions/${enc(chat)}/${path}`, body, write: true, rows: () => [chat], ...o });
/**
 * An operation on a project named by its id there: its request, or why none. @param {any} p
 * @param {(project: string) => Built} fn @returns {Built | { error: string }}
 */
const onProject = (p, fn) => {
  const project = String(p.project ?? "");
  return ID.test(project) && project !== "none" ? fn(enc(project)) : bad("project is the id of a project there");
};
/** What a project's menu in the desk's left bar writes of it there. @param {string} path @param {any} [body] @param {Partial<Built>} [o] @returns {Built} */
const projectWrite = (path, body = {}, o = {}) => ({ method: "POST", path, body, write: true, whole: true, ...o });
/** …a mark or a name of it. @param {string} chat @param {Record<string, string | boolean>} display */
const shown = (chat, display) => listWrite(chat, "settings", { patch: { display } }, { method: "PATCH" });

/**
 * Every operation the desk asks of another machine, by name: its request made from the page's fields, each checked;
 * nothing else reaches the machine. A null prototype: no name the page sends finds anything but these.
 * @type {Readonly<Record<string, (p: any) => Built | { error: string }>>}
 */
const OPS = Object.freeze(
  Object.assign(Object.create(null), {
    /** Its chats, newest first, as the desk lists them. */
    chats: () => ({ method: "GET", path: `/memory/sessions?limit=200&kind=${KINDS}&remotes=1`, shape: listed }),
    /**
     * Its chats that a search finds, as the desk lists them: without their repositories' keys, which a search's rows
     * never stand by and whose git reads would wait on each keystroke's (the review of s1h). @param {any} p
     */
    search: (p) => {
      const q = typeof p.q === "string" ? p.q.trim() : "";
      if (!q || q.length > QUERY_MAX) return bad(`q is the search: 1 to ${QUERY_MAX} characters`);
      // A lone half of a character (an emoji cut in two) has no form in an address: said, never thrown.
      if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(q)) return bad("q is the search: whole characters, none cut in two");
      return { method: "GET", path: `/memory/sessions?q=${enc(q)}&limit=20&kind=${KINDS}`, shape: listed };
    },
    /**
     * Its archived chats, a page of them at a time, newest first; or, of a project archived there (`project`), every chat. @param {any} p
     */
    archived: (p) => {
      const page = Number(p.page ?? 0);
      if (!Number.isInteger(page) || page < 0 || page >= ARCHIVED_PAGES) return bad(`page is a whole number under ${ARCHIVED_PAGES}`);
      if (p.project != null && !ID.test(String(p.project))) return bad("project is the id of a project there");
      const of = p.project != null ? `all&project=${enc(String(p.project))}` : "only";
      return { method: "GET", path: `/memory/sessions?limit=${ARCHIVED_PAGE}&kind=interactive,fork&remotes=1&archived=${of}${page ? `&offset=${page * ARCHIVED_PAGE}` : ""}`, shape: (/** @type {any} */ j) => ({ chats: deskChats(rowsOf(j?.sessions), new Set(), { archived: true }), more: rowsOf(j?.sessions).length === ARCHIVED_PAGE }) };
    },
    /** What a chat's hover card says that its row was not told: how many turns it took, and what its last one ended with. @param {any} p */
    about: (p) =>
      onChat(p, (chat) => ({
        method: "GET",
        path: `/memory/sessions?kind=${KINDS}&archived=all&ids=${enc(chat)}`,
        shape: (/** @type {any} */ j) => {
          const s = rowsOf(j?.sessions).find((x) => x.id === chat);
          return { turns: Number.isInteger(s?.turns) && s.turns > 0 ? s.turns : 0, last: said(typeof s?.state === "string" ? s.state : "", LAST_MAX) };
        },
      })),
    /** Its chats at work now, and what else runs. */
    holders: () => ({ method: "GET", path: "/sessions/holders" }),
    /**
     * Who this window is there: a device (its id), the person's tailnet login, or this computer through a tunnel — a
     * chat of the person's in a copy placed for it starts from the device that made this Filament's agents' device there
     * alone (Run on, the remote desk's s2c).
     */
    me: () => ({ method: "GET", path: "/remote/me", shape: (/** @type {any} */ j) => ({ who: typeof j?.who === "string" ? said(j.who, 20) : null, device: typeof j?.device?.id === "string" && ID.test(j.device.id) ? j.device.id : null }) }),
    /** A chat's live state: its turn at work, and what came after a run of its (`after`). @param {any} p */
    "live-state": (p) =>
      onChat(p, (chat) => {
        if (p.after != null && !ID.test(String(p.after))) return bad("after is the id of a run of the chat");
        return { method: "GET", path: `/sessions/${enc(chat)}/live-state${p.after != null ? `?after=${enc(String(p.after))}` : ""}` };
      }),
    /**
     * A new chat there, in its folder; on its model, in its mode and with its tuning where named (`tune`: its effort,
     * null for Auto, fast, flex, its window, a thinking budget — Run on's, the composer's for that chat) — a press there
     * where it asks less. @param {any} p
     */
    create: (p) => {
      const cwd = typeof p.cwd === "string" ? p.cwd.trim() : "";
      if (!cwd || cwd.length > FOLDER_MAX || /^[\\/]{2}/.test(cwd)) return bad(`cwd is the folder the chat works in there: at most ${FOLDER_MAX} characters, on no share`);
      if (p.title != null && (typeof p.title !== "string" || p.title.length > TITLE_MAX)) return bad(`title is the chat's name: at most ${TITLE_MAX} characters`);
      if (p.model != null && (typeof p.model !== "string" || p.model.length > MODEL_MAX)) return bad("model is the name of a model there");
      if (p.mode != null && !DESK_MODES.includes(p.mode)) return bad(`mode is one of ${DESK_MODES.join(", ")}`);
      const t = p.tune ?? {};
      const whole = (/** @type {unknown} */ v, /** @type {number} */ max) => v == null || (Number.isInteger(v) && Number(v) > 0 && Number(v) <= max);
      if (typeof t !== "object" || Array.isArray(t)) return bad("tune is the chat's effort and tuning: { effort, fast, flex, codexSpeed, window, thinking }");
      if (t.effort != null && (typeof t.effort !== "string" || !/^[a-z][a-z-]{0,19}$/.test(t.effort))) return bad("tune.effort is an effort's name");
      if (t.codexSpeed !== undefined && !["inherit", "standard", "fast"].includes(t.codexSpeed)) return bad("tune.codexSpeed must be inherit, standard or fast");
      if ((t.fast != null && t.fast !== true) || (t.flex != null && t.flex !== true)) return bad("tune.fast and tune.flex are true where on");
      if (!whole(t.window, 100_000_000) || !whole(t.thinking, 10_000_000)) return bad("tune.window and tune.thinking are whole numbers of tokens");
      // An effort of null is Auto picked for the chat: it stands over that machine's defaults, as a send here.
      const model = { ...(t.effort ? { effort: t.effort } : t.effort === null ? { effort: null } : {}), ...(t.codexSpeed ? { codexSpeed: t.codexSpeed } : {}), ...(t.fast ? { fast: true } : {}), ...(t.flex ? { flex: true } : {}), ...(t.window ? { window: t.window } : {}), ...(t.thinking ? { thinking: { budget: t.thinking } } : {}) };
      const settings = { ...(p.mode ? { loop: { permissions: p.mode } } : {}), ...(Object.keys(model).length ? { model } : {}) };
      const title = String(p.title ?? "").trim();
      const body = { cwd, ...(p.model ? { model: p.model } : {}), ...(title ? { title } : { autoTitle: true }), ...(Object.keys(settings).length ? { settings } : {}) };
      return { method: "POST", path: "/sessions", body, write: true, shape: (/** @type {any} */ j) => ({ chat: typeof j?.id === "string" && ID.test(j.id) ? j.id : null }) };
    },
    /** A message sent in a chat, as the person's: past its cold-cache question, as the command line sends one. @param {any} p */
    turn: (p) =>
      onChat(p, (chat) => {
        if (typeof p.content !== "string" || !p.content.trim() || p.content.length > CONTENT_MAX) return bad(`content is the message: words, at most ${CONTENT_MAX} characters`);
        return { method: "POST", path: `/sessions/${enc(chat)}/turns`, body: { content: p.content, stream: true, runEvents: true, sendAsIs: true, sendId: newSendId() }, chat, write: true, stream: true };
      }),
    /** A chat's turn stopped. @param {any} p */
    stop: (p) => onChat(p, (chat) => ({ method: "POST", path: `/sessions/${enc(chat)}/stop`, body: {}, chat, write: true })),
    /** A chat's permission mode set: a press there where it asks less (http/admin/press.js), which that machine judges. @param {any} p */
    mode: (p) =>
      onChat(p, (chat) => {
        if (!DESK_MODES.includes(p.mode)) return bad(`mode is one of ${DESK_MODES.join(", ")}`);
        return { method: "PATCH", path: `/sessions/${enc(chat)}/settings`, body: { patch: { loop: { permissions: p.mode } } }, chat, write: true };
      }),
    /** A chat pinned there, or its pin taken off (`on`). @param {any} p */
    pin: (p) => onChat(p, (chat) => (typeof p.on === "boolean" ? shown(chat, { pinned: p.on }) : bad("on is whether the chat is pinned"))),
    /** A chat marked unread there: where its Filament sets marks of its own (`marks-unread`), as the person's, which stays. @param {any} p */
    unread: (p) => onChat(p, (chat) => ({ ...shown(chat, { unread: true }), knows: { flag: "marks-unread", body: shown(chat, { unread: true, unreadStays: true }).body } })),
    /** A chat's name there. @param {any} p */
    rename: (p) =>
      onChat(p, (chat) => {
        const title = typeof p.title === "string" ? p.title.trim() : "";
        return title && title.length <= TITLE_MAX ? shown(chat, { title }) : bad(`title is the chat's name: 1 to ${TITLE_MAX} characters`);
      }),
    /** What archiving a chat there would do: its threads, their branches and folders (http/admin/sessions.js). @param {any} p */
    "archive-plan": (p) => onChat(p, (chat) => ({ method: "GET", path: `/sessions/${enc(chat)}/archive`, works: true })),
    /** A chat archived there, with its threads or alone (`threads`), as the person answered. @param {any} p */
    archive: (p) =>
      onChat(p, (chat) =>
        typeof p.threads === "boolean"
          ? listWrite(chat, "archive", { threads: p.threads }, { rows: (j) => [chat, ...idsOf(j?.archived)] })
          : bad("threads is whether its threads are archived with it")),
    /** An archived chat there brought back, with the threads its Archive all took along. @param {any} p */
    unarchive: (p) =>
      onChat(p, (chat) => ({
        ...shown(chat, { archived: false }),
        rows: (j) => [chat, ...idsOf(j?.threadsBack)],
        shape: (/** @type {any} */ j) => ({ threadsBack: idsOf(j?.threadsBack), foldersNotMade: rowsOf(j?.foldersNotMade).slice(0, 20).map((f) => ({ folder: said(f.folder), branch: said(f.branch), error: said(f.error) })) }),
      })),
    /** A thread there made a chat of its own. @param {any} p */
    detach: (p) => onChat(p, (chat) => listWrite(chat, "detach", {})),
    /** An empty thread of a chat there, named or not, its lead's agent told of it or not. @param {any} p */
    child: (p) =>
      onChat(p, (chat) => {
        if (p.title != null && (typeof p.title !== "string" || p.title.length > TITLE_MAX)) return bad(`title is the thread's name: at most ${TITLE_MAX} characters`);
        if (typeof p.tell !== "boolean") return bad("tell is whether the chat's agent is told of its thread");
        const made = (/** @type {any} */ j) => idsOf([j?.thread?.id]);
        return listWrite(chat, "child", { title: p.title ?? "", tell: p.tell }, { rows: (j) => [chat, ...made(j)], shape: (/** @type {any} */ j) => ({ chat: made(j)[0] ?? null }) });
      }),
    /** A chat deleted there, its archive with it. @param {any} p */
    delete: (p) => onChat(p, (chat) => listWrite(chat, "", {}, { path: `/memory/sessions/${enc(chat)}/delete` })),
    /** A project archived there: its chats stay in the archive. @param {any} p */
    "project-archive": (p) => onProject(p, (id) => projectWrite(`/memory/projects/${id}/archive`, { archived: true })),
    /** What goes with a project there, or with its Space alone. @param {any} p */
    "project-goes": (p) => onProject(p, (id) => ({ method: "GET", path: `/space/${id}/goes`, works: true, shape: (/** @type {any} */ j) => ({ words: said(j?.words, LAST_MAX), kept: said(j?.kept) }) })),
    /** A project deleted there, with its chats. @param {any} p */
    "project-delete": (p) => onProject(p, (id) => projectWrite(`/memory/projects/${id}/delete`)),
    /** A project's Space made there. @param {any} p */
    "space-make": (p) => onProject(p, (id) => projectWrite(`/space/${id}`, {}, { shape: (/** @type {any} */ j) => ({ tasks: Number(j?.tasks) || 0 }) })),
    /** …deleted there, to be brought back for 30 days. @param {any} p */
    "space-delete": (p) => onProject(p, (id) => projectWrite(`/space/${id}`, undefined, { method: "DELETE" })),
    /** …and brought back as it was. @param {any} p */
    "space-back": (p) => onProject(p, (id) => projectWrite(`/space/${id}/back`, {}, { shape: (/** @type {any} */ j) => ({ takenOut: (Array.isArray(j?.takenOut) ? j.takenOut : []).slice(0, 20).map((/** @type {unknown} */ t) => said(t)) }) })),
  }),
);
/** The operations' names. */
export const DESK_OPS = Object.freeze(Object.keys(OPS));

/**
 * A frame of a machine's events stream cut to what the desk reads of it, or null for one it reads nothing of. Its
 * chats' ids by pattern, its words clipped: another machine's Filament answers what it likes.
 * @param {any} d  the frame's data @param {string} tab  the desk's tab there
 */
export const frameOf = (d, tab) => {
  const chain = typeof d?.chainId === "string" && ID.test(d.chainId) ? d.chainId : null;
  if (d?.type === "hello") {
    const spells = readSpells(d.overload);
    return { type: /** @type {const} */ ("hello"), ...(spells.length ? { spells } : {}) };
  }
  if (d?.type === "overload") return { type: /** @type {const} */ ("overload"), spells: readSpells(d.spells) };
  if (d?.type === "sessions-moved") {
    const chains = idsOf(d.chainIds);
    return chains.length ? { type: /** @type {const} */ ("moved"), chains } : null;
  }
  if (!chain) return null;
  if (d.type === "turn") return { type: /** @type {const} */ ("turn"), chain, busy: !!d.holder };
  if (d.type === "writer") return { type: /** @type {const} */ ("writer"), chain, mine: typeof d.tab === "string" && d.tab === tab, where: said(d.where?.name, 80) || null };
  if (d.type === "ask" && typeof d.id === "string" && ASK_ID.test(d.id)) return { type: /** @type {const} */ ("ask"), chain, ask: d.id, open: d.open === true };
  return null;
};

/**
 * @param {{ machines: () => Machine[], cookieOf: (partition: string, origin: string) => Promise<string>, keepSignIn?: import("./watch.js").KeepSignIn, tell: (frame: DeskFrame) => void,
 *   pick?: typeof pickRoute, fetchOf?: (route: import("./machines.js").Route) => typeof fetch, tab?: string, now?: () => number,
 *   sleep?: (ms: number, signal: AbortSignal) => Promise<void>, quietMs?: number, beginMs?: number, learn?: (m: Machine, r: Reached) => Promise<unknown>, learnMs?: number }} o
 *   `machines`: the machines the window keeps, read now; `cookieOf`: the Cookie header the machine's partition sends that
 *   origin; `keepSignIn`: the sign-in an answer sent again, kept there (watch.js `storeSignIn`); `tell`: each frame of
 *   every machine's events stream the desk reads; `tab`: the desk's tab on every machine
 *   (made here, for this run of the app); `quietMs`: how long a stream may say nothing (`QUIET_MS`); `beginMs`: how long
 *   a turn's head is waited on (`BEGIN_MS`); `learn`: the ways a machine says it has, read where its stream is joined
 *   and each `learnMs` while it stands (lib/learn-routes.js)
 */
export function createDesk({ machines, cookieOf, keepSignIn, tell, pick = pickRoute, fetchOf = routeFetch, tab = `desk-${randomBytes(8).toString("hex")}`, now = Date.now, sleep = rest, quietMs = QUIET_MS, beginMs = BEGIN_MS, learn = async () => {}, learnMs = LEARN_MS }) {
  const reach = createReach({ cookieOf, keepSignIn, pick, fetchOf });
  /** A machine by its id, kept beside this computer now. @param {string} id */
  const machineOf = (id) => machines().find((m) => !m.local && m.id === String(id).toLowerCase()) ?? null;
  /** Calls under way, per machine. @type {Map<string, number>} */
  const calls = new Map();
  /**
   * Each machine as last reached, by its id, for `REACHED_MS`: its way asked and its /remote/me read once for a run of
   * calls — a way that no longer answers costs each call its wait else (the review of s1e). Its ways as they were, so a
   * machine whose ways changed is reached anew; let go at any call that failed on its way or its sign-in.
   * @type {Map<string, { r: Reached, at: number, ways: string }>}
   */
  const reachedOf = new Map();
  /** A machine reached, kept a moment, or what stands in the way. @param {Machine} m */
  const reachKept = async (m) => {
    const ways = JSON.stringify(m.routes);
    const had = reachedOf.get(m.id);
    if (had && had.ways === ways && now() - had.at < REACHED_MS) return had.r;
    const r = await reach(m, FOR.desk);
    if ("words" in r) reachedOf.delete(m.id);
    else reachedOf.set(m.id, { r, at: now(), ways });
    return r;
  };

  /** @param {string} words @param {Partial<DeskAnswer>} [o] @returns {DeskAnswer} */
  const no = (words, o = {}) => ({ ok: false, status: 0, words, ...o });

  /** The rows a write moved told, by its machine's answer — or by none, for what may have been done to be seen. @param {Machine} m @param {Built} b @param {any} json */
  const rowsMoved = (m, b, json) => {
    const chains = b.rows?.(json) ?? [];
    if (chains.length || b.whole) say({ machine: m.id, type: "moved", chains, asked: true, ...(b.whole ? { whole: true } : {}) });
  };

  /**
   * The machine's answer, as the page hears it: `json` as that machine said it, for the page to read as it reads any
   * other machine's words — ids by pattern, words clipped — (src/ui/harness/lib/desk.js `readDesk`); a sign-in it
   * refused lets go of the machine as reached.
   * @param {Machine} m @param {{ status: number, json: any }} a @param {Built} b @returns {DeskAnswer}
   */
  const answered = (m, a, b) => {
    if (a.status >= 200 && a.status < 300) {
      rowsMoved(m, b, a.json);
      return { ok: true, status: a.status, json: b.shape ? b.shape(a.json) : a.json };
    }
    if (a.status === 401 || (a.status === 403 && a.json?.press !== true)) reachedOf.delete(m.id);
    const words = said(a.json?.error) || `HTTP ${a.status}`;
    // A press it refused: this window's sign-in there is no device whose press counts.
    if (a.status === 403 && a.json?.press === true) return no(`${m.name} refused it: ${words}. Pair this machine again as Full with Add a machine, and it works from here.`, { status: a.status, press: true });
    return no(`${m.name} answered: ${words}`, { status: a.status });
  };

  /**
   * A turn sent there: its answer read until the turn begins, then let go; the turn goes on there whether it is heard
   * here or not. Never sent again: an answer that never
   * came may have reached it, and its `sendId` finds the turn. An answer that is no stream is read as any call's. A head
   * that does not come in `BEGIN_MS` — a coding agent's that starts cold writes none till its first words — has the
   * chat's live state asked: a turn at work there is this one begun (as remote-agents.js asks after a drop).
   * @param {Machine} m @param {Reached} r @param {Built} b @param {any} init @returns {Promise<DeskAnswer>}
   */
  async function begin(m, r, b, init) {
    const sendId = typeof b.body?.sendId === "string" ? b.body.sendId : null;
    const withId = sendId ? { sendId } : {};
    const ctl = new AbortController();
    let late = false;
    let timer = setTimeout(() => {
      late = true;
      ctl.abort();
    }, beginMs);
    try {
      /** @type {Response} */
      let res;
      try {
        res = await r.open(b.path, { ...init, signal: ctl.signal });
      } catch (/** @type {any} */ e) {
        if (!late) reachedOf.delete(m.id);
        const live = late && b.chat ? await r.send(`/sessions/${enc(b.chat)}/live-state`).catch(() => null) : null;
        const at = String(live?.json?.live?.requestId ?? "");
        if (live?.status === 200 && ID.test(at)) return { ok: true, status: 200, json: { request: at }, ...withId };
        return no(`${m.name} did not answer: ${why(e)}. It may have reached the chat there: look at the chat before you send it again.`, { unsure: true, ...withId });
      }
      if (!String(res.headers.get("content-type") || "").includes("text/event-stream")) {
        clearTimeout(timer);
        timer = setTimeout(() => ctl.abort(), CALL_MS);
        let json = null;
        try {
          json = JSON.parse(await bodyText(res, ANSWER_MAX, "it", `${b.method} ${b.path}`));
        } catch {}
        return { ...answered(m, { status: res.status, json }, b), ...withId };
      }
      // Its head came: the turn began there. Its first bytes are waited on a moment, and the stream let go.
      clearTimeout(timer);
      timer = setTimeout(() => ctl.abort(), FIRST_MS);
      const reader = res.body?.getReader();
      await reader?.read().catch(() => null);
      void reader?.cancel().catch(() => {});
      const request = String(res.headers.get("x-filament-request-id") || "");
      return { ok: true, status: res.status, json: { request: ID.test(request) ? request : null }, ...withId };
    } finally {
      clearTimeout(timer);
      ctl.abort();
    }
  }

  /** One operation's request made on its machine. @param {Machine} m @param {Built} b @returns {Promise<DeskAnswer>} */
  async function run(m, b) {
    const r = await reachKept(m);
    // Its words are another machine's in part (its name, what it answered): said as any of its words are.
    if ("words" in r) return no(said(r.words, 2 * SAID_MAX), r.away ? { away: r.away } : {});
    /** @type {Record<string, string>} */
    const headers = b.chat ? { "x-filament-tab": tab, "x-filament-take": b.chat } : {};
    const body = b.knows && r.flags.includes(b.knows.flag) ? b.knows.body : b.body;
    const init = { method: b.method, ...(body !== undefined ? { body } : {}), headers };
    if (b.stream) return begin(m, r, b, init);
    try {
      return answered(m, await r.send(b.path, { ...init, ms: b.write || b.works ? WRITE_MS : CALL_MS }), b);
    } catch (/** @type {any} */ e) {
      reachedOf.delete(m.id);
      if (!b.write) return no(`${m.name} did not answer: ${why(e)}.`, { away: "quiet" });
      rowsMoved(m, b, null);
      return no(`${m.name} did not answer in time: ${why(e)}. It may have been done there: look before you ask again.`, { unsure: true });
    }
  }

  /**
   * A machine's events stream held: `up` once a stream of its said hello, until it is said down; `since`, when the
   * stream joined now said its hello — null until it does.
   * @typedef {{ closed: boolean, ctl: AbortController, up: boolean, since: number | null }} Stream
   */
  /** Each machine's events stream held, by its id. @type {Map<string, Stream>} */
  const streams = new Map();

  /**
   * A machine's events stream read as it comes, frame by frame: those the desk reads told (`frameOf`). Ends where it
   * ends, where it says nothing for `QUIET_MS`, or where a frame grows past `FRAME_MAX`.
   * @param {string} id @param {Stream} s @param {Reached} r
   */
  async function listen(id, s, r) {
    const ctl = new AbortController();
    const off = () => ctl.abort();
    s.ctl.signal.addEventListener("abort", off, { once: true });
    let quiet = setTimeout(off, quietMs);
    // Its ways read again while it stands, by the way it was joined by while the machine still lists it — the sign-in
    // goes to no address that may be another's now: an address it moved to is learned with no drop first.
    const again = setInterval(() => {
      const m = machineOf(id);
      if (m && !m.off && m.routes.some((x) => sameRoute(x, r.route))) void Promise.resolve(learn(m, r)).catch(() => {});
    }, learnMs);
    again.unref?.();
    try {
      // Its holders', its writers' and its load's topics alone, where its Filament takes `?only=` (its desk flag `events-only`): no record
      // streams past unread.
      const res = await r.open(`/events?tab=${enc(tab)}${r.flags.includes("events-only") ? "&only=turns,writers,load" : ""}`, { signal: ctl.signal });
      if (res.status !== 200 || !String(res.headers.get("content-type") || "").includes("text/event-stream") || !res.body) {
        void res.body?.cancel().catch(() => {});
        return;
      }
      const reader = res.body.getReader();
      const text = new TextDecoder();
      let held = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done || s.closed) break;
        clearTimeout(quiet);
        quiet = setTimeout(off, quietMs);
        held += text.decode(value, { stream: true });
        let at;
        while ((at = held.indexOf("\n\n")) >= 0) {
          heard(id, s, held.slice(0, at));
          held = held.slice(at + 2);
        }
        if (held.length > FRAME_MAX) break;
      }
      void reader.cancel().catch(() => {});
    } finally {
      clearTimeout(quiet);
      clearInterval(again);
      s.ctl.signal.removeEventListener("abort", off);
      ctl.abort();
    }
  }

  /**
   * One frame of the stream: its data read where its type is one the desk reads — its head says it (each is published
   * with its type first), so the records and the rest that stream past are never parsed —, and told.
   * @param {string} id @param {Stream} s @param {string} frame
   */
  function heard(id, s, frame) {
    const data = frame
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).replace(/^ /, "").replace(/\r$/, ""))
      .join("\n");
    const type = /^\{"type":"([a-z-]{1,40})"/.exec(data)?.[1];
    if (!type || !HEARD.has(type) || s.closed) return;
    // A machine removed or disconnected since the last `sync` is told of nothing more: its stream is let go now.
    const m = machineOf(id);
    if (!m || m.off) {
      s.closed = true;
      s.ctl.abort();
      return;
    }
    /** @type {any} */
    let d = null;
    try {
      d = JSON.parse(data);
    } catch {
      return;
    }
    const f = frameOf(d, tab);
    if (!f) return;
    if (f.type === "hello") {
      s.up = true;
      s.since = now();
    }
    say(/** @type {DeskFrame} */ ({ machine: id, ...f }));
  }

  /** A frame told: a listener that throws stops no stream. @param {DeskFrame} f */
  const say = (f) => {
    try {
      tell(f);
    } catch {}
  };

  /**
   * A machine's events stream held while it is kept and connected, joined again after a drop — at once where it stood
   * `STOOD_MS` since its own hello, said down only where that fails; else further apart each time —, its ways learned as it is joined
   * (`learn`). One that ends of itself — its machine gone from the list — lets go of its place, for `sync` to start it
   * again. @param {string} id @param {Stream} s
   */
  async function follow(id, s) {
    let wait = AGAIN_MS;
    while (!s.closed) {
      const m = machineOf(id);
      if (!m || m.off) break;
      const began = now();
      s.since = null;
      const r = await reach(m, FOR.desk).catch((/** @type {any} */ e) => ({ words: why(e) }));
      if (!s.closed && !("words" in r)) {
        void Promise.resolve(learn(m, r)).catch(() => {});
        await listen(id, s, r).catch(() => {});
      }
      if (s.closed) break;
      if (now() - began >= STOOD_MS) wait = AGAIN_MS;
      // Stood since its own hello: joined again at once, not said down.
      if (s.up && s.since !== null && now() - s.since >= STOOD_MS) continue;
      if (s.up) {
        s.up = false;
        say({ machine: id, type: "down" });
      }
      await sleep(wait, s.ctl.signal);
      wait = Math.min(wait * 2, AGAIN_MAX_MS);
    }
    if (streams.get(id) === s) streams.delete(id);
  }

  return {
    /** The desk's tab on every machine: its writes', and its events streams'. */
    tab,
    /**
     * One operation on another machine, as the page asks it (`OPS`): → what came of it. An operation not in the table,
     * a field that does not fit it, a machine this window does not keep, or one with `CALLS_MOST` under way, is refused
     * here, nothing sent. `pressed`: asked by another machine's page, whether the person's hand was in it a moment ago —
     * without which it only reads. @param {unknown} p @param {() => boolean} [pressed] @returns {Promise<DeskAnswer>}
     */
    async call(p, pressed = () => true) {
      if (!p || typeof p !== "object") return no("The desk asks by an operation: { op, machine, … }.");
      const q = /** @type {any} */ (p);
      const op = String(q.op ?? "");
      if (!(op in OPS)) return no(`No such operation on the desk${op ? `: ${said(op, 40)}` : ""}.`);
      const m = machineOf(String(q.machine ?? ""));
      if (!m) return no("This window keeps no such machine now.");
      const b = OPS[op](q);
      if ("error" in b) return no(b.error);
      if (b.write && !pressed()) return no("Press it again: nothing was pressed in this page for a while.");
      const under = calls.get(m.id) || 0;
      if (under >= CALLS_MOST) return no(`${m.name} has ${CALLS_MOST} calls from here under way already: ask again once they end.`);
      calls.set(m.id, under + 1);
      try {
        return await run(m, b);
      } finally {
        const left = (calls.get(m.id) || 1) - 1;
        if (left > 0) calls.set(m.id, left);
        else calls.delete(m.id);
      }
    },
    /** Each machine kept and connected has its events stream held; one removed or disconnected, none. */
    sync() {
      const want = new Set(machines().filter((m) => !m.local && !m.off).map((m) => m.id));
      for (const [id, s] of streams)
        if (!want.has(id)) {
          s.closed = true;
          s.ctl.abort();
          streams.delete(id);
          if (s.up) say({ machine: id, type: "down" });
        }
      for (const id of want)
        if (!streams.has(id)) {
          const s = { closed: false, ctl: new AbortController(), up: false, since: null };
          streams.set(id, s);
          void follow(id, s);
        }
    },
    /** Whether a machine's events stream stands now. @param {string} id */
    live: (id) => !!streams.get(id)?.up,
    /** Every stream let go: the app quits. */
    close() {
      for (const s of streams.values()) {
        s.closed = true;
        s.ctl.abort();
      }
      streams.clear();
    },
  };
}

/** A wait that its signal ends early. @param {number} ms @param {AbortSignal} signal @returns {Promise<void>} */
function rest(ms, signal) {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(done, ms);
    t.unref?.();
    signal.addEventListener("abort", done, { once: true });
    function done() {
      clearTimeout(t);
      signal.removeEventListener("abort", done);
      resolve();
    }
  });
}
