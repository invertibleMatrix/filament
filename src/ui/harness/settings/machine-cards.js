// @ts-check
// Settings › Machines' list: every machine and device as one entry — what is paired here, the app's other machines and
// the person's own joined by machine —, the groups they stand in, and how each is now, in a few words. Pure.
import { agoWords, deviceWords, sentence } from "./machine-words.js";

/**
 * A machine as the page knows it: its app paired here, its agents' device here, the window's line to it, and what it is
 * to the person (services/group), each where there is one.
 * @typedef {{ key: string, name: string, app: any, agents: any, row: any, yours?: any }} Card
 * One entry of the list: a machine's card, a device's, or this computer. `dot`: how it is, beside its name.
 * @typedef {{ key: string, name: string, icon: keyof typeof import("../lib/icons.js").ICONS, words: string, dot: "" | "up" | "warn" | "off", card?: Card, device?: any }} Entry
 */

/** The name the desktop app pairs its window by on another machine (desktop/lib/add-machine.js `deviceNameHere`). */
const APP_NAMED = "Filament app on ";
/**
 * One card per machine (the owner's redesign of 11-09): another machine's app paired here (`app`, a full or view device
 * its desktop app claimed), its agents' device here (`agents`, the one not revoked), and this window's line to it
 * (`row`, the app's other machines, lib/machine-agents.js `AgentsRow`), each where there is one. A device is a machine's
 * app where its claim named that machine (`machine`), an agents' device was minted under it, or the app's own name for
 * it says so; a card takes its `row` by that machine's id, else by a name that one card and one row alone have. What is
 * no machine's — a browser, a command line, a machine's second app device, an agents' device revoked on its own — is
 * `loose`, listed apart. Each of the person's machines (`yours`, services/group) is on its card, or on one of its own.
 * @param {any[]} devices  GET /remote/devices's @param {any[]} [rows]  the app's other machines @param {any[]} [yours]  GET /group's
 * @returns {{ cards: Card[], loose: any[] }}
 */
export function machinesOf(devices, rows = [], yours = []) {
  const people = devices.filter((d) => d.scope !== "agent");
  const agents = devices.filter((d) => d.scope === "agent");
  // One let in by the machine's own key is minted under no device of its app's: it says its machine itself.
  const agentsOf = (/** @type {any} */ d) => agents.find((a) => a.of === d.id && a.revokedAt == null) ?? agents.find((a) => !a.of && a.machine && a.machine === d.machine && a.revokedAt == null) ?? null;
  const isApp = (/** @type {any} */ d) => (!!d.machine && d.kind !== "cli") || agents.some((a) => a.of === d.id) || (d.kind === "browser" && String(d.name).startsWith(APP_NAMED));
  const nameOf = (/** @type {any} */ d) => agents.find((a) => a.of === d.id && a.from)?.from || (String(d.name).startsWith(APP_NAMED) ? String(d.name).slice(APP_NAMED.length) : String(d.name));
  /** @type {Card[]} */
  const cards = [];
  /** @type {any[]} */
  const loose = [];
  // Live apps first, and of those the one its machine's agents came in by: one beside it — revoked, or paired again
  // from a window that kept its old sign-in — is listed apart, with its Forget, or its own agents' pills.
  const rank = (/** @type {any} */ d) => (d.revokedAt != null ? 2 : agentsOf(d) ? 0 : 1);
  const apps = people.filter(isApp).sort((a, b) => rank(a) - rank(b));
  for (const d of apps) {
    const key = d.machine || `name:${nameOf(d).toLowerCase()}`;
    const name = nameOf(d).toLowerCase();
    // The same machine: its id, or its name where either was paired before the claim named the machine (rd-id).
    if (cards.some((c) => c.key === key || ((!d.machine || !c.app.machine) && c.name.toLowerCase() === name))) loose.push(d);
    else cards.push({ key, name: nameOf(d), app: d, agents: d.revokedAt == null ? agentsOf(d) : null, row: null });
  }
  for (const a of agents)
    if (a.revokedAt == null && !people.some((d) => d.id === a.of)) {
      const name = String(a.from || a.name);
      const key = a.machine || `name:${name.toLowerCase()}`;
      const had = cards.find((c) => c.key === key && !c.agents);
      if (had) had.agents = a;
      else if (cards.some((c) => c.agents === a)) continue;
      else if (!cards.some((c) => c.key === key)) cards.push({ key, name, app: null, agents: a, row: null });
    }
  loose.unshift(...people.filter((d) => !isApp(d)));
  // An agents' device revoked alone, or whose full device is forgotten, is on no card: listed apart, to forget. One
  // revoked with its full device goes when that is forgotten (devices.js `forget`).
  loose.push(...agents.filter((a) => a.revokedAt != null && !people.some((d) => d.id === a.of && d.revokedAt != null)));
  const named = (/** @type {string} */ n) => n.toLowerCase();
  for (const x of rows) {
    const id = String(x.id).toLowerCase();
    const n = named(String(x.name));
    const byId = cards.find((c) => c.app?.machine === id);
    const alike = cards.filter((c) => named(c.name) === n);
    const byName = !byId && alike.length === 1 && rows.filter((y) => named(String(y.name)) === n).length === 1 && !alike[0].row && !alike[0].app?.machine ? alike[0] : null;
    const card = byId || byName;
    if (card) card.row = x;
    else cards.push({ key: id, name: String(x.name), app: null, agents: null, row: x });
  }
  for (const x of yours) {
    // One that has not said yet who it is has no id, and is no other's card.
    const card = x.id ? cards.find((c) => c.key === x.id || c.app?.machine === x.id || c.agents?.machine === x.id || String(c.row?.id ?? "").toLowerCase() === x.id) : null;
    if (card) card.yours = x;
    else cards.push({ key: x.id || x.mark, name: String(x.name), app: null, agents: null, row: null, yours: x });
  }
  for (const c of cards) if (c.row || c.yours) c.name = String((c.row || c.yours).name);
  return { cards, loose };
}

/** How a machine the app asked is, by its state in the map's snapshot (services/machines/map.js). @type {Record<string, [Entry["dot"], string]>} */
const ASKED = { online: ["up", "Online"], disconnected: ["off", "Disconnected in this window"], offline: ["warn", "No answer"], refused: ["warn", "Sign in again"], update: ["warn", "Update needed"], unknown: ["off", "Not checked yet"] };

/**
 * What another machine lets this one do: as its row says it where it answered — a press moves the row at once —, else as
 * the app's snapshot last had it. Its models count where they are used here, whatever it lends.
 * @param {any} x  the app's row @param {any} asked  its `outgoing` in the snapshot @param {boolean} used @returns {Set<string>}
 */
export function heldThere(x, asked, used) {
  /** @type {Set<string>} */
  const held = new Set((asked?.grants || []).filter((/** @type {string} */ g) => g !== "models" && !(x?.ready && ((g === "agents" && x.on === false) || (g === "full" && x.full === false)))));
  if (x?.on) held.add("agents");
  if (x?.full) held.add("full");
  if (used) held.add("models");
  return held;
}

/** When either of a machine's devices was last here, or 0. @param {Card} c */
export const seenAt = (c) => Math.max(0, Number(c.app?.lastSeenAt) || 0, Number(c.agents?.lastSeenAt) || 0);

/**
 * How a machine is now, in its row: shut out here first, then as the app that asked it says, then as Filament here last
 * heard from it. @param {Card} c @param {any} asked  its `outgoing` in the map's snapshot, where the app read one
 * @param {number} now @returns {[Entry["dot"], string]}
 */
export function stateOf(c, asked, now) {
  const y = c.yours;
  const x = c.row;
  if (y?.blocked) return ["warn", "Shut out here"];
  const seen = seenAt(c);
  // It said so itself, and has said nothing since: only an answer to this window is newer.
  if (y?.waking && !y.waking.failed) return ["warn", "Waking…"];
  if (y?.asleep && asked?.state !== "online") return ["off", `Asleep · ${agoWords(now - y.asleep)}`];
  const ago = seen ? `seen ${agoWords(now - seen)}` : "";
  /** @param {[Entry["dot"], string]} s @returns {[Entry["dot"], string]} */
  const said = ([dot, words]) => {
    if (dot === "up") {
      const a = asked?.activity;
      return [dot, [words, y?.line ? "from anywhere" : "", a?.needs ? `${a.needs} need${a.needs === 1 ? "s" : ""} you` : a?.works ? `${a.works} running` : ""].filter(Boolean).join(" · ")];
    }
    return [dot, words === "No answer" && ago ? `${words} · ${ago}` : words];
  };
  if (asked && asked.state !== "unknown") return said(ASKED[asked.state] || ASKED.unknown);
  if (x?.ready) return said(ASKED.online);
  if (x?.update) return said(ASKED.update);
  if (x?.away === "quiet") return said(ASKED.offline);
  if (x?.away === "off") return said(ASKED.disconnected);
  // One that answers and says why not: it refuses this one, or something stands between the two.
  if (y?.last?.answered && y.last.words) return ["warn", "Needs a look"];
  if (y?.last) return y.last.answered ? said(["up", now - y.last.at < 60_000 ? "Online" : `Answered ${agoWords(now - y.last.at)}`]) : ["warn", ago ? `No answer · ${ago}` : "No answer"];
  if (c.app?.revokedAt != null) return ["off", `Unlinked ${agoWords(now - c.app.revokedAt)}`];
  if (x?.words) return ["warn", "Not ready"];
  return ["off", ago ? sentence(ago) : x ? "Not checked yet" : "Not seen yet"];
}

/** A machine's mark: a phone, a server the person rents or one that says so, a Mac's, any other computer. @param {Card} c @param {any} asked @returns {Entry["icon"]} */
const iconOf = (c, asked) => (c.yours?.kind === "phone" ? "smartphone" : c.yours?.role === "rented" || (c.yours?.kind === "server" && !asked?.system) || asked?.system === "linux" ? "server" : asked?.system === "darwin" || /mac\s?book|laptop/i.test(c.name) ? "laptop" : "monitor");
/** A device's: a command line, a phone's browser, any other. @param {any} d @returns {Entry["icon"]} */
const deviceIcon = (d) => (d.scope === "agent" ? "bot" : d.kind === "cli" ? "terminal" : /iphone|ipad|android|phone/i.test(String(d.name)) ? "smartphone" : "globe");

/** A device's key in the list, apart from every machine's. @param {any} d */
export const deviceKey = (d) => `device:${d.id}`;

/**
 * The list's groups in their order, the empty ones left out: the person's machines, the servers they rent, those one
 * window alone opens, those that only open this one, and the browsers and command lines. Two machines of one name say
 * the end of their ids.
 * @param {{ cards: Card[], loose: any[], asked?: (c: Card) => any, now: number, me?: string | null }} o  `me`: the device this page is read by
 * @returns {{ title: string, entries: Entry[] }[]}
 */
export function groupsOf({ cards, loose, asked = () => null, now, me = null }) {
  /** @param {string} name @param {any} d */
  const own = (name, d) => (me && d?.id === me ? `${name} (this device)` : name);
  /** @param {Card} c @returns {Entry} */
  const entry = (c) => {
    const a = asked(c);
    const [dot, words] = stateOf(c, a, now);
    const alike = cards.some((x) => x !== c && x.name === c.name);
    return { key: c.key, name: own(alike ? `${c.name} · ${c.key.slice(-8)}` : c.name, c.app), icon: iconOf(c, a), words, dot, card: c };
  };
  const of = (/** @type {(c: Card) => boolean} */ is) => cards.filter(is).map(entry);
  return [
    { title: "Your machines", entries: of((c) => !!c.yours && c.yours.role !== "rented") },
    { title: "Servers you rent", entries: of((c) => c.yours?.role === "rented") },
    { title: "Only in this window", entries: of((c) => !c.yours && !!c.row) },
    { title: "They open this one", entries: of((c) => !c.yours && !c.row) },
    { title: "Browsers and command lines", entries: loose.map((d) => ({ key: deviceKey(d), name: own(String(d.name), d), icon: deviceIcon(d), words: deviceWords(d, now), dot: /** @type {const} */ (""), device: d })) },
  ].filter((g) => g.entries.length);
}
