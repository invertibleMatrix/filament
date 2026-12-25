// @ts-check
// What keeps one of the person's machines up with the others (one group of machines, 12-25), by itself: it says at which
// addresses it answers (its card), enters each of the others by its key, tells what it heard and hears what they did,
// and gets its agents a device there. So a machine added on one is every other's as soon as each hears it from any that
// is on, and one removed is let in nowhere from then on. A machine that is off is asked again; nothing waits on it.
// What moves here is acted on at once: a machine that is the person's no more, or shut out here, has its devices here
// ended and what this one kept of it forgotten.
import { deviceText, enterAt } from "./entry.js";
import { markOf, once } from "./keys.js";
import { samePrint } from "../../core/x509.js";
import { sameKey } from "../machines/key-pins.js";

/** How often each machine is entered anew where nothing moved. */
export const KEEP_EVERY_MS = 5 * 60_000;
/** How often this machine's own addresses are read again: a laptop on another network says so soon. */
export const WAYS_EVERY_MS = 30_000;
/** How long after a change the others are told: several made at once go as one. */
const SOON_MS = 50;
/**
 * How long before this machine hears it was removed a code typed on another still stands: a machine that was off as it
 * went, on again and paired by the person anew, hears of its removal only then.
 */
const AGAIN_MS = 10 * 60_000;

/** @typedef {import("./index.js").Group} Group */
/** @typedef {import("./index.js").GroupMember} GroupMember */
/** @typedef {import("./statements.js").CardWay} CardWay */
/** How the last try to enter a machine went. @typedef {{ at: number, answered: boolean, words: string, url: string }} Last */

/**
 * @param {{ group: Group, devices: import("../devices.js").DeviceStore, machines: import("../machines/index.js").Machines,
 *   ways: () => CardWay[], fetchFor: (way: CardWay) => typeof fetch,
 *   log?: (level: string, msg: string) => void, now?: () => number, everyMs?: number, onMoved?: () => void }} o
 *   `ways`: where this machine answers now; `fetchFor`: a fetch pinned to a way's certificate, where it has one;
 *   `onMoved`: the page and the app hear that the list is another
 */
export function createGroupKeeper({ group, devices, machines, ways, fetchFor, log = () => {}, now = () => Date.now(), everyMs = KEEP_EVERY_MS, onMoved = () => {} }) {
  /** @type {Map<string, Last>} */
  const last = new Map();
  let stopped = false;
  /** @type {Promise<void> | null} */
  let running = null;
  let again = false;
  /** Machines removed here that are still to hear it. @type {Map<string, GroupMember>} */
  const owed = new Map();
  /** @type {ReturnType<typeof setTimeout> | null} */
  let due = null;
  const ends = new AbortController();

  /** This machine's card with its addresses as they are now. */
  const card = () => group.card(ways());
  /** The devices this machine's agents have at others. */
  const agentsRows = () => machines.list().filter((x) => x.device.scope === "agent");
  /**
   * The device this machine's agents have at a machine, as kept here: the one its key was given (`member`); else one kept
   * by the id it says, which may be another machine's: any may say any id. @param {GroupMember} m
   */
  const kept = (m) => agentsRows().find((x) => x.member === m.mark) ?? agentsRows().find((x) => !x.member && x.machine.id === m.card?.id) ?? null;
  /** @typedef {NonNullable<ReturnType<typeof kept>>} Row */
  /** Whether a machine that proved its key at an address is the one a device is kept for there: the same certificate, or one renewed with its key, or the same name an authority signed for. @param {Row} row @param {CardWay} way */
  const sameWay = (row, way) =>
    [row, ...(row.routes ?? [])].some((w) => (way.fingerprint ? !!w.fingerprint && (samePrint(w.fingerprint, way.fingerprint) || sameKey(w.fingerprint, way.fingerprint)) : !w.fingerprint && w.url === way.url));
  /**
   * Whether a device kept by a machine's id is another machine's, so stays: it is that one's no more only where that
   * machine itself says it knows the device no more. One that does not answer has said nothing. @param {Row} row
   */
  const isOthers = (row) => machines.clientOf(row, { timeoutMs: 4000 }).then(() => true, (e) => e?.known !== false);
  /** What is kept of a machine that let this one's agents in. @param {GroupMember} m @param {CardWay} way */
  const placeOf = (m, way) => ({ url: way.url, ...(way.fingerprint ? { fingerprint: way.fingerprint } : {}), routes: m.card?.ways.filter((w) => w.url !== way.url) ?? [], machine: { id: String(m.card?.id), name: m.card?.name }, member: m.mark });

  /**
   * A machine entered at the first of its addresses it answers at.
   * @param {GroupMember} m @param {import("./entry.js").As} as @param {Record<string, unknown>} body
   */
  const enter = async (m, as, body) => {
    /** @type {import("./entry.js").EntryError | null} */
    let failed = null;
    for (const way of m.card?.ways ?? []) {
      try {
        return { way, answer: await enterAt(way.url, m.key, { group, as, body, fetchImpl: fetchFor(way), signal: ends.signal }) };
      } catch (/** @type {any} */ e) {
        failed = e;
        // A machine that answered, and said no, says it at every address.
        if (e?.at === "no") break;
      }
    }
    throw failed ?? Object.assign(new Error(m.card ? `${m.card.name} gives this machine no address to reach it at` : "it has not said yet where it answers"), { at: "way", noWay: true });
  };

  /** One machine told and heard; its agents' device got where there is none, or another than the one it knows. @param {GroupMember} m */
  const sync = async (m) => {
    const row = kept(m);
    // Removed or shut out here while it was asked, or its id found to be another's: what was kept of it is gone, and its
    // answer puts nothing back.
    const gone = () => !letIn.has(m.mark) || letIn.get(m.mark)?.card?.id !== m.card?.id;
    try {
      const deviceOnce = once();
      let { way, answer } = await enter(m, "machine", { ...group.news(m.mark), ...(row ? { device: row.device.id, deviceOnce } : {}) });
      if (gone()) return;
      let words = "";
      if (row && answer.agents === "known" && machines.provedBy(row, deviceText(deviceOnce, markOf(group.key()), m.mark), answer.proof)) {
        // It handed out the token kept here, so the two are one machine: it is reached where its card says now.
        const place = placeOf(m, way);
        if (row.member !== m.mark || row.url !== way.url || JSON.stringify(row.routes ?? []) !== JSON.stringify(place.routes)) machines.keep({ ...place, device: row.device });
      } else if (answer.agents === "ask" || answer.agents === "known") {
        // One is kept for each id: another's by the same is not to be put in its place.
        const other = agentsRows().find((x) => x.member !== m.mark && x.machine.id === m.card?.id);
        if (other && !sameWay(other, way) && (await isOthers(other)))
          words = `it goes by the id of ${other.name}, which this machine is paired with: its agents are let in once one of the two is removed`;
        else {
          ({ way, answer } = await enter(m, "machine", { ...group.news(m.mark), agents: true }));
          if (gone()) return;
          const { device, token } = answer.agents ?? {};
          if (typeof token === "string" && token && typeof device?.id === "string") {
            machines.keep({ ...placeOf(m, way), device: { id: device.id, name: String(device.name ?? ""), scope: "agent" }, token });
            log("info", `group: ${m.card?.name} let this machine's agents in`);
          }
        }
      }
      if (words && last.get(m.mark)?.words !== words) log("warn", `group: ${m.card?.name}: ${words}`);
      last.set(m.mark, { at: now(), answered: true, words, url: way.url });
      group.hear(answer.news ?? {}, { by: m.mark });
    } catch (/** @type {any} */ e) {
      if (!gone()) last.set(m.mark, { at: now(), answered: e?.at === "no", words: String(e?.message || e), url: "" });
      // It heard this machine was removed: so does this one, by the same signed word.
      if (e?.body?.removed) group.hear({ statements: e.body.statements });
    }
  };

  const round = async () => {
    // A server's end passed since is no change of the list's own.
    reckon();
    card();
    const told = [...owed.values()];
    owed.clear();
    const all = group.members().filter((m) => !m.blocked && m.card?.ways.length);
    await Promise.all([
      ...all.map(sync),
      // One removed hears it of the machine it was removed on, while it still takes that one's word.
      ...told.map((m) => enter(m, "machine", group.newsOfRemoval(m.mark)).catch(() => {})),
    ]);
  };
  const run = () => {
    if (stopped) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    running = round()
      .catch((e) => log("warn", `group: your other machines could not be asked: ${e?.message || e}`))
      .finally(() => {
        running = null;
        if (again && !stopped) {
          again = false;
          soon();
        }
      });
    return running;
  };
  /** Every machine told and asked in a moment. @param {{ told?: GroupMember[] }} [o]  `told`: those removed just now, who hear it too */
  const soon = ({ told = [] } = {}) => {
    for (const m of told) if (m.card?.ways.length) owed.set(m.mark, m);
    if (stopped || due) return;
    due = setTimeout(() => {
      due = null;
      void run();
    }, SOON_MS);
    due.unref?.();
  };

  /**
   * A machine that is the person's no more, or shut out here: nothing of it stays open or kept, but a device the person
   * asks by now, or, where this machine is the one removed (`out`), one they let in by a code since. What was paired by
   * a code goes by the id one of the person's own says; a server they rent is taken at its key alone.
   * @param {GroupMember} m @param {{ spare?: string, out?: unknown }} [c]
   */
  const shut = (m, c) => {
    const n = end(m.mark, m.role === "own" ? [...(m.card ? [m.card.id] : []), ...group.idsRemoved(m.key)] : [], c);
    last.delete(m.mark);
    log("info", `group: ${m.card?.name || "a machine"} is let in here no more${n ? `; ${n} ${n === 1 ? "device" : "devices"} of it ended` : ""}`);
  };
  /** What a machine has here by its key, and by the ids it went by. → how many devices ended. @param {string} mark @param {string[]} ids @param {{ spare?: string, out?: unknown }} [c] */
  const end = (mark, ids, { spare, out } = {}) => {
    for (const row of agentsRows()) if (row.member ? row.member === mark : ids.includes(row.machine.id)) forget(row);
    return devices.revokeMember(mark, ids, { spare, ...(out ? { codeSince: now() - AGAIN_MS } : {}) });
  };
  /** @param {Row} row */
  const forget = (row) => void machines.forget(row, { agents: true }).catch(() => {});
  /** The machines let in here, as they were last looked at. @type {Map<string, GroupMember>} */
  let letIn = new Map();
  /**
   * Each that is let in no more, as it was; and one heard to be removed that was never let in, whose app or command line
   * may have paired by a code all the same. It goes by the id the removal says: one of theirs in other hands could so end
   * another machine's devices, as its window here could. One that left says no id: what it paired by a code before it
   * was ever heard of here stays till it is revoked. A device kept at a machine by an id that is another's now goes too:
   * a server they rent said it before that one did. @param {Partial<import("./index.js").GroupChange>} [c]
   */
  const reckon = (c) => {
    const was = letIn;
    letIn = new Map(group.members().flatMap((m) => (m.blocked ? [] : [/** @type {[string, GroupMember]} */ ([m.mark, m])])));
    for (const [mark, m] of was) if (!letIn.has(mark)) shut(m, c);
    for (const { mark, id } of c?.removed ?? []) {
      const n = end(mark, [id], c);
      if (n) log("info", `group: ${n} ${n === 1 ? "device" : "devices"} of a machine removed from yours ended here`);
    }
    for (const row of agentsRows()) if (row.member && letIn.has(row.member) && letIn.get(row.member)?.card?.id !== row.machine.id) forget(row);
  };
  reckon();
  const unhear = group.onChange((c) => {
    reckon(c);
    if (!stopped) soon();
    onMoved();
  });

  /** @type {ReturnType<typeof setInterval>[]} */
  let timers = [];
  /** This machine's addresses as last told. */
  let said = "";
  /** Its addresses read again, and the others told where they moved. */
  const look = () => {
    const is = JSON.stringify(card().ways);
    if (is === said) return;
    said = is;
    soon();
  };
  return {
    /** Begun as Filament listens: its addresses are known then. */
    start() {
      if (timers.length || stopped) return;
      soon();
      said = JSON.stringify(card().ways);
      timers = [setInterval(() => void run(), everyMs), setInterval(look, WAYS_EVERY_MS)];
      for (const t of timers) t.unref?.();
    },
    async stop() {
      stopped = true;
      unhear();
      for (const t of timers) clearInterval(t);
      if (due) clearTimeout(due);
      ends.abort();
      await running;
    },
    card,
    look,
    run,
    soon,
    /** How a machine stands: when it was last asked, whether it answered, and why not. @param {string} mark */
    standing: (mark) => {
      const l = last.get(mark);
      return l ? { last: { at: l.at, answered: l.answered, words: l.words } } : {};
    },
    /**
     * A window's one-use code at a machine, got by the person's key here, and where it answered: what the app claims.
     * Throws in words. @param {string} mark
     */
    async open(mark) {
      const m = group.member(mark);
      if (!m?.card) throw new Error("that machine has not said yet who it is");
      const { way, answer } = await enter(m, "window", group.news(mark));
      if (typeof answer.code !== "string") throw new Error(`${m.card.name} gave no code`);
      return { url: way.url, fingerprint: way.fingerprint ?? "", ways: m.card.ways, code: answer.code, id: m.card.id, name: m.card.name };
    },
    /** This machine leaves: each of the others that is on hears it, and it goes on with new keys. */
    async leave() {
      const bye = group.bye();
      const all = group.members().filter((m) => m.card?.ways.length);
      await Promise.all(all.map((m) => enter(m, "machine", { statements: [...group.news(m.mark).statements, bye], cards: [] }).catch(() => {})));
      group.leave();
    },
  };
}

/** @typedef {ReturnType<typeof createGroupKeeper>} GroupKeeper */
