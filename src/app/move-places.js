// @ts-check
// Where a chat can go on from this machine, by the access this Filament keeps itself: the machines `filament connect`
// paired it with, and those its agents work on, where they have Full control. One is asked by itself (`place`), so a
// machine asleep holds no other's row: what stands in the way, or what it has to work with; and a ticket for one
// transfer is opened there by that access. The desktop app opens one by its window's own sign-in
// (desktop/lib/chat-moves.js), for the machines the window alone keeps.
import { MOVE_WIRE } from "../core/move-wire.js";
import { NO_FACTS, factsOf, moveRefusal } from "../services/machines/facts.js";

/** How long one machine has to answer a read of the list. */
const ANSWER_MS = 5000;

/**
 * @typedef {{ id: string, name: string, answers: boolean, words: string | null } & import("../services/machines/facts.js").Facts} MovePlace
 *   `answers`: something of its answered; `words`: why a chat cannot go on on it, null where it can
 */

/** What a machine this Filament keeps no way into is refused with. */
const unpaired = () => Object.assign(new Error("this Filament is paired with no such machine: pair them in Settings › Machines"), { status: 404, extra: { code: "UNPAIRED" } });

/** @param {{ machines: import("../services/machines/index.js").Machines, own: () => { id: string, name: string } }} o  `own`: this machine */
export function createMovePlaces({ machines, own }) {
  /** The devices kept for each machine, the person's before the agents'. */
  const kept = () => {
    /** @type {Map<string, import("../services/machines/index.js").Machine[]>} */
    const by = new Map();
    for (const m of machines.list().sort((a, b) => Number(a.device.scope === "agent") - Number(b.device.scope === "agent"))) by.set(m.machine.id, [...(by.get(m.machine.id) ?? []), m]);
    return by;
  };
  /**
   * The machine reached by the first of its devices that has full access there; else why none has.
   * @param {import("../services/machines/index.js").Machine[]} devices @returns {Promise<{ client: any, m: import("../services/machines/index.js").Machine } | { words: string, answers: boolean }>}
   */
  const reached = async (devices) => {
    let no = { words: "", answers: false };
    for (const m of devices) {
      try {
        const client = await machines.clientOf(m, { timeoutMs: ANSWER_MS });
        const words = moveRefusal(await client.get("/remote/me", { timeoutMs: ANSWER_MS }), m.name);
        if (!words) return { client, m };
        no = { words, answers: true };
      } catch (/** @type {any} */ e) {
        if (!no.words) no = { words: String(e?.message || e), answers: false };
      }
    }
    return no;
  };
  return {
    /** Every machine kept, none asked. @returns {{ id: string, name: string }[]} */
    places: () => [...kept()].map(([id, devices]) => ({ id, name: devices[0].name })),
    /** One machine, asked now. @param {string} id @returns {Promise<MovePlace>} */
    async place(id) {
      const devices = kept().get(id);
      if (!devices) throw unpaired();
      const at = { id, name: devices[0].name };
      const r = await reached(devices);
      if ("words" in r) return { ...at, ...r, ...NO_FACTS };
      const facts = await factsOf((path) => r.client.get(path, { timeoutMs: ANSWER_MS }).catch(() => null));
      return { ...at, answers: true, words: null, ...facts };
    },
    /**
     * A ticket for one transfer, opened there; else an error in words. `role`: that machine's side of the copy.
     * @param {{ machine: string, transfer: string, role?: import("../services/move/tickets.js").Role }} o
     * @returns {Promise<{ to: { id: string, name: string }, ways: { url: string, fingerprint: string | null }[], ticket: string }>}
     */
    async ticketAt({ machine, transfer, role = "landing" }) {
      const devices = kept().get(machine);
      if (!devices) throw unpaired();
      const r = await reached(devices);
      if ("words" in r) throw Object.assign(new Error(r.words), { status: 409, extra: { code: r.answers ? "ACCESS" : "AWAY" } });
      const { ticket, wire } = await r.client.post("/moves/tickets", { transfer, role, from: own() }, { timeoutMs: ANSWER_MS });
      if (wire !== MOVE_WIRE) throw Object.assign(new Error(`${r.m.name} runs another version of Filament: update the older of the two`), { status: 409, extra: { code: "UPDATE" } });
      if (!ticket) throw Object.assign(new Error(`${r.m.name} opened no way in for the chat`), { status: 409 });
      // The way that answered now is asked first.
      const ways = [{ url: r.m.url, fingerprint: r.m.fingerprint ?? null }, ...(r.m.routes || []).map((w) => ({ url: w.url, fingerprint: w.fingerprint ?? null }))];
      return { to: { id: r.m.machine.id, name: r.m.name }, ways: ways.sort((a, b) => Number(b.url === r.client.url) - Number(a.url === r.client.url)), ticket };
    },
  };
}

/** @typedef {ReturnType<typeof createMovePlaces>} MovePlaces */
