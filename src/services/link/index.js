// @ts-check
// The lines between this machine and the person's others (the way in from anywhere, 12-25): how one is reached where no
// address of the home network or the tailnet answers. One that has this switched on (`server.link.enabled`) listens at a
// door of its own (door.js) and has its home's router hand a port on to it (open-port.js). It tells the person's own
// machines where that is, over the calls they make each other anyway (services/group/keeper.js), and nobody else. Any of
// them then dials it from wherever it is, by the key the group knows it by, and looks for the key the door was said to have.
//
// One line carries whatever goes between the two, opened by either: the laptop in a hotel dials home, and home reaches
// the laptop back over that same line. Two that cannot dial each other go by a third that both can: it joins their
// streams and reads none, as what is inside is sealed between the two (each machine's own https, pinned).
//
// Here, each of them is a port on this computer's own loopback (`wayTo`), an https address like its others, so nothing
// that calls another machine needs to know of lines: a connection to it dials, where no line stands.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import { join as joined } from "node:path";
import tls from "node:tls";
import { replaceFileSync } from "../../files/replace-file.js";
import { makeKey, markOf, publicOf } from "../group/keys.js";
import { FAILED, join, tunnelError } from "../streams.js";
import { createCarrier } from "./carrier.js";
import { createDoor } from "./door.js";
import { keyOfPeer, linkIdentity } from "./door-rules.js";
import { createOpenPort } from "./open-port.js";
import { kindOfAddress } from "./router.js";
import { LINK_PORT } from "./told.js";

export const LINK_FILE = "link.json";
/** How long a line may take to stand, and how long one that failed is not dialled again. */
const DIAL_MS = 10_000;
const PAUSE_MS = 3000;
/** How long after its last stream a line that is needed no more is let go. */
const REST_MS = 60_000;
/** How long the router is waited for as Filament stops: what it does not hear ends with the hour it was lent for. */
const LAST_MS = 2000;

/** @typedef {import("./told.js").Told} Told */
/** What a door's settings come to. @typedef {{ enabled?: boolean, port?: number, outsidePort?: number }} LinkSettings */
/**
 * How this machine is reached from anywhere. `on`: asked for; `listening`: the door's port here, 0 for none; `reachedAt`:
 * when one of the person's machines last came in from outside this home; `words`: what is wrong, "" for nothing.
 * @typedef {import("./open-port.js").PortState & { on: boolean, listening: number, pid: number, reachedAt: number, words: string }} LinkState
 */

/**
 * @param {{ group: import("../group/index.js").Group, settings: () => LinkSettings | undefined,
 *   take: (s: import("./carrier.js").Stream, from: { address: string, port: number }) => void, print: () => string,
 *   dataDir?: string, log?: (level: string, msg: string) => void, onMoved?: () => void, onLost?: (mark: string) => void, now?: () => number,
 *   door?: typeof createDoor, openPort?: typeof createOpenPort, dial?: (o: tls.ConnectionOptions) => tls.TLSSocket, restMs?: number }} o
 *   `take`: a stream of another machine's answered as a connection from the network is (lan-tls.js); `print`: this
 *   machine's own certificate's fingerprint; `onMoved`: where it is reached, or who is on a line, is another; `onLost`:
 *   the last line with one of them is over, by its other end or the way between
 */
export function createLink({ group, settings, take, print, dataDir, log = () => {}, onMoved = () => {}, onLost = () => {}, now = () => Date.now(), door: makeDoor = createDoor, openPort = createOpenPort, dial = (o) => tls.connect(o), restMs = REST_MS }) {
  const file = dataDir ? joined(dataDir, LINK_FILE) : "";
  /** Kept between starts: the door's own key, made as it first opens, the outside port, and the port here each machine is reached at. @type {{ door: string, port: import("./open-port.js").Kept, near: Record<string, number>, reachedAt: number }} */
  const kept = { door: "", port: {}, near: {}, reachedAt: 0 };
  if (file)
    try {
      const j = JSON.parse(readFileSync(file, "utf8"));
      if (publicOf(j?.door)) kept.door = j.door;
      if (Number.isInteger(j?.port?.outside)) kept.port.outside = j.port.outside;
      if (Number.isInteger(j?.port?.left?.outside) && Number.isInteger(j.port.left.inside)) kept.port.left = { outside: j.port.left.outside, inside: j.port.left.inside };
      for (const [mark, port] of Object.entries(j?.near ?? {})) if (Number.isInteger(port)) kept.near[mark] = /** @type {number} */ (port);
      kept.reachedAt = Number(j?.reachedAt) || 0;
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

  /** What one of them opens here: a connection to this machine, or one to another of them that it cannot dial. @param {string} by @param {{ address: string, port: number }} at @returns {import("./carrier.js").Take} */
  const takeFor = (by, at) => (said) => {
    if (!own(by)) return "this machine is not one of yours any more";
    // One that comes by another machine is at the address that one saw.
    if (said.to === undefined || said.to === me()) return (s) => take(s, said.by === undefined ? at : { address: String(said.address ?? ""), port: Number(said.port) || 0 });
    const to = own(said.to);
    if (!to || to.mark === by) return "that machine is not one of yours";
    // Handed on once, never in a ring.
    if (said.by !== undefined) return "a line goes by one other machine at the most";
    return (s) =>
      void lineOf(to.mark).then(
        (l) => {
          try {
            join(s, l.carrier.open({ by, address: at.address, port: at.port }));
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
    counted = true;
    const had = !!lineTo(mark);
    lines.set(mark, [...(lines.get(mark) ?? []), line]);
    if (!had) {
      log("info", `[link] a line with ${nameOf(mark)} stands, ${dialled ? "dialled from here" : "dialled from there"}`);
      onMoved();
    }
    return line;
  };

  /** The dials under way, and those that failed a moment ago. @type {Map<string, Promise<Line>>} */
  const dials = new Map();
  /** A line dialled to one of them where it says it is let in. @param {string} mark @returns {Promise<Line>} */
  const dialTo = async (mark) => {
    const m = own(mark);
    const told = group.linkOf(mark);
    if (!m) throw new Error("that machine is not one of yours");
    if (!told?.port) throw new Error(`${nameOf(mark)} is not let in from anywhere: that is off there, or it has not said where it is`);
    const it = linkIdentity(group.machineKey());
    const c = dial({ host: told.address, port: told.port, ...it, rejectUnauthorized: false, minVersion: "TLSv1.3", maxVersion: "TLSv1.3" });
    c.setNoDelay(true);
    c.setKeepAlive(true, 30_000);
    const late = setTimeout(() => c.destroy(new Error(`no answer in ${DIAL_MS / 1000} seconds`)), DIAL_MS);
    try {
      await new Promise((resolve, reject) => {
        c.once("secureConnect", () => resolve(undefined));
        c.once("error", reject);
        c.once("close", () => reject(new Error("it hung up")));
      });
      // Nothing is said to it before this: another may answer where its home was.
      if (keyOfPeer(c) !== told.door) throw new Error("another machine answers there now");
      return await hold(mark, c, true, { address: told.address, port: told.port });
    } catch (e) {
      c.destroy();
      throw e;
    } finally {
      clearTimeout(late);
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
  /** A stream to one of them: by its own line, else by another of them that may have one. @param {string} mark */
  const streamTo = async (mark) => {
    /** @type {any} */
    let failed;
    try {
      return (await lineOf(mark)).carrier.open({ to: mark });
    } catch (e) {
      failed = e;
    }
    const others = group.members().filter((m) => m.mark !== mark && own(m.mark) && (lineTo(m.mark) || group.linkOf(m.mark)?.port));
    // Those with a line now before those that must be dialled.
    for (const m of others.sort((a, b) => Number(!!lineTo(b.mark)) - Number(!!lineTo(a.mark))))
      try {
        return (await lineOf(m.mark)).carrier.open({ to: mark });
      } catch {}
    throw failed;
  };

  /** The port here of each machine, listened at. @type {Map<string, net.Server>} */
  const near = new Map();
  /** @param {string} mark */
  const listenFor = (mark) => {
    /** @type {Set<net.Socket>} */
    const open = new Set();
    const server = net.createServer({ allowHalfOpen: true, noDelay: true }, (c) => {
      open.add(c);
      c.once("close", () => open.delete(c));
      c.on("error", () => {});
      streamTo(mark).then(
        (s) => (c.destroyed ? s.destroy() : join(c, s)),
        () => c.destroy(),
      );
    });
    server.once("close", () => open.forEach((c) => c.destroy()));
    const at = (/** @type {number} */ port) => server.listen(port, "127.0.0.1");
    server.on("error", (/** @type {any} */ e) => {
      // Another program's since: it takes a new one, which is told to whatever keeps the old.
      if (e?.code === "EADDRINUSE" && kept.near[mark]) {
        delete kept.near[mark];
        return void at(0);
      }
      log("warn", `[link] no port here for ${nameOf(mark)}: ${e?.message || e}`);
      near.delete(mark);
    });
    server.on("listening", () => {
      const { port } = /** @type {net.AddressInfo} */ (server.address());
      if (kept.near[mark] === port) return;
      kept.near[mark] = port;
      save();
      onMoved();
    });
    near.set(mark, server);
    at(kept.near[mark] ?? 0);
  };

  /** The door's own state, and the router's. */
  const door = makeDoor({
    log,
    onMoved: () => onMoved(),
    onCaller: ({ key, address, port, stream }) => {
      const mark = markOf(key);
      if (!own(mark)) return void stream.destroy();
      // From outside this home: what says that the router, and whatever stands before it, let it through.
      if (kindOfAddress(address) === "outside" && address !== ports.state().address && now() - kept.reachedAt > 60_000) {
        kept.reachedAt = now();
        save();
      }
      hold(mark, stream, false, { address, port }).catch(() => {});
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

  /** Who is let in, and has a port here, as the group stands now. */
  const reckon = () => {
    if (!started || stopped) return;
    const all = group.members().filter((m) => own(m.mark));
    door.admit(all.map((m) => m.key));
    const marks = new Set(all.map((m) => m.mark));
    for (const [mark, list] of lines) if (!marks.has(mark)) for (const l of list) l.carrier.close("that machine is not one of yours any more");
    for (const [mark, server] of near)
      if (!marks.has(mark)) {
        near.delete(mark);
        server.close();
        server.emit("close");
      }
    let gone = false;
    for (const mark of Object.keys(kept.near)) if (!marks.has(mark)) gone = delete kept.near[mark];
    if (gone) save();
    for (const mark of marks) if (!near.has(mark)) listenFor(mark);
  };
  /** The door's key, as it answers with it. */
  const doorKey = () => {
    if (!kept.door) {
      kept.door = makeKey().private;
      save();
    }
    return { public: publicOf(kept.door), private: kept.door };
  };
  /** What was last asked for, so a save of anything else changes nothing here. */
  let asked = "";
  const apply = async () => {
    if (!started || stopped) return;
    const s = settings();
    const is = JSON.stringify([s?.enabled === true, inside(), Number(s?.outsidePort) || 0]);
    if (is === asked) return;
    asked = is;
    if (s?.enabled === true) {
      await door.open({ port: inside(), ...linkIdentity(doorKey()) });
      if (!stopped) await ports.start();
    } else {
      await door.close();
      // Asked of the router only where a port may be open there.
      if (ports.state().outside || kept.port.left) await ports.stop();
    }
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
    /** What this machine says of itself to one of the person's own. @returns {Told} */
    said: () => {
      const { address, outside } = ports.state();
      const at = !!door.state().port && !!address && !!outside;
      return { address: at ? address : "", port: at ? outside : 0, door: at ? doorKey().public : "", print: print() };
    },
    /** One of them as an address here, tried after its others; null where it has not said how it is known. @param {string} mark @returns {import("../group/statements.js").CardWay | null} */
    wayTo(mark) {
      const [port, told] = [kept.near[mark], group.linkOf(mark)];
      return port && told && near.has(mark) ? { url: `https://127.0.0.1:${port}`, fingerprint: told.print } : null;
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
      return { ...p, on: settings()?.enabled === true, listening: d.port, pid: d.pid, reachedAt: kept.reachedAt, words: d.error || p.words };
    },
    /** The ports here that lead to another machine: nothing of a page's may open them. */
    ports: () => Object.values(kept.near),
    async stop() {
      stopped = true;
      unhear();
      for (const server of near.values()) {
        server.close();
        server.emit("close");
      }
      near.clear();
      for (const list of lines.values()) for (const l of [...list]) l.carrier.close("Filament is stopping");
      await Promise.race([Promise.all([door.close(), ports.state().open ? ports.stop() : null]), new Promise((r) => void setTimeout(r, LAST_MS).unref?.())]);
    },
  };
}

/** @typedef {ReturnType<typeof createLink>} Link */
