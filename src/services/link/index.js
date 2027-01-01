// @ts-check
// The lines between this machine and the person's others (the way in from anywhere, 12-25): how one is reached where no
// address of the home network or the tailnet answers. One that has this switched on (`server.link.enabled`) listens at a
// door of its own (door.js) and has its home's router hand a port on to it (open-port.js). It tells the person's own
// machines where that is, over the calls they make each other anyway (services/group/keeper.js), and nobody else. Any of
// them then dials it from wherever it is, by the key the group knows it by, and looks for the key the door was said to have.
// A phone paired with this one reads the same of it as it reads its other addresses (GET /remote/link), and comes in by
// its pairing (phone.js): each of its connections is one from the network, and is no line.
//
// One line carries whatever goes between the two, opened by either: the laptop in a hotel dials home, and home reaches
// the laptop back over that same line. Two that cannot dial each other go by a third that both can: it joins their
// streams and reads none, as what is inside is sealed between the two (each machine's own https, pinned).
//
// Here, each of them is a port on this computer's own loopback (`wayTo`), an https address like its others, so nothing
// that calls another machine needs to know of lines: a connection to it dials, where no line stands. The port after it
// is its artifacts', as on its network.
import { lookup } from "node:dns/promises";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import { join as joined } from "node:path";
import tls from "node:tls";
import { portAfter } from "../../core/artifacts.js";
import { replaceFileSync } from "../../files/replace-file.js";
import { makeKey, markOf, publicOf } from "../group/keys.js";
import { FAILED, join, tunnelError } from "../streams.js";
import { createCarrier } from "./carrier.js";
import { createDoor } from "./door.js";
import { keyOfPeer, linkIdentity } from "./door-rules.js";
import { isSecret, knock, makeSecret } from "./knock.js";
import { createOpenPort } from "./open-port.js";
import { kindOfAddress } from "./router.js";
import { LINK_PORT, isHomeName } from "./told.js";

export const LINK_FILE = "link.json";
/** How long a line may take to stand, and how long one that failed is not dialled again. */
const DIAL_MS = 10_000;
const PAUSE_MS = 3000;
/** How long the address a machine said last may take before its home's name is asked too, and how long this one waits to hear where its own leads. */
const NAME_AFTER_MS = 1500;
const NAME_MS = 3000;
/** How long after its last stream a line that is needed no more is let go. */
const REST_MS = 60_000;
/** How long the router is waited for as Filament stops: what it does not hear ends with the hour it was lent for. */
const LAST_MS = 2000;
/** How many pairs of free ports are tried for a machine, each two that follow one another. */
const PAIRS = 20;
/** The highest port a pair begins at. */
const NEAR_MAX = 65_534;

/** @typedef {import("./told.js").Told} Told */
/** What a door's settings come to. @typedef {{ enabled?: boolean, port?: number, outsidePort?: number, name?: string }} LinkSettings */
/**
 * How this machine is reached from anywhere. `on`: asked for; `listening`: the door's port here, 0 for none; `reachedAt`:
 * when one of the person's machines last came in from outside this home; `words`: what is wrong, "" for nothing.
 * @typedef {import("./open-port.js").PortState & { on: boolean, listening: number, pid: number, reachedAt: number, words: string }} LinkState
 */

/** `near`: the port on the other machine's loopback this one is opened at; `phone`: whose line it came by, where a phone's. @typedef {(s: import("./carrier.js").Stream, from: { address: string, port: number, near: number, phone?: string }) => void} Take */
/**
 * @param {{ group: import("../group/index.js").Group, settings: () => LinkSettings | undefined,
 *   take: Take, takeArt?: Take, print: () => string, phones?: () => readonly import("./phone.js").Phone[],
 *   dataDir?: string, log?: (level: string, msg: string) => void, onMoved?: () => void, onLost?: (mark: string) => void, now?: () => number,
 *   door?: typeof createDoor, openPort?: typeof createOpenPort, dial?: (at: { host: string, port: number }) => net.Socket,
 *   resolve?: (name: string) => Promise<string[]>, restMs?: number }} o
 *   `take`: a stream of another machine's answered as a connection from the network is (lan-tls.js), `takeArt` as one to
 *   its artifacts' address; `print`: this machine's own certificate's fingerprint; `phones`: the phones let in; `onMoved`: where it is reached, or who is on a line, is another; `onLost`:
 *   the last line with one of them is over, by its other end or the way between
 */
export function createLink({ group, settings, take, takeArt = (s) => void s.destroy(), print, phones = () => [], dataDir, log = () => {}, onMoved = () => {}, onLost = () => {}, now = () => Date.now(), door: makeDoor = createDoor, openPort = createOpenPort, dial = (at) => net.connect(at), resolve = (name) => lookup(name, { all: true, family: 4 }).then((all) => all.map((a) => a.address)), restMs = REST_MS }) {
  const file = dataDir ? joined(dataDir, LINK_FILE) : "";
  /** Kept between starts: the door's own key and secret, made as it first opens, the outside port, the port here each machine is reached at, when one last came in from outside, and by which port the router said it had not opened. @type {{ door: string, secret: string, port: import("./open-port.js").Kept, near: Record<string, number>, reachedAt: number, byHand: number }} */
  const kept = { door: "", secret: "", port: {}, near: {}, reachedAt: 0, byHand: 0 };
  if (file)
    try {
      const j = JSON.parse(readFileSync(file, "utf8"));
      if (publicOf(j?.door)) kept.door = j.door;
      if (isSecret(j?.secret)) kept.secret = j.secret;
      if (Number.isInteger(j?.port?.outside)) kept.port.outside = j.port.outside;
      if (Number.isInteger(j?.port?.left?.outside) && Number.isInteger(j.port.left.inside)) kept.port.left = { outside: j.port.left.outside, inside: j.port.left.inside };
      for (const [mark, port] of Object.entries(j?.near ?? {})) if (Number.isInteger(port)) kept.near[mark] = /** @type {number} */ (port);
      kept.reachedAt = Number(j?.reachedAt) || 0;
      kept.byHand = Number(j?.byHand) || 0;
    } catch {}
  const save = () => {
    if (!file || !dataDir) return;
    try {
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(`${file}.tmp`, JSON.stringify(kept), { mode: 0o600, flush: true });
      replaceFileSync(`${file}.tmp`, file);
    } catch (/** @type {any} */ e) {
      log("warn", `[link] could not be kept: ${e?.message || e}`);
    }
  };

  let started = false;
  let stopped = false;
  /** One of the person's own that is let in here, by its mark. @param {unknown} mark */
  const own = (mark) => {
    const m = typeof mark === "string" ? group.member(mark) : null;
    return m?.role === "own" && !m.blocked ? m : null;
  };
  const nameOf = (/** @type {string} */ mark) => group.member(mark)?.card?.name || "one of your machines";
  const me = () => markOf(group.key());

  /** A line that stands: its other end's address and port, and since when. @typedef {{ carrier: import("./carrier.js").Carrier, address: string, port: number, at: number }} Line */
  /** Those let go here because another way answers: no one misses them. @type {WeakSet<object>} */
  const letGo = new WeakSet();
  /** The lines that stand with each machine, the newest last. @type {Map<string, Line[]>} */
  const lines = new Map();
  /** @param {string} mark */
  const lineTo = (mark) => lines.get(mark)?.findLast((l) => !l.carrier.over) ?? null;

  /** The streams another of them opened here by a third, with whose they are: one shut out here is over by every way. @type {Map<import("./carrier.js").Stream, string>} */
  const passed = new Map();
  /** What one of them opens here: a connection to this machine, or one to another of them that it cannot dial. @param {string} by @param {{ address: string, port: number }} at @returns {import("./carrier.js").Take} */
  const takeFor = (by, at) => (said) => {
    if (!own(by) || (said.by !== undefined && !own(said.by))) return "this machine is not one of yours any more";
    const port = Number(said.near);
    const near = Number.isInteger(port) && port > 0 && port <= NEAR_MAX ? port : 0;
    if (said.to === undefined || said.to === me())
      return (s) => {
        if (said.by !== undefined) {
          passed.set(s, String(said.by));
          s.once("close", () => passed.delete(s));
        }
        // One that comes by another machine is at the address that one saw.
        const seen = net.isIP(String(said.address)) ? String(said.address) : "";
        (said.art ? takeArt : take)(s, { ...(said.by === undefined ? at : { address: seen, port: Number(said.port) || 0 }), near });
      };
    const to = own(said.to);
    if (!to || to.mark === by) return "that machine is not one of yours";
    // Handed on once, never in a ring.
    if (said.by !== undefined) return "a line goes by one other machine at the most";
    return (s) =>
      void lineOf(to.mark).then(
        (l) => {
          if (s.destroyed) return;
          try {
            join(s, l.carrier.open({ by, address: at.address, port: at.port, near, ...(said.art ? { art: 1 } : {}) }));
          } catch (/** @type {any} */ e) {
            s.destroy(e);
          }
        },
        (e) => s.destroy(tunnelError(FAILED, `${nameOf(to.mark)} is not reached from here either: ${e?.message || e}`)),
      );
  };

  /** A connection whose other end is one of them: its line. @param {string} mark @param {import("node:stream").Duplex} socket @param {boolean} dialled @param {{ address: string, port: number }} at */
  const hold = async (mark, socket, dialled, at) => {
    const carrier = createCarrier({
      socket,
      dialled,
      take: takeFor(mark, at),
      onGone: (why) => {
        const left = (lines.get(mark) ?? []).filter((l) => l !== line);
        if (left.length) lines.set(mark, left);
        else if (lines.delete(mark) && counted && !stopped) {
          log("info", `[link] the line with ${nameOf(mark)} is over: ${why}`);
          onMoved();
          if (own(mark) && !letGo.has(carrier)) onLost(mark);
        }
      },
    });
    /** @type {Line} */
    const line = { carrier, ...at, at: now() };
    let counted = false;
    await carrier.ready;
    // Over, or theirs no more, in the moment between.
    if (carrier.over || stopped || !own(mark)) {
      carrier.close("it is not let in any more");
      throw new Error(carrier.over);
    }
    counted = true;
    const had = !!lineTo(mark);
    lines.set(mark, [...(lines.get(mark) ?? []), line]);
    if (!had) {
      log("info", `[link] a line with ${nameOf(mark)} stands, ${dialled ? "dialled from here" : "dialled from there"}`);
      onMoved();
    }
    return line;
  };

  /** Where a home's name leads now, "" for nowhere outside. @param {string} name */
  const homeAt = async (name) => (await resolve(name).catch(() => [])).find((ip) => kindOfAddress(ip) === "outside") ?? "";
  /** A connection to one of them at an address, each end known to the other. @param {Told} told @param {string} address @returns {Promise<{ c: tls.TLSSocket, address: string }>} */
  const connect = async (told, address) => {
    const raw = dial({ host: address, port: told.port });
    raw.on("error", () => {});
    raw.setNoDelay(true);
    raw.setKeepAlive(true, 30_000);
    const late = setTimeout(() => raw.destroy(new Error(`no answer in ${DIAL_MS / 1000} seconds`)), DIAL_MS);
    try {
      // Another may answer where its home was: that one hears nothing of who calls.
      await knock(raw, told.secret);
      const c = tls.connect({ socket: raw, ...linkIdentity(group.machineKey()), rejectUnauthorized: false, minVersion: "TLSv1.3", maxVersion: "TLSv1.3" });
      await new Promise((resolve, reject) => {
        c.once("secureConnect", () => resolve(undefined));
        c.once("error", reject);
        c.once("close", () => reject(new Error("it hung up")));
      });
      if (keyOfPeer(c) !== told.door) throw new Error("another machine answers there now");
      return { c, address };
    } catch (e) {
      raw.destroy();
      throw e;
    } finally {
      clearTimeout(late);
    }
  };
  /** The same, at the address it said last, else where its home's name leads by now: asked as that one fails, or is slow. @param {Told} told */
  const reach = async (told) => {
    const last = told.address ? connect(told, told.address) : Promise.reject(new Error("its home's name leads nowhere now"));
    if (!told.name) return last;
    let got = false;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    const named = Promise.race([last.then(() => {}, () => {}), new Promise((r) => (timer = setTimeout(r, NAME_AFTER_MS)))]).then(async () => {
      clearTimeout(timer);
      const at = got ? "" : await homeAt(told.name);
      return !at || at === told.address ? last : connect(told, at);
    });
    for (const p of [last, named]) p.then(() => (got = true), () => {});
    const first = await Promise.any([last, named]).catch((e) => Promise.reject(e.errors[1]));
    // The other may come yet: one line is enough.
    for (const p of [last, named]) p.then((x) => void (x !== first && x.c.destroy()), () => {});
    return first;
  };
  /** The dials under way, and those that failed a moment ago. @type {Map<string, Promise<Line>>} */
  const dials = new Map();
  /** A line dialled to one of them where it says it is let in. @param {string} mark @returns {Promise<Line>} */
  const dialTo = async (mark) => {
    const told = group.linkOf(mark);
    if (!own(mark)) throw new Error("that machine is not one of yours");
    if (!told?.port) throw new Error(`${nameOf(mark)} is not let in from anywhere: that is off there, or it has not said where it is`);
    const { c, address } = await reach(told);
    try {
      return await hold(mark, c, true, { address, port: told.port });
    } catch (e) {
      c.destroy();
      throw e;
    }
  };
  /** The line that stands with one of them, else one dialled. @param {string} mark @returns {Promise<Line>} */
  const lineOf = (mark) => {
    const l = lineTo(mark);
    if (l) return Promise.resolve(l);
    if (stopped) return Promise.reject(new Error("Filament is stopping"));
    let d = dials.get(mark);
    if (!d) {
      d = dialTo(mark);
      dials.set(mark, d);
      const done = () => void dials.delete(mark);
      // Asked again at once by whatever waits on it, one that failed says so for a moment.
      d.then(done, () => void setTimeout(done, PAUSE_MS).unref?.());
    }
    return d;
  };
  /** A stream to one of them: by its own line, else by another of them that may have one. @param {string} mark @param {{ near: number, art?: 1 }} at  the port here it is for, and whether that is its artifacts' */
  const streamTo = async (mark, at) => {
    /** @type {any} */
    let failed;
    try {
      return (await lineOf(mark)).carrier.open({ to: mark, ...at });
    } catch (e) {
      failed = e;
    }
    const others = group.members().filter((m) => m.mark !== mark && own(m.mark) && (lineTo(m.mark) || group.linkOf(m.mark)?.port));
    // Those with a line now before those that must be dialled.
    for (const m of others.sort((a, b) => Number(!!lineTo(b.mark)) - Number(!!lineTo(a.mark))))
      try {
        return (await lineOf(m.mark)).carrier.open({ to: mark, ...at });
      } catch {}
    throw failed;
  };

  /** What listens here for each machine: at its port, and at the one after it for its artifacts. @type {Map<string, net.Server[]>} */
  const near = new Map();
  const shut = (/** @type {net.Server[]} */ servers) => {
    for (const s of servers.splice(0)) {
      s.close();
      s.emit("close");
    }
  };
  /** @param {string} mark @param {number} port  0 for any free one @param {number} [of]  the machine's port, where this is its artifacts' @returns {Promise<net.Server>} */
  const listenAt = (mark, port, of) =>
    new Promise((resolve, reject) => {
      /** @type {Set<net.Socket>} */
      const open = new Set();
      const server = net.createServer({ allowHalfOpen: true, noDelay: true }, (c) => {
        open.add(c);
        c.once("close", () => open.delete(c));
        c.on("error", () => {});
        streamTo(mark, of ? { near: of, art: 1 } : { near: portOf(server) }).then(
          (s) => (c.destroyed ? s.destroy() : join(c, s)),
          () => c.destroy(),
        );
      });
      server.once("close", () => open.forEach((c) => c.destroy()));
      server.once("error", reject);
      server.listen(port, "127.0.0.1", () => {
        server.off("error", reject);
        server.on("error", (e) => log("warn", `[link] a port here for ${nameOf(mark)}: ${e.message}`));
        resolve(server);
      });
    });
  const portOf = (/** @type {net.Server} */ s) => /** @type {net.AddressInfo} */ (s.address()).port;
  /** Its two ports, those it had where they are free; else others, which are told to whatever keeps the old. @param {string} mark */
  const listenFor = async (mark) => {
    /** @type {net.Server[]} */
    const servers = [];
    near.set(mark, servers);
    /** @type {any} */
    let failed;
    for (let n = 0; n < PAIRS; n++) {
      try {
        const first = await listenAt(mark, n ? 0 : (kept.near[mark] ?? 0));
        servers.push(first);
        servers.push(await listenAt(mark, portAfter(portOf(first)), portOf(first)));
      } catch (e) {
        failed = e;
        shut(servers);
        if (near.get(mark) !== servers) return;
        continue;
      }
      // Theirs no more, or Filament stopped, meanwhile.
      if (near.get(mark) !== servers) return shut(servers);
      const port = portOf(servers[0]);
      if (kept.near[mark] === port) return;
      kept.near[mark] = port;
      save();
      return onMoved();
    }
    log("warn", `[link] no port here for ${nameOf(mark)}: ${failed?.message || failed}`);
    near.delete(mark);
  };

  /** One of them came in from outside this home: what says that the router, and whatever stands before it, let it through. @param {string} address */
  const cameIn = (address) => {
    const p = ports.state();
    const byHand = p.open ? 0 : p.outside;
    if (kindOfAddress(address) !== "outside" || address === p.address || (now() - kept.reachedAt <= 60_000 && kept.byHand === byHand)) return;
    Object.assign(kept, { reachedAt: now(), byHand });
    save();
  };
  /** The door's own state, and the router's. */
  const door = makeDoor({
    log,
    onMoved: () => {
      onMoved();
      lead();
    },
    onCaller: ({ key, address, port, stream }) => {
      const mark = markOf(key);
      if (!own(mark)) return void stream.destroy();
      cameIn(address);
      hold(mark, stream, false, { address, port }).catch(() => {});
    },
    onPhone: ({ phone, address, port, art, near, stream }) => {
      if (stopped || !phones().some(({ id }) => id === phone)) return void stream.destroy();
      cameIn(address);
      (art ? takeArt : take)(stream, { address, port, near: near > 0 && near <= NEAR_MAX ? near : 0, phone });
    },
  });
  const inside = () => (Number.isInteger(settings()?.port) ? Number(settings()?.port) : LINK_PORT);
  const ports = openPort({
    inside: () => door.state().port || inside(),
    chosen: () => Number(settings()?.outsidePort) || 0,
    kept: kept.port,
    keep: save,
    onMoved: () => onMoved(),
    log,
  });

  /** The router's port leads to the door alone: never to another program, that has the port here and the door could not. */
  const lead = () => {
    const { port, refused } = door.state();
    if (stopped) return;
    if (port) void ports.start();
    else if (refused) void ports.stop();
  };

  /** Who is let in, and has a port here, as the group stands now. */
  const reckon = () => {
    if (!started || stopped) return;
    const all = group.members().filter((m) => own(m.mark));
    door.admit(all.map((m) => m.key), phones());
    const marks = new Set(all.map((m) => m.mark));
    for (const [mark, list] of lines) if (!marks.has(mark)) for (const l of list) l.carrier.close("that machine is not one of yours any more");
    for (const [s, mark] of passed) if (!marks.has(mark)) s.destroy();
    for (const [mark, servers] of near)
      if (!marks.has(mark)) {
        near.delete(mark);
        shut(servers);
      }
    let gone = false;
    for (const mark of Object.keys(kept.near)) if (!marks.has(mark)) gone = delete kept.near[mark];
    if (gone) save();
    for (const mark of marks) if (!near.has(mark)) void listenFor(mark);
  };
  /** The door's key and secret, as it answers with them. */
  const doorKey = () => {
    if (!kept.door || !kept.secret) {
      kept.door ||= makeKey().private;
      kept.secret ||= makeSecret();
      save();
    }
    return { public: publicOf(kept.door), private: kept.door, secret: kept.secret };
  };
  /** What was last asked for, so a save of anything else changes nothing here. */
  let asked = "";
  const apply = async () => {
    if (!started || stopped) return;
    const s = settings();
    const is = JSON.stringify([s?.enabled === true, inside(), Number(s?.outsidePort) || 0, s?.name || ""]);
    if (is === asked) return;
    asked = is;
    if (s?.enabled === true) {
      const { secret, ...key } = doorKey();
      await door.open({ port: inside(), secret, ...linkIdentity(key) });
      // The door may be as it was, and the port outside another, or its name.
      lead();
      onMoved();
    } else await Promise.all([door.close(), ports.stop()]);
  };
  const unhear = group.onChange(reckon);

  return {
    /** Begun as Filament listens. */
    start() {
      if (started || stopped) return Promise.resolve();
      started = true;
      reckon();
      return apply();
    },
    /** The settings were saved. */
    apply,
    /** A phone was paired, or is let in no more. */
    look: reckon,
    /** What this machine says of itself to one of the person's own. @returns {Told} */
    said: () => {
      const { address, outside } = ports.state();
      const name = isHomeName(settings()?.name) ? String(settings()?.name) : "";
      const at = !!door.state().port && !!(address || name) && !!outside;
      const key = at ? doorKey() : null;
      return { address: at ? address : "", name: at ? name : "", port: at ? outside : 0, door: key?.public ?? "", secret: key?.secret ?? "", print: print() };
    },
    /** One of them as an address here, tried after its others; null where it has not said how it is known. @param {string} mark @returns {import("../group/statements.js").CardWay | null} */
    wayTo(mark) {
      const [port, told] = [kept.near[mark], group.linkOf(mark)];
      return port && told && near.get(mark)?.length === 2 ? { url: `https://127.0.0.1:${port}`, fingerprint: told.print } : null;
    },
    /** Whether an address is one of these. @param {string} url */
    isWay: (url) => Object.values(kept.near).some((port) => url === `https://127.0.0.1:${port}`),
    /** Whether one of them could be reached so now: a line stands, or it or another of them says where it is let in. @param {string} mark */
    might: (mark) => !!lineTo(mark) || group.members().some((m) => own(m.mark) && (lineTo(m.mark) || group.linkOf(m.mark)?.port)),
    /** Another way to it answers: its line is let go once nothing uses it. @param {string} mark */
    rest(mark) {
      const idle = () => {
        for (const l of lines.get(mark) ?? [])
          if (!l.carrier.streams && now() - l.at >= restMs) {
            letGo.add(l.carrier);
            l.carrier.close("another way answers");
          }
      };
      if (lines.has(mark)) setTimeout(idle, restMs).unref?.();
    },
    /** The line with one of them: who dialled it, and from where. @param {string} mark */
    line: (mark) => {
      const l = lineTo(mark);
      return l ? { address: l.address, since: l.at } : null;
    },
    /** @returns {LinkState} */
    state: () => {
      const [d, p] = [door.state(), ports.state()];
      // A port the person forwards by hand: the router says nothing of it, and one of their machines came in by it.
      const byHand = !p.open && !!d.port && !!p.address && !!p.outside && kept.byHand === p.outside;
      return { ...p, open: p.open || byHand, on: settings()?.enabled === true, listening: d.port, pid: d.pid, reachedAt: kept.reachedAt, words: d.error || (byHand ? "" : p.words) };
    },
    /** Where the name given this home leads now, and whether that is here; null where it has none. @returns {Promise<{ name: string, address: string, here: boolean } | null>} */
    async named() {
      const { enabled, name } = settings() ?? {};
      if (enabled !== true || !isHomeName(name)) return null;
      const address = await Promise.race([homeAt(name), new Promise((/** @type {(ip: string) => void} */ r) => void setTimeout(r, NAME_MS, "").unref?.())]);
      const mine = ports.state().address;
      return { name, address, here: !!address && (!mine || address === mine) };
    },
    /** The ports here that lead to another machine: nothing of a page's may open them. */
    ports: () => Object.values(kept.near).flatMap((p) => [p, portAfter(p)]),
    async stop() {
      stopped = true;
      unhear();
      const all = [...near.values()];
      near.clear();
      all.forEach(shut);
      for (const list of lines.values()) for (const l of [...list]) l.carrier.close("Filament is stopping");
      await Promise.race([Promise.all([door.close(), ports.stop()]), new Promise((r) => void setTimeout(r, LAST_MS).unref?.())]);
    },
  };
}

/** @typedef {ReturnType<typeof createLink>} Link */
