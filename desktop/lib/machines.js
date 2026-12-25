// @ts-check
// The machines one window drives (the owner's remote Filament of 11-06, Part 3): its machines popover's list, kept in
// `<dataDir>\desktop\machines.json` beside the app's settings — Filament's config is not the app's to write — and This
// computer always first, never kept: its Filament is the one the app runs or attached to. Each other machine is its
// Filament's id (its /.well-known/filament), the name it is shown by, the routes it is reached by in the order they are
// tried, and the partition its view keeps its cookie in — one machine's cookie is never another's. A route is a direct
// address — https (tailscale serve's), or plain http to this machine alone (an SSH tunnel's localhost) — or the network
// listener's https with its certificate's pinned fingerprint (services/lan-tls.js), which `pinsFor` gives the view's
// own certificate check, or an SSH tunnel this computer holds (ssh-route.js): its end here, http://127.0.0.1:<port>,
// with the SSH alias and Filament's port on that machine. A kind this app does not know is kept as written and passed
// over. The ways a machine says it has — its network's and its tailnet's — are kept after the person's, marked learned,
// and follow what it says (`setLearnedRoutes`, lib/learn-routes.js). Before a view loads a route — before any cookie goes there — `pickRoute` asks who answers at it, cookie-less, an
// SSH route's tunnel brought up first (`hold`), and takes it only where the machine's own id answers (and, on the
// network, over the pinned certificate alone): its ways all asked at once, the best that answers taken (`rankOf`: this
// computer, the home network, the tailnet, an SSH tunnel, the internet), those that cost more given a head start
// (`HEAD_START_MS`). `machineWatch` says each machine online, reconnecting or offline; `slotOfInput`
// maps Ctrl+1..9 (⌘ on a Mac) to the machines' slots. A machine may be kept disconnected (`off`, the owner's of 11-08):
// listed, its ways and its sign-in kept, but nothing asked of it — no look, no page, no notification — until it is
// connected again (`setMachineOff`). A machine may use this app's browser (`browser`, b-remote): the agent's pages for
// the person's chats there open in this app (lib/machine-browser.js), off until switched on (`setMachineBrowser`). Each
// machine, This computer too, wears a colour and an icon (`colorOf`, `iconOf`, the remote desk of 11-22): chosen in its
// ⋯ (`setMachineLook`), else a colour its id picks and a desktop's icon. Plain Node (NA-D13).
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pinnedFetch } from "../../src/cli/pinned.js";
import { onThisMachine } from "../../src/cli/remotes.js";
import { bodyText } from "../../src/services/machines/client.js";
import { gapWords, protocolGap } from "../../src/services/machine.js";
import { printOf } from "../../src/core/x509.js";
import { deskMachineId, deskMachineName } from "../../src/core/desk-hidden.js";
import { aliasOf, localOf } from "./ssh-route.js";

/** The file in the app's own folder (`<dataDir>\desktop`) the machines are kept in. */
export const MACHINES_FILE = "machines.json";
/** This computer's slot: never kept, always first. */
export const LOCAL_ID = "local";
/** What the machines popover calls this computer. */
export const LOCAL_NAME = "This computer";
/** The most machines a window holds, This computer among them. */
export const MAX_MACHINES = 32;
/** How long a machine that stopped answering is reconnecting before it is offline. */
export const RECONNECT_MS = 30_000;
/** How long one route is given to say who answers there. */
export const ASK_MS = 5000;
/** How long the ways that cost more — an SSH tunnel to bring up, an address on the internet — wait on a better one to answer before they are asked too. */
export const HEAD_START_MS = 1500;
/** How long a better way still being asked is waited on once a worse one answered as the machine. */
export const BETTER_MS = 1000;

/**
 * @typedef {{ kind: "url", url: string, learned?: true }} UrlRoute  an address reached as it is: an SSH tunnel's localhost, tailscale serve's https
 * @typedef {{ kind: "lan", url: string, fingerprint: string, learned?: true }} LanRoute  the network listener's https, its certificate pinned
 *   `learned`: a way the machine said it has (lib/learn-routes.js), not one the person added (`setLearnedRoutes`)
 * @typedef {import("./ssh-route.js").SshRoute} SshRoute  a tunnel this computer holds: its end here, the alias, Filament's port there
 * @typedef {UrlRoute | LanRoute | SshRoute | { kind: string, [k: string]: unknown }} Route  any other kind: a newer app's, kept and passed over
 * @typedef {{ id: string, name: string, routes: Route[], partition: string, addedAt: number | null, local?: true, off?: true, browser?: true, color?: string, icon?: string, member?: string }} Machine
 *   `off`: kept disconnected; `browser`: it may use this app's browser; `member`: the one of the person's machines it is,
 *   by its key's mark (lib/machine-group.js), once that machine said so where it was paired; `color`, `icon`: the ones the person chose for it
 */

/**
 * The colours a machine may wear (the remote desk of 11-22) — the harness's project chips' tones
 * (src/ui/harness/now-list.js) —: its icon's tint in the popover, the chips, the tray and the desk's rows.
 */
export const MACHINE_COLORS = Object.freeze(["blue", "orange", "green", "purple", "teal", "pink", "indigo", "yellow"]);
/** Each colour as the app draws it outside a page (the tray's and a menu's swatch): the dark palette's, which reads on either. */
export const COLOR_HEX = Object.freeze({ blue: "#0a84ff", orange: "#ff9f0a", green: "#30d158", purple: "#bf5af2", teal: "#40c8e0", pink: "#ff375f", indigo: "#5e5ce6", yellow: "#ffd60a" });
/** The icons a machine may wear, by their names in the harness's set (src/ui/harness/lib/icons.js), and each one's words. */
export const MACHINE_ICONS = Object.freeze(["monitor", "laptop", "server", "cloud", "house", "terminal"]);
export const ICON_WORDS = Object.freeze({ monitor: "Desktop", laptop: "Laptop", server: "Server", cloud: "Cloud", house: "Home", terminal: "Terminal" });
/** A colour's or an icon's name where it is one of `list`'s, else "". @param {unknown} v @param {readonly string[]} list */
const oneOf = (v, list) => (typeof v === "string" && list.includes(v) ? v : "");
/**
 * A machine's colour: the one chosen for it, else one its id picks — the same in every window, and none of the person's
 * words. @param {{ id: string, color?: string }} m
 */
export const colorOf = (m) => {
  const own = oneOf(m.color, MACHINE_COLORS);
  if (own) return own;
  let n = 0;
  for (const c of String(m.id)) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return MACHINE_COLORS[n % MACHINE_COLORS.length];
};
/** A machine's icon: the one chosen for it, else a desktop's. @param {{ icon?: string }} m */
export const iconOf = (m) => oneOf(m.icon, MACHINE_ICONS) || "monitor";

/**
 * A Filament's id as kept: /.well-known/filament's (services/machine.js, a UUID), in lower case, never `LOCAL_ID`; ""
 * where it is none (src/core/desk-hidden.js `deskMachineId`, which `filament desk` reads the file by too).
 */
export const idOf = deskMachineId;
/**
 * The partition a machine's view keeps its cookie in: its own, kept across starts. `gen`: a partition anew, which a
 * machine paired again with a certificate it was never paired with moves to — Chromium keeps each certificate's verdict
 * for its partition's life, a refusal and an old yes alike, and no call of Electron's forgets it (measured on Electron
 * 45, the drive of p3-add). A `.` is in no id: one machine's partitions are never another's.
 * @param {string} id @param {number} [gen]
 */
export const partitionOf = (id, gen = 0) => (gen > 0 ? `persist:machine-${id}.${gen}` : `persist:machine-${id}`);
/** Which of a machine's partitions this is, or -1 where it is none of that machine's. @param {string} id @param {unknown} p */
export const partitionGen = (id, p) => {
  const m = /^persist:machine-([a-z0-9_-]{1,64})(?:\.([1-9]\d{0,5}))?$/.exec(String(p ?? ""));
  return m && m[1] === id ? Number(m[2] || 0) : -1;
};
/** The partition kept for a machine, or its first where none of its is. @param {string} id @param {unknown} p */
const keptPartition = (id, p) => (partitionGen(id, p) >= 0 ? String(p) : partitionOf(id));

/**
 * An address a route may hold, as its origin: https, or plain http to this machine alone — an SSH tunnel's localhost.
 * Plain http to another machine is anyone's on the way, and whoever holds that address answers the id it likes (the
 * review of p3-machines), as the command line refuses it (cli/remotes.js). No credentials. @param {unknown} u
 * @returns {string | null}
 */
function urlOf(u) {
  try {
    const x = new URL(String(u));
    if (x.username || x.password) return null;
    if (x.protocol === "https:" || (x.protocol === "http:" && onThisMachine(x.href))) return x.origin;
    return null;
  } catch {
    return null;
  }
}

/**
 * A route as kept, or null where it is none: a direct one needs its address, a network one its https address and its
 * certificate's whole fingerprint, an SSH one its end on this computer's loopback, an alias no option is read in, and
 * Filament's port there; another kind is kept as written, for the app that knows it.
 * @param {any} r @returns {Route | null}
 */
export function routeOf(r) {
  if (!r || typeof r !== "object" || typeof r.kind !== "string" || !r.kind) return null;
  const learned = r.learned === true ? { learned: /** @type {const} */ (true) } : {};
  if (r.kind === "url") {
    const url = urlOf(r.url);
    return url ? { kind: "url", url, ...learned } : null;
  }
  if (r.kind === "lan") {
    const url = urlOf(r.url);
    const fingerprint = printOf(r.fingerprint);
    return url?.startsWith("https:") && fingerprint.length === 95 ? { kind: "lan", url, fingerprint, ...learned } : null;
  }
  if (r.kind === "ssh") {
    const local = localOf(r);
    const alias = aliasOf(r.alias);
    const port = Number(r.port);
    return local && alias && Number.isInteger(port) && port >= 1 && port <= 65535 ? { kind: "ssh", url: `http://127.0.0.1:${local}`, alias, port } : null;
  }
  return { ...r };
}

/** A machine as kept, or null. @param {any} m @returns {Machine | null} */
function keptOf(m) {
  const id = m && typeof m === "object" ? idOf(m.id) : "";
  if (!id) return null;
  const routes = (Array.isArray(m.routes) ? m.routes : []).map(routeOf).filter((r) => r !== null);
  const name = deskMachineName(m.name, id);
  const color = oneOf(m.color, MACHINE_COLORS);
  const icon = oneOf(m.icon, MACHINE_ICONS);
  return { id, name, routes: /** @type {Route[]} */ (routes), partition: keptPartition(id, m.partition), addedAt: Number.isFinite(m.addedAt) ? Number(m.addedAt) : null, ...(m.off === true ? { off: /** @type {const} */ (true) } : {}), ...(m.browser === true ? { browser: /** @type {const} */ (true) } : {}), ...(color ? { color } : {}), ...(icon ? { icon } : {}), ...(typeof m.member === "string" && m.member ? { member: m.member } : {}) };
}

/** Stat-keyed cache of parsed machines.json contents so hot SSE frames and pollers avoid re-reading and parsing disk. @type {Map<string, { sig: string, top: { machines: any[], [k: string]: unknown } | null, kept: Machine[], here: { color?: string, icon?: string } }>} */
const machinesCache = new Map();

/** Stat signature of `file`, or "" if absent. @param {string} file */
function fileSig(file) {
  try {
    const st = statSync(file);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return "";
  }
}

/**
 * Read and cache `file`'s parsed JSON, validated `kept` list, and `here` look, keyed by `(mtimeMs, size)`.
 * @param {string} file
 */
function cachedMachines(file) {
  const sig = fileSig(file);
  const hit = machinesCache.get(file);
  if (hit && hit.sig === sig) return hit;
  /** @type {{ machines: any[], [k: string]: unknown } | null} */
  let top;
  if (!sig) top = { machines: [] };
  else {
    try {
      const v = JSON.parse(readFileSync(file, "utf8"));
      top = Array.isArray(v?.machines) ? v : null;
    } catch {
      top = null;
    }
  }
  /** @type {Machine[]} */
  const kept = [];
  for (const m of top?.machines || []) {
    const k = keptOf(m);
    if (k && !kept.some((x) => x.id === k.id)) kept.push(k);
  }
  const entry = { sig, top, kept, here: lookOf(top?.here) };
  machinesCache.set(file, entry);
  if (machinesCache.size > 32) {
    const oldest = machinesCache.keys().next().value;
    if (oldest !== undefined) machinesCache.delete(oldest);
  }
  return entry;
}

/**
 * The file as written, or `null` where a file is there and does not read as a list of machines — a hand edit's stray
 * comma, a newer app's shape: never taken for none, so a write sets it aside first (`keep`). None there: no machine.
 * @param {string} file @returns {{ machines: any[], [k: string]: unknown } | null}
 */
function fileOf(file) {
  return cachedMachines(file).top;
}

/**
 * This computer's colour and icon, kept beside the machines (`here`) — it is never kept as one —: those chosen, none
 * where none was. @param {string} file @returns {{ color?: string, icon?: string }}
 */
export const readHere = (file) => ({ ...cachedMachines(file).here });
/** A look as written, as this app reads it: the colour and icon that are its own. @param {any} h @returns {{ color?: string, icon?: string }} */
const lookOf = (h) => {
  const color = oneOf(h?.color, MACHINE_COLORS);
  const icon = oneOf(h?.icon, MACHINE_ICONS);
  return { ...(color ? { color } : {}), ...(icon ? { icon } : {}) };
};

/**
 * This computer's slot: its Filament at `origin`, in the app's own session (no partition).
 * @param {string} origin
 * @returns {Machine}
 */
export const localMachine = (origin) => ({ id: LOCAL_ID, name: LOCAL_NAME, routes: [{ kind: "url", url: origin }], partition: "", addedAt: null, local: true });

/**
 * The machines kept, as the file says them — one that does not read is none, a machine named twice is its first, This
 * computer's id is no kept machine's.
 * @param {string} file
 * @returns {Machine[]}
 */
export function readKept(file) {
  return cachedMachines(file).kept.map((m) => ({ ...m, routes: m.routes.map((r) => ({ ...r })) }));
}

/**
 * The window's machines: This computer first, at `origin`, then the machines kept, in the order they were added.
 * @param {string} file @param {string} origin
 * @returns {Machine[]}
 */
export const readMachines = (file, origin) => [{ ...localMachine(origin), ...readHere(file) }, ...readKept(file)];

/**
 * @typedef {{ now?: number, log?: (line: string) => void }} KeepOpts  `log`: where a file set aside is said
 */

/**
 * Keep the list whole, through a temporary file. A file there that does not read is set aside first — beside it, named
 * for when — never written over (the review of p3-machines); what each machine's entry holds beyond what this app reads
 * is kept with it, and what the file holds beside the list — This computer's colour and icon (`here`, given anew where
 * `here` is) among it.
 * @param {string} file @param {readonly Machine[]} list @param {KeepOpts} [o] @param {{ color?: string, icon?: string }} [here]
 */
function keep(file, list, { now = Date.now(), log = () => {} } = {}, here) {
  const top = fileOf(file);
  if (top === null) {
    const aside = `${file}.unread-${now}`;
    renameSync(file, aside);
    log(`machines: ${file} did not read; set aside as ${aside}`);
  }
  /** @type {Map<string, any>} */
  const raw = new Map();
  for (const e of top?.machines || []) {
    const id = e && typeof e === "object" ? idOf(e.id) : "";
    if (id && !raw.has(id)) raw.set(id, e);
  }
  const machines = list
    .filter((m) => !m.local)
    .map((m) => {
      const e = { ...raw.get(m.id), id: m.id, name: m.name, routes: m.routes, partition: keptPartition(m.id, m.partition), addedAt: m.addedAt };
      // Connected: no mark left of the time it was not; nor of a browser switched off.
      if (m.off) e.off = true;
      else delete e.off;
      if (m.browser) e.browser = true;
      else delete e.browser;
      if (m.member) e.member = m.member;
      else delete e.member;
      // A colour or icon goes where it was put back alone (`setMachineLook`, its key there and empty): one a newer app
      // chose, which this one does not read, stays as written (the review of s1a).
      for (const k of /** @type {const} */ (["color", "icon"])) {
        if (m[k]) e[k] = m[k];
        else if (k in m) delete e[k];
      }
      return e;
    });
  const { machines: _list, here: wasHere, ...beside } = top || { machines: [] };
  const h = here === undefined ? wasHere : here;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify({ ...beside, machines, ...(h && typeof h === "object" && Object.keys(h).length ? { here: h } : {}) }, null, 2), { flush: true });
  renameSync(`${file}.tmp`, file);
  machinesCache.delete(file);
}

/**
 * Add a machine, or — its id kept already — take its name and put its routes first, those it had after them: a machine
 * paired again by another address keeps the ways it was reached; `partition`, one of its own it moved to (`partitionOf`),
 * else the one it had. One paired again is connected, and may use this app's browser as it might. Throws in words for
 * one that is none.
 * @param {string} file @param {{ id: string, name?: string, routes: Route[], partition?: string }} m @param {KeepOpts} [o]
 * @returns {Machine}
 */
export function addMachine(file, m, o = {}) {
  const id = idOf(m?.id);
  if (!id) throw new Error(`a machine is named by its Filament's id, letters, digits, - and _: not ${JSON.stringify(m?.id)}`);
  const routes = (m.routes || []).map(routeOf).filter((r) => r !== null);
  if (!routes.length) throw new Error("a machine needs a way to reach it: an https address, plain http on this machine (an SSH tunnel), or the network's https with its certificate's fingerprint");
  const all = readKept(file);
  const had = all.find((x) => x.id === id);
  const same = (/** @type {Route} */ a, /** @type {Route} */ b) => a.kind === b.kind && a.url === b.url;
  const merged = [...routes, ...(had?.routes || []).filter((r) => !routes.some((n) => same(n, /** @type {Route} */ (r))))];
  const got = /** @type {Machine} */ (keptOf({ id, name: m.name || had?.name || id, routes: merged, partition: m.partition || had?.partition, addedAt: had?.addedAt ?? o.now ?? Date.now(), browser: had?.browser, color: had?.color, icon: had?.icon }));
  if (!had && all.length >= MAX_MACHINES - 1) throw new Error(`this window holds ${MAX_MACHINES} machines at most: remove one first`);
  keep(file, had ? all.map((x) => (x.id === id ? got : x)) : [...all, got], o);
  return got;
}

/** Whether a way is one its machine said it has (`setLearnedRoutes`), not one the person added. @param {Route} r */
export const isLearned = (r) => /** @type {any} */ (r).learned === true;
/**
 * Whether a way is this computer's own port to the machine over a line (src/services/link): its Filament here dials it
 * from wherever this computer is, as a connection to that port comes. @param {Route} r
 */
export const isLine = (r) => r?.kind === "lan" && String(r.url).startsWith("https://127.0.0.1:");
/** A machine's line as this window's Filament says it (GET /group `near`), as a learned way. @param {any} near @returns {Route | null} */
export const lineRoute = (near) => {
  const r = near ? routeOf({ kind: "lan", url: near.url, fingerprint: near.fingerprint, learned: true }) : null;
  return r && isLine(r) ? r : null;
};

/**
 * The ways a machine said it has (lib/learn-routes.js), kept after the ways the person added, in the place of those it
 * said before: one it no longer says goes, and the person's are never touched — an address one of theirs holds is
 * theirs. Only a direct way or the network's is learned. → the machine as kept now, and whether its ways changed; null
 * where none of that id is kept.
 * @param {string} file @param {string} id @param {readonly Route[]} learned @param {KeepOpts} [o]
 * @returns {{ machine: Machine, changed: boolean } | null}
 */
export function setLearnedRoutes(file, id, learned, o = {}) {
  const all = readKept(file);
  const had = all.find((x) => x.id === idOf(id));
  if (!had) return null;
  const own = had.routes.filter((r) => !isLearned(r));
  /** @type {Route[]} */
  const got = [];
  for (const r of learned) {
    const k = routeOf({ ...r, learned: true });
    if (!k || (k.kind !== "url" && k.kind !== "lan")) continue;
    if ([...own, ...got].some((x) => x.url === k.url)) continue;
    got.push(k);
  }
  const routes = [...own, ...got];
  if (JSON.stringify(routes) === JSON.stringify(had.routes)) return { machine: had, changed: false };
  const m = { ...had, routes };
  keep(file, all.map((x) => (x.id === had.id ? m : x)), o);
  return { machine: m, changed: true };
}

/** Remove a machine; whether one went. Its partition's cookie is the shell's to clear. @param {string} file @param {string} id @param {KeepOpts} [o] */
export function removeMachine(file, id, o = {}) {
  const all = readKept(file);
  const left = all.filter((x) => x.id !== idOf(id));
  if (left.length === all.length) return false;
  keep(file, left, o);
  return true;
}

/**
 * A machine disconnected (`off`) or connected again, kept so — its ways, its partition, its sign-in there as they
 * were; the machine as it is now, or null where none has that id (This computer's is never off).
 * @param {string} file @param {string} id @param {boolean} off @param {KeepOpts} [o]
 */
export function setMachineOff(file, id, off, o = {}) {
  const all = readKept(file);
  const had = all.find((x) => x.id === idOf(id));
  if (!had) return null;
  const { off: _was, ...rest } = had;
  /** @type {Machine} */
  const got = off ? { ...rest, off: true } : rest;
  keep(file, all.map((x) => (x.id === had.id ? got : x)), o);
  return got;
}

/**
 * A machine let use this app's browser, or not, kept so; the machine as it is now, or null where none has that id.
 * @param {string} file @param {string} id @param {boolean} on @param {KeepOpts} [o]
 */
export function setMachineBrowser(file, id, on, o = {}) {
  const all = readKept(file);
  const had = all.find((x) => x.id === idOf(id));
  if (!had) return null;
  const { browser: _was, ...rest } = had;
  /** @type {Machine} */
  const got = on ? { ...rest, browser: true } : rest;
  keep(file, all.map((x) => (x.id === had.id ? got : x)), o);
  return got;
}

/**
 * A machine of the window's tied to the one of the person's it is, by its key's mark; one paired again is tied anew
 * (`addMachine`). @param {string} file @param {string} id @param {string} mark @param {KeepOpts} [o]
 */
export function setMachineMember(file, id, mark, o = {}) {
  const all = readKept(file);
  const had = all.find((x) => x.id === idOf(id));
  if (!had) return null;
  /** @type {Machine} */
  const got = { ...had, member: mark };
  keep(file, all.map((x) => (x.id === had.id ? got : x)), o);
  return got;
}

/**
 * Call a machine another name; the machine as it is now, or null where none has that id.
 * @param {string} file @param {string} id @param {string} name @param {KeepOpts} [o]
 */
export function renameMachine(file, id, name, o = {}) {
  const all = readKept(file);
  const had = all.find((x) => x.id === idOf(id));
  const n = String(name ?? "").trim().slice(0, 64);
  if (!had || !n) return null;
  const got = { ...had, name: n };
  keep(file, all.map((x) => (x.id === had.id ? got : x)), o);
  return got;
}

/**
 * A machine's colour or its icon chosen (its ⋯ in the popover), kept so; null puts back the one it would have
 * (`colorOf`, `iconOf`). This computer's is kept beside the machines (`readHere`). The machine as it is now, or null
 * where none has that id or the colour or icon is none of the app's.
 * @param {string} file @param {string} id @param {{ color?: string | null, icon?: string | null }} look @param {KeepOpts} [o]
 * @returns {Machine | { color?: string, icon?: string } | null}
 */
export function setMachineLook(file, id, look, o = {}) {
  /** @param {unknown} v @param {readonly string[]} list @returns {string | null | undefined}  undefined: none of the app's */
  const chosen = (v, list) => (v === null ? null : oneOf(v, list) || undefined);
  const color = "color" in look ? chosen(look.color, MACHINE_COLORS) : null;
  const icon = "icon" in look ? chosen(look.icon, MACHINE_ICONS) : null;
  if (color === undefined || icon === undefined) return null;
  // What the look names, its key there either way: empty, put back (`keep`).
  const named = { ...("color" in look ? { color: color || undefined } : {}), ...("icon" in look ? { icon: icon || undefined } : {}) };
  const all = readKept(file);
  if (id === LOCAL_ID) {
    // This computer's as written, a newer app's colour or icon in it kept where this look names none.
    const raw = fileOf(file)?.here;
    const here = /** @type {Record<string, unknown>} */ ({ ...(raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}), ...named });
    for (const k of Object.keys(here)) if (here[k] === undefined) delete here[k];
    keep(file, all, o, here);
    return lookOf(here);
  }
  const had = all.find((x) => x.id === idOf(id));
  if (!had) return null;
  keep(file, all.map((x) => (x.id === had.id ? /** @type {Machine} */ ({ ...had, ...named }) : x)), o);
  return readKept(file).find((x) => x.id === had.id) ?? null;
}

/** A host as a URL names it, unbracketed and in lower case. @param {string} h */
const bare = (h) => String(h || "").replace(/^\[|\]$/g, "").toLowerCase();

/**
 * The fingerprints a machine's network routes pin for a host — the view's own connection is checked against them (its
 * session's certificate check), as `pickRoute`'s was: a machine's cookie goes over the certificate it was paired with
 * alone (the review of p3-machines). None where the host is no network route's.
 * @param {Machine} machine @param {string} hostname
 * @returns {string[]}
 */
export function pinsFor(machine, hostname) {
  const h = bare(hostname);
  return machine.routes.filter((r) => r.kind === "lan" && bare(new URL(String(r.url)).hostname) === h).map((r) => String(/** @type {LanRoute} */ (r).fingerprint));
}

/**
 * The most of a route's answer that is read, in bytes: who answers there, its id, name and version, is a few hundred,
 * where whatever answers at an address that means harm would send on without end.
 */
const ANSWER_MAX = 1024 * 1024;

/**
 * What a route says of who answers there, cookie-less: its /.well-known/filament — over the pinned certificate alone on
 * the network, where another certificate ends the connection before a byte is sent. `signal`: the ask let go of, a
 * better way having answered. Injected in tests.
 * @typedef {(route: Route, path: string, o: { timeoutMs: number, signal?: AbortSignal }) => Promise<{ status: number, json: any }>} Ask
 * @type {Ask}
 */
export const askRoute = async (route, path, { timeoutMs, signal }) => {
  const f = route.kind === "lan" ? pinnedFetch(String(route.fingerprint)) : fetch;
  const ends = AbortSignal.timeout(timeoutMs);
  const r = await f(`${route.url}${path}`, { signal: signal ? AbortSignal.any([ends, signal]) : ends, credentials: "omit", redirect: "manual" });
  // Past ANSWER_MAX it is read no further, and the route is passed over in words.
  const text = await bodyText(r, ANSWER_MAX, "it", `GET ${path}`);
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: r.status, json };
};

/** Why a route was passed over, in words. @param {any} e @param {Route} route @param {number} timeoutMs */
function failWords(e, route, timeoutMs) {
  for (let x = e, n = 0; x && n < 5; x = x.cause, n++) {
    if (x.code === "FILAMENT_PIN") return `${route.url} answered with another certificate than the one paired: nothing was sent`;
    // The port is this computer's: what does not answer is the machine, wherever it is.
    if (n === 0 && isLine(route)) return "it does not answer from anywhere either: it is off or asleep, or its home's address is another now";
    if (x.code === "ECONNREFUSED") return `nothing listens at ${route.url}`;
    if (x.name === "TimeoutError") return `no answer from ${route.url} in ${Math.round(timeoutMs / 1000)} s`;
    if (x.code === "ENOTFOUND" || x.code === "EAI_AGAIN") return `${new URL(String(route.url)).hostname} is not found`;
  }
  return `${route.url} could not be asked: ${e?.message || e}`;
}

/**
 * Why no Filament answered through an SSH tunnel that is up: too slow, or none there — or its SSH server forwards no
 * port. @param {any} e @param {SshRoute} ssh @param {number} timeoutMs
 */
function tunnelWords(e, ssh, timeoutMs) {
  for (let x = e, n = 0; x && n < 5; x = x.cause, n++)
    if (x.name === "TimeoutError") return `no answer from Filament on ${ssh.alias} through the tunnel in ${Math.round(timeoutMs / 1000)} s`;
  return `no Filament answers on ${ssh.alias} at port ${ssh.port} through the tunnel: is it running there, and does its SSH server let a port be forwarded (AllowTcpForwarding)?`;
}

/** Whether a host is the tailnet's: a MagicDNS name, or a Tailscale address (100.64.0.0/10, fd7a:115c:a1e0::/48). @param {string} h */
const onTailnet = (h) => {
  if (h.endsWith(".ts.net") || /^fd7a:115c:a1e0:/i.test(h)) return true;
  const m = /^100\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h);
  return !!m && Number(m[1]) >= 64 && Number(m[1]) <= 127;
};

/** What a route is ranked as, the best first (`rankOf`). */
export const RANKS = Object.freeze({ here: 0, lan: 1, tailnet: 2, ssh: 3, internet: 4, line: 5, unknown: 6 });
/** The rank from which a way costs more — an SSH tunnel to bring up, someone else's servers on the way, a line to dial —: given a head start. */
const DEAR = RANKS.ssh;

/** Whether a host is an address of a network of one's own: a private, link-local or loopback IPv4 or IPv6 address. @param {string} h */
const ownNetwork = (h) => {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  return /^(f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/i.test(h) || h === "::1";
};
/** Whether a host is an address, not a name. @param {string} h */
const isAddress = (h) => /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(":");

/**
 * How good a way to a machine a route is, the best first, by where its address is: this computer itself (plain http,
 * which a route holds on its loopback alone — another Filament here, a tunnel held by hand), the home network (a
 * private address, or the network listener's at a name), the tailnet (a *.ts.net name or a Tailscale address), an SSH
 * tunnel this app holds, the internet (any other address, through whoever serves it), a line dialled from here
 * (`isLine`), a kind this app does not know.
 * The network listener's route goes by its address as any other: one kept at the machine's tailnet address is the
 * tailnet's. @param {Route} route @returns {number}
 */
export function rankOf(route) {
  if (route?.kind === "ssh") return RANKS.ssh;
  if (route?.kind !== "url" && route?.kind !== "lan") return RANKS.unknown;
  if (isLine(route)) return RANKS.line;
  try {
    const u = new URL(String(route.url));
    if (u.protocol === "http:") return RANKS.here;
    const h = bare(u.hostname);
    if (onTailnet(h)) return RANKS.tailnet;
    if (ownNetwork(h)) return RANKS.lan;
    // A name the network listener was paired at is one of the home network's (a router's, mDNS's).
    return route.kind === "lan" && !isAddress(h) ? RANKS.lan : RANKS.internet;
  } catch {
    return RANKS.unknown;
  }
}

/**
 * The route a machine's view loads: its routes all asked at once who answers there (`ask`), the best (`rankOf`, then
 * their order) where the machine's own id answers — another machine at an address, or no Filament, is passed over, and
 * said why. It is taken once every better one failed, or `betterMs` after it answered while a better one is still asked
 * (a later look moves to that one, lib/rail.js); the asks still under way are let go of. Those that cost more — an SSH
 * route, whose tunnel is brought up first (`hold`: null, or why not; with none to hold it, it is asked as it is), an
 * address on the internet — are asked once `headStartMs` passed with no answer, or every better one failed. A kind this
 * app does not know is passed over. Null `route` where none answers, with each route's why in their order — `wrong`
 * where another machine answered there. The machine answering on a wire this app does not speak (services/machine.js
 * `protocolGap`) is no way to it either: `update` says which side must update, and the route where it answered — its
 * own page still opens there, at the person's word (lib/rail.js `updatePage`) —, its why last of those tried.
 * @param {Machine} machine @param {{ ask?: Ask, timeoutMs?: number, hold?: (route: Route) => Promise<string | null>, headStartMs?: number, betterMs?: number }} [o]
 * @returns {Promise<{ route: Route | null, name: string | null, version: string | null, tried: Tried[], update?: Update }>}
 */
export async function pickRoute(machine, { ask = askRoute, timeoutMs = ASK_MS, hold, headStartMs = HEAD_START_MS, betterMs = BETTER_MS } = {}) {
  /** Why each route was passed over, by its place. @type {(Tried | null)[]} */
  const fails = machine.routes.map(() => null);
  /** What answered as the machine, by its place. @type {Map<number, { route: Route, name: string | null, version: string | null, side: "there" | "here" | null }>} */
  const found = new Map();
  const ways = machine.routes.map((route, i) => ({ route, i, rank: rankOf(route) }));
  for (const w of ways)
    if (w.route.kind !== "url" && w.route.kind !== "lan" && w.route.kind !== "ssh") fails[w.i] = { url: String(w.route.url ?? ""), why: `this app does not know a ${w.route.kind} route: update it` };
  const order = ways.filter((w) => !fails[w.i]).sort((a, b) => a.rank - b.rank || a.i - b.i);
  /** @type {Set<number>} */
  const started = new Set();
  /** @type {Set<number>} */
  const settled = new Set();
  const letGo = new AbortController();
  return new Promise((resolve) => {
    let done = false;
    // Weighed once each cheaper way is under way: one whose ask threw at once does not start the dearer ones early.
    let begun = false;
    // Once a worse way answered, a better one still asked is waited on `betterMs` at most.
    let patient = true;
    let waiting = false;
    /** @type {ReturnType<typeof setTimeout>[]} */
    const timers = [];
    /** @param {number} ms @param {() => void} fn */
    const later = (ms, fn) => {
      const t = setTimeout(fn, ms);
      t.unref?.();
      timers.push(t);
    };
    const tried = () => /** @type {Tried[]} */ (fails.filter(Boolean));
    /** @param {Awaited<ReturnType<typeof pickRoute>>} r */
    const end = (r) => {
      if (done) return;
      done = true;
      for (const t of timers) clearTimeout(t);
      letGo.abort();
      resolve(r);
    };
    const settle = () => {
      if (done || !begun) return;
      for (const w of order) {
        const got = found.get(w.i);
        if (got && !got.side) return end({ route: got.route, name: got.name, version: got.version, tried: tried() });
        if (got?.side) {
          // Its words last, where each reader of the why takes it: another way's failure is no reason here (the review of x14).
          const gap = { url: String(got.route.url ?? ""), why: gapWords(got.side, { name: machine.name, version: got.version }) };
          fails[w.i] = null;
          return end({ route: null, name: got.name, version: got.version, tried: [...tried(), gap], update: { side: got.side, route: got.route } });
        }
        if (settled.has(w.i) || (!patient && found.size)) continue;
        // A better way is still asked; one not asked yet costs more, and every better one failed: those asked now.
        if (!started.has(w.i)) dear();
        return;
      }
      end({ route: null, name: null, version: null, tried: tried() });
    };
    /** @param {{ route: Route, i: number }} w */
    const run = async ({ route, i }) => {
      started.add(i);
      const url = String(route.url ?? "");
      const ssh = route.kind === "ssh" ? /** @type {SshRoute} */ (route) : null;
      try {
        const why = ssh && hold ? await hold(ssh) : null;
        if (why) fails[i] = { url, why };
        else if (!done) {
          const { status, json } = await ask(route, "/.well-known/filament", { timeoutMs, signal: letGo.signal });
          if (status !== 200 || typeof json?.id !== "string") fails[i] = { url, why: `what answers at ${url} is no Filament (HTTP ${status})` };
          else if (!machine.local && String(json.id).toLowerCase() !== machine.id) fails[i] = { url, why: `${url} is ${String(json.name || json.id)} (${json.id}), not ${machine.name}: nothing was sent there`, wrong: true };
          else found.set(i, { route, name: typeof json.name === "string" ? json.name : null, version: typeof json.version === "string" ? json.version : null, side: protocolGap(json) });
        }
      } catch (/** @type {any} */ e) {
        fails[i] = { url, why: ssh ? tunnelWords(e, ssh, timeoutMs) : failWords(e, route, timeoutMs) };
      }
      settled.add(i);
      settle();
      if (!done && found.has(i) && !waiting) {
        waiting = true;
        later(betterMs, () => {
          patient = false;
          settle();
        });
      }
    };
    const dear = () => {
      for (const w of order) if (w.rank >= DEAR && !started.has(w.i)) void run(w);
    };
    for (const w of order) if (w.rank < DEAR) void run(w);
    later(headStartMs, () => void (!done && !found.size && dear()));
    begun = true;
    settle();
  });
}

/**
 * @typedef {{ url: string, why: string, wrong?: true }} Tried  a route passed over, and why; `wrong`: another machine answered there
 * @typedef {{ side: "there" | "here", route: Route }} Update  the machine answered at `route` on a wire this app does not
 *   speak: `there`, its Filament is to be updated; `here`, this app
 * @typedef {"online" | "reconnecting" | "offline" | "disconnected"} MachineStatus  `disconnected`: kept off, never asked
 * @typedef {{ status: MachineStatus, silentSince: number | null, why: string | null }} Watched
 */

/**
 * A machine as one look found it: `online` while it answers; once it stops, `reconnecting` for `RECONNECT_MS` — the
 * view keeps its page and the next looks try again — then `offline`, with the last why. A machine that has never
 * answered since the app started counts from its first look. `wrong`: an address answered as another machine — no
 * waiting on that one: offline at once.
 * @param {Watched | null} prev @param {{ answered: boolean, why?: string | null, wrong?: boolean }} look @param {number} now
 * @returns {Watched}
 */
export function machineWatch(prev, { answered, why = null, wrong = false }, now) {
  if (answered) return { status: "online", silentSince: null, why: null };
  const since = prev?.silentSince ?? now;
  return { status: wrong || now - since >= RECONNECT_MS ? "offline" : "reconnecting", silentSince: since, why: why ?? prev?.why ?? null };
}

/**
 * The machines' slot a key press names: Ctrl+1..9 — ⌘ on a Mac — with no other modifier, its number; null for any other.
 * Read from Electron's `before-input-event` input by the key's place (`code`): on a French keyboard Ctrl+1's `key`
 * is "&" (the review of p3-machines).
 * @param {{ type?: string, key?: string, code?: string, control?: boolean, meta?: boolean, alt?: boolean, shift?: boolean }} input @param {string} [platform]
 * @returns {number | null}
 */
export function slotOfInput(input, platform = process.platform) {
  if (input?.type !== undefined && input.type !== "keyDown") return null;
  const mod = platform === "darwin" ? input?.meta && !input?.control : input?.control && !input?.meta;
  if (!mod || input?.alt || input?.shift) return null;
  const by = /^(?:Digit|Numpad)([1-9])$/.exec(String(input?.code ?? ""));
  if (by) return Number(by[1]);
  return input?.code === undefined && /^[1-9]$/.test(String(input?.key)) ? Number(input.key) : null;
}

/** The machine in a slot (1..9), or null where the window holds none there. @param {readonly Machine[]} machines @param {number} n */
export const machineInSlot = (machines, n) => (Number.isInteger(n) && n >= 1 && n <= 9 ? machines[n - 1] ?? null : null);
