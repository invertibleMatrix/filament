// @ts-check
// A chat that goes on on another machine, the app's part (Continue on another machine): the machines it can go on on,
// and the way in there. This window is a device of each machine it keeps, with a sign-in the page never holds: here, in
// Electron main, the ticket of one transfer is opened there by it (POST /moves/tickets), and handed to this computer's
// own Filament, which does all the rest (src/app/chat-handover.js). Where this window has no full access, that Filament
// tries the access it keeps itself (src/app/move-places.js), and each machine's row is the one of the two that has it.
// Plain Node (NA-D13).
import { FOR, createReach, othersOf } from "./reach.js";
import { isTransfer } from "../../src/core/move-wire.js";
import { NO_FACTS, factsOf, moveRefusal } from "../../src/services/machines/facts.js";

/** What the page may ask: the machines, one of them asked now, a move's sheet, that of a chat that comes back here, a move's next try or its end by a new ticket, and what changed there read. */
export const MOVE_OPS = Object.freeze(["places", "place", "look", "here", "again", "cancel", "bring"]);

/**
 * @typedef {import("./machines.js").Machine} Machine
 * @typedef {import("../../src/app/move-places.js").MovePlace} MovePlace
 * @typedef {{ ok: boolean, status: number, json: any, words?: string }} MoveAnswer
 *   as this computer's Filament answered; `words` where it did not, or refused
 * @typedef {(path: string, init?: { method?: string, body?: any }) => Promise<{ status: number, json: any }>} Here
 *   a call of this computer's Filament as the person's app, the press on it; one it does not answer, thrown
 */

/**
 * @param {Parameters<typeof createReach>[0] & { machines: () => Machine[], here: Here }} o  `machines`: those the window keeps
 */
export function createChatMoves({ machines, here, ...io }) {
  const reach = createReach(io);
  /** @param {string} id */
  const machineOf = (id) => machines().find((m) => !m.local && m.id === id.toLowerCase());

  /** A machine reached as this window's full device there, on a Filament that takes chats; else why not. @param {Machine} m */
  const reached = async (m) => {
    const r = await reach(m, FOR.move);
    if ("words" in r) return { words: r.words, answers: !r.away };
    const words = moveRefusal(r.me, m.name);
    return words ? { words, answers: true } : r;
  };

  /** A machine by this window's own access to it. @param {Machine} m @returns {Promise<MovePlace>} */
  const byWindow = async (m) => {
    const at = { id: m.id, name: m.name };
    const r = await reached(m);
    if ("words" in r) return { ...at, ...r, ...NO_FACTS };
    const facts = await factsOf((path) => r.send(path).then((a) => (a.status === 200 ? a.json : null), () => null));
    return { ...at, answers: true, words: null, ...facts };
  };

  /** A machine by the access this computer's Filament keeps; null where it keeps none. @param {string} id @returns {Promise<MovePlace | null>} */
  const byFilament = (id) => here(`/moves/places/${encodeURIComponent(id)}`).then((a) => (a.status === 200 ? a.json : null), () => null);

  /** The first of a machine's rows that has full access there, as soon as it says so; else the one that answers, this window's first. @param {string} id */
  const place = async (id) => {
    const m = machineOf(id);
    const asked = [...(m ? [byWindow(m)] : []), byFilament(id)];
    const row = await Promise.any(asked.map(async (p) => ((await p)?.words === null ? p : Promise.reject(null)))).catch(async () => {
      const rows = (await Promise.all(asked)).filter((r) => r !== null);
      return rows.find((r) => r.answers) ?? rows[0] ?? null;
    });
    return row && m ? { ...row, id: m.id, name: m.name } : row;
  };

  /**
   * The ticket of a transfer, opened there as this window's device: what this computer's Filament is told of it; else
   * why there is none. `role`: that machine's side of the copy. @param {string} id @param {string} transfer @param {"landing" | "source" | "line"} role
   */
  const ticketAt = async (id, transfer, role) => {
    const m = machineOf(id);
    if (!m) return null;
    const r = await reached(m);
    if ("words" in r) return r;
    try {
      const own = (await here("/remote/me")).json?.machine;
      const a = await r.send("/moves/tickets", { method: "POST", body: { transfer, role, ...(own ? { from: { id: own.id, name: own.name } } : {}) } });
      if (a.status !== 200 || typeof a.json?.ticket !== "string") return { words: String(a.json?.error || `${m.name} answered HTTP ${a.status}`), answers: true };
      const way = { url: r.origin, ...(r.route.kind === "lan" ? { fingerprint: String(/** @type {any} */ (r.route).fingerprint) } : {}) };
      return { to: { id: m.id, name: m.name }, ways: [way, ...othersOf(m, r.origin)], ticket: a.json.ticket };
    } catch (/** @type {any} */ e) {
      return { words: `${m.name} did not answer: ${e?.message || e}.`, answers: false };
    }
  };

  /** @param {{ status: number, json: any }} a @returns {MoveAnswer} */
  const answered = (a) => (a.status === 200 ? { ok: true, ...a } : { ok: false, ...a, words: String(a.json?.error || `Filament here answered HTTP ${a.status}`) });

  /** @param {any} p  the page's words: each read here, none taken as it is @returns {Promise<MoveAnswer>} */
  const run = async (p) => {
    if (p?.op === "places") {
      const a = await here("/moves/places").catch(() => null);
      const own = machines().filter((m) => !m.local).map((m) => ({ id: m.id, name: m.name }));
      const others = (a?.status === 200 ? a.json.machines : []).filter((/** @type {any} */ x) => !machineOf(x.id));
      return { ok: true, status: 200, json: { machines: [...own, ...others] } };
    }
    if (typeof p?.machine !== "string" || !p.machine) throw new Error("which machine?");
    if (p.op === "place") {
      const row = await place(p.machine);
      return row ? { ok: true, status: 200, json: row } : { ok: false, status: 404, json: null, words: "no such machine is kept here" };
    }
    if (!isTransfer(p.transfer)) throw new Error("which move?");
    if (p.op === "bring" && !isTransfer(p.bring)) throw new Error("which changes?");
    const got = p.op === "bring" ? await ticketAt(p.machine, p.bring, "source") : await ticketAt(p.machine, p.transfer, p.op === "here" || p.comes === true ? "line" : "landing");
    const way = got && "ticket" in got ? got : null;
    // With no ticket of this window's, this computer's Filament opens one by its own access, where it has any.
    const by = way ? { ways: way.ways, ticket: way.ticket } : {};
    if (p.op === "again" || p.op === "cancel") return answered(await here(`/moves/${p.transfer}/${p.op}`, { method: "POST", body: by }));
    const { chat, folder, take, leave, branch, way: into } = p;
    const a = answered(await (p.op === "bring"
      ? here(`/moves/${p.transfer}/bring`, { method: "POST", body: { bring: p.bring, ...by } })
      : p.op === "here"
        ? here("/moves/here", { method: "POST", body: { chat, transfer: p.transfer, at: way?.to ?? { id: p.machine }, ...by, folder, take, leave, branch, way: into } })
        : here("/moves", { method: "POST", body: { chat, transfer: p.transfer, ...(way ?? { to: { id: p.machine } }), folder, take, leave, branch, way: into } })));
    // Neither has access: what stands in this window's way is said, for that is the access the person gives it.
    const code = a.json?.code;
    if (got && "words" in got && (code === "UNPAIRED" || code === "AWAY" || (code === "ACCESS" && got.answers))) return { ...a, words: got.words };
    return a;
  };

  return {
    /** One of `MOVE_OPS`, as the page asks it. @param {any} p @returns {Promise<MoveAnswer>} */
    call: async (p) => {
      if (!MOVE_OPS.includes(p?.op)) return { ok: false, status: 0, json: null, words: "the app does no such thing" };
      return run(p).catch((/** @type {any} */ e) => ({ ok: false, status: 0, json: null, words: String(e?.message || e) }));
    },
  };
}
