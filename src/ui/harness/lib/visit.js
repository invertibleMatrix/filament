// @ts-check
// The page as a website's visitor has it (http/embed-door.js). The door's address says which it is: a chat's visitor
// (`?host=website&visit=chat`), who is shown their chats and the message box alone, or one the website let into the
// whole of Filament (`visit=full`). The server decides what a visitor may ask; the page asks only that, by a table of
// its own (`GUEST_ASKS`, held equal to the server's by test/visit.test.js), so nothing of it is refused on the way.

/** @typedef {"" | "chat" | "full"} VisitKind */

/** Which visit the page's address says, "" for none. @param {string} [search] @returns {VisitKind} */
export function visitOf(search = String(/** @type {any} */ (globalThis).location?.search || "")) {
  try {
    const p = new URLSearchParams(search);
    const v = p.get("visit");
    return p.get("host") === "website" && !p.get("pane") && (v === "chat" || v === "full") ? v : "";
  } catch {
    return "";
  }
}
/** This page's visit, read once as it boots. */
export const VISIT = visitOf();
/** The page is a chat's visitor's. */
export const GUEST = VISIT === "chat";
/** The visitor's mark the door gave the page's address, the same in every visit of theirs; "" for none. @param {string} [search] */
export const whoOf = (search = String(/** @type {any} */ (globalThis).location?.search || "")) => (/^[\w-]{1,24}$/.exec(new URLSearchParams(search).get("who") || "") || [""])[0];
export const WHO = VISIT ? whoOf() : "";
/** What the address of a socket, and of the events' stream, says of its page; "" on a page of no visit. */
export const VISIT_QUERY = VISIT ? `visit=${VISIT}&who=${WHO}` : "";
/** What every other request says of its page, in a header; none on a page of no visit. @type {Record<string, string>} */
export const VISIT_HEADERS = VISIT ? { "x-filament-visit": `${VISIT}.${WHO}` } : {};

/**
 * What a visitor's page asks of the admin API, by method and address, with the query names and body fields each takes.
 * @type {Readonly<Record<string, { query?: readonly string[], body?: readonly string[] }>>}
 */
export const GUEST_ASKS = Object.freeze({
  "GET /state": {},
  "GET /events": { query: ["tab", "only", "visit", "who"] },
  "GET /memory/sessions": { query: ["limit", "offset", "archived", "kind", "ids"] },
  "POST /sessions": { body: [] },
  "GET /sessions/:id": { query: ["open"] },
  "GET /sessions/:id/live-state": { query: ["after"] },
  "GET /sessions/:id/transcript": { query: ["since", "limit", "work", "written"] },
  "GET /sessions/:id/turns/:n/work": { query: ["from"] },
  "GET /sessions/:id/turns/:n/calls/:call/result": {},
  "GET /sessions/:id/turns/:n/calls/:call/change": {},
  "GET /sessions/:id/turns/:n/visuals/:vid": {},
  "GET /sessions/:id/visuals/:vid": {},
  "GET /sessions/:id/subagents": { query: ["heads", "since"] },
  "GET /sessions/:id/subagents/:sid": { query: ["card"] },
  "GET /sessions/:id/subagents/:sid/calls/:call/change": {},
  "GET /sessions/:id/asks": {},
  "GET /runs/:id": {},
  "GET /runs/:id/events": { query: ["since", "limit", "graphs", "calls"] },
  "GET /runs/images/:ref": {},
  "POST /sessions/:id/turns": { body: ["content", "stream", "sendId", "sendAsIs", "runEvents", "allow", "card"] },
  "POST /sessions/:id/stop": { body: [] },
  "POST /sessions/:id/asks/:ask/answer": { body: ["choice", "words", "outcome", "answers", "reason", "stream", "allow"] },
  "POST /runs/:id/steer": { body: ["kind", "text", "images", "interrupt"] },
  "PATCH /runs/:id/steer/:sid": { body: ["text"] },
  "DELETE /runs/:id/steer/:sid": { body: [] },
  "PUT /tabs/open": { body: ["chainId", "take", "peek"] },
});
const rows = Object.entries(GUEST_ASKS).map(([key, row]) => {
  const [method, pattern] = key.split(" ");
  return { method, at: new RegExp(`^${pattern.replace(/:[a-z]+/g, "[^/]+")}$`), words: pattern.split(":").length, ...row };
}).sort((a, b) => a.words - b.words);

/** An address of the API's own that reads as a chat's. */
const NO_CHAT = "/sessions/holders";

/** What an ask the page has no way to make says: never shown (app.js `toast`). */
export const NOT_A_VISITORS = "A visitor's page does not ask for that";
/** That refusal, as a client throws it: read as an address that is not there. */
export const notAVisitors = () => Object.assign(new Error(NOT_A_VISITORS), { status: 404, body: { error: NOT_A_VISITORS } });

/**
 * An ask as a visitor's page makes it: with the query and the fields its row takes and no other; null for one that is
 * none of a visitor's.
 * @template {{ method?: string, body?: any }} T
 * @param {string} path @param {T} [init] @returns {{ path: string, init: T | undefined } | null}
 */
export function guestAsk(path, init) {
  const [at, query = ""] = String(path).split("?");
  const method = String(init?.method || "GET").toUpperCase();
  const row = at === NO_CHAT ? null : rows.find((r) => r.method === method && r.at.test(at));
  if (!row) return null;
  const q = new URLSearchParams(query);
  for (const k of [...q.keys()]) if (!row.query?.includes(k)) q.delete(k);
  const body = init?.body && row.body ? Object.fromEntries(Object.entries(init.body).filter(([k]) => row.body?.includes(k))) : undefined;
  return { path: `${at}${q.size ? `?${q}` : ""}`, init: init && { ...init, body } };
}

/**
 * What a website sends beside its ticket for the page to open with, in the page's address: its colours (`look`,
 * lib/host-look.js) and the name of the tab it fills in the right bar (`tab`).
 */
const SENT = ["look", "tab"];
/** The page's address the door answered, with what the website sent beside its ticket. @param {string} to @param {URLSearchParams} sent */
export function withSent(to, sent) {
  const u = new URL(to, "http://x");
  for (const k of SENT) {
    const v = sent.get(k);
    if (v) u.searchParams.set(k, v);
  }
  return `${u.pathname}${u.search}${u.hash}`;
}

/** The name of the tab the website fills where this visit shows the whole of Filament; "" for none. @param {string} [search] */
export function siteTabOf(search = String(/** @type {any} */ (globalThis).location?.search || "")) {
  if (visitOf(search) !== "full") return "";
  const name = String(new URLSearchParams(search).get("tab") || "").trim();
  return /^[\p{L}\p{N}][\p{L}\p{N} .+&-]{0,23}$/u.test(name) ? name : "";
}
export const SITE_TAB = siteTabOf();
