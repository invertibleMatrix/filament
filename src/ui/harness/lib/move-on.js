// @ts-check
// Continue on another machine, the page's part that draws nothing: the calls — through the desktop app where the page
// is in one, which opens the way there by the window's own sign-in (desktop/lib/chat-moves.js), else this Filament's
// (http/admin/move.js) —, which machine fits the chat best and why, and what its sheet says goes and stays, in words.
import { sizeWords } from "./labels.js";
import { idleOf, memoryOf, modelThere, readPlaces } from "./run-on.js";

/** @typedef {import("./run-on.js").Place} Place */

/** @param {number} n @param {string} one @param {string} [many] */
const count = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/**
 * The calls of a move: each answers the server's JSON, or throws its words with the answer (`body`).
 * @param {{ api: (path: string, init?: any) => Promise<any>, bridge?: (p: any) => Promise<any> }} o  `bridge`: the app's
 *   (harness-preload.cjs `filamentMachines.move`); null from it, this page is none it hears, and the server is asked
 */
export function moveCalls({ api, bridge }) {
  /** @param {any} p @param {string} path @param {any} [init] */
  const by = async (p, path, init) => {
    const a = await bridge?.(p);
    if (!a) return api(path, init);
    if (a.ok) return a.json;
    throw Object.assign(new Error(String(a.words || "this could not be asked")), { status: a.status, body: a.json });
  };
  const post = (/** @type {any} */ body) => ({ method: "POST", body });
  const at = (/** @type {string} */ transfer) => `/moves/${encodeURIComponent(transfer)}`;
  return {
    /** The machines, none asked. @returns {Promise<{ id: string, name: string }[]>} */
    places: async () => readPlaces(await by({ op: "places" }, "/moves/places"))?.machines ?? [],
    /** One of them, asked now. @param {string} id @returns {Promise<Place | null>} */
    place: async (id) => readPlaces({ machines: [await by({ op: "place", machine: id }, `/moves/places/${encodeURIComponent(id)}`)] })?.machines[0] ?? null,
    /** The sheet read, or read anew. @param {{ machine: string, chat: string, transfer: string, folder: string, take: string[], leave: string[] }} o */
    look: ({ machine, ...o }) => by({ op: "look", machine, ...o }, "/moves", post({ ...o, to: { id: machine } })),
    /** @param {string} transfer */
    get: (transfer) => api(at(transfer)),
    /** The yes to the sheet that has that print. @param {string} transfer @param {{ print: string, summary: boolean }} o */
    go: (transfer, o) => api(`${at(transfer)}/go`, post(o)),
    /** @param {{ machine: string, transfer: string }} o */
    again: (o) => by({ op: "again", ...o }, `${at(o.transfer)}/again`, post({})),
    /**
     * Taken back, whether that machine can be reached or not; one that would not hear of it (`left`), asked by a new way
     * in. @param {{ machine: string, transfer: string, left?: boolean }} o
     */
    cancel: ({ left = false, ...o }) => (left ? by({ op: "cancel", ...o }, `${at(o.transfer)}/cancel`, post({})) : api(`${at(o.transfer)}/cancel`, post({}))),
  };
}
/** @typedef {ReturnType<typeof moveCalls>} MoveCalls */

/** Whether a chat can go on on a machine: it answers, and nothing stands in the way. @param {Place} p */
export const open = (p) => p.answers && !p.words;

/** How well a machine suits the chat: how idle it is before all, then its memory free; one its model does not answer on, after the rest. @param {Place} p @param {string} model */
const fitOf = (p, model) => 3 * (idleOf(p) ?? 0.5) + (memoryOf(p) ?? 0.5) - (modelThere(p, model) === false ? 4 : 0);

/** The machine that suits the chat best, of those it can go on on; the first of the list where two are alike. @param {readonly Place[]} places @param {string} model */
export const bestOf = (places, model) => places.filter(open).reduce((/** @type {Place | null} */ best, p) => (!best || fitOf(p, model) > fitOf(best, model) ? p : best), null);

/** What a machine has to work with, or what stands in the way, in words. @param {Place} p @param {string} model */
export function placeWords(p, model) {
  if (!open(p)) return p.words || "It does not answer";
  const [idle, memory, there] = [idleOf(p), memoryOf(p), modelThere(p, model)];
  return [
    idle == null ? "" : `${Math.round(idle * 100)}% idle`,
    memory == null ? "" : `${sizeWords(/** @type {number} */ (p.memFree))} of memory free`,
    there === null ? "" : there ? `${model} answers there` : `${model} does not answer there`,
  ].filter(Boolean).join(" · ") || "It answers";
}

/** The system a machine runs, and the room on the drive the project goes to. @param {any} there */
export const roomWords = (there) => [there.system, `${sizeWords(there.free)} free on that drive`].filter(Boolean).join(" · ");

/**
 * What a sheet says goes and what stays, each a line and what is said under it. `folders`: what is made again there
 * rather than sent, each to be ticked to go all the same. Pure.
 * @param {any} move  as GET /moves/:transfer says it, its sheet read
 * @returns {{ goes: { head: string, sub: string }[], stays: { head: string, sub: string }[], folders: { path: string, name: string, sub: string }[], foldersMore: number }}
 */
export function sheetWords(move) {
  const s = move.sheet;
  const to = move.to.name;
  const { turns, compactions, memories, memoriesStay } = s.counts;
  const threads = s.chats.length - 1;
  const models = Object.keys(s.there.models || {});
  const [folders, yeses] = [s.standing.filter((/** @type {string} */ k) => k === "loop.addedFolders"), s.standing.filter((/** @type {string} */ k) => k !== "loop.addedFolders")];
  return {
    goes: [
      { head: "The conversation", sub: [count(turns, "turn"), compactions ? count(compactions, "compaction") : "", threads ? `${count(threads, "child thread")} with it` : ""].filter(Boolean).join(" · ") },
      { head: "A copy of the project", sub: [`${count(s.files.files, "file")}, ${sizeWords(s.files.bytes)}, uncommitted work with them`, s.beside.length ? `with ${s.beside.length > 2 ? `${s.beside.length} more folders its chats work in` : s.beside.join(" and ")} beside it` : ""].filter(Boolean).join(" · ") },
      { head: "Its goal, task graph and memories", sub: memories ? `${count(memories, "memory", "memories")} about ${threads ? "these chats" : "this chat"}` : "Exactly as they are" },
      ...(models.length ? [{ head: models.length === 1 ? "Its model" : "Their models", sub: `${models.join(", ")}, as ${to} runs ${models.length === 1 ? "it" : "them"}` }] : []),
    ],
    stays: [
      { head: "The project here", sub: "Nothing of it is moved or deleted" },
      { head: "Your sign-ins and keys", sub: s.servers.length ? `Sign in again there for ${s.servers.join(", ")}` : `${to} uses its own` },
      ...(yeses.length ? [{ head: `What you always allow in ${threads ? "these chats" : "this chat"}`, sub: `${to} asks you again` }] : []),
      ...(folders.length ? [{ head: `More folders you let ${threads ? "these chats" : "this chat"} read`, sub: "They are this machine's" }] : []),
      ...(memoriesStay ? [{ head: "Your other memories", sub: `${count(memoriesStay, "memory", "memories")} not about ${threads ? "these chats" : "this chat"}` }] : []),
      ...(s.worktrees.length ? [{ head: count(s.worktrees.length, "worktree"), sub: "None of these chats works in them" }] : []),
    ],
    folders: s.files.stays.map((/** @type {any} */ f) => ({ path: f.path, name: f.path.slice(f.path.indexOf("/") + 1), sub: [f.bytes == null ? "" : sizeWords(f.bytes), f.why].filter(Boolean).join(" · ") })),
    foldersMore: s.files.staysMore,
  };
}

/** How far the read of what goes is. @param {any} move */
export const readingWords = (move) => {
  const p = move?.progress;
  return p?.files ? `Reading what would go: ${count(p.files, "file")}, ${sizeWords(p.bytes)}…` : "Reading what would go…";
};

/** What the chat starts from there, where there is more to say than that it goes on. @param {any} move */
export const startWords = (move) => {
  const l = move.sheet.leaving;
  if (l?.summary) return `${l.summary.by} writes a summary here first, so its new session on ${move.to.name} reads less`;
  return l?.form ? `Its agent starts a new session on ${move.to.name}, from this chat's own record` : "";
};
