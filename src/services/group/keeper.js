// @ts-check
// What keeps one of the person's machines up with the others (one group of machines, 12-25), by itself: it says at which
// addresses it answers (its card), enters each of the others by its key, tells what it heard and hears what they did,
// and gets its agents a device there. So a machine added on one is every other's as soon as each hears it from any that
// is on, and one removed is let in nowhere from then on. A machine that is off is asked again; nothing waits on it.
// What moves here is acted on at once: a machine that is the person's no more, or shut out here, has its devices here
// ended and what this one kept of it forgotten.
import { deviceText, helloAt } from "./entry.js";
import { markOf, once } from "./keys.js";
import { samePrint } from "../../core/x509.js";
import { sameKey } from "../machines/key-pins.js";
import { firstWay } from "../machines/remotes.js";
import { netsHere, sendWake, shared } from "./wake.js";

/** How often each machine is entered anew where nothing moved. */
export const KEEP_EVERY_MS = 5 * 60_000;
/** How often this machine's own addresses are read again: a laptop on another network says so soon. */
export const WAYS_EVERY_MS = 30_000;
/** How long one whose line from anywhere ended is looked for that often: a train's tunnel, a laptop between two networks. */
const LOST_MS = 60 * 60_000;
/** How long after a change the others are told: several made at once go as one. */
const SOON_MS = 50;
/** How long a page of what another machine shares may take, by a slow line too. */
const ASKS_MS = 30_000;
/**
 * How long before this machine hears it was removed a code typed on another still stands: a machine that was off as it
 * went, on again and paired by the person anew, hears of its removal only then.
 */
const AGAIN_MS = 10 * 60_000;
/** How long one that is about to sleep has to say so to the others: a system waits a few seconds at most. */
const ASLEEP_MS = 1500;
/** How long the first of a machine's addresses is asked alone before its others are: at home it answers in less. */
const NEAR_HEAD_MS = 250;
/** How often a machine asked to wake is looked for, and for how long before it is said that it did not. */
const WAKE_EVERY_MS = 3000;
export const WAKE_MS = 90_000;

/** @typedef {import("./index.js").Group} Group */
/** @typedef {import("./index.js").GroupMember} GroupMember */
/** @typedef {import("./statements.js").CardWay} CardWay */
/** How the last try to enter a machine went. @typedef {{ at: number, answered: boolean, words: string, url: string }} Last */

/**
 * @param {{ group: Group, devices: import("../devices.js").DeviceStore, machines: import("../machines/index.js").Machines,
 *   ways: () => CardWay[], fetchFor: (way: CardWay) => typeof fetch,
 *   log?: (level: string, msg: string) => void, now?: () => number, everyMs?: number, onMoved?: () => void,
 *   nets?: () => import("./wake.js").Net[], send?: typeof sendWake, wakeEveryMs?: number,
 *   link?: Pick<import("../link/index.js").Link, "said" | "wayTo" | "isWay" | "might" | "rest" | "line"> | null,
 *   shares?: Record<string, { said: (mark: string) => unknown, heard: (mark: string, said: unknown) => void }> }} o
 *   `ways`: where this machine answers now; `fetchFor`: a fetch pinned to a way's certificate, where it has one;
 *   `onMoved`: the page and the app hear that the list is another; `nets`, `send`: the networks this machine is on, and the packet that wakes one sent there;
 *   `link`: the lines to them from anywhere, tried where no address of theirs answers; `shares`: what the
 *   person's own machines tell one another beside, each by its name: whose git accounts one lends (`git`, app/git-lending.js),
 *   where its memories stand (`memory`, app/memory-sync.js)
 */
export function createGroupKeeper({ group, devices, machines, ways, fetchFor, log = () => {}, now = () => Date.now(), everyMs = KEEP_EVERY_MS, onMoved = () => {}, nets = netsHere, send = sendWake, wakeEveryMs = WAKE_EVERY_MS, link = null, shares = {} }) {
  /** @type {Map<string, Last>} */
  const last = new Map();
  /** Since when each that said it goes to sleep does: till it is heard again. @type {Map<string, number>} */
  const asleep = new Map();
  /** Those asked to wake, since when: `failed` once none was heard in time. @type {Map<string, { at: number, failed?: true }>} */
  const waking = new Map();
  /** Those whose line ended by itself, since when: asked again at every look, till they answer or for LOST_MS. @type {Map<string, number>} */
  const lost = new Map();
  let stopped = false;
  /** @type {Promise<void> | null} */
  let running = null;
  let again = false;
  /** Whether what waits for a round is for the person's own machines alone. */
  let dueOwn = true;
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
  /** Where a machine is tried: each address it says, then the line to it, where one could stand. @param {GroupMember} m @returns {CardWay[]} */
  const waysTo = (m) => {
    const line = link?.might(m.mark) ? link.wayTo(m.mark) : null;
    return [...(m.card?.ways ?? []), ...(m.card && line ? [line] : [])];
  };
  /** What is kept of a machine that let this one's agents in: never the line first where it has an address. @param {GroupMember} m @param {CardWay} way */
  const placeOf = (m, way) => {
    const all = waysTo(m);
    const first = link?.isWay(way.url) ? (all[0] ?? way) : way;
    return { url: first.url, ...(first.fingerprint ? { fingerprint: first.fingerprint } : {}), routes: all.filter((w) => w.url !== first.url), machine: { id: String(m.card?.id), name: m.card?.name }, member: m.mark };
  };

  /**
   * A machine entered where it answers first. Its addresses are asked side by side, and the line to it once they had
   * a moment: away from home none of them answers, and one after another they would take longer than any caller waits.
   * Only who it is is asked of several; what is told goes to the one that proved it.
   * @param {GroupMember} m @param {import("./entry.js").As} as @param {Record<string, unknown>} body @param {string} [first]  the address tried before the others
   * @param {number} [timeoutMs]  how long its answer may take
   */
  const enter = async (m, as, body, first = "", timeoutMs = undefined) => {
    /** @type {import("./entry.js").EntryError | null} */
    let failed = null;
    // A machine that answered, and said no, says it at every address.
    const other = (/** @type {any} */ e) => e?.at !== "no";
    const hello = (/** @type {CardWay} */ way, /** @type {AbortSignal} */ signal) => helloAt(way.url, m.key, { group, as, fetchImpl: fetchFor(way), signal: AbortSignal.any([ends.signal, signal]), ...(timeoutMs ? { timeoutMs } : {}) });
    /** The first of some of its ways that proves it is there. @param {CardWay[]} some @param {AbortSignal} signal */
    const reached = async (some, signal) => {
      const got = await firstWay(some, (way, stop) => hello(way, AbortSignal.any([signal, stop])), { headMs: NEAR_HEAD_MS, other });
      if ("failed" in got) throw got.failed.at(-1);
      return got;
    };
    for (let ways = waysTo(m).sort((a, b) => Number(b.url === first) - Number(a.url === first)); ways.length; ) {
      const line = (/** @type {CardWay} */ w) => !!link?.isWay(w.url);
      const sides = [ways.filter((w) => line(w) === line(ways[0])), ways.filter((w) => line(w) !== line(ways[0]))].filter((some) => some.length);
      const got = await firstWay(sides, reached, { other });
      if ("failed" in got) throw got.failed.at(-1);
      const { way, value: go } = got.value;
      try {
        return { way, answer: await go(body, ends.signal) };
      } catch (/** @type {any} */ e) {
        failed = e;
        if (!other(e)) break;
        ways = ways.filter((w) => w !== way);
      }
    }
    throw failed ?? Object.assign(new Error(m.card ? `${m.card.name} gives this machine no address to reach it at` : "it has not said yet where it answers"), { at: "way", noWay: true });
  };

  /** A machine of the person's heard now: it is awake, and says where it is. @param {string} mark @param {any} said */
  const heard = (mark, said) => {
    if (said && "nets" in said) group.hearNets(mark, said.nets);
    if (said && group.member(mark)?.role === "own") for (const [name, share] of Object.entries(shares)) if (name in said) share1(name, () => share.heard(mark, said[name]));
    const moved = !!said && "link" in said && group.hearLink(mark, said.link);
    const was = moved || asleep.has(mark) || waking.has(mark);
    waking.delete(mark);
    if (said?.asleep === true) asleep.set(mark, now());
    else asleep.delete(mark);
    if (was || said?.asleep === true) onMoved();
    // One that enters here, while it did not answer as it was last asked, is on again: asked at once, as what waits on it does.
    if (said?.asleep !== true && last.has(mark) && last.get(mark)?.answered !== true) soon();
  };
  /** One share asked or told: what it fails for keeps the machines from hearing nothing else of each other. @template T @param {string} name @param {() => T} act @returns {T | undefined} */
  const share1 = (name, act) => {
    try {
      return act();
    } catch (/** @type {any} */ e) {
      log("warn", `group: ${name}: ${e?.message || e}`);
    }
  };
  /** What each share says to one of the person's own, by its name. @param {string} mark */
  const sharesSay = (mark) => Object.fromEntries(Object.entries(shares).map(([name, share]) => [name, share1(name, () => share.said(mark))]).filter(([, said]) => said !== undefined));
  /** What this machine says of itself to one of the person's own, never to a server they rent. @param {GroupMember} m */
  const mine = (m) => (m.role === "own" ? { nets: nets(), ...(link ? { link: link.said() } : {}), ...sharesSay(m.mark) } : {});
  /** The person's own machines that answered last and share a network with one: each may wake it from there. @param {GroupMember} m */
  const near = (m) => group.members().filter((x) => x.mark !== m.mark && x.role === "own" && !x.blocked && !asleep.has(x.mark) && last.get(x.mark)?.answered && shared(group.netsOf(x.mark), group.netsOf(m.mark)).length);
  /** Whether one that does not answer may be woken from here or from another of them. @param {GroupMember} m */
  const wakes = (m) => m.role === "own" && !m.blocked && last.get(m.mark)?.answered !== true && (shared(nets(), group.netsOf(m.mark)).length > 0 || near(m).length > 0);

  /** One machine told and heard; its agents' device got where there is none, or another than the one it knows. @param {GroupMember} m */
  const sync = async (m) => {
    const row = kept(m);
    // Removed or shut out here while it was asked, or its id found to be another's: what was kept of it is gone, and its
    // answer puts nothing back.
    const gone = () => !letIn.has(m.mark) || letIn.get(m.mark)?.card?.id !== m.card?.id;
    try {
      const deviceOnce = once();
      let { way, answer } = await enter(m, "machine", { ...group.news(m.mark), ...mine(m), ...(row ? { device: row.device.id, deviceOnce, deviceProof: machines.proofOf(row, deviceText(deviceOnce, m.mark, markOf(group.key()))) } : {}) });
      if (gone()) return;
      let words = "";
      if (row && answer.agents === "known" && machines.provedBy(row, deviceText(deviceOnce, markOf(group.key()), m.mark), answer.proof)) {
        // It handed out the token kept here, so the two are one machine: it is reached where its card says now.
        const place = placeOf(m, way);
        if (row.member !== m.mark || row.url !== place.url || JSON.stringify(row.routes ?? []) !== JSON.stringify(place.routes)) machines.keep({ ...place, device: row.device });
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
      lost.delete(m.mark);
      if (!link?.isWay(way.url)) link?.rest(m.mark);
      heard(m.mark, answer);
      group.hear(answer.news ?? {}, { by: m.mark });
    } catch (/** @type {any} */ e) {
      if (!gone()) last.set(m.mark, { at: now(), answered: e?.at === "no", words: String(e?.message || e), url: "" });
      // It heard this machine was removed: so does this one, by the same signed word.
      if (e?.body?.removed) group.hear({ statements: e.body.statements });
    }
  };

  const round = async (own = false) => {
    // A server's end passed since is no change of the list's own.
    reckon();
    card();
    const told = [...owed.values()];
    owed.clear();
    const all = group.members().filter((m) => !m.blocked && waysTo(m).length && (!own || m.role === "own"));
    await Promise.all([
      ...all.map(sync),
      // One removed hears it of the machine it was removed on, while it still takes that one's word.
      ...told.map((m) => enter(m, "machine", group.newsOfRemoval(m.mark)).catch(() => {})),
    ]);
  };
  /** @param {{ own?: boolean }} [o]  `own`: the person's own machines alone */
  const run = ({ own = false } = {}) => {
    if (stopped) return Promise.resolve();
    if (running) {
      again = true;
      dueOwn &&= own;
      return running;
    }
    running = round(own)
      .catch((e) => log("warn", `group: your other machines could not be asked: ${e?.message || e}`))
      .finally(() => {
        running = null;
        if (again && !stopped) {
          again = false;
          soon({ own: dueOwn });
        }
      });
    return running;
  };
  /** Every machine told and asked in a moment. @param {{ told?: GroupMember[], own?: boolean }} [o]  `told`: those removed just now, who hear it too; `own`: the person's own machines alone, a server they rent is not to see that something is shared */
  const soon = ({ told = [], own = false } = {}) => {
    for (const m of told) if (waysTo(m).length) owed.set(m.mark, m);
    dueOwn &&= own;
    if (stopped || due) return;
    due = setTimeout(() => {
      due = null;
      const only = dueOwn;
      dueOwn = true;
      void run({ own: only });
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
    for (const kept of [last, asleep, waking, lost]) kept.delete(m.mark);
    log("info", `group: ${m.card?.name || "a machine"} is let in here no more${n ? `; ${n} ${n === 1 ? "device" : "devices"} of it ended` : ""}`);
  };
  /** What a machine has here by its key, and by the ids it went by. → how many devices ended. @param {string} mark @param {string[]} ids @param {{ spare?: string, out?: unknown }} [c] */
  const end = (mark, ids, { spare, out } = {}) => {
    for (const row of agentsRows()) if (row.member ? row.member === mark : ids.includes(row.machine.id)) forget(row);
    return devices.revokeMember(mark, ids, { spare, ...(out ? { codeSince: now() - AGAIN_MS } : {}) });
  };
  /** What a machine that is none of the person's own was let in for by its key. @param {string} mark */
  const unlet = (mark) => {
    const n = devices.revokeMember(mark);
    if (n) log("info", `group: ${n} ${n === 1 ? "device" : "devices"} of a machine that is not one of yours now ended here`);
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
    // What its key let in stands for one of the person's own alone: not for a server they rent again, as the one that
    // said it was theirs is gone, nor past a stop between the two files. With the list lost, who is whose is not known.
    if (!group.unread()) for (const mark of devices.membersIn()) if (letIn.get(mark)?.role !== "own") unlet(mark);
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
  let lookedAt = now();
  const saying = () => JSON.stringify([card().ways, link?.said() ?? null]);
  /** Its addresses read again, and the others told where they moved, or that it is awake: a look this late slept through those before it. */
  const look = () => {
    if (!timers.length) return;
    for (const [mark, since] of lost) if (now() - since > LOST_MS) lost.delete(mark);
    if (lost.size || now() - lookedAt > 3 * WAYS_EVERY_MS) soon();
    lookedAt = now();
    const is = saying();
    if (is === said) return;
    said = is;
    soon();
  };
  return {
    /** Begun as Filament listens: its addresses are known then. */
    start() {
      if (timers.length || stopped) return;
      soon();
      said = saying();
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
    /** Its line from anywhere ended: it is looked for again. @param {string} mark */
    lost(mark) {
      lost.set(mark, now());
      soon();
    },
    run,
    soon,
    /** How a machine stands: when it was last asked, whether it answered, and why not. @param {string} mark */
    standing: (mark) => {
      const l = last.get(mark);
      const m = group.member(mark);
      const w = waking.get(mark);
      return {
        ...(l ? { last: { at: l.at, answered: l.answered, words: l.words } } : {}),
        ...(asleep.has(mark) ? { asleep: asleep.get(mark) } : {}),
        ...(link?.line(mark) ? { line: link.line(mark) } : {}),
        // Its port here, where a line to it could stand: the app's windows open it there too (desktop/lib/line-ways.js).
        ...(m && link?.might(mark) && link.wayTo(mark) ? { near: link.wayTo(mark) } : {}),
        ...(m && wakes(m) ? { wakes: true } : {}),
        ...(w ? { waking: w } : {}),
      };
    },
    heard,
    /** What this machine says of itself to one that entered it. @param {string} mark */
    self: (mark) => {
      const m = group.member(mark);
      return m ? mine(m) : {};
    },
    /** This machine goes to sleep: each of the others that is on hears it, as far as the system waits. */
    async sleeps() {
      const all = group.members().filter((m) => !m.blocked && waysTo(m).length && last.get(m.mark)?.answered);
      const told = Promise.all(all.map((m) => enter(m, "machine", { ...mine(m), asleep: true }, last.get(m.mark)?.url).catch(() => {})));
      await Promise.race([told, new Promise((r) => void setTimeout(r, ASLEEP_MS).unref?.())]);
    },
    /**
     * One of the person's own asked to wake: from here where this machine is on its network, and by each of the others
     * that is. It is looked for till it answers, or WAKE_MS. Throws in words. @param {string} mark
     */
    async wake(mark) {
      const m = group.member(mark);
      if (!m) throw new Error("none of your machines is that one");
      const name = m.card?.name || "that machine";
      if (!wakes(m)) throw new Error(last.get(mark)?.answered ? `${name} answers: it is awake` : `none of your machines that is on now is on ${name}'s network`);
      const sent = await Promise.all([send(group.netsOf(mark), { here: nets() }), ...near(m).map((x) => enter(x, "machine", { wake: mark }, last.get(x.mark)?.url).then(({ answer }) => answer.woke === true, () => false))]);
      if (!sent.some(Boolean)) throw new Error(`nothing could be sent on ${name}'s network`);
      if (waking.get(mark) && !waking.get(mark)?.failed) return;
      const since = { at: now() };
      waking.set(mark, since);
      onMoved();
      void (async () => {
        while (!stopped && waking.get(mark) === since) {
          await new Promise((r) => void setTimeout(r, wakeEveryMs).unref?.());
          const is = group.member(mark);
          if (!is || waking.get(mark) !== since) return void waking.delete(mark);
          if (now() - since.at >= WAKE_MS) {
            waking.set(mark, { ...since, failed: true });
            return onMoved();
          }
          await sync(is);
        }
      })();
    },
    /** Whether one answered as it was last asked, and sleeps not since. @param {string} mark */
    awake: (mark) => last.get(mark)?.answered === true && !asleep.has(mark),
    /**
     * A git login one of the person's own machines lends, asked of it now, at the address it answered at last first.
     * @param {string} mark @param {{ host: string, path: string, account: string }} ask @returns {Promise<any>}  the login, or `why` not
     */
    async gitLogin(mark, ask) {
      const m = group.member(mark);
      if (m?.role !== "own" || m.blocked) throw new Error("it is none of your machines now");
      return (await enter(m, "machine", { gitLogin: ask }, last.get(mark)?.url)).answer.git;
    },
    /**
     * One of the person's own machines asked for what it shares, by its name (`shares`), at the address it answered at last first.
     * @param {string} mark @param {string} what @param {Record<string, unknown>} q @returns {Promise<any>}
     */
    async asks(mark, what, q) {
      const m = group.member(mark);
      if (m?.role !== "own" || m.blocked) throw new Error("it is none of your machines now");
      return (await enter(m, "machine", { asks: what, q }, last.get(mark)?.url, ASKS_MS)).answer.says;
    },
    /** The packet sent from here for another of them. @param {string} by @param {unknown} mark @returns {Promise<boolean>} */
    wakeFor: async (by, mark) => {
      const m = typeof mark === "string" ? group.member(mark) : null;
      return group.member(by)?.role === "own" && m?.role === "own" ? send(group.netsOf(m.mark), { here: nets() }) : false;
    },
    /**
     * A window's one-use code at a machine, got by the person's key here, and where it answered: what the app claims.
     * Throws in words. @param {string} mark
     */
    async open(mark) {
      const m = group.member(mark);
      if (!m?.card) throw new Error("that machine has not said yet who it is");
      const { way, answer } = await enter(m, "window", group.news(mark), last.get(mark)?.url);
      if (typeof answer.code !== "string") throw new Error(`${m.card.name} gave no code`);
      return { url: way.url, fingerprint: way.fingerprint ?? "", ways: m.card.ways, code: answer.code, id: m.card.id, name: m.card.name };
    },
    /**
     * A phone paired here let in at a machine of the person's own by the same key: its one-use code there, and where it
     * answers by its own card. Throws in words. @param {string} mark @param {string} phone  its id (devices.js `phoneId`)
     */
    async openPhone(mark, phone) {
      const m = group.member(mark);
      if (m?.role !== "own" || m.blocked || !m.card) throw new Error("that is none of your machines");
      const { answer } = await enter(m, "window", { ...group.news(mark), phone }, last.get(mark)?.url);
      // One that does not say it back made a window's code: the phone would not end there with this pairing.
      if (answer.phone !== phone || typeof answer.code !== "string") throw new Error(`${m.card.name} runs an older Filament: update it there, or pair it with a code of its own`);
      return { ways: m.card.ways, code: answer.code, id: m.card.id, name: m.card.name };
    },
    /**
     * This machine leaves: each of the others that is on hears it, and it goes on with new keys. One that hears it tells
     * the rest. → the names of the person's own where none did: they let this one in till it is removed on one of them.
     * @returns {Promise<string[]>}
     */
    async leave() {
      const bye = group.bye();
      const all = group.members();
      // One that says no knows this machine no more already.
      const heard = await Promise.all(all.map((m) => enter(m, "machine", { statements: [...group.news(m.mark).statements, bye], cards: [] }, last.get(m.mark)?.url).then(() => true, (e) => e?.at === "no")));
      group.leave();
      const own = all.filter((m) => m.role === "own");
      return own.some((m) => heard[all.indexOf(m)]) ? [] : own.map((m) => m.card?.name || "one of your machines");
    },
  };
}

/** @typedef {ReturnType<typeof createGroupKeeper>} GroupKeeper */
