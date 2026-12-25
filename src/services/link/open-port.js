// @ts-check
// One outside port of the home's router kept open for this machine while the person has that on, and taken back once it is
// off (the way in from anywhere, 12-25). It is lent an hour at a time and asked for again at half of it, so a Filament
// that is gone leaves none open for long; one a router lends for good alone is written down, and taken back at the next
// start where the switch is off by then. The home's outside address is looked at with it, since a provider gives another
// at any time; a machine that holds that address itself needs no router. What cannot be done here is said in words: a router that opens no port by itself is set by hand, and the
// address is told all the same, as the person may have done so.
import { randomInt } from "node:crypto";
import { lanIps } from "../lan-tls.js";
import { RouterError, findRouter, kindOfAddress, outsideAddress } from "./router.js";

/** How long a port is lent for, and when it is asked for again. */
const LEASE_S = 3600;
const RENEW_MS = (LEASE_S / 2) * 1000;
/** A router that lends it for less is asked at half of that, never sooner than this. */
const SOONEST_MS = 10_000;
/** How soon it is tried again where it failed, longer each time. */
const AGAIN_MS = Object.freeze([30_000, 120_000, 600_000]);
/** How often this machine's own addresses are looked at: on another network, another router is asked. */
const LOOK_MS = 30_000;
/** Where a port no one chose lies: above what services are known by, below what systems hand out by themselves (Linux's from 32768). */
const FROM = 20_000;
const TO = 32_000;
/** How many ports of its own choosing are tried where one is taken. */
const TRIES = 5;

/** What is kept between starts: the outside port, and the port left open at a router for good. @typedef {{ outside?: number, left?: { outside: number, inside: number } }} Kept */
/**
 * `outside`: the port; `address`: the home's address from outside, "" where unknown; `open`: whether the router said it
 * opened it; `behind`: the router stands behind another, or shares its address (`shared`); `words`: what is wrong, or "".
 * @typedef {{ outside: number, address: string, open: boolean, behind: "" | "router" | "shared", words: string }} PortState
 */

/**
 * @param {{ inside: () => number, chosen?: () => number, kept: Kept, keep: (k: Kept) => void, onMoved?: () => void,
 *   log?: (level: string, msg: string) => void, find?: typeof findRouter, seen?: typeof outsideAddress, here?: () => string[], renewMs?: number, againMs?: readonly number[], lookMs?: number }} o
 *   `inside`: the port listened at here; `chosen`: the outside port the person set, 0 for one of Filament's choosing;
 *   `keep`: what is kept written down; `onMoved`: the state is another
 */
export function createOpenPort({ inside, chosen = () => 0, kept, keep, onMoved = () => {}, log = () => {}, find = findRouter, seen = outsideAddress, here = lanIps, renewMs = RENEW_MS, againMs = AGAIN_MS, lookMs = LOOK_MS }) {
  /** @type {import("./router.js").Router | null} */
  let router = null;
  /** @type {PortState} */
  let state = { outside: 0, address: "", open: false, behind: "", words: "" };
  /** What is open there now. @type {{ outside: number, inside: number } | null} */
  let held = null;
  let on = false;
  let failed = 0;
  let nets = "";
  /** How long the router lent it for last, 0 for good. */
  let lent = 0;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  /** @type {ReturnType<typeof setInterval> | null} */
  let looks = null;
  /** One step after the one before it. @type {Promise<void>} */
  let chain = Promise.resolve();
  /** @param {() => Promise<void>} step */
  const then = (step) => (chain = chain.then(step).catch((e) => log("warn", `[link] the router: ${e?.message || e}`)));

  /** @param {Partial<PortState>} s */
  const say = (s) => {
    const was = JSON.stringify(state);
    state = { ...state, ...s };
    if (JSON.stringify(state) === was) return;
    if (state.words) log("warn", `[link] ${state.words}`);
    onMoved();
  };
  /** @param {Kept} k */
  const write = (k) => {
    Object.assign(kept, k);
    if (!kept.left) delete kept.left;
    keep(kept);
  };
  const own = () => randomInt(FROM, TO);

  /** What is held taken back, where a router still answers. */
  const release = async () => {
    const was = held ?? kept.left;
    held = null;
    if (!was) return;
    try {
      router ??= await find();
      await router?.shut(was);
      if (kept.left) write({ left: undefined });
    } catch (/** @type {any} */ e) {
      log("warn", `[link] port ${was.outside} could not be taken back at the router: ${e?.message || e}`);
    }
  };

  /** The port asked for, another of Filament's choosing where that one is taken. @param {import("./router.js").Router} at */
  const open = async (at) => {
    const set = chosen();
    let outside = set || kept.outside || own();
    const was = held ?? kept.left;
    // Another than the one meant goes first: a port that leads to where the door was, the router takes for another machine's.
    if (was && (was.outside !== outside || was.inside !== inside())) {
      await at.shut(was).catch(() => {});
      held = null;
    }
    for (let i = 1; ; i++)
      try {
        const got = await at.open({ outside, inside: inside(), seconds: LEASE_S });
        if (held && held.outside !== outside) await at.shut(held).catch(() => {});
        held = { outside, inside: inside() };
        lent = got.seconds;
        if (kept.outside !== outside || !got.seconds !== !!kept.left) write({ outside, left: got.seconds ? undefined : held });
        return outside;
      } catch (e) {
        if (set || i >= TRIES || !(e instanceof RouterError) || e.why !== "taken") throw e;
        outside = own();
      }
  };

  const step = async () => {
    if (!on) return;
    nets = here().join();
    if (!nets) return void say({ open: false, address: "", behind: "", words: "this machine is on no network" });
    let words = "";
    let opened = false;
    const seeing = seen().catch(() => "");
    try {
      router ??= await find();
      if (!on) return;
      const direct = router ? "" : await seeing;
      if (!on) return;
      // The address the internet sees is this machine's own: nothing stands before it that hands a port on.
      if (direct && here().includes(direct)) {
        failed = 0;
        return void say({ outside: inside(), address: direct, open: true, behind: "", words: "" });
      }
      if (router) {
        await open(router);
        opened = true;
      } else words = `no router here opens a port by itself: turn on UPnP in your router's settings, or forward a port to this machine's port ${inside()} there`;
    } catch (/** @type {any} */ e) {
      words = String(e?.message || e);
      // Asked anew the next time: it may be another by then.
      router = null;
    }
    const [says, sees] = await Promise.all([router ? router.address().catch(() => "") : "", seeing]);
    const kind = kindOfAddress(says);
    if (!on) return;
    const outside = held?.outside || chosen() || kept.outside || own();
    if (!kept.outside) write({ outside });
    // One that answered no question this time is where it was: the others go on knowing it.
    const address = sees || (kind === "outside" ? says : state.address);
    say({ outside, address, open: opened, behind: kind === "shared" ? "shared" : opened && kind !== "outside" ? "router" : "", words: words || (address ? "" : "this home's address from outside could not be learned: is this machine online?") });
    failed = state.words ? failed + 1 : 0;
  };
  const go = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    return then(async () => {
      await step();
      if (!on) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(go, failed ? againMs[Math.min(failed, againMs.length) - 1] : lent ? Math.min(renewMs, Math.max(SOONEST_MS, lent * 500)) : renewMs);
      timer.unref?.();
    });
  };

  return {
    state: () => state,
    /** Opened, and kept open; asked again where it is on already: its ports may be others now. */
    start() {
      on = true;
      failed = 0;
      looks ??= setInterval(() => {
        if (here().join() === nets) return;
        // Another network, so another router: what the one before lent ends by itself.
        router = null;
        held = null;
        void go();
      }, lookMs);
      looks.unref?.();
      return go();
    },
    /** Taken back. A port left open for good by a Filament before this one goes too. */
    stop() {
      on = false;
      if (timer) clearTimeout(timer);
      if (looks) clearInterval(looks);
      timer = looks = null;
      return then(async () => {
        if (on) return;
        await release();
        say({ open: false, address: "", behind: "", words: "" });
      });
    },
  };
}
