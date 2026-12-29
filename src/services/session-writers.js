// @ts-check
// Which harness tab writes each session (HarnessV3-FixRound decision 22, Q1 (a)). Two tabs on one session used to send,
// steer and re-draw over each other; now the session has one writing tab, and every other tab on it follows read-only
// until it takes over. In memory only: it coordinates live pages, not stored state.
//
// A tab is a page load (its id is made when the page loads and never stored). It counts while its events stream is
// open — every harness page holds one — so a closed, reloaded or disconnected tab lets its session go at once, with no
// heartbeat and no lease. A tab writes at most one session: the one it shows.
//
// The writing follows the person (the owner's of 11-14, this PC's chat open in his MacBook's window too through Remote
// access: "the Take Over button above the composer keeps hopping around on both machines"): a session let go is free,
// and no tab takes it until one shows it or writes it; a write made as the person acts in a tab on the session it shows
// (`take`) takes it over first. Each tab's place — this computer, or a paired machine by its name — is kept from its stream, so the words say
// where the session is open.
//
// A request that carries no tab id (an outside client, a script) is not governed here.
//
// Kept beside the writing: whether each tab's chat is in sight there — its window shown, and the person at it —, whoever
// writes it. A chat that ends its work in sight has been seen, and takes no unread mark (app/chats-finished.js).

/**
 * Where a tab is, as the person knows it: this computer, or a paired machine by the name its app paired with. `key` tells
 * two places apart; `name` is null where nothing names it (a tailnet login, the admin token).
 * @typedef {{ key: string, name: string | null }} Place
 */

/** The most tabs whose sight is kept: past it, those with no stream open are let go of. */
const SEES_MOST = 500;

/** The name the desktop app pairs its window by on another machine (desktop/lib/add-machine.js `deviceNameHere`). */
const APP_NAMED = "Filament app on ";

/**
 * The place of a request's caller (http/guards.js `whoIs`): this computer by `here`, its machine's name; a paired device
 * by its machine's name — an agents' device's `from`, else its app's pairing name without "Filament app on " —; a
 * tailnet login or the admin token by none; a website's visitor by who they are there, never by name. Null for nobody.
 * @param {any} who @param {string} [here]
 * @returns {Place | null}
 */
export function placeOf(who, here = "") {
  if (!who?.kind) return null;
  if (who.kind === "local") return { key: "local", name: String(here || "") || null };
  if (who.kind === "device") {
    const d = who.device || {};
    const name = String(d.from || (String(d.name || "").startsWith(APP_NAMED) ? String(d.name).slice(APP_NAMED.length) : d.name || ""));
    return { key: `device:${d.id}`, name: name || null };
  }
  if (who.kind === "tailnet") return { key: `tailnet:${who.login}`, name: null };
  if (who.kind === "guest") return { key: `visitor:${who.visit.visitor}`, name: null };
  return { key: String(who.kind), name: null };
}

/**
 * Where the session is open, as a tab at `here` reads it: on another machine by its name, else in another window.
 * @param {Place | null | undefined} where  the writer's place @param {Place | null | undefined} [here]  the reader's
 */
export const placeWords = (where, here = null) => (where?.name && where.key !== here?.key ? `on ${where.name}` : "in another window");

/**
 * The refusal's words: what a read-only tab is told when it writes with no act of the person's behind it.
 * @param {Place | null | undefined} [where] @param {Place | null | undefined} [here]
 */
export const readOnlyWords = (where = null, here = null) => `this chat is open for writing ${placeWords(where, here)} — type or send in this window to take it over`;
/** The refusal's words where neither place is known. */
export const READ_ONLY_WORDS = readOnlyWords();

/**
 * A tab's answer: the session it shows, the tab that writes it, whether that is the tab asking, where the writer is
 * (null while none writes it) and where the asking tab is.
 * @typedef {{ chainId: string | null, writer: string | null, you: boolean, where: Place | null, here: Place | null }} Answer
 */

export class SessionWriters {
  /** Every change of a session's writer: its new tab and that tab's place, or nulls when none writes it. @type {((chainId: string, tab: string | null, where: Place | null) => void) | null} */
  onChange = null;
  /** A chat came into sight in a tab, the person last there that long ago — Infinity: the tab has not said. @type {((chainId: string, ms: number) => void) | null} */
  onSeen = null;
  /** A chat is in sight in a tab no more, the person last at it there that long ago: they left it, or have not touched the tab since. @type {((chainId: string, ms: number) => void) | null} */
  onAway = null;
  /** A chat was in sight in a tab whose stream closed with no word, last heard that long ago. @type {((chainId: string, ms: number) => void) | null} */
  onLost = null;
  /** Open events streams per tab: a tab counts while it has one. @type {Map<string, number>} */
  #streams = new Map();
  /** Each counted tab's place, from its first stream. @type {Map<string, Place | null>} */
  #places = new Map();
  /** The tab that writes each session — a tab at most one. @type {Map<string, string>} */
  #writers = new Map();
  /** The session in sight in each tab, a counted one or one whose stream is about to open. @type {Map<string, string>} */
  #sees = new Map();

  /** @param {{ log?: (level: string, msg: string) => void }} [o] */
  constructor({ log = () => {} } = {}) {
    this.log = log;
  }

  /** @param {string} chainId @param {string | null} tab */
  #emit(chainId, tab) {
    try {
      this.onChange?.(chainId, tab, tab ? this.placeOf(tab) : null);
    } catch (e) {
      this.log("warn", `session writers: listener failed (${e && typeof e === "object" && "message" in e ? e.message : e})`);
    }
  }

  /** The session `tab` writes, or null. @param {string} tab */
  #sessionOf(tab) {
    for (const [chainId, t] of this.#writers) if (t === tab) return chainId;
    return null;
  }

  /** Let go of the session `tab` writes, if any; the session is told it has no writer. @param {string} tab */
  #drop(tab) {
    const chainId = this.#sessionOf(tab);
    if (!chainId) return;
    this.#writers.delete(chainId);
    this.#emit(chainId, null);
  }

  /** @param {string | null} chainId @param {string | null} writer @param {string} tab @returns {Answer} */
  #answer(chainId, writer, tab) {
    return { chainId, writer, you: !!writer && writer === tab, where: writer ? this.placeOf(writer) : null, here: tab ? this.placeOf(tab) : null };
  }

  /**
   * A tab's events stream opened, from `place`. The answer is its close — `silentMs`: how long before it the tab was last
   * heard, where that is known. A tab whose first stream opens after it claimed a session is now counted, so its session is said
   * again.
   * @param {string} tab @param {Place | null} [place] @returns {(silentMs?: number) => void}
   */
  connect(tab, place = null) {
    const t = String(tab || "");
    if (!t) return () => {};
    const n = this.#streams.get(t) || 0;
    this.#streams.set(t, n + 1);
    if (!n) this.#places.set(t, place);
    const chainId = n ? null : this.#sessionOf(t);
    if (chainId) this.#emit(chainId, t);
    const inSight = n ? null : this.#sees.get(t);
    if (inSight) this.onSeen?.(inSight, Infinity);
    let closed = false;
    return (silentMs = 0) => {
      if (closed) return;
      closed = true;
      const left = (this.#streams.get(t) || 1) - 1;
      if (left > 0) return void this.#streams.set(t, left);
      this.#streams.delete(t);
      const saw = this.#sees.get(t);
      this.#sees.delete(t);
      if (saw && silentMs) this.onLost?.(saw, silentMs);
      this.#drop(t);
      this.#places.delete(t);
    };
  }

  /** Whether some counted tab has the session in sight. @param {string} chainId */
  seenNow(chainId) {
    const id = String(chainId || "");
    return [...this.#sees].some(([tab, c]) => c === id && this.live(tab));
  }

  /**
   * What a tab has in sight, as it says it (`open`).
   * @param {string} tab @param {string | null} shown  the session it shows @param {{ hidden: boolean, awayMs: number, leftMs: number }} o
   */
  #sight(tab, shown, { hidden, awayMs, leftMs }) {
    const was = this.#sees.get(tab) ?? null;
    const chainId = hidden ? null : shown;
    if (was === chainId) return;
    if (chainId) this.#sees.set(tab, chainId);
    else this.#sees.delete(tab);
    if (was) this.onAway?.(was, was === shown ? awayMs : leftMs);
    if (chainId && this.live(tab)) this.onSeen?.(chainId, awayMs);
    if (this.#sees.size > SEES_MOST) for (const t of this.#sees.keys()) if (t !== tab && !this.live(t)) this.#sees.delete(t);
  }

  /** @param {string} tab */
  live(tab) {
    return (this.#streams.get(String(tab || "")) || 0) > 0;
  }

  /** Where a counted tab is, or null. @param {string} tab */
  placeOf(tab) {
    return this.#places.get(String(tab || "")) ?? null;
  }

  /** The tab that writes the session now: its claimant, while that tab's stream is open. @param {string} chainId */
  writerOf(chainId) {
    const t = this.#writers.get(String(chainId || ""));
    return t && this.live(t) ? t : null;
  }

  /**
   * The tab shows `chainId` (null: no session — a new chat, another page). It writes the session when no counted tab
   * does, or when it takes it over; otherwise it follows. Either way it lets go of any other session it wrote. `peek`:
   * it only asks who writes it, and takes it in neither case — a page whose stream came back after a gap, which did not
   * write the session before it. `takeFrom`: it takes the session over from that tab alone, the one the person was told
   * writes it; where another took it meanwhile, it follows that one, and the answer names it. `hidden`: the session is
   * out of the person's sight there. `awayMs`: how long ago they were last at the tab; `leftMs`: how long ago it left the
   * session it said before, which it may say late — a chat opened is asked for once it has loaded.
   * @param {string} tab @param {string | null} chainId @param {{ take?: boolean, takeFrom?: string, peek?: boolean, hidden?: boolean, awayMs?: number, leftMs?: number }} [o]
   * @returns {Answer}
   */
  open(tab, chainId, { take = false, takeFrom = "", peek = false, hidden = false, awayMs = 0, leftMs = 0 } = {}) {
    const t = String(tab || "");
    const id = chainId ? String(chainId) : null;
    if (t) this.#sight(t, id, { hidden, awayMs, leftMs });
    return this.#writes(t, id, { take, takeFrom, peek });
  }

  /** Who writes the session, once `tab` has asked (`open`). @param {string} t @param {string | null} id @param {{ take?: boolean, takeFrom?: string, peek?: boolean }} o @returns {Answer} */
  #writes(t, id, { take = false, takeFrom = "", peek = false }) {
    if (!t || !id) {
      this.#drop(t);
      return this.#answer(id, id ? this.writerOf(id) : null, t);
    }
    if (this.#sessionOf(t) !== id) this.#drop(t);
    const now = this.writerOf(id);
    if (now === t || peek || (now && !take && now !== takeFrom)) return this.#answer(id, now, t);
    const before = this.#writers.get(id);
    this.#writers.set(id, t);
    if (before !== t) this.#emit(id, t);
    return { ...this.#answer(id, t, t), you: true };
  }

  /**
   * Why `tab` may not write the session now — null when it may: no tab id (not a harness tab), no counted writer, this
   * tab is the writer, or the person acts in this tab on this session (`take` names it), which takes it over first — its
   * writing alone: what is in sight there the tab says itself (`open`). A take that names another session — the one the
   * tab shows, where this write is another chat's — takes nothing.
   * @param {string} chainId @param {string | null | undefined} tab @param {{ take?: string }} [o]
   */
  refusal(chainId, tab, { take = "" } = {}) {
    const t = String(tab || "");
    if (!t) return null;
    if (take && take === String(chainId)) {
      this.#writes(t, String(chainId), { take: true });
      return null;
    }
    const w = this.writerOf(chainId);
    return !w || w === t ? null : readOnlyWords(this.placeOf(w), this.placeOf(t));
  }
}

/** The tab a request names (`x-filament-tab`), or "". @param {import("node:http").IncomingMessage} req */
export const tabOf = (req) => String(req?.headers?.["x-filament-tab"] || "").slice(0, 80);
/**
 * The session a tab's request was made in as the person acted there (`x-filament-take`: the one the tab shows), or "": a
 * write of that session takes it over (`refusal`).
 * @param {import("node:http").IncomingMessage} req
 */
export const takeOf = (req) => String(req?.headers?.["x-filament-take"] || "").slice(0, 200);

/**
 * What a write may say it counts on, each by a header, so one kept back for a while — a phone's, sent as its network
 * comes back — never lands on what moved meanwhile: `x-filament-writer: held`, its tab writes the chat;
 * `x-filament-asks: none`, a turn's, no call or question waits there, which its words would answer. A write whose word
 * does not hold is refused 409, the refusal naming it (`guard`). `PUT /tabs/open` answers with the ones this Filament
 * knows: one from before them goes by none.
 */
export const GUARDS = Object.freeze(/** @type {const} */ (["writer", "asks"]));
/** Whether the write counts on its tab writing the chat. @param {import("node:http").IncomingMessage} req */
export const countsOnWriter = (req) => !!req?.headers?.["x-filament-writer"];
/** Whether the turn counts on nothing waiting for an answer in the chat. @param {import("node:http").IncomingMessage} req */
export const countsOnNoAsk = (req) => !!req?.headers?.["x-filament-asks"];

/**
 * A write's refusal, as its answer says it (409). `readOnly`: another tab writes the chat, or this one no longer does;
 * `guard`: which word of the write's own did not hold.
 * @typedef {{ error: string, readOnly?: true, guard?: typeof GUARDS[number] }} Refused
 */

/**
 * Why a write to the chat may not go from this request; null where it may. One that counts on its tab writing the chat
 * goes from that tab alone, and takes the chat over in no case (`x-filament-take` with it is not read); any other is
 * refused from a tab that only follows (`refusal`).
 * @param {SessionWriters | null | undefined} writers @param {import("node:http").IncomingMessage} req @param {string} chainId
 * @returns {Refused | null}
 */
export function writeRefusal(writers, req, chainId) {
  if (!writers) return null;
  const tab = tabOf(req);
  if (!countsOnWriter(req)) {
    const why = writers.refusal(chainId, tab, { take: takeOf(req) });
    return why ? { error: why, readOnly: true } : null;
  }
  const w = writers.writerOf(chainId);
  if (w && w === tab) return null;
  return { error: w ? `this chat is open for writing ${placeWords(writers.placeOf(w), writers.placeOf(tab))} now, so this did not go` : "this window does not write this chat any more, so this did not go", readOnly: true, guard: "writer" };
}

/**
 * Why a write at a place may not go from this request, as every other write to a chat is refused: a chat's place
 * (`chat:<id>`) from a tab that only follows the chat. Null where it may — a place that is no chat's, or no writers
 * counted. The connectors', plugins' and skills' switches at a chat all ask it (the review of 12-10: the plugins' and
 * skills' did not).
 * @param {SessionWriters | null | undefined} writers @param {import("node:http").IncomingMessage} req @param {unknown} place
 * @returns {Refused | null}
 */
export function placeRefusal(writers, req, place) {
  const chat = typeof place === "string" ? /^chat:(.+)$/.exec(place) : null;
  return chat ? writeRefusal(writers, req, chat[1]) : null;
}
