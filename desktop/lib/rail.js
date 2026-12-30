// @ts-check
// The machines of one harness window (the owner's remote Filament of 11-06, Part 3; a switcher in the top bar in the
// rail's place since the owner's of 11-08, from the Mac over LAN: the rail took a column and another machine's page a
// title row of its own). This computer's harness stays the window's own page, as it always was; once another machine
// is kept (lib/machines.js), each harness page in the window shows a chip left of Changes — the machine it is, its
// state, how many chats wait on you on the others (src/ui/harness/lib/machine-chip.js) — and a press opens the app's
// own popover under it (rail.html): each machine, the one pressed shown, and Add a machine. Each other machine is a view
// of its own over the whole window, where This computer's page stands: sandboxed, isolated, in its machine's partition,
// so its cookie is its alone, its connection checked against the certificate that machine was paired with
// (`certVerdict`); of the app's bridges it has machine-preload.cjs alone — its own chip's state, its press, the room the
// window's controls take over it (`lentFrame`), and its Browser pane's place for the pages this app holds for that
// machine (`machinePane`, b-remote) — never another machine's name or any other bridge. The app's page — the
// popover, the Add sheet — is a view over the window while one shows, see-through around the popover, so it stays while
// this computer's Filament restarts. `createRail` runs it over Electron's pieces, handed in; it imports no Electron.
import { X509Certificate } from "node:crypto";
import { samePrint } from "../../src/core/x509.js";
import { pinHolds, sameKey } from "../../src/services/machines/key-pins.js";
import { esc, markTile } from "./card.js";
import { BAR_H, overlayColors } from "./frame.js";
import { COLOR_HEX, ICON_WORDS, LOCAL_ID, LOCAL_NAME, MACHINE_COLORS, MACHINE_ICONS, MAX_MACHINES, colorOf, iconOf, idOf, machineInSlot, machineWatch, partitionGen, partitionOf, pickRoute, isLine, pinsFor, RANKS, rankOf, slotOfInput } from "./machines.js";
import { glyphOf } from "../../src/ui/harness/lib/icons.js";
import { CLAIM_FROM, checkMachine, claimOutcome, claimScript, deviceNameHere, pairOverSsh } from "./add-machine.js";
import { cleanName } from "../../src/services/machine.js";
import { overloadOf } from "../../src/services/machines/gauges.js";
import { isNewer } from "../../src/services/updates.js";
import { nameRenderer } from "./renderer-names.js";
import { RELOAD_AFTER_MS, watchRenderer } from "./renderer-watch.js";
import { aliasOf } from "./ssh-route.js";
import { tailnetFilaments } from "./tailnet-peers.js";

/** How often each other machine is asked whether it answers, while one is kept. */
export const LOOK_EVERY_MS = 10_000;
/** How often an update of a machine's Filament this app asked for is asked how it goes, at most (`followUpdate`). */
export const UPDATE_LOOK_MS = 20_000;
/** This computer's page with no region that drags, put in while a view lies over it (createRail's `undrag`). */
export const UNDRAG_CSS = "*, *::before, *::after { -webkit-app-region: no-drag !important; }";
/**
 * Its column beside its list with none, while another machine's chat is shown over that column alone (`showChat`): the
 * list's top row still drags the window, and the chat's own header does over the rest. The column is the shell's
 * (src/ui/harness/shell.js `contentCol`), the place the page gives.
 */
export const UNDRAG_COLUMN_CSS = ".content-col, .content-col *, .content-col *::before, .content-col *::after { -webkit-app-region: no-drag !important; }";
/** The chats one view shows in place before it is made anew: a page moved from chat to chat for long keeps nodes it drew (the leak hunt of 11-19). */
export const GUEST_MOVES = 24;
/**
 * Maximum hidden idle remote machine views kept warm before LRU eviction reclaims Chromium renderer RAM: only a page that
 * holds nothing a load loses goes, what it kept for its tab handed to its next one (`evictIdleViews`).
 */
export const MAX_IDLE_VIEWS = 3;
/** Idle timeout (ms) after which a hidden remote machine view is evicted on periodic rail ticks, as `MAX_IDLE_VIEWS` says. */
export const IDLE_VIEW_MS = 15 * 60_000;
/** An address of a machine's harness: `#/`, one part after the mark, no space. */
const HARNESS_HASH = /^#\/[^\s#]*$/;
/**
 * A chat's address in a harness (src/ui/harness/lib/desk.js `deskRoute`), its own page and nothing else: `#/task/<its
 * id>`, an id as a chat on another machine is named (http/admin/remote.js `LEAD_CHAT`).
 */
export const CHAT_HASH = /^#\/task\/[A-Za-z0-9_-]{1,64}$/;
/** A project's Space's address in a harness (src/ui/harness/lib/router.js `routeFor`), at one of its tabs or none. */
const SPACE_HASH = /^#\/space\/[\w.:%-]{1,120}(?:\/[\w.:%-]{1,120})?$/;

/**
 * What This computer's page asks to show in place (harness-preload.cjs `showChat`), read as the app takes it: the
 * machine by its id, an address of its harness, the column's rectangle in the window's units (browser-host.js
 * `placeRect`'s rule: the page's pixels times its zoom, inside the window), the look, light or dark, and whether the
 * keys go to it (`focus`, true alone). Null for anything else. @param {any} p @param {number} zoom
 * @param {{ width: number, height: number }} content
 * @param {(rect: unknown, zoom: number, content: { width: number, height: number }) => Rect | null} place
 * @returns {{ id: string, hash: string, rect: Rect | null, theme: "light" | "dark", focus: boolean } | null}
 */
export function showAsk(p, zoom, content, place) {
  const id = String(p?.machine ?? "");
  const hash = String(p?.route ?? "");
  // Any id the machines file keeps (machines.js `idOf`), not a narrower one (the hunt on s1e).
  if (!/^[a-z0-9_-]{1,64}$/i.test(id) || id === LOCAL_ID || !HARNESS_HASH.test(hash) || hash.length > 2000) return null;
  return { id, hash, rect: place(p?.rect, zoom, content), theme: p?.theme === "light" ? "light" : "dark", focus: p?.focus === true };
}

/**
 * @typedef {{ x: number, y: number, width: number, height: number }} Rect
 * @typedef {import("./machines.js").Machine} Machine
 * @typedef {import("./machines.js").Watched} Watched
 * @typedef {import("./machines.js").Tried} Tried
 */

/**
 * Where each part stands in the window's content. Another machine showing: its view over the whole window, as This
 * computer's page stands — the window's title bar its top row, as it is that page's. The app's page (the popover, the
 * Add sheet: `over`) over the whole window too, the rest standing as it was under it.
 * @param {{ width: number, height: number }} content @param {{ remote: boolean, over?: boolean }} o
 * @returns {{ over: Rect | null, view: Rect | null }}
 */
export function switchLayout(content, { remote, over = false }) {
  const all = { x: 0, y: 0, width: Math.max(0, Math.round(content.width)), height: Math.max(0, Math.round(content.height)) };
  return { over: over ? all : null, view: remote ? { ...all } : null };
}

/** The room a Mac's close, minimize and zoom take at the top row's left, until This computer's page says its own. */
export const MAC_LEFT = 78;
/** The room Windows' (and Linux Electron's) minimize, maximize and close take at its right, until the page says its own. */
export const WIN_RIGHT = 138;

/**
 * The room the window's controls take over the top row, lent to another machine's page — no Window Controls Overlay
 * reaches a view of the window's own, so its page cannot read it (src/ui/harness/lib/app-frame.js `startLentFrame`) —:
 * as This computer's page last said it (`area`, in the window's units), else the system's own; in that page's pixels at
 * its `zoom`. None in full screen, where no controls stand over it. `at`: the page's place in a window `width` wide,
 * where it stands beside This computer's list (a chat shown in place, `showChat`): what of that room lies over it.
 * @param {{ platform?: string, full?: boolean, area?: { left: number, right: number } | null, zoom?: number, at?: Rect | null, width?: number }} o
 * @returns {{ left: number, right: number } | null}
 */
export function lentFrame({ platform = process.platform, full = false, area = null, zoom = 1, at = null, width = 0 }) {
  if (full) return null;
  const a = area ?? (platform === "darwin" ? { left: MAC_LEFT, right: 0 } : { left: 0, right: WIN_RIGHT });
  const z = zoom > 0 ? zoom : 1;
  const px = (/** @type {number} */ n) => Number((Math.max(0, Number(n) || 0) / z).toFixed(3));
  if (!at) return { left: px(a.left), right: px(a.right) };
  return { left: px((Number(a.left) || 0) - at.x), right: px((Number(a.right) || 0) - Math.max(0, width - (at.x + at.width))) };
}

/**
 * The View menu's zoom, as Electron's roles have it — the focused page's, by their keys — and the rail told after each:
 * nothing else says a page's zoom moved, so a zoom by the keys left This computer's page sized for the zoom it had,
 * under the rail or apart from it, until the window next moved (the hunt of p3-add).
 * @param {{ page: () => any, zoomed: () => void }} o  `page`: the page the keys are for; `zoomed`: the rail told
 */
export const zoomRows = ({ page, zoomed }) => {
  const by = (/** @type {number | null} */ step) => () => {
    const p = page();
    if (!p || p.isDestroyed?.()) return;
    p.setZoomLevel(step === null ? 0 : p.getZoomLevel() + step);
    zoomed();
  };
  return [
    { label: "Actual Size", accelerator: "CommandOrControl+0", click: by(null) },
    { label: "Zoom In", accelerator: "CommandOrControl+Plus", click: by(0.5) },
    { label: "Zoom Out", accelerator: "CommandOrControl+-", click: by(-0.5) },
  ];
};

/**
 * @typedef {{ id: string, name: string, status: import("./machines.js").MachineStatus, why: string | null, active: boolean, slot: number | null, local: boolean, waiting: number, color: string, icon: string, note?: string, working?: number, over?: NonNullable<ReturnType<typeof overloadOf>> }} RailRow
 *   `working`: how many of its turns are at work, where that is known; `over`: what it is overloaded in, where it is;
 *   `name`: This computer's is its own, as the other machines know it, where the app knows it
 * @typedef {"new" | "bar" | "update" | "cancel" | "off" | "on"} RailAct  what a machine's buttons in the popover do
 * @typedef {{ label: string, click?: () => void, type?: "radio" | "checkbox", checked?: boolean, enabled?: boolean, swatch?: string, submenu?: MenuRow[] } | { type: "separator" }} MenuRow
 *   a row of a machine's own menu, as Electron's menu takes it; `swatch`: a colour's dot beside it (#rrggbb), which the app draws
 */

/**
 * The machines as the switcher has them: each in its order, its state, the one showing, the key that shows it
 * (Ctrl+1..9), how many of its chats wait on you, and its colour and icon. A machine not asked yet is reconnecting.
 * @param {readonly Machine[]} machines
 * @param {(id: string) => Watched | null} watched  each machine's state; This computer's is the app's own
 * @param {string} active
 * @param {(id: string) => number} [waiting]  its chats that wait on you, as the app's watch last saw them
 * @param {(id: string) => string | null} [noteOf]  what its row says of an update of its Filament under way, or failed
 * @param {(id: string) => number | null} [working]  how many of its turns are at work; null where that is not known
 * @param {(id: string) => readonly import("../../src/services/machine-overload.js").Spell[]} [spells]  what it says it is overloaded in
 * @returns {RailRow[]}
 */
export function railRows(machines, watched, active, waiting = () => 0, noteOf = () => null, working = () => null, spells = () => []) {
  return machines.map((m, i) => {
    const w = watched(m.id);
    const n = Math.max(0, Math.floor(Number(waiting(m.id)) || 0));
    const note = noteOf(m.id);
    const at = working(m.id);
    // One that does not answer said it before: it is not known now.
    const over = w?.status === "online" ? overloadOf(spells(m.id)) : null;
    return { id: m.id, name: m.name, status: w?.status ?? "reconnecting", why: w?.why ?? null, active: m.id === active, slot: i < 9 ? i + 1 : null, local: !!m.local, waiting: n, color: colorOf(m), icon: iconOf(m), ...(note ? { note } : {}), ...(at == null ? {} : { working: at }), ...(over ? { over } : {}) };
  });
}

const STATUS_WORDS = { online: "connected", reconnecting: "reconnecting", offline: "offline", disconnected: "disconnected" };
/** An address of a machine's as a whole, which another machine has too: Settings, a page of the Library's, Artifacts, Home. */
const WHOLE_PAGE = /^#\/(?:settings(?:\/[\w-]+)?|library\/[\w-]+|artifacts|your-space)$/;
/** What a disconnected machine's row says it takes: a pick connects it again (`select`). */
const PICK_TO_CONNECT = "pick it to connect again";
/** A disconnected machine's state: never asked, so never reconnecting nor offline. @type {Watched} */
const OFF_WATCHED = Object.freeze({ status: /** @type {const} */ ("disconnected"), silentSince: null, why: null });
const UP_SVG = `<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M10 15.5v-11M5.5 9L10 4.5 14.5 9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const PLUS_SVG = `<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
const TICK_SVG = `<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path d="M4.5 10.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const PAGE_SVG = `<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M6.8 9l6-3.1M6.8 11l6 3.1" fill="none" stroke="currentColor" stroke-width="1.5"/><g fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="5" cy="10" r="2.2"/><circle cx="14.8" cy="5" r="2.2"/><circle cx="14.8" cy="15" r="2.2"/></g></svg>`;
const MORE_SVG = `<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><circle cx="5" cy="10" r="1.4" fill="currentColor"/><circle cx="10" cy="10" r="1.4" fill="currentColor"/><circle cx="15" cy="10" r="1.4" fill="currentColor"/></svg>`;
/** A count as a badge says it. @param {number} n */
export const countWords = (n) => (n > 99 ? "99+" : String(n));

/**
 * A machine's buttons in the popover, by what may be done with it as it stands: a new chat on it, its chats in or out of
 * This computer's left bar (`bar`: null where the app cannot say), its Filament's update taken up or called off, and it
 * disconnected or connected again. The rest is in its ⋯.
 * @param {RailRow} r @param {{ bar?: boolean | null, update?: "update" | "cancel" | null }} o
 */
function actsOf(r, { bar = null, update = null }) {
  /** @type {{ act: RailAct, label: string, title: string, on?: boolean }[]} */
  const acts = [];
  const off = r.status === "disconnected";
  if (r.status === "online") acts.push({ act: "new", label: "New chat", title: `Start a chat on ${r.name}` });
  if (update === "update") acts.push({ act: "update", label: "Update…", title: `Update Filament on ${r.name} to this app's version` });
  if (update === "cancel") acts.push({ act: "cancel", label: "Cancel update", title: `Call off the update of Filament on ${r.name}` });
  if (bar !== null && !off) acts.push({ act: "bar", label: "In the left bar", title: bar ? `${r.name}'s chats are in this computer's left bar: press to leave them out` : `${r.name}'s chats are left out of this computer's left bar: press to show them`, on: bar });
  if (!r.local) acts.push(off ? { act: "on", label: "Connect", title: `Connect ${r.name} again` } : { act: "off", label: "Disconnect", title: `Leave ${r.name} alone until you connect it again: nothing there stops` });
  return acts
    .map((a) => `<button type="button" class="act${a.on ? " is-on" : ""}" role="${a.on === undefined ? "menuitem" : "menuitemcheckbox"}"${a.on === undefined ? "" : ` aria-checked="${a.on}"`} data-act="${a.act}" data-on="${esc(r.id)}" title="${esc(a.title)}" aria-label="${esc(`${a.label}: ${r.name}`)}">${esc(a.label)}</button>`)
    .join("");
}

/** What a connected machine is doing, in a few words; how many of its chats wait on you is its badge's to say. @param {RailRow} r */
const doingWords = (r) => (r.working ? `${r.working} running` : r.waiting ? "needs you" : r.working === 0 ? "idle" : STATUS_WORDS[r.status]);

/**
 * The app's page's state: the popover's rows — the way to Settings › Machines first; then each machine, a menu item with its state's dot, its icon in its colour,
 * its name, what it does now — why, where it is not connected —, what it is overloaded in, its count of chats that wait
 * on you, a tick on the one showing and its key; its own More beside it (its Colour and Icon; another machine's
 * Disconnect or Connect, and Remove too); under it, connected, the place of its gauges, which the page fills as they come
 * (rail-page.js `drawLoads`), and its buttons (`actsOf`) — and Add a machine; where the chip pressed stands (`at`, in the page's pixels); and whether
 * the Add sheet is open. A row's note — an update of its Filament under way, or failed — is its line, after its state where it is not connected. Everything a machine names is escaped: a name is the person's, a why may hold what a network
 * answered.
 * @param {readonly RailRow[]} rows
 * @param {{ dark: boolean, colors?: { color: string, symbolColor: string } | null, mod?: string, bar?: number, adding?: boolean, choose?: import("./machine-group.js").Offer | null, at?: Rect | null, update?: { count: number, to: string } | null, leftBar?: boolean,
 *   out?: ReadonlySet<string> | null, updateOf?: (id: string) => "update" | "cancel" | null }} o
 *   `colors`: the title bar's, as This computer's page said them; `update`: how many machines run an older Filament than
 *   this app's `to`, whose Update all machines the popover holds above Add a machine; `choose`: the machine the Add sheet
 *   opens at, asking what it is to be; `leftBar`: another machine's More
 *   holds Show chats in the left bar (createRail's `leftBar`); `out`: the machines whose chats that bar leaves out, null
 *   where it is not read; `updateOf`: whether a machine's Filament may be updated from here, or its update called off
 * @returns {{ list: string, at: Rect | null, dark: boolean, bg: string, fg: string, bar: number, adding: boolean, choose: import("./machine-group.js").Offer | null }}
 */
export function railState(rows, { dark, colors = null, mod = "Ctrl+", bar = 0, adding = false, choose = null, at = null, update = null, leftBar = false, out = null, updateOf = () => null }) {
  const list =
    `<button type="button" class="pick add" role="menuitem" data-page="">${PAGE_SVG}<span class="nm"><b>Machines page</b><small>What each may do here, links and pairing</small></span></button>` +
    `<div class="sep" role="separator"></div>` +
    rows
      .map((r) => {
        const words = STATUS_WORDS[r.status];
        const off = r.status === "disconnected";
        // An update's note follows what is not connected — its restart, a machine gone —, and its hover says why still.
        const online = r.status === "online";
        const why = online ? (r.note ?? doingWords(r)) : off ? words : r.note ? `${words} — ${r.note}` : r.why ? `${words} — ${r.why}` : words;
        const tip = `${r.name} — ${words}${r.slot ? ` · ${mod}${r.slot}` : ""}${off ? `\n${PICK_TO_CONNECT[0].toUpperCase()}${PICK_TO_CONNECT.slice(1)}.` : r.why && r.status !== "online" ? `\n${r.why}` : ""}${r.over ? `\n${r.over.why.join("\n")}` : ""}`;
        const label = `${r.name}, ${words}${r.over ? `, ${r.over.says}` : ""}${r.waiting ? `, ${r.waiting} waiting on you` : ""}`;
        const acts = actsOf(r, { bar: r.local || !out ? null : !out.has(r.id), update: updateOf(r.id) });
        return (
          `<div class="machine" role="none"><div class="row s-${r.status}${r.active ? " on" : ""}" role="none">` +
          `<button type="button" class="pick" role="menuitemradio" aria-checked="${r.active}" data-machine="${esc(r.id)}" title="${esc(tip)}" aria-label="${esc(label)}"${online ? ` aria-describedby="load-${esc(r.id)}"` : ""}>` +
          `<i class="dot"></i><span class="mi c-${esc(r.color)}">${glyphOf(r.icon)}</span><span class="nm"><b>${esc(r.name)}</b><small>${r.local && r.name !== LOCAL_NAME ? `<span>${LOCAL_NAME}</span>` : ""}${online ? `<span data-system="${esc(r.id)}"></span>` : ""}<span>${esc(why)}</span></small></span>` +
          (r.over ? `<span class="over">${esc(r.over.label)}</span>` : "") +
          (r.waiting ? `<span class="ct">${countWords(r.waiting)}</span>` : "") +
          `<span class="tick">${r.active ? TICK_SVG : ""}</span>${r.slot ? `<kbd>${esc(`${mod}${r.slot}`)}</kbd>` : "<kbd></kbd>"}</button>` +
          `<button type="button" class="more" data-more="${esc(r.id)}" title="${esc(`${r.name}: Colour, Icon${r.local ? "" : `${leftBar ? ", Show chats in the left bar" : ""}, ${off ? "Connect" : "Disconnect"}, Remove…`}`)}" aria-label="${esc(`More for ${r.name}`)}">${MORE_SVG}</button>` +
          `</div>${online ? `<div class="gauges" id="load-${esc(r.id)}" data-load="${esc(r.id)}"></div>` : ""}${acts ? `<div class="acts-row" role="none">${acts}</div>` : ""}</div>`
        );
      })
      .join("") +
    `<div class="sep" role="separator"></div>` +
    (update && update.count > 0
      ? `<button type="button" class="pick add" role="menuitem" data-update-all="">${UP_SVG}<span class="nm"><b>Update all machines…</b><small>${esc(`${update.count} ${update.count === 1 ? "runs" : "run"} an older Filament than this app's ${update.to}`)}</small></span></button>`
      : "") +
    `<button type="button" class="pick add" role="menuitem" data-add="">${PLUS_SVG}<span class="nm"><b>Add a machine…</b></span></button>`;
  const bg = colors?.color || (dark ? "#202020" : "#f3f3f3");
  const fg = colors?.symbolColor || (dark ? "#ffffff" : "#1a1a1a");
  return { list, at, dark, bg, fg, bar, adding, choose };
}

/**
 * What a harness page of the window hears for its chip: shown once another machine is kept, the machine the page is —
 * its name, its state, its colour and icon —, how many chats wait on you on the others, whether its popover is open,
 * — another machine's page — the room the window's controls take over its top row (`lentFrame`), and `over`, where a
 * machine is overloaded: what this one is in (`here`), and how many others are. `at`: the machine whose page the page's
 * chat is shown over (`showChat`). The chip is then that one's, as Settings and every page of the window are, and
 * `runs` the page's own machine, where its chat runs: one button that named whichever chat was open sent a person to
 * the wrong machine's Accounts & limits (the owner's of 12-30). Nothing of any other machine but those counts, and that
 * one's look; its name only where the page's machine is the person's own too (`ours`).
 * @param {readonly RailRow[]} rows @param {string} id  the page's machine
 * @param {{ open?: boolean, frame?: { left: number, right: number } | null, at?: string | null, ours?: boolean }} [o]
 */
export function pageState(rows, id, { open = false, frame = null, at = null, ours = true } = {}) {
  const here = at ?? id;
  const me = rows.find((r) => r.id === here);
  const waiting = rows.reduce((n, r) => n + (r.id === here ? 0 : r.waiting), 0);
  const mine = ours || at === null;
  const over = { here: (mine && me?.over?.says) || "", others: rows.filter((r) => r.id !== here && r.over).length };
  const own = at === null ? null : rows.find((r) => r.id === id);
  const runs = own ? { name: own.name, color: own.color, icon: own.icon } : null;
  const name = !me ? "" : mine ? me.name : me.local ? LOCAL_NAME : "Your machine";
  return { shown: rows.length > 1, name, status: (mine ? me : own)?.status ?? "reconnecting", color: me?.color ?? "", icon: me?.icon ?? "", waiting, open: !!open, frame, ...(over.here || over.others ? { over } : {}), ...(runs ? { runs } : {}) };
}

/**
 * Another machine's view, as Electron makes it: sandboxed, isolated, no Node, no preload — the app's bridge
 * (harness-preload.cjs) is This computer's page's alone — in that machine's partition.
 * @param {Machine} machine
 * @returns {{ contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true, partition: string }}
 */
export function remotePrefs(machine) {
  if (machine.local || !machine.partition.startsWith("persist:machine-")) throw new Error(`${machine.id} is no other machine`);
  return { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true, partition: machine.partition };
}

/**
 * A machine's partition's word on a certificate (Electron's `setCertificateVerifyProc`): on a host its network routes
 * pin, the pinned certificate alone (0) — or one its key signed since, as the machine renewed it
 * (services/machines/key-pins.js) — and any other refused (-2): its cookie goes nowhere else; any other host Chromium's
 * own check (-3), as any site's (tailscale serve's certificate an authority signed).
 * @param {Machine} machine @param {{ hostname: string, certificate?: { data?: string } }} request
 * @returns {0 | -2 | -3}
 */
export function certVerdict(machine, request) {
  const pins = pinsFor(machine, request.hostname);
  if (!pins.length) return -3;
  /** @type {X509Certificate} */
  let x;
  try {
    x = new X509Certificate(String(request.certificate?.data || ""));
  } catch {
    return -2;
  }
  return pins.some((p) => pinHolds(p, { fingerprint256: x.fingerprint256, raw: x.raw })) ? 0 : -2;
}

/** A route's origin, or null. @param {any} route */
export function originOfRoute(route) {
  try {
    return new URL(String(route?.url)).origin;
  } catch {
    return null;
  }
}

/**
 * The address a machine's view opens at a route: its harness — through an SSH tunnel with the alias it is reached by
 * (`?ssh=`), which the harness opens a folder of it in your editor by (src/ui/harness/lib/api.js `sshAlias`).
 * @param {any} route
 */
export const harnessAt = (route) => {
  const alias = route?.kind === "ssh" ? aliasOf(route.alias) : "";
  return `${originOfRoute(route)}/ui/harness.html${alias ? `?ssh=${encodeURIComponent(alias)}` : ""}`;
};

/**
 * A page loaded in a view, and waited for itself. Electron's loadURL takes an earlier navigation this one cuts off — the
 * app's own page on its way after the machine's page failed — for this one's failure (the drive of p3-add: a pairing
 * after its certificate was made anew); then this one is waited for by its own load's events.
 * @param {any} wc @param {string} url
 * @returns {Promise<void>}
 */
export const loadOwn = (wc, url) =>
  Promise.resolve(wc.loadURL(url)).then(
    () => undefined,
    (/** @type {any} */ e) => {
      const said = String(e?.message || e);
      if (!/\(-3\)|ERR_ABORTED/.test(said) || said.includes(`'${url}'`)) throw e;
      if (!wc.isLoading?.() && wc.getURL?.() === url) return undefined;
      return new Promise((ok, no) => {
        const done = () => {
          wc.removeListener?.("did-finish-load", fin);
          wc.removeListener?.("did-fail-load", fail);
        };
        const fin = () => {
          if (wc.getURL?.() !== url) return;
          done();
          ok(undefined);
        };
        const fail = (/** @type {any} */ _e, /** @type {number} */ code, /** @type {string} */ desc, /** @type {string} */ u, /** @type {boolean} */ main) => {
          if (!main || u !== url || code === -3) return;
          done();
          no(new Error(`${desc || "ERR_FAILED"} (${code}) loading '${url}'`));
        };
        wc.on("did-finish-load", fin);
        wc.on("did-fail-load", fail);
      });
    },
  );

/**
 * A machine's view while none of its routes answers as it: the app's own page — its name, each route's why, and that it
 * is tried again — a `data:` address, nothing of anyone's in it. Its top row drags the window, as a harness's does, and
 * its one script is Switch machine's press: the app's popover under it, where the view's bridge is
 * (machine-preload.cjs) — a machine that cannot be reached never leaves the window without the way to another.
 * @param {string} name @param {readonly { url: string, why: string }[]} tried @param {{ dark: boolean, every?: number, bar?: number }} o
 */
export function unreachablePage(name, tried, { dark, every = LOOK_EVERY_MS, bar = BAR_H }) {
  const rows = tried.map((t) => `<li>${esc(t.why)}</li>`).join("");
  return ownPage(name, `<div class="title">${esc(name)} cannot be reached</div><div class="line">Filament tries again every ${Math.round(every / 1000)} s, and opens it here as soon as it answers.</div>${rows ? `<ul>${rows}</ul>` : ""}<button type="button" id="switch" hidden>Switch machine</button>`, SWITCH_SCRIPT, { dark, bar });
}
/** The unreachable page's one script: Switch machine shown where the view's bridge is, its press the app's popover under it. */
const SWITCH_SCRIPT = `(()=>{const m=window.filamentMachines,b=document.getElementById("switch");if(!m||!b)return;b.hidden=false;b.onclick=()=>{const r=b.getBoundingClientRect();m.open({x:r.left,y:r.top,width:r.width,height:r.height})}})()`;

/**
 * A machine's view while it answers on a wire this app does not speak (machines.js `pickRoute`'s `update`): the app's own
 * page, as the unreachable one, saying which side to update — that machine's Filament, or this app — and how. Its
 * buttons, where the view's bridge is: Update Filament on it (`install`: this app updates it, its update route or SSH,
 * lib/update-there.js), Open its page (its own harness, which its own wire serves — the desk's calls stay off) or Update
 * this app (This computer's Settings › About), and Switch machine; `note`, an update of its under way or failed. The
 * machine is asked on, and opens here once it speaks this app's wire.
 * @param {string} name @param {"there" | "here"} side @param {string} why  `gapWords`'s
 * @param {{ dark: boolean, bar?: number, install?: boolean, note?: string }} o
 */
export function updatePage(name, side, why, { dark, bar = BAR_H, install = false, note = "" }) {
  const there = side === "there";
  const how = there
    ? install
      ? `Choose Update Filament on ${name}. If an older desktop app asks you to update it locally, open Settings › About › Check now there. On a server you can also run filament update.`
      : `The Filament app on ${name} updates itself (its tray's Check for updates), and a server with filament update. It opens here once it runs a version this app works with.`
    : `Update this app opens This computer's Settings › About, where Check now takes the newest. ${name} opens here once this app works with it.`;
  const own = there && install ? `<button type="button" id="inst" hidden>${esc(`Update Filament on ${name}`)}</button>` : "";
  return ownPage(name, `<div class="title">${esc(there ? `Update Filament on ${name}` : "Update this app")}</div><div class="line">${esc(why)}</div>${note ? `<div class="line">${esc(note)}</div>` : ""}<div class="line">${esc(how)}</div>${own}<button type="button" id="act" hidden>${there ? "Open its page" : "Update this app"}</button><button type="button" id="switch" hidden>Switch machine</button>`, UPDATE_SCRIPT, { dark, bar });
}
/**
 * The update page's one script: its acts and Switch machine shown where the view's bridge is, their presses the app's —
 * Update Filament on it (`install`), Open its page or Update this app.
 */
const UPDATE_SCRIPT = `(()=>{const m=window.filamentMachines,a=document.getElementById("act"),b=document.getElementById("switch"),i=document.getElementById("inst");if(!m||!a||!b)return;a.hidden=b.hidden=false;a.onclick=()=>m.update();if(i){i.hidden=false;i.onclick=()=>m.update("install")}b.onclick=()=>{const r=b.getBoundingClientRect();m.open({x:r.left,y:r.top,width:r.width,height:r.height})}})()`;

/**
 * The app's own page in a machine's view: a `data:` address, nothing of anyone's in it, its top row dragging the window.
 * @param {string} name @param {string} body  its middle, escaped @param {string} script  its one script @param {{ dark: boolean, bar: number }} o
 */
function ownPage(name, body, script, { dark, bar }) {
  const c = dark ? { bg: "#1e1e1e", text: "rgba(255,255,255,0.93)", quiet: "rgba(235,235,245,0.6)", line: "rgba(255,255,255,0.22)" } : { bg: "#ffffff", text: "rgba(0,0,0,0.88)", quiet: "rgba(60,60,67,0.66)", line: "rgba(0,0,0,0.2)" };
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(name)}</title><style>
html,body{margin:0;height:100%;background:${c.bg};color:${c.text};font:13px/1.45 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased;cursor:default}
.bar{position:fixed;left:0;right:0;top:0;height:${Math.max(0, Math.round(bar))}px;-webkit-app-region:drag}
.main{box-sizing:border-box;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px 24px 64px;text-align:center}
.tile{background:linear-gradient(180deg,#38bdf8,#0284c7);display:grid;place-items:center;margin-bottom:6px}
.title{font-size:17px;font-weight:650}.line,li{color:${c.quiet}}.line{max-width:560px}ul{margin:4px 0 0;padding-left:18px;max-width:560px;text-align:left}
button{margin-top:8px;font:inherit;font-weight:600;padding:6px 14px;border-radius:8px;cursor:pointer;color:inherit;background:transparent;border:1px solid ${c.line}}
</style></head><body><div class="bar"></div><div class="main" role="status" aria-live="polite">${markTile(44)}${body}</div><script>${script}</script></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

/**
 * This computer as the machine whose chat shows in place over another's page (`createRail`'s `mine`): its Filament's id
 * and address, what a page of its own is made with — the bridge Filament's page here has —, and `own`, which has the app
 * take that page for one of its windows'.
 * @typedef {{ id: string, origin: string, prefs: object, preload: string, own: (contents: any) => void }} Mine
 */
/**
 * @typedef {{ view: any, at: string | null, page?: string, shown: string, opening: boolean, popups: Set<any>, wanted?: { hash: string, asked: number } | null,
 *   only?: string, chat?: string, moves?: number, update?: import("./machines.js").Update | null, updating?: boolean,
 *   ended?: boolean, typed?: number, pressed?: number, carry?: [string, string][] | null, loadedAt?: string, updateWhy?: string, renewing?: { keys: boolean } | null, lastUsed?: number }} RemoteView
 *   `at`: the origin its page is Filament's at, null while it shows the app's own page; `page`: the harness's address
 *   it was sent to there, its hash left out; `shown`: the app's page shown, as last drawn; `popups`: the windows its
 *   pages opened, in its partition — closed with it; `wanted`: the address of its harness it opens at next, asked for
 *   while its page was the app's own (`openOn`), and when — past `WANTED_MS` it is let go; `only`: the query its page
 *   shows a chat alone by (`only=chat&theme=…`, `showChat`), "" for its whole page; `chat`: the chat it shows so, as its
 *   address last said; `moves`: the chats it was moved to so since its page was made; `update`: the machine answers on a
 *   wire this app does not speak, and which side is to update (`updatePage`); `updating`: its own page opened all the
 *   same, at the person's Open its page — kept until it speaks this app's wire; `ended`: its page's process kept ending, so
 *   it opens again only as its machine is picked; `typed`: when the person's hand was last
 *   on it; `pressed`: when they last pressed in it — a key, a click, a touch (`openNamed`); `carry`: what its page kept for this tab where it last loaded (`loadedAt`), read as it moved, handed to its
 *   page at the next address it loads at (`carryFor`); `renewing`: its page read to be made anew (`renew`), and whether
 *   the keys were asked for it meanwhile
 */

/**
 * How long an address asked of a machine's page while that machine does not answer is kept for it: one that answers
 * within it opens there; later, the person has moved on, and its page opens where it would.
 */
export const WANTED_MS = 60_000;
/**
 * How long a page shown is left as it is after the person's hand was on it — a key, a press, a scroll —: it moves to a
 * better way only once they paused.
 */
export const TYPED_MS = 30_000;
/**
 * How soon after a press in a machine's page a chat it names on a machine opens (`openNamed`): at the person's press
 * alone, never at the page's own say — a page out of their hand moves no window, raises none and wakes no machine (rt5).
 */
export const PRESSED_MS = 5_000;
/** The most of what a page kept for its tab that goes with it, in characters: the browser keeps about 5 MB an address. */
export const CARRY_MAX = 6_000_000;
/** The isolated world a page is read in as it moves: none of the page's own scripts reach it. */
const CARRY_WORLD = 1061;
/**
 * What reads a page in that world, in a line of JSON: what it holds that a reload would lose (its root's
 * `data-filament-held`: files attached and not sent, src/ui/harness/state.js), and its storage for this tab, its keys
 * and values — its queues written there first, at once (`filament:keep`, which src/ui/harness/app.js hears).
 */
export const READ_PAGE = "dispatchEvent(new Event('filament:keep')); JSON.stringify({ held: document.documentElement.dataset.filamentHeld || '', pairs: Array.from({ length: sessionStorage.length }, (_, i) => { const k = sessionStorage.key(i); return [k, sessionStorage.getItem(k)]; }) })";
/** A device's sign-in, as a machine's Filament sets it (src/http/guards.js `DEVICE_COOKIE`), and its name over https. */
const SIGN_IN = /^(__Host-)?filament_device$/;
const SIGN_IN_HTTPS = "__Host-filament_device";
const SIGN_IN_PLAIN = "filament_device";
/** How much later than another address's a sign-in may end before that one is given its days too, in seconds. */
const SIGN_IN_LAG_S = 7 * 86_400;
/** A partition's sign-in at an address, as its cookie: null where it holds none. @param {any} ses @param {string} url */
const signInAt = async (ses, url) => /** @type {any[]} */ ((await ses.cookies?.get({ url })) || []).find((k) => SIGN_IN.test(String(k?.name))) ?? null;
/**
 * A machine's sign-in made at one of its addresses, given its other https addresses in its partition (`ses`, its
 * session): the way it is reached is the best that answers, not the one paired at (machines.js `rankOf`), and each
 * holds the sign-in standing now — never one a claim ended, or one this partition never had. Its line's is this
 * computer's own port, whose other end is pinned. An address on the
 * internet, whose answer as the machine proves less than a pinned certificate or the tailnet's, gets it only where a
 * sign-in stood already. Nothing is sent: a cookie goes out only where a page or the watch opens that address, once the
 * machine answered there as itself. Plain http gets none — an SSH tunnel's end on this computer, whose every port a
 * cookie there would go to. Pairing gives it (`add`), and so do the ways a machine says it has (lib/learn-routes.js).
 * → the addresses given it.
 * @param {any} ses @param {string} url  where the sign-in stands @param {readonly import("./machines.js").Route[]} routes
 */
export async function giveSignIn(ses, url, routes) {
  const from = new URL(url).origin;
  const got = await signInAt(ses, url);
  /** @type {string[]} */
  const gave = [];
  if (!got) return gave;
  for (const r of routes) {
    const at = originOfRoute(r);
    if (!at || at === from || !at.startsWith("https:") || gave.includes(at)) continue;
    const had = await signInAt(ses, at);
    if (rankOf(r) > RANKS.tailnet && !isLine(r) && !had) continue;
    // One that would end sooner than the sign-in it is of is given its days: an address little used renews none itself.
    if (had?.value === got.value && !(got.expirationDate > (had.expirationDate || Infinity) + SIGN_IN_LAG_S)) continue;
    await ses.cookies.set({ url: at, name: SIGN_IN_HTTPS, value: got.value, path: "/", secure: true, httpOnly: true, sameSite: "strict", ...(got.expirationDate ? { expirationDate: got.expirationDate } : {}) });
    gave.push(at);
  }
  return gave;
}
/** The person's hand on a page — not a pointer passing over it. */
const HAND = /^(mouseDown|mouseWheel|contextMenu|rawKeyDown|keyDown|char|touchStart|gestureScrollBegin|pointerDown)$/;
/** A press of theirs on a page — a key, a click, a touch —, not a scroll. */
const PRESS = /^(mouseDown|rawKeyDown|keyDown|touchStart|pointerDown)$/;

/**
 * A page as read in `CARRY_WORLD`: whether it holds what a reload would lose (`held`), and what it kept for its tab —
 * its sessionStorage: drafts, queued messages, lines waiting for its server —, strings each, `CARRY_MAX` at most. Null
 * for anything else.
 * @param {unknown} said @returns {{ held: boolean, pairs: [string, string][] } | null}
 */
export function pageKept(said) {
  if (typeof said !== "string" || said.length > CARRY_MAX * 2) return null;
  let v;
  try {
    v = JSON.parse(said);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object" || typeof v.held !== "string" || !Array.isArray(v.pairs)) return null;
  let size = 0;
  for (const p of v.pairs) {
    if (!Array.isArray(p) || p.length !== 2 || typeof p[0] !== "string" || typeof p[1] !== "string") return null;
    size += p[0].length + p[1].length;
  }
  return size <= CARRY_MAX ? { held: !!v.held, pairs: /** @type {[string, string][]} */ (v.pairs) } : null;
}

/**
 * The machines of one harness window, over Electron's pieces handed in: `View` (WebContentsView), `sessionOf` (a
 * partition's session), the app's page and its preload (`railPage`, `railPreload`: the popover and the Add sheet),
 * `machinePreload` (another machine's view's one bridge), `machines()` (read now, This computer first), `localWatched()`
 * (the app's word on its own Filament), `look()` (dark, and the title bar's colours as This computer's page said them),
 * `guard(contents, { originOf, prefs })` (the app's own guard over a page: what it may open, keep, ask), `grants(session,
 * originOf)` (its permission handlers). Each other machine's view is made the first time it is shown, its route picked
 * (`pickRoute`) and its harness opened there, or the app's page saying why not; then each is asked every
 * `LOOK_EVERY_MS` while one is kept: one that answers again is opened, a page whose address stopped answering moves
 * to one that answers, and one where a better way answers (machines.js `rankOf`: the home network back after the
 * tailnet) moves there once nothing is lost by it — no turn at work there (`busy`), and the page out of sight or no key
 * pressed in it for `TYPED_MS`. A page that moves takes what it kept for this tab with it (`carryFor`).
 * @param {{ win: any, View: any, sessionOf: (partition: string) => any, railPage: string, railPreload: string, machinePreload?: string,
 *   machines: () => Machine[], localWatched: () => Watched, asleep?: (id: string) => boolean, look: () => { dark: boolean, colors: { color: string, symbolColor: string } | null },
 *   guard: (contents: any, o: { originOf: () => string | null, prefs: object, machine: string, onChild: (child: any) => void }) => void, grants: (ses: any, originOf: () => string | null) => void,
 *   pick?: typeof pickRoute, log?: (line: string) => void, now?: () => number, every?: typeof setInterval, stopEvery?: typeof clearInterval, platform?: string,
 *   keep?: { add: (m: { id: string, name: string, routes: import("./machines.js").Route[], partition?: string }) => Machine, remove: (id: string) => boolean, off?: (id: string, off: boolean) => Machine | null, rename?: (id: string, name: string) => Machine | null,
 *     look?: (id: string, look: { color?: string | null, icon?: string | null }) => unknown },
 *   check?: typeof checkMachine, linkAgents?: (id: string) => void, onPaired?: (id: string) => void, letAgentsGo?: (id: string) => Promise<unknown>, deviceName?: () => string, claimMs?: number, menu?: (rows: MenuRow[]) => void, confirm?: (q: { title: string, detail: string, yes: string }) => Promise<boolean>,
 *   ownId?: () => string | null | Promise<string | null>, peers?: () => Promise<import("./tailnet-peers.js").TailnetLook>,
 *   waiting?: (id: string) => number, working?: (id: string) => number | null, spells?: (id: string) => readonly import("../../src/services/machine-overload.js").Spell[], busy?: (id: string) => boolean,
 *   loads?: Pick<ReturnType<typeof import("./loads.js").createLoads>, "of" | "watch"> | null, openHere?: (hash: string) => void, tint?: (colors: { color: string, symbolColor: string } | null) => void,
 *   browserOf?: (id: string) => { lift: (win: any, by: string) => void, parkAll: (win: any, by: string) => void } | null, onGuest?: (g: { id: string, hash: string | null }, over: string) => void, onShow?: (id: string) => void, mine?: (() => Mine | null) | null, ownName?: () => string, isOwn?: (id: string) => boolean,
 *   updateHere?: () => void, updateFailed?: (detail: string) => void, appVersion?: string, updateThere?: ReturnType<typeof import("./update-there.js").createUpdateThere> | null, sshPair?: typeof pairOverSsh,
 *   leftBar?: { hidden: () => Promise<ReadonlySet<string> | null>, move: (id: string, hide: boolean) => Promise<string | null> } | null, menuWaitMs?: number,
 *   group?: Pick<import("./machine-group.js").MachineGroup, "offer" | "join" | "goes" | "remove"> | null, askRemove?: (q: { name: string, brought: string[] }) => Promise<{ lost: boolean, also: boolean } | null>, warn?: (message: string, detail: string) => void }} o
 *   `asleep`: whether a machine that does not answer said it goes to sleep; `keep`: the machines kept, added, removed, disconnected and connected again, and their colour and icon chosen
 *   (lib/machines.js over the app's file); `menu`: a machine's own menu, at the pointer; `confirm`: the app's question before a machine goes; `ownId`: this computer's own Filament's id, which
 *   is never added as another machine; `peers`: the tailnet's machines that answer as a Filament; `waiting`: each
 *   machine's chats that wait on you, as the app's watch last saw them; `working`: its turns at work, null where that is
 *   not known; `spells`: what each says it is overloaded in now; `loads`: how loaded each machine is (lib/loads.js), asked while the popover is open; `openHere`: This
 *   computer's page shown at an address of its own; `busy`: a machine where a turn is at work, or
 *   not known — its page not moved to a better way meanwhile; `tint`: the window's controls dressed in the
 *   colours of the machine's page that shows — null, This computer's; `browserOf`: a machine's chats' pages this app
 *   holds (lib/machine-browser.js), drawn over its view's Browser pane — put back on top as its view comes to the front,
 *   parked as it goes from sight; `onGuest`: the chat shown in place moved — its address there as its page went to it,
 *   null as it stopped showing there (`showChat`) —, told with the machine whose page it lies over; `onShow`: another
 *   machine's page came before the person, or This computer's; `mine`: This computer as another machine's page has it,
 *   whose chats show in place over that page's column too; `updateHere`: this app's update taken up, asked by a machine's update
 *   page (`updatePage`); `appVersion`: this app's version, `updateThere`: another machine's Filament updated to it
 *   (lib/update-there.js) — its ⋯ menu's Update Filament, the popover's Update all machines, its update page's —, followed
 *   until it answers on it (`followUpdate`); `sshPair`: a code made on a machine added by `ssh://`, over SSH (add-machine.js
 *   `pairOverSsh`), claimed through its tunnel; `leftBar`: the machines whose chats This computer's left bar leaves out
 *   (the data folder's `ui.desk.hidden`, src/core/desk-hidden.js), read as a machine's menu opens — null where they could
 *   not be read, or not within `menuWaitMs` — and moved by its Show chats in the left bar, → why not where it was not moved; `group`: the
 *   person's machines (lib/machine-group.js), one of which a machine added may be; `askRemove`: the app's question before
 *   one of them goes from all of them, null where the person did not say so; `warn`: something of it said
 *   that is still theirs to do, or that did not go
 */
export function createRail({ win, View, sessionOf, railPage, railPreload, machinePreload = "", machines, localWatched, asleep = () => false, look, guard, grants, pick = pickRoute, log = () => {}, now = Date.now, every = setInterval, stopEvery = clearInterval, platform = process.platform, keep = { add: () => { throw new Error("no machines file"); }, remove: () => false, off: () => null }, check = checkMachine, onPaired = () => {}, letAgentsGo = async () => {}, linkAgents, deviceName = deviceNameHere, claimMs = 20_000, menu = () => {}, confirm = async () => false, ownId = () => null, peers = () => tailnetFilaments(), waiting = () => 0, working = () => null, spells = () => [], loads = null, openHere = () => {}, busy = () => false, tint = () => {}, browserOf = () => null, onGuest = () => {}, onShow = () => {}, mine = null, ownName = () => "", isOwn = () => false, updateHere = () => {}, updateFailed = () => {}, appVersion = "", updateThere = null, sshPair = pairOverSsh, leftBar = null, menuWaitMs = 1500, group = null, askRemove = async () => null, warn = () => {} }) {
  const wc = win.webContents;
  /** @type {Machine[]} */
  let list = [];
  let active = LOCAL_ID;
  /** The app's page over the window: the popover, the Add sheet. @type {any} */
  let rail = null;
  /** @type {Map<string, RemoteView>} */
  const views = new Map();
  /** @type {Map<string, Watched>} */
  const watched = new Map();
  /** Partitions whose session has the machine's certificate check and permissions. */
  const armed = new Set();
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;
  let looking = false;
  let gone = false;
  let bar = 0;
  /** The Add sheet open over the window. */
  let adding = false;
  /** The machine paired that the Add sheet asks what it is to be, and whether it is shown once that is said. @type {{ offer: import("./machine-group.js").Offer, show: boolean } | null} */
  let choosing = null;
  /** The popover open: under the chip pressed (`at`, in the window's units), on the page of `from`. @type {{ at: Rect, from: string } | null} */
  let popping = null;
  /** The machines whose chats This computer's left bar leaves out, as read since the popover opened; null: not read. @type {ReadonlySet<string> | null} */
  let out = null;
  /** The machines' loads looked at no more: the popover closed. @type {(() => void) | null} */
  let unlook = null;
  /** The room the window's controls take over the top row, as This computer's page last said it (window units). @type {{ left: number, right: number } | null} */
  let area = null;
  /** The colours each other machine's page asked its title bar to wear (`hearsPage`'s titleBar). @type {Map<string, { color: string, symbolColor: string }>} */
  const tints = new Map();
  /** What each page last heard, by its machine: one is told again only what moved. @type {Map<string, string>} */
  const told = new Map();
  /** Each machine a pairing has in hand, as it will be kept: its view's certificate check reads it meanwhile. @type {Map<string, Machine>} */
  const pairing = new Map();
  /** Each machine whose code is being made over SSH (`add`): a second press waits for none. @type {Set<string>} */
  const sshing = new Set();
  /** How many pairings each machine has had: an ask from before the last one is stale. @type {Map<string, number>} */
  const pairings = new Map();
  /** The name each machine answered by that the machines file could not keep: not tried again until it answers by another. @type {Map<string, string>} */
  const unkept = new Map();
  /** The version of Filament each machine runs, as it last answered. @type {Map<string, string>} */
  const versions = new Map();
  /**
   * Each machine's Filament this app updates (`startUpdate`): to `to`, from `from` (the version it ran), asked at `at`;
   * its row's line (`note`); `failed` once it did not start or its update there said it failed — kept until it runs
   * another version; `lookedAt` when its update route was last asked how it goes, `looking` while it is or while the
   * update starts; `cancels`: it can be called off there.
   * @type {Map<string, { to: string, from: string, at: number, note: string, failed: boolean, lookedAt: number, looking: boolean, cancels?: boolean }>}
   */
  const updates = new Map();
  /** The machines asked once whether an update already runs there (`joinUpdate`). @type {Set<string>} */
  const joined = new Set();
  /**
   * Another machine's chat shown in place (the remote desk of 11-22): its view over This computer's column beside its
   * list, at `rect` in the window's units — null while something of This computer's page lies over that column, its
   * view then out of sight —, while This computer shows. Over the column of another machine's page shown whole, where
   * that is one of the person's own and lists the others too (`over`), while that one shows; This computer's own chat may
   * be the one shown there (`mine`). @type {{ id: string, rect: Rect | null, over: string } | null}
   */
  let guest = null;
  const zoomOf =(/** @type {any} */ c = wc) => {
    try {
      return Number(c.getZoomFactor?.()) || 1;
    } catch {
      return 1;
    }
  };

  const shown = () => list.length > 1;
  const machineOf = (/** @type {string} */ id) => pairing.get(id) || list.find((m) => m.id === id) || null;
  /** This computer by its Filament's id, as the machine whose chat shows over another's page; null for any other id. @param {string} id @returns {Machine | null} */
  const mineOf = (id) => {
    const me = mine?.();
    return me && me.id === id ? { id, name: LOCAL_NAME, routes: [{ kind: "url", url: me.origin }], partition: "", addedAt: null } : null;
  };
  const statusOf = (/** @type {string} */ id) => {
    if (id === LOCAL_ID) return localWatched();
    if (machineOf(id)?.off) return OFF_WATCHED;
    const w = watched.get(id) ?? null;
    return w && w.status !== "online" && asleep(id) ? { ...w, status: /** @type {const} */ ("offline"), why: "asleep" } : w;
  };
  const alive = (/** @type {any} */ v) => !!v && !v.webContents.isDestroyed();
  const rowsNow = () => railRows(list.map((m) => (m.local ? { ...m, name: ownName() || m.name } : m)), statusOf, active, waiting, (id) => updates.get(id)?.note ?? null, working, spells);
  /** Whether a machine's Filament is older than this app's, as it last answered: one this app may update. @param {Machine} m */
  const older = (m) => !m.local && !m.off && !!appVersion && !!versions.get(m.id) && isNewer(appVersion, String(versions.get(m.id)));
  /** Whether this app updates a machine now: one asked and not failed. @param {string} id */
  const updatingNow = (id) => !!updates.get(id) && !updates.get(id)?.failed;
  /**
   * The machines Update all machines takes: older than this app, kept connected, none updating — nor one whose update
   * failed on the version it still runs, asked again from its own ⋯ alone.
   */
  const behind = () => (updateThere && appVersion ? list.filter((m) => older(m) && !updates.has(m.id)) : []);
  /** The page a machine is in the window: This computer's, or its view's while that lives. @param {string} id */
  const pageOf = (id) => (id === LOCAL_ID ? wc : views.get(id) && alive(views.get(id)?.view) ? views.get(id)?.view.webContents : null);
  /** The chat shown in place, while it is in sight: the page it lies over showing, its place given, its view alive. */
  const guestShown = () => (!!guest && active === guest.over && !!guest.rect && alive(views.get(guest.id)?.view) ? guest : null);
  /** The machine whose page is before the person: the chat shown in place's, else the one showing. */
  const showing = () => guestShown()?.id ?? active;
  /** A view's page's address with the chat alone's query where it shows one. @param {RemoteView} v */
  const pageUrl = (v) => (v.only ? `${v.page}${String(v.page).includes("?") ? "&" : "?"}${v.only}` : String(v.page));
  /** An address's hash. @param {string} url */
  const hashOf = (url) => {
    try {
      return new URL(String(url)).hash;
    } catch {
      return "";
    }
  };
  /** The chat shown in place gone from it: the page it lay over told. */
  const unguest = () => {
    if (!guest) return;
    const { id, over } = guest;
    guest = null;
    onGuest({ id, hash: null }, over);
  };

  /** Each harness page told its chip's state — only what moved —; `again`: that one told whatever it heard before. @param {string | null} [again] */
  const tell = (again = null) => {
    const rows = rowsNow();
    const placed = guestShown();
    for (const id of [LOCAL_ID, ...views.keys()]) {
      const page = pageOf(id);
      if (!page || page.isDestroyed?.()) continue;
      // A chat shown in place is lent what of the controls' room lies over its column alone.
      const at = placed && placed.id === id ? placed.rect : null;
      const frame = id === LOCAL_ID ? null : lentFrame({ platform, full: !!win.isFullScreen?.(), area, zoom: zoomOf(page), at, width: at ? win.getContentSize()[0] : 0 });
      const over = guest?.id === id && active === guest.over ? guest.over : null;
      const s = pageState(rows, mineOf(id) ? LOCAL_ID : id, { open: popping?.from === id, frame, at: over, ours: !!mineOf(id) || isOwn(id) });
      const said = JSON.stringify(s);
      if (said === told.get(id) && again !== id) continue;
      told.set(id, said);
      try {
        page.send("filament:machines", s);
      } catch {}
    }
  };
  /** Whether a machine's Filament may be updated from the popover, or its update under way called off. @param {string} id @returns {"update" | "cancel" | null} */
  const updateOf = (id) => {
    if (updatingNow(id)) return updates.get(id)?.cancels ? "cancel" : null;
    const m = machineOf(id);
    return updateThere && m && older(m) ? "update" : null;
  };
  /** The machines' gauges, as the popover's page last heard them. */
  let loadsSaid = "";
  /** The popover's page told how loaded each connected machine is: figures alone, set in the rows as they stand. */
  const tellLoads = () => {
    if (!loads || !popping || !alive(rail)) return;
    const now = Object.fromEntries(list.filter((m) => !m.off).map((m) => [m.id, loads.of(m.id)]));
    const said = JSON.stringify(now);
    if (said === loadsSaid) return;
    loadsSaid = said;
    rail.webContents.send("filament:rail-loads", now);
  };
  /** What the popover shows beside the machines' states, asked while it is open and no longer: their loads, and the left bar's machines. */
  const lookPop = () => {
    if (!popping) {
      unlook?.();
      unlook = null;
      return;
    }
    if (unlook) return;
    // What stands of an earlier look is said before the rows are: none of it is shown past its time.
    loadsSaid = "";
    tellLoads();
    const over = loads?.watch(() => list.filter((m) => !m.off).map((m) => m.id), tellLoads);
    const look = (unlook = () => over?.());
    out = null;
    void leftBar?.hidden().then((hidden) => {
      if (look !== unlook || gone) return;
      out = hidden;
      paint();
    }, () => {});
  };
  /** Last serialized `filament:rail-state` payload sent to `rail`, so unchanged repaints skip IPC and innerHTML. */
  let lastRailSent = "";
  const paint = () => {
    tell();
    lookPop();
    if (!alive(rail)) return;
    const { dark, colors } = look();
    const z = zoomOf(rail.webContents);
    const at = popping ? { x: popping.at.x / z, y: popping.at.y / z, width: popping.at.width / z, height: popping.at.height / z } : null;
    const n = behind().length;
    const next = railState(rowsNow(), { dark, colors, mod: platform === "darwin" ? "⌘" : "Ctrl+", bar, adding, choose: choosing?.offer ?? null, at, update: n ? { count: n, to: appVersion } : null, leftBar: !!leftBar, out, updateOf });
    const sig = JSON.stringify(next);
    if (sig === lastRailSent) return;
    lastRailSent = sig;
    rail.webContents.send("filament:rail-state", next);
  };

  /** A key that names a slot, from any page of the window: that machine shown. @param {any} e @param {any} input */
  const keys = (e, input) => {
    if (!shown()) return;
    const m = machineInSlot(list, slotOfInput(input, platform) ?? 0);
    if (!m) return;
    e.preventDefault();
    go(m.id);
  };
  wc.on("before-input-event", keys);

  const railOf = () => {
    if (alive(rail)) return rail;
    rail = new View({ webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: railPreload } });
    nameRenderer(rail.webContents, "the machines' popover");
    // See-through: the popover lies over the page it was opened from, which stays seen around it.
    rail.setBackgroundColor?.("#00000000");
    rail.webContents.on("will-navigate", (/** @type {any} */ e) => e.preventDefault());
    rail.webContents.setWindowOpenHandler?.(() => ({ action: "deny" }));
    rail.webContents.on("before-input-event", keys);
    rail.webContents.on("did-finish-load", () => {
      lastRailSent = loadsSaid = "";
      paint();
      tellLoads();
    });
    void Promise.resolve(rail.webContents.loadURL(railPage)).catch((/** @type {any} */ e) => log(`rail: its page did not load (${String(e?.message || e)})`));
    win.contentView.addChildView(rail);
    return rail;
  };

  /**
   * A machine's partition, set up once: its certificate check and its permissions. Chromium keeps each verdict the
   * check gives for the partition's life, so a certificate the machine was never paired with is met in a partition anew
   * (`add`, machines.js `partitionOf`).
   * @param {Machine} m
   */
  const arm = (m) => {
    if (armed.has(m.partition)) return;
    armed.add(m.partition);
    const ses = sessionOf(m.partition);
    // The machine as kept now: paired again, its new fingerprint is the one checked.
    ses.setCertificateVerifyProc((/** @type {any} */ request, /** @type {(n: number) => void} */ done) => done(certVerdict(machineOf(m.id) ?? m, request)));
    grants(ses, () => views.get(m.id)?.at ?? null);
  };
  /**
   * This window's sign-in at an address, carried from a machine's partition into the one it moves to: the claim made
   * there signs it out first, so pairing again leaves no second sign-in standing (claimScript `again`).
   * @param {string} from @param {string} to @param {string} url
   */
  const carryCookies = async (from, to, url) => {
    try {
      const got = /** @type {any[]} */ ((await sessionOf(from).cookies?.get({ url })) || []);
      for (const k of got)
        await sessionOf(to).cookies.set({ url, name: k.name, value: k.value, path: k.path || "/", secure: !!k.secure, httpOnly: !!k.httpOnly, ...(k.sameSite ? { sameSite: k.sameSite } : {}), ...(k.expirationDate ? { expirationDate: k.expirationDate } : {}) });
    } catch (/** @type {any} */ e) {
      log(`rail: this window's sign-in not carried to ${to} (${String(e?.message || e)})`);
    }
  };
  /**
   * A kept machine paired again at an address its partition holds no sign-in at — a way this pairing adds —: the sign-in
   * its other ways hold, brought there first, so the claim signs it out (claimScript `again`) and none is left standing
   * on the machine with nothing here holding it. It goes to the address the person pairs at, checked as the machine.
   * @param {string} from  the partition the machine had @param {string} to  the one it is paired in @param {string} url
   * @param {readonly import("./machines.js").Route[]} routes  the ways it had
   */
  const signInFor = async (from, to, url, routes) => {
    try {
      if (await signInAt(sessionOf(to), url)) return;
      const there = new URL(url).origin;
      for (const r of routes) {
        const at = originOfRoute(r);
        const old = at && at !== there ? await signInAt(sessionOf(from), at) : null;
        if (!old) continue;
        const secure = there.startsWith("https:");
        await sessionOf(to).cookies.set({ url: there, name: secure ? SIGN_IN_HTTPS : SIGN_IN_PLAIN, value: old.value, path: "/", secure, httpOnly: true, sameSite: "strict", ...(old.expirationDate ? { expirationDate: old.expirationDate } : {}) });
        return;
      }
    } catch (/** @type {any} */ e) {
      log(`rail: this window's sign-in not brought to ${url} (${String(e?.message || e)})`);
    }
  };
  /**
   * This window's sign-in made at the address a machine was paired at, given its other https addresses in its
   * partition (`giveSignIn`). @param {string} partition @param {string} url  where it was paired
   * @param {readonly import("./machines.js").Route[]} routes
   */
  const shareSignIn = async (partition, url, routes) => {
    try {
      await giveSignIn(sessionOf(partition), url, routes);
    } catch (/** @type {any} */ e) {
      log(`rail: this window's sign-in not given its machine's other ways (${String(e?.message || e)})`);
    }
  };

  /**
   * The windows a machine's pages opened, closed: they are that machine's, its cookie in them — they go with its view,
   * and as its page leaves the address they were opened at (the review of p3-shell; the hunt of p3-add: one stood on at
   * an address another machine had taken).
   * @param {RemoteView} v
   */
  const closePopups = (v) => {
    for (const p of v.popups) {
      try {
        if (!p.isDestroyed()) p.destroy();
      } catch {}
    }
    v.popups.clear();
  };
  /** @param {Machine} m @param {RemoteView} v @param {readonly Tried[]} tried */
  const showUnreachable = (m, v, tried) => {
    const page = unreachablePage(m.name, tried, { dark: look().dark, bar: win.isFullScreen?.() ? 0 : BAR_H });
    v.at = null;
    v.update = null;
    v.updating = false;
    closePopups(v);
    if (page === v.shown) return;
    v.shown = page;
    void Promise.resolve(v.view.webContents.loadURL(page)).catch(() => {});
  };
  /** @param {Machine} m @param {RemoteView} v @param {import("./machines.js").Update} update @param {string} why */
  const showUpdate = (m, v, update, why) => {
    v.updateWhy = why;
    const u = updates.get(m.id);
    const install = update.side === "there" && !!updateThere && !!appVersion && !updatingNow(m.id);
    const page = updatePage(m.name, update.side, why, { dark: look().dark, bar: win.isFullScreen?.() ? 0 : BAR_H, install, note: u?.note ?? "" });
    v.at = null;
    v.updating = false;
    closePopups(v);
    if (page === v.shown) return;
    v.shown = page;
    void Promise.resolve(v.view.webContents.loadURL(page)).catch(() => {});
  };
  /** Its row and its update page drawn again: an update of its started, failed or done. @param {Machine} m */
  const redraw = (m) => {
    paint();
    const v = views.get(m.id);
    if (v && v.update && v.at === null && alive(v.view)) showUpdate(m, v, v.update, v.updateWhy || "");
  };
  /**
   * An update of its done: it runs `ran`; its row's line let go. Its update page is not drawn again: it is asked at
   * once, and its own page opens where it answers on this app's wire now — the ask that read `ran` (`asking`) does.
   * @param {Machine} m @param {string} ran @param {{ asking?: boolean }} [o]
   */
  const updated = (m, ran, { asking = false } = {}) => {
    updates.delete(m.id);
    versions.set(m.id, ran);
    log(`update: ${m.id} runs Filament ${ran}`);
    const v = views.get(m.id);
    if (v?.update && v.at === null && alive(v.view)) {
      paint();
      if (!asking) void ask(m);
      return;
    }
    redraw(m);
  };
  /** An update of its not started, or ended failing: said on its row and its update page until it is asked again. @param {Machine} m @param {string} note */
  const failed = (m, note) => {
    const u = updates.get(m.id);
    if (!u) return;
    u.failed = true;
    u.note = note;
    log(`update: ${m.id}: ${note}`);
    redraw(m);
  };
  /**
   * An update of a machine's Filament this app asked for, followed as the machine is looked at: done once it answers on
   * the version asked or a later one, or its update there said it ended well; else its update route asked how it goes,
   * each `UPDATE_LOOK_MS` at most, and one that ended failing — or ended with no word of how it went: stopped, or the
   * machine restarted under it — said with its words' last line. One that failed is let go once it runs another version.
   * @param {Machine} m
   */
  const followUpdate = (m) => {
    const u = updates.get(m.id);
    if (gone) return;
    if (!u) return joinUpdate(m);
    const ran = versions.get(m.id);
    if (ran && !isNewer(u.to, ran)) return updated(m, ran, { asking: true });
    if (u.failed) {
      if (ran && ran !== u.from) {
        updates.delete(m.id);
        redraw(m);
      }
      return;
    }
    if (!updateThere || u.looking || now() - u.lookedAt < UPDATE_LOOK_MS) return;
    u.looking = true;
    void updateThere
      .look(m)
      .catch((/** @type {any} */ e) => ({ words: String(e?.message || e) }))
      .then((s) => {
        u.looking = false;
        u.lookedAt = now();
        if (gone || updates.get(m.id) !== u || "words" in s) return;
        // A relaunched desktop knows its running version but no longer has the previous process's update job.
        if (s.version && (s.version === u.to || isNewer(s.version, u.to))) return updated(m, s.version);
        const last = s.last?.version === u.to ? s.last : null;
        if (s.running) {
          u.cancels = s.cancels === true;
          const waiting = `updating to ${u.to} — waiting for work to finish`;
          if (last?.waiting && u.note !== waiting) {
            u.note = waiting;
            redraw(m);
          }
          return;
        }
        if (last?.code === 0) return updated(m, u.to);
        const said = String(last?.words || "").trim().split("\n").filter(Boolean).at(-1);
        if (last?.cancelled) return failed(m, `update to ${u.to} was ${said}`);
        failed(m, last && last.code !== null ? `update to ${u.to} failed — ${said || `filament update ended with code ${last.code}`}` : `update to ${u.to} ended with no word of how it went — filament update there says where it stands`);
        updateFailed(`${m.name} — ${u.note}`);
      });
  };
  /**
   * An update that already runs there as this app first hears from a machine older than it — asked for before this app
   * restarted, or from another computer —: its row follows it as one asked here. @param {Machine} m
   */
  const joinUpdate = (m) => {
    if (!updateThere || joined.has(m.id) || !older(m)) return;
    joined.add(m.id);
    void updateThere.look(m).then((s) => {
      if (gone || updates.has(m.id) || !machineOf(m.id) || "words" in s || !s.running || !s.last?.version) return;
      const to = String(s.last.version);
      updates.set(m.id, { to, from: String(versions.get(m.id) || ""), at: now(), note: `updating to ${to}…`, failed: false, lookedAt: 0, looking: false, cancels: s.cancels === true });
      redraw(m);
    }, () => {});
  };
  /** The update under way there called off: its row let go. @param {Machine} m */
  const cancelUpdate = async (m) => {
    const u = updates.get(m.id);
    if (!updateThere || !u || u.failed) return;
    const r = await updateThere.cancel(m).catch((/** @type {any} */ e) => ({ ok: /** @type {const} */ (false), words: String(e?.message || e) }));
    if (gone || updates.get(m.id) !== u) return;
    if (!r.ok) return updateFailed(`${m.name} — update not cancelled — ${r.words}`);
    updates.delete(m.id);
    log(`update: ${m.id}'s update to ${u.to} cancelled`);
    redraw(m);
  };
  /**
   * A machine's Filament updated to this app's version (lib/update-there.js `start`): its row says so meanwhile, and why
   * where it did not start, or what stands where it was installed and not restarted on. One updated over SSH is done
   * once its command said it restarted on it. @param {Machine} m
   */
  const startUpdate = async (m) => {
    if (!updateThere || !appVersion || gone || updatingNow(m.id)) return;
    const u = { to: appVersion, from: String(versions.get(m.id) || ""), at: now(), note: `updating to ${appVersion}…`, failed: false, lookedAt: 0, looking: true };
    updates.set(m.id, u);
    log(`update: ${m.id} asked to update to ${appVersion}`);
    redraw(m);
    /** @type {import("./update-there.js").UpdateStart} */
    const r = await updateThere.start(m, appVersion).catch((/** @type {any} */ e) => ({ ok: /** @type {const} */ (false), words: String(e?.message || e) }));
    u.looking = false;
    u.lookedAt = now();
    if (gone || updates.get(m.id) !== u) return;
    if (!r.ok) {
      failed(m, r.installed ? r.words : `update not started — ${r.words}`);
      if (!r.installed) return `${m.name} — ${u.note}`;
      return;
    }
    u.cancels = r.cancels === true;
    if (r.ssh) updated(m, appVersion);
  };
  /**
   * Machines' Filament updated to this app's version, asked first: one machine's (its ⋯ menu, its update page) or every
   * one older than this app (Update all machines). @param {Machine[]} ms
   */
  const updateSome = async (ms) => {
    if (!updateThere || !appVersion || gone || !ms.length) return;
    const one = ms.length === 1 ? ms[0] : null;
    const yes = await confirm({
      title: `Update Filament on ${one ? one.name : `${ms.length} machines`}?`,
      detail: one
        ? `${one.name} will download Filament ${appVersion} and restart when idle. Older desktop apps may need a local update.`
        : `Each machine will download Filament ${appVersion} and restart when idle. Older desktop apps may need a local update.\n\n${ms.map((m) => m.name).join(", ")}`,
      yes: "Update",
    });
    if (!yes || gone) return;
    const failures = (await Promise.all(ms.map(startUpdate))).filter(Boolean);
    if (!gone && failures.length) updateFailed(failures.join("\n\n"));
  };
  /** @param {RemoteView} v @param {import("./machines.js").Route} route */
  const openAt = (v, route) => {
    const at = originOfRoute(route);
    if (v.at !== null && v.at !== at) closePopups(v);
    v.at = at;
    v.ended = false;
    v.shown = "";
    log(`rail: a machine's harness opens at ${v.at}`);
    // A chat shown alone opens at its chat again, whatever its page went through meanwhile.
    const wanted = v.wanted && now() - v.wanted.asked <= WANTED_MS ? v.wanted.hash : v.only ? v.chat || "" : "";
    v.wanted = null;
    v.page = harnessAt(route);
    void Promise.resolve(v.view.webContents.loadURL(`${pageUrl(v)}${wanted}`)).catch(() => {});
  };
  /**
   * A machine asked: its state, and its view moved where it now answers. `opening`: the ask that opens its view the
   * first time — the looks meanwhile leave the view to it.
   * @param {Machine} m @param {{ opening?: boolean }} [o]
   */
  const ask = async (m, { opening = false } = {}) => {
    // A pairing started meanwhile has the view: an ask from before it neither moves it nor says its state (the review
    // of p3-add: an opening ask's answer loaded the harness over the claim's page).
    const epoch = pairings.get(m.id) || 0;
    const r = await pick(m).catch((/** @type {any} */ e) => ({ route: null, tried: [{ url: "", why: String(e?.message || e) }] }));
    // Nor is one removed meanwhile told of: nothing of it is kept again.
    if (pairing.has(m.id) || (pairings.get(m.id) || 0) !== epoch || !machineOf(m.id)) return;
    const tried = /** @type {Tried[]} */ (r.tried);
    // One on a wire this app does not speak is not waited on either: which side to update is said at once.
    watched.set(m.id, machineWatch(watched.get(m.id) ?? null, { answered: !!r.route, why: tried.at(-1)?.why ?? null, wrong: !r.route && (tried.some((t) => t.wrong) || !!(/** @type {any} */ (r).update)) }, now()));
    // The version its Filament runs, as it answers — on a wire this app does not speak too —: an update of it under way
    // reads it (`followUpdate`).
    const ran = /** @type {any} */ (r).version;
    if ((r.route || /** @type {any} */ (r).update) && typeof ran === "string" && ran) versions.set(m.id, ran);
    followUpdate(m);
    // The name it answers by now — renamed there, or its own name read anew (the owner's MacBook of 11-09, kept as
    // "192.168.0.77" as it paired) — is the window's too; its menu, its chip and the popover read it from the list.
    // Cleaned as a pairing cleans it (remotes.js `machineAt`), so the name kept is the one compared next time. One the
    // machines file could not keep is not tried again on each look, and holds no page from opening.
    const said = r.route && typeof r.name === "string" ? cleanName(r.name) : "";
    if (said && said !== m.name && unkept.get(m.id) !== said) {
      let got = null;
      try {
        got = keep.rename?.(m.id, said) ?? null;
      } catch (/** @type {any} */ e) {
        unkept.set(m.id, said);
        log(`rail: machine ${m.id} keeps its name here: its new one could not be kept (${String(e?.message || e)})`);
      }
      if (got) {
        unkept.delete(m.id);
        log(`rail: machine ${m.id} renamed as it answers`);
        sync();
      }
    }
    const v = views.get(m.id);
    const still = () => views.get(m.id) === v && !!v && alive(v.view) && !gone;
    if (!v || !still() || (v.opening && !opening)) return;
    const was = v.at;
    const update = /** @type {import("./machines.js").Update | undefined} */ (/** @type {any} */ (r).update) ?? null;
    if (!r.route && update) {
      // It answers on a wire this app does not speak: which side to update, said — unless its own page was opened all
      // the same, which stays while it answers where it was opened.
      v.update = update;
      if (!(v.updating && was === originOfRoute(update.route))) showUpdate(m, v, update, tried.at(-1)?.why ?? "");
      return;
    }
    if (!r.route) {
      // Another machine answers at its page's address (a tunnel's port another program took): the page goes at once,
      // and its cookie with it — never sent on to whoever holds that address now (the review of p3-shell). A look that
      // got no answer leaves a page opened all the same as it is, as any page (the review of s4c).
      if (was === null || tried.some((t) => t.wrong && originOfRoute(t) === was)) showUnreachable(m, v, tried);
      return;
    }
    v.update = null;
    v.updating = false;
    const at = originOfRoute(r.route);
    const unmoved = () => still() && v.at === was && !pairing.has(m.id) && (pairings.get(m.id) || 0) === epoch;
    /**
     * The page moved to the way that answered, what it kept for this tab with it — read where it was, handed to its
     * page at the next address it loads at, before its own scripts run (`carryFor`) —; not where it moved or went
     * meanwhile. `calmly`: a move to a better way, made only where the page was read and holds nothing a reload loses;
     * else where the page's own address answers as another machine, nothing of it goes. → whether it moved.
     * @param {import("./machines.js").Route} route @param {{ calmly?: boolean, wrong?: boolean }} [o]
     */
    const moveTo = async (route, { calmly = false, wrong = false } = {}) => {
      const read = was !== null && !v.shown && !wrong ? await readPage(v, was) : null;
      if (calmly && (!read || read.held)) return false;
      if (!unmoved()) return false;
      v.carry = read ? read.pairs : null;
      if (calmly) log(`rail: machine ${m.id}'s page moves to a better way, ${at}`);
      openAt(v, route);
      return true;
    };
    if (was === null) return v.ended && !opening ? undefined : openAt(v, r.route);
    const failed = tried.filter((t) => originOfRoute(t) === was);
    if (failed.length) return void (await moveTo(r.route, { wrong: failed.some((t) => t.wrong) }));
    if (was === at) return;
    const own = m.routes.find((x) => originOfRoute(x) === was);
    // A better way than its page's answers — the home network back after the tailnet —: moved there once nothing is
    // lost by it (`calm`, and nothing held in its page).
    if (own && rankOf(r.route) < rankOf(own) && calm(m.id, v) && (await moveTo(r.route, { calmly: true }))) return;
    // Its own address asked itself, and the page moves only where it no longer answers as the machine — a better route
    // back while it is at work is no reason to load it anew; its own gone, no reason to stay.
    const answers = own ? await pick({ ...m, routes: [own] }).then((x) => !!x.route, () => false) : false;
    if (!answers && unmoved()) await moveTo(r.route);
  };
  /**
   * Whether a page may move to a better way now: no turn at work on its machine (`busy`, which a reload would cut from
   * sight), no window of its page's open (they close as it moves), and the page out of sight or the person's hand off it
   * for `TYPED_MS`. @param {string} id @param {RemoteView} v
   */
  const calm = (id, v) => !busy(id) && !v.popups.size && (showing() !== id || now() - (v.typed || 0) >= TYPED_MS);
  /**
   * A page at `at` read in a world of the app's own (`CARRY_WORLD`, `pageKept`) — none where it shows another address,
   * or does not say within 2 s. @param {RemoteView} v @param {string} at
   * @returns {Promise<{ held: boolean, pairs: [string, string][] } | null>}
   */
  const readPage = async (v, at) => {
    try {
      const c = v.view.webContents;
      if (new URL(String(c.getURL?.() || "")).origin !== at || typeof c.executeJavaScriptInIsolatedWorld !== "function") return null;
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let timer;
      const late = new Promise((r) => void (timer = setTimeout(() => r(null), 2000)));
      const said = await Promise.race([c.executeJavaScriptInIsolatedWorld(CARRY_WORLD, [{ code: READ_PAGE }]), late]).finally(() => clearTimeout(timer));
      return pageKept(said);
    } catch {
      return null;
    }
  };

  /** What an evicted view's page kept for its tab, by its machine: its next view's page is handed it (`viewOf`, `carryFor`). @type {Map<string, [string, string][]>} */
  const evictedKept = new Map();
  /** Whether an eviction pass reads pages now: one at a time. */
  let evicting = false;
  /**
   * Evict a hidden idle remote view without discarding its machine's watched status or update state; what its page kept
   * for its tab (`pairs`, read as `renew` reads it) waits for the machine's next view. @param {string} id @param {[string, string][]} pairs
   */
  const evictView = (id, pairs) => {
    const v = views.get(id);
    if (!v) return;
    views.delete(id);
    told.delete(id);
    tints.delete(id);
    evictedKept.set(id, pairs);
    browserOf(id)?.parkAll(win, id);
    try {
      win.contentView.removeChildView(v.view);
    } catch {}
    try {
      if (alive(v.view)) v.view.webContents.close();
    } catch {}
    closePopups(v);
  };
  /** A view out of sight that nothing holds open: not shown whole or in place, not paired, opening or renewing, no window of its page's open. @param {string} id @param {RemoteView} v @param {string | null} keepId */
  const evictable = (id, v, keepId) => id !== active && id !== keepId && guest?.id !== id && guest?.over !== id && !pairing.has(id) && !v.opening && !v.renewing && v.popups.size === 0;
  /**
   * Reclaim idle hidden remote views past `IDLE_VIEW_MS` or over `MAX_IDLE_VIEWS` (oldest-used first): each read first,
   * and let go of only where its page says and holds nothing a load does not keep (files attached and not sent) — what it
   * kept for its tab, its drafts and queued messages, goes to its next view's page. One that does not say stays.
   * @param {string | null} [keepId]
   */
  const evictIdleViews = async (keepId = null) => {
    if (evicting || gone) return;
    evicting = true;
    try {
      const ts = now();
      /** @type {[string, RemoteView][]} */
      const idle = [...views].filter(([id, v]) => evictable(id, v, keepId)).sort((a, b) => (a[1].lastUsed ?? 0) - (b[1].lastUsed ?? 0));
      const over = idle.length - MAX_IDLE_VIEWS;
      for (const [i, [id, v]] of idle.entries()) {
        const used = v.lastUsed;
        if (i >= over && ts - (used ?? 0) < IDLE_VIEW_MS) continue;
        const read = v.at ? await readPage(v, v.at) : null;
        if (gone || views.get(id) !== v || v.lastUsed !== used || !evictable(id, v, keepId) || !read || read.held) continue;
        evictView(id, read.pairs);
      }
    } finally {
      evicting = false;
    }
  };

  /** @param {Machine} m @returns {RemoteView} */
  const viewOf = (m) => {
    const had = views.get(m.id);
    if (had && alive(had.view)) {
      had.lastUsed = now();
      return had;
    }
    const me = mineOf(m.id) ? mine?.() : null;
    if (!me) arm(m);
    const prefs = me ? me.prefs : remotePrefs(m);
    // Its one bridge, its page's alone: the windows its pages open are made with `prefs`, none of it. This computer's
    // own is Filament's page here, with the bridge and the session that has.
    const preload = me ? me.preload : machinePreload;
    const view = new View({ webPreferences: preload ? { ...prefs, preload } : prefs });
    me?.own(view.webContents);
    nameRenderer(view.webContents, `the page of ${m.name}`);
    view.setBackgroundColor?.(look().dark ? "#1e1e1e" : "#ffffff");
    /** @type {RemoteView} */
    const v = { view, at: null, shown: "", opening: false, popups: new Set(), only: "", chat: "", moves: 0, lastUsed: now(), carry: evictedKept.get(m.id) ?? null };
    evictedKept.delete(m.id);
    guard(view.webContents, {
      originOf: () => v.at,
      prefs,
      machine: me ? "" : m.id,
      onChild: (/** @type {any} */ child) => {
        v.popups.add(child);
        child.on?.("closed", () => v.popups.delete(child));
      },
    });
    view.webContents.on("before-input-event", keys);
    // The person's hand on it — a key, a press, a scroll —: its page left where it is a while (`calm`).
    view.webContents.on("input-event", (/** @type {any} */ _e, /** @type {any} */ input) => {
      v.lastUsed = now();
      if (HAND.test(String(input?.type))) v.typed = now();
      if (PRESS.test(String(input?.type))) v.pressed = now();
    });
    // Its chat shown alone moved — a chat of its own opened there, its history gone back —: This computer's list follows
    // it. Its page's own address alone, at its Filament.
    const moved = (/** @type {string} */ url) => {
      if (!v.only || views.get(m.id) !== v || v.at === null) return;
      let origin = "";
      try {
        origin = new URL(String(url)).origin;
      } catch {}
      if (origin !== v.at) return;
      v.chat = hashOf(url);
      if (guest?.id === m.id) onGuest({ id: m.id, hash: v.chat }, guest.over);
    };
    view.webContents.on("did-navigate-in-page", (/** @type {any} */ _e, /** @type {string} */ url, /** @type {boolean} */ main) => void (main !== false && moved(url)));
    view.webContents.on("did-navigate", (/** @type {any} */ _e, /** @type {string} */ url) => {
      anew(m.id);
      moved(url);
    });
    // Its Filament's page that did not load — the machine went, its certificate is another: the app's page says so. Not
    // while a pairing has the view: the claim's own load says how it went, and the app's page would cut it off.
    view.webContents.on("did-fail-load", (/** @type {any} */ _e, /** @type {number} */ code, /** @type {string} */ desc, /** @type {string} */ url, /** @type {boolean} */ main) => {
      if (!main || code === -3 || v.at === null || pairing.has(m.id)) return;
      const was = v.at;
      log(`rail: ${was} did not load (${desc || code})`);
      showUnreachable(machineOf(m.id) ?? m, v, [{ url: String(url || was), why: `${was} did not load (${desc || `error ${code}`})` }]);
    });
    // Its page's process ended: loaded again where it was, as the app's own windows are. One that keeps ending says so,
    // and opens again when its machine is picked.
    watchRenderer(view.webContents, {
      name: () => `the page of ${m.name}`,
      log,
      quitting: () => gone || views.get(m.id) !== v,
      now,
      recover: (plan) => {
        const at = v.at;
        setTimeout(() => {
          if (gone || views.get(m.id) !== v || !alive(view) || pairing.has(m.id) || v.at !== at || at === null) return;
          if (plan.do === "again" || plan.do === "without") {
            if (plan.url) void Promise.resolve(view.webContents.loadURL(plan.url)).catch(() => {});
            else view.webContents.reload?.();
            return;
          }
          v.ended = true;
          showUnreachable(machineOf(m.id) ?? m, v, [{ url: at, why: "its page kept stopping in this window, and is loaded no more until you pick the machine again" }]);
        }, RELOAD_AFTER_MS).unref?.();
      },
    });
    view.setVisible(false);
    win.contentView.addChildView(view);
    views.set(m.id, v);
    void evictIdleViews(m.id);
    return v;
  };
  /** @param {string} id */
  const drop = (id) => {
    const v = views.get(id);
    if (guest?.id === id || guest?.over === id) unguest();
    views.delete(id);
    watched.delete(id);
    told.delete(id);
    tints.delete(id);
    browserOf(id)?.parkAll(win, id);
    if (!v) return;
    try {
      win.contentView.removeChildView(v.view);
    } catch {}
    try {
      if (alive(v.view)) v.view.webContents.close();
    } catch {}
    closePopups(v);
  };
  /**
   * A machine the window no longer keeps: its view gone (`drop`), and everything kept for it — its state, the version it
   * ran, an update of it followed, the name it could not keep, what its evicted page kept —, so one added again starts
   * from nothing. @param {string} id
   */
  const forget = (id) => {
    drop(id);
    watched.delete(id);
    versions.delete(id);
    updates.delete(id);
    unkept.delete(id);
    evictedKept.delete(id);
  };

  /** Last applied bounds and visibility per view so resize ticks skip redundant native setBounds/setVisible calls. @type {WeakMap<object, { bounds: string, visible: boolean | null }>} */
  const viewBox = new WeakMap();
  /** @param {any} view @param {{ x: number, y: number, width: number, height: number } | null} bounds @param {boolean} visible */
  const applyView = (view, bounds, visible) => {
    let prev = viewBox.get(view);
    if (!prev) viewBox.set(view, (prev = { bounds: "", visible: null }));
    if (bounds) {
      const b = `${bounds.x},${bounds.y},${bounds.width},${bounds.height}`;
      if (prev.bounds !== b) {
        view.setBounds(bounds);
        prev.bounds = b;
      }
    }
    if (prev.visible !== visible) {
      view.setVisible(visible);
      prev.visible = visible;
    }
  };

  /**
   * The view showing on top of the window's pages — the agent's browser page placed after them included —, the chat
   * shown in place over it, each with that machine's chats' pages this app holds over its view (`browserOf`), and the
   * app's page over everything while the popover or the Add sheet shows.
   */
  const raise = () => {
    if (gone || win.isDestroyed()) return;
    const ids = [...new Set([active, showing()])].filter((id) => id !== LOCAL_ID && alive(views.get(id)?.view));
    const wantRail = alive(rail) && (adding || popping) ? rail : null;
    const want = [...ids.map((id) => views.get(id)?.view), ...(wantRail ? [wantRail] : [])];
    const kids = Array.isArray(win.contentView?.children) ? win.contentView.children : null;
    if (kids !== null && want.every((v, i) => kids[kids.length - want.length + i] === v)) {
      for (const id of ids) browserOf(id)?.lift(win, id);
      return;
    }
    for (const id of ids) {
      win.contentView.addChildView(views.get(id)?.view);
      browserOf(id)?.lift(win, id);
    }
    if (wantRail) win.contentView.addChildView(wantRail);
  };
  /**
   * The window takes a press on a view over its own page as a drag wherever that page's top row drags: a Mac's (Electron
   * #28057; the owner's of 11-08: another machine's Chat, Agents and Plan not pressed, its title only at its left edge,
   * where This computer's page has a button of its own), and Windows' and Linux's, whose hit test asks each view's drag
   * regions in the order the views were added, This computer's page first, whatever lies over it (Electron 45
   * native_window.cc `NonClientHitTest`; the owner's of 11-09: the Mac's Settings gear and machine chip took no press in
   * Windows' window). While anything lies over This computer's page, its drag regions are off — the view over it drags by
   * its own; while a chat shown in place lies over its column alone, that column's are (`UNDRAG_COLUMN_CSS`). The key of
   * the CSS that does it, while it is in, and which CSS. @type {Promise<string | null> | null}
   */
  let undragged = null;
  /** The CSS in, or on its way. */
  let undragCss = "";
  /** What lies over This computer's page: everything (another machine showing, the app's page), its column, or nothing. @type {"" | "all" | "column"} */
  let covered = "";
  const undrag = () => {
    const want = covered === "all" ? UNDRAG_CSS : covered === "column" ? UNDRAG_COLUMN_CSS : "";
    if (want === undragCss && (!!undragged || !want)) return;
    if (undragged) {
      const was = undragged;
      undragged = null;
      void was.then((k) => k && wc.removeInsertedCSS(k)).catch(() => {});
    }
    undragCss = want;
    if (want) undragged = Promise.resolve(wc.insertCSS(want)).catch(() => null);
  };
  /** Another machine's page a chat lies over, its column's drag regions off as This computer's are: whose, and the key of its CSS. @type {{ id: string, page: any, key: Promise<string | null> } | null} */
  let under = null;
  /** @param {string} id  the machine whose page a chat lies over now, "" for none */
  const undragUnder = (id) => {
    const page = id ? pageOf(id) : null;
    if (page === (under?.page ?? null)) return;
    const was = under;
    under = page ? { id, page, key: Promise.resolve(page.insertCSS?.(UNDRAG_COLUMN_CSS)).catch(() => null) } : null;
    void was?.key.then((k) => k && !was.page.isDestroyed?.() && was.page.removeInsertedCSS(k)).catch(() => {});
  };
  // Its page loaded anew has none of it: put in again while covered. One put in as the new page came, before its
  // dom-ready, is in that page: taken out, or it would stay once nothing covers it (a key the page holds not is nothing).
  wc.on("dom-ready", () => {
    const was = undragged;
    undragged = null;
    undragCss = "";
    void was?.then((k) => k && wc.removeInsertedCSS(k)).catch(() => {});
    undrag();
  });
  // This computer's page loaded anew knows of no chat it showed in place: that chat goes from over its column.
  wc.on("did-navigate", () => anew(LOCAL_ID));
  /** A page loaded anew: the chat that lay over its column goes. @param {string} id */
  function anew(id) {
    if (guest?.over !== id || gone) return;
    guest = null;
    layout();
    tell();
  }
  const layout = () => {
    if (gone || win.isDestroyed()) return;
    if (!shown()) {
      active = LOCAL_ID;
      popping = null;
    }
    const [width, height] = win.getContentSize();
    // The title bar Filament draws on every system (lib/frame.js), none in full screen: the Add sheet's top row drags.
    bar = !win.isFullScreen() ? BAR_H : 0;
    const at = switchLayout({ width, height }, { remote: active !== LOCAL_ID, over: adding || !!popping });
    const placed = guestShown();
    covered = at.over || at.view ? "all" : placed ? "column" : "";
    undrag();
    undragUnder(placed && placed.over !== LOCAL_ID ? placed.over : "");
    if (at.over) {
      const r = railOf();
      applyView(r, at.over, true);
    } else if (alive(rail)) applyView(rail, null, false);
    for (const [id, v] of views) {
      const bounds = id === active && at.view ? at.view : placed?.id === id ? placed.rect : null;
      if (bounds) v.lastUsed = now();
      applyView(v.view, bounds, !!bounds);
      // Its chats' pages drawn over its Browser pane go from sight with it.
      if (!bounds) browserOf(id)?.parkAll(win, id);
    }
    raise();
    dress();
  };
  /** The colours the window's controls were last dressed in: the page showing's — none kept for This computer's (`tintFrom`). */
  let dressed = "";
  const dress = () => {
    const c = tints.get(showing()) ?? null;
    const key = c ? `${c.color} ${c.symbolColor}` : "";
    if (key === dressed) return;
    dressed = key;
    tint(c);
  };
  /** The keys are owed the page before the person once the window is in front again: it changed as another app was. */
  let keysOwed = false;
  /** The keys to the page before the person: the app's page while it shows, the machine showing's, else the chat shown in place's. */
  const focus = () => {
    keysOwed = false;
    if ((adding || popping) && alive(rail)) return rail.webContents.focus();
    const id = showing();
    const v = views.get(id);
    (id !== LOCAL_ID && v && alive(v.view) ? v.view.webContents : wc).focus();
  };

  /**
   * The machines read again: one gone from the list goes from the window, its view closed and everything kept for it
   * let go (`forget`) — and one disconnected, its page and the windows it opened closed, so nothing of it notifies here;
   * This computer shown where either showed.
   */
  const sync = () => {
    list = machines();
    const away = (/** @type {string} */ id) => !machineOf(id) || !!machineOf(id)?.off;
    for (const id of new Set([...views.keys(), ...watched.keys(), ...versions.keys(), ...updates.keys(), ...unkept.keys()])) if (!machineOf(id) && !mineOf(id)) forget(id);
    for (const id of [...views.keys()]) if (away(id) && !mineOf(id)) drop(id);
    if (away(active)) active = LOCAL_ID;
  };
  const lookAll = async () => {
    if (looking || gone) return;
    looking = true;
    try {
      sync();
      // Each machine's state painted as it answers: one slow to — an SSH host that is down — holds no other's back. One
      // disconnected is asked nothing.
      await Promise.all(list.filter((m) => !m.local && !m.off).map((m) => ask(m).then(() => void (!gone && paint()))));
    } finally {
      looking = false;
    }
    if (gone) return;
    void evictIdleViews();
    layout();
    paint();
  };
  /** The machines read again, and drawn as they are: asked every `LOOK_EVERY_MS` while another one is kept. */
  const refresh = () => {
    if (gone) return;
    sync();
    if (shown() && !timer) {
      timer = every(() => void lookAll(), LOOK_EVERY_MS);
      void lookAll();
    } else if (!shown() && timer) {
      stopEvery(timer);
      timer = null;
    }
    layout();
    paint();
  };
  /**
   * A machine shown in the window: This computer's page, or that machine's view — made and opened the first time.
   * False for a machine the window does not hold.
   * @param {string} id
   */
  function select(id) {
    if (gone) return false;
    let m = machineOf(id);
    if (!m || !shown()) return false;
    // One disconnected, picked — in the popover, by its key, from the tray, or its menu's Connect —: connected again.
    if (m.off) {
      if (!keep.off?.(id, false)) return false;
      log(`rail: machine ${id} connected again`);
      sync();
      m = machineOf(id);
      if (!m || m.off) return false;
    }
    // A machine shown by its key while the popover is open: the popover goes with the page it was opened over.
    if (popping) {
      popping = null;
      if (id === active) {
        layout();
        paint();
      }
    }
    if (id !== active) {
      active = id;
      log(`rail: ${m.local ? "this computer" : `machine ${m.id}`} shown`);
      onShow(id);
      if (!m.local) {
        const v = viewOf(m);
        // Its chat shown in place, shown whole now: its whole page, at that chat.
        if (guest?.id === id) unguest();
        whole(v);
        if (v.at === null && !v.opening) {
          v.opening = true;
          void ask(m, { opening: true }).finally(() => {
            v.opening = false;
            paint();
          });
        }
      }
      layout();
      paint();
    }
    focus();
    return true;
  }

  /**
   * A machine the person picked, by its row or its key: shown, at the page of a whole machine's before them — Settings
   * and its section, a page of the Library, Artifacts — where one is, so the same page of two machines is one pick
   * apart. @param {string} id
   */
  function go(id) {
    const page = guestShown() ? null : pageOf(active);
    const at = id === active || !page || page.isDestroyed?.() ? "" : hashOf(page.getURL?.() || "");
    if (!WHOLE_PAGE.test(at) || !machineOf(id) || machineOf(id)?.off) return select(id);
    if (id !== LOCAL_ID) return openOn(id, at);
    if (!select(id)) return false;
    openHere(at);
    return true;
  }

  /**
   * A view that shows a chat alone shows its whole page again, at the address it shows — the one its page last went to,
   * loaded anew, its query gone —; `hash`: at that address instead. @param {RemoteView} v @param {string} [hash]
   */
  function whole(v, hash) {
    if (!v.only) return false;
    const at = hash ?? (v.chat || hashOf(v.view.webContents.getURL?.() || ""));
    v.only = "";
    v.chat = "";
    v.moves = 0;
    if (v.at === null || !v.page || !alive(v.view)) return false;
    v.wanted = null;
    void Promise.resolve(v.view.webContents.loadURL(`${v.page}${at}`)).catch(() => {});
    return true;
  }

  /**
   * A view shown in place made anew where it is reached, after `GUEST_MOVES` chats: a page moved from chat to chat for
   * long keeps what it drew (the leak hunt of 11-19). What its page kept for this tab — its drafts, its queued messages —
   * is read first and handed to the new one's page (`carryFor`); the chats asked meanwhile wait on it, the new page
   * opening at the last. One whose page does not say, or holds what no load keeps (files attached and not sent), moves
   * in place instead, and is made anew at a later move. Gone, shown whole or moved to another way meanwhile: left to
   * what did that. @param {Machine} m @param {RemoteView} v
   */
  const renew = async (m, v) => {
    const { at, page } = v;
    const asked = (v.renewing = { keys: false });
    const read = at ? await readPage(v, at) : null;
    v.renewing = null;
    if (gone || views.get(m.id) !== v || !alive(v.view) || !v.only || v.at !== at || v.page !== page) return;
    if (!read || read.held) {
      v.wanted = null;
      void Promise.resolve(v.view.webContents.loadURL(`${pageUrl(v)}${v.chat}`)).catch(() => {});
      return;
    }
    // Its page opened all the same on a wire this app does not speak stays so (the review of s4c).
    const { update, updating, only, chat } = v;
    const was = watched.get(m.id);
    // Shown in place again at once: nothing to tell This computer's page.
    const placed = guest?.id === m.id ? guest : null;
    if (placed) guest = null;
    drop(m.id);
    if (was) watched.set(m.id, was);
    const fresh = viewOf(machineOf(m.id) ?? m);
    Object.assign(fresh, { at, page, update: update ?? null, updating: !!updating, only, chat, carry: read.pairs });
    if (placed && !guest) guest = placed;
    void Promise.resolve(fresh.view.webContents.loadURL(`${pageUrl(fresh)}${chat}`)).catch(() => {});
    log(`rail: machine ${m.id}'s page made anew after ${GUEST_MOVES} chats shown in place`);
    layout();
    paint();
    if (asked.keys && guestShown()) focus();
  };

  /**
   * Another machine's chat shown in place, over This computer's column at `rect` (window units; null: out of sight until
   * placed): its view's page made to show it alone (`?only=chat&theme=`), moved to it within that page — a fragment's
   * move, no load — while it shows one already in that look, loaded anew otherwise, and made anew after `GUEST_MOVES`
   * such moves, what its page kept with it (`renew`). One not opened yet is asked and opened at it; `keys`: the keys
   * its, while it is in sight. False for This computer, a machine the window does not keep or keeps disconnected or
   * shows whole, or an address that is none of a harness's own. Another machine shown whole meanwhile, it waits out of
   * sight until This computer shows again. `over`: another machine whose page, showing whole, it lies over in place of
   * This computer's, whose own chats show so there too (`mineOf`).
   * @param {string} id @param {string} hash @param {Rect | null} rect @param {"light" | "dark"} theme @param {boolean} [keys] @param {string} [over]
   */
  function showChat(id, hash, rect, theme, keys = false, over = LOCAL_ID) {
    if (gone || !HARNESS_HASH.test(String(hash)) || active === id || adding || (over !== LOCAL_ID && active !== over) || (guest && guest.over !== over && guest.over === active)) return false;
    const me = over !== LOCAL_ID ? mineOf(id) : null;
    const m = me ?? machineOf(id);
    if (!m || m.local || m.off || !shown()) return false;
    const only = `only=chat&theme=${theme === "light" ? "light" : "dark"}`;
    const v = viewOf(m);
    if (guest && (guest.id !== id || guest.over !== over)) unguest();
    guest = { id, rect: rect ?? null, over };
    // This computer's Filament moved to another port since: its page is opened there.
    if (me && v.at !== me.routes[0].url) v.at = null;
    const same = v.only === only;
    const due = same && !v.renewing && (v.moves || 0) >= GUEST_MOVES && v.at !== null && !!v.page && alive(v.view);
    v.only = only;
    v.moves = same ? (v.moves || 0) + 1 : 0;
    v.chat = hash;
    if (due) void renew(m, v);
    if (v.renewing) {
      // Its page read to be made anew: the chat asked last opens as that is done, the keys its where asked.
      v.renewing.keys ||= keys;
    } else if (v.at !== null && v.page && alive(v.view)) {
      v.wanted = null;
      void Promise.resolve(v.view.webContents.loadURL(`${pageUrl(v)}${hash}`)).catch(() => {});
    } else {
      v.wanted = { hash, asked: now() };
      if (me) openAt(v, me.routes[0]);
      else if (!v.opening) {
        v.opening = true;
        void ask(m, { opening: true }).finally(() => {
          v.opening = false;
          paint();
        });
      }
    }
    layout();
    paint();
    if (keys && guestShown()) focus();
    return true;
  }

  /** The Add sheet, over the whole window — another machine kept or not yet —, the popover gone. @param {boolean} on */
  const sheet = (on) => {
    if (gone || (adding === on && !popping)) return;
    adding = on;
    if (!on) choosing = null;
    popping = null;
    layout();
    paint();
    focus();
  };

  /**
   * The popover opened under the chip a page pressed — the page showing, never one behind it —, at `rect` in that page's
   * pixels; its keys and presses the app's page's until a pick, Escape or a press outside closes it.
   * @param {string} from  the page's machine @param {any} rect
   */
  function openPop(from, rect) {
    if (gone || !shown() || adding || (from !== active && from !== guestShown()?.id)) return false;
    const page = pageOf(from);
    if (!page) return false;
    const z = zoomOf(page);
    const n = (/** @type {any} */ v) => Math.max(0, Number(v) || 0) * z;
    // The chat shown in place's chip stands where its view does.
    const off = from !== active ? guestShown()?.rect : null;
    popping = { at: { x: n(rect?.x) + (off?.x ?? 0), y: n(rect?.y) + (off?.y ?? 0), width: n(rect?.width), height: n(rect?.height) }, from };
    layout();
    paint();
    focus();
    return true;
  }
  /** @param {{ refocus?: boolean }} [o]  `refocus`: the page under it given the keys back — not as the window is left */
  const closePop = ({ refocus = true } = {}) => {
    if (gone || !popping) return;
    popping = null;
    layout();
    paint();
    if (refocus) focus();
  };

  /**
   * One step of the Add sheet: `check` says who answers at the address and how it is reached — or the certificate's
   * fingerprint for the person to compare, or why not —; `pair` checks again and claims the code from a page of that
   * machine in its own view, so the cookie lands in its partition; paired, it is kept, shown and the sheet closes. A
   * machine kept already is paired again: its new way there first, the ways it had after, its old sign-in there ended
   * first. `expect`: the id Continue showed — Pair goes to that machine alone. What the claim could not keep is refused
   * before it: an id that is none, a full window, this computer's own Filament (the review of p3-add). Through an SSH
   * tunnel the code is made there over SSH (`sshPair`) and claimed through it; one where none could be made is kept as
   * reached (`keepSsh`). `stay`: the window left where it is, the machine paired in the background (the setup over SSH,
   * whose sheet shows on This computer's page) — never the Add sheet's, whose bridge carries no such word; `made`: through
   * a tunnel, the code that setup made there over SSH already, claimed in place of one made anew.
   * @param {{ op?: string, link?: string, code?: string, fingerprint?: string, expect?: string, startAgents?: boolean, stay?: boolean, made?: string, id?: string, as?: string, network?: boolean }} input
   * @returns {Promise<any>}
   */
  async function add(input) {
    if (gone) return { ok: false, words: "The window closed." };
    if (input?.op === "join") return chosen(input);
    let c = await check({ link: String(input?.link || ""), code: String(input?.code || ""), fingerprint: String(input?.fingerprint || "") });
    if (gone) return { ok: false, words: "The window closed." };
    if (!c.ok) return c;
    const id = idOf(c.machine.id);
    if (!id) return { ok: false, words: `What answers at ${c.url} gives no id a machine is kept by: nothing was sent.` };
    const me = await Promise.resolve(ownId()).catch(() => null);
    if (me === id) return { ok: false, words: `${c.url} is this computer's own Filament, in this window already as ${LOCAL_NAME}.` };
    const had = list.find((m) => m.id === id) || null;
    if (!had && list.length >= MAX_MACHINES) return { ok: false, words: `This window holds ${MAX_MACHINES} machines at most: remove one first (its ⋯ in the machines menu).` };
    const said = { ok: true, id, url: c.url, name: c.machine.name, fingerprint: c.fingerprint, kept: !!had, code: !!c.code, ...(c.ssh ? { ssh: c.ssh } : {}) };
    if (input?.op !== "pair") return said;
    if (input.expect && String(input.expect).toLowerCase() !== id) return { ok: false, words: `Another machine answers at ${c.url} now — ${c.machine.name} —, not the one shown: nothing was sent. Continue again to see who answers.` };
    if (pairing.has(id) || sshing.has(id)) return { ok: false, words: `A pairing with ${c.machine.name} is on its way.` };
    if (c.ssh) {
      // Through an SSH tunnel it pairs as any machine does: its code made there over SSH, claimed through the tunnel. One
      // where none could be made — the Filament app runs there and makes its codes, ssh asked for what only the person
      // can answer — is kept as it is reached, its Filament reading the tunnel's end as its own loopback.
      sshing.add(id);
      /** @type {{ code: string } | { words: string }} */
      let got;
      try {
        got = input?.made ? { code: String(input.made) } : await sshPair(c.ssh, c.machine);
      } finally {
        sshing.delete(id);
      }
      if (gone) return { ok: false, words: "The window closed." };
      if ("words" in got) return keepSsh(c, id, had, got.words, input?.stay === true);
      c = { ...c, code: got.code };
    }
    if (!c.code) return { ok: false, words: `Type the code Settings › Machines shows on ${c.machine.name}.` };
    const same = (/** @type {any} */ r) => r.kind === c.route.kind && r.url === c.route.url;
    // A certificate it was never paired with, at a host it was reached at, is met in a partition anew: the one it had
    // may hold a refusal of it — its page met it there before this pairing — and holds the old certificate's yes, both
    // kept for that partition's life, by certificate and host (machines.js partitionOf). This window's sign-in there
    // comes along, so the claim signs it out first.
    const host = new URL(c.url).hostname;
    const reached = !!had?.routes.some((r) => originOfRoute(r) !== null && new URL(String(r.url)).hostname === host);
    // One its key signed since — the machine renewed it — is no certificate anew (key-pins.js).
    const anew = !!had && !!c.fingerprint && reached && !pinsFor(had, host).some((fp) => samePrint(fp, c.fingerprint) || sameKey(fp, c.fingerprint));
    const partition = had ? (anew ? partitionOf(id, partitionGen(id, had.partition) + 1) : had.partition) : partitionOf(id);
    /** @type {Machine} */
    const m = { id, name: c.machine.name, routes: [c.route, ...(had?.routes || []).filter((r) => !same(r))], partition, addedAt: had?.addedAt ?? null };
    pairing.set(id, m);
    pairings.set(id, (pairings.get(id) || 0) + 1);
    if (anew && had) {
      drop(id);
      await carryCookies(had.partition, partition, c.url);
    }
    if (had) await signInFor(had.partition, partition, c.url, had.routes);
    const v = viewOf(m);
    v.opening = true;
    v.at = c.url;
    v.shown = "";
    /** @type {{ ok: true } | { ok: false, words: string }} */
    let out;
    let fullPair = false;
    /** @type {ReturnType<typeof setTimeout>[]} */
    const timers = [];
    try {
      const wc2 = v.view.webContents;
      // A page of the machine — its own address, no script of its own —, then its own fetch home: a claim with its Origin.
      const within = (/** @type {Promise<any>} */ p, /** @type {string} */ what) =>
        Promise.race([p, new Promise((_, no) => timers.push(setTimeout(() => no(new Error(`${what} took longer than ${Math.round(claimMs / 1000)} s`)), claimMs)))]);
      await within(loadOwn(wc2, `${c.url}${CLAIM_FROM}`), `${c.url} `);
      const claimed = await within(Promise.resolve(wc2.executeJavaScript(claimScript(c.code, deviceName(), { again: !!had, machine: me }), true)), "The claim");
      out = claimOutcome(claimed, m);
      fullPair = claimed?.body?.device?.scope === "full";
    } catch (/** @type {any} */ e) {
      out = { ok: false, words: `Not paired: ${c.url} did not answer as ${c.machine.name} (${String(e?.message || e)}).` };
    } finally {
      for (const t of timers) clearTimeout(t);
    }
    pairing.delete(id);
    v.opening = false;
    if (gone) return { ok: false, words: "The window closed." };
    /**
     * Nothing kept: a new machine's view goes, and so does a partition anew with what it holds; one kept already opens
     * again where it is reached, in the partition it had.
     */
    const undo = () => {
      if (!had) return drop(id);
      if (anew) {
        drop(id);
        void Promise.resolve(sessionOf(partition).clearStorageData?.()).catch(() => {});
        armed.delete(partition);
      }
      const back = viewOf(had);
      back.at = null;
      void ask(had, { opening: true });
      layout();
    };
    if (!out.ok) {
      undo();
      log(`rail: pairing with ${id} refused (${out.words})`);
      return out;
    }
    /** @type {Machine | null} */
    let kept = null;
    try {
      kept = keep.add({ id, name: c.machine.name, routes: [c.route], partition }) ?? null;
    } catch (/** @type {any} */ e) {
      undo();
      return { ok: false, words: `Paired, but not kept: ${String(e?.message || e)}` };
    }
    log(`rail: machine ${id} paired at ${c.url}${anew ? `, in ${partition}` : ""}`);
    // Its ways, and those kept now: one learned while it paired (lib/learn-routes.js) holds the sign-in made now too.
    void shareSignIn(partition, c.url, [...m.routes, ...(kept?.routes ?? [])]);
    sync();
    // The partition it left, and the old certificate's yes in it, cleared.
    if (anew && had) {
      void Promise.resolve(sessionOf(had.partition).clearStorageData?.()).catch(() => {});
      armed.delete(had.partition);
    }
    watched.set(id, machineWatch(watched.get(id) ?? null, { answered: true }, now()));
    openAt(v, c.route);
    onPaired(id);
    if (input.stay) {
      refresh();
      layout();
      return { ok: true, id, name: c.machine.name };
    }
    // What it is to the person is asked on the same sheet, once it says who it brings: a full device's to hear.
    const offer = fullPair && group ? await Promise.resolve(group.offer(id)).catch(() => null) : null;
    if (gone) return { ok: false, words: "The window closed." };
    if (offer?.ok && !offer.member && adding) {
      choosing = { offer: { ...offer, ...(had ? { kept: true } : {}) }, show: true };
      refresh();
      return { ok: true, id, name: c.machine.name, offer: choosing.offer };
    }
    shut(id);
    return { ok: true, id, name: c.machine.name };
  }

  /** The Add sheet closed, a machine just added shown. @param {string} id @param {boolean} [show] */
  function shut(id, show = true) {
    adding = false;
    choosing = null;
    refresh();
    if (active === id || !show) layout();
    else select(id);
  }

  /**
   * What the person said a machine is to be, on the sheet: one of theirs, a server they rent, or one this window alone
   * opens — then whether this computer's agents may work there. The sheet closes once it is so, and stays with why not.
   * @param {{ id?: string, as?: string, network?: boolean, startAgents?: boolean }} said @returns {Promise<any>}
   */
  async function chosen({ id = "", as = "", network = false, startAgents = false }) {
    const now = choosing;
    if (!now || !group || now.offer.id !== id) return { ok: false, words: "Nothing is being added now." };
    if (as === "own" || as === "rented") {
      const got = await group.join(id, as, { network: as === "own" && network });
      if (gone) return { ok: false, words: "The window closed." };
      if (!got.ok) return got;
      if (choosing === now) shut(id, now.show);
      if (got.words) warn(`${got.name} is one of your machines`, got.words);
      return got;
    }
    if (choosing === now) shut(id, now.show);
    if (startAgents) linkAgents?.(id);
    return { ok: true, id, name: now.offer.name };
  }

  /**
   * The sheet opened at what a machine of the window's is to be: one paired by its code before the person's machines
   * were one group, or by the setup over SSH. → why it was not, or "". @param {string} id
   */
  async function choose(id) {
    const busy = "A machine is being added now: finish that first.";
    if (adding) return busy;
    const offer = await group?.offer(id);
    if (gone || !offer) return "";
    if (!offer.ok) return offer.words;
    // The sheet was opened for another meanwhile: it stays that one's.
    if (adding) return busy;
    if (offer.member) return `${offer.name} is one of your machines already.`;
    choosing = { offer: { ...offer, kept: true }, show: false };
    adding = false;
    sheet(true);
    return "";
  }

  /**
   * A machine gone from the window: its view and the windows its pages opened closed, then what they kept here cleared.
   * @param {Machine} m
   */
  const letGo = async (m) => {
    keep.remove(m.id);
    log(`rail: machine ${m.id} removed`);
    refresh();
    armed.delete(m.partition);
    await Promise.resolve(sessionOf(m.partition).clearStorageData?.()).catch(() => {});
  };

  /**
   * A way to a machine kept, put after the ways it has (the setup over SSH: its SSH way, after the https one it was
   * paired at). → the machine as kept now, or null where the window keeps none of that id.
   * @param {string} id @param {import("./machines.js").Route} route
   */
  function addWay(id, route) {
    const m = list.find((x) => x.id === id && !x.local);
    if (gone || !m) return null;
    const got = keep.add({ id, name: m.name, routes: [...m.routes, route], partition: m.partition });
    // One you disconnected stays so: keeping it again would connect it.
    if (m.off) keep.off?.(id, true);
    log(`rail: machine ${id} kept with a ${route.kind} way after its others`);
    refresh();
    return got;
  }

  /**
   * A machine reached through an SSH tunnel where no code could be made there (`why`), kept all the same: ssh's own
   * sign-in let this computer in, and its Filament reads the tunnel's end as a caller on its own loopback — no device
   * of this window's there, so its agents are not switched on from here (machine-agents.js). Its way first, the ways it
   * had after, in the partition it had; an ask from before it is stale.
   * @param {any} c  what `check` said @param {string} id @param {Machine | null} had @param {string} why
   * @param {boolean} [stay]  the window left where it is (`add`'s `stay`)
   */
  function keepSsh(c, id, had, why, stay = false) {
    /** @type {Machine} */
    let m;
    try {
      m = keep.add({ id, name: c.machine.name, routes: [c.route], partition: had?.partition || partitionOf(id) });
    } catch (/** @type {any} */ e) {
      return { ok: false, words: `Not kept: ${String(e?.message || e)}` };
    }
    log(`rail: machine ${id} kept, reached through ssh ${c.ssh} at ${c.url}, with no device there (${why})`);
    pairings.set(id, (pairings.get(id) || 0) + 1);
    sync();
    watched.set(id, machineWatch(watched.get(id) ?? null, { answered: true }, now()));
    openAt(viewOf(m), c.route);
    adding = false;
    refresh();
    if (active === id || stay) layout();
    else select(id);
    onPaired(id);
    return { ok: true, id, name: c.machine.name, note: why };
  }

  /**
   * A machine disconnected (the owner's of 11-08): kept, its ways and its sign-in too, but asked nothing — no look, the
   * app's watch none either (main.js) — and its page and the windows it opened closed, so nothing of it notifies here;
   * This computer shown where it showed, the popover gone with its page. A pick connects it again (`select`).
   * @param {string} id
   */
  const disconnect = (id) => {
    const m = list.find((x) => x.id === id);
    if (!m || m.local || m.off || gone || !keep.off?.(id, true)) return;
    log(`rail: machine ${id} disconnected`);
    const was = active === id;
    if (was) popping = null;
    refresh();
    if (was) focus();
  };

  /**
   * A machine's button in the popover pressed (`actsOf`). What is done to the machine as it stands leaves the popover
   * open, where the person sees it come; a new chat and an update, which is asked first, are somewhere else.
   * @param {string} id @param {string} what
   */
  const act = (id, what) => {
    const m = list.find((x) => x.id === id);
    if (!m || gone || !popping) return;
    if (what === "new") {
      closePop();
      return void (m.local ? openHere("#/") : openOn(id, "#/"));
    }
    if (m.local) return;
    if (what === "off") return disconnect(id);
    if (what === "on") {
      if (!m.off || !keep.off?.(id, false)) return;
      log(`rail: machine ${id} connected again`);
      refresh();
      // Asked now, not at the next look: its row says it as it answers.
      return void lookAll();
    }
    if (what === "cancel") return void cancelUpdate(m);
    if (what === "update") {
      if (updateOf(id) !== "update") return;
      closePop();
      return void updateSome([m]);
    }
    if (what !== "bar" || !out || !leftBar) return;
    void moveBar(m, !out.has(id));
  };

  /** The machines' menus asked for: a read of the left bar draws its menu only where it is still the newest asked. */
  let menusAsked = 0;
  /** A machine's chats left out of This computer's left bar, or shown in it, and the popover's button with them. @param {Machine} m @param {boolean} hide */
  const moveBar = (m, hide) =>
    Promise.resolve(leftBar?.move(m.id, hide)).then(
      (why) => {
        log(why ? `rail: machine ${m.id}'s chats not moved ${hide ? "out of" : "into"} the left bar: ${why}` : `rail: machine ${m.id}'s chats ${hide ? "out of" : "in"} the left bar`);
        if (why || !out) return;
        out = new Set(hide ? [...out, m.id] : [...out].filter((x) => x !== m.id));
        paint();
      },
      (e) => log(`rail: machine ${m.id}'s chats not moved: ${e?.message || e}`),
    );
  /**
   * Another machine's row of its menu for This computer's left bar (the owner's of 12-02): Show chats in the left bar,
   * ticked unless the bar leaves its chats out (`hidden`), moved through This computer's Filament; one that could not
   * be read (`hidden` null) is said, and moves nothing. @param {Machine} m @param {ReadonlySet<string> | null} hidden
   * @returns {MenuRow}
   */
  const leftBarRow = (m, hidden) => {
    if (!hidden || !leftBar) return { label: "Show chats in the left bar (Filament here does not answer)", type: "checkbox", checked: false, enabled: false };
    const shown = !hidden.has(m.id);
    return {
      label: "Show chats in the left bar",
      type: "checkbox",
      checked: shown,
      click: () => void moveBar(m, shown),
    };
  };

  /**
   * A machine's own menu (its ⋯ in the popover, or a right-click on it): its Colour and its Icon, This computer's too
   * (the remote desk of 11-22); another machine's Show chats in the left bar, where the app reads the left bar
   * (`leftBar`, read as the menu opens); its Disconnect — or Connect, where it is — and Remove from this window — asked
   * first —, its view and the windows its pages opened closed, and its partition's cookie and storage cleared, so
   * pairing it again starts anew.
   * @param {string} id
   */
  function machineMenu(id) {
    const m = list.find((x) => x.id === id);
    if (!m || gone) return;
    /** Its colour or its icon kept, and every chip, row and the popover drawn again. @param {{ color?: string, icon?: string }} look */
    const dress = (look) => {
      if (gone || !keep.look?.(id, look)) return;
      log(`rail: machine ${id} wears ${look.color ? `colour ${look.color}` : `icon ${look.icon}`}`);
      refresh();
    };
    /** @type {MenuRow[]} */
    const looks = [
      { label: "Colour", submenu: MACHINE_COLORS.map((c) => ({ label: `${c[0].toUpperCase()}${c.slice(1)}`, type: /** @type {const} */ ("radio"), checked: colorOf(m) === c, swatch: COLOR_HEX[/** @type {keyof typeof COLOR_HEX} */ (c)], click: () => dress({ color: c }) })) },
      { label: "Icon", submenu: MACHINE_ICONS.map((i) => ({ label: ICON_WORDS[/** @type {keyof typeof ICON_WORDS} */ (i)], type: /** @type {const} */ ("radio"), checked: iconOf(m) === i, click: () => dress({ icon: i }) })) },
    ];
    const asked = ++menusAsked;
    if (m.local) return menu(looks);
    if (!leftBar) return othersMenu(m, looks, []);
    /**
     * The menu drawn once the left bar is read, for the machine as it stands then — none where another menu was asked
     * for since. @param {ReadonlySet<string> | null} hidden
     */
    const drawn = (hidden) => {
      const still = list.find((x) => x.id === id);
      if (asked === menusAsked && still && !gone) othersMenu(still, looks, [leftBarRow(still, hidden)]);
    };
    // Read no longer than `menuWaitMs`: past it the row says This computer's Filament does not answer.
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    const late = new Promise((r) => void (timer = setTimeout(() => r(null), menuWaitMs)));
    void Promise.race([leftBar.hidden(), late])
      .then(drawn, () => drawn(null))
      .finally(() => clearTimeout(timer));
  }

  /**
   * Another machine's menu, drawn: its Colour and Icon, how This computer's left bar shows it (`bar`), its update where
   * its Filament is older, Disconnect or Connect, and Remove from this window.
   * @param {Machine} m @param {MenuRow[]} looks @param {MenuRow[]} bar
   */
  function othersMenu(m, looks, bar) {
    const id = m.id;
    // Its Filament older than this app, as it last answered: updated from here, asked first (`updateSome`).
    /** @type {MenuRow[]} */
    const update = updatingNow(id)
      ? updates.get(id)?.cancels ? [{ label: `Cancel the update to ${updates.get(id)?.to}`, click: () => void cancelUpdate(m) }, { type: "separator" }] : []
      : updateThere && older(m) ? [{ label: `Update Filament on ${m.name} to ${appVersion}…`, click: () => void updateSome([m]) }, { type: "separator" }] : [];
    menu([
      ...looks,
      ...bar,
      { type: "separator" },
      ...update,
      m.off ? { label: `Connect ${m.name}`, click: () => void select(id) } : { label: `Disconnect ${m.name}`, click: () => disconnect(id) },
      { type: "separator" },
      {
        label: m.member && group ? `Remove ${m.name}…` : `Remove ${m.name} from this window…`,
        click: () => void (m.member && group ? removeMember(m) : removeAlone(m)),
      },
    ]);
  }

  /** One gone from this window alone, once the person said so; one of their machines that says its id comes back here by itself, and that is said. @param {Machine} m */
  async function removeAlone(m) {
    const { id } = m;
    const g = await Promise.resolve(group?.goes(id)).catch(() => null);
    if (gone) return;
    const back = !g?.ok ? "" : g.named ? ` One of your machines goes by its id: that one is opened here by itself. To remove it from all of them, use Settings › Machines.` : m.member && g.unread ? " This computer lost its list of your machines, so it stays one of theirs: remove it on another of them, or here once one is added again." : "";
    const yes = await confirm({ title: `Remove ${m.name}?`, detail: `This window stops driving ${m.name}, and forgets its sign-in here. Filament on ${m.name} keeps this device listed until it is revoked there (Settings › Machines). This Filament's agents work there no more.${back}`, yes: "Remove" });
    if (!yes || gone) return;
    // Read before the machine goes: its agents' device is revoked with the sign-in cleared below.
    const agentsGone = Promise.resolve(letAgentsGo(id)).catch((/** @type {any} */ e) => log(`rail: machine ${id}'s agents' access stays (${e?.message || e})`));
    keep.remove(id);
    log(`rail: machine ${id} removed`);
    // Its view and windows closed first, then what they kept cleared: no page of it left to write again.
    refresh();
    void agentsGone.then(() => {
      if (machineOf(id)) return;
      armed.delete(m.partition);
      return sessionOf(m.partition).clearStorageData?.();
    }).catch(() => {});
  }

  /**
   * One of the person's machines removed from all of them, once they said so and why: the window follows as the group
   * moved (lib/machine-group.js). @param {Machine} m
   */
  async function removeMember(m) {
    const g = await group?.goes(m.id);
    if (gone || !g) return;
    if (!g.ok) return void warn(`${m.name} was not removed`, g.words);
    if (!g.mark && g.unread) return removeAlone(m);
    if (!g.mark) return void warn(`${m.name} was not removed`, "It is none of your machines any more, and leaves this window in a moment.");
    const said = await askRemove({ name: m.name, brought: g.brought.map((x) => x.name) });
    if (!said || gone) return;
    const got = await group?.remove(g.mark, { lost: said.lost, also: said.also ? g.brought.map((x) => x.mark) : [] });
    if (got && !got.ok) warn(`${m.name} was not removed`, String(got.words));
  }

  // The window moved under the popover: the chip it hangs from moved too, so it goes. Full screen in or out: the room
  // the controls take, lent to another machine's page, moved.
  const relayout = () => {
    const was = !!popping;
    popping = null;
    layout();
    paint();
    if (was) focus();
  };
  for (const ev of ["resize", "maximize", "unmaximize", "enter-full-screen", "leave-full-screen"]) win.on(ev, relayout);
  // A machine paired from the command line meanwhile shows as the window is come back to; the window left, the popover goes.
  win.on("focus", refresh);
  win.on("focus", () => {
    if (keysOwed) focus();
  });
  win.on("blur", () => closePop({ refocus: false }));
  win.on("closed", () => destroy());

  function destroy() {
    if (gone) return;
    gone = true;
    if (timer) stopEvery(timer);
    timer = null;
    unlook?.();
    unlook = null;
    for (const id of [...views.keys()]) drop(id);
    try {
      if (alive(rail)) rail.webContents.close();
    } catch {}
    rail = null;
  }

  /**
   * A machine shown at an address of its harness (pk-list: a project there picked in this computer's new-chat menu,
   * `#/new/<folder>`): its page sent there where it was sent to Filament's — loaded or still loading, the newest
   * address wins (the review of pk-list) —, else opened at it once that machine answers, within `WANTED_MS`. False for
   * This computer, a machine the window does not keep, or an address that is none of a harness's own (`#/…`, one part
   * after the mark, no space).
   * @param {string} id @param {string} hash
   */
  function openOn(id, hash) {
    if (gone || !HARNESS_HASH.test(String(hash))) return false;
    const m = machineOf(id);
    if (!m || m.local) return false;
    const v = viewOf(m);
    // Its chat shown in place goes from there: its whole page shows, at the address asked.
    if (guest?.id === id) unguest();
    if (v.at !== null && v.page && alive(v.view)) {
      v.wanted = null;
      if (!whole(v, hash)) void Promise.resolve(v.view.webContents.loadURL(`${v.page}${hash}`)).catch(() => {});
    } else {
      v.only = "";
      v.chat = "";
      v.wanted = { hash, asked: now() };
    }
    return select(id);
  }

  refresh();
  return {
    refresh,
    select,
    raise,
    paint,
    destroy,
    add,
    addWay,
    machineMenu,
    /** A machine's button in the popover, and its first: Settings › Machines, on This computer's page. */
    act,
    openPage: () => {
      if (gone || !popping) return;
      closePop();
      openHere("#/settings/machines");
    },
    /** The Add sheet opened over the window, or closed. */
    openAdd: () => sheet(true),
    closeAdd: () => {
      const said = choosing;
      sheet(false);
      // Paired already, and nothing more said of it: shown as one this window alone opens.
      if (said?.show && active !== said.offer.id) void select(said.offer.id);
    },
    choose,
    /** One gone from the person's machines, gone from the window (lib/machine-group.js); `why`, said where it was before the person. @param {string} id @param {string} [why] */
    forget: async (id, why = "") => {
      const m = machineOf(id);
      if (!m || m.local || gone) return;
      const seen = active === id;
      await letGo(m);
      if (seen && why && !gone) warn(`${m.name} left this window`, why);
    },
    /** The popover under a page's chip (`openPop`), and closed: a pick, Escape, a press outside it. */
    openPop,
    closePop: () => closePop(),
    /** A machine picked in the popover: the popover closed, that machine shown. @param {string} id */
    pick: (id) => {
      closePop();
      return go(id);
    },
    openOn,
    /**
     * A chat, or a project's Space, another machine's page names on a machine by that machine's Filament's id
     * (machine-preload.cjs `openOn`: a thread's lead, on the machine whose agents started it there; a row of its left
     * bar's): `here` where the id is This computer's own Filament's
     * (`hereId`), which the app opens in its own page; `there` once the window's machine of that id shows at it
     * (`openOn`); null where it opens nowhere — the page not the machine before the person (`showing`), no press of
     * theirs in it just now (`PRESSED_MS`), an address that is neither's (`CHAT_HASH`, `SPACE_HASH`), an id the window keeps no
     * machine of, or one the person disconnected, which a page never connects again.
     * @param {string | null} from  the page's machine (`hearsPage`) @param {string} id @param {string} hash @param {string} hereId
     * @returns {"here" | "there" | null}
     */
    openNamed: (from, id, hash, hereId) => {
      if (gone || !from || from === LOCAL_ID || showing() !== from || ![CHAT_HASH, SPACE_HASH].some((x) => x.test(String(hash)))) return null;
      if (now() - (views.get(from)?.pressed || 0) >= PRESSED_MS) return null;
      const at = String(id || "").toLowerCase();
      if (!at) return null;
      if (at === String(hereId || "").toLowerCase()) return "here";
      return !machineOf(at)?.off && openOn(at, hash) ? "there" : null;
    },
    /**
     * A machine's update page pressed (`updatePage`, machine-preload.cjs `update`): this app's update taken up where this
     * app is to update; its Filament updated from here at Update Filament on it (`install`), asked first; else its own
     * page opened all the same, where it answered, kept until it speaks this app's wire. Nothing where its view shows no
     * such page. @param {string} id @param {string} [how]
     */
    updateOn: (id, how = "") => {
      const v = views.get(id);
      const u = v?.update;
      const m = machineOf(id);
      if (gone || !v || !u || !m || v.at !== null || !alive(v.view)) return;
      if (u.side === "here") return void updateHere();
      if (how === "install") return void updateSome([m]);
      v.updating = true;
      openAt(v, u.route);
    },
    /** Update all machines (the popover's): the popover closed, every machine older than this app updated, asked first. */
    updateAll: () => {
      closePop();
      return updateSome(behind());
    },
    showChat,
    /**
     * The chat shown in place moved with the column it lies over, or out of sight while something of that page lies over
     * it (null), or back; `keys`: the keys its again, while it is in sight. @param {Rect | null} rect  window units
     * @param {boolean} [keys] @param {string} [over]  the machine whose page says so: the one it lies over, or nothing moves
     */
    placeChat: (rect, keys = false, over = LOCAL_ID) => {
      if (gone || guest?.over !== over) return;
      const was = JSON.stringify(guest.rect);
      guest.rect = rect ?? null;
      if (JSON.stringify(guest.rect) !== was) {
        layout();
        tell();
      }
      if (keys && guestShown()) focus();
    },
    /** The chat shown in place gone from it — its view kept, out of sight, for the next —, the keys the page's it lay over. @param {string} [over] */
    hideChat: (over = LOCAL_ID) => {
      if (gone || guest?.over !== over) return;
      guest = null;
      layout();
      tell();
      // Given now, the keys would bring a window that is not in front over the app the person is in.
      if (win.isFocused()) focus();
      else keysOwed = true;
    },
    /** The machine whose chat shows in place, while it is in sight; else null. */
    guest: () => guestShown()?.id ?? null,
    /**
     * The machine whose own Filament's page a word comes from, and the address it is open at: its view's main frame at
     * the address its page was opened at alone (`carryFor`'s rule). Null for any other page. @param {any} sender @param {any} frame
     * @returns {{ id: string, at: string } | null}
     */
    openedAt: (sender, frame) => {
      if (!frame || frame.parent) return null;
      for (const [id, v] of views) {
        if (!alive(v.view) || v.view.webContents !== sender || !v.at) continue;
        try {
          return new URL(String(frame.url)).origin === v.at ? { id, at: v.at } : null;
        } catch {
          return null;
        }
      }
      return null;
    },
    /** Whether the person's hand pressed in a machine's page just now (`PRESSED_MS`), or within `ms`. @param {string} id @param {number} [ms] */
    pressedIn: (id, ms = PRESSED_MS) => now() - (views.get(id)?.pressed || 0) < ms,
    /** Every other machine's page open now, by its machine. @returns {[string, any][]} */
    pages: () => [...views].filter(([, v]) => v.at && alive(v.view)).map(([id, v]) => [id, v.view.webContents]),
    /** The chat shown in place, in sight or not: its machine, its page and the machine whose page it lies over; null with none. @returns {{ id: string, page: any, over: string } | null} */
    placed: () => {
      const view = guest && views.get(guest.id)?.view;
      return guest && view && alive(view) ? { id: guest.id, page: view.webContents, over: guest.over } : null;
    },
    /** Whether a page is This computer's own chat shown in place over another machine's. @param {any} sender */
    isMine: (sender) => [...views].some(([id, v]) => alive(v.view) && v.view.webContents === sender && !!mineOf(id)),
    /** The machine whose page is before the person: the one showing, else the chat shown in place's, else This computer. */
    showing,
    /**
     * The machines of this computer's tailnet that answer as a Filament (tailnet-peers.js), for the Add sheet: each
     * marked `kept` where a machine of this window is reached at its address — not by the id it says, which another machine
     * may say too. @returns {Promise<{ found: any[], words: string }>}
     */
    tailnet: async () => {
      const got = await peers();
      const at = new Set(list.flatMap((m) => m.routes.map((r) => originOfRoute(r))));
      return { words: got.words, found: got.found.map((f) => ({ ...f, kept: at.has(originOfRoute(f)) })) };
    },
    /** Which machine shows: `local` for this computer's page. */
    active: () => active,
    /** Reads made during a pairing, or before it, cannot describe the new device. @param {string} id */
    pairingVersion: (id) => pairing.has(id) ? null : pairings.get(id) || 0,
    /** The address of the page a machine has in the window — This computer's, or its view's while that lives —; "" for none. @param {string} id */
    urlOf: (id) => String(pageOf(id)?.getURL?.() || ""),
    /**
     * A key pressed in another page of the window — the agent's browser placed in it, its veil (main.js) —: Ctrl+1..9
     * shows that slot's machine from there too (the hunt of p3-add). @param {any} e @param {any} input
     */
    keys,
    /** A page zoomed (the View menu's keys, `zoomRows`): the room lent to another machine's page sized for the zoom it has now. */
    zoomed: () => void (!gone && tell()),
    /** Whether a word to the app's page's bridge comes from its own page. @param {any} sender @param {string | undefined} frameUrl */
    hears: (sender, frameUrl) => alive(rail) && sender === rail.webContents && frameUrl === railPage,
    /**
     * Which machine's harness page a word to a chip's bridge comes from — This computer's (`local`), or another machine's
     * view, its main frame —; null for any other page. @param {any} sender @param {any} [frame]  its frame, the main one alone
     */
    hearsPage: (sender, frame) => {
      if (frame && frame.parent) return null;
      if (sender === wc) return LOCAL_ID;
      for (const [id, v] of views) if (alive(v.view) && v.view.webContents === sender) return id;
      return null;
    },
    /**
     * Which other machine's Browser pane a word to the browser's bridge comes from (machine-preload.cjs
     * `filamentBrowser`): its view's main frame, at that machine's own Filament's address alone — and where the view lies
     * in the window. Null for any other page, and This computer's (main.js `paneOf`).
     * @param {any} sender @param {any} frame  its frame
     * @returns {{ id: string, bounds: Rect } | null}
     */
    machinePane: (sender, frame) => {
      if (!frame || frame.parent) return null;
      for (const [id, v] of views) {
        if (!alive(v.view) || v.view.webContents !== sender || !v.at) continue;
        try {
          if (new URL(String(frame.url)).origin !== v.at) return null;
        } catch {
          return null;
        }
        return { id, bounds: v.view.getBounds() };
      }
      return null;
    },
    /**
     * What a machine's page loading starts from (machine-preload.cjs, before the page's own scripts run), asked by that
     * view's main frame at the address its page was opened at alone: loaded again where it last loaded, nothing — what
     * it kept there is its own (null); at another address, what it kept where it last loaded, read as it moved, else
     * nothing at all (`[]`) — never what this address kept from an earlier visit, which the page may have sent since.
     * Null for any other page. @param {any} sender @param {any} frame @returns {[string, string][] | null}
     */
    carryFor: (sender, frame) => {
      if (!frame || frame.parent) return null;
      for (const v of views.values()) {
        if (!alive(v.view) || v.view.webContents !== sender) continue;
        let origin = "";
        try {
          origin = new URL(String(frame.url)).origin;
        } catch {}
        if (!origin || origin !== v.at) return null;
        const carry = v.carry;
        const from = v.loadedAt;
        v.carry = null;
        v.loadedAt = origin;
        return from === origin ? null : (carry ?? []);
      }
      return null;
    },
    /** A machine's view's page, while it lives; This computer's own page for `local`. @param {string} id */
    pageOf,
    /** A page's chip asks for its state, its page loaded anew: told it, whatever it heard before. @param {string} id */
    told: (id) => void (!gone && tell(id)),
    /**
     * The room the window's controls take over This computer's page's top row, as it read it (its Window Controls
     * Overlay, in its pixels): lent to the other machines' pages. @param {any} r
     */
    frameArea: (r) => {
      if (gone) return;
      const z = zoomOf();
      const n = (/** @type {any} */ v) => Math.max(0, Math.min(2000, Number(v) || 0)) * z;
      area = { left: n(r?.left), right: n(r?.right) };
      tell();
    },
    /**
     * The colours another machine's page asks its title bar to wear: the window's controls wear them while it shows.
     * This computer's are the app's own (main.js `filament:title-bar`): it has no view here. @param {string} id @param {any} c
     */
    tintFrom: (id, c) => {
      const colors = overlayColors(c);
      if (gone || !colors || !views.has(id)) return;
      tints.set(id, colors);
      dress();
    },
  };
}
