// @ts-check
// What Settings › Machines knows, and how it reads it: the devices paired here and the codes open, the person's machines
// (services/group), the network's listener and Tailscale, and — in the desktop app — its other machines, the map's
// snapshot, how loaded each is, and this Filament's upstreams of their models. A read slower than a newer one stands for
// nothing; one that fails leaves what was read before, said so.
import { LOOK_MS, NEW_MS, moveGauges } from "./machine-gauges.js";

/** @typedef {ReturnType<typeof createReads>} Live */

/**
 * @param {{ call: (path: string, o?: any) => Promise<any>, app: any, now: () => number, every: (fn: () => void, ms: number) => () => void,
 *   said: (e: any) => string, draw: () => void, body: any }} io
 *   `draw`: the page drawn again as what was read moves; `body`: the page, by which a timer knows it was left
 */
export function createReads({ call, app, now, every, said, draw, body }) {
  const left = () => body.isConnected === false;

  const live = {
    /** The devices as last read; null before the first read. @type {any[] | null} */
    devices: null,
    /** Why the list could not be read. @type {string | null} */
    devicesWhy: null,
    /** Why a read after one that worked failed: the list stands as last read, said so. @type {string | null} */
    devicesStale: null,
    /** The codes open on the server as last read, and when (this page's clock); null where they are not this caller's to see. @type {any[] | null} */
    codes: null,
    codesAt: 0,
    /**
     * The network's listener as last read (GET /remote/lan): where it listens, why not, its certificate, the firewall;
     * `{ unread }` where the read failed; null before the first, and while it is read for a setting just moved. @type {any}
     */
    lan: null,
    /** How many of its answers were taken: a code's own links stand until the listener is read after it. */
    lanTaken: 0,
    /**
     * Tailscale here as last read (GET /remote/tailscale): installed, signed in, this machine's name on the tailnet,
     * whether and where Filament is served there, and why not; `{ unread }` where the read failed; null as above. @type {any}
     */
    tail: null,
    /**
     * The way in from anywhere as last read (GET /remote/link): the door's port here, the one its home's router hands on,
     * the home's address, when one of the person's machines last came in by it, the firewall; as above. @type {any}
     */
    link: null,
    /** The phones told of this machine's chats, and the push key that takes (GET /push), as above. @type {any} */
    push: null,
    /**
     * The app's other machines as it last read them (desktop/lib/machine-agents.js `AgentsRow`): whether this Filament's
     * agents may work on each, as that machine says; null before the first read, or where no app is here. @type {any[] | null}
     */
    there: null,
    /** Why the app could not read them. @type {string | null} */
    thereWhy: null,
    /** This Filament's upstreams of another machine's models (GET /upstreams, type `filament`), each naming its machine by id; null before the first read. @type {any[] | null} */
    ups: null,
    /** The person's machines as this Filament knows them (GET /group); null before the first read, and where it keeps none. @type {any} */
    group: null,
    /** What stands differently on them as last read (`differsNow`). @type {any} */
    differs: null,
    /** Why each of them that is not in this window is not, by its mark (the app's `missingMachines`). @type {Record<string, string>} */
    missing: {},
    /** The map's snapshot (services/machines/map.js), and why it could not be read. @type {any} */
    map: null,
    mapWhy: "",
    /** How loaded each machine is now, by its id, this one's under `local`; null where no app is here to read them. @type {Record<string, import("./machine-gauges.js").LoadView> | null} */
    loads: null,
    /** Every machine asked anew, not answered yet. */
    checking: false,

    /** The person's machines. @returns {any[]} */
    yours: () => live.group?.machines || [],
    readDevices, keptGrants, readGroup, readLan, readTail, readLink, tailOf, lanOf, linkOf, readPush, pushNow, differsNow, retakeTail, readUps, tookThere, upOf, readApp, check, watchLoads,
  };

  /** Reads of the list asked for, and the newest whose answer landed: an older one landing after it stands for nothing. */
  let deviceReads = 0;
  let deviceLanded = 0;
  /**
   * Each device's grants as a save's answer kept them, and how many reads had begun as it landed: a read among those,
   * landing after it, holds the grants as they were before the save, and takes them from here (the f-ui hunt's: a switch
   * pressed while a slow read was out went back as the read landed). A read begun after it lets it go.
   * @type {Map<string, { grants: any, reads: number }>}
   */
  const grantsSaved = new Map();
  /** A device as a save's answer has it, in its place. @param {any} d */
  function keptGrants(d) {
    grantsSaved.set(d.id, { grants: d.grants, reads: deviceReads });
    if (live.devices) live.devices = live.devices.map((x) => (x.id === d.id ? d : x));
  }
  /**
   * The devices and the codes open, read again: true where this read's answer is the list now. An answer stands unless
   * a newer one landed before it — reads slower than the look each still land (the review of fx-pair-settings: one
   * dropped as any newer read began left a slow server's list unread for the code's whole life). One that fails says
   * why, and leaves the codes open as they were — a failed read is no news of them.
   */
  async function readDevices() {
    const mine = ++deviceReads;
    try {
      const got = await call("/remote/devices");
      if (mine < deviceLanded) return false;
      deviceLanded = mine;
      live.devices = (got?.devices || []).map((/** @type {any} */ d) => {
        const saved = grantsSaved.get(d?.id);
        if (!saved) return d;
        if (mine > saved.reads) {
          grantsSaved.delete(d.id);
          return d;
        }
        return { ...d, grants: saved.grants };
      });
      live.codes = Array.isArray(got?.pending) ? got.pending : null;
      live.codesAt = now();
      live.devicesWhy = null;
      live.devicesStale = null;
      return true;
    } catch (/** @type {any} */ e) {
      if (mine < deviceLanded) return false;
      deviceLanded = mine;
      // A list read before stands, as last read: a read that fails is no news that its machines and devices went.
      if (live.devices && !live.devicesWhy) {
        live.devicesStale = said(e);
        return false;
      }
      live.devices = [];
      live.devicesWhy = said(e);
      return false;
    }
  }

  let groupReads = 0;
  /** The person's machines read again: → whether what the page draws of them moved. @param {{ anew?: boolean }} [o] */
  async function readGroup({ anew = false } = {}) {
    const mine = ++groupReads;
    // Asked anew: each of them told and asked now, so whether it answers is as it is.
    if (anew && live.yours().length) await call("/group/sync", { method: "POST", body: {} }).catch(() => null);
    const [got, why] = await Promise.all([call("/group").catch(() => null), Promise.resolve(app?.missingMachines?.()).catch(() => null)]);
    if (mine !== groupReads || (!got && live.group)) return false;
    const was = JSON.stringify([live.group, live.missing]);
    live.group = Array.isArray(got?.machines) ? got : null;
    live.missing = why || {};
    return JSON.stringify([live.group, live.missing]) !== was;
  }

  /** Reads asked for, so an answer to an older one never stands for a newer. */
  let lanReads = 0;
  /** What the listener was read for: `server.lan` as it stood. */
  let lanFor = "";
  /** @param {boolean} [fresh]  the firewall read again */
  async function readLan(fresh = false) {
    const mine = ++lanReads;
    const got = await call(`/remote/lan${fresh ? "?fresh=1" : ""}`).catch((/** @type {any} */ e) => ({ unread: said(e) }));
    if (mine !== lanReads) return;
    live.lan = got;
    live.lanTaken++;
  }
  /** Where the network's listener stands, read again as its setting moves; null while it is read. @param {import("../lib/config-rows.js").ConfigKit} kit */
  function lanOf(kit) {
    const asked = JSON.stringify(kit.cfg.server?.lan ?? null);
    if (asked !== lanFor) {
      lanFor = asked;
      live.lan = null;
      void readLan().then(draw);
    }
    return live.lan;
  }

  let linkReads = 0;
  let linkFor = "";
  /** @param {boolean} [fresh]  the firewall read again */
  async function readLink(fresh = false) {
    const mine = ++linkReads;
    const got = await call(`/remote/link${fresh ? "?fresh=1" : ""}`).catch((/** @type {any} */ e) => ({ unread: said(e) }));
    if (mine === linkReads) live.link = got;
  }
  /** The way in from anywhere here, read again as its setting moves; null while it is read. @param {import("../lib/config-rows.js").ConfigKit} kit */
  function linkOf(kit) {
    const asked = JSON.stringify(kit.cfg.server?.link ?? null);
    if (asked !== linkFor) {
      linkFor = asked;
      live.link = null;
      void readLink().then(draw);
    }
    return live.link;
  }

  let pushReads = 0;
  async function readPush() {
    const mine = ++pushReads;
    const got = await call("/push").catch((/** @type {any} */ e) => ({ unread: said(e) }));
    if (mine === pushReads) live.push = got;
  }
  /** What tells the person's phones, read as the page first asks; null until then. */
  function pushNow() {
    if (!pushReads) void readPush().then(draw);
    return live.push;
  }

  let differsReads = 0;
  let differsFor = "";
  /** What stands differently on the person's machines (GET /group/differs), read again as what this machine knows of them moves; null before the first read, `{ unread }` where it failed. */
  function differsNow() {
    const asked = JSON.stringify([live.group?.settings, live.yours().map((x) => x.settings?.at)]);
    if (asked !== differsFor) {
      differsFor = asked;
      const mine = ++differsReads;
      void call("/group/differs").then((/** @type {any} */ r) => r.differs, (/** @type {any} */ e) => ({ unread: said(e) })).then((got) => {
        if (mine !== differsReads) return;
        live.differs = got;
        draw();
      });
    }
    return live.differs;
  }

  let tailReads = 0;
  let tailFor = "";
  async function readTail() {
    const mine = ++tailReads;
    const got = await call("/remote/tailscale").catch((/** @type {any} */ e) => ({ unread: said(e) }));
    if (mine === tailReads) live.tail = got;
  }
  /** Tailscale here, read again as its setting moves; null while it is read. @param {import("../lib/config-rows.js").ConfigKit} kit */
  function tailOf(kit) {
    const asked = JSON.stringify(kit.cfg.server?.tailscale ?? null);
    if (asked !== tailFor) {
      tailFor = asked;
      live.tail = null;
      void readTail().then(draw);
    }
    return live.tail;
  }
  /** Served once more as the switch says, after the person turned on what Tailscale asked for: → its answer. */
  async function retakeTail() {
    const mine = ++tailReads;
    const got = await call("/remote/tailscale/retry", { method: "POST", body: {} });
    if (mine === tailReads) live.tail = got;
    return got;
  }

  let thereReads = 0;
  let thereLanded = 0;
  /**
   * Each machine's row as a press's answer kept it, and how many reads had begun as it landed: the list waits for the
   * slowest machine, and one asked before the press holds its switch as it was. @type {Map<string, { got: any, reads: number }>}
   */
  const thereSaved = new Map();
  /** The app's other machines, read by the app: each as it stands there. A read that fails leaves them as last read. */
  async function readThere() {
    const mine = ++thereReads;
    /** @type {any} */
    let got;
    let why = null;
    try {
      got = await app.agentMachines();
    } catch (/** @type {any} */ e) {
      why = said(e);
    }
    if (mine < thereLanded) return;
    thereLanded = mine;
    live.thereWhy = why;
    if (why != null) return void (live.there ||= []);
    live.there = (Array.isArray(got?.machines) ? got.machines : []).map((/** @type {any} */ x) => {
      const saved = thereSaved.get(x.id);
      if (saved && mine <= saved.reads) return { ...x, ...saved.got };
      thereSaved.delete(x.id);
      return x;
    });
  }
  /** This Filament's upstreams of other machines' models, read again; one that fails leaves them as they were read. */
  async function readUps() {
    try {
      const got = await call("/upstreams");
      live.ups = (Array.isArray(got?.upstreams) ? got.upstreams : []).filter((/** @type {any} */ u) => u?.type === "filament");
    } catch {
      live.ups ||= [];
    }
  }
  /** This Filament's upstream of a machine's models, or null. @param {any} x  an app's machine row */
  function upOf(x) {
    return (live.ups || []).find((u) => String(u.machine || "").toLowerCase() === String(x.id).toLowerCase()) || null;
  }
  /**
   * A machine's row as the app answered it, in its place: what the answer does not carry — its browser switch and its
   * link, beside another switch's answer — kept as it stood. Its coding agents' line is the answer's where it read them:
   * one that could not (`agents` null) leaves none standing from before (the hunt on s3c). @param {any} got
   */
  function tookThere(got) {
    if (!got?.id) return;
    thereSaved.set(got.id, { got: { ...thereSaved.get(got.id)?.got, ...got }, reads: thereReads });
    if (live.there) live.there = live.there.map((y) => (y.id === got.id ? { ...y, ...got } : y));
  }

  let mapReads = 0;
  async function readMap() {
    const mine = ++mapReads;
    /** @type {any} */
    let got = null;
    let why = "";
    try {
      got = (await app?.machineMap?.()) ?? null;
    } catch {
      why = "Your other machines could not be asked how they are";
    }
    if (mine !== mapReads) return;
    live.map = got;
    live.mapWhy = why;
  }
  /** What the app knows of its other machines: the map, what each lets, their models here. */
  function readApp() {
    return Promise.all([readMap(), typeof app?.agentMachines === "function" && Promise.all([readThere(), readUps()])]);
  }

  /** What this computer's own page in the app reads once, or `anew` at a press. */
  async function check(anew = false) {
    if (live.checking) return;
    live.checking = true;
    if (anew) draw();
    await Promise.all([readApp(), anew && readDevices(), anew && readGroup({ anew: true })]);
    live.checking = false;
    draw();
  }

  let looking = false;
  /** How loaded each machine is, asked while this page shows a gauge, and moved in its place. */
  function watchLoads() {
    if (looking || typeof app?.machineLoads !== "function") return;
    looking = true;
    let asked = false;
    let readAt = -Infinity;
    const look = async () => {
      if (asked) return;
      asked = true;
      live.loads = (await Promise.resolve().then(() => app.machineLoads()).catch(() => null)) || {};
      readAt = now();
      asked = false;
      moveGauges(body, live.loads || {});
    };
    live.loads = {};
    void look();
    const stop = every(() => {
      if (left()) return stop();
      // With no gauge in sight — the list, the map not read yet — nothing is asked, and no figure kept past its time.
      const seen = Array.from(body.querySelectorAll("[data-load]")).some((/** @type {any} */ el) => el.getClientRects?.().length !== 0);
      if (seen && globalThis.document?.visibilityState !== "hidden") void look();
      else if (now() - readAt > NEW_MS) live.loads = {};
    }, LOOK_MS);
  }

  return live;
}
