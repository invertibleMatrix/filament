// @ts-check
// The person's machines in this window (one group of machines, 12-25): a machine added here is every other's, and one
// added on another of theirs shows here by itself. Who is whose the Filaments keep among themselves (src/services/group);
// the app asks what a machine just paired is to be, introduces the two to each other, and keeps the window's list with
// theirs: a machine that is new is paired with no code typed (POST /group/machines/:mark/open, by the person's key), one
// that is the person's no more leaves the window. A machine paired by its code before is known as one of them once it
// says so itself where it was paired, never by the id another says: that one is left as it is. Plain Node (NA-D13).
import { FOR, createReach } from "./reach.js";
import { JOIN_MS, introduce, refusal } from "../../src/services/group/introduce.js";

/** How often the window's list is looked over where nothing said it moved. */
export const FOLLOW_MS = 5 * 60_000;
/** How long Windows' own question to the person is waited on. */
const ASKED_MS = 5 * 60_000;
/** How many times a setting is written again where another write moved it meanwhile. */
const TRIES = 3;

/**
 * What a machine just paired could be, for the sheet that asks. `kind`: what runs there, "desktop" for the app; `brings`:
 * the names of the machines that become the person's here with it; `unreached`: this computer opens to no other machine
 * yet; `old`: its Filament, from before machines were one group, can only be opened from here; `member`: it is one already; `kept`: the
 * window had it before (lib/rail.js).
 * @typedef {{ ok: true, id: string, name: string, kind: string, brings: string[], unreached: boolean, windows: boolean, old?: true, member?: true, kept?: true }} Offer
 * @typedef {import("../../src/services/group/introduce.js").Answer} Answer
 * @typedef {import("../../src/services/group/introduce.js").Ask} Here  this computer's own Filament, the press on it
 * @typedef {{ url: string, fingerprint: string, code: string, id: string, name: string }} Opened
 * @typedef {import("./machines.js").Machine} Machine
 */

/** What a call that threw answers. @param {any} e @returns {Answer} */
const threw = (e) => ({ status: 0, json: { error: String(e?.message || e) } });

/**
 * @param {{ machines: () => Machine[], cookieOf: (partition: string, origin: string) => Promise<string>, keepSignIn?: import("./watch.js").KeepSignIn,
 *   pick?: typeof import("./machines.js").pickRoute, fetchOf?: (route: import("./machines.js").Route) => typeof fetch, here: Here,
 *   tie: (id: string, mark: string) => unknown, pair: (o: Opened) => Promise<{ ok: boolean, words?: string }>, drop: (id: string) => unknown,
 *   log?: (line: string) => void, platform?: string }} o
 *   `tie`: a machine of the window's kept as that one of the person's; `pair`: one paired with the code got, the window
 *   left where it is; `drop`: one gone from the window, once its sign-in here is gone too
 */
export function createMachineGroup({ machines, cookieOf, keepSignIn, pick, fetchOf, here, tie, pair, drop, log = () => {}, platform = process.platform }) {
  const reachThere = createReach({ cookieOf, keepSignIn, ...(pick ? { pick } : {}), ...(fetchOf ? { fetchOf } : {}) });
  /** @param {string} id */
  const machineOf = (id) => machines().find((m) => !m.local && m.id === String(id).toLowerCase()) ?? null;
  /** @type {Here} */
  const ask = (path, o) => here(path, o).catch(threw);
  /** @param {string} words @returns {{ ok: false, words: string }} */
  const no = (words) => ({ ok: false, words });

  /** The machine as this window's full device reaches it, and the person's machines as it and this computer know them. @param {string} id */
  async function both(id) {
    const m = machineOf(id);
    if (!m) return no("This window keeps no such machine now.");
    const r = await reachThere(m, FOR.switch);
    if ("words" in r) return no(r.words);
    const [there, mine] = await Promise.all([r.send("/group").catch(threw), ask("/group")]);
    if (mine.status !== 200) return no(`This computer's Filament did not say which machines are yours: ${refusal(mine)}`);
    return { ok: /** @type {const} */ (true), m, r, there, mine };
  }

  /** What a machine of the window's could be to the person. @param {string} id @returns {Promise<Offer | { ok: false, words: string }>} */
  async function offer(id) {
    const got = await both(id);
    if (!got.ok) return got;
    const { m, there, mine } = got;
    /** @type {Offer} */
    const said = { ok: true, id: m.id, name: m.name, kind: String(there.json?.kind || ""), brings: [], unreached: !mine.json.ways?.length, windows: platform === "win32" };
    if (there.status === 404) return { ...said, old: true };
    if (there.status !== 200) return no(`${m.name} did not say which machines are yours: ${refusal(there)}`);
    const known = new Set([mine.json.mark, ...mine.json.machines.map((/** @type {any} */ x) => x.mark)]);
    if (known.has(there.json.mark)) return { ...said, member: true };
    return { ...said, brings: (there.json.machines ?? []).filter((/** @type {any} */ x) => !known.has(x.mark)).map((/** @type {any} */ x) => String(x.name)) };
  }

  /** This computer opened to the person's other machines on its network, as Settings' switch does. Throws in words. */
  async function openHere() {
    for (let n = 1; ; n++) {
      const s = await ask("/state");
      if (s.status !== 200) throw new Error(refusal(s));
      if (s.json?.config?.server?.lan?.enabled === true) break;
      const x = await ask("/config/fields", { method: "PATCH", body: { set: { "server.lan.enabled": true }, base: s.json?.configVersion } });
      if (x.status === 200) break;
      if (x.status !== 409 || n >= TRIES) throw new Error(refusal(x));
    }
    const lan = await ask("/remote/lan?firewall=0");
    if (!lan.json?.listening) throw new Error(String(lan.json?.error || "it does not listen"));
  }
  /** Windows' firewall opened for it, which Windows asks the person here about. → why it stays shut, or "". */
  async function firewallHere() {
    const lan = await ask("/remote/lan");
    if (!lan.json?.firewall?.fix) return "";
    const f = await ask("/remote/lan/firewall", { method: "POST", body: {}, ms: ASKED_MS });
    return f.status === 200 && f.json?.firewall?.open !== false ? "" : `Windows still keeps your machines from opening this computer: ${f.status === 200 ? f.json?.firewall?.words : refusal(f)}. Settings › Remote access lets them in.`;
  }

  /**
   * A machine made one of the person's (`own`), or a server they rent (`rented`), which the others open and which opens
   * none: each introduced to the other, over this window's own sign-in there. One removed before takes new keys first.
   * `network`: this computer opened on its network too, so the others reach it. → `words` with `ok` where something of
   * it is still to do. @param {string} id @param {"own" | "rented"} as @param {{ network?: boolean }} [o]
   * @returns {Promise<{ ok: boolean, name?: string, words?: string }>}
   */
  async function join(id, as, { network = false } = {}) {
    const got = await both(id);
    if (!got.ok) return got;
    const { m, r, there, mine } = got;
    if (there.status !== 200) return no(`${m.name} did not say which machines are yours: ${refusal(there)}`);
    let words = "";
    if (network)
      try {
        await openHere();
      } catch (/** @type {any} */ e) {
        words = `This computer could not be opened to your machines: ${e?.message || e}. Settings › Remote access says more.`;
      }
    const taken = await introduce({ here: ask, there: (path, o) => r.send(path, o).catch(threw), as, name: m.name, mark: there.json.mark, gone: mine.json.gone });
    if (!taken.ok) return taken;
    tie(m.id, taken.mark);
    log(`group: ${m.id} added to your machines${as === "rented" ? " as a rented server" : ""}`);
    if (network && !words && platform === "win32") words = await firewallHere();
    void follow();
    return { ok: true, name: m.name, ...(words ? { words } : {}) };
  }

  /**
   * What the person is asked before one goes: the names of the machines it alone brought, which stay unless they say
   * so. Null for one that is none of theirs. @param {string} id
   */
  async function goes(id) {
    const mark = machineOf(id)?.member;
    const g = mark ? await ask("/group") : null;
    const x = g?.status === 200 ? g.json.machines.find((/** @type {any} */ y) => y.mark === mark) : null;
    return x ? { mark: String(x.mark), brought: x.brought.map((/** @type {any} */ y) => ({ mark: String(y.mark), name: String(y.name) })) } : null;
  }
  /** A machine removed from the person's, everywhere and for good. @param {string} mark @param {{ lost?: boolean, also?: string[] }} o @returns {Promise<{ ok: boolean, words?: string }>} */
  async function remove(mark, { lost = false, also = [] }) {
    const x = await ask(`/group/machines/${encodeURIComponent(mark)}`, { method: "DELETE", body: { lost, also }, ms: JOIN_MS });
    if (x.status !== 200) return no(refusal(x));
    await follow();
    return { ok: true };
  }

  /** Why a machine of the person's is not in the window, by its mark, as it was last tried. @type {Map<string, string>} */
  const missing = new Map();
  /** One of the person's opened with no code typed, and kept as that one. @param {{ mark: string, id: string, name: string }} x */
  async function openOne(x) {
    const got = await ask(`/group/machines/${encodeURIComponent(x.mark)}/open`, { method: "POST", body: {}, ms: JOIN_MS });
    const out = got.status === 200 ? await pair(got.json).catch((/** @type {any} */ e) => no(String(e?.message || e))) : no(refusal(got));
    if (out.ok) {
      tie(x.id, x.mark);
      missing.delete(x.mark);
      return log(`group: ${x.id} is one of your machines: in this window now`);
    }
    if (missing.get(x.mark) !== out.words) log(`group: ${x.id} is one of your machines, and not in this window yet: ${out.words}`);
    missing.set(x.mark, String(out.words));
  }
  async function followOnce() {
    const g = await ask("/group");
    if (g.status !== 200 || !Array.isArray(g.json?.machines)) return;
    /** @type {Map<string, any>} */
    const theirs = new Map(g.json.machines.map((/** @type {any} */ x) => [x.mark, x]));
    for (const m of machines())
      if (m.member && !theirs.has(m.member)) {
        log(`group: ${m.id} is none of your machines any more: gone from this window`);
        await drop(m.id);
      }
    for (const mark of missing.keys()) if (!theirs.has(mark)) missing.delete(mark);
    await Promise.all(
      [...theirs.values()].map(async (x) => {
        if (!x.id || x.blocked) return;
        const m = machineOf(x.id);
        if (!m) return openOne(x);
        if (m.off) return;
        const r = await reachThere(m, FOR.switch);
        // Its sign-in here ran out, or was one of a pairing since undone: this window is let in anew, as at first.
        if ("words" in r) return m.member === x.mark && r.refused ? openOne(x) : undefined;
        if (m.member === x.mark) return void missing.delete(x.mark);
        const says = await r.send("/group").catch(threw);
        if (says.json?.mark === x.mark) return void (tie(m.id, x.mark), missing.delete(x.mark));
        missing.set(x.mark, `${m.name} is in this window by the id this one says is its own: remove one of the two.`);
      }),
    );
  }
  /** @type {Promise<void> | null} */
  let following = null;
  let again = false;
  /** The window's machines looked over against the person's; one asked for meanwhile follows. @returns {Promise<void>} */
  function follow() {
    if (following) {
      again = true;
      return following;
    }
    following = (async () => {
      do {
        again = false;
        await followOnce().catch((e) => log(`group: the window's machines not looked over: ${e?.message || e}`));
      } while (again);
    })().finally(() => void (following = null));
    return following;
  }

  return {
    offer,
    join,
    goes,
    remove,
    follow,
    /** Why each of the person's machines not in this window is not, by its mark. @returns {Record<string, string>} */
    missing: () => Object.fromEntries(missing),
  };
}

/** @typedef {ReturnType<typeof createMachineGroup>} MachineGroup */
